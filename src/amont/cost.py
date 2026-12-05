"""Coût Mistral calculé en code (Langfuse n'a pas les prix Mistral : sinon 0 $). Passé en `cost_details`.

Source des prix : https://docs.mistral.ai/models/mistral-large-4-0.md (lue le 5 déc. 2026), en $ par million de tokens.
"""

PRICES_USD_PER_MTOK = {
    "mistral-large-4-0": (0.7, 2.1),
}
# Identifiants d'appel qui désignent le même modèle (l'API peut renvoyer l'un ou l'autre dans `model`).
ALIASES = {"mistral-large-4": "mistral-large-4-0", "mistral-large-latest": "mistral-large-4-0"}


def cost_details(model, usage):
    price_in, price_out = PRICES_USD_PER_MTOK[ALIASES.get(model, model)]
    tin = int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0)
    tout = int(usage.get("completion_tokens") or usage.get("output_tokens") or 0)
    cin, cout = tin * price_in / 1e6, tout * price_out / 1e6
    return {"input": cin, "output": cout, "total": cin + cout}
