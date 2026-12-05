"""Chargeur Hub'Eau température (mesures horaires → moyenne journalière).

API : https://hubeau.eaufrance.fr/api/v1/temperature/chronique — Licence Ouverte Etalab 2.0.
L'API refuse page × size > 20 000 : on découpe en fenêtres de dates et on ne demande que la page 1.
"""

import math
from collections import OrderedDict
from datetime import date, timedelta
from urllib.parse import parse_qs, urlencode, urlparse

from amont.http import get_json

BASE = "https://hubeau.eaufrance.fr/api/v1/temperature/chronique"
MAX_ROWS = 20000
WINDOW_DAYS = 183  # ≤ 4 400 mesures horaires par fenêtre
FIELDS = "code_station,date_mesure_temp,heure_mesure_temp,resultat,code_qualification"
LICENSE = "Licence Ouverte Etalab 2.0"


def build_url(station, start, end, page=1, size=MAX_ROWS):
    if page * size > MAX_ROWS:
        raise ValueError("Hub'Eau refuse page × size > %d" % MAX_ROWS)
    q = {"code_station": station, "date_debut_mesure": start.isoformat(), "date_fin_mesure": end.isoformat(),
         "page": page, "size": size, "fields": FIELDS, "sort": "asc"}
    return BASE + "?" + urlencode(q)


def parse_query(url):
    return {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}


def windows(start, end, days=WINDOW_DAYS):
    out, cur = [], start
    while cur <= end:
        stop = min(end, cur + timedelta(days=days - 1))
        out.append((cur, stop))
        cur = stop + timedelta(days=1)
    return out


def plan_requests(station, start, end):
    return [(build_url(station, s, e), (s, e)) for s, e in windows(start, end)]


def check_complete(payload):
    count = int(payload.get("count") or 0)
    if count > MAX_ROWS:
        raise RuntimeError("fenêtre trop grande : %d mesures > %d, réduire WINDOW_DAYS" % (count, MAX_ROWS))
    if count != len(payload.get("data") or []):
        raise RuntimeError("réponse incomplète : count=%s, reçu=%d" % (count, len(payload.get("data") or [])))


def fetch(station, start, end):
    """Renvoie (records, raw_pages) ; raw_pages = liste de (url, octets bruts) pour figer les données."""
    records, raw = [], []
    for url, _ in plan_requests(station, start, end):
        payload, body = get_json(url)
        check_complete(payload)
        records.extend(payload["data"])
        raw.append((url, body))
    return records, raw


def daily_from_hourly(records):
    """Moyenne journalière ; une mesure par (jour, heure) ; les valeurs nulles sont ignorées.
    math.fsum (arrondi exact) : même résultat sur tout Python ≥ 3.9, alors que sum() a changé en 3.12."""
    seen = OrderedDict()
    for r in records:
        v = r.get("resultat")
        if v is None:
            continue
        key = (r["date_mesure_temp"], r.get("heure_mesure_temp"))
        if key not in seen:
            seen[key] = float(v)
    by_day = {}
    for (d, _), v in seen.items():
        by_day.setdefault(d, []).append(v)
    rows = []
    for d in sorted(by_day):
        vals = by_day[d]
        rows.append({"day": date.fromisoformat(d), "temp_mean_c": math.fsum(vals) / len(vals),
                     "temp_min_c": min(vals), "temp_max_c": max(vals), "n_obs": len(vals)})
    return rows
