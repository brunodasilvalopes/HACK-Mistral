import type { Client, Run, Site, Status } from "./types";
import { addDays, frDate, iso, parse } from "./format";

const SITES = [
  { site: "Golfech", river: "Garonne", lat: 44.106, lon: 0.845, threshold_c: 28, profile: 2.2 },
  { site: "Bugey", river: "Rhône", lat: 45.798, lon: 5.271, threshold_c: 28, profile: 0.9 },
  { site: "Nogent-sur-Seine", river: "Seine", lat: 48.515, lon: 3.518, threshold_c: 28, profile: -0.6 },
  { site: "Chooz", river: "Meuse", lat: 50.09, lon: 4.789, threshold_c: 28, profile: -1.8 },
];

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const r2 = (x: number) => Math.round(x * 100) / 100;
const k = (x: number) => Math.round(x / 1000) * 1000;

/** Données factices au format contrat. Remplacées par le back dès que NEXT_PUBLIC_API_URL est défini. */
export function mockRun(simDate: string, client: Client): Run {
  const d0 = parse(simDate);
  const exposed = client.mw * (1 - client.covered_pct / 100);
  const sites: Site[] = SITES.map((cfg) => {
    const rnd = rng(cfg.site + simDate);
    const u = (a: number, b: number) => a + (b - a) * rnd();
    const base = 25 + cfg.profile;
    const history = Array.from({ length: 14 }, (_, j) => {
      const i = 13 - j;
      return { date: iso(addDays(d0, -i)), temp_c: r2(base - 1.2 + 0.12 * (14 - i) + u(-0.4, 0.4)) };
    });
    const last = history[13].temp_c;
    const days = Array.from({ length: 10 }, (_, j) => {
      const h = j + 1;
      const q50 = last + 0.35 * h * Math.exp(-h / 6) + u(-0.2, 0.2);
      const spread = 0.6 + 0.22 * h;
      const sigma = spread / 1.2816;
      const p = 1 - 0.5 * (1 + erf((cfg.threshold_c - q50) / (sigma * Math.SQRT2)));
      return { date: iso(addDays(d0, h)), q10: r2(q50 - spread), q50: r2(q50), q90: r2(q50 + spread), p_over: Math.round(Math.min(Math.max(p, 0.03), 0.97) * 1000) / 1000 };
    });
    const ev = days.reduce((a, b) => (b.p_over > a.p_over ? b : a));
    const pmax = ev.p_over;
    const evDate = parse(ev.date);
    const status: Status = pmax >= 0.6 ? "alerte" : pmax >= 0.4 ? "incertain" : "calme";
    const nDays = Math.max(1, days.filter((x) => x.q50 > cfg.threshold_c).length);
    const hours = 24 * nDays;
    const without = exposed * hours * 120 * pmax;
    const clicMw = Math.round(exposed * 0.8);
    const withPlan = without * 0.3 + clicMw * hours * 9;
    const savings = Math.max(without - withPlan, 0);
    const week = isoWeek(evDate);
    const sat = addDays(evDate, ((6 - evDate.getDay() + 7) % 7) || 7);
    const actions: Site["actions"] = [
      { type: "clic", to: "fournisseur", title: "Bloquer le prix", text: `Bonjour, nous souhaitons cliquer ${clicMw} MW sur la semaine ${week}, prix maximum ${client.contract_price + 15} €/MWh. Merci de nous confirmer l'exécution.` },
      { type: "decalage", to: "infra", title: "Décaler les calculs", text: `Reprogrammer les entraînements non urgents du ${frDate(ev.date)} (12h-18h) vers le ${frDate(iso(sat))}` },
    ];
    if (client.has_aggregator)
      actions.push({ type: "effacement", to: "agregateur", title: "Proposer un effacement", text: `${Math.round(client.mw * 0.2)} MW disponibles le ${frDate(ev.date)} de 14h à 17h.` });
    const spread5 = days[4].q90 - days[4].q10;
    return {
      site: cfg.site, river: cfg.river, lat: cfg.lat, lon: cfg.lon, threshold_c: cfg.threshold_c,
      status, temp_now: last,
      event: { date: ev.date, p_shutdown: pmax, lead_days: Math.round((evDate.getTime() - d0.getTime()) / 86400000) },
      history, days,
      cost: { without: k(without), with: k(withPlan), savings: k(savings), savings_min: k(savings * 0.65), savings_max: k(savings * 1.35) },
      actions: status === "calme" ? [] : actions,
      agents: [
        { name: "Orchestrateur", status: "ok", message: "Plan : données, prévision, critique, rédaction" },
        { name: "Données", status: "ok", message: "Hub'Eau + météo émise le jour J, sans fuite" },
        { name: "Prévision", status: "ok", message: "Timestral, 10 jours, quantiles q10-q90" },
        status === "incertain"
          ? { name: "Critique", status: "blocked", message: "Proba entre 40 et 60 % : validation humaine" }
          : { name: "Critique", status: "ok", message: `Fourchette J+5 = ${spread5.toFixed(1).replace(".", ",")} °C, acceptée` },
        { name: "Rédacteur", status: "ok", message: `${status === "calme" ? 0 : actions.length} messages rédigés` },
      ],
      langfuse_url: "https://cloud.langfuse.com",
      latency_s: Math.round((6 + rnd() * 4) * 10) / 10,
      cost_eur: Math.round((0.02 + rnd() * 0.03) * 1000) / 1000,
      sources: "Données simulées · format Hub'Eau + Open-Meteo",
      fetched_at: new Date().toLocaleString("fr-FR"),
    };
  });
  return { sites };
}

function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}
