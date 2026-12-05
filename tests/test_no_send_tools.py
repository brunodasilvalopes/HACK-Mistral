import os
import re

from agent_helpers import FakeCH, fake_llm, good_payload

from amont import agents, tracing

SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src", "amont")


def test_tool_registry_has_no_send_tool():
    assert agents.TOOLS == ("data", "forecast", "critic", "writer")


def test_no_send_library_in_source():
    pat = re.compile(r"smtplib|sendmail|twilio|webhook|slack_sdk|import\s+socket", re.I)
    for name in os.listdir(SRC):
        if name.endswith(".py"):
            with open(os.path.join(SRC, name), encoding="utf-8") as f:
                assert not pat.search(f.read()), name


def test_only_approve_writes_approvals():
    hits = []
    for name in os.listdir(SRC):
        if name.endswith(".py"):
            with open(os.path.join(SRC, name), encoding="utf-8") as f:
                body = f.read()
                if re.search(r"insert_rows\(\"amont\.approvals\"|INSERT INTO amont\.approvals", body, re.I):
                    hits.append(name)
    assert hits == ["agents.py"]
    with open(os.path.join(SRC, "agents.py"), encoding="utf-8") as f:
        text = f.read()
    assert text.count('insert_rows("amont.approvals"') == 1
    assert text.index('insert_rows("amont.approvals"') > text.index("def approve(")


def test_ask_never_writes_approvals():
    ch = FakeCH()
    agents.ask("q", "2023-08-20", ch, tracing.NoopTracer(), llm=fake_llm(['{}', "x"]), fixture_payload=good_payload())
    assert all(t != "amont.approvals" for t, _ in ch.inserts)
