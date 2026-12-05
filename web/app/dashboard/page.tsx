"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import RiskMap, { TONE, type Tool } from "@/components/RiskMap";
import ForecastChart from "@/components/ForecastChart";
import { Btn, Chip, CountUp, Icon, IconBtn, Logo, Menu, NavPill, PillTabs, Select, UnderTabs, useOutside, type IconName, type MenuItem, type Tone } from "@/components/kit";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site, Status } from "@/lib/types";
import { deg, dotDate, eur, frDate, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

type Tab = "previsions" | "centrales" | "plan" | "messages" | "decisions" | "backtest";
type Gauge = "eau" | "risque" | "prix" | "cout";
const STATUS: Record<Status, { label: string; tone: Tone }> = {
  alerte: { label: "Alerte", tone: "orange" }, incertain: { label: "Incertain", tone: "yellow" }, calme: { label: "Calme", tone: "green" },
};
const DEST: Record<Action["to"], { label: string; tone: Tone }> = {
  fournisseur: { label: "Fournisseur", tone: "violet" }, infra: { label: "Infra", tone: "lime" }, agregateur: { label: "Agrégateur", tone: "yellow" },
};
const BACKTEST = [
  { site: "Golfech", river: "Garonne", real: "2026-07-21", alert: "2026-07-17", lead: 4, err: 0.5, hit: true },
  { site: "Bugey", river: "Rhône", real: "2026-08-04", alert: "2026-08-01", lead: 3, err: 0.6, hit: true },
  { site: "Nogent-sur-Seine", river: "Seine", real: "2026-08-12", alert: "2026-08-10", lead: 2, err: 0.7, hit: true },
  { site: "Chooz", river: "Meuse", real: "—", alert: "—", lead: 0, err: 0.6, hit: false },
];

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [date, setDate] = useState("2026-07-08");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<"2d" | "3d">("3d");
  const [tool, setTool] = useState<Tool>(null);
  const [zoom, setZoom] = useState(1);
  const [resetKey, setResetKey] = useState(0);
  const [river, setRiver] = useState("all");
  const [gauge, setGauge] = useState<Gauge>("eau");
  const [tab, setTab] = useState<Tab>("previsions");
  const [validated, setValidated] = useState<Record<string, boolean>>({});
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [refuseOpen, setRefuseOpen] = useState(false);
  const [hideSent, setHideSent] = useState(false);
  const [steps, setSteps] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; tone?: "ok" | "alert" } | null>(null);
  const [fSite, setFSite] = useState("all");
  const [fStatus, setFStatus] = useState("all");
  const [fHorizon, setFHorizon] = useState("10");
  const [searching, setSearching] = useState(false);

  /* ---------- session ---------- */
  useEffect(() => {
    const s = loadSession(), c = loadClient();
    if (!s) { router.replace("/"); return; }
    if (!c) { router.replace("/onboarding"); return; }
    setSession(s); setClient(c);
  }, [router]);

  useEffect(() => {
    if (!client) return;
    let ok = true;
    getRun(date, client).then((r) => { if (ok) { setRun(r); setError(""); } }).catch((e) => setError(String(e)));
    return () => { ok = false; };
  }, [date, client]);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4800); return () => clearTimeout(t); } }, [toast]);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === selected) ?? sites[0];

  const notify = useCallback((text: string, tone?: "ok" | "alert") => setToast({ text, tone }), []);

  if (!client || !session || !cur) {
    return (
      <div className="min-h-screen grid place-items-center">
        <div className="flex items-center gap-3 text-muted"><Icon name="refresh" className="spin" />{error || "Chargement du dashboard…"}</div>
      </div>
    );
  }

  /* ---------- dérivés ---------- */
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const destAddr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };
  const sentTitles = new Set(outbox.filter((o) => o.site === cur.site).map((o) => o.title));
  const isValid = !!validated[cur.site];
  const calm = cur.status === "calme";
  const peak = Math.max(...cur.days.map((d) => d.q50));
  const runId = `AMT-${date.replace(/-/g, "").slice(2)}-${cur.site.slice(0, 3).toUpperCase()}`;
  const spot = Math.round(client.contract_price + 120 * cur.event.p_shutdown);
  const alertsCount = sites.filter((s) => s.status === "alerte").length;

  /* ---------- actions ---------- */
  const pick = (s: string) => { setSelected(s); setRefuseOpen(false); setOpenMsg(null); };
  const validate = () => {
    if (calm || isValid) return;
    setValidated({ ...validated, [cur.site]: true });
    const d: Decision = { site: cur.site, action: "validé", at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    notify(`Plan validé · ${cur.site} · ${cur.actions.length} messages prêts à l'envoi`, "ok");
  };
  const refuse = (reason: string) => {
    const d: Decision = { site: cur.site, action: "refusé", reason, at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    setRefuseOpen(false); notify("Refus enregistré. Il sert à évaluer Amont.");
  };
  const send = (i: number) => {
    const a = cur.actions[i]; if (!a || !isValid || sentTitles.has(a.title)) return;
    const o: OutboxItem = { id: `${cur.site}-${i}-${Date.now()}`, site: cur.site, title: a.title, to: `${DEST[a.to].label} · ${destAddr[a.to]}`, text: drafts[`${cur.site}-${i}`] ?? a.text, status: "Envoyé", at: now() };
    setOutbox((p) => [o, ...p]); saveOutbox(o);
    notify(`Message envoyé (bac à sable) · ${a.title} → ${DEST[a.to].label}`, "ok");
  };
  const sendAll = () => { if (!isValid) return notify("Validez d'abord le plan."); cur.actions.forEach((a, i) => { if (!sentTitles.has(a.title)) send(i); }); };
  const analyse = () => {
    if (steps !== null) return;
    setSteps(0);
    cur.agents.forEach((_, i) => setTimeout(() => setSteps(i + 1), 600 * (i + 1)));
    setTimeout(() => {
      setSteps(null);
      const top = sites[0];
      if (top.status === "alerte" && top.cost.savings >= client.alert_min_keur * 1000)
        notify(`Alerte WhatsApp envoyée à ${client.whatsapp} (simulation) · ${top.site} ${pct(top.event.p_shutdown)} · ${eur(top.cost.savings)} en jeu`, "alert");
      else notify("Analyse terminée · aucune alerte au-dessus de votre seuil", "ok");
    }, 600 * (cur.agents.length + 1));
  };
  const goTab = (t: Tab) => { setTab(t); setTimeout(() => document.getElementById("data")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); };
  const logout = () => { signOut(); router.push("/"); };

  /* ---------- tableaux ---------- */
  const fSites = sites.filter((s) => (fSite === "all" || s.site === fSite) && (fStatus === "all" || s.status === fStatus));
  const tables: Record<Tab, { cols: Col<Record<string, unknown>>[]; rows: Record<string, unknown>[]; empty: string }> = {
    previsions: {
      cols: [
        { k: "date", label: "Date", v: (r) => r.date as string, r: (r) => frDate(r.date as string) },
        { k: "site", label: "Centrale", v: (r) => r.site as string, r: (r) => <span className="font-medium">{r.site as string}</span> },
        { k: "river", label: "Fleuve", v: (r) => r.river as string, r: (r) => <Chip tone="yellow">{r.river as string}</Chip> },
        { k: "q50", label: "Médiane", v: (r) => r.q50 as number, r: (r) => deg(r.q50 as number), num: true },
        { k: "q10", label: "q10", v: (r) => r.q10 as number, r: (r) => <span className="text-muted">{deg(r.q10 as number)}</span>, num: true },
        { k: "q90", label: "q90", v: (r) => r.q90 as number, r: (r) => <span className="text-muted">{deg(r.q90 as number)}</span>, num: true },
        { k: "p", label: "Proba > seuil", v: (r) => r.p as number, r: (r) => <ProbaBar p={r.p as number} /> },
        { k: "status", label: "Statut", v: (r) => r.status as string, r: (r) => <Chip tone={STATUS[r.status as Status].tone}>{STATUS[r.status as Status].label}</Chip> },
        { k: "src", label: "Source", v: () => "Timestral", r: () => <span className="text-muted">Timestral · Hub&apos;Eau</span> },
      ],
      rows: fSites.flatMap((s) => s.days.slice(0, Number(fHorizon)).map((d) => ({
        id: s.site + d.date, date: d.date, site: s.site, river: s.river, q50: d.q50, q10: d.q10, q90: d.q90, p: d.p_over,
        status: (d.p_over >= 0.6 ? "alerte" : d.p_over >= 0.4 ? "incertain" : "calme") as Status,
      }))),
      empty: "Aucune prévision ne correspond aux filtres.",
    },
    centrales: {
      cols: [
        { k: "site", label: "Centrale", v: (r) => r.site as string, r: (r) => <span className="font-medium">{r.site as string}</span> },
        { k: "river", label: "Fleuve", v: (r) => r.river as string, r: (r) => <Chip tone="yellow">{r.river as string}</Chip> },
        { k: "now", label: "Eau auj.", v: (r) => r.now as number, r: (r) => deg(r.now as number), num: true },
        { k: "peak", label: "Pic prévu", v: (r) => r.peak as number, r: (r) => deg(r.peak as number), num: true },
        { k: "date", label: "Date d'arrêt", v: (r) => r.date as string, r: (r) => frDate(r.date as string) },
        { k: "p", label: "Risque", v: (r) => r.p as number, r: (r) => <ProbaBar p={r.p as number} /> },
        { k: "without", label: "Sans plan", v: (r) => r.without as number, r: (r) => `+${eur(r.without as number)}`, num: true },
        { k: "savings", label: "Économie", v: (r) => r.savings as number, r: (r) => <Chip tone="lime">{eur(r.savings as number)}</Chip> },
        { k: "status", label: "Statut", v: (r) => r.status as string, r: (r) => <Chip tone={STATUS[r.status as Status].tone}>{STATUS[r.status as Status].label}</Chip> },
      ],
      rows: fSites.map((s) => ({ id: s.site, site: s.site, river: s.river, now: s.temp_now, peak: Math.max(...s.days.map((d) => d.q50)), date: s.event.date, p: s.event.p_shutdown, without: s.cost.without, savings: s.cost.savings, status: s.status })),
      empty: "Aucune centrale ne correspond aux filtres.",
    },
    plan: {
      cols: [
        { k: "n", label: "N°", v: (r) => r.n as number, r: (r) => <span className="text-muted tabular">0{r.n as number}</span> },
        { k: "title", label: "Action", v: (r) => r.title as string, r: (r) => <span className="font-medium">{r.title as string}</span> },
        { k: "site", label: "Centrale", v: (r) => r.site as string },
        { k: "to", label: "Destinataire", v: (r) => r.to as string, r: (r) => <Chip tone={DEST[r.to as Action["to"]].tone}>{DEST[r.to as Action["to"]].label}</Chip> },
        { k: "addr", label: "Adresse", v: (r) => r.addr as string, r: (r) => <span className="text-muted">{r.addr as string}</span> },
        { k: "text", label: "Message", v: (r) => r.text as string, r: (r) => <span className="block max-w-[340px] truncate text-ink2">{r.text as string}</span> },
        { k: "state", label: "Statut", v: (r) => r.state as string, r: (r) => <Chip tone={r.state === "Envoyé" ? "green" : r.state === "Prêt" ? "sky" : "gray"}>{r.state as string}</Chip> },
      ],
      rows: cur.actions.map((a, i) => ({ id: a.title, n: i + 1, i, title: a.title, site: cur.site, to: a.to, addr: destAddr[a.to], text: drafts[`${cur.site}-${i}`] ?? a.text, state: sentTitles.has(a.title) ? "Envoyé" : isValid ? "Prêt" : "Brouillon" })),
      empty: "Aucune action : la centrale est calme, votre contrat suffit.",
    },
    messages: {
      cols: [
        { k: "at", label: "Heure", v: (r) => r.at as string, r: (r) => <span className="tabular text-muted">{r.at as string}</span> },
        { k: "title", label: "Action", v: (r) => r.title as string, r: (r) => <span className="font-medium">{r.title as string}</span> },
        { k: "site", label: "Centrale", v: (r) => r.site as string },
        { k: "to", label: "À", v: (r) => r.to as string, r: (r) => <span className="text-muted">{r.to as string}</span> },
        { k: "text", label: "Message", v: (r) => r.text as string, r: (r) => <span className="block max-w-[380px] truncate text-ink2">{r.text as string}</span> },
        { k: "status", label: "Statut", v: (r) => r.status as string, r: (r) => <Chip tone="green"><Icon name="check" size={12} />{r.status as string}</Chip> },
      ],
      rows: outbox.filter((o) => fSite === "all" || o.site === fSite) as unknown as Record<string, unknown>[],
      empty: "Aucun message envoyé. Validez un plan puis envoyez les messages.",
    },
    decisions: {
      cols: [
        { k: "at", label: "Heure", v: (r) => r.at as string, r: (r) => <span className="tabular text-muted">{r.at as string}</span> },
        { k: "site", label: "Centrale", v: (r) => r.site as string, r: (r) => <span className="font-medium">{r.site as string}</span> },
        { k: "action", label: "Décision", v: (r) => r.action as string, r: (r) => <Chip tone={r.action === "validé" ? "green" : "red"}>{r.action === "validé" ? "Validé" : "Refusé"}</Chip> },
        { k: "reason", label: "Motif", v: (r) => (r.reason as string) ?? "", r: (r) => <span className="text-muted">{(r.reason as string) ?? "—"}</span> },
      ],
      rows: decisions.filter((d) => fSite === "all" || d.site === fSite).map((d, i) => ({ id: i, ...d })) as unknown as Record<string, unknown>[],
      empty: "Aucune décision pour l'instant.",
    },
    backtest: {
      cols: [
        { k: "site", label: "Centrale", v: (r) => r.site as string, r: (r) => <span className="font-medium">{r.site as string}</span> },
        { k: "river", label: "Fleuve", v: (r) => r.river as string, r: (r) => <Chip tone="yellow">{r.river as string}</Chip> },
        { k: "real", label: "Arrêt réel", v: (r) => r.real as string, r: (r) => (r.real === "—" ? "—" : frDate(r.real as string)) },
        { k: "alert", label: "Alerte Amont", v: (r) => r.alert as string, r: (r) => (r.alert === "—" ? "—" : frDate(r.alert as string)) },
        { k: "lead", label: "Avance", v: (r) => r.lead as number, r: (r) => (r.lead ? `${r.lead} j` : "—"), num: true },
        { k: "err", label: "Erreur J+5", v: (r) => r.err as number, r: (r) => deg(r.err as number), num: true },
        { k: "hit", label: "Résultat", v: (r) => (r.hit ? 1 : 0), r: (r) => <Chip tone={r.hit ? "green" : "gray"}>{r.hit ? "Vu venir" : "Pas d'arrêt, pas d'alerte"}</Chip> },
      ],
      rows: BACKTEST.filter((b) => fSite === "all" || b.site === fSite).map((b) => ({ id: b.site, ...b })),
      empty: "Aucun résultat.",
    },
  };
  const T = tables[tab];

  const doSearch = () => { setSearching(true); setTimeout(() => setSearching(false), 450); };
  const exportCsv = () => {
    const head = T.cols.map((c) => c.label).join(";");
    const body = T.rows.map((r) => T.cols.map((c) => `"${String(c.v(r)).replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + head + "\n" + body], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `amont-${tab}-${date}.csv`; a.click(); URL.revokeObjectURL(url);
    notify(`Export CSV · ${T.rows.length} lignes`, "ok");
  };

  const navMenus: { label: string; items: MenuItem[] }[] = [
    { label: "Sites", items: [{ label: client.name, icon: "building", hint: "actif", onClick: () => window.scrollTo({ top: 0, behavior: "smooth" }) }, { label: "Modifier le site", icon: "settings", onClick: () => router.push("/onboarding") }] },
    { label: "Prévisions", items: [{ label: "Prévisions 10 jours", icon: "thermo", onClick: () => goTab("previsions") }, { label: "Vue 3D", icon: "cube", onClick: () => setMode("3d") }, { label: "Vue 2D", icon: "layers", onClick: () => setMode("2d") }] },
    { label: "Actions", items: [{ label: "Plan d'action", icon: "send", onClick: () => goTab("plan") }, { label: "Valider le plan", icon: "check", onClick: validate }, { label: "Messages envoyés", icon: "inbox", onClick: () => goTab("messages") }] },
    { label: "Marché", items: [{ label: "Coûts par centrale", icon: "chart", onClick: () => goTab("centrales") }, { label: "Jauge prix", icon: "bolt", onClick: () => setGauge("prix") }] },
    { label: "Rapports", items: [{ label: "Imprimer le rapport", icon: "printer", onClick: () => window.print() }, { label: "Exporter en CSV", icon: "doc", onClick: exportCsv }, { label: "Backtest été 2026", icon: "history", onClick: () => goTab("backtest") }] },
    { label: "Paramètres", items: [{ label: "Profil du site", icon: "user", onClick: () => router.push("/onboarding") }, { label: "Se déconnecter", icon: "logout", onClick: logout, danger: true }] },
  ];
  const rail: { icon: IconName; label: string; tab?: Tab; onClick?: () => void }[] = [
    { icon: "grid", label: "Vue d'ensemble", onClick: () => window.scrollTo({ top: 0, behavior: "smooth" }) },
    { icon: "thermo", label: "Prévisions", tab: "previsions" },
    { icon: "cube", label: "Centrales", tab: "centrales" },
    { icon: "send", label: "Plan d'action", tab: "plan" },
    { icon: "inbox", label: "Messages", tab: "messages" },
    { icon: "history", label: "Décisions", tab: "decisions" },
    { icon: "chart", label: "Backtest", tab: "backtest" },
  ];

  /* ---------- jauge du panneau ---------- */
  const g = {
    eau: { l: "Eau aujourd'hui", lv: deg(cur.temp_now), r: "Seuil légal", rv: deg(cur.threshold_c), min: Math.floor(cur.temp_now - 3), max: Math.ceil(cur.threshold_c + 2), at: peak, ok: cur.threshold_c, cap: `Pic ${deg(peak)}` },
    risque: { l: "Proba d'arrêt", lv: pct(cur.event.p_shutdown), r: "Avance", rv: calm ? "—" : `J-${cur.event.lead_days}`, min: 0, max: 100, at: cur.event.p_shutdown * 100, ok: 40, cap: `${Math.round(cur.event.p_shutdown * 100)} %` },
    prix: { l: "Prix contrat", lv: `${client.contract_price} €/MWh`, r: "Pic de prix estimé", rv: `${spot} €/MWh`, min: 0, max: 300, at: spot, ok: client.contract_price + 15, cap: `${spot} €` },
    cout: { l: "Sans plan", lv: `+${eur(cur.cost.without)}`, r: "Avec plan", rv: `+${eur(cur.cost.with)}`, min: 0, max: Math.max(cur.cost.without, 1), at: cur.cost.with, ok: cur.cost.with, cap: eur(cur.cost.with) },
  }[gauge];
  const gp = (x: number) => Math.min(100, Math.max(0, ((x - g.min) / (g.max - g.min)) * 100));

  const panelBody = (
    <>
            <div className="px-5 pt-2">
              <UnderTabs<Gauge> value={gauge} onChange={setGauge} tabs={[{ value: "eau", label: "Eau" }, { value: "risque", label: "Risque" }, { value: "prix", label: "Prix" }, { value: "cout", label: "Coût" }]} />
            </div>
            <div key={gauge + cur.site} className="px-5 pt-3.5 pb-4 fade">
              <div className="flex justify-between gap-4">
                <div><p className="text-[12px] font-medium">{g.l}</p><p className="text-[12px] text-muted tabular">{g.lv}</p></div>
                <div className="text-right"><p className="text-[12px] font-medium">{g.r}</p><p className="text-[12px] text-muted tabular">{g.rv}</p></div>
              </div>
              <div className="relative h-8 mt-3">
                <span className="absolute left-0 right-0 top-[13px] h-[3px] rounded-full bg-soft" />
                <span className="absolute top-[13px] h-[3px] rounded-full bg-[#4C9A2A] transition-all duration-500" style={{ left: 0, width: `${gp(Math.min(g.ok, g.at))}%` }} />
                {g.at > g.ok && <span className="absolute top-[13px] h-[3px] rounded-full bg-[#E19A3C] transition-all duration-500" style={{ left: `${gp(g.ok)}%`, width: `${gp(g.at) - gp(g.ok)}%` }} />}
                <span className="absolute top-[11px] w-px h-[7px] bg-[#F06464]" style={{ left: `${gp(g.ok)}%` }} />
                <span className="absolute top-[3px] size-0 border-x-[6px] border-x-transparent border-t-[8px] border-t-black -translate-x-1/2 transition-all duration-500" style={{ left: `${gp(g.at)}%` }} />
                <span className="absolute top-[19px] text-[11px] tabular -translate-x-1/2 transition-all duration-500 whitespace-nowrap" style={{ left: `${Math.min(88, Math.max(12, gp(g.at)))}%` }}>{g.cap}</span>
              </div>
            </div>

            <div className="mx-3 mb-3 flex-1 min-h-0 rounded-[12px] bg-[linear-gradient(160deg,#F6F7F8,#FFFFFF_45%)] border border-line flex flex-col">
              <div className="px-3 pt-3 pb-2 flex items-center gap-1.5">
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] mr-auto">Plan d&apos;action</h3>
                <IconBtn icon="filter" label={hideSent ? "Afficher les envoyés" : "Masquer les envoyés"} size={32} active={hideSent} onClick={() => setHideSent(!hideSent)} />
                <IconBtn icon="send" label="Tout envoyer" size={32} onClick={sendAll} />
                <IconBtn icon="expand" label="Ouvrir dans le tableau" size={32} onClick={() => goTab("plan")} />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 flex flex-col gap-1">
                {calm && <p className="text-[12.5px] text-muted px-2 py-6 text-center">Aucune action : votre contrat actuel suffit.</p>}
                {cur.actions.map((a, i) => {
                  const done = sentTitles.has(a.title);
                  if (hideSent && done) return null;
                  const dot = done ? "#4C9A2A" : isValid ? "#E19A3C" : "#C9CCD1";
                  return (
                    <div key={a.title} className={`group h-11 pl-2.5 pr-1 rounded-[10px] flex items-center gap-2.5 border transition-all duration-150 ${openMsg === i ? "bg-white border-ink" : "border-transparent hover:bg-white hover:border-line"}`}>
                      <span className="size-1.5 rounded-full shrink-0" style={{ background: dot }} />
                      <button onClick={() => setOpenMsg(i)} className="flex-1 min-w-0 flex items-center gap-2.5 text-left h-full">
                        <span className="text-[12px] text-muted tabular w-5">0{i + 1}</span>
                        <span className="text-[12.5px] truncate flex-1">{a.title}</span>
                      </button>
                      <Chip tone={DEST[a.to].tone} size="sm" className="!h-6 !px-2 !text-[11px]">{DEST[a.to].label}</Chip>
                      <Menu align="right" width={200}
                        items={[
                          { label: "Voir le message", icon: "doc", onClick: () => setOpenMsg(i) },
                          ...(done ? [] : [{ label: isValid ? "Envoyer" : "Envoyer (valider d'abord)", icon: "send" as IconName, onClick: () => (isValid ? send(i) : notify("Validez d'abord le plan.")) }]),
                        ]}
                        trigger={(o, t) => <button onClick={t} aria-label={`Options : ${a.title}`} aria-expanded={o} className="size-8 rounded-[8px] grid place-items-center text-ink2 hover:bg-soft"><Icon name="more" /></button>} />
                    </div>
                  );
                })}
              </div>
              {!calm && (
                <div className="px-3 pb-3 pt-2 border-t border-line">
                  {isValid ? (
                    <div className="h-9 flex items-center gap-2 text-[12px]"><Chip tone="green"><Icon name="check" size={12} />Plan validé</Chip><span className="text-muted tabular">{sentTitles.size}/{cur.actions.length} envoyés</span>{sentTitles.size < cur.actions.length && <Btn kind="black" size="sm" className="ml-auto" onClick={sendAll}>Tout envoyer</Btn>}</div>
                  ) : refuseOpen ? (
                    <div className="flex flex-wrap gap-1 fade">
                      {["Déjà couvert", "Trop cher", "Prévision contestée"].map((r) => <Btn key={r} kind="white" size="sm" onClick={() => refuse(r)}>{r}</Btn>)}
                      <Btn kind="ghost" size="sm" onClick={() => setRefuseOpen(false)}>Annuler</Btn>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Btn kind="black" size="sm" className="flex-1" onClick={validate}>Valider le plan</Btn>
                      <Btn kind="white" size="sm" onClick={() => setRefuseOpen(true)}>Refuser</Btn>
                    </div>
                  )}
                </div>
              )}
            </div>
    </>
  );
  const impactBody = (wide: boolean) => (
    <>
          <div className="flex items-center justify-between"><h3 className="text-[15px] font-semibold">Impact financier</h3><Chip tone={STATUS[cur.status].tone} size="sm">{cur.site}</Chip></div>
          <div>
            <p className="text-[12px] text-muted">Vous économisez</p>
            <p className="text-[34px] font-semibold tracking-[-0.03em] tabular leading-tight"><CountUp value={cur.cost.savings} format={eur} /></p>
            <p className="text-[12px] text-muted tabular">entre {eur(cur.cost.savings_min)} et {eur(cur.cost.savings_max)}</p>
          </div>
          <div className="flex flex-col gap-2.5">
            {[["Sans rien faire", cur.cost.without, "#E19A3C"], ["Avec le plan", cur.cost.with, "#121214"]].map(([l, v, c]) => (
              <div key={l as string} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[12px]"><span className="text-ink2">{l}</span><span className="tabular font-medium">+{eur(v as number)}</span></div>
                <span className="h-1.5 rounded-full bg-soft overflow-hidden"><span className="block h-full rounded-full transition-all duration-700" style={{ width: `${((v as number) / Math.max(cur.cost.without, 1)) * 100}%`, background: c as string }} /></span>
              </div>
            ))}
          </div>
          <div className={`grid grid-cols-3 gap-1.5 border-t border-line pt-4 ${wide ? "xl:border-t-0 xl:pt-0" : ""}`}>
            {[["Conso", `${client.mw} MW`], ["Fixe", `${client.covered_pct} %`], ["Exposé", `${exposed} MW`]].map(([k, v]) => (
              <div key={k} className="rounded-[10px] bg-soft px-2.5 py-2"><p className="text-[10.5px] text-muted">{k}</p><p className="text-[13px] font-semibold tabular">{v}</p></div>
            ))}
          </div>
          <div className={`border-t border-line pt-4 flex flex-col gap-2 ${wide ? "xl:border-t-0 xl:pt-0" : ""}`}>
            <div className="flex justify-between items-center"><span className="text-[12.5px] font-medium">{cur.river} · 10 jours</span><span className="text-[11px] text-muted">survol = détail</span></div>
            <ForecastChart s={cur} height={150} compact />
          </div>
    </>
  );

  return (
    <div className="min-h-screen pb-10">
      {/* ===================== BARRE DE NAVIGATION ===================== */}
      <header className="no-print h-[72px] px-5 flex items-center gap-1.5">
        <button onClick={() => router.push("/")} className="mr-4" aria-label="Accueil Amont"><Logo /></button>
        <Menu align="left" width={280} items={navMenus.flatMap((m) => m.items.map((it) => ({ ...it, hint: it.hint ?? m.label })))}
          trigger={(o, t) => <button onClick={t} aria-label="Menu" aria-expanded={o} className="size-10 rounded-[10px] bg-white border border-line grid place-items-center hover:border-line2 mr-1"><Icon name="menu" /></button>} />
        <nav className="hidden lg:flex items-center gap-1.5" aria-label="Navigation principale">
          {navMenus.map((m) => <Menu key={m.label} items={m.items} trigger={(o, t) => <NavPill label={m.label} open={o} onClick={t} />} />)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Menu align="right" width={340}
            header={<p className="px-2.5 pt-1.5 pb-2 text-[12px] text-muted">Notifications</p>}
            items={[
              ...sites.filter((s) => s.status !== "calme").map((s) => ({ label: `${s.site} · ${pct(s.event.p_shutdown)} · ${frDate(s.event.date)}`, icon: "thermo" as IconName, hint: STATUS[s.status].label, onClick: () => pick(s.site) })),
              ...(!isValid && !calm ? [{ label: `Plan ${cur.site} à valider`, icon: "check" as IconName, onClick: () => goTab("plan") }] : []),
              ...outbox.slice(0, 3).map((o) => ({ label: `${o.title} envoyé`, icon: "send" as IconName, hint: o.at, onClick: () => goTab("messages") })),
            ]}
            trigger={(o, t) => (
              <button onClick={t} aria-label="Notifications" aria-expanded={o} className="relative size-10 rounded-full bg-white border border-line grid place-items-center hover:border-line2">
                <Icon name="bell" />
                {alertsCount > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red text-white text-[10px] font-semibold grid place-items-center border-2 border-app">{alertsCount}</span>}
              </button>
            )} />
          <Menu align="right" width={240}
            header={<div className="px-2.5 pt-1.5 pb-2.5 border-b border-line mb-1"><p className="text-[13px] font-medium truncate">{session.email}</p><p className="text-[12px] text-muted">{client.name}</p></div>}
            items={[{ label: "Profil du site", icon: "user", onClick: () => router.push("/onboarding") }, { label: "Se déconnecter", icon: "logout", onClick: logout, danger: true }]}
            trigger={(o, t) => <button onClick={t} aria-label="Compte" aria-expanded={o} className="size-10 rounded-full bg-black text-white text-[13px] font-semibold grid place-items-center ring-2 ring-white">{initials(session.email)}</button>} />
        </div>
      </header>

      {/* ===================== EN-TÊTE ===================== */}
      <div className="px-5 pt-3 pb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <IconBtn icon="back" label="Retour à l'accueil" size={40} onClick={() => router.push("/")} className="no-print" />
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{client.name}</h1>
        <div className="flex items-center gap-1.5">
          <Chip tone="yellow" size="lg">{cur.river}</Chip><span className="text-muted">–</span>
          <Chip tone="lime" size="lg">{cur.site}</Chip><span className="text-muted">–</span>
          <Chip tone="violet" size="lg">{client.city}</Chip>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Select label="Centrale" value={cur.site} options={sites.map((s) => ({ value: s.site, label: s.site }))} onChange={pick} minWidth={180} />
          <label className="h-10 pl-3.5 pr-2.5 rounded-[10px] bg-white border border-line hover:border-line2 inline-flex items-center gap-2 text-[12.5px]">
            <span className="text-muted">Date</span>
            <input type="date" value={date} min="2026-06-01" max="2026-09-20" onChange={(e) => { setDate(e.target.value); setValidated({}); }} className="outline-none text-ink tabular bg-transparent" />
          </label>
          <span className="h-10 px-3.5 rounded-[10px] bg-white border border-line hidden xl:inline-flex items-center gap-2 text-[12.5px]"><span className="text-muted">Run ID</span><span className="tabular">{runId}</span></span>
          <span className="h-10 px-3.5 rounded-[10px] bg-white border border-line hidden xl:inline-flex items-center gap-2 text-[12.5px]"><span className="text-muted">Source</span><span className="flex items-center gap-1.5"><span className={`size-1.5 rounded-full ${isLive() ? "bg-[#4C9A2A]" : "bg-faint"}`} />{isLive() ? "Live" : "Simulation"}</span></span>
          <span className="h-10 pl-3.5 pr-2 rounded-[10px] bg-white border border-line inline-flex items-center gap-2 text-[12.5px]"><span className="text-muted">Statut</span><Chip tone={STATUS[cur.status].tone}>{STATUS[cur.status].label}</Chip></span>
          <IconBtn icon="refresh" label="Relancer l'analyse" size={40} onClick={analyse} spin={steps !== null} className="no-print" />
          <Btn kind="black" onClick={validate} disabled={calm || isValid} className="no-print min-w-[92px]">{isValid ? <><Icon name="check" />Validé</> : "Valider"}</Btn>
          <Btn kind="white" icon="printer" onClick={() => window.print()} className="no-print">Rapport</Btn>
        </div>
      </div>

      {/* ===================== ZONE PRINCIPALE ===================== */}
      <div className="px-5 grid grid-cols-1 md:grid-cols-[40px_200px_minmax(0,1fr)] 2xl:grid-cols-[40px_210px_minmax(0,1fr)_300px] gap-3 xl:h-[456px]">
        {/* rail */}
        <aside className="no-print hidden md:flex flex-col gap-2 pt-1">
          {rail.map((r) => (
            <IconBtn key={r.label} icon={r.icon} label={r.label} size={36} active={r.tab ? tab === r.tab : false} onClick={r.onClick ?? (() => goTab(r.tab!))} />
          ))}
        </aside>

        {/* cartes centrales */}
        <aside className="flex md:flex-col gap-1.5 min-h-0 overflow-x-auto md:overflow-x-visible md:overflow-y-auto pb-1 md:pb-0">
          {sites.map((s, i) => {
            const sel = s.site === cur.site;
            return (
              <button key={s.site} onClick={() => pick(s.site)}
                className={`fade shrink-0 min-w-[190px] md:min-w-0 text-left rounded-[14px] px-4 py-3.5 flex flex-col gap-3 transition-all duration-200 ${sel ? "bg-white shadow-soft" : "bg-soft hover:bg-[#ECEDEF]"}`} style={{ animationDelay: `${i * 50}ms` }}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[17px] font-semibold tracking-[-0.01em] truncate ${sel ? "text-ink" : "text-muted"}`}>{s.site}</span>
                  <Chip tone={STATUS[s.status].tone} size="sm">{STATUS[s.status].label}</Chip>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div><p className="text-[10.5px] text-muted">{s.status === "calme" ? "Pic prévu" : "Arrêt prévu"}</p><p className={`text-[12px] tabular mt-0.5 ${sel ? "text-ink" : "text-muted"}`}>{dotDate(s.event.date)}</p></div>
                  <div><p className="text-[10.5px] text-muted">Risque</p><p className={`text-[12px] tabular mt-0.5 ${sel ? "text-ink" : "text-muted"}`}>{pct(s.event.p_shutdown)}</p></div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* carte 3D + panneau */}
        <section className="relative rounded-[16px] bg-panel overflow-hidden min-h-[456px] max-md:flex max-md:flex-col">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_38%_50%,rgba(255,255,255,.8),rgba(255,255,255,0)_62%)]" />
          <div className="max-md:relative max-md:order-2 max-md:h-[340px] md:absolute md:inset-0 xl:right-[340px]">
            <RiskMap sites={sites} selected={cur.site} client={client} onSelect={pick} mode={mode} zoom={zoom} tool={tool} resetKey={resetKey} river={river} />
          </div>

          <div className="max-md:relative max-md:order-1 max-md:p-4 md:absolute md:left-5 md:top-5 md:right-5 xl:right-[356px] flex flex-col gap-3 pointer-events-none [&>*]:pointer-events-auto z-10">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 self-start">
              <h2 className="text-[22px] font-semibold tracking-[-0.02em] whitespace-nowrap">Carte des risques</h2>
              <div className="no-print flex flex-wrap items-center gap-1.5">
                <IconBtn icon="move" label="Déplacer la carte" active={tool === "pan"} onClick={() => setTool(tool === "pan" ? null : "pan")} />
                <IconBtn icon="orbit" label="Faire pivoter (3D)" active={tool === "orbit"} onClick={() => { setMode("3d"); setTool(tool === "orbit" ? null : "orbit"); }} />
                <IconBtn icon="zoomin" label="Zoomer" onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(2)))} />
                <IconBtn icon="zoomout" label="Dézoomer" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(2)))} />
                <IconBtn icon="save" label="Enregistrer la vue" onClick={() => notify(`Vue enregistrée · ${mode.toUpperCase()} · zoom ${Math.round(zoom * 100)} %`, "ok")} />
                <IconBtn icon="frame" label="Recentrer" onClick={() => { setZoom(1); setResetKey((k) => k + 1); }} />
                <IconBtn icon="printer" label="Imprimer" onClick={() => window.print()} />
                <IconBtn icon="refresh" label="Réinitialiser la vue" onClick={() => { setZoom(1); setTool(null); setRiver("all"); setMode("3d"); setResetKey((k) => k + 1); }} />
              </div>
            </div>
            <div className="w-[170px]">
              <Select label="Fleuve" value={river} onChange={setRiver}
                options={[{ value: "all", label: "Tous" }, ...Array.from(new Set(sites.map((s) => s.river))).map((r) => ({ value: r, label: r }))]} />
            </div>
          </div>

          {/* vues + légende */}
          <div className="no-print max-md:relative max-md:order-3 max-md:p-4 max-md:pt-0 md:absolute md:left-5 md:bottom-5 flex flex-col gap-2 z-10">
            <span className="text-[15px] font-semibold">Vues</span>
            <div className="flex gap-1.5">
              {(["3d", "2d"] as const).map((v) => (
                <button key={v} onClick={() => { setMode(v); if (v === "2d" && tool === "orbit") setTool(null); }} aria-pressed={mode === v}
                  className={`w-[78px] h-[62px] rounded-[10px] p-2 flex flex-col justify-between transition-all duration-200 ${mode === v ? "bg-white shadow-soft" : "bg-white/45 hover:bg-white/70"}`}>
                  <svg viewBox="0 0 60 26" className={`w-full h-[26px] ${mode === v ? "text-ink2" : "text-faint"}`} aria-hidden="true">
                    {v === "3d"
                      ? <><path d="M6 20 30 26 54 20 30 12Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M24 17v-9M33 20V5M41 17v-6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></>
                      : <><path d="M14 4 34 2 46 8 44 20 30 24 16 20 12 12Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><rect x="22" y="9" width="4" height="4" rx="1" fill="currentColor" /><rect x="33" y="13" width="4" height="4" rx="1" fill="currentColor" /></>}
                  </svg>
                  <span className={`text-[11px] text-left ${mode === v ? "text-ink" : "text-muted"}`}>{v === "3d" ? "Relief 3D" : "Plan 2D"}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="no-print absolute bottom-5 right-5 xl:right-[356px] hidden md:flex items-center gap-3 h-8 px-3 rounded-[8px] bg-white/70 backdrop-blur text-[11.5px] text-ink2">
            {(["alerte", "incertain", "calme"] as const).map((k) => <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border" style={{ background: TONE[k].fill, borderColor: TONE[k].edge }} />{STATUS[k].label}</span>)}
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-violet" />Votre site</span>
            {tool && <span className="text-muted border-l border-line2 pl-3">{tool === "pan" ? "Glissez pour déplacer" : "Glissez pour pivoter"}</span>}
          </div>

          {/* ---------- panneau superposé ---------- */}
          <div className="hidden xl:flex absolute top-3 right-3 bottom-3 w-[328px] card shadow-pop flex-col overflow-hidden slidein">{panelBody}</div>

          {/* message ouvert */}
          {openMsg !== null && cur.actions[openMsg] && (
            <MessageCard key={cur.site + openMsg} a={cur.actions[openMsg]} i={openMsg} addr={destAddr[cur.actions[openMsg].to]} site={cur.site}
              text={drafts[`${cur.site}-${openMsg}`] ?? cur.actions[openMsg].text} sent={sentTitles.has(cur.actions[openMsg].title)} valid={isValid}
              onText={(t) => setDrafts({ ...drafts, [`${cur.site}-${openMsg}`]: t })} onSend={() => send(openMsg)} onValidate={validate} onClose={() => setOpenMsg(null)} />
          )}

          {steps !== null && <div className="absolute inset-0 bg-white/30 backdrop-blur-[1px] pointer-events-none fade" />}
        </section>

        {/* impact */}
        <aside className="hidden 2xl:flex card p-5 flex-col gap-4 min-h-0 overflow-y-auto">{impactBody(false)}</aside>
      </div>

      {/* ----- sous la carte (écrans < 1536 px) ----- */}
      <div className="2xl:hidden px-5 md:pl-[72px] mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-3">
        <div className="xl:hidden card flex flex-col overflow-hidden min-h-[420px]">{panelBody}</div>
        <div className="card p-5 flex flex-col gap-4 xl:grid xl:grid-cols-[1fr_1fr_1fr_1.5fr] xl:gap-8 xl:items-start">{impactBody(true)}</div>
      </div>

      {/* ===================== DONNÉES ===================== */}
      <div id="data" className="px-5 mt-6 flex flex-col gap-3 scroll-mt-4">
        <div className="no-print"><PillTabs<Tab> value={tab} onChange={setTab} tabs={[
          { value: "previsions", label: "Prévisions 10 j" }, { value: "centrales", label: "Centrales" }, { value: "plan", label: "Plan d'action" },
          { value: "messages", label: "Messages envoyés", count: outbox.length }, { value: "decisions", label: "Décisions", count: decisions.length }, { value: "backtest", label: "Backtest été 2026" },
        ]} /></div>

        <section className="card p-4 flex flex-col gap-3">
          <div className="no-print flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-2 text-[14px] font-semibold mr-3 pl-1"><Icon name="sliders" />Filtres</span>
            <Select label="Centrale" value={fSite} onChange={setFSite} minWidth={170} options={[{ value: "all", label: "Toutes" }, ...sites.map((s) => ({ value: s.site, label: s.site }))]} />
            <Select label="Statut" value={fStatus} onChange={setFStatus} minWidth={140} options={[{ value: "all", label: "Tous" }, { value: "alerte", label: "Alerte" }, { value: "incertain", label: "Incertain" }, { value: "calme", label: "Calme" }]} />
            <Select label="Horizon" value={fHorizon} onChange={setFHorizon} minWidth={130} options={[{ value: "10", label: "10 jours" }, { value: "5", label: "5 jours" }, { value: "3", label: "3 jours" }]} />
            <div className="ml-auto flex items-center gap-1.5">
              <IconBtn icon="refresh" label="Réinitialiser les filtres" size={40} onClick={() => { setFSite("all"); setFStatus("all"); setFHorizon("10"); }} />
              <Btn kind="black" onClick={doSearch} className="min-w-[110px]">{searching ? <Icon name="refresh" className="spin" /> : "Rechercher"}</Btn>
              <Btn kind="white" icon="printer" onClick={exportCsv}>Export</Btn>
            </div>
          </div>
          <DataTable key={tab} cols={T.cols} rows={T.rows} empty={T.empty} loading={searching}
            onRow={tab === "centrales" ? (r) => { pick(r.site as string); window.scrollTo({ top: 0, behavior: "smooth" }); } : tab === "plan" ? (r) => { setOpenMsg(r.i as number); window.scrollTo({ top: 0, behavior: "smooth" }); } : undefined}
            rowMenu={tab === "plan" ? (r) => [
              { label: "Voir le message", icon: "doc", onClick: () => { setOpenMsg(r.i as number); window.scrollTo({ top: 0, behavior: "smooth" }); } },
              ...(r.state === "Envoyé" ? [] : [{ label: isValid ? "Envoyer" : "Envoyer (valider d'abord)", icon: "send" as IconName, onClick: () => (isValid ? send(r.i as number) : notify("Validez d'abord le plan.")) }]),
            ] : tab === "centrales" ? (r) => [{ label: "Voir sur la carte", icon: "cube", onClick: () => { pick(r.site as string); window.scrollTo({ top: 0, behavior: "smooth" }); } }] : undefined} />
          <div className="flex flex-wrap justify-between gap-2 text-[11.5px] text-muted px-1">
            <span>{T.rows.length} ligne{T.rows.length > 1 ? "s" : ""} · {tab === "backtest" ? "chiffres de démonstration, à remplacer par les résultats du back" : cur.sources}</span>
            <a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="hover:text-ink">Trace Langfuse ↗ · {String(cur.latency_s).replace(".", ",")} s · {cur.cost_eur.toFixed(3).replace(".", ",")} € par analyse</a>
          </div>
        </section>
      </div>

      {/* ===================== ANALYSE EN COURS ===================== */}
      {steps !== null && (
        <div className="no-print pop fixed right-5 top-[140px] z-50 w-[340px] card shadow-pop p-4 flex flex-col gap-1" role="status">
          <div className="flex items-center justify-between pb-2"><span className="text-[14px] font-semibold">Analyse en cours</span><span className="text-[12px] text-muted tabular">{runId}</span></div>
          {cur.agents.map((a, i) => {
            const done = i < steps, active = i === steps;
            return (
              <div key={a.name} className={`flex items-start gap-3 rounded-[10px] px-2 py-2 transition-all duration-300 ${active ? "bg-soft" : ""} ${done || active ? "opacity-100" : "opacity-35"}`}>
                <span className={`mt-0.5 size-5 rounded-full grid place-items-center shrink-0 ${done ? (a.status === "ok" ? "bg-[#4C9A2A] text-white" : "bg-yellow text-ink") : "border border-line2"}`}>
                  {done ? <Icon name={a.status === "ok" ? "check" : "info"} size={12} stroke={2.4} /> : active ? <Icon name="refresh" size={11} className="spin" /> : null}
                </span>
                <div className="min-w-0"><p className="text-[13px] font-medium">{a.name}</p><p className="text-[11.5px] text-muted truncate">{a.message}</p></div>
              </div>
            );
          })}
        </div>
      )}

      {/* ===================== NOTIFICATION ===================== */}
      {toast && (
        <div className="no-print slidein fixed bottom-5 right-5 z-50 max-w-[440px] bg-black text-white rounded-[12px] pl-4 pr-1.5 py-1.5 flex items-center gap-3 shadow-pop" role="status">
          <span className={`size-2 rounded-full shrink-0 ${toast.tone === "alert" ? "bg-orange" : toast.tone === "ok" ? "bg-lime" : "bg-white/50"}`} />
          <span className="text-[13px] leading-snug py-1.5">{toast.text}</span>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="size-8 rounded-[8px] grid place-items-center hover:bg-white/10 shrink-0"><Icon name="x" size={14} /></button>
        </div>
      )}
    </div>
  );
}

/* ===================== composants locaux ===================== */
const ProbaBar = ({ p }: { p: number }) => (
  <span className="flex items-center gap-2 min-w-0 pr-3">
    <span className="w-10 xl:w-16 h-1.5 shrink-0 rounded-full bg-soft overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${p * 100}%`, background: p >= 0.6 ? "#E19A3C" : p >= 0.4 ? "#E9C92F" : "#8FC7E6" }} /></span>
    <span className="tabular">{pct(p)}</span>
  </span>
);

type Col<R> = { k: string; label: string; v: (r: R) => string | number; r?: (r: R) => ReactNode; num?: boolean };
function DataTable({ cols, rows, empty, loading, onRow, rowMenu }: {
  cols: Col<Record<string, unknown>>[]; rows: Record<string, unknown>[]; empty: string; loading: boolean;
  onRow?: (r: Record<string, unknown>) => void; rowMenu?: (r: Record<string, unknown>) => MenuItem[];
}) {
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = cols.find((x) => x.k === sort.k); if (!c) return rows;
    return [...rows].sort((a, b) => { const x = c.v(a), y = c.v(b); return (x > y ? 1 : x < y ? -1 : 0) * sort.dir; });
  }, [rows, cols, sort]);
  const grid = `${cols.map((c) => (c.k === "text" ? "minmax(200px,2fr)" : "minmax(90px,1fr)")).join(" ")}${rowMenu ? " 44px" : ""}`;
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[920px]">
        <div className="grid items-center h-11 px-3 text-[12px] text-ink2 border-b border-line" style={{ gridTemplateColumns: grid }}>
          {cols.map((c) => (
            <button key={c.k} onClick={() => setSort(sort?.k === c.k ? (sort.dir === 1 ? { k: c.k, dir: -1 } : null) : { k: c.k, dir: 1 })}
              className="flex items-center gap-1.5 text-left hover:text-ink group">
              {c.label}
              <Icon name="filter" size={12} className={`transition-all ${sort?.k === c.k ? "text-ink" : "text-faint group-hover:text-muted"} ${sort?.k === c.k && sort.dir === -1 ? "rotate-180" : ""}`} />
            </button>
          ))}
          {rowMenu && <span />}
        </div>
        {loading ? (
          <div className="flex flex-col gap-1.5 pt-1.5">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-11 rounded-[10px] skeleton" />)}</div>
        ) : sorted.length === 0 ? (
          <div className="py-12 flex flex-col items-center gap-2 text-muted"><Icon name="inbox" size={22} /><span className="text-[13px]">{empty}</span></div>
        ) : (
          <div className="flex flex-col">
            {sorted.map((r, i) => (
              <div key={String(r.id ?? i)} onClick={onRow ? () => onRow(r) : undefined}
                className={`fade grid items-center h-12 px-3 text-[12.5px] border-b border-line last:border-b-0 rounded-[10px] transition-colors hover:bg-soft ${onRow ? "cursor-pointer" : ""}`}
                style={{ gridTemplateColumns: grid, animationDelay: `${Math.min(i, 12) * 18}ms` }}>
                {cols.map((c) => <div key={c.k} className={`min-w-0 truncate pr-2 ${c.num ? "tabular" : ""}`}>{c.r ? c.r(r) : String(c.v(r))}</div>)}
                {rowMenu && (
                  <div onClick={(e) => e.stopPropagation()}>
                    <Menu align="right" width={210} items={rowMenu(r)}
                      trigger={(o, t) => <button onClick={t} aria-label="Options" aria-expanded={o} className="size-8 rounded-[8px] grid place-items-center text-ink2 hover:bg-white"><Icon name="more" /></button>} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageCard({ a, i, addr, site, text, sent, valid, onText, onSend, onValidate, onClose }: {
  a: Action; i: number; addr: string; site: string; text: string; sent: boolean; valid: boolean;
  onText: (t: string) => void; onSend: () => void; onValidate: () => void; onClose: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const ref = useOutside<HTMLDivElement>(true, onClose);
  return (
    <div ref={ref} className="pop absolute top-3 right-3 xl:right-[344px] w-[380px] max-w-[calc(100%-24px)] xl:max-w-[calc(100%-360px)] card shadow-pop p-5 flex flex-col gap-4 z-20" role="dialog" aria-label={`Message : ${a.title}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1"><span className="text-[11.5px] text-muted tabular">0{i + 1} · {site}</span><span className="text-[17px] font-semibold tracking-[-0.01em]">{a.title}</span></div>
        <button onClick={onClose} aria-label="Fermer" className="size-8 rounded-full border border-line grid place-items-center hover:border-line2"><Icon name="x" size={14} /></button>
      </div>
      <div className="flex items-center gap-2 h-10 px-3 rounded-[10px] bg-soft text-[12.5px]"><span className="text-muted">À</span><Chip tone={DEST[a.to].tone} size="sm">{DEST[a.to].label}</Chip><span className="truncate">{addr}</span></div>
      {edit
        ? <textarea value={text} onChange={(e) => onText(e.target.value)} rows={5} autoFocus aria-label="Message" className="w-full rounded-[10px] border border-ink p-3 text-[13px] leading-relaxed outline-none ring-4 ring-black/[.04] resize-none" />
        : <p className="rounded-[10px] border border-line p-3 text-[13px] leading-relaxed text-ink2 min-h-[100px]">{text}</p>}
      <div className="flex items-center gap-1.5">
        {sent ? <Chip tone="green"><Icon name="check" size={12} />Envoyé · bac à sable</Chip> : (
          <>
            <Btn kind="white" size="sm" onClick={() => setEdit(!edit)}>{edit ? "Terminer" : "Modifier"}</Btn>
            {valid ? <Btn kind="black" size="sm" icon="send" onClick={onSend} className="ml-auto">Envoyer</Btn>
              : <Btn kind="black" size="sm" onClick={onValidate} className="ml-auto">Valider le plan d&apos;abord</Btn>}
          </>
        )}
      </div>
      <p className="text-[11px] text-muted -mt-1">Bac à sable : le message est enregistré (outbox), rien ne part réellement.</p>
    </div>
  );
}
