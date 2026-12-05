"""`amont load` : Hub'Eau + Open-Meteo → data/raw (figé, sha256) → data/derived (CSV) → ClickHouse si joignable."""

import csv
import gzip
import hashlib
import json
import os
from datetime import date

from amont import ROOT, ch, hubeau, openmeteo

RAW = os.path.join(ROOT, "data", "raw")
DERIVED = os.path.join(ROOT, "data", "derived")
START, END = date(2021, 6, 1), date(2023, 10, 10)


def read_plants():
    with open(os.path.join(ROOT, "config", "plants.csv"), newline="", encoding="utf-8") as f:
        return {r["plant"]: r for r in csv.DictReader(f)}


def read_outages(validated_only=True):
    with open(os.path.join(ROOT, "data", "outages.csv"), newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    return [r for r in rows if (r.get("validated_by") or "").strip()] if validated_only else rows


def _freeze(name, pages):
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, name + ".json.gz")
    doc = [{"url": u, "body": json.loads(b.decode("utf-8"))} for u, b in pages]
    data = json.dumps(doc, ensure_ascii=False, sort_keys=True).encode("utf-8")
    with gzip.GzipFile(path, "wb", mtime=0) as f:
        f.write(data)
    return path


def _thaw(path):
    with gzip.open(path, "rb") as f:
        return json.loads(f.read().decode("utf-8"))


def _sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def _write_csv(name, rows, fields):
    os.makedirs(DERIVED, exist_ok=True)
    path = os.path.join(DERIVED, name)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for r in rows:
            w.writerow({k: r[k] for k in fields})
    return path


def load(plant, refresh=False, db=True):
    """db=False : fichiers seulement (data/derived), choix explicite. Renvoie clickhouse_loaded."""
    p = read_plants()[plant]
    station = p["station_code"]
    out = {"plant": plant}
    prov = []

    river = []
    if station:
        hpath = os.path.join(RAW, "hubeau_%s_%s_%s.json.gz" % (station, START, END))
        if refresh or not os.path.exists(hpath):
            _, pages = hubeau.fetch(station, START, END)
            hpath = _freeze(os.path.basename(hpath)[:-8], pages)
        docs = _thaw(hpath)
        records = [r for d in docs for r in d["body"]["data"]]
        river = [dict(r, plant=plant, station_code=station) for r in hubeau.daily_from_hourly(records)]
        prov.append({"source": "hubeau_temperature", "url": hubeau.BASE + "?code_station=" + station,
                     "sha256": _sha256(hpath), "license": hubeau.LICENSE,
                     "file": os.path.relpath(hpath, ROOT), "n_records": len(records)})
    _write_csv("river_temp_daily_%s.csv" % plant, river,
               ["plant", "station_code", "day", "temp_mean_c", "temp_min_c", "temp_max_c", "n_obs"])

    wpath = os.path.join(RAW, "openmeteo_prev_%s_%s_%s_%s.json.gz" % (openmeteo.MODEL, plant, START, END))
    if refresh or not os.path.exists(wpath):
        _, pages = openmeteo.fetch(float(p["lat"]), float(p["lon"]), START, END)
        wpath = _freeze(os.path.basename(wpath)[:-8], pages)
    payload = _thaw(wpath)[0]["body"]
    weather = [dict(r, plant=plant, model=openmeteo.MODEL) for r in openmeteo.daily_from_previous_runs(payload)]
    prov.append({"source": "openmeteo_previous_runs", "url": openmeteo.BASE + "?models=" + openmeteo.MODEL,
                 "sha256": _sha256(wpath), "license": openmeteo.LICENSE,
                 "file": os.path.relpath(wpath, ROOT), "n_records": len(payload["hourly"]["time"])})
    _write_csv("weather_forecast_%s.csv" % plant, weather,
               ["plant", "model", "valid_day", "lead_days", "temp_mean_c", "temp_max_c", "n_hours"])
    with open(os.path.join(DERIVED, "provenance_%s.json" % plant), "w", encoding="utf-8") as f:
        json.dump(prov, f, ensure_ascii=False, indent=1)

    out.update(river_days=len(river), weather_rows=len(weather), provenance=len(prov))
    out["summer_days"] = summer_counts(river)
    out["lead_days"] = lead_counts(weather)

    out["clickhouse_loaded"] = False
    if not db:
        out["clickhouse"] = "non demandé (--files-only) : données seulement dans data/derived/"
    elif ch.available():
        ch.insert_rows("amont.plants", [dict(p, threshold_reg_c=_num(p["threshold_reg_c"]),
                                              threshold_proxy_c=_num(p["threshold_proxy_c"]),
                                              lat=float(p["lat"]), lon=float(p["lon"]))])
        # outages est un MergeTree simple : rechargement = effacer la centrale puis réinsérer (pas de doublons).
        ch.query("DELETE FROM amont.outages WHERE plant = '%s'" % plant.replace("'", ""))
        ch.insert_rows("amont.outages", [o for o in read_outages() if o.get("plant") == plant])
        ch.insert_rows("amont.river_temp_daily", _clean(river))
        ch.insert_rows("amont.weather_forecast", _clean(weather))
        ch.insert_rows("amont.provenance", prov)
        # Tables ReplacingMergeTree : fusion forcée pour que le brut (sans FINAL) n'ait pas de doublons non plus.
        for t in ("plants", "river_temp_daily", "weather_forecast", "provenance"):
            ch.query("OPTIMIZE TABLE amont.%s FINAL" % t)
        out["clickhouse"] = "chargé"
        out["clickhouse_loaded"] = True
    else:
        out["clickhouse"] = "non joignable : données seulement dans data/derived/"
    return out


def _num(v):
    return float(v) if str(v).strip() else None


def _clean(rows):
    """Lignes sans valeur (NaN) écartées : jamais de 0 à la place d'un manque."""
    import math
    return [r for r in rows if not (isinstance(r.get("temp_mean_c"), float) and math.isnan(r["temp_mean_c"]))]


def summer_counts(river):
    c = {}
    for r in river:
        if 6 <= r["day"].month <= 9:
            c[r["day"].year] = c.get(r["day"].year, 0) + 1
    return dict(sorted(c.items()))


def lead_counts(weather):
    import math
    c = {}
    for r in weather:
        if not math.isnan(r["temp_mean_c"]):
            c[r["lead_days"]] = c.get(r["lead_days"], 0) + 1
    return dict(sorted(c.items()))
