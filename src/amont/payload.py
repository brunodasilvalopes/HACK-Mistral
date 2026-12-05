"""Contrat du payload transmis par l'outil `forecast` aux agents (Critique, Rédacteur).

Tous les nombres viennent du SQL ou du code, jamais d'un LLM. Les scores ne portent que sur des cibles < as_of.
"""

REQUIRED_TOP = ("plant", "as_of", "model_size", "run_id", "thresholds", "horizons", "scores")
REQUIRED_H = ("horizon", "target_date", "q10", "q50", "q90", "p_reg", "p_proxy")
REQUIRED_S = ("method", "horizon", "mae", "n", "max_target_date")


def validate(p):
    errors = []
    for k in REQUIRED_TOP:
        if k not in p:
            errors.append("champ manquant : %s" % k)
    if errors:
        return errors
    for k in ("reg_c", "proxy_c"):
        if k not in p["thresholds"]:
            errors.append("seuil manquant : %s" % k)
    for h in p["horizons"]:
        for k in REQUIRED_H:
            if k not in h:
                errors.append("échéance %s : champ manquant %s" % (h.get("horizon"), k))
        for k in ("p_reg", "p_proxy"):
            if k in h and not (0.0 <= float(h[k]) <= 1.0):
                errors.append("échéance %s : %s hors de [0, 1]" % (h.get("horizon"), k))
        if all(k in h for k in ("q10", "q50", "q90")) and not (h["q10"] <= h["q50"] <= h["q90"]):
            errors.append("échéance %s : quantiles non ordonnés" % h.get("horizon"))
    for s in p["scores"]:
        for k in REQUIRED_S:
            if k not in s:
                errors.append("score : champ manquant %s" % k)
        if s.get("max_target_date", "") >= p["as_of"]:
            errors.append("score %s h%s : cible ≥ as_of (regard vers le futur)" % (s.get("method"), s.get("horizon")))
    return errors
