import pytest
from agent_helpers import FakeCH

from amont import agents


def test_approve_adds_one_row():
    ch = FakeCH(runs={"ask-abc"})
    row = agents.approve(ch, "ask-abc", by="bruno")
    assert ch.inserts == [("amont.approvals", [row])]
    assert row["decision"] == "approved" and row["decided_by"] == "bruno"


def test_refuse():
    ch = FakeCH(runs={"ask-abc"})
    assert agents.approve(ch, "ask-abc", by="bruno", refuse=True)["decision"] == "refused"


def test_unknown_run_writes_nothing():
    ch = FakeCH()
    with pytest.raises(LookupError):
        agents.approve(ch, "ask-inconnu", by="bruno")
    assert ch.inserts == []


def test_by_is_required():
    with pytest.raises(ValueError):
        agents.approve(FakeCH(runs={"r"}), "r", by=" ")


def test_run_id_is_a_query_parameter_not_concatenated():
    ch = FakeCH(runs={"r"})
    agents.approve(ch, "r", by="bruno")
    sql, params, _ = ch.queries[0]
    assert "{rid:String}" in sql and params == {"rid": "r"}


def test_cannot_approve_a_needs_human_run():
    ch = FakeCH(runs={"ask-blocked": "needs_human"})
    with pytest.raises(ValueError):
        agents.approve(ch, "ask-blocked", by="bruno")
    assert ch.inserts == []


def test_can_refuse_a_needs_human_run():
    ch = FakeCH(runs={"ask-blocked": "needs_human"})
    assert agents.approve(ch, "ask-blocked", by="bruno", refuse=True)["decision"] == "refused"


def test_second_decision_on_same_run_is_refused():
    ch = FakeCH(runs={"ask-abc"}, decided={"ask-abc"})
    with pytest.raises(ValueError):
        agents.approve(ch, "ask-abc", by="bruno")
    assert ch.inserts == []
