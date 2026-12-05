"""Appel Mistral en HTTP (bibliothèque standard ; le SDK officiel est classé DO_NOT_INSTALL, voir PLAN).

La clé est lue dans MISTRAL_API_KEY, jamais affichée ni écrite. Le coût est calculé en code (cost.py) et un plafond
cumulé (AMONT_MISTRAL_BUDGET, défaut 40 $) refuse tout appel au-delà.
"""

import json
import os
import time
import urllib.error
import urllib.request

from amont import cost

URL = "https://api.mistral.ai/v1/chat/completions"
DEFAULT_MODEL = "mistral-large-4"


class BudgetExceeded(RuntimeError):
    pass


class Unavailable(RuntimeError):
    pass


def available():
    return bool(os.environ.get("MISTRAL_API_KEY"))


def budget():
    return float(os.environ.get("AMONT_MISTRAL_BUDGET", "40"))


def content_text(content):
    """Le contenu peut être une chaîne ou une liste de blocs (raisonnement « thinking » + « text ») : on ne garde
    que le texte final."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")


def chat(messages, model=None, spent_before=0.0, max_tokens=600, json_mode=False):
    """Un appel ; rend {text, model, usage, cost_details, latency_s}. Refuse si le budget cumulé est atteint."""
    if spent_before >= budget():
        raise BudgetExceeded("budget Mistral atteint : %.4f $ dépensés sur %.2f $" % (spent_before, budget()))
    key = os.environ.get("MISTRAL_API_KEY")
    if not key:
        raise Unavailable("MISTRAL_API_KEY absente (voir ~/.config/amont/.env)")
    body = {"model": model or os.environ.get("AMONT_MISTRAL_MODEL", DEFAULT_MODEL), "messages": messages,
            "temperature": 0, "max_tokens": max_tokens,
            # Large 4 raisonne avant de répondre ; « none » est refusé (HTTP 400), « low » borne le raisonnement.
            "reasoning_effort": os.environ.get("AMONT_MISTRAL_REASONING", "low")}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    req = urllib.request.Request(URL, data=json.dumps(body).encode("utf-8"), method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("Authorization", "Bearer " + key)
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            out = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:  # pragma: no cover - réseau
        raise Unavailable("Mistral HTTP %s : %s" % (exc.code, exc.read().decode("utf-8", "replace")[:300]))
    except (urllib.error.URLError, OSError) as exc:  # pragma: no cover - réseau
        raise Unavailable("Mistral non joignable : %s" % getattr(exc, "reason", exc))
    usage = out.get("usage") or {}
    model_used = out.get("model") or body["model"]
    return {"text": content_text(out["choices"][0]["message"].get("content")), "model": model_used, "usage": usage,
            "cost_details": cost.cost_details(model_used, usage), "latency_s": time.time() - t0}
