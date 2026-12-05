"""Garde-fous de la CLI : codes de sortie honnêtes, messages clairs, pas de calcul payé pour rien."""

import pytest

from amont import ch, cli, forecast
import amont.load as load_mod


def fake_load(loaded):
    def _load(plant, refresh=False, db=True):
        return {"plant": plant, "river_days": 1, "clickhouse_loaded": loaded,
                "clickhouse": "chargé" if loaded else "non joignable"}
    return _load


def test_load_exits_nonzero_when_clickhouse_unreachable(monkeypatch, capsys):
    monkeypatch.setattr(load_mod, "load", fake_load(False))
    assert cli.main(["load", "--plant", "golfech"]) == 4
    assert "ClickHouse" in capsys.readouterr().err


def test_load_exits_zero_when_clickhouse_loaded(monkeypatch):
    monkeypatch.setattr(load_mod, "load", fake_load(True))
    assert cli.main(["load", "--plant", "golfech"]) == 0


def test_load_files_only_is_an_explicit_choice(monkeypatch):
    calls = {}

    def _load(plant, refresh=False, db=True):
        calls["db"] = db
        return {"plant": plant, "clickhouse_loaded": False, "clickhouse": "non demandé"}

    monkeypatch.setattr(load_mod, "load", _load)
    assert cli.main(["load", "--plant", "golfech", "--files-only"]) == 0
    assert calls["db"] is False


def test_unknown_plant_is_a_clear_message(capsys):
    with pytest.raises(SystemExit) as exc:
        cli.main(["load", "--plant", "bugey"])
    assert exc.value.code == 2
    err = capsys.readouterr().err
    assert "bugey" in err and "golfech" in err and "Traceback" not in err


def test_invalid_date_is_a_clear_message(capsys):
    with pytest.raises(SystemExit) as exc:
        cli.main(["forecast", "--as-of", "2023-13-40"])
    assert exc.value.code == 2
    err = capsys.readouterr().err
    assert "2023-13-40" in err and "AAAA-MM-JJ" in err


def test_clickhouse_missing_host_is_a_clear_message(monkeypatch, capsys):
    monkeypatch.delenv("CLICKHOUSE_HOST", raising=False)
    assert cli.main(["init-db"]) == 4
    err = capsys.readouterr().err
    assert "CLICKHOUSE_HOST" in err


def test_forecast_checks_clickhouse_before_inference(monkeypatch):
    monkeypatch.setattr(ch, "available", lambda timeout=3: False)

    def boom(*a, **k):
        raise AssertionError("Timestral ne doit pas tourner si la prévision ne peut pas être stockée")

    monkeypatch.setattr(forecast, "timestral_quantiles", boom)
    monkeypatch.setattr(forecast, "_load_forecaster", boom)
    assert cli.main(["forecast", "--plant", "golfech", "--as-of", "2023-08-20", "--model", "28M"]) == 4


def test_forecast_refuses_branch_revision_before_anything(monkeypatch, capsys):
    monkeypatch.setenv("AMONT_TIMESTRAL_28M_REVISION", "main")
    monkeypatch.setattr(ch, "available", lambda timeout=3: True)
    assert cli.main(["forecast", "--plant", "golfech", "--as-of", "2023-08-20"]) == 3
    assert "jamais une branche" in capsys.readouterr().err


def test_forecast_with_clickhouse_but_no_timestral_refuses_and_stores_nothing(monkeypatch):
    monkeypatch.setattr(ch, "available", lambda timeout=3: True)
    stored = []
    monkeypatch.setattr(ch, "insert_rows", lambda table, rows: stored.append(rows))
    monkeypatch.setattr(forecast, "_load_forecaster", lambda size: (_ for _ in ()).throw(
        forecast.ForecastUnavailable("timestral absent")))
    assert cli.main(["forecast", "--plant", "golfech", "--as-of", "2023-08-20"]) == 3
    assert stored == []


def test_offline_ask_never_suggests_approve(monkeypatch, capsys):
    from amont import mistral
    monkeypatch.setattr(mistral, "available", lambda: False)
    monkeypatch.delenv("LANGFUSE_PUBLIC_KEY", raising=False)
    monkeypatch.delenv("LANGFUSE_SECRET_KEY", raising=False)
    assert cli.main(["ask", "Golfech ?", "--as-of", "2023-08-20", "--offline"]) == 0
    out = capsys.readouterr().out
    assert "approve" not in out
    assert "non stocké" in out
