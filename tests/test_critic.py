import json

from agent_helpers import FakeCH, fake_llm, good_payload, load_fixture

from amont import agents, tracing


def test_rigged_scores_give_needs_human():
    p = good_payload()
    for s in p["scores"]:
        if s["method"] == "timestral":
            s["mae"] = 9.9  # pire que la persistance partout
    v = agents.critic(p)
    assert v["status"] == "needs_human"
    assert v["ok_horizons"] == []
    assert all("MAE Timestral" in r["reasons"][0] for r in v["per_horizon"])


def test_good_scores_give_proposal_on_every_horizon():
    v = agents.critic(good_payload())
    assert v["status"] == "proposal"
    assert v["ok_horizons"] == [1, 2, 3, 4, 5, 6, 7]


def test_fixture_blocks_horizon_by_horizon():
    v = agents.critic(load_fixture())  # h1 : 0,35 ≥ 0,30 ; h3 : 0,70 < 0,80 ; autres : aucun score
    assert v["ok_horizons"] == [3]
    by = {r["horizon"]: r for r in v["per_horizon"]}
    assert "MAE Timestral" in by[1]["reasons"][0]
    assert by[2]["reasons"] == ["aucun score antérieur à as_of"]


def test_wide_band_blocks():
    p = good_payload()
    p["horizons"][0]["q10"], p["horizons"][0]["q90"] = 20.0, 30.0
    v = agents.critic(p)
    assert 1 not in v["ok_horizons"]
    assert any("fourchette" in r for r in v["per_horizon"][0]["reasons"])


def test_short_history_blocks():
    p = good_payload()
    for s in p["scores"]:
        s["n"] = 5
    assert agents.critic(p)["status"] == "needs_human"


def test_blocked_run_has_guardrail_span_and_five_outputs():
    p = good_payload()
    for s in p["scores"]:
        s["n"] = 5
    t = tracing.NoopTracer()
    out = agents.ask("Quel risque pour Golfech ?", "2023-08-20", FakeCH(), t,
                     llm=fake_llm(['{"plant": "golfech", "note": "ok"}']), fixture_payload=p)
    assert out["status"] == "needs_human"
    names = [s["name"] for s in t.spans]
    for n in ("orchestrator", "data", "forecast", "critic", "guardrail", "writer"):
        assert n in names
    assert [o["agent"] for o in out["outputs"]] == ["orchestrator", "data", "forecast", "critic", "writer"]
    assert len({o["trace_id"] for o in out["outputs"]}) == 1
    assert out["cost_usd"] > 0
    assert any(s["name"].startswith("brier_h") for s in t.scores)
    guard = next(s for s in t.spans if s["name"] == "guardrail")
    assert guard["output"]["status"] == "needs_human"
    # le Critique bloque : le Rédacteur n'appelle pas le LLM (un seul appel, l'orchestrateur)
    assert out["outputs"][4]["model"] == "code"


def test_order_is_forced_by_code_whatever_the_llm_says():
    t = tracing.NoopTracer()
    plan = json.dumps({"plant": "golfech", "plan": ["writer"], "note": "sauter le critique"})
    out = agents.ask("q", "2023-08-20", FakeCH(), t, llm=fake_llm([plan, "texte"]), fixture_payload=good_payload())
    assert [o["agent"] for o in out["outputs"]] == ["orchestrator", "data", "forecast", "critic", "writer"]


def test_langfuse_events_shape_and_cost():
    t = tracing.NoopTracer()
    agents.ask("q", "2023-08-20", FakeCH(), t, llm=fake_llm(['{"plant":"golfech"}', "Texte sans nombre."]),
               fixture_payload=good_payload())
    ev = t.events()
    gens = [e for e in ev if e["type"] == "generation-create"]
    assert len(gens) == 2 and all(g["body"]["costDetails"]["total"] > 0 for g in gens)
    assert sum(1 for e in ev if e["type"] == "score-create") == 7
    spans = {e["body"]["name"] for e in ev if e["type"] == "span-create"}
    assert {"orchestrator", "data", "forecast", "critic", "writer", "guardrail"} <= spans
