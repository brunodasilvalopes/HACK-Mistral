# Amont · front Next.js

```bash
npm install
npm run dev        # http://localhost:3000
```

Tourne tout de suite sur des données simulées (`lib/mock.ts`).

## Brancher le back
1. Créer `.env.local` : `NEXT_PUBLIC_API_URL=http://localhost:8000`
2. Le back expose 3 routes (format exact dans `lib/types.ts`) :
   - `POST /run`  body `{date, client}`  → `{ "sites": [ ... ] }`
   - `POST /decision`  → INSERT ClickHouse `decisions`
   - `POST /outbox`    → INSERT ClickHouse `outbox` (sandbox, rien n'est envoyé)

Exemple FastAPI minimal (côté back) :

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

@app.post("/run")
def run(body: dict):
    return {"sites": run_analysis(body["date"], body["client"])}   # votre fonction

@app.post("/decision")
def decision(d: dict):
    ch.insert("decisions", [list(d.values())], column_names=list(d.keys())); return {"ok": True}

@app.post("/outbox")
def outbox(o: dict):
    ch.insert("outbox", [list(o.values())], column_names=list(o.keys())); return {"ok": True}
```
Lancer : `uvicorn api:app --port 8000`

## Écrans
Risques (alerte, coûts, plan, carte, prévision, centrales) · Prévisions · Plan d'action (messages Modifier / Envoyer) · Historique · Preuves (backtest, chiffres à remplacer) · Mon site (clic sur le badge du site en haut).
Bouton **Analyser** : déroulé des agents + alerte WhatsApp simulée.
