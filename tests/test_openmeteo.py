import math
from datetime import date

import pytest

from amont import openmeteo


def payload():
    times = ["2022-08-01T%02d:00" % h for h in range(24)] + ["2022-08-02T%02d:00" % h for h in range(24)]
    hourly = {"time": times}
    for n in range(1, 8):
        vals = [float(n)] * 24 + [float(10 * n)] * 24
        hourly["temperature_2m_previous_day%d" % n] = vals
    hourly["temperature_2m_previous_day3"][30] = None
    hourly["temperature_2m_previous_day5"] = [None] * 48
    return {"hourly": hourly}


def test_previous_dayN_becomes_lead_days_N():
    rows = openmeteo.daily_from_previous_runs(payload())
    idx = {(r["valid_day"], r["lead_days"]): r for r in rows}
    assert sorted({r["lead_days"] for r in rows}) == list(range(1, 8))
    assert idx[(date(2022, 8, 1), 2)]["temp_mean_c"] == pytest.approx(2.0)
    assert idx[(date(2022, 8, 2), 7)]["temp_mean_c"] == pytest.approx(70.0)


def test_nulls_are_nan_never_zero():
    rows = openmeteo.daily_from_previous_runs(payload())
    idx = {(r["valid_day"], r["lead_days"]): r for r in rows}
    # one missing hour: mean over the 23 others, n_hours = 23
    assert idx[(date(2022, 8, 2), 3)]["n_hours"] == 23
    assert idx[(date(2022, 8, 2), 3)]["temp_mean_c"] == pytest.approx(30.0)
    # all missing: NaN, not 0
    assert math.isnan(idx[(date(2022, 8, 1), 5)]["temp_mean_c"])
    assert idx[(date(2022, 8, 1), 5)]["n_hours"] == 0


def test_covariate_for_horizon_h_uses_previous_day_h_plus_1():
    assert openmeteo.covariate_lead(1) == 2
    assert openmeteo.covariate_lead(6) == 7
    assert openmeteo.covariate_lead(7) is None  # previous_day8 does not exist
    rows = openmeteo.daily_from_previous_runs(payload())
    index = openmeteo.index_rows(rows)
    # issue on 2022-07-31, horizon 1 targets 2022-08-01, read from previous_day2 (run issued the day before)
    assert openmeteo.covariate_value(index, date(2022, 7, 31), 1) == pytest.approx(2.0)
    assert openmeteo.covariate_value(index, date(2022, 7, 31), 2) == pytest.approx(30.0)
    assert math.isnan(openmeteo.covariate_value(index, date(2022, 7, 31), 8))
