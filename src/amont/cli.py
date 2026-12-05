"""CLI Amont : load, check, init-db, sql, forecast."""

import argparse
import csv
import json
import os
import sys
from datetime import date

from amont import ROOT


def cmd_load(args):
    from amont.load import load

    out = load(args.plant, refresh=args.refresh)
    print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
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

    for name in ("schema.sql", "functions.sql"):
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

    issue = date.fromisoformat(args.as_of)
    river = _read_river(args.plant)
    weather = _read_weather_index(args.plant)
    days, ctx = forecast.build_context(river, issue, length=365)
    known = forecast.build_known_covariate(weather, issue, days, horizon=10)
    tracer = get_tracer()
    with tracer.span("amont.forecast", kind="agent", input={"plant": args.plant, "as_of": args.as_of,
                                                             "model": args.model}):
        with tracer.span("timestral.forecast", kind="tool", input={"context_days": len(days), "horizon": 10}):
            try:
                q = forecast.timestral_quantiles([ctx], [known], 10, args.model)[0]
            except forecast.ForecastUnavailable as exc:
                print("REFUS : %s" % exc, file=sys.stderr)
                return 3
    if not ch.available():
        print("REFUS : ClickHouse non joignable, la prévision n'est pas stockée", file=sys.stderr)
        return 4
    rows = forecast.forecast_rows(q, plant=args.plant, issue_date=issue, model_size=args.model,
                                  model_revision=forecast.MODELS[args.model][1], run_id=forecast.new_run_id(),
                                  run_kind="python", context_days=len(days), sql_sha256="")
    ch.insert_rows("amont.forecasts", rows)
    print("%d lignes insérées dans amont.forecasts (run_kind=python)" % len(rows))
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="amont")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("load", help="Hub'Eau + Open-Meteo → data/raw, data/derived, ClickHouse")
    p.add_argument("--plant", default="golfech")
    p.add_argument("--refresh", action="store_true", help="retélécharger au lieu de relire data/raw")
    p.set_defaults(func=cmd_load)
    p = sub.add_parser("init-db", help="appliquer sql/schema.sql et sql/functions.sql")
    p.set_defaults(func=cmd_init_db)
    p = sub.add_parser("sql", help="requête ClickHouse")
    p.add_argument("query")
    p.set_defaults(func=cmd_sql)
    p = sub.add_parser("forecast", help="une prévision Timestral stockée dans amont.forecasts")
    p.add_argument("--plant", default="golfech")
    p.add_argument("--as-of", required=True)
    p.add_argument("--model", default="28M", choices=["28M"])
    p.set_defaults(func=cmd_forecast)
    args = ap.parse_args(argv)
    return args.func(args)
