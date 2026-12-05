"""Une question sur une centrale absente de config/plants.csv ne reçoit jamais une réponse sur une autre centrale."""

import json

from agent_helpers import FakeCH, fake_llm, good_payload

from amont import agents, tracing


def _ask(question, plan_json, known=("golfech",)):
    t = tracing.NoopTracer()
    out = agents.ask(question, "2023-08-20", FakeCH(), t, llm=fake_llm([plan_json, "texte"]), known_plants=known,
                     fixture_payload=good_payload())
    return out, t


def test_llm_names_uncovered_plant_gives_needs_human():
    out, t = _ask("Et pour Bugey, risque cette semaine ?", json.dumps({"plant": "bugey", "note": "Bugey"}))
    assert out["status"] == "needs_human"
    assert out["payload"] is None
    assert "non couverte" in out["text"] and "bugey" in out["text"].lower()
    assert out["plant"] == "bugey" and out["text"].startswith("Pas de proposition")
    assert [o["agent"] for o in out["outputs"]] == ["orchestrator", "data", "forecast", "critic", "writer"]
    assert "non couverte" in out["verdict"]["reason"]
    for n in ("orchestrator", "data", "forecast", "critic", "guardrail", "writer"):
        assert n in [s["name"] for s in t.spans]


def test_question_names_uncovered_plant_even_if_llm_says_golfech():
    out, _ = _ask("Risque pour Tricastin demain ?", json.dumps({"plant": "golfech", "note": "x"}))
    assert out["status"] == "needs_human" and out["payload"] is None
    assert "tricastin" in out["text"].lower()


def test_no_llm_question_on_uncovered_plant():
    t = tracing.NoopTracer()
    out = agents.ask("Et pour Bugey ?", "2023-08-20", FakeCH(), t, llm=None, known_plants=("golfech",),
                     fixture_payload=good_payload())
    assert out["status"] == "needs_human" and out["payload"] is None


def test_covered_plant_still_works():
    out, _ = _ask("Quel risque pour Golfech ?", json.dumps({"plant": "golfech", "note": "ok"}))
    assert out["plant"] == "golfech" and out["payload"] is not None


def test_question_without_plant_defaults_to_single_covered_plant():
    out, _ = _ask("Quel risque cette semaine ?", json.dumps({"note": "?"}))
    assert out["plant"] == "golfech" and out["payload"] is not None
