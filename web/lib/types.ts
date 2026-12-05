// FORMAT CONTRAT : ce que le back renvoie (POST /run -> { sites: Site[] })

export type Status = "alerte" | "incertain" | "calme";

export interface Day { date: string; q10: number; q50: number; q90: number; p_over: number }
export interface Action {
  type: "clic" | "decalage" | "effacement";
  to: "fournisseur" | "infra" | "agregateur";
  title: string;
  text: string;
}
export interface Agent { name: string; status: "ok" | "blocked"; message: string }

export interface Site {
  site: string;
  river: string;
  lat: number;
  lon: number;
  threshold_c: number;
  status: Status;
  temp_now: number;
  event: { date: string; p_shutdown: number; lead_days: number };
  history: { date: string; temp_c: number }[];
  days: Day[];
  cost: { without: number; with: number; savings: number; savings_min: number; savings_max: number };
  actions: Action[];
  agents: Agent[];
  langfuse_url: string;
  latency_s: number;
  cost_eur: number;
  sources: string;
  fetched_at: string;
}

export interface Run { sites: Site[] }

export interface Client {
  name: string; city: string; lat: number; lon: number;
  mw: number; covered_pct: number; contract_price: number;
  supplier: string; supplier_email: string;
  infra_email: string;
  has_aggregator: boolean; aggregator_email: string;
  whatsapp: string; alert_min_keur: number;
}

export interface OutboxItem { id: string; site: string; title: string; to: string; text: string; status: "Envoyé" | "Confirmé"; at: string }
export interface Decision { site: string; action: "validé" | "refusé"; reason?: string; at: string }

export const DEFAULT_CLIENT: Client = {
  name: "DC Paris-Saclay", city: "Saclay", lat: 48.73, lon: 2.17,
  mw: 50, covered_pct: 60, contract_price: 75,
  supplier: "EDF Entreprises", supplier_email: "trading@fournisseur-demo.fr",
  infra_email: "infra@dc-demo.fr",
  has_aggregator: true, aggregator_email: "flex@agregateur-demo.fr",
  whatsapp: "+33 6 00 00 00 00", alert_min_keur: 20,
};
