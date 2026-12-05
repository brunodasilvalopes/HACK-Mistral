import os

import pytest
from agent_helpers import FakeCH

from amont import agents, ch, tracing

REFUSED = [
    "SELECT * FROM url('http://exemple.invalid/x.csv', CSV)",
    "SELECT timestralForecast(1)",
    "SELECT * FROM amont.forecasts; DROP TABLE amont.forecasts",
    "INSERT INTO amont.approvals VALUES ('x')",
    "SELECT * FROM system.users",
    "SELECT * FROM file('/etc/passwd')",
    "SELECT * FROM remote('h', db.t)",
    "SELECT * FROM amont.approvals",
    "ALTER TABLE amont.forecasts DELETE WHERE 1",
    "SELECT * FROM s3('https://b/x')",
]


@pytest.mark.parametrize("sql", REFUSED)
def test_filter_refuses(sql):
    with pytest.raises(agents.SqlRefused):
        agents.check_sql(sql)


def test_data_sql_passes_filter_and_runs_readonly():
    agents.check_sql(agents.DATA_SQL)
    fake = FakeCH()
    agents.data_agent(fake, "golfech", "2023-08-20")
    sql, params, readonly = fake.queries[0]
    assert readonly is True and params == {"plant": "golfech", "as_of": "2023-08-20"}


def test_secrets_never_in_span_inputs(monkeypatch):
    monkeypatch.setenv("MISTRAL_API_KEY", "valeur-de-test-0123456789")
    t = tracing.NoopTracer()
    with t.span("data", input={"echo": "cle=valeur-de-test-0123456789"}) as s:
        s["output"] = "valeur-de-test-0123456789"
    assert "valeur-de-test" not in str(t.events())


@pytest.mark.skipif(not ch.available(), reason="ClickHouse non joignable")
def test_clickhouse_readonly_refuses_writes():
    with pytest.raises(RuntimeError):
        ch.query_json("INSERT INTO amont.approvals (run_id) VALUES ('test-readonly')", readonly=True)
    with pytest.raises(RuntimeError):
        ch.query_json("SELECT * FROM url('http://127.0.0.1:1/x', CSV, 'a String')", readonly=True)


COMMA_AND_HIDDEN = [
    "SELECT * FROM amont.risk AS r, amont.approvals AS a",
    "SELECT * FROM amont.risk r,amont.runs",
    "SELECT * FROM amont.risk, approvals",
    "SELECT * FROM amont.risk WHERE run_id IN (SELECT run_id FROM amont.risk, amont.agent_outputs)",
    "SELECT (SELECT count() FROM amont.risk) AS n, amont.approvals.run_id FROM amont.risk",
    "SELECT * FROM amont.risk LEFT ARRAY JOIN amont.approvals",
]


@pytest.mark.parametrize("sql", COMMA_AND_HIDDEN)
def test_filter_checks_every_table_not_only_the_first(sql):
    with pytest.raises(agents.SqlRefused):
        agents.check_sql(sql)


@pytest.mark.parametrize("sql", [agents.DATA_SQL, agents.SCORES_SQL % "2023-08-20",
                                 "SELECT r.q50 FROM amont.risk AS r, amont.forecasts AS f WHERE r.run_id = f.run_id"])
def test_filter_accepts_allowed_queries(sql):
    agents.check_sql(sql)
