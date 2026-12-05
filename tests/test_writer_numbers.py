from agent_helpers import FakeCH, fake_llm, good_payload

from amont import agents, tracing


def _verdict(p):
    return agents.critic(p)


def test_numbers_from_payload_pass():
    p = good_payload()
    h1 = p["horizons"][0]
    text = "J+1 (21 août) : %s °C, entre %s et %s ; P = %s au-dessus du seuil proxy 25 °C." % (
        str(h1["q50"]).replace(".", ","), h1["q10"], h1["q90"], h1["p_proxy"])
    assert agents.check_text(text, p, _verdict(p)) == []


def test_invented_number_is_rejected():
    p = good_payload()
    errs = agents.check_text("La température atteindra 31,7 °C.", p, _verdict(p))
    assert errs and "31,7" in errs[0]


def test_euros_need_the_word_scenario():
    p = good_payload()
    assert agents.check_text("Perte de 25 euros.", p, _verdict(p))
    assert not [e for e in agents.check_text("Scénario : 25 euros.", p, _verdict(p)) if "euros" in e]


def test_writer_falls_back_to_template_when_llm_invents():
    t = tracing.NoopTracer()
    out = agents.ask("q", "2023-08-20", FakeCH(), t,
                     llm=fake_llm(['{"plant":"golfech"}', "Il fera 99,9 °C demain."]), fixture_payload=good_payload())
    w = out["outputs"][4]
    assert '"source": "template"' in w["output"]
    assert "99,9" not in out["text"]
    assert agents.check_text(out["text"], out["payload"], out["verdict"]) == []


def test_empty_llm_text_falls_back_to_template():
    out = agents.ask("q", "2023-08-20", FakeCH(), tracing.NoopTracer(),
                     llm=fake_llm(['{"plant":"golfech"}', ""]), fixture_payload=good_payload())
    assert '"source": "template"' in out["outputs"][4]["output"]
    assert out["text"].startswith("Proposition pour golfech")


def test_writer_keeps_verified_llm_text():
    p = good_payload()
    t = tracing.NoopTracer()
    out = agents.ask("q", "2023-08-20", FakeCH(), t,
                     llm=fake_llm(['{"plant":"golfech"}', "Risque au-dessus du seuil proxy de 25 °C à J+1."]),
                     fixture_payload=p)
    assert '"source": "llm_verified"' in out["outputs"][4]["output"]


def test_template_numbers_are_all_in_payload():
    p = good_payload()
    v = _verdict(p)
    assert agents.check_text(agents.template_text(p, v), p, v) == []
