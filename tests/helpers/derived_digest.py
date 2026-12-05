"""Empreinte des lignes dérivées (Hub'Eau + Open-Meteo) calculées depuis data/raw, sans rien écrire.

Lancé par test_derived_stable.py sous plusieurs interpréteurs : l'empreinte doit être la même partout.
Usage : python derived_digest.py <racine du dépôt>
"""

import glob
import hashlib
import os
import sys

root = sys.argv[1]
sys.path.insert(0, os.path.join(root, "src"))

from amont import hubeau, openmeteo  # noqa: E402
from amont.load import _thaw  # noqa: E402

h = hashlib.sha256()
for path in sorted(glob.glob(os.path.join(root, "data", "raw", "hubeau_*.json.gz"))):
    records = [r for d in _thaw(path) for r in d["body"]["data"]]
    for r in hubeau.daily_from_hourly(records):
        h.update(repr((str(r["day"]), r["temp_mean_c"], r["temp_min_c"], r["temp_max_c"], r["n_obs"])).encode())
for path in sorted(glob.glob(os.path.join(root, "data", "raw", "openmeteo_*.json.gz"))):
    for r in openmeteo.daily_from_previous_runs(_thaw(path)[0]["body"]):
        h.update(repr((str(r["valid_day"]), r["lead_days"], r["temp_mean_c"], r["temp_max_c"])).encode())
print(h.hexdigest())
