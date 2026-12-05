"""Un rechargement ne doit pas multiplier les lignes (constat du noyau à 14:36 : river_temp_daily ×9 en brut)."""

import amont.load as load_mod
from amont import ch


def test_reload_deletes_outages_and_merges_replacing_tables(monkeypatch):
    calls = []
    monkeypatch.setattr(ch, "available", lambda timeout=3: True)
    monkeypatch.setattr(ch, "insert_rows", lambda table, rows: calls.append(("insert", table)))
    monkeypatch.setattr(ch, "query", lambda sql: calls.append(("sql", sql)) or "")
    out = load_mod.load("golfech", db=True)
    assert out["clickhouse_loaded"]
    sqls = [c[1] for c in calls if c[0] == "sql"]
    # outages est un MergeTree simple : on efface la centrale avant de réinsérer
    delete = [i for i, c in enumerate(calls) if c[0] == "sql" and c[1].startswith("DELETE FROM amont.outages")]
    insert = [i for i, c in enumerate(calls) if c == ("insert", "amont.outages")]
    assert delete and insert and delete[0] < insert[0]
    assert "plant = 'golfech'" in calls[delete[0]][1]
    # tables ReplacingMergeTree : fusion forcée, le brut ne garde pas de doublons
    for t in ("plants", "river_temp_daily", "weather_forecast", "provenance"):
        assert "OPTIMIZE TABLE amont.%s FINAL" % t in sqls
