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
    idx = {(date(2023, 8, 21), 2): 30.0, (date(2023, 8, 19), 1): 99.0, (date(2023, 8, 20), 1): 55.0}
    row = forecast.build_known_covariate(idx, date(2023, 8, 20), context_days=[date(2023, 8, 19)], horizon=10)
    # Timestral prévoit à partir du pas qui suit le contexte (jour D) : D, D+1, …, D+10 → 11 pas futurs.
    assert len(row) == 1 + 11
    assert row[0] == pytest.approx(99.0)  # context day D-1 → previous_day1 (run issued D-2, no leak)
    assert row[1] == pytest.approx(55.0)  # step 0 = day D → previous_day1 (run issued D-1)
    assert row[2] == pytest.approx(30.0)  # step 1 = day D+1 → previous_day2 (run issued D-1)
    assert all(math.isnan(v) for v in row[8:])  # D+7… → previous_day8 n'existe pas


def _ordinal_weather(start, end):
    """Valeur = ordinal du jour VALIDE : la position de chaque valeur dit à quel jour elle se rapporte."""
    idx, d = {}, start
    while d <= end:
        for lead in range(1, 8):
            idx[(d, lead)] = float(d.toordinal())
        d += timedelta(days=1)
    return idx


def test_known_covariate_position_365_plus_i_is_day_d_plus_i():
    issue = date(2023, 8, 20)
    days, _ = forecast.build_context({}, issue, length=365)
    row = forecast.build_known_covariate(_ordinal_weather(date(2022, 1, 1), date(2023, 12, 31)), issue, days,
                                         horizon=10)
    assert len(row) == 365 + 11
    for k, d in enumerate(days):  # contexte : jour pour jour
        assert row[k] == d.toordinal()
    for i in range(0, 7):  # horizon : position 365+i = jour D+i (lead i+1 ≤ 7)
        assert row[365 + i] == (issue + timedelta(days=i)).toordinal()
    assert all(math.isnan(v) for v in row[365 + 7:])


class _StepForecaster:
    """Faux Timestral : la valeur de chaque quantile = indice du pas (0 = premier pas après le contexte).
    Reproduit les contrôles de forme de timestral (known = contexte + prediction_length)."""

    def __init__(self):
        self.calls = []

    def forecast(self, ctx, prediction_length, clip_nonnegative=True, known_covariates=None):
        import numpy as np

        b, v, t = ctx.shape
        if known_covariates is not None:
            assert known_covariates.shape[-1] == t + prediction_length
        self.calls.append(prediction_length)
        q = np.zeros((b, v, prediction_length, 21))
        for s in range(prediction_length):
            q[:, :, s, :] = float(s)

        class Out:
            quantiles = q

        return Out()


def test_target_date_is_last_context_day_plus_step_plus_one(monkeypatch):
    pytest.importorskip("numpy")
    fake = _StepForecaster()
    monkeypatch.setattr(forecast, "_load_forecaster", lambda size: fake)
    issue = date(2023, 8, 20)
    days, ctx = forecast.build_context(series(date(2022, 1, 1), 700), issue, length=365)
    known = forecast.build_known_covariate(_ordinal_weather(date(2022, 1, 1), date(2023, 12, 31)), issue, days)
    q = forecast.timestral_quantiles([ctx], [known], 10, "28M")[0]
    assert fake.calls == [11]  # pas 0 (jour D) à 10 (D+10)
    rows = forecast.forecast_rows(q, plant="golfech", issue_date=issue, model_size="28M", model_revision="abc",
                                  run_id="r1", run_kind="python", context_days=365, sql_sha256="")
    assert len(rows) == 10
    for r in rows:
        step = int(r["quantile_values"][10])
        assert date.fromisoformat(r["target_date"]) == days[-1] + timedelta(days=step + 1)
        assert r["horizon"] == step and r["target_date"] == (issue + timedelta(days=r["horizon"])).isoformat()


def test_timestral_quantiles_without_covariate_also_skips_day_d(monkeypatch):
    pytest.importorskip("numpy")
    fake = _StepForecaster()
    monkeypatch.setattr(forecast, "_load_forecaster", lambda size: fake)
    q = forecast.timestral_quantiles([[20.0] * 365], None, 10, "28M")[0]
    assert len(q) == 10 and [int(v[10]) for v in q] == list(range(1, 11))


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
