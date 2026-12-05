import type { Client, Decision, OutboxItem, Run } from "./types";
import { mockRun } from "./mock";

// Brancher le back : définir NEXT_PUBLIC_API_URL dans .env.local (ex. http://localhost:8000)
const API = process.env.NEXT_PUBLIC_API_URL;

let offline = false;
export const isLive = () => Boolean(API) && !offline;

/** POST {API}/run  body {date, client}  ->  { sites: [...] }  (format dans lib/types.ts) */
export async function getRun(date: string, client: Client): Promise<Run> {
  if (!API) return mockRun(date, client);
  try {
    const r = await fetch(`${API}/run`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, client }),
    });
    if (!r.ok) throw new Error(`Back : ${r.status}`);
    const j = await r.json();
    offline = false;
    return j;
  } catch {
    // back-end injoignable : on reste utilisable sur les données simulées, et l'en-tête le dit
    offline = true;
    return mockRun(date, client);
  }
}

/** POST {API}/decision -> agents.approve (amont.approvals), seulement pour un run stocké en proposal */
export async function saveDecision(d: Decision) {
  if (!API) return;
  await fetch(`${API}/decision`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) }).catch(() => {});
}

/** POST {API}/outbox -> sandbox/outbox.jsonl côté back : rien ne part pour de vrai */
export async function saveOutbox(o: OutboxItem) {
  if (!API) return;
  await fetch(`${API}/outbox`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) }).catch(() => {});
}
