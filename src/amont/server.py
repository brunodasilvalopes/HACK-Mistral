"""API HTTP du dashboard (bibliothèque standard seulement).

    bin/amont serve --port 8000          puis, côté front : NEXT_PUBLIC_API_URL=http://localhost:8000

POST /run       {date, client}  → lance les cinq agents (amont.agents.ask) et rend {"sites": [...]} au format
                                   attendu par web/lib/types.ts. Sans ClickHouse joignable : mode fixture déclaré.
POST /decision  {site, action}  → décision humaine : amont.agents.approve (seule écriture dans amont.approvals).
POST /outbox    {...}           → sandbox : ajout dans sandbox/outbox.jsonl, rien n'est envoyé.
GET  /health                    → état de ClickHouse, Mistral et Langfuse.

Les euros sont un scénario calculé sur l'exposition saisie par le client ; les probabilités, quantiles et verdicts
viennent du payload Timestral et du Critique, jamais d'un LLM.
"""
import csv
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from amont import agents, ch, mistral
from amont.tracing import get_tracer, redact

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PLANTS = {"golfech": {"site": "Golfech", "river": "Garonne", "lat": 44.106, "lon": 0.845}}
LAST_RUN = {}  # site -> run_id stocké (pour approve)


def _history(plant, as_of, n=14):
    path = os.path.join(ROOT, "data", "derived", "river_temp_daily_%s.csv" % plant)
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r["day"] < as_of]
    return [{"date": r["day"], "temp_c": round(float(r["temp_mean_c"]), 2)} for r in rows[-n:]]


def _site(out, client, as_of, fixture, latency, url, llm_on=False):
    p, verdict, plant = out["payload"], out["verdict"], out["plant"]
    meta = PLANTS.get(plant, {"site": plant.title(), "river": "—", "lat": 0, "lon": 0})
    thr = float(p["thresholds"]["proxy_c"]) if p else 25.0
    days = [{"date": h["target_date"], "q10": h["q10"], "q50": h["q50"], "q90": h["q90"], "p_over": h["p_proxy"]}
            for h in (p["horizons"] if p else [])]
    hist = _history(plant, as_of)
    okset = set(verdict.get("ok_horizons", []))
    adm = [(h["horizon"], d) for h, d in zip(p["horizons"] if p else [], days) if h["horizon"] in okset]
    lead, ev = max(adm, key=lambda x: x[1]["p_over"]) if adm else (0, {"date": as_of, "p_over": 0.0})
    pmax = ev["p_over"]
    if verdict["status"] != "proposal":
        status = "incertain"
    else:
        status = "alerte" if pmax >= 0.6 else "incertain" if pmax >= 0.4 else "calme"
    # scénario en euros (même règle que le front) : exposition × heures × surprix × probabilité
    exposed = client.get("mw", 50) * (1 - client.get("covered_pct", 60) / 100.0)
    hours = 24 * max(1, sum(1 for d in days if d["q50"] > thr))
    without = exposed * hours * 120 * pmax
    clic = round(exposed * 0.8)
    withp = without * 0.3 + clic * hours * 9
    sav = max(without - withp, 0)
    k = lambda x: round(x / 1000.0) * 1000
    price = client.get("contract_price", 75)
    actions = [] if (status == "calme" or verdict["status"] != "proposal") else [
        {"type": "clic", "to": "fournisseur", "title": "Bloquer le prix",
         "text": "Bonjour, nous souhaitons cliquer %d MW sur la période du %s, prix maximum %d €/MWh. Merci de nous "
                 "confirmer l'exécution." % (clic, ev["date"], price + 15)},
        {"type": "decalage", "to": "infra", "title": "Décaler les calculs",
         "text": "Reprogrammer les entraînements non urgents du %s (12h-18h) après le pic." % ev["date"]},
    ] + ([{"type": "effacement", "to": "agregateur", "title": "Proposer un effacement",
           "text": "%d MW disponibles le %s de 14h à 17h." % (round(client.get("mw", 50) * 0.2), ev["date"])}]
         if client.get("has_aggregator") else [])
    ok = verdict.get("ok_horizons", [])
    blocked = [r["horizon"] for r in verdict.get("per_horizon", []) if not r["ok"]]
    plan = next((json.loads(o["output"]) for o in out["outputs"] if o["agent"] == "orchestrator"), {})
    ag = [
        {"name": "orchestrator", "status": "ok", "message": ("Mistral Large 4" if llm_on else "gabarit (Mistral absent)") + " · plan : data → forecast → critic → writer · "
                                                           "centrale %s · J+1…J+7" % (plan.get("plant") or plant)},
        {"name": "data", "status": "ok", "message": ("non exécuté (mode fixture) · " if fixture else "SQL lecture seule (readonly=1) · ") + agents.DATA_SQL},
        {"name": "forecast", "status": "ok" if p else "blocked",
         "message": ("Timestral-%s · run %s · amont.forecasts (created_at, model_size) · P(T > %.0f °C) max %d %%"
                     % (p["model_size"], p["run_id"], thr, round(pmax * 100))) if p else "aucune prévision stockée"},
        {"name": "critic", "status": "ok" if ok else "blocked",
         "message": "admis : J+%s · bloqués : %s" % (", J+".join(map(str, ok)) or "aucun",
                                                     ", ".join("J+%d" % h for h in blocked) or "aucun")},
        {"name": "writer", "status": "ok", "message": out["text"]},
    ]
    return {
        "site": meta["site"], "river": meta["river"], "lat": meta["lat"], "lon": meta["lon"], "threshold_c": thr,
        "status": status, "temp_now": hist[-1]["temp_c"] if hist else (days[0]["q50"] if days else 0),
        "event": {"date": ev["date"], "p_shutdown": pmax, "lead_days": lead},
        "history": hist, "days": days,
        "cost": {"without": k(without), "with": k(withp), "savings": k(sav), "savings_min": k(sav * 0.65),
                 "savings_max": k(sav * 1.35)},
        "actions": actions, "agents": ag, "langfuse_url": url or "",
        "latency_s": round(latency, 1), "cost_eur": round(out["cost_usd"] * 0.92, 4),
        "sources": ("MODE FIXTURE : valeurs synthétiques" if fixture else
                    "Hub'Eau 05152000 · Timestral-%s · ClickHouse" % (p["model_size"] if p else "?")),
        "fetched_at": time.strftime("%d/%m/%Y %H:%M"), "run_id": out["run_id"], "trace_id": out["trace_id"],
        "run_status": out["status"],
    }


def run(body):
    as_of = body.get("date") or "2023-08-20"
    client = body.get("client") or {}
    fixture = None
    if not ch.available():
        with open(os.path.join(ROOT, "tests", "fixtures", "payload_2023-08-20.json"), encoding="utf-8") as f:
            fixture = json.load(f)
        as_of = fixture["as_of"]
    llm = mistral.chat if mistral.available() else None
    spent = 0.0
    if fixture is None:
        rows = ch.query_json("SELECT sum(cost_usd) AS s FROM amont.agent_outputs")
        spent = float(rows[0]["s"] or 0) if rows else 0.0
    tracer = get_tracer("amont.ask")
    t0 = time.time()
    out = agents.ask("Quel risque pour Golfech la semaine prochaine ?", as_of, ch, tracer, llm=llm,
                     known_plants=("golfech",), spent_before=spent, fixture_payload=fixture)
    if out["payload"] is None:
        raise LookupError("aucune prévision Timestral stockée pour %s au %s" % (out["plant"], as_of))
    if fixture is None:
        ch.insert_rows("amont.agent_outputs", out["outputs"])
        ch.insert_rows("amont.runs", [out["run_row"]])
        LAST_RUN[PLANTS.get(out["plant"], {}).get("site", out["plant"])] = out["run_id"]
    tracer.flush()
    site = _site(out, client, as_of, fixture is not None, time.time() - t0, tracer.url(), llm_on=llm is not None)
    return {"sites": [site]}


def decision(body):
    rid = body.get("run_id") or LAST_RUN.get(body.get("site", ""))
    if not rid or not ch.available():
        return {"ok": True, "stored": False, "reason": "mode fixture ou run inconnu : décision gardée côté front"}
    row = agents.approve(ch, rid, by=body.get("by", "dashboard"), refuse=body.get("action") == "refusé",
                         comment=body.get("reason", ""))
    return {"ok": True, "stored": True, "row": row}


def outbox(body):
    os.makedirs(os.path.join(ROOT, "sandbox"), exist_ok=True)
    with open(os.path.join(ROOT, "sandbox", "outbox.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps(body, ensure_ascii=False) + "\n")
    return {"ok": True, "sent": False, "note": "sandbox : rien n'est envoyé"}


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", os.environ.get("AMONT_WEB_ORIGIN", "http://localhost:3000"))
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", os.environ.get("AMONT_WEB_ORIGIN", "http://localhost:3000"))
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, {"clickhouse": ch.available(), "mistral": mistral.available(),
                                    "langfuse": bool(os.environ.get("LANGFUSE_PUBLIC_KEY"))})
        self._send(404, {"error": "inconnu"})

    def do_POST(self):
        if not (self.headers.get("Content-Type") or "").startswith("application/json"):
            return self._send(415, {"error": "JSON attendu"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}")
            route = {"/run": run, "/decision": decision, "/outbox": outbox}.get(self.path)
            if not route:
                return self._send(404, {"error": "inconnu"})
            self._send(200, route(body))
        except Exception as exc:  # renvoyé au front, jamais de secret dans le message
            self._send(500, {"error": redact("%s: %s" % (type(exc).__name__, exc))})


def serve(port=8000, host="127.0.0.1"):
    print("API Amont sur http://%s:%d  (ClickHouse %s, Mistral %s)" % (
        host, port, "ok" if ch.available() else "absent → fixture", "ok" if mistral.available() else "absent → gabarits"))
    ThreadingHTTPServer((host, port), Handler).serve_forever()
