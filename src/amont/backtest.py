"""Backtest à origine glissante : Timestral (un seul lot) contre la persistance, puis scores en SQL.

Émissions : chaque jour du 1er juin au 30 septembre des étés demandés. Contexte : 365 jours < issue_date.
Covariable : GFS previous_day1 sur le contexte, previous_day(h+1) sur l'horizon (run émis la veille de D, position du jour D+h).
Persistance : dernière mesure avant D, répétée sur les 10 échéances (21 quantiles égaux, p = 0 ou 1).
Les scores (MAE, pinball, Brier) sont calculés par ClickHouse (sql/views.sql) ; les fonctions Python ci-dessous
servent de référence aux tests.
"""

import csv
import math
from datetime import date, timedelta

from amont import forecast
from amont.quantiles import LEVELS

HORIZON = 10


def issue_dates(years):
    out = []
    for y in years:
        d = date(y, 6, 1)
        while d <= date(y, 9, 30):
            out.append(d)
            d += timedelta(days=1)
    return out


def build_inputs(river, weather, issues, skipped=None):
    """Une entrée par émission valide ; les émissions au contexte trop pauvre sont écartées (comptées)."""
    batch = []
    for d in issues:
        days, ctx = forecast.build_context(river, d, length=365)
        try:
            info = forecast.check_context(days, ctx, d)
        except forecast.ContextInsufficient as exc:
            if skipped is not None:
                skipped.append((d, str(exc)))
            continue
        last = info["last_obs"]
        batch.append({
            "issue_date": d, "context_dates": days, "context": ctx, "info": info,
            "known": forecast.build_known_covariate(weather, d, days, horizon=HORIZON),
            "persistence": river[last],
        })
    return batch


def persistence_rows(value, plant, issue_date, run_id, run_kind="backtest"):
    rows = []
    for h in range(1, HORIZON + 1):
        rows.append({
            "run_id": run_id, "run_kind": run_kind, "plant": plant, "method": "persistence",
            "model_name": "persistence", "model_size": "none", "model_revision": "",
            "issue_date": issue_date.isoformat(), "target_date": (issue_date + timedelta(days=h)).isoformat(),
            "horizon": h, "quantile_levels": LEVELS, "quantile_values": [float(value)] * len(LEVELS),
            "context_days": 0, "covariate": "none", "sql_sha256": "", "context_last_obs": None,
        })
    return rows


def prob_exceed(method, values, threshold):
    """Persistance : 1 si la dernière mesure dépasse le seuil, sinon 0. Timestral : CDF interpolée."""
    if method == "persistence":
        return 1.0 if values[10] > threshold else 0.0
    from amont.quantiles import p_exceed

    return p_exceed(values, threshold)


def brier(probs, outcomes):
    probs, outcomes = list(probs), list(outcomes)
    return math.fsum((p - y) ** 2 for p, y in zip(probs, outcomes)) / len(probs)


def pinball(values, obs, levels=LEVELS):
    return math.fsum(max(l * (obs - q), (l - 1) * (obs - q)) for l, q in zip(levels, values)) / len(levels)


def _num(v):
    v = (v or "").strip()
    return float(v) if v else None


def read_plants_file(path):
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    out = {}
    for r in rows:
        r = dict(r)
        r["station_code"] = (r.get("station_code") or "").strip()
        r["threshold_reg_c"] = _num(r.get("threshold_reg_c"))
        r["threshold_proxy_c"] = _num(r.get("threshold_proxy_c"))
        out[r["plant"]] = r
    return out


def series_status(plant_row, n_days):
    """Même règle que la vue SQL plant_status : pas de station ou aucun jour mesuré → no_series."""
    return "no_series" if not plant_row.get("station_code") or n_days == 0 else "ok"


def score_sql(plant):
    """Recalcule backtest_scores pour la centrale (dernier run de backtest), en SQL, n par échéance."""
    p = plant.replace("'", "")
    return [
        "DELETE FROM amont.backtest_scores WHERE plant = '%s'" % p,
        "INSERT INTO amont.backtest_scores (plant, method, model_size, horizon, metric, value, n, period) "
        "SELECT plant, method, any(model_size), horizon, m.1, avg(m.2), count(), "
        "concat(toString(min(target_date)), '..', toString(max(target_date))) "
        "FROM amont.bt_eval ARRAY JOIN [('mae', abs(q50 - obs)), ('pinball', pinball)] AS m "
        "WHERE plant = '%s' GROUP BY plant, method, horizon, m.1" % p,
    ]


def run(plant, years, model_size, river, weather, ch, tracer, log=print):
    """Lance le backtest : un lot Timestral, la persistance, INSERT, puis scores SQL. Renvoie un résumé."""
    import time

    t0 = time.time()
    skipped = []
    batch = build_inputs(river, weather, issue_dates(years), skipped)
    if not batch:
        raise forecast.ContextInsufficient("aucune émission avec un contexte suffisant")
    run_id = "bt-" + forecast.new_run_id()
    rev = forecast.model_revision(model_size)
    with tracer.span("timestral.backtest", kind="tool", input={"plant": plant, "years": years,
                                                              "n_issues": len(batch), "horizon": HORIZON}):
        q = forecast.timestral_quantiles([b["context"] for b in batch], [b["known"] for b in batch], HORIZON,
                                         model_size)
    t1 = time.time()
    rows = []
    for b, qb in zip(batch, q):
        rows += [dict(r, run_kind="backtest") for r in forecast.forecast_rows(
            qb, plant=plant, issue_date=b["issue_date"], model_size=model_size, model_revision=rev, run_id=run_id,
            run_kind="backtest", context_days=b["info"]["observed"], sql_sha256="",
            context_last_obs=b["info"]["last_obs"])]
        rows += persistence_rows(b["persistence"], plant, b["issue_date"], run_id)
    ch.insert_rows("amont.forecasts", rows)
    for stmt in score_sql(plant):
        ch.query(stmt)
    out = {"run_id": run_id, "issues": len(batch), "skipped": len(skipped), "rows": len(rows),
           "timestral_s": round(t1 - t0, 1), "total_s": round(time.time() - t0, 1)}
    briers = ch.query("SELECT threshold_kind, horizon, brier_timestral FROM amont.brier_by_horizon "
                      "WHERE plant = '%s' FORMAT TSV" % plant.replace("'", ""))
    for line in briers.strip().splitlines():
        kind, h, v = line.split("\t")
        tracer.score("brier_%s_h%s" % (kind, h), float(v))
    return out
