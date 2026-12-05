"""Chargeur Open-Meteo Previous Runs (GFS) : prévisions d'air émises N jours avant.

API : https://open-meteo.com/en/docs/previous-runs-api — données CC BY 4.0.
`temperature_2m_previous_dayN` à l'heure H du jour V = valeur prévue pour V par le run émis N jours plus tôt
→ lead_days = N, valid_day = V. Historical Forecast n'est pas utilisé (quasi-analyse, fuite).
"""

import math
from datetime import date, timedelta
from urllib.parse import urlencode

from amont.http import get_json

BASE = "https://previous-runs-api.open-meteo.com/v1/forecast"
MODEL = "gfs_global"
MAX_LEAD = 7
LICENSE = "CC BY 4.0 (Open-Meteo)"
NAN = float("nan")


def build_url(lat, lon, start, end, model=MODEL):
    hourly = ",".join(["temperature_2m"] + ["temperature_2m_previous_day%d" % n for n in range(1, MAX_LEAD + 1)])
    q = {"latitude": lat, "longitude": lon, "hourly": hourly, "models": model, "start_date": start.isoformat(),
         "end_date": end.isoformat(), "timezone": "Europe/Paris"}
    return BASE + "?" + urlencode(q)


def fetch(lat, lon, start, end, model=MODEL):
    url = build_url(lat, lon, start, end, model)
    payload, body = get_json(url, timeout=120)
    if "hourly" not in payload:
        raise RuntimeError("réponse Open-Meteo sans 'hourly' : %s" % str(payload)[:200])
    return payload, [(url, body)]


def daily_from_previous_runs(payload):
    hourly = payload["hourly"]
    times = hourly["time"]
    rows = []
    for n in range(1, MAX_LEAD + 1):
        vals = hourly.get("temperature_2m_previous_day%d" % n)
        if vals is None:
            continue
        by_day = {}
        for t, v in zip(times, vals):
            d = t[:10]
            by_day.setdefault(d, [])
            if v is not None and not (isinstance(v, float) and math.isnan(v)):
                by_day[d].append(float(v))
        for d in sorted(by_day):
            vs = by_day[d]
            rows.append({"valid_day": date.fromisoformat(d), "lead_days": n,
                         "temp_mean_c": (math.fsum(vs) / len(vs)) if vs else NAN,
                         "temp_max_c": max(vs) if vs else NAN, "n_hours": len(vs)})
    return rows


def covariate_lead(horizon):
    """Échéance h (cible D+h, émission D) → run émis la veille de D → previous_day(h+1). None si > 7."""
    lead = horizon + 1
    return lead if lead <= MAX_LEAD else None


def index_rows(rows):
    return {(r["valid_day"], r["lead_days"]): r["temp_mean_c"] for r in rows}


def covariate_value(index, issue_date, horizon):
    lead = covariate_lead(horizon)
    if lead is None:
        return NAN
    return index.get((issue_date + timedelta(days=horizon), lead), NAN)
