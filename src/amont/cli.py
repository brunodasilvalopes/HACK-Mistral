"""CLI Amont : load, check, init-db, sql, forecast."""

import argparse
import csv
import json
import os
import sys
from datetime import date

from amont import ROOT


EXIT_USAGE, EXIT_NO_TIMESTRAL, EXIT_NO_CLICKHOUSE, EXIT_BAD_CONTEXT = 2, 3, 4, 5


def iso_date(text):
    try:
        return date.fromisoformat(text)
    except ValueError:
        raise argparse.ArgumentTypeError("date invalide « %s » : format attendu AAAA-MM-JJ (ex. 2023-08-20)" % text)


def known_plants():
    from amont.load import read_plants

    return sorted(read_plants())


def cmd_load(args):
    import amont.load

    out = amont.load.load(args.plant, refresh=args.refresh, db=not args.files_only)
    print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
    if not args.files_only and not out.get("clickhouse_loaded"):
        print("REFUS : ClickHouse non joignable, les tables ne sont PAS chargées (fichiers seulement dans "
              "data/derived/). Définir CLICKHOUSE_HOST, ou --files-only pour ne faire que les fichiers.",
              file=sys.stderr)
        return EXIT_NO_CLICKHOUSE
    return 0


def _read_river(plant):
    path = os.path.join(ROOT, "data", "derived", "river_temp_daily_%s.csv" % plant)
    with open(path, newline="", encoding="utf-8") as f:
        return {date.fromisoformat(r["day"]): float(r["temp_mean_c"]) for r in csv.DictReader(f)}


def _read_weather_index(plant):
    path = os.path.join(ROOT, "data", "derived", "weather_forecast_%s.csv" % plant)
    with open(path, newline="", encoding="utf-8") as f:
        return {(date.fromisoformat(r["valid_day"]), int(r["lead_days"])): float(r["temp_mean_c"])
                for r in csv.DictReader(f)}


def cmd_init_db(args):
    from amont import ch

    for name in ("schema.sql", "functions.sql", "views.sql"):
        with open(os.path.join(ROOT, "sql", name), encoding="utf-8") as f:
            text = f.read()
        lines = [l for l in text.splitlines() if not l.strip().startswith("--")]
        for stmt in "\n".join(lines).split(";"):
            if stmt.strip():
                ch.query(stmt)
    print("schéma et fonctions appliqués")
    return 0


def cmd_sql(args):
    from amont import ch

    sys.stdout.write(ch.query(args.query + " FORMAT PrettyCompactMonoBlock"))
    return 0


def cmd_forecast(args):
    from amont import ch, forecast
    from amont.tracing import get_tracer

    issue = args.as_of
    try:
        forecast.model_revision(args.model)
    except forecast.ForecastUnavailable as exc:
        print("REFUS : %s" % exc, file=sys.stderr)
        return EXIT_NO_TIMESTRAL
    if not ch.available():
        print("REFUS : ClickHouse non joignable, la prévision ne pourrait pas être stockée : Timestral n'est pas "
              "lancé", file=sys.stderr)
        return EXIT_NO_CLICKHOUSE
    river = _read_river(args.plant)
    days, ctx = forecast.build_context(river, issue, length=365)
    try:
        info = forecast.check_context(days, ctx, issue)
    except forecast.ContextInsufficient as exc:
        print("REFUS : %s. Aucune prévision lancée ni stockée (trous = NaN, jamais 0)." % exc, file=sys.stderr)
        return EXIT_BAD_CONTEXT
    if args.covariate == "none":
        known, label = None, "none"
    else:
        known = [forecast.build_known_covariate(_read_weather_index(args.plant), issue, days, horizon=10)]
        label = forecast.COVARIATE_LABEL
    tracer = get_tracer()
    with tracer.span("amont.forecast", kind="agent", input={"plant": args.plant, "as_of": issue.isoformat(),
                                                             "model": args.model, "covariate": label}):
        with tracer.span("timestral.forecast", kind="tool", input={
                "context_days_observed": info["observed"], "context_last_obs": info["last_obs"].isoformat(),
                "horizon": 10}):
            try:
                q = forecast.timestral_quantiles([ctx], known, 10, args.model)[0]
            except forecast.ForecastUnavailable as exc:
                print("REFUS : %s" % exc, file=sys.stderr)
                return EXIT_NO_TIMESTRAL
    rows = forecast.forecast_rows(q, plant=args.plant, issue_date=issue, model_size=args.model,
                                  model_revision=forecast.model_revision(args.model), run_id=forecast.new_run_id(),
                                  run_kind="python", context_days=info["observed"], sql_sha256="",
                                  covariate=label, context_last_obs=info["last_obs"])
    ch.insert_rows("amont.forecasts", rows)
    print("%d lignes insérées dans amont.forecasts (run_kind=python)" % len(rows))
    return 0


def cmd_backtest(args):
    from amont import backtest, ch, forecast
    from amont.tracing import get_tracer

    try:
        forecast.model_revision(args.model)
    except forecast.ForecastUnavailable as exc:
        print("REFUS : %s" % exc, file=sys.stderr)
        return EXIT_NO_TIMESTRAL
    if not ch.available():
        print("REFUS : ClickHouse non joignable, le backtest ne pourrait pas être stocké", file=sys.stderr)
        return EXIT_NO_CLICKHOUSE
    years = [int(y) for y in args.years.split(",")]
    tracer = get_tracer()
    try:
        with tracer.span("amont.backtest", kind="agent", input={"plant": args.plant, "years": years,
                                                                 "model": args.model}):
            out = backtest.run(args.plant, years, args.model, _read_river(args.plant),
                               _read_weather_index(args.plant), ch, tracer)
    except forecast.ForecastUnavailable as exc:
        print("REFUS : %s" % exc, file=sys.stderr)
        return EXIT_NO_TIMESTRAL
    except forecast.ContextInsufficient as exc:
        print("REFUS : %s" % exc, file=sys.stderr)
        return EXIT_BAD_CONTEXT
    finally:
        tracer.flush()
    print(json.dumps(out, ensure_ascii=False))
    return 0


def cmd_accept_j1(args):
    """Acceptation du J1. Sans les déblocages humains : BLOQUÉ / NON VÉRIFIÉ et code non nul, rien d'inventé."""
    from amont import acceptance

    pre = acceptance.preflight()
    results = [("BLOQUÉ" if not i["ok"] else "OK", i) for i in pre]
    ready = all(i["ok"] for i in pre)
    unverified = []
    if ready:
        if args.run:
            for step in (lambda: cmd_init_db(args),
                         lambda: cmd_load(argparse.Namespace(plant="golfech", refresh=False, files_only=False))):
                rc = step()
                if rc:
                    print("ÉCHEC d'une étape (code %d) : arrêt" % rc)
                    return rc
        results += [("OK" if c["ok"] else "ÉCHEC", c) for c in acceptance.db_checks()]
        if args.run:
            counts = [acceptance.forecast_count()]
            fargs = argparse.Namespace(plant="golfech", as_of=date.fromisoformat(acceptance.AS_OF),
                                       model=acceptance.MODEL, covariate="gfs")
            for _ in range(2):
                rc = cmd_forecast(fargs)
                counts.append(acceptance.forecast_count())
                if rc:
                    break
            c = acceptance.forecast_check(counts)
            results.append(("OK" if c["ok"] else "ÉCHEC", c))
        else:
            unverified.append("forecasts 10 puis 20 (relancer avec --run)")
    else:
        unverified += ["river_temp_daily en base", "weather_forecast en base", "provenance en base",
                       "forecasts 10 puis 20", "amont_p_exceed en SQL"]
    ss_text = None if args.no_vps else acceptance.remote_ss(args.vps)
    if ss_text is None:
        unverified.append("ss -ltn sur %s (injoignable ou --no-vps)" % args.vps)
    else:
        c = acceptance.ss_check(ss_text)
        results.append(("OK" if c["ok"] else "ÉCHEC", c))
    for c in (acceptance.compose_check(), acceptance.files_check()):
        results.append(("OK" if c["ok"] else "ÉCHEC", c))
    for tag, i in results:
        print("%-7s %s : %s" % (tag, i["item"], i["detail"]))
        if i.get("unblock"):
            print("        → pour débloquer : %s" % i["unblock"])
    for u in unverified:
        print("NON VÉRIFIÉ %s" % u)
    ok = ready and not unverified and all(tag == "OK" for tag, _ in results)
    print("ACCEPTATION J1 : %s (pytest à lancer à part : %s -m pytest -q)"
          % ("OUI" if ok else "NON", os.environ.get("AMONT_PYTHON", "python3")))
    if ok:
        return 0
    if not pre[2]["ok"]:
        return EXIT_NO_CLICKHOUSE
    if not (pre[0]["ok"] and pre[1]["ok"]):
        return EXIT_NO_TIMESTRAL
    return 1


def main(argv=None):
    ap = argparse.ArgumentParser(prog="amont")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("load", help="Hub'Eau + Open-Meteo → data/raw, data/derived, ClickHouse")
    p.add_argument("--plant", default="golfech")
    p.add_argument("--refresh", action="store_true", help="retélécharger au lieu de relire data/raw")
    p.add_argument("--files-only", action="store_true",
                   help="ne pas charger ClickHouse (fichiers data/derived seulement) ; sinon ClickHouse est exigé")
    p.set_defaults(func=cmd_load)
    p = sub.add_parser("init-db", help="appliquer sql/schema.sql et sql/functions.sql")
    p.set_defaults(func=cmd_init_db)
    p = sub.add_parser("sql", help="requête ClickHouse")
    p.add_argument("query")
    p.set_defaults(func=cmd_sql)
    p = sub.add_parser("forecast", help="une prévision Timestral stockée dans amont.forecasts")
    p.add_argument("--plant", default="golfech")
    p.add_argument("--as-of", required=True, type=iso_date, help="date d'émission AAAA-MM-JJ")
    p.add_argument("--model", default="28M", choices=["28M"])
    p.add_argument("--covariate", default="gfs", choices=["gfs", "none"],
                   help="gfs : air GFS sur contexte et horizon ; none : sans covariable (comparaison du J2)")
    p.set_defaults(func=cmd_forecast)
    p = sub.add_parser("backtest", help="Timestral contre la persistance, étés 2022–2023, scores en SQL")
    p.add_argument("--plant", default="golfech")
    p.add_argument("--model", default="28M", choices=["28M"])
    p.add_argument("--years", default="2022,2023", help="étés à rejouer, ex. 2023 (coupe) ou 2022,2023")
    p.set_defaults(func=cmd_backtest)
    p = sub.add_parser("accept-j1", help="critères d'acceptation du J1 (BLOQUÉ / NON VÉRIFIÉ tant qu'un humain "
                                         "n'a pas levé les blocages)")
    p.add_argument("--run", action="store_true", help="si tout est prêt : init-db, load, deux prévisions, puis vérif")
    p.add_argument("--vps", default="vps-ts", help="hôte ssh où vérifier ss -ltn (8123/9000 sur 127.0.0.1)")
    p.add_argument("--no-vps", action="store_true", help="ne pas vérifier ss sur l'hôte distant")
    p.set_defaults(func=cmd_accept_j1)
    args = ap.parse_args(argv)
    if getattr(args, "plant", None) is not None:
        plants = known_plants()
        if args.plant not in plants:
            ap.error("centrale inconnue « %s » : centrales connues dans config/plants.csv : %s"
                     % (args.plant, ", ".join(plants)))
    from amont import ch

    try:
        return args.func(args)
    except ch.Unavailable as exc:
        print("REFUS : %s" % exc, file=sys.stderr)
        return EXIT_NO_CLICKHOUSE
