import type { Client, Decision, OutboxItem, Run } from "./types";
import { mockRun } from "./mock";

// Brancher le back : définir NEXT_PUBLIC_API_URL dans .env.local (ex. http://localhost:8000)
const API = process.env.NEXT_PUBLIC_API_URL;

export const isLive = () => Boolean(API);

/** POST {API}/run  body {date, client}  ->  { sites: [...] }  (format dans lib/types.ts) */
export async function getRun(date: string, client: Client): Promise<Run> {
  if (!API) return mockRun(date, client);
  const r = await fetch(`${API}/run`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date, client }),
  });
  if (!r.ok) throw new Error(`Back : ${r.status}`);
  return r.json();
}

/** POST {API}/decision -> INSERT ClickHouse decisions */
export async function saveDecision(d: Decision) {
  if (!API) return;
  await fetch(`${API}/decision`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) }).catch(() => {});
}

/** POST {API}/outbox -> INSERT ClickHouse outbox (sandbox : rien ne part pour de vrai) */
export async function saveOutbox(o: OutboxItem) {
  if (!API) return;
  await fetch(`${API}/outbox`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) }).catch(() => {});
}
