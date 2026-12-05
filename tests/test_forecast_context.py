import math
from datetime import date, timedelta

import pytest

from amont import forecast


def series(start, n, value=20.0):
    return {start + timedelta(days=i): value + i * 0.01 for i in range(n)}


def test_context_is_strictly_before_issue_date():
    s = series(date(2022, 1, 1), 800)
    issue = date(2023, 8, 20)
    days, ctx = forecast.build_context(s, issue, length=365)
    assert len(ctx) == 365
    assert max(days) == issue - timedelta(days=1)
    assert all(d < issue for d in days)
    assert ctx[-1] == pytest.approx(s[issue - timedelta(days=1)])


def test_missing_days_are_nan_not_zero():
    s = series(date(2023, 1, 1), 300)
    del s[date(2023, 8, 1)]
    days, ctx = forecast.build_context(s, date(2023, 8, 20), length=365)
    assert math.isnan(ctx[days.index(date(2023, 8, 1))])
    assert math.isnan(ctx[0])  # before the start of the series


def test_known_covariate_row_length_and_alignment():
    idx = {(date(2023, 8, 21), 2): 30.0, (date(2023, 8, 19), 1): 99.0}
    row = forecast.build_known_covariate(idx, date(2023, 8, 20), context_days=[date(2023, 8, 19)], horizon=10)
    assert len(row) == 1 + 10
    assert row[0] == pytest.approx(99.0)  # context day D-1 → previous_day1 (run issued D-2, no leak)
    assert row[1] == pytest.approx(30.0)  # h=1 → previous_day2 at D+1
    assert all(math.isnan(v) for v in row[7:])  # h ≥ 7 → no previous_day8


def test_forecast_rows_shape():
    q = [[float(i) for i in range(21)] for _ in range(10)]
    rows = forecast.forecast_rows(q, plant="golfech", issue_date=date(2023, 8, 20), model_size="28M",
                                  model_revision="abc", run_id="r1", run_kind="udf", context_days=365,
                                  sql_sha256="x")
    assert len(rows) == 10
    assert rows[0]["target_date"] == "2023-08-21" and rows[-1]["horizon"] == 10
    assert all(r["model_size"] == "28M" and r["method"] == "timestral" for r in rows)
    assert len(rows[0]["quantile_values"]) == 21


def test_forecast_refuses_without_timestral(monkeypatch):
    monkeypatch.setattr(forecast, "_load_forecaster", lambda size: (_ for _ in ()).throw(
        forecast.ForecastUnavailable("timestral absent")))
    with pytest.raises(forecast.ForecastUnavailable):
        forecast.timestral_quantiles([[1.0] * 365], None, 10, "28M")
