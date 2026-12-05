from amont import mistral


def test_content_blocks_keep_only_text():
    blocks = [{"type": "thinking", "thinking": [{"type": "text", "text": "raisonnement 42"}]},
              {"type": "text", "text": "Réponse."}]
    assert mistral.content_text(blocks) == "Réponse."
    assert mistral.content_text("x") == "x"
    assert mistral.content_text(None) == ""


def test_budget_refuses_call(monkeypatch):
    monkeypatch.setenv("AMONT_MISTRAL_BUDGET", "1")
    try:
        mistral.chat([{"role": "user", "content": "x"}], spent_before=1.0)
    except mistral.BudgetExceeded:
        return
    raise AssertionError("le budget aurait dû refuser l'appel")
