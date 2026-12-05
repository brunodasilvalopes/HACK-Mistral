"""`amont accept-j1` : l'acceptation du J1 en une commande, honnête tant que les blocages humains ne sont pas levés."""

import json

from amont import acceptance, ch, cli

SHA = acceptance.TIMESTRAL[1]
HEADER = "date\trepo\tsha\tskillspector\tscore\theuristics\tstatus\n"


def write_vetted(tmp_path, *lines):
    p = tmp_path / "vetted.tsv"
    p.write_text(HEADER + "".join(lines), encoding="utf-8")
    return str(p)


def test_vet_status_blocked_then_approved_last_line_wins(tmp_path):
    blocked = "2026-12-05\tmistralai/timestral\t%s\tDO_NOT_INSTALL/llm\t51\t0\tblocked\n" % SHA
    approved = "2026-12-05\tmistralai/timestral\t%s\tDO_NOT_INSTALL/llm(override: relu)\t51\t0\tapproved\n" % SHA
    assert acceptance.vet_status(*acceptance.TIMESTRAL, path=write_vetted(tmp_path, blocked)) == "blocked"
    assert acceptance.vet_status(*acceptance.TIMESTRAL, path=write_vetted(tmp_path, blocked, approved)) == "approved"


def test_vet_status_other_commit_does_not_count(tmp_path):
    other = "2026-12-05\tmistralai/timestral\t%s\tSAFE\t0\t0\tapproved\n" % ("0" * 40)
    assert acceptance.vet_status(*acceptance.TIMESTRAL, path=write_vetted(tmp_path, other)) == "absent"


def test_preflight_names_the_three_blockers_without_printing_host(monkeypatch, tmp_path):
    monkeypatch.setenv("CLICKHOUSE_HOST", "http://secret-host.example:8123")
    monkeypatch.setattr(ch, "available", lambda timeout=3: False)
    monkeypatch.setattr(acceptance, "timestral_installed", lambda: False)
    blocked = "2026-12-05\tmistralai/timestral\t%s\tDO_NOT_INSTALL/llm\t51\t0\tblocked\n" % SHA
    items = acceptance.preflight(vetted_path=write_vetted(tmp_path, blocked))
    assert [i["ok"] for i in items] == [False, False, False]
    text = json.dumps(items, ensure_ascii=False)
    assert "vet-approve mistralai/timestral " + SHA in text
    assert "secret-host" not in text


def test_river_check_needs_90_summer_days_in_2022_and_2023():
    ok = acceptance.river_check([{"y": 2022, "n": "122"}, {"y": 2023, "n": "122"}])
    short = acceptance.river_check([{"y": 2022, "n": "122"}, {"y": 2023, "n": "89"}])
    assert ok["ok"] and not short["ok"]


def test_weather_check_needs_lead_1_to_7_about_860_days():
    full = [{"lead_days": h, "n": "862"} for h in range(1, 8)]
    assert acceptance.weather_check(full)["ok"]
    assert not acceptance.weather_check(full[:6])["ok"]
    assert not acceptance.weather_check([dict(r, n="12") for r in full])["ok"]


def test_provenance_check_counts_rows_with_license():
    assert acceptance.provenance_check([{"n": "2"}])["ok"]
    assert not acceptance.provenance_check([{"n": "1"}])["ok"]


def test_forecast_check_wants_10_then_20():
    assert acceptance.forecast_check([0, 10, 20])["ok"]
    assert not acceptance.forecast_check([0, 0, 0])["ok"]
    assert not acceptance.forecast_check([0, 10, 10])["ok"]


def test_ss_check_only_loopback_for_8123_and_9000():
    good = ("State Recv-Q Send-Q Local Address:Port Peer Address:Port\n"
            "LISTEN 0 4096 127.0.0.1:8123 0.0.0.0:*\nLISTEN 0 4096 127.0.0.1:9000 0.0.0.0:*\n"
            "LISTEN 0 128 0.0.0.0:22 0.0.0.0:*\n")
    open_to_world = good + "LISTEN 0 4096 0.0.0.0:9000 0.0.0.0:*\n"
    nothing = "State Recv-Q Send-Q Local Address:Port Peer Address:Port\nLISTEN 0 128 0.0.0.0:22 0.0.0.0:*\n"
    assert acceptance.ss_check(good)["ok"]
    assert not acceptance.ss_check(open_to_world)["ok"]
    assert not acceptance.ss_check(nothing)["ok"]
    # 8123 doit écouter (ClickHouse en service) ; 9000 non publié = non exposé, accepté ; publié ailleurs = refusé
    only_http = nothing + "LISTEN 0 4096 127.0.0.1:8123 0.0.0.0:*\n"
    assert acceptance.ss_check(only_http)["ok"]
    assert not acceptance.ss_check(only_http + "LISTEN 0 4096 [::]:9000 [::]:*\n")["ok"]
    assert not acceptance.ss_check(nothing + "LISTEN 0 4096 0.0.0.0:8123 0.0.0.0:*\n")["ok"]


def test_remote_ss_local_runs_ss_here_without_ssh(monkeypatch):
    calls = []

    class Res:
        returncode, stdout = 0, "LISTEN 0 1 127.0.0.1:8123 0.0.0.0:*\n"

    monkeypatch.setattr(acceptance.subprocess, "run", lambda cmd, **k: calls.append(cmd) or Res())
    assert "8123" in acceptance.remote_ss("local")
    assert calls == [["ss", "-ltn"]]


def test_p_exceed_check_compares_sql_with_python():
    good = acceptance.p_exceed_check(lambda sql: '{"a":0.5,"b":0.99,"c":0.01}\n')
    bad = acceptance.p_exceed_check(lambda sql: '{"a":0.4,"b":0.99,"c":0.01}\n')
    assert good["ok"] and not bad["ok"]


def test_files_check_finds_the_repo_files():
    assert acceptance.files_check()["ok"]


def test_accept_j1_without_clickhouse_reports_unverified_and_exits_4(monkeypatch, capsys, tmp_path):
    monkeypatch.setattr(ch, "available", lambda timeout=3: False)
    monkeypatch.setattr(acceptance, "timestral_installed", lambda: False)
    monkeypatch.setenv("AMONT_VETTED_TSV", write_vetted(tmp_path))

    def no_db(*a, **k):
        raise AssertionError("aucune requête sans ClickHouse")

    monkeypatch.setattr(ch, "query", no_db)
    monkeypatch.setattr(acceptance, "remote_ss", lambda host: None)
    assert cli.main(["accept-j1", "--run"]) == 4
    out = capsys.readouterr().out
    assert "BLOQUÉ" in out and "NON VÉRIFIÉ" in out and "ACCEPTATION J1 : NON" in out


def test_accept_j1_all_green_with_fake_clickhouse(monkeypatch, capsys, tmp_path):
    approved = "2026-12-05\tmistralai/timestral\t%s\tx\t51\t0\tapproved\n" % SHA
    monkeypatch.setenv("AMONT_VETTED_TSV", write_vetted(tmp_path, approved))
    monkeypatch.setattr(ch, "available", lambda timeout=3: True)
    monkeypatch.setattr(acceptance, "timestral_installed", lambda: True)
    state = {"forecasts": 0}
    answers = {
        "river_temp_daily": '{"y":2022,"n":"122"}\n{"y":2023,"n":"122"}\n',
        "weather_forecast": "".join('{"lead_days":%d,"n":"862"}\n' % h for h in range(1, 8)),
        "provenance": '{"n":"2"}\n',
    }

    def fake_query(sql):
        if "amont_p_exceed(" in sql:
            return '{"a":0.5,"b":0.99,"c":0.01}\n'
        for table, ans in answers.items():
            if "amont." + table in sql:
                return ans
        assert "amont.forecasts" in sql
        return '{"n":"%d"}\n' % state["forecasts"]

    def fake_forecast(args):
        state["forecasts"] += 10
        return 0

    monkeypatch.setattr(ch, "query", fake_query)
    monkeypatch.setattr(cli, "cmd_forecast", fake_forecast)
    monkeypatch.setattr(cli, "cmd_init_db", lambda args: 0)
    monkeypatch.setattr(cli, "cmd_load", lambda args: 0)
    monkeypatch.setattr(acceptance, "remote_ss",
                        lambda host: "LISTEN 0 1 127.0.0.1:8123 0.0.0.0:*\nLISTEN 0 1 127.0.0.1:9000 0.0.0.0:*\n")
    assert cli.main(["accept-j1", "--run"]) == 0
    assert "ACCEPTATION J1 : OUI" in capsys.readouterr().out


def test_preflight_approved_but_not_installed_names_unvetted_deps_and_consent(monkeypatch, tmp_path):
    """Défaut testeur n°1 : registre « approved » mais timestral absent → dire ce qui manque, sans rien installer."""
    monkeypatch.setattr(ch, "available", lambda timeout=3: False)
    monkeypatch.setattr(acceptance, "timestral_installed", lambda: False)
    monkeypatch.setattr(acceptance, "missing_runtime_deps", lambda: ["safetensors"])
    approved = "2026-12-05\tmistralai/timestral\t%s\tx(override: relu par l'équipe)\t51\t0\tapproved\n" % SHA
    items = acceptance.preflight(vetted_path=write_vetted(tmp_path, approved))
    assert [i["ok"] for i in items] == [True, False, False]
    inst = items[1]
    assert "safetensors" in inst["detail"]
    assert "Bruno" in inst["unblock"] and SHA in inst["unblock"]


def test_missing_runtime_deps_lists_only_absent_modules(monkeypatch):
    present = {"torch", "numpy", "huggingface_hub"}
    monkeypatch.setattr(acceptance, "find_spec", lambda name: object() if name in present else None)
    assert acceptance.missing_runtime_deps() == ["safetensors"]


def test_compose_check_requires_digest_and_loopback_for_8123_and_9000(tmp_path):
    """Défaut testeur n°3 : le compose ne publiait pas 9000, donc `ss` ne pouvait jamais passer."""
    ok = ("services:\n  clickhouse:\n    image: clickhouse/clickhouse-server:26.8.41.14@sha256:" + "a" * 64 + "\n"
          "    ports:\n      - \"127.0.0.1:8123:8123\"\n      - \"127.0.0.1:9000:9000\"\n")
    no_9000 = ok.replace("      - \"127.0.0.1:9000:9000\"\n", "")
    world = ok.replace("127.0.0.1:9000:9000", "9000:9000")
    moving_tag = ok.replace("26.8.41.14@sha256:" + "a" * 64, "26.8")
    for text, want in ((ok, True), (no_9000, True), (world, False), (moving_tag, False)):
        p = tmp_path / "compose.yaml"
        p.write_text(text, encoding="utf-8")
        assert acceptance.compose_check(str(p))["ok"] is want, text


def test_repo_compose_passes_compose_check():
    assert acceptance.compose_check()["ok"], acceptance.compose_check()["detail"]
