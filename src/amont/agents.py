"""Cinq agents Amont : orchestrator (Mistral Large 4), data, forecast, critic, writer.

L'ordre est imposé par le code (orchestrator → data → forecast → critic → writer), sans boucle d'outils libre.
Tous les nombres viennent de ClickHouse ou du code ; le LLM n'écrit que le plan et la phrase finale, et la phrase
est vérifiée contre le payload (sinon gabarit). Aucun outil d'envoi : l'unique sortie vers le monde est la table
`approvals`, écrite seulement par `amont approve` (humain), jamais ici.
"""

import json
import re
import uuid

from amont import payload as payload_mod

TOOLS = ("data", "forecast", "critic", "writer")  # registre complet : aucun outil d'envoi
HORIZONS = tuple(range(1, 8))  # la question est ramenée à J+1…J+7 par le code
MAX_BAND_C = 4.0  # q90 − q10 au-delà : fourchette trop large pour proposer (choix de l'équipe)
MIN_N = 30  # nombre minimal de cibles antérieures à as_of pour juger une échéance

ALLOWED_TABLES = {"amont.river_temp_daily", "amont.weather_forecast", "amont.plants", "amont.risk",
                  "amont.bt_eval", "amont.backtest_scores_asof", "amont.forecasts", "amont.outages",
                  "amont.plant_status", "amont.lead_time", "amont.proxy_episodes", "amont.proxy_alerts",
                  "amont.brier_by_horizon", "amont.scenario_eur"}
_FORBIDDEN_WORDS = re.compile(r"\b(insert|alter|drop|create|truncate|delete|update|grant|revoke|optimize|kill|"
                              r"attach|detach|rename|set|system|exchange|backup|restore)\b", re.I)
_TABLE_FUNCS = re.compile(r"\b(url|urlcluster|file|remote|remotesecure|s3|s3cluster|hdfs|mysql|postgresql|odbc|jdbc|"
                          r"executable|cluster|clusterallreplicas|input|azureblobstorage|gcs|mongodb|redis|sqlite|"
                          r"dictionary|merge|numbers|generaterandom)\s*\(", re.I)
_CLAUSE_END = re.compile(r"\b(?:where|prewhere|group|order|limit|having|settings|union|format|join|inner|left|"
                         r"right|full|cross|array|final|sample|on|using|global|any|all|asof|semi|anti|paste)\b|[()]",
                         re.I)


class SqlRefused(ValueError):
    pass


class LookaheadError(ValueError):
    pass


def check_sql(sql):
    """Filtre de l'agent data : un seul SELECT en lecture sur les tables amont autorisées. Lève SqlRefused."""
    s = sql.strip().rstrip(";").strip()
    low = s.lower()
    if ";" in s:
        raise SqlRefused("une seule requête permise")
    if not (low.startswith("select") or low.startswith("with")):
        raise SqlRefused("seul SELECT est permis")
    if "timestral" in low:
        raise SqlRefused("Timestral n'est pas appelable par l'agent data")
    if _TABLE_FUNCS.search(s):
        raise SqlRefused("fonction de table interdite (url, file, remote, s3…)")
    if _FORBIDDEN_WORDS.search(s):
        raise SqlRefused("mot-clé interdit : %s" % _FORBIDDEN_WORDS.search(s).group(1))
    # 1) toute référence amont.<x>, où qu'elle soit (colonne qualifiée, sous-requête…), doit viser une table permise
    for m in re.finditer(r"\bamont\s*\.\s*([A-Za-z_]\w*)", s, re.I):
        name = "amont." + m.group(1).lower()
        if name not in ALLOWED_TABLES:
            raise SqlRefused("table non autorisée : %s" % name)
    # 2) chaque élément de chaque liste FROM/JOIN (jointure par virgule comprise) doit être une table permise
    for m in re.finditer(r"\b(?:from|join)\b", s, re.I):
        seg = s[m.end():]
        end = _CLAUSE_END.search(seg)
        seg = seg[:end.start()] if end else seg
        for item in seg.split(","):
            item = item.strip()
            if not item or item.startswith("("):
                continue  # sous-requête : vérifiée par son propre FROM
            name = re.match(r"[A-Za-z_][\w.]*", item)
            name = name.group(0).lower() if name else item.lower()
            if name not in ALLOWED_TABLES:
                raise SqlRefused("table non autorisée : %s" % name)
    return s


def run_readonly(ch, sql, params=None):
    return ch.query_json(check_sql(sql), params=params, readonly=True)


# --- agent data -------------------------------------------------------------------------------------------------

DATA_SQL = ("SELECT toString(day) AS obs_day, round(temp_mean_c, 2) AS obs_c FROM amont.river_temp_daily FINAL "
            "WHERE plant = {plant:String} AND day < {as_of:Date} ORDER BY day DESC LIMIT 7")


def data_agent(ch, plant, as_of):
    rows = run_readonly(ch, DATA_SQL, {"plant": plant, "as_of": as_of})
    return {"sql": DATA_SQL, "last_obs": [{"day": r["obs_day"], "temp_mean_c": float(r["obs_c"])} for r in rows]}


# --- agent forecast (déterministe) ------------------------------------------------------------------------------

FORECAST_SQL = (
    "SELECT horizon, toString(target_date) AS target_date, round(q10, 2) AS q10, round(q50, 2) AS q50, "
    "round(q90, 2) AS q90, round(p_reg, 3) AS p_reg, round(p_proxy, 3) AS p_proxy, run_id, model_size, "
    "threshold_reg_c, threshold_proxy_c FROM amont.risk "
    "WHERE plant = {plant:String} AND method = 'timestral' AND issue_date = {as_of:Date} AND horizon <= 7 "
    "AND run_id = (SELECT argMax(run_id, created_at) FROM amont.forecasts WHERE plant = {plant:String} "
    "AND method = 'timestral' AND issue_date = {as_of:Date}) ORDER BY horizon")
SCORES_SQL = (
    "SELECT method, horizon, n, mae, brier_proxy, toString(last_target) AS max_target_date "
    "FROM amont.backtest_scores_asof(as_of = '%s') WHERE plant = {plant:String} AND horizon <= 7 "
    "ORDER BY method, horizon")


def forecast_agent(ch, plant, as_of):
    """Payload tiré de la dernière prévision Timestral stockée pour (plant, as_of) et des scores < as_of."""
    rows = ch.query_json(FORECAST_SQL, params={"plant": plant, "as_of": as_of})
    if not rows:
        return None
    scores = ch.query_json(SCORES_SQL % as_of, params={"plant": plant})
    r0 = rows[0]
    p = {"plant": plant, "as_of": as_of, "model_size": r0["model_size"], "run_id": r0["run_id"],
         "thresholds": {"reg_c": float(r0["threshold_reg_c"]), "proxy_c": float(r0["threshold_proxy_c"]),
                        "proxy_label": "seuil proxy amont, pas le seuil réglementaire aval"},
         "horizons": [{"horizon": int(r["horizon"]), "target_date": r["target_date"], "q10": float(r["q10"]),
                       "q50": float(r["q50"]), "q90": float(r["q90"]), "p_reg": float(r["p_reg"]),
                       "p_proxy": float(r["p_proxy"])} for r in rows],
         "scores": [{"method": s["method"], "horizon": int(s["horizon"]), "n": int(s["n"]),
                     "mae": round(float(s["mae"]), 3), "brier_proxy": round(float(s["brier_proxy"]), 4),
                     "max_target_date": s["max_target_date"]} for s in scores]}
    return p


# --- agent critic (règles en code) ------------------------------------------------------------------------------

def critic(p, max_band_c=MAX_BAND_C, min_n=MIN_N):
    """Échéance par échéance : bloque si pas d'historique suffisant, si MAE Timestral ≥ persistance (cibles < as_of)
    ou si q90 − q10 > max_band_c. `needs_human` si aucune échéance ne passe."""
    for s in p["scores"]:
        if s["max_target_date"] >= p["as_of"]:
            raise LookaheadError("score %s h%s : cible %s ≥ as_of %s" % (s["method"], s["horizon"],
                                                                         s["max_target_date"], p["as_of"]))
    idx = {(s["method"], s["horizon"]): s for s in p["scores"]}
    rows = []
    for h in p["horizons"]:
        t, ps = idx.get(("timestral", h["horizon"])), idx.get(("persistence", h["horizon"]))
        reasons = []
        band = round(h["q90"] - h["q10"], 2)
        if t is None or ps is None:
            reasons.append("aucun score antérieur à as_of")
        elif min(t["n"], ps["n"]) < min_n:
            reasons.append("historique trop court (n = %d < %d)" % (min(t["n"], ps["n"]), min_n))
        elif t["mae"] >= ps["mae"]:
            reasons.append("MAE Timestral %.3f ≥ persistance %.3f" % (t["mae"], ps["mae"]))
        if band > max_band_c:
            reasons.append("fourchette q90 − q10 = %.2f °C > %.1f °C" % (band, max_band_c))
        rows.append({"horizon": h["horizon"], "ok": not reasons, "reasons": reasons, "band_c": band,
                     "mae_timestral": t and t["mae"], "mae_persistence": ps and ps["mae"]})
    ok = [r["horizon"] for r in rows if r["ok"]]
    return {"status": "proposal" if ok else "needs_human", "ok_horizons": ok, "per_horizon": rows,
            "rules": {"max_band_c": max_band_c, "min_n": min_n}}


# --- agent writer (LLM vérifié, gabarit en repli) ---------------------------------------------------------------

def _fmt(x, nd):
    return ("%.*f" % (nd, x)).rstrip("0").rstrip(".") if nd else "%d" % round(x)


def allowed_numbers(p, verdict):
    nums = set()
    for h in p["horizons"]:
        nums.add(str(h["horizon"]))
        y, m, d = h["target_date"].split("-")
        nums.update({y, m, d, str(int(m)), str(int(d))})
        for k in ("q10", "q50", "q90"):
            nums.update({_fmt(h[k], 2), _fmt(h[k], 1), _fmt(h[k], 0)})
        for k in ("p_reg", "p_proxy"):
            nums.update({_fmt(h[k], 3), _fmt(h[k], 2), _fmt(h[k] * 100, 0), _fmt(h[k] * 100, 1)})
    for r in verdict["per_horizon"]:
        nums.update({_fmt(r["band_c"], 2), _fmt(r["band_c"], 1)})
    for v in p["thresholds"].values():
        if isinstance(v, (int, float)):
            nums.update({_fmt(v, 1), _fmt(v, 0)})
    y, m, d = p["as_of"].split("-")
    nums.update({y, m, d, str(int(m)), str(int(d))})
    return nums


def check_text(text, p, verdict):
    """Rend la liste des défauts : nombre absent du payload, euros sans « scénario »."""
    errors = []
    if not (text or "").strip():
        return ["texte vide"]
    ok = allowed_numbers(p, verdict)
    for tok in re.findall(r"\d+(?:[.,]\d+)?", text):
        norm = tok.replace(",", ".")
        if "." in norm:
            norm = norm.rstrip("0").rstrip(".")
        if norm not in ok:
            errors.append("nombre absent du payload : %s" % tok)
    if re.search(r"€|\beuros?\b", text, re.I) and "scénario" not in text.lower():
        errors.append("euros sans le mot « scénario »")
    return errors


def template_text(p, verdict):
    hs = {h["horizon"]: h for h in p["horizons"]}
    if verdict["status"] != "proposal":
        why = "; ".join("J+%d : %s" % (r["horizon"], ", ".join(r["reasons"])) for r in verdict["per_horizon"][:3])
        return ("Pas de proposition pour %s au %s : le Critique bloque toutes les échéances (%s). "
                "Décision humaine requise." % (p["plant"], p["as_of"], why))
    parts = []
    for h in verdict["ok_horizons"]:
        x = hs[h]
        parts.append("J+%d (%s) : %s °C [%s ; %s], P(> %s °C proxy) = %s" % (
            h, x["target_date"], _fmt(x["q50"], 2), _fmt(x["q10"], 2), _fmt(x["q90"], 2),
            _fmt(p["thresholds"]["proxy_c"], 0), _fmt(x["p_proxy"], 2)))
    return ("Proposition pour %s (émission %s), à valider par un humain : %s." % (p["plant"], p["as_of"],
                                                                                 " ; ".join(parts)))


WRITER_SYSTEM = (
    "Tu es le rédacteur d'Amont. Écris en français 2 à 4 phrases pour un exploitant de centrale. "
    "N'utilise QUE les nombres présents dans les données fournies, recopiés tels quels ; n'en calcule aucun. "
    "Ne parle que des échéances autorisées. Précise que le seuil de 25 °C est un seuil proxy amont, pas le seuil "
    "réglementaire. Termine en rappelant qu'aucune action n'est prise sans validation humaine. Pas d'euros.")


def writer_input(p, verdict):
    hs = [h for h in p["horizons"] if h["horizon"] in verdict["ok_horizons"]]
    return {"plant": p["plant"], "as_of": p["as_of"], "status": verdict["status"], "thresholds": p["thresholds"],
            "horizons": hs, "blocked": [r for r in verdict["per_horizon"] if not r["ok"]]}


# --- orchestrator -----------------------------------------------------------------------------------------------

ORCH_SYSTEM = (
    "Tu es l'orchestrateur d'Amont (risque thermique des fleuves près des centrales). Réponds en JSON strict : "
    '{"plant": "<nom de la centrale visée par la question, en minuscules, ou vide>", '
    '"plan": ["data", "forecast", "critic", "writer"], "note": "<une phrase>"}. '
    "Tu ne calcules aucun nombre ; les outils disponibles sont data, forecast, critic, writer, rien d'autre.")

# Centrales nucléaires françaises reconnues dans la question (minuscules, sans accent) → nom canonique.
FR_PLANTS = {"belleville": "belleville", "blayais": "blayais", "bugey": "bugey", "cattenom": "cattenom",
             "chinon": "chinon", "chooz": "chooz", "civaux": "civaux", "cruas": "cruas", "dampierre": "dampierre",
             "fessenheim": "fessenheim", "flamanville": "flamanville", "golfech": "golfech",
             "gravelines": "gravelines", "nogent": "nogent", "paluel": "paluel", "penly": "penly",
             "saint-alban": "saint-alban", "st-alban": "saint-alban", "saint alban": "saint-alban",
             "saint-laurent": "saint-laurent", "st-laurent": "saint-laurent", "tricastin": "tricastin"}
_EMPTY_PLANT = {"", "none", "null", "aucune", "inconnue", "inconnu", "?"}


def parse_plan(text, known):
    try:
        obj = json.loads(text)
    except (ValueError, TypeError):
        obj = {}
    if not isinstance(obj, dict):
        obj = {}
    plant = str(obj.get("plant") or "").strip().lower()
    return {"plant": plant if plant in known else None, "requested": plant,
            "note": str(obj.get("note", ""))[:300],
            "plan": list(TOOLS)}  # ordre forcé en code, quoi que dise le LLM


def resolve_plant(plan, question, known):
    """Centrale à traiter, ou (None, nom) si la question vise une centrale absente de config/plants.csv.
    Jamais de repli silencieux sur une autre centrale que celle demandée."""
    q = question.lower()
    mentioned = [canon for key, canon in FR_PLANTS.items() if key in q]
    uncovered = [m for m in mentioned if m not in known]
    req = plan.get("requested") or ""
    if req not in _EMPTY_PLANT and req not in known:
        uncovered.insert(0, req)
    if uncovered:
        return None, uncovered[0]
    if plan.get("plant"):
        return plan["plant"], None
    in_q = [m for m in mentioned if m in known]
    if in_q:
        return in_q[0], None
    return ("golfech" if "golfech" in known else known[0]), None


def _gen(tracer, name, llm, messages, spent, json_mode=False, max_tokens=400):
    with tracer.span(name, kind="generation", input=messages) as g:
        r = llm(messages, spent_before=spent, json_mode=json_mode, max_tokens=max_tokens)
        g["output"], g["model"], g["usage"], g["cost_details"] = r["text"], r["model"], r["usage"], r["cost_details"]
    return r


def ask(question, as_of, ch, tracer, llm=None, known_plants=("golfech", "bugey"), spent_before=0.0,
        fixture_payload=None):
    """Un run complet. `llm` = mistral.chat (ou None : hors ligne, gabarits). Rend le résumé du run et les lignes
    destinées à agent_outputs / runs (l'appelant les insère)."""
    run_id = "ask-" + uuid.uuid4().hex[:12]
    outputs, spent = [], spent_before
    tracer.trace_input = {"question": question, "as_of": as_of}

    def record(agent, step, inp, out, r=None):
        usage = (r or {}).get("usage") or {}
        outputs.append({"run_id": run_id, "trace_id": tracer.trace_id, "agent": agent, "step": step,
                        "input": json.dumps(inp, ensure_ascii=False, default=str),
                        "output": json.dumps(out, ensure_ascii=False, default=str),
                        "model": (r or {}).get("model", "code"), "input_tokens": int(usage.get("prompt_tokens") or 0),
                        "output_tokens": int(usage.get("completion_tokens") or 0),
                        "cost_usd": float(((r or {}).get("cost_details") or {}).get("total", 0.0))})

    with tracer.span("orchestrator", kind="agent", input={"question": question, "as_of": as_of}) as root:
        r_plan = None
        if llm:
            msgs = [{"role": "system", "content": ORCH_SYSTEM}, {"role": "user", "content": question}]
            r_plan = _gen(tracer, "orchestrator.llm", llm, msgs, spent, json_mode=True, max_tokens=1500)
            spent += r_plan["cost_details"]["total"]
        plan = parse_plan(r_plan["text"] if r_plan else "", known_plants)
        plant, uncovered = resolve_plant(plan, question, tuple(known_plants))
        plan["plant"], plan["uncovered"] = plant or uncovered, uncovered
        record("orchestrator", 1, {"question": question, "as_of": as_of}, plan, r_plan)
        not_covered = ("centrale non couverte : %s (centrales couvertes : %s)"
                       % (uncovered, ", ".join(known_plants))) if uncovered else None
        if uncovered:
            plant = uncovered

        with tracer.span("data", kind="tool", input={"sql": DATA_SQL, "params": {"plant": plant, "as_of": as_of},
                                                     "readonly": 1}) as s:
            if not_covered:
                d = {"sql": DATA_SQL, "last_obs": [], "skipped": not_covered}
            else:
                d = data_agent(ch, plant, as_of) if fixture_payload is None else {"sql": DATA_SQL, "last_obs": []}
            s["output"] = d
        record("data", 2, {"sql": DATA_SQL, "plant": plant, "as_of": as_of}, d)

        with tracer.span("forecast", kind="tool", input={"sql": FORECAST_SQL, "scores_sql": SCORES_SQL % as_of,
                                                         "plant": plant, "as_of": as_of}) as s:
            if not_covered:
                p = None
            else:
                p = fixture_payload if fixture_payload is not None else forecast_agent(ch, plant, as_of)
            if p is None:
                s["output"] = {"error": not_covered or "aucune prévision Timestral stockée pour cette émission"}
            else:
                errs = payload_mod.validate(p)
                if errs:
                    raise ValueError("payload invalide : %s" % errs)
                s["output"] = p
        record("forecast", 3, {"plant": plant, "as_of": as_of}, p)

        with tracer.span("critic", kind="agent", input={"rules": {"max_band_c": MAX_BAND_C, "min_n": MIN_N}}) as s:
            if p is None:
                verdict = {"status": "needs_human", "ok_horizons": [], "per_horizon": [],
                           "rules": {}, "reason": not_covered or "pas de prévision stockée"}
            else:
                verdict = critic(p)
            with tracer.span("guardrail", kind="guardrail",
                             input={"ok_horizons": verdict["ok_horizons"]}) as gsp:
                gsp["output"] = {"status": verdict["status"],
                                 "blocked": [r for r in verdict["per_horizon"] if not r["ok"]]}
            s["output"] = verdict
        record("critic", 4, {"payload_run_id": p and p["run_id"]}, verdict)

        with tracer.span("writer", kind="agent", input={"status": verdict["status"]}) as s:
            r_w, text, source, problems = None, None, "template", []
            if p is not None and verdict["status"] == "proposal" and llm:
                winp = writer_input(p, verdict)
                msgs = [{"role": "system", "content": WRITER_SYSTEM},
                        {"role": "user", "content": json.dumps(winp, ensure_ascii=False)}]
                r_w = _gen(tracer, "writer.llm", llm, msgs, spent, max_tokens=3000)
                spent += r_w["cost_details"]["total"]
                problems = check_text(r_w["text"], p, verdict)
                if not problems:
                    text, source = r_w["text"].strip(), "llm_verified"
            if text is None and not_covered:
                text = ("Pas de proposition : %s. Amont ne répond pas sur une autre centrale à la place. "
                        "Décision humaine requise." % not_covered)
            if text is None:
                text = template_text(p, verdict) if p else (
                    "Pas de proposition : aucune prévision Timestral stockée pour %s au %s. Décision humaine "
                    "requise." % (plant, as_of))
            s["output"] = {"text": text, "source": source, "rejected": problems}
        record("writer", 5, {"status": verdict["status"]}, {"text": text, "source": source, "rejected": problems},
               r_w)
        root["output"] = {"run_id": run_id, "status": verdict["status"], "text": text}

    cost_usd = sum(o["cost_usd"] for o in outputs)
    if p is not None:
        for sc in p["scores"]:
            if sc["method"] == "timestral" and sc.get("brier_proxy") is not None:
                tracer.score("brier_h%d" % sc["horizon"], sc["brier_proxy"],
                             comment="Brier proxy Timestral, cibles < %s (n = %d)" % (as_of, sc["n"]))
    tracer.trace_output = {"run_id": run_id, "status": verdict["status"], "text": text, "cost_usd": cost_usd}
    run_row = {"run_id": run_id, "trace_id": tracer.trace_id, "question": question, "as_of": as_of,
               "status": verdict["status"], "cost_usd": cost_usd}
    return {"run_id": run_id, "trace_id": tracer.trace_id, "status": verdict["status"], "plant": plant,
            "text": text, "verdict": verdict, "payload": p, "cost_usd": cost_usd, "outputs": outputs,
            "run_row": run_row}


def approve(ch, run_id, by, refuse=False, comment=""):
    """Seule écriture dans amont.approvals (appelée par la CLI, par un humain ; jamais par un agent)."""
    if not by.strip():
        raise ValueError("--by est obligatoire")
    rows = ch.query_json("SELECT status FROM amont.runs WHERE run_id = {rid:String}", params={"rid": run_id})
    if not rows:
        raise LookupError("run inconnu : %s" % run_id)
    status = rows[0].get("status")
    if not refuse and status != "proposal":
        raise ValueError("run %s au statut %s : seule une proposition peut être approuvée (refus permis)"
                         % (run_id, status))
    done = ch.query_json("SELECT count() AS n FROM amont.approvals WHERE run_id = {rid:String}",
                         params={"rid": run_id})
    if done and int(done[0].get("n") or 0) > 0:
        raise ValueError("run %s déjà décidé : une seule décision par run" % run_id)
    row ={"run_id": run_id, "decision": "refused" if refuse else "approved", "decided_by": by, "comment": comment}
    ch.insert_rows("amont.approvals", [row])
    return row
