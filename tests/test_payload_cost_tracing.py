import json
import os

import pytest

from amont import cost, payload, tracing

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "payload_2023-08-20.json")


def test_fixture_respects_contract():
    with open(FIXTURE, encoding="utf-8") as f:
        p = json.load(f)
    assert payload.validate(p) == []
    assert p["fixture"] is True  # valeurs synthétiques, jamais présentées comme une prévision


def test_contract_rejects_lookahead_scores():
    with open(FIXTURE, encoding="utf-8") as f:
        p = json.load(f)
    p["scores"][0]["max_target_date"] = p["as_of"]
    assert any("as_of" in e for e in payload.validate(p))


def test_contract_rejects_bad_probability():
    with open(FIXTURE, encoding="utf-8") as f:
        p = json.load(f)
    p["horizons"][0]["p_proxy"] = 1.5
    assert payload.validate(p)


def test_cost_is_computed_in_code():
    d = cost.cost_details("mistral-large-4-0", {"prompt_tokens": 1_000_000, "completion_tokens": 1_000_000})
    assert d["input"] == pytest.approx(0.7)
    assert d["output"] == pytest.approx(2.1)
    assert d["total"] == pytest.approx(2.8)


def test_cost_unknown_model_is_an_error():
    with pytest.raises(KeyError):
        cost.cost_details("modele-inconnu", {"prompt_tokens": 1, "completion_tokens": 1})


def test_noop_tracer_without_keys(monkeypatch):
    for k in ("LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY", "LANGFUSE_HOST"):
        monkeypatch.delenv(k, raising=False)
    t = tracing.get_tracer()
    assert t.enabled is False
    with t.span("timestral.forecast", kind="tool", input={"h": 10}):
        pass
    assert t.spans[0]["name"] == "timestral.forecast"
