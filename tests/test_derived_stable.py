"""Les CSV dérivés suivis par git doivent être identiques quel que soit le Python ≥ 3.9 utilisé."""

import math
import os
import subprocess
import sys

import pytest

from amont import hubeau, openmeteo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HELPER = os.path.join(ROOT, "tests", "helpers", "derived_digest.py")
SYSTEM_PY = "/usr/bin/python3"


def test_hubeau_mean_is_correctly_rounded():
    vals = [0.1] * 10
    records = [{"date_mesure_temp": "2022-08-01", "heure_mesure_temp": "%02d:00:00" % i, "resultat": v}
               for i, v in enumerate(vals)]
    assert hubeau.daily_from_hourly(records)[0]["temp_mean_c"] == math.fsum(vals) / len(vals)


def test_openmeteo_mean_is_correctly_rounded():
    vals = [0.1] * 10 + [None] * 14
    payload = {"hourly": {"time": ["2022-08-01T%02d:00" % i for i in range(24)],
                          "temperature_2m_previous_day1": vals}}
    row = [r for r in openmeteo.daily_from_previous_runs(payload) if r["lead_days"] == 1][0]
    assert row["temp_mean_c"] == math.fsum([0.1] * 10) / 10


@pytest.mark.skipif(not os.path.exists(SYSTEM_PY), reason="pas de Python système à comparer")
def test_same_derived_rows_across_interpreters():
    digests = set()
    for py in (sys.executable, SYSTEM_PY):
        out = subprocess.run([py, "-I", HELPER, ROOT], capture_output=True, text=True, timeout=120)
        assert out.returncode == 0, out.stderr[-500:]
        digests.add(out.stdout.strip())
    assert len(digests) == 1
