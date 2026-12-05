"""Défauts de l'adversaire (J1) : contexte vide → refus ; covariable remplie sur le contexte (sans fuite)."""

import math
from datetime import date, timedelta

import pytest

from amont import ch, cli, forecast


def series(start, n, value=20.0):
    return {start + timedelta(days=i): value for i in range(n)}


# --- Défaut critique : jamais de prévision sur un contexte sans mesures ----------------------------------------

def test_context_check_refuses_series_that_stops_long_before_issue():
    river = series(date(2021, 6, 1), 862)  # s'arrête le 2023-10-10, comme la vraie série
    days, ctx = forecast.build_context(river, date(2026, 7, 15))
    with pytest.raises(forecast.ContextInsufficient) as exc:
        forecast.check_context(days, ctx, date(2026, 7, 15))
    assert "0" in str(exc.value)


def test_context_check_refuses_too_few_recent_days():
    river = series(date(2021, 6, 1), 4)  # 4 jours observés sur 365 (émission 2021-06-05)
    days, ctx = forecast.build_context(river, date(2021, 6, 5))
    with pytest.raises(forecast.ContextInsufficient):
        forecast.check_context(days, ctx, date(2021, 6, 5))


def test_context_check_refuses_stale_last_measurement():
    issue = date(2023, 8, 20)
    river = series(issue - timedelta(days=200), 197)  # dernière mesure le 2023-08-16, 4 jours avant
    days, ctx = forecast.build_context(river, issue)
    with pytest.raises(forecast.ContextInsufficient) as exc:
        forecast.check_context(days, ctx, issue)
    assert "2023-08-16" in str(exc.value)


def test_context_check_reports_observed_days_and_last_measurement():
    issue = date(2023, 8, 20)
    river = series(issue - timedelta(days=100), 100)
    days, ctx = forecast.build_context(river, issue)
    info = forecast.check_context(days, ctx, issue)
    assert info == {"observed": 100, "observed_recent": 90, "last_obs": issue - timedelta(days=1)}


def _wire(monkeypatch, river):
    monkeypatch.setattr(ch, "available", lambda timeout=3: True)
    stored, called = [], []
    monkeypatch.setattr(ch, "insert_rows", lambda table, rows: stored.extend(rows))
    monkeypatch.setattr(cli, "_read_river", lambda plant: river)
    monkeypatch.setattr(cli, "_read_weather_index", lambda plant: {})

    def fake_quantiles(contexts, known, horizon, size):
        called.append(contexts)
        return [[[float(i) for i in range(21)] for _ in range(horizon)] for _ in contexts]

    monkeypatch.setattr(forecast, "timestral_quantiles", fake_quantiles)
    return stored, called


@pytest.mark.parametrize("as_of", ["2026-07-15", "2021-06-05"])
def test_forecast_cli_refuses_empty_context_and_inserts_nothing(monkeypatch, capsys, as_of):
    stored, called = _wire(monkeypatch, cli._read_river("golfech"))  # la vraie série figée (2021-06-01 → 2023-10-10)
    rc = cli.main(["forecast", "--plant", "golfech", "--as-of", as_of])
    assert rc == cli.EXIT_BAD_CONTEXT and rc != 0
    assert stored == [] and called == []  # ni inférence ni ligne insérée
    assert "REFUS" in capsys.readouterr().err


def test_forecast_cli_stores_observed_days_and_last_measurement(monkeypatch):
    river = cli._read_river("golfech")
    stored, called = _wire(monkeypatch, river)
    assert cli.main(["forecast", "--plant", "golfech", "--as-of", "2023-08-20"]) == 0
    assert len(stored) == 10 and len(called) == 1
    observed = sum(1 for i in range(1, 366) if (date(2023, 8, 20) - timedelta(days=i)) in river)
    assert all(r["context_days"] == observed for r in stored)
    assert all(r["context_last_obs"] == "2023-08-19" for r in stored)


# --- Défaut haut : la covariable doit être visible sur le contexte ---------------------------------------------

def test_known_covariate_fills_context_with_previous_day1_without_leak():
    issue = date(2023, 8, 20)
    ctx_days = [issue - timedelta(days=3), issue - timedelta(days=2), issue - timedelta(days=1)]
    idx = {
        (issue - timedelta(days=3), 1): 21.0,
        (issue - timedelta(days=2), 2): 77.0,  # lead 2 : ignoré sur le contexte (on prend previous_day1)
        (issue - timedelta(days=1), 1): 23.0,
        (issue, 1): 99.0,  # jour D : hors contexte
        (issue + timedelta(days=1), 2): 30.0,  # h=1 → previous_day2
    }
    row = forecast.build_known_covariate(idx, issue, ctx_days, horizon=10)
    assert len(row) == 3 + 11
    assert row[0] == pytest.approx(21.0)
    assert math.isnan(row[1])  # pas de previous_day1 ce jour-là → NaN, jamais 0
    assert row[2] == pytest.approx(23.0)
    assert row[3] == pytest.approx(99.0)  # pas 0 = jour D : previous_day1 (run émis D-1, connu à D)
    assert row[4] == pytest.approx(30.0)  # pas 1 = D+1 : previous_day2
    assert 77.0 not in row


def test_known_covariate_context_is_mostly_filled_on_real_data():
    issue = date(2023, 8, 20)
    weather = cli._read_weather_index("golfech")
    days, _ = forecast.build_context(cli._read_river("golfech"), issue)
    row = forecast.build_known_covariate(weather, issue, days, horizon=10)
    ctx_part = row[:len(days)]
    assert sum(1 for v in ctx_part if not math.isnan(v)) >= 300


def test_forecast_cli_without_covariate_passes_none_and_labels_it(monkeypatch):
    river = cli._read_river("golfech")
    stored, _ = _wire(monkeypatch, river)
    seen = {}

    def fake_quantiles(contexts, known, horizon, size):
        seen["known"] = known
        return [[[float(i) for i in range(21)] for _ in range(horizon)] for _ in contexts]

    monkeypatch.setattr(forecast, "timestral_quantiles", fake_quantiles)
    assert cli.main(["forecast", "--plant", "golfech", "--as-of", "2023-08-20", "--covariate", "none"]) == 0
    assert seen["known"] is None
    assert all(r["covariate"] == "none" for r in stored)
