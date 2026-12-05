"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Icon, LogoMark, Menu, type IconName } from "@/components/kit";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site } from "@/lib/types";
import { deg, eur, frDate, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

/* ---------- palette ---------- */
const C = {
  bg: "#F6F5F2", soft: "#F4F3EF", line: "#E9E7E2", ink: "#23221F", ink2: "#55534E", muted: "#8E8B84",
  brand: "#23221F", brandSoft: "#F1EFEA", sun: "#23221F", sunSoft: "#F1EFEA", heat: "#23221F", heatSoft: "#F1EFEA",
  ok: "#23221F", okSoft: "#F1EFEA", neg: "#C2452D", lime: "#C6F25B",
  alert: "#DC3B3B", alertSoft: "#FDEEEE", alertInk: "#9F1F1F", good: "#2E8B57", goodSoft: "#EAF6EF",
};
const DEST: Record<Action["to"], string> = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" };
const DATA_SQL = "SELECT toString(day) AS obs_day, round(temp_mean_c, 2) AS obs_c FROM amont.river_temp_daily FINAL WHERE plant = {plant:String} AND day < {as_of:Date} ORDER BY day DESC LIMIT 7";
type View = "price" | "agents" | "plan" | "proof" | "history";
const shortDay = (iso: string) => { const s = new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", ""); return s[0].toUpperCase() + s.slice(1); };
const dm = (iso: string) => { const d = new Date(iso + "T12:00:00"); return `${d.getDate()}/${d.getMonth() + 1}`; };
const level = (price: number, contract: number) => (price >= contract * 1.75 ? 2 : price >= contract * 1.3 ? 1 : 0);
const LEVEL = [{ label: "Normal", col: C.ok, bg: C.soft }, { label: "Élevé", col: "#555555", bg: C.sunSoft }, { label: "Très élevé", col: C.heat, bg: C.heatSoft }];

type Log = { t: string; who: string; text: string; ok?: boolean };

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [date, setDate] = useState(isLive() ? "2023-07-08" : "2026-07-08");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("price");
  const [range, setRange] = useState<7 | 10>(10);
  const [sel, setSel] = useState<number | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [analysing, setAnalysing] = useState(false);
  const [step, setStep] = useState(-1);
  const [logs, setLogs] = useState<Log[]>([]);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const s = loadSession(), c = loadClient();
    if (!s) { router.replace("/"); return; }
    if (!c) { router.replace("/onboarding"); return; }
    setSession(s); setClient(c);
  }, [router]);

  useEffect(() => {
    if (!client) return;
    let ok = true;
    getRun(date, client).then((r) => { if (ok) { if (!r.sites[0]?.days?.length) { setError("Aucune prévision pour cette date"); return; } setRun(r); setError(""); } }).catch((e) => setError(String(e)));
    return () => { ok = false; };
  }, [date, client]);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenMsg(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const top: Site | undefined = sites[0];

  if (!client || !session || !top) {
    return <div className="min-h-screen grid place-items-center" style={{ background: C.bg }}><span className="flex items-center gap-3" style={{ color: C.muted }}><Icon name="refresh" className="spin" />{error || "Chargement…"}</span></div>;
  }

  /* ---------- prix jour par jour (scénario) ---------- */
  const nDays = top.days.length;
  const priceDays = Array.from({ length: nDays }, (_, i) => {
    const maxP = Math.max(...sites.map((s) => s.days[i]?.p_over ?? 0));
    const driver = sites.reduce((a, b) => ((b.days[i]?.p_over ?? 0) > (a.days[i]?.p_over ?? 0) ? b : a));
    const price = Math.round(client.contract_price + 160 * Math.max(0, maxP - 0.3) / 0.7);
    return { date: top.days[i].date, price, maxP, driver, lvl: level(price, client.contract_price) };
  });
  const calm = top.status === "calme";
  const peakIdx = priceDays.reduce((b, d, i) => (d.maxP > priceDays[b].maxP ? i : b), 0);
  const peak = priceDays[peakIdx];
  const expensive = priceDays.map((d, i) => ({ ...d, i })).filter((d) => d.lvl === 2);
  const firstExp = expensive[0], lastExp = expensive[expensive.length - 1];
  const day = Math.min(sel ?? peakIdx, Math.min(range, nDays) - 1);
  const pd = priceDays[day];
  const ratio = peak.price / client.contract_price;
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const evIdx = Math.max(0, top.days.findIndex((x) => x.date === top.event.date));

  /* ---------- décision ---------- */
  const decided = decisions.find((x) => x.site === top.site);
  const validated = decided?.action === "validé";
  const sentTitles = new Set(outbox.filter((o) => o.site === top.site).map((o) => o.title));
  const key = (i: number) => `${top.site}-${i}`;
  const isOn = (i: number) => checked[key(i)] !== false;
  const chosen = top.actions.map((a, i) => ({ a, i })).filter(({ i }) => isOn(i));
  const pending = calm ? 0 : !decided ? 1 : validated ? chosen.filter(({ a }) => !sentTitles.has(a.title)).length : 0;
  const addr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };

  const validate = () => {
    if (calm || decided || !chosen.length) return;
    const d: Decision = { site: top.site, action: "validé", at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    setToast("Plan validé · les messages sont prêts");
  };
  const decline = (reason: string) => {
    const d: Decision = { site: top.site, action: "refusé", reason, at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    setToast("Noté. Amont vous préviendra si le risque augmente.");
  };
  const send = (i: number) => {
    const a = top.actions[i]; if (!validated || sentTitles.has(a.title)) return;
    const o: OutboxItem = { id: `${top.site}-${i}-${Date.now()}`, site: top.site, title: a.title, to: `${DEST[a.to]} · ${addr[a.to]}`, text: drafts[key(i)] ?? a.text, status: "Envoyé", at: now() };
    setOutbox((p) => [o, ...p]); saveOutbox(o);
    setToast(`${a.title} · envoyé dans la sandbox`);
  };
  const sendAll = () => chosen.forEach(({ i }) => send(i));

  /* ---------- analyse : les agents en direct ---------- */
  const band = (h: number) => top.days[h] ? top.days[h].q90 - top.days[h].q10 : 0;
  const okH = top.days.slice(0, 7).map((_, h) => band(h) <= 4);
  const agentLines = (): Log[] => {
    const ts = () => new Date().toLocaleTimeString("fr-FR");
    const name = (n: string) => n.toLowerCase();
    return [
      { t: ts(), who: "orchestrator", text: `Mistral Large 4 · plan : data → forecast → critic → writer · centrale ${top.site.toLowerCase()} · J+1…J+7` },
      { t: ts(), who: "data", text: `SQL lecture seule (readonly=1) · ${DATA_SQL.slice(0, 92)}… · ${top.history.slice(-7).length} lignes` },
      { t: ts(), who: "forecast", text: `Timestral-28M · amont.forecasts (created_at, model_size = 28M) · q10/q50/q90 · P(T > ${top.threshold_c} °C) max ${pct(top.event.p_shutdown)} le ${frDate(top.event.date)}` },
      { t: ts(), who: "critic", text: `J+${okH.map((o, i) => (o ? i + 1 : null)).filter(Boolean).join(", J+")} admis · ${okH.filter((o) => !o).length ? `J+${okH.map((o, i) => (!o ? i + 1 : null)).filter(Boolean).join(", J+")} bloqués (fourchette > 4 °C)` : "aucune échéance bloquée"}`, ok: okH.some(Boolean) },
      { t: ts(), who: "writer", text: calm ? "aucune action proposée" : `${top.actions.length} messages rédigés · chaque nombre vérifié contre le payload · rien n'est envoyé` },
      { t: ts(), who: "langfuse", text: `trace envoyée · ${String(top.latency_s).replace(".", ",")} s · ${top.cost_eur.toFixed(3).replace(".", ",")} € · ${top.agents.map((a) => name(a.name)).length} spans` },
    ];
  };
  const analyse = async () => {
    if (analysing) return;
    timers.current.forEach(clearTimeout); timers.current = [];
    setView("agents"); setAnalysing(true); setStep(0); setLogs([]);
    let lines = agentLines();
    if (isLive()) {
      try {
        const r = await getRun(date, client);
        if (!r.sites[0]?.days?.length) { setError("Aucune prévision pour cette date"); setAnalysing(false); return; }
        setRun(r);
        const s = [...r.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown)[0];
        lines = [...s.agents.map((a) => ({ t: "", who: a.name.toLowerCase(), text: a.message, ok: a.status === "ok" })),
          { t: "", who: "langfuse", text: `trace ${s.langfuse_url ? "envoyée à Langfuse" : "no-op (clés Langfuse absentes)"} · ${String(s.latency_s).replace(".", ",")} s · ${s.cost_eur.toFixed(4).replace(".", ",")} € · ${s.sources}` }];
      } catch (e) { setError(String(e)); setAnalysing(false); return; }
    }
    lines.forEach((l, i) => timers.current.push(setTimeout(() => { setLogs((p) => [...p, { ...l, t: new Date().toLocaleTimeString("fr-FR") }]); setStep(i + 1); }, 700 * (i + 1))));
    timers.current.push(setTimeout(() => { setAnalysing(false); setLastRun(now()); setToast(calm ? "Analyse terminée · pas de hausse prévue" : `Analyse terminée · ${pct(top.event.p_shutdown)} de risque sur ${top.site}`); }, 700 * (lines.length + 1)));
  };

  const NAV: { group?: string; items: { v?: View; label: string; icon: IconName; badge?: number; go?: () => void }[] }[] = [
    { items: [{ v: "price", label: "Prix de l'énergie", icon: "bolt" }] },
    { group: "Décisions", items: [{ v: "plan", label: "Plan d'action", icon: "send", badge: pending }, { v: "history", label: "Historique", icon: "history" }] },
    { group: "Back-end", items: [{ v: "agents", label: "Agents en direct", icon: "layers" }, { v: "proof", label: "Preuves", icon: "chart" }] },
    { group: "Compte", items: [{ label: "Mon site", icon: "building", go: () => router.push("/onboarding") }, { label: "Se déconnecter", icon: "logout", go: () => { signOut(); router.push("/"); } }] },
  ];
  const TITLES: Record<View, string> = { price: "Prix de l'énergie", agents: "Agents en direct", plan: "Plan d'action", proof: "Preuves", history: "Historique" };
  const trace = top.langfuse_url ? <a href={top.langfuse_url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline" style={{ color: C.brand }}>Trace Langfuse ↗</a> : <span>trace Langfuse no-op (clés absentes)</span>;

  return (
    <div className="min-h-screen flex" style={{ background: C.bg, color: C.ink }}>
      {/* ================= BARRE LATÉRALE ================= */}
      <aside className="no-print hidden lg:flex w-[248px] shrink-0 flex-col sticky top-0 h-screen">
        <div className="h-[76px] px-6 flex items-center gap-2.5" style={{ color: C.brand }}>
          <LogoMark size={22} /><span className="text-[18px] font-semibold tracking-[-0.01em]">amont</span>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 flex flex-col gap-0.5" aria-label="Navigation">
          {NAV.map((g, gi) => (
            <div key={gi} className="flex flex-col gap-0.5">
              {g.group && <p className="px-3 pt-5 pb-1.5 text-[12.5px]" style={{ color: C.muted }}>{g.group}</p>}
              {g.items.map((it) => {
                const on = it.v === view;
                return (
                  <button key={it.label} onClick={() => (it.go ? it.go() : setView(it.v!))} aria-current={on ? "page" : undefined}
                    className={`h-10 px-3 rounded-[10px] flex items-center gap-3 text-[14.5px] transition-colors ${on ? "" : "hover:bg-black/[.03]"}`} style={on ? { background: "#EFEEEA" } : undefined}>
                    <Icon name={it.icon} size={18} stroke={1.5} />
                    <span className="flex-1 text-left">{it.label}</span>
                    {!!it.badge && <span className="min-w-6 h-6 px-1.5 rounded-[6px] text-[12px] font-semibold grid place-items-center tabular text-white" style={{ background: it.v === "plan" ? C.alert : "#8E8B84" }}>{it.badge}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="p-3">
          <Menu up align="left" width={230}
            header={<div className="px-2.5 pt-1.5 pb-2.5 border-b mb-1" style={{ borderColor: C.line }}><p className="text-[13px] font-medium truncate">{session.email}</p><p className="text-[12px]" style={{ color: C.muted }}>{client.name} · {client.mw} MW</p></div>}
            items={[{ label: "Mon site", icon: "settings", onClick: () => router.push("/onboarding") }, { label: "Se déconnecter", icon: "logout", onClick: () => { signOut(); router.push("/"); }, danger: true }]}
            trigger={(o, t) => (
              <button onClick={t} aria-expanded={o} className="h-12 px-2 rounded-[10px] flex items-center gap-2.5 hover:bg-black/[.03] w-full">
                <span className="size-8 rounded-full grid place-items-center text-[11px] font-semibold text-white shrink-0" style={{ background: C.brand }}>{initials(session.email)}</span>
                <span className="flex-1 min-w-0 text-left"><span className="block text-[13px] font-medium truncate">{client.name}</span><span className="block text-[11.5px] truncate" style={{ color: C.muted }}>{session.email}</span></span>
              </button>
            )} />
        </div>
      </aside>

      {/* ================= CONTENU ================= */}
      <div className="flex-1 min-w-0 lg:py-2 lg:pr-2">
        <main className="min-h-full bg-white lg:rounded-[12px] lg:border" style={{ borderColor: C.line }}>
          <div className="lg:hidden h-14 px-4 flex items-center justify-between border-b" style={{ borderColor: C.line }}>
            <span className="flex items-center gap-2" style={{ color: C.brand }}><LogoMark size={18} /><span className="font-semibold">amont</span></span>
            <Menu align="right" width={220} items={[...NAV.flatMap((g) => g.items.map((it) => ({ label: it.label, icon: it.icon, onClick: () => (it.go ? it.go() : setView(it.v!)) }))), { label: "Se déconnecter", icon: "logout" as IconName, onClick: () => { signOut(); router.push("/"); }, danger: true }]}
              trigger={(o, t) => <button onClick={t} aria-label="Menu" aria-expanded={o} className="size-9 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line }}><Icon name="menu" /></button>} />
          </div>

          <div key={view} className="max-w-[1180px] mx-auto px-5 md:px-12 lg:px-16 py-8 md:py-11 flex flex-col">
            {/* ---------- en-tête ---------- */}
            <div className="rise flex flex-wrap items-center justify-between gap-4 mb-9">
              <div>
                <h1 className="text-[32px] md:text-[36px] font-semibold tracking-[-0.03em]">{TITLES[view]}</h1>
                <p className="text-[13.5px] mt-1" style={{ color: C.muted }}>{client.name} · {client.mw} MW · {exposed} MW achetés au prix du marché</p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                
                <label className="h-10 pl-3.5 pr-2 rounded-[10px] border flex items-center gap-2 text-[13px]" style={{ borderColor: C.line }}>
                  <span style={{ color: C.muted }}>Date</span>
                  <input type="date" value={date} min="2022-06-01" max="2026-09-20" aria-label="Date d'analyse"
                    onChange={(e) => { const v = e.target.value; if (!v || v < "2022-06-01" || v > "2026-09-20") return; timers.current.forEach(clearTimeout); timers.current = []; setAnalysing(false); setDate(v); setSel(null); setDecisions([]); setOutbox([]); setLogs([]); setStep(-1); setDrafts({}); setChecked({}); setOpenMsg(null); }} className="bg-transparent outline-none tabular" />
                </label>
                <button onClick={analyse} disabled={analysing} className="h-10 px-4 rounded-[10px] text-white text-[13.5px] font-medium inline-flex items-center gap-2 hover:brightness-110 active:scale-[.98] transition-all disabled:opacity-70" style={{ background: C.brand }}>
                  <Icon name="refresh" size={15} className={analysing ? "spin" : ""} />Analyser
                </button>
              </div>
            </div>
            {error && <p className="text-[13px] mb-6" style={{ color: C.neg }}>{error}</p>}

            {/* =============================== PRIX =============================== */}
            {view === "price" && (
              <>
                {/* état : alerte, protégé ou calme — visible en premier */}
                {!calm && !decided && (
                  <section className="rise mb-5 rounded-[10px] border flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4" style={{ background: C.alertSoft, borderColor: "#F4C7C7", borderLeft: `4px solid ${C.alert}` }}>
                    <span className="size-10 rounded-[8px] grid place-items-center shrink-0 text-white" style={{ background: C.alert }}><Icon name="warning" size={20} stroke={2} /></span>
                    <div className="flex-1 min-w-[260px]">
                      <p className="text-[15px] font-semibold" style={{ color: C.alertInk }}>Alerte · hausse du prix dans {peakIdx + 1} jour{peakIdx ? "s" : ""}, action recommandée</p>
                      <p className="text-[13.5px] mt-0.5" style={{ color: C.ink2 }}>
                        {top.site} risque de s&apos;arrêter {frDateLong(top.event.date)} ({pct(top.event.p_shutdown)}). Prix attendu {peak.price} €/MWh au lieu de {client.contract_price} €.
                        {" "}Sans action : <b style={{ color: C.ink }}>+{eur(top.cost.without)}</b>.
                      </p>
                    </div>
                    <button onClick={() => setView("plan")} className="h-10 px-4 rounded-[8px] text-white text-[13.5px] font-medium inline-flex items-center gap-2 hover:brightness-110 transition-all" style={{ background: C.alert }}>
                      Voir le plan d&apos;action<Icon name="arrowright" size={14} />
                    </button>
                  </section>
                )}
                {!calm && decided?.action === "validé" && (
                  <section className="rise mb-5 rounded-[10px] border flex items-center gap-4 px-5 py-4" style={{ background: C.goodSoft, borderColor: "#CBE8D6", borderLeft: `4px solid ${C.good}` }}>
                    <span className="size-10 rounded-[8px] grid place-items-center shrink-0 text-white" style={{ background: C.good }}><Icon name="shield" size={20} stroke={2} /></span>
                    <div className="flex-1"><p className="text-[15px] font-semibold" style={{ color: "#1E5E3A" }}>Vous êtes protégé · plan validé à {decided.at}</p><p className="text-[13.5px]" style={{ color: C.ink2 }}>Surcoût ramené à +{eur(top.cost.with)} au lieu de +{eur(top.cost.without)}. Amont continue de surveiller {top.site}.</p></div>
                  </section>
                )}
                {!calm && decided?.action === "refusé" && (
                  <section className="rise mb-5 rounded-[10px] border flex items-center gap-4 px-5 py-4" style={{ background: "#FFF7E8", borderColor: "#F2DDB0", borderLeft: "4px solid #D99A1E" }}>
                    <span className="size-10 rounded-[8px] grid place-items-center shrink-0 text-white" style={{ background: "#D99A1E" }}><Icon name="warning" size={20} stroke={2} /></span>
                    <div className="flex-1"><p className="text-[15px] font-semibold" style={{ color: "#7A5208" }}>Risque non couvert · vous avez choisi de ne rien faire</p><p className="text-[13.5px]" style={{ color: C.ink2 }}>Surcoût attendu +{eur(top.cost.without)}. Motif : {decided.reason}.</p></div>
                    <button onClick={() => setView("plan")} className="h-10 px-4 rounded-[8px] border text-[13.5px] bg-white" style={{ borderColor: "#E6D3A8" }}>Revoir</button>
                  </section>
                )}
                {calm && (
                  <section className="rise mb-5 rounded-[10px] border flex items-center gap-4 px-5 py-4" style={{ background: C.goodSoft, borderColor: "#CBE8D6", borderLeft: `4px solid ${C.good}` }}>
                    <span className="size-10 rounded-[8px] grid place-items-center shrink-0 text-white" style={{ background: C.good }}><Icon name="check" size={20} stroke={2.2} /></span>
                    <div><p className="text-[15px] font-semibold" style={{ color: "#1E5E3A" }}>Tout va bien · aucune hausse prévue sur {nDays} jours</p><p className="text-[13.5px]" style={{ color: C.ink2 }}>Vous pouvez acheter normalement. Amont vous préviendra si la situation change.</p></div>
                  </section>
                )}

                {/* la centrale (vraie photo) et ses chiffres */}
                <section className="rise grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-4" style={{ animationDelay: "40ms" }}>
                  <div className="relative rounded-[10px] overflow-hidden min-h-[340px] lg:min-h-[380px] bg-[#C9D2D6]">
                    <img src="/golfech.jpg" alt={`Centrale nucléaire de ${top.site}`} className="absolute inset-0 w-full h-full object-cover object-[46%_45%] scale-[1.12] origin-[46%_45%]" />
                    <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(20,19,17,0) 35%, rgba(20,19,17,.72) 100%)" }} />
                    <div className="absolute left-6 right-6 bottom-8 text-white flex flex-col gap-2">
                      <h2 className="text-[40px] md:text-[48px] font-semibold tracking-[-0.035em] leading-none">{top.site}</h2>
                      <p className="text-[14.5px] text-white/85 max-w-[560px] leading-relaxed">
                        {calm ? <>Pas de risque d&apos;arrêt sur {nDays} jours : le prix de l&apos;électricité reste stable.</>
                          : <>Le prix va {ratio >= 2.2 ? `être multiplié par ${t1(ratio)}` : ratio >= 1.8 ? "presque doubler" : ratio < 1.05 ? "rester proche de votre contrat" : `monter de ${Math.round((ratio - 1) * 100)} %`} {frDateLong(peak.date)}. <b className="text-white">Évitez d&apos;acheter au marché {firstExp && lastExp && firstExp.i !== lastExp.i ? `du ${frDate(firstExp.date)} au ${frDate(lastExp.date)}` : frDateLong(peak.date)}.</b></>}
                      </p>
                    </div>
                    <span className="absolute bottom-3 right-4 text-[10.5px] text-white/55">Photo : John Seb Barber · CC BY 2.0</span>
                  </div>
                  <div className="rounded-[10px] border flex flex-col" style={{ borderColor: C.line }}>
                    <div className="px-5 py-4 text-[14px] font-medium border-b rounded-t-[10px]" style={{ background: C.soft, borderColor: C.line }}>Centrale surveillée · {top.river}</div>
                    {[
                      ["Eau aujourd'hui", deg(top.temp_now), false],
                      ["Pic prévu", deg(Math.max(...top.days.map((x) => x.q50))), Math.max(...top.days.map((x) => x.q50)) > top.threshold_c],
                      ["Seuil légal", `${top.threshold_c} °C`, false],
                      ["Risque d'arrêt", calm ? pct(top.event.p_shutdown) : `${pct(top.event.p_shutdown)} · ${frDate(top.event.date)}`, !calm],
                      ["Prix au pic", `${peak.price} €/MWh`, !calm],
                    ].map(([l, v, hot]) => (
                      <div key={l as string} className="flex-1 px-5 py-3.5 flex items-center justify-between gap-3 border-b last:border-b-0" style={{ borderColor: C.line }}>
                        <span className="text-[13.5px]" style={{ color: C.ink2 }}>{l}</span>
                        <span className="text-[16px] font-semibold tabular" style={{ color: hot ? C.heat : C.ink }}>{v}</span>
                      </div>
                    ))}
                  </div>
                </section>

                {/* widgets */}
                <section className="rise grid grid-cols-1 md:grid-cols-3 gap-4 mt-6" style={{ animationDelay: "160ms" }}>
                  <GrainCard tone="warm" kicker="Vous économisez" value={calm ? "0 €" : eur(top.cost.savings)} sub={calm ? "aucune action nécessaire" : `si vous suivez le plan · sans rien faire +${eur(top.cost.without)}`}
                    action={calm ? undefined : { label: "Voir le plan", onClick: () => setView("plan") }} />
                  <GrainCard tone="sand" kicker="Prix au pic" value={`${peak.price} €/MWh`} sub={`${frDateLong(peak.date)} · contrat ${client.contract_price} €`} />
                  <GrainCard tone="cool" kicker="Risque d'arrêt" value={pct(top.event.p_shutdown)} sub={`${top.site} · ${calm ? "sur 10 jours" : frDateLong(top.event.date)}`}
                    action={{ label: "Voir les agents", onClick: analyse }} />
                </section>

                {/* prix jour par jour : ligne continue, jours chers en rouge */}
                <section className="rise mt-8" style={{ animationDelay: "240ms" }}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                    <h2 className="text-[16px] font-semibold tracking-[-0.01em]">Prix des {nDays} prochains jours</h2>
                    <span className="text-[12.5px] flex items-center gap-3" style={{ color: C.muted }}>
                      <span className="flex items-center gap-1.5"><span className="w-3 h-[3px]" style={{ background: C.alert }} />à éviter</span>€/MWh · contrat {client.contract_price} €
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-[10px] border" style={{ borderColor: C.line }}>
                    <div className="grid min-w-[620px]" style={{ gridTemplateColumns: `repeat(${nDays}, minmax(0, 1fr))` }}>
                      {priceDays.map((d, i) => {
                        const on = i === day, bad = d.lvl === 2;
                        return (
                          <button key={d.date} onClick={() => setSel(i)} aria-pressed={on}
                            className="relative px-3 pt-4 pb-3 flex flex-col gap-1 text-left border-l first:border-l-0 transition-colors hover:bg-[#FAF9F6]"
                            style={{ borderColor: C.line, background: on ? C.soft : bad ? "#FFF8F8" : "#fff" }}>
                            <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: bad ? C.alert : d.lvl === 1 ? "#E9B949" : "transparent" }} />
                            <span className="text-[12px]" style={{ color: on ? C.ink : C.muted, fontWeight: on ? 600 : 400 }}>{shortDay(d.date)} {dm(d.date)}</span>
                            <span className="text-[18px] font-semibold tracking-[-0.02em] tabular">{d.price} €</span>
                            <span className="text-[11px] whitespace-nowrap font-medium" style={{ color: bad ? C.alertInk : d.lvl === 1 ? "#8A6510" : C.muted }}>{bad ? "À éviter" : d.lvl === 1 ? "Élevé" : "Normal"}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-[13px] mt-3" style={{ color: C.ink2 }}>
                    <b>{shortDay(pd.date)} {dm(pd.date)}</b> : {pd.price} €/MWh ({pd.price >= client.contract_price ? "+" : ""}{pd.price - client.contract_price} € par rapport à votre contrat) · centrale la plus à risque : {pd.driver.site} ({pct(pd.maxP)})
                  </p>
                </section>
              </>
            )}

            {/* =============================== AGENTS =============================== */}
            {view === "agents" && (
              <>
                <section className="rise grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
                  <div className="rounded-[10px] border overflow-hidden" style={{ borderColor: C.line }}>
                    <div className="px-5 py-4 text-[15px] font-medium border-b flex justify-between" style={{ background: C.soft, borderColor: C.line }}>Pipeline<span className="text-[12.5px] font-normal" style={{ color: C.muted }}>ordre imposé par le code</span></div>
                    {["Orchestrateur", "Données (SQL)", "Prévision Timestral", "Critique", "Rédacteur", "Langfuse"].map((n, i) => {
                      const done = step > i, active = analysing && step === i;
                      return (
                        <div key={n} className="px-5 py-3.5 flex items-center gap-3 border-b last:border-b-0 text-[14px]" style={{ borderColor: C.line, opacity: step < 0 || done || active ? 1 : 0.4 }}>
                          <span className="size-6 rounded-full grid place-items-center shrink-0 transition-colors" style={{ background: done ? C.lime : active ? C.sunSoft : "#EFEEEA", color: C.ink }}>
                            {done ? <Icon name="check" size={12} stroke={2.6} /> : active ? <Icon name="refresh" size={11} className="spin" /> : <span className="text-[11px]">{i + 1}</span>}
                          </span>
                          <span className="flex-1">{n}</span>
                          <span className="text-[12px]" style={{ color: C.muted }}>{["Mistral Large 4", "ClickHouse", "28M", "règles", "Mistral Large 4", "OTel"][i]}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="rounded-[10px] overflow-hidden flex flex-col min-h-[360px]" style={{ background: "#141413" }}>
                    <div className="px-5 py-3.5 flex items-center justify-between text-[13px] border-b border-white/10 text-white/80">
                      <span className="flex items-center gap-2">{analysing ? "Analyse en cours…" : logs.length ? `Terminé · ${lastRun}` : "En attente"}</span>
                      <span className="font-mono text-[12px] text-white/45">bin/amont ask --as-of {date}</span>
                    </div>
                    <div className="flex-1 p-5 font-mono text-[12.5px] leading-relaxed flex flex-col gap-2.5 overflow-y-auto">
                      {logs.length === 0 && !analysing && (
                        <div className="m-auto text-center flex flex-col items-center gap-3 font-sans">
                          <p className="text-white/60 text-[14px]">Cliquez sur Analyser pour voir les agents travailler en direct.</p>
                          <button onClick={analyse} className="h-10 px-4 rounded-[10px] text-white text-[13.5px] font-medium inline-flex items-center gap-2" style={{ background: C.brand }}><Icon name="refresh" size={14} />Analyser le {frDate(date)}</button>
                        </div>
                      )}
                      {logs.map((l, i) => (
                        <div key={i} className="fade flex gap-3">
                          <span className="text-white/35 shrink-0">{l.t}</span>
                          <span className="shrink-0 w-[110px] truncate" style={{ color: l.who === "critic" ? "#BBBBBB" : "#FFFFFF" }}>{l.who}</span>
                          <span className="text-white/85 break-words min-w-0">{l.text}</span>
                        </div>
                      ))}
                      {analysing && <span className="inline-block w-2 h-4 bg-white/70 animate-pulse" />}
                    </div>
                  </div>
                </section>
                {!analysing && logs.length > 0 && (
                  <section className="rise mt-5 rounded-[10px] border p-5 flex flex-wrap items-center gap-4" style={{ borderColor: C.line }}>
                    <span className="flex-1 min-w-[260px] text-[15px]">
                      {calm ? <>Décision : <b>pas de risque</b>, aucune action.</> : <>Décision : <b style={{ color: C.heat }}>{pct(top.event.p_shutdown)} de risque sur {top.site}</b> {frDateLong(top.event.date)} · sans rien faire +{eur(top.cost.without)} · avec le plan +{eur(top.cost.with)} · économie {eur(top.cost.savings)} ({eur(top.cost.savings_min)} – {eur(top.cost.savings_max)})</>}
                    </span>
                    <span className="text-[13px]" style={{ color: C.muted }}>{String(top.latency_s).replace(".", ",")} s · {top.cost_eur.toFixed(3).replace(".", ",")} € · {trace}</span>
                    {!calm && <button onClick={() => setView("plan")} className="h-10 px-4 rounded-[10px] text-white text-[13.5px] font-medium inline-flex items-center gap-2" style={{ background: C.brand }}>Voir le plan<Icon name="arrowright" size={14} /></button>}
                  </section>
                )}
              </>
            )}

            {/* =============================== PLAN =============================== */}
            {view === "plan" && (
              <>
                <div className="rise grid grid-cols-1 md:grid-cols-3 gap-3">
                  <Stat label="Sans rien faire" value={calm ? "0 €" : `+${eur(top.cost.without)}`} sub="surcoût attendu" />
                  <Stat label="Avec le plan" value={calm ? "0 €" : `+${eur(top.cost.with)}`} sub="surcoût restant" />
                  <Stat label="Vous économisez" value={calm ? "0 €" : eur(top.cost.savings)} sub={`fourchette ${eur(top.cost.savings_min)} – ${eur(top.cost.savings_max)}`} accent />
                </div>
                <Section title={validated ? "Messages prêts" : "Actions recommandées"} delay={100}>
                  <div className="rounded-[10px] border" style={{ borderColor: C.line }}>
                    <div className="px-5 py-4 flex items-center justify-between gap-3 border-b text-[14px] rounded-t-[10px]" style={{ background: C.soft, borderColor: C.line }}>
                      <span className="font-medium">{calm ? "Aucune action nécessaire" : `${top.site} · ${frDateLong(top.event.date)}`}</span>
                      <span style={{ color: C.muted }}>{validated ? "Envoi en sandbox : rien ne part réellement" : "Rien ne part sans votre validation"}</span>
                    </div>
                    {calm ? <p className="px-5 py-8 text-[14px]" style={{ color: C.muted }}>Votre contrat actuel suffit.</p>
                      : decided?.action === "refusé" ? (
                        <div className="px-5 py-5 flex items-center justify-between gap-3 text-[14px]"><span style={{ color: C.ink2 }}>Aucune action retenue · {decided.reason}</span><button onClick={() => setDecisions((p) => p.filter((x) => x !== decided))} className="h-9 px-3 rounded-[8px] border text-[13px]" style={{ borderColor: C.line }}>Revoir</button></div>
                      ) : (
                        <>
                          {top.actions.map((a, i) => {
                            const on = isOn(i), sent = sentTitles.has(a.title);
                            if (validated && !on) return null;
                            return (
                              <div key={a.title} className="px-5 py-4 flex items-center gap-4 border-b" style={{ borderColor: C.line }}>
                                {!validated ? (
                                  <button role="checkbox" aria-checked={on} aria-label={a.title} onClick={() => setChecked((c) => ({ ...c, [key(i)]: !on }))} className="size-5 rounded-[5px] border grid place-items-center shrink-0"
                                    style={on ? { background: C.brand, borderColor: C.brand, color: "#fff" } : { borderColor: "#CFCEC8" }}>{on && <Icon name="check" size={12} stroke={2.6} />}</button>
                                ) : <span className="size-5 rounded-full grid place-items-center shrink-0" style={{ background: sent ? C.okSoft : C.sunSoft, color: sent ? C.ok : "#555555" }}><Icon name={sent ? "check" : "send"} size={11} /></span>}
                                <span className={`flex-1 min-w-0 ${on ? "" : "opacity-45"}`}>
                                  <span className="block text-[15px] font-medium">{a.title}</span>
                                  <span className="block text-[13px] truncate" style={{ color: C.muted }}>{DEST[a.to]} · {addr[a.to]}</span>
                                </span>
                                <button onClick={() => setOpenMsg(i)} className="h-9 px-3 rounded-[8px] border text-[13px] hover:bg-black/[.02]" style={{ borderColor: C.line }}>{validated && !sent ? "Modifier" : "Lire"}</button>
                                {validated && (sent
                                  ? <span className="text-[13px] w-[128px] inline-flex items-center justify-end gap-2"><span className="size-2 rounded-full" style={{ background: C.lime }} />Envoyé · sandbox</span>
                                  : <button onClick={() => send(i)} className="h-9 w-[128px] rounded-[8px] text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5" style={{ background: C.brand }}><Icon name="send" size={13} />Envoyer</button>)}
                              </div>
                            );
                          })}
                          <div className="px-5 py-4 flex flex-wrap items-center justify-end gap-2">
                            {!validated ? (
                              <>
                                <Menu align="right" width={250} items={["Je suis déjà couvert", "C'est trop cher", "Je ne crois pas à la prévision"].map((r) => ({ label: r, onClick: () => decline(r) }))}
                                  trigger={(o, t) => <button onClick={t} aria-expanded={o} className="h-10 px-4 rounded-[10px] text-[14px] hover:bg-black/[.03]" style={{ color: C.ink2 }}>Ne rien faire</button>} />
                                <button onClick={validate} disabled={!chosen.length} className="h-10 px-5 rounded-[10px] text-white text-[14px] font-medium inline-flex items-center gap-2 disabled:opacity-40" style={{ background: C.brand }}><Icon name="check" size={14} />Valider le plan ({chosen.length})</button>
                              </>
                            ) : pending > 0 ? (
                              <button onClick={sendAll} className="h-10 px-5 rounded-[10px] text-white text-[14px] font-medium inline-flex items-center gap-2" style={{ background: C.brand }}><Icon name="send" size={14} />Tout envoyer ({pending})</button>
                            ) : <span className="text-[14px] font-medium inline-flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: C.lime }} />Tous les messages sont partis dans la sandbox.</span>}
                          </div>
                        </>
                      )}
                  </div>
                  <p className="text-[12.5px] mt-3" style={{ color: C.muted }}>Analyse : {String(top.latency_s).replace(".", ",")} s · {top.cost_eur.toFixed(3).replace(".", ",")} € · {trace} · coûts en euros = scénario calculé sur votre exposition.</p>
                </Section>
              </>
            )}

            {/* =============================== PREUVES =============================== */}
            {view === "proof" && (
              <>
                <div className="rise grid grid-cols-1 md:grid-cols-3 gap-3">
                  <Stat label="Erreur moyenne à J+1" value="0,63 °C" sub="contre 0,90 °C pour la persistance" accent />
                  <Stat label="Émissions testées" value="244" sub="par échéance · étés 2022 et 2023" />
                  <Stat label="Durée du backtest" value="13 s" sub="dont 12,8 s de Timestral-28M" />
                </div>
                <Section title="Backtest sur données non vues" delay={100}>
                  <div className="rounded-[10px] border overflow-x-auto" style={{ borderColor: C.line }}>
                    <table className="w-full min-w-[560px] text-[14px]">
                      <thead><tr className="text-left text-[13px]" style={{ background: C.soft, color: C.ink2 }}>{["Échéance", "MAE Timestral", "MAE persistance", "Brier Timestral", "Brier persistance"].map((h) => <th key={h} className="font-medium px-5 py-3.5">{h}</th>)}</tr></thead>
                      <tbody>
                        {[["J+1", "0,632 °C", "0,905 °C", "0,0360", "0,0820"], ["J+3", "0,924 °C", "1,370 °C", "0,0517", "0,1230"], ["J+5", "1,083 °C", "1,664 °C", "0,0688", "0,1311"], ["J+7", "1,227 °C", "1,845 °C", "0,0812", "0,1393"], ["J+10", "1,495 °C", "2,110 °C", "0,0799", "0,1557"]].map((r) => (
                          <tr key={r[0]} className="border-t tabular" style={{ borderColor: C.line }}>
                            <td className="px-5 py-3.5 font-medium">{r[0]}</td><td className="px-5 py-3.5" style={{ color: C.brand }}>{r[1]}</td><td className="px-5 py-3.5" style={{ color: C.muted }}>{r[2]}</td><td className="px-5 py-3.5" style={{ color: C.brand }}>{r[3]}</td><td className="px-5 py-3.5" style={{ color: C.muted }}>{r[4]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-[13.5px] leading-relaxed" style={{ color: C.ink2 }}>
                    <p className="rounded-[12px] p-4" style={{ background: C.soft }}><b style={{ color: C.ink }}>Mesuré, pas simulé.</b> Golfech, Garonne à St-Aignan (Hub&apos;Eau), contexte de 365 jours strictement antérieur à chaque émission, scores calculés en SQL dans ClickHouse. Run <span className="font-mono text-[12.5px]">bt-aad4adbc9fac</span>, 5 déc. 2026.</p>
                    <p className="rounded-[12px] p-4" style={{ background: C.soft }}><b style={{ color: C.ink }}>Limite assumée.</b> Timestral bat la persistance à toutes les échéances, mais n&apos;a pas anticipé le début de l&apos;épisode d&apos;août 2023 (délai 0). Brier sur seuil proxy 25 °C (station amont). Prix et coûts du tableau de bord : scénario.</p>
                  </div>
                </Section>
              </>
            )}

            {/* =============================== HISTORIQUE =============================== */}
            {view === "history" && (
              <div className="rise rounded-[10px] border overflow-hidden" style={{ borderColor: C.line }}>
                {decisions.length === 0 && outbox.length === 0 ? <p className="px-5 py-10 text-center text-[14px]" style={{ color: C.muted }}>Aucune décision pour l&apos;instant.</p> : (
                  <>
                    {outbox.map((o) => (
                      <div key={o.id} className="fade px-5 py-4 flex items-center gap-4 border-b text-[14px]" style={{ borderColor: C.line }}>
                        <span className="size-9 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line, color: C.ok }}><Icon name="send" size={14} /></span>
                        <span className="flex-1 min-w-0"><span className="block font-medium">{o.title} · envoyé (sandbox)</span><span className="block text-[13px] truncate" style={{ color: C.muted }}>{o.to}</span></span>
                        <span className="tabular text-[13px]" style={{ color: C.muted }}>{o.at}</span>
                      </div>
                    ))}
                    {decisions.map((x, i) => (
                      <div key={i} className="fade px-5 py-4 flex items-center gap-4 border-b last:border-b-0 text-[14px]" style={{ borderColor: C.line }}>
                        <span className="size-9 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line }}><Icon name={x.action === "validé" ? "check" : "x"} size={14} /></span>
                        <span className="flex-1"><span className="block font-medium">{x.site} · {x.action === "validé" ? "plan validé par un humain" : "aucune action"}</span>{x.reason && <span className="block text-[13px]" style={{ color: C.muted }}>{x.reason}</span>}</span>
                        <span className="tabular text-[13px]" style={{ color: C.muted }}>{x.at}</span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* ================= MESSAGE ================= */}
      {openMsg !== null && top.actions[openMsg] && (
        <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={top.actions[openMsg].title}>
          <button className="fade absolute inset-0 bg-black/25 cursor-default" onClick={() => setOpenMsg(null)} aria-label="Fermer" />
          <div className="pop relative w-full max-w-[520px] bg-white rounded-[10px] border p-6 flex flex-col gap-4 shadow-pop" style={{ borderColor: C.line }}>
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-[13px]" style={{ color: C.muted }}>{DEST[top.actions[openMsg].to]} · {addr[top.actions[openMsg].to]}</p><h3 className="text-[19px] font-semibold mt-1">{top.actions[openMsg].title}</h3></div>
              <button onClick={() => setOpenMsg(null)} aria-label="Fermer" className="size-8 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line }}><Icon name="x" size={13} /></button>
            </div>
            <textarea value={drafts[key(openMsg)] ?? top.actions[openMsg].text} readOnly={sentTitles.has(top.actions[openMsg].title)} onChange={(e) => setDrafts((x) => ({ ...x, [key(openMsg)]: e.target.value }))} rows={5} aria-label="Message"
              className="w-full rounded-[10px] border p-3.5 text-[14px] leading-relaxed outline-none resize-none read-only:bg-[#F6F5F2]" style={{ borderColor: C.line }} />
            <div className="flex justify-end gap-2">
              <button onClick={() => setOpenMsg(null)} className="h-10 px-4 rounded-[10px] text-[14px] hover:bg-black/[.03]">Fermer</button>
              {validated && !sentTitles.has(top.actions[openMsg].title) && <button onClick={() => { send(openMsg); setOpenMsg(null); }} className="h-10 px-4 rounded-[10px] text-white text-[14px] font-medium inline-flex items-center gap-2" style={{ background: C.brand }}><Icon name="send" size={13} />Envoyer</button>}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="slidein fixed bottom-6 right-6 z-50 max-w-[min(420px,calc(100vw-32px))] text-white rounded-[12px] pl-4 pr-2 py-2.5 flex items-center gap-3 shadow-pop" style={{ background: C.ink }} role="status">
          <span className="size-2 rounded-full shrink-0" style={{ background: C.lime }} />
          <span className="text-[13.5px] leading-snug">{toast}</span>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="size-7 rounded-[6px] grid place-items-center hover:bg-white/10 shrink-0"><Icon name="x" size={13} /></button>
        </div>
      )}
    </div>
  );
}

const t1 = (n: number) => n.toFixed(1).replace(".", ",");

function Section({ title, children, delay = 0, right }: { title: string; children: ReactNode; delay?: number; right?: ReactNode }) {
  return (
    <section className="rise mt-10" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4"><h2 className="text-[18px] font-semibold tracking-[-0.01em]">{title}</h2>{right}</div>
      {children}
    </section>
  );
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-[10px] border overflow-hidden" style={{ borderColor: C.line }}>
      <div className="px-5 py-4 text-[15px] font-medium border-b" style={{ background: C.soft, borderColor: C.line }}>{title}</div>
      <div className="p-5">{children}</div>
    </div>
  );
}
function Stat({ label, value, sub, accent = false }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="rounded-[10px] border p-5 flex flex-col gap-2 bg-white" style={{ borderColor: accent ? C.ink : C.line }}>
      <span className="flex items-center gap-2 text-[13.5px]" style={{ color: accent ? C.ink : C.muted }}>
        {accent && <span className="size-2 rounded-full" style={{ background: C.lime }} />}{label}
      </span>
      <span className="text-[28px] font-semibold tracking-[-0.03em] tabular leading-none">{value}</span>
      <span className="text-[13px]" style={{ color: C.muted }}>{sub}</span>
    </div>
  );
}

/* Petit widget granuleux (dégradé chaud, grain, motif de carrés arrondis). */
function GrainCard({ tone, kicker, value, sub, action }: { tone: "warm" | "sand" | "cool"; kicker: string; value: string; sub: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className={`grain ${tone === "warm" ? "" : tone} rounded-[10px] min-h-[200px] p-5 flex flex-col justify-end gap-1`}>
      <div className="grain-fade absolute inset-x-0 bottom-0 h-2/3 -z-[1]" />
      {action && (
        <button onClick={action.onClick} aria-label={action.label} title={action.label}
          className="absolute top-4 right-4 size-11 rounded-full bg-white text-[#23221F] grid place-items-center hover:scale-105 active:scale-95 transition-transform">
          <Icon name="arrowright" size={16} />
        </button>
      )}
      <span className="text-[13px] text-white/75">{kicker}</span>
      <span className="text-[30px] font-semibold tracking-[-0.03em] leading-none tabular">{value}</span>
      <span className="text-[13px] text-white/70 mt-1">{sub}</span>
    </div>
  );
}
