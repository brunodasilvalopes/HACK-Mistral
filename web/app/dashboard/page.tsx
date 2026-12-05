"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Agent, { Spotlight, type Step } from "@/components/Agent";
import { Icon, LogoMark, Menu, Select, type IconName } from "@/components/kit";
import { getRun, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site } from "@/lib/types";
import { deg, eur, frDate, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

/* ---------- palette (reprise de la maquette) ---------- */
const C = {
  bg: "#F7F6F3", soft: "#F6F5F2", line: "#ECEBE7", ink: "#1B1B1A", ink2: "#4A4A47", muted: "#8E8D88",
  brand: "#1F6B5A", brandSoft: "#E6F0EC",
  sun: "#F2B530", sun2: "#F6CF6B", sun3: "#FBE7A8", sun4: "#FDF4D6", heat: "#EE7B2B",
  rain: "#3B82C4", ok: "#2F9E5F", okSoft: "#E3F4EA", neg: "#D6336C", neutral: "#2B8FB3",
};
const DEST: Record<Action["to"], string> = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" };
type View = "forecast" | "plan" | "savings" | "history" | "alerts";
const shortDay = (iso: string) => { const s = new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", ""); return s[0].toUpperCase() + s.slice(1); };
const dd = (iso: string) => { const d = new Date(iso + "T12:00:00"); return `${d.getDate()}/${d.getMonth() + 1}`; };
const t1 = (n: number) => n.toFixed(1).replace(".", ",");
const heat = (p: number) => (p >= 0.8 ? C.heat : p >= 0.6 ? C.sun : p >= 0.4 ? C.sun2 : p >= 0.2 ? C.sun3 : "#EFEEEA");
const SUGGEST = ["Pourquoi ce risque ?", "Et si je ne fais rien ?", "Quand exactement ?", "Que font les actions ?", "C'est fiable ?"];

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [date, setDate] = useState("2026-07-08");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("forecast");
  const [collapsed, setCollapsed] = useState(false);
  const [focus, setFocus] = useState("");
  const [range, setRange] = useState<3 | 7 | 10>(7);
  const [sel, setSel] = useState<number | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [sending, setSending] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentRun, setAgentRun] = useState(0);
  const [zone, setZone] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenMsg(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === focus) ?? sites[0];

  if (!client || !session || !cur) {
    return <div className="min-h-screen grid place-items-center" style={{ background: C.bg }}><span className="flex items-center gap-3" style={{ color: C.muted }}><Icon name="refresh" className="spin" />{error || "Chargement…"}</span></div>;
  }

  /* ---------- dérivés ---------- */
  const calm = cur.status === "calme";
  const evIdx = Math.max(0, cur.days.findIndex((x) => x.date === cur.event.date));
  const day = sel ?? (calm ? 0 : evIdx);
  const days = cur.days.slice(0, range);
  const dSel = cur.days[day];
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const peakPrice = Math.round(client.contract_price + 120 * Math.max(...sites.map((s) => s.event.p_shutdown)));
  const decided = decisions.find((x) => x.site === cur.site);
  const sentHere = outbox.filter((o) => o.site === cur.site);
  const key = (i: number) => `${cur.site}-${i}`;
  const isOn = (i: number) => checked[key(i)] !== false;
  const nOn = cur.actions.filter((_, i) => isOn(i)).length;
  const addr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };
  const alertSites = sites.filter((s) => s.status === "alerte");
  const pendingAlerts = alertSites.filter((s) => !decisions.some((d) => d.site === s.site)).length;

  const approve = () => {
    if (!nOn || sending || calm || decided) return;
    setSending(true);
    setTimeout(() => {
      const dec: Decision = { site: cur.site, action: "validé", at: now() };
      setDecisions((p) => [dec, ...p]); saveDecision(dec);
      const items: OutboxItem[] = cur.actions.flatMap((a, i) => isOn(i)
        ? [{ id: `${cur.site}-${i}-${Date.now()}`, site: cur.site, title: a.title, to: `${DEST[a.to]} · ${addr[a.to]}`, text: drafts[key(i)] ?? a.text, status: "Envoyé" as const, at: now() }] : []);
      setOutbox((p) => [...items, ...p]); items.forEach(saveOutbox);
      setSending(false);
      setToast(`${items.length} message${items.length > 1 ? "s" : ""} envoyé${items.length > 1 ? "s" : ""}`);
    }, 800);
  };
  const decline = (reason: string) => {
    const dec: Decision = { site: cur.site, action: "refusé", reason, at: now() };
    setDecisions((p) => [dec, ...p]); saveDecision(dec);
    setToast("Noté. Amont vous préviendra si le risque augmente.");
  };

  /* ---------- assistant ---------- */
  const top = sites[0];
  const topEv = Math.max(0, top.days.findIndex((x) => x.date === top.event.date));
  const topPeak = Math.max(...top.days.map((x) => x.q50));
  const goDay = (v: View = "forecast") => () => { setView(v); setFocus(top.site); setSel(topEv); if (topEv >= range) setRange(10); };
  const tour: Step[] = top.status === "calme" ? [
    { text: `Bonne nouvelle : aucune des ${sites.length} centrales surveillées pour ${client.name} ne risque de s'arrêter dans les 10 prochains jours.`, zone: "plants", enter: () => setView("forecast") },
  ] : [
    { text: `Regardez ${frDateLong(top.event.date)} : c'est le seul jour qui demande votre attention cette semaine.`, zone: `day-${topEv}`, enter: goDay() },
    { text: `Une vague de chaleur arrive. La ${top.river} passerait de ${deg(top.temp_now)} à ${deg(topPeak)}. Au-dessus de ${top.threshold_c} °C, la centrale doit baisser sa production.`, zone: "heatmap", enter: goDay() },
    { text: `Conséquence : ${pct(top.event.p_shutdown)} de risque que ${top.site} s'arrête. Les autres centrales restent calmes.`, zone: "plants", enter: goDay() },
    { text: `Le prix de l'électricité monterait jusqu'à environ ${peakPrice} €/MWh, contre ${client.contract_price} € dans votre contrat. Vos ${exposed} MW non couverts paieraient ce prix.`, zone: "alert-price", enter: goDay() },
    { text: `Sans rien faire : +${eur(top.cost.without)}. Avec le plan : +${eur(top.cost.with)}. Vous économisez ${eur(top.cost.savings)}.`, zone: "cost", enter: goDay("plan") },
    { text: `J'ai préparé ${top.actions.length} actions, prêtes à partir. Rien ne part sans votre accord.`, zone: "actions", enter: goDay("plan") },
  ];
  const answer = (raw: string): Step => {
    const q = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const has = (...w: string[]) => w.some((x) => q.includes(x));
    if (has("fiable", "confiance", "precis", "erreur")) return { text: `Rejoué sur l'été 2026, j'aurais vu venir 3 arrêts sur 4, en moyenne 4 jours avant l'annonce. Fiabilité des fourchettes : 81 %.`, zone: "accuracy" };
    if (has("rien", "ne fais", "attend")) return { text: `Sans rien faire, environ +${eur(top.cost.without)} de surcoût, à cause des ${exposed} MW achetés au prix du marché pendant le pic.`, zone: "cost", enter: goDay("plan") };
    if (has("action", "plan", "faire", "bloquer", "decaler", "effacement")) return { text: top.actions.map((a, i) => `${i + 1}. ${a.title}`).join(" · ") + ". Vous pouvez décocher ou relire chaque message.", zone: "actions", enter: goDay("plan") };
    if (has("prix", "marche", "cher")) return { text: `Jusqu'à environ ${peakPrice} €/MWh au pic, contre ${client.contract_price} € dans votre contrat.`, zone: "alert-price", enter: goDay() };
    if (has("quand", "jour", "date")) return { text: `${frDateLong(top.event.date)}, dans ${top.event.lead_days} jours : ${pct(top.event.p_shutdown)} de risque pour ${top.site}.`, zone: `day-${topEv}`, enter: goDay() };
    if (has("pourquoi", "risque", "chaleur", "canicule", "temperature", "eau")) return { text: `La ${top.river} refroidit ${top.site}. Avec la chaleur elle atteindrait ${deg(topPeak)}, au-delà du seuil de ${top.threshold_c} °C : la centrale doit réduire sa production.`, zone: "heatmap", enter: goDay() };
    return { text: "Je peux vous expliquer le risque, le jour critique, le prix, le coût ou le plan d'action." };
  };

  /* ---------- barre latérale ---------- */
  const NAV: { group?: string; items: { v?: View; label: string; icon: IconName; badge?: number; go?: () => void }[] }[] = [
    { items: [{ v: "forecast", label: "Prévisions", icon: "thermo" }] },
    { group: "Décisions", items: [{ v: "plan", label: "Plan d'action", icon: "send", badge: calm || decided ? 0 : 1 }, { v: "savings", label: "Économies", icon: "chart" }, { v: "history", label: "Historique", icon: "history" }] },
    { group: "Système", items: [{ label: "Mon site", icon: "building", go: () => router.push("/onboarding") }, { v: "alerts", label: "Alertes", icon: "bell", badge: pendingAlerts + (calm ? 0 : 0) }] },
  ];
  const TITLES: Record<View, string> = { forecast: "Prévisions", plan: "Plan d'action", savings: "Économies", history: "Historique", alerts: "Alertes" };

  const alerts = [
    ...alertSites.map((s) => ({ id: "a" + s.site, zone: s === top ? "alert-stop" : undefined, icon: "thermo" as IconName, title: `Arrêt probable de ${s.site} ${frDateLong(s.event.date)}`, sub: `${pct(s.event.p_shutdown)} de risque · la ${s.river} dépasserait ${s.threshold_c} °C`, impact: "neg" as const, go: () => { setFocus(s.site); setView("plan"); } })),
    ...(alertSites.length ? [{ id: "price", zone: "alert-price", icon: "bolt" as IconName, title: "Prix de l'électricité en hausse", sub: `jusqu'à ${peakPrice} €/MWh · ${exposed} MW exposés au marché`, impact: "neg" as const, go: () => setView("savings") }] : []),
    ...(!calm && !decided ? [{ id: "plan", zone: undefined, icon: "send" as IconName, title: "Plan d'action prêt", sub: `${cur.actions.length} messages · ${eur(cur.cost.savings)} d'économie possible`, impact: "pos" as const, go: () => setView("plan") }] : []),
    ...sites.filter((s) => s.status === "incertain").map((s) => ({ id: "u" + s.site, zone: undefined, icon: "info" as IconName, title: `${s.site} sous surveillance`, sub: `${pct(s.event.p_shutdown)} de risque · à confirmer`, impact: "neutral" as const, go: () => setFocus(s.site) })),
    ...(alertSites.length === 0 ? [{ id: "calm", zone: undefined, icon: "check" as IconName, title: "Aucune alerte cette semaine", sub: "Toutes les centrales restent sous le seuil", impact: "neutral" as const, go: () => {} }] : []),
  ];

  return (
    <div className="min-h-screen flex" style={{ background: C.bg, color: C.ink }}>
      {/* ================= BARRE LATÉRALE ================= */}
      <aside className={`no-print hidden lg:flex shrink-0 flex-col sticky top-0 h-screen transition-[width] duration-300 ${collapsed ? "w-[76px]" : "w-[260px]"}`}>
        <div className="h-[76px] px-6 flex items-center justify-between">
          <span className="flex items-center gap-2.5" style={{ color: C.brand }}>
            <LogoMark size={22} />{!collapsed && <span className="text-[18px] font-semibold tracking-[-0.01em]">amont</span>}
          </span>
          {!collapsed && <button onClick={() => setCollapsed(true)} aria-label="Réduire" className="size-7 grid place-items-center rounded-[6px] hover:bg-black/[.04]" style={{ color: C.ink2 }}><Icon name="left" size={16} /></button>}
        </div>
        {collapsed && <button onClick={() => setCollapsed(false)} aria-label="Agrandir" className="mx-auto mb-2 size-8 grid place-items-center rounded-[6px] hover:bg-black/[.04]" style={{ color: C.ink2 }}><Icon name="right" size={16} /></button>}
        <nav className="flex-1 overflow-y-auto px-3 flex flex-col gap-0.5" aria-label="Navigation">
          {NAV.map((g, gi) => (
            <div key={gi} className="flex flex-col gap-0.5">
              {g.group && !collapsed && <p className="px-3 pt-5 pb-1.5 text-[12.5px]" style={{ color: C.muted }}>{g.group}</p>}
              {g.group && collapsed && <span className="h-4" />}
              {g.items.map((it) => {
                const on = it.v === view;
                return (
                  <button key={it.label} onClick={() => (it.go ? it.go() : setView(it.v!))} title={it.label} aria-current={on ? "page" : undefined}
                    className={`h-10 px-3 rounded-[10px] flex items-center gap-3 text-[14.5px] transition-colors ${collapsed ? "justify-center" : ""} ${on ? "" : "hover:bg-black/[.03]"}`}
                    style={on ? { background: "#EFEEEA" } : undefined}>
                    <Icon name={it.icon} size={18} stroke={1.5} />
                    {!collapsed && <span className="flex-1 text-left">{it.label}</span>}
                    {!collapsed && !!it.badge && <span className="min-w-6 h-6 px-1.5 rounded-[6px] text-[12px] grid place-items-center tabular" style={{ background: "#EAE9E4", color: C.ink2 }}>{it.badge}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="p-3 flex flex-col gap-1">
          <button onClick={() => router.push("/onboarding")} className={`h-10 px-3 rounded-[10px] flex items-center gap-3 text-[14.5px] hover:bg-black/[.03] ${collapsed ? "justify-center" : ""}`}><Icon name="settings" size={18} stroke={1.5} />{!collapsed && "Paramètres"}</button>
          <Menu align="left" width={230}
            header={<div className="px-2.5 pt-1.5 pb-2.5 border-b mb-1" style={{ borderColor: C.line }}><p className="text-[13px] font-medium truncate">{session.email}</p><p className="text-[12px]" style={{ color: C.muted }}>{client.name} · {client.mw} MW</p></div>}
            items={[{ label: "Se déconnecter", icon: "logout", onClick: () => { signOut(); router.push("/"); }, danger: true }]}
            trigger={(o, t) => (
              <button onClick={t} aria-expanded={o} className={`h-11 px-2 rounded-[10px] flex items-center gap-2.5 hover:bg-black/[.03] w-full ${collapsed ? "justify-center" : ""}`}>
                <span className="size-8 rounded-full grid place-items-center text-[11px] font-semibold text-white shrink-0" style={{ background: C.brand }}>{initials(session.email)}</span>
                {!collapsed && <span className="flex-1 min-w-0 text-left"><span className="block text-[13px] font-medium truncate">{client.name}</span><span className="block text-[11.5px] truncate" style={{ color: C.muted }}>{session.email}</span></span>}
              </button>
            )} />
        </div>
      </aside>

      {/* ================= CONTENU ================= */}
      <div className="flex-1 min-w-0 lg:py-2 lg:pr-2">
        <main className="min-h-full bg-white lg:rounded-[18px] border-0 lg:border" style={{ borderColor: C.line }}>
          {/* barre mobile */}
          <div className="lg:hidden h-14 px-4 flex items-center justify-between border-b" style={{ borderColor: C.line }}>
            <span className="flex items-center gap-2" style={{ color: C.brand }}><LogoMark size={18} /><span className="font-semibold">amont</span></span>
            <Menu align="right" width={220} items={[...NAV.flatMap((g) => g.items.map((it) => ({ label: it.label, icon: it.icon, onClick: () => (it.go ? it.go() : setView(it.v!)) }))), { label: "Se déconnecter", icon: "logout" as IconName, onClick: () => { signOut(); router.push("/"); }, danger: true }]}
              trigger={(o, t) => <button onClick={t} aria-label="Menu" aria-expanded={o} className="size-9 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line }}><Icon name="menu" /></button>} />
          </div>

          <div key={view} className="max-w-[1240px] mx-auto px-5 md:px-12 lg:px-[84px] py-8 md:py-12 flex flex-col">
            {/* ---------- en-tête ---------- */}
            <div className="rise flex flex-wrap items-center justify-between gap-4 mb-10">
              <h1 className="text-[34px] md:text-[38px] font-semibold tracking-[-0.03em]">{TITLES[view]}</h1>
              <div className="flex flex-wrap items-center gap-3">
                <span data-zone="accuracy" className="h-11 pl-4 pr-2 rounded-[10px] border flex items-center gap-3 text-[14px] font-medium" style={{ borderColor: C.line }}>
                  Fiabilité <span className="h-6 px-2 rounded-[6px] text-[12.5px] grid place-items-center tabular" style={{ background: C.okSoft, color: C.ok }}>81 %</span>
                </span>
                <Select label="Centrale :" value={cur.site} minWidth={220} className="[&>button]:h-11 [&>button]:text-[14px] [&>button]:rounded-[10px]"
                  options={sites.map((s) => ({ value: s.site, label: s.site }))} onChange={(v) => { setFocus(v); setSel(null); }} />
              </div>
            </div>

            {error && <p className="text-[13px] mb-6" style={{ color: C.neg }}>{error}</p>}

            {/* =============================== PRÉVISIONS =============================== */}
            {view === "forecast" && (
              <>
                <Section title="Prévision du fleuve" delay={40}>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <div className="inline-flex p-1 rounded-[10px]" style={{ background: C.soft }} role="tablist">
                      {([[3, "3 j"], [7, "7 j"], [10, "10 j"]] as const).map(([v, l]) => (
                        <button key={v} role="tab" aria-selected={range === v} onClick={() => setRange(v)}
                          className={`h-8 px-3.5 rounded-[7px] text-[14px] transition-all ${range === v ? "bg-white font-medium shadow-soft" : "hover:text-black"}`} style={{ color: range === v ? C.ink : C.ink2 }}>{l}</button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 text-[13px]" style={{ color: C.muted }}>
                      à partir du
                      <input type="date" value={date} min="2026-06-01" max="2026-09-20" aria-label="Date de départ"
                        onChange={(e) => { setDate(e.target.value); setSel(null); setDecisions([]); setOutbox([]); }}
                        className="h-9 px-2.5 rounded-[8px] border bg-white outline-none tabular" style={{ borderColor: C.line, color: C.ink }} />
                    </label>
                  </div>
                  <div className="rounded-[14px] border p-4" style={{ borderColor: C.line }}>
                    <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}>
                      {days.map((d, i) => {
                        const on = i === day;
                        const ev = i === evIdx && !calm;
                        return (
                          <button key={d.date} data-zone={`day-${i}`} onClick={() => setSel(i)}
                            className="rise relative rounded-[12px] border py-5 px-2 flex flex-col items-center gap-3.5 transition-all duration-200 hover:-translate-y-px"
                            style={{ animationDelay: `${80 + i * 40}ms`, background: on ? "#fff" : C.soft, borderColor: on ? C.brand : "transparent", borderWidth: on ? 1.5 : 1 }}>
                            {ev && <span className="absolute top-2.5 right-2.5 size-2 rounded-full" style={{ background: C.neg }} />}
                            <span className="text-[15px]" style={{ color: on ? C.brand : C.ink2, fontWeight: on ? 600 : 400 }}>{shortDay(d.date)}</span>
                            <WeatherIcon p={d.p_over} />
                            <span className="text-[14px] tabular whitespace-nowrap"><b className="font-semibold">{t1(d.q90)}°</b> <span style={{ color: "#BDBCB6" }}>/</span> <span style={{ color: C.muted }}>{t1(d.q10)}°</span></span>
                            <span className="text-[14px] tabular" style={{ color: d.p_over >= 0.6 ? C.heat : C.ink2, fontWeight: d.p_over >= 0.6 ? 600 : 400 }}>{Math.round(d.p_over * 100)} %</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-[13px] mt-3" style={{ color: C.muted }}>
                    {shortDay(dSel.date)} {dd(dSel.date)} · température de la {cur.river} entre {deg(dSel.q10)} et {deg(dSel.q90)} · risque que {cur.site} s&apos;arrête : <b style={{ color: dSel.p_over >= 0.6 ? C.heat : C.ink }}>{pct(dSel.p_over)}</b>
                  </p>
                </Section>

                <Divider />

                <Section title="Chaleur & centrales" delay={140}>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                    <Panel title={`Risque d'arrêt · ${range} jours`} zone="heatmap">
                      <div className="flex flex-col gap-2">
                        {sites.map((s) => (
                          <div key={s.site} className="flex items-center gap-3">
                            <span className="w-[86px] shrink-0 text-[12.5px] truncate" style={{ color: s.site === cur.site ? C.ink : C.muted, fontWeight: s.site === cur.site ? 600 : 400 }}>{s.site.replace("-sur-Seine", "")}</span>
                            <div className="flex-1 grid gap-[5px]" style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}>
                              {s.days.slice(0, range).map((d, i) => (
                                <button key={d.date} onClick={() => { setFocus(s.site); setSel(i); }} title={`${s.site} · ${dd(d.date)} · ${pct(d.p_over)}`}
                                  className="h-9 rounded-[5px] transition-transform hover:scale-y-110"
                                  style={{ background: heat(d.p_over), outline: i === day && s.site === cur.site ? `1.5px solid ${C.ink}` : undefined, outlineOffset: 1 }} />
                              ))}
                            </div>
                          </div>
                        ))}
                        <div className="flex items-center gap-3">
                          <span className="w-[86px] shrink-0" />
                          <div className="flex-1 grid gap-[5px]" style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}>
                            {days.map((d) => <span key={d.date} className="text-[11px] text-center tabular" style={{ color: C.muted }}>{dd(d.date)}</span>)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-center gap-2.5 mt-5 pt-4 border-t text-[13px]" style={{ borderColor: C.line, color: C.ink2 }}>
                        Faible <span className="flex gap-[3px]">{[0.1, 0.3, 0.5, 0.7, 0.9].map((p) => <span key={p} className="w-3.5 h-3 rounded-[2px]" style={{ background: heat(p) }} />)}</span> Élevé
                      </div>
                    </Panel>

                    <Panel title={`Centrales · ${shortDay(dSel.date)} ${dd(dSel.date)}`} zone="plants">
                      <div className="flex flex-col gap-[22px] py-1">
                        {sites.map((s) => {
                          const p = s.days[day]?.p_over ?? 0;
                          return (
                            <button key={s.site} onClick={() => { setFocus(s.site); setSel(null); }} className="flex items-center gap-4 text-left group">
                              <span className="w-[110px] shrink-0 text-[14px] truncate" style={{ color: s.site === cur.site ? C.ink : C.ink2, fontWeight: s.site === cur.site ? 600 : 400 }}>{s.site.replace("-sur-Seine", "")}</span>
                              <span className="flex-1 h-3 rounded-full overflow-hidden" style={{ background: "#EFEEEA" }}>
                                <span className="block h-full rounded-full bar-in transition-all duration-500" style={{ width: `${Math.max(4, p * 100)}%`, background: p >= 0.6 ? `linear-gradient(90deg, ${C.sun3}, ${C.heat})` : "linear-gradient(90deg, #DAD9D4, #8E8D88)" }} />
                              </span>
                              <span className="w-12 text-right text-[14px] tabular" style={{ color: p >= 0.6 ? C.heat : C.ink2 }}>{Math.round(p * 100)} %</span>
                            </button>
                          );
                        })}
                      </div>
                    </Panel>
                  </div>
                </Section>

                <Divider />

                <Section title="Alertes" delay={240}>
                  <AlertList title="Alertes des 10 prochains jours" alerts={alerts} />
                </Section>
              </>
            )}

            {/* =============================== PLAN D'ACTION =============================== */}
            {view === "plan" && (
              <>
                <Section title="Impact financier" delay={40}>
                  <div data-zone="cost" className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <Stat label="Sans rien faire" value={calm ? "0 €" : `+${eur(cur.cost.without)}`} sub="surcoût attendu" />
                    <Stat label="Avec le plan" value={calm ? "0 €" : `+${eur(cur.cost.with)}`} sub="surcoût restant" />
                    <Stat label="Vous économisez" value={calm ? "0 €" : eur(cur.cost.savings)} sub={`entre ${eur(cur.cost.savings_min)} et ${eur(cur.cost.savings_max)}`} accent />
                  </div>
                </Section>
                <Divider />
                <Section title="Actions recommandées" delay={140}>
                  <div data-zone="actions" className="rounded-[14px] border overflow-hidden" style={{ borderColor: C.line }}>
                    <div className="px-5 py-4 flex items-center justify-between gap-3 border-b" style={{ background: C.soft, borderColor: C.line }}>
                      <span className="text-[15px] font-medium">{calm ? `Aucune action pour ${cur.site}` : decided ? (decided.action === "validé" ? "Plan envoyé" : "Aucune action retenue") : `Pour ${cur.site} · ${frDateLong(cur.event.date)}`}</span>
                      {!calm && !decided && <span className="text-[13px]" style={{ color: C.muted }}>Rien ne part sans votre accord</span>}
                    </div>
                    {calm ? (
                      <p className="px-5 py-8 text-[14px]" style={{ color: C.muted }}>La {cur.river} reste sous le seuil. Votre contrat actuel suffit.</p>
                    ) : decided ? (
                      <div className="px-5 py-4 flex flex-col">
                        {decided.action === "refusé" ? (
                          <div className="py-3 flex items-center justify-between gap-3 text-[14px]"><span style={{ color: C.ink2 }}>Motif : {decided.reason}</span><button onClick={() => setDecisions((p) => p.filter((x) => x !== decided))} className="h-9 px-3 rounded-[8px] border text-[13px]" style={{ borderColor: C.line }}>Revoir le plan</button></div>
                        ) : sentHere.map((o) => (
                          <div key={o.id} className="fade py-3.5 flex items-center gap-4 border-b last:border-b-0 text-[14px]" style={{ borderColor: C.line }}>
                            <span className="size-9 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line, color: C.ok }}><Icon name="check" size={15} /></span>
                            <span className="flex-1"><span className="block font-medium">{o.title}</span><span className="block text-[13px]" style={{ color: C.muted }}>{o.to}</span></span>
                            <Impact kind="pos" label={`Envoyé ${o.at}`} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        {cur.actions.map((a, i) => {
                          const on = isOn(i);
                          return (
                            <div key={a.title} className="px-5 py-4 flex items-center gap-4 border-b" style={{ borderColor: C.line }}>
                              <button role="checkbox" aria-checked={on} aria-label={a.title} onClick={() => setChecked((c) => ({ ...c, [key(i)]: !on }))}
                                className="size-5 rounded-[5px] border grid place-items-center shrink-0 transition-colors"
                                style={on ? { background: C.brand, borderColor: C.brand, color: "#fff" } : { borderColor: "#CFCEC8" }}>
                                {on && <Icon name="check" size={12} stroke={2.6} />}
                              </button>
                              <span className="size-9 rounded-[8px] border grid place-items-center shrink-0" style={{ borderColor: C.line, color: C.ink2 }}><Icon name={a.type === "clic" ? "lock" : a.type === "decalage" ? "clock" : "bolt"} size={15} /></span>
                              <span className={`flex-1 min-w-0 transition-opacity ${on ? "" : "opacity-45"}`}>
                                <span className="block text-[15px] font-medium">{a.title}</span>
                                <span className="block text-[13px] truncate" style={{ color: C.muted }}>{DEST[a.to]} · {addr[a.to]}</span>
                              </span>
                              <button onClick={() => setOpenMsg(i)} className="h-9 px-3 rounded-[8px] border text-[13px] hover:bg-black/[.02] transition-colors" style={{ borderColor: C.line }}>Lire</button>
                            </div>
                          );
                        })}
                        <div className="px-5 py-4 flex flex-wrap items-center justify-end gap-2">
                          <Menu align="right" width={250} items={["Je suis déjà couvert", "C'est trop cher", "Je ne crois pas à la prévision"].map((r) => ({ label: r, onClick: () => decline(r) }))}
                            trigger={(o, t) => <button onClick={t} aria-expanded={o} className="h-10 px-4 rounded-[10px] text-[14px] hover:bg-black/[.03]" style={{ color: C.ink2 }}>Ne rien faire</button>} />
                          <button onClick={approve} disabled={!nOn || sending}
                            className="h-10 px-5 rounded-[10px] text-white text-[14px] font-medium inline-flex items-center gap-2 transition-all active:scale-[.98] disabled:opacity-40 hover:brightness-110" style={{ background: C.brand }}>
                            {sending ? <><Icon name="refresh" size={14} className="spin" />Envoi…</> : <>Valider et envoyer {nOn}<Icon name="arrowright" size={14} /></>}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </Section>
              </>
            )}

            {/* =============================== ÉCONOMIES =============================== */}
            {view === "savings" && (
              <>
                <Section title="Cette semaine" delay={40}>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <Stat label="Prix au pic" value={`${peakPrice} €`} sub={`par MWh · contrat ${client.contract_price} €`} />
                    <Stat label="Exposé au marché" value={`${exposed} MW`} sub={`sur ${client.mw} MW · ${client.covered_pct} % à prix fixe`} />
                    <Stat label="Surcoût sans action" value={`+${eur(top.cost.without)}`} sub={top.site} />
                    <Stat label="Économie possible" value={eur(top.cost.savings)} sub="avec le plan" accent />
                  </div>
                </Section>
                <Divider />
                <Section title="Backtest été 2026" delay={140}>
                  <div className="rounded-[14px] border overflow-hidden" style={{ borderColor: C.line }}>
                    <div className="px-5 py-4 border-b text-[15px] font-medium flex justify-between" style={{ background: C.soft, borderColor: C.line }}>Arrêts rejoués sur données non vues <span className="text-[13px] font-normal" style={{ color: C.muted }}>chiffres de démonstration</span></div>
                    {[["Golfech", "vu 4 jours avant", "pos"], ["Bugey", "vu 3 jours avant", "pos"], ["Nogent-sur-Seine", "vu 2 jours avant", "pos"], ["Chooz", "pas d'arrêt, pas d'alerte", "neutral"]].map(([n, s, k]) => (
                      <div key={n} className="px-5 py-4 flex items-center gap-4 border-b last:border-b-0 text-[14px]" style={{ borderColor: C.line }}>
                        <span className="flex-1 font-medium">{n}</span><span style={{ color: C.muted }}>{s}</span><Impact kind={k as "pos" | "neutral"} label={k === "pos" ? "Anticipé" : "Correct"} />
                      </div>
                    ))}
                  </div>
                </Section>
              </>
            )}

            {/* =============================== HISTORIQUE =============================== */}
            {view === "history" && (
              <Section title="Décisions et envois" delay={40}>
                <div className="rounded-[14px] border overflow-hidden" style={{ borderColor: C.line }}>
                  {decisions.length === 0 ? <p className="px-5 py-10 text-center text-[14px]" style={{ color: C.muted }}>Aucune décision pour l&apos;instant.</p> : decisions.map((x, i) => (
                    <div key={i} className="fade px-5 py-4 flex items-center gap-4 border-b last:border-b-0 text-[14px]" style={{ borderColor: C.line }}>
                      <span className="size-9 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line }}><Icon name={x.action === "validé" ? "check" : "x"} size={15} /></span>
                      <span className="flex-1"><span className="block font-medium">{x.site} · {x.action === "validé" ? "plan validé" : "aucune action"}</span><span className="block text-[13px]" style={{ color: C.muted }}>{x.reason ?? outbox.filter((o) => o.site === x.site).map((o) => o.title).join(" · ")}</span></span>
                      <span className="tabular text-[13px]" style={{ color: C.muted }}>{x.at}</span>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            {/* =============================== ALERTES =============================== */}
            {view === "alerts" && (
              <Section title="Toutes les alertes" delay={40}>
                <AlertList title="Alertes des 10 prochains jours" alerts={alerts} />
              </Section>
            )}
          </div>
        </main>
      </div>

      {/* ================= MESSAGE ================= */}
      {openMsg !== null && cur.actions[openMsg] && (
        <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={cur.actions[openMsg].title}>
          <button className="fade absolute inset-0 bg-black/25 cursor-default" onClick={() => setOpenMsg(null)} aria-label="Fermer" />
          <div className="pop relative w-full max-w-[520px] bg-white rounded-[16px] border p-6 flex flex-col gap-4 shadow-pop" style={{ borderColor: C.line }}>
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-[13px]" style={{ color: C.muted }}>{DEST[cur.actions[openMsg].to]} · {addr[cur.actions[openMsg].to]}</p><h3 className="text-[19px] font-semibold mt-1">{cur.actions[openMsg].title}</h3></div>
              <button onClick={() => setOpenMsg(null)} aria-label="Fermer" className="size-8 rounded-[8px] border grid place-items-center" style={{ borderColor: C.line }}><Icon name="x" size={13} /></button>
            </div>
            <textarea value={drafts[key(openMsg)] ?? cur.actions[openMsg].text} onChange={(e) => setDrafts((x) => ({ ...x, [key(openMsg)]: e.target.value }))} rows={5} aria-label="Message"
              className="w-full rounded-[10px] border p-3.5 text-[14px] leading-relaxed outline-none transition-all resize-none focus:ring-4" style={{ borderColor: C.line, ["--tw-ring-color" as string]: C.brandSoft }} />
            <div className="flex justify-end"><button onClick={() => setOpenMsg(null)} className="h-10 px-4 rounded-[10px] text-white text-[14px] font-medium" style={{ background: C.brand }}>Enregistrer</button></div>
          </div>
        </div>
      )}

      {/* ================= ASSISTANT ================= */}
      <Spotlight zone={agentOpen ? zone : null} />
      {agentOpen ? (
        <Agent runKey={agentRun} steps={tour} answer={answer} suggestions={SUGGEST} onZone={setZone}
          onClose={() => setAgentOpen(false)} onValidate={() => { setFocus(top.site); setView("plan"); setTimeout(approve, 0); }} canValidate={top.status !== "calme" && !decisions.some((d) => d.site === top.site)} side="right" />
      ) : (
        <button onClick={() => { setAgentOpen(true); setAgentRun((k) => k + 1); }}
          className="no-print pop fixed z-50 right-6 bottom-6 h-12 pl-2 pr-4 rounded-[12px] text-white text-[14px] font-medium inline-flex items-center gap-2.5 shadow-pop hover:brightness-110 transition-all" style={{ background: C.brand }}>
          <span className="size-8 rounded-[8px] bg-white/15 grid place-items-center"><LogoMark size={14} /></span>Expliquez-moi ma semaine
        </button>
      )}

      {toast && (
        <div className="slidein fixed bottom-24 right-6 z-50 max-w-[min(420px,calc(100vw-32px))] text-white rounded-[12px] pl-4 pr-2 py-2.5 flex items-center gap-3 shadow-pop" style={{ background: C.ink }} role="status">
          <span className="size-2 rounded-full shrink-0" style={{ background: C.sun }} />
          <span className="text-[13.5px] leading-snug">{toast}</span>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="size-7 rounded-[6px] grid place-items-center hover:bg-white/10 shrink-0"><Icon name="x" size={13} /></button>
        </div>
      )}
    </div>
  );
}

/* ================= éléments ================= */
function Section({ title, children, delay = 0 }: { title: string; children: ReactNode; delay?: number }) {
  return (
    <section className="rise" style={{ animationDelay: `${delay}ms` }}>
      <h2 className="text-[18px] font-semibold tracking-[-0.01em] mb-4">{title}</h2>
      {children}
    </section>
  );
}
const Divider = () => <hr className="my-11 border-0 h-px" style={{ background: C.line }} />;

function Panel({ title, children, zone }: { title: string; children: ReactNode; zone?: string }) {
  return (
    <div data-zone={zone} className="rounded-[14px] border overflow-hidden flex flex-col" style={{ borderColor: C.line }}>
      <div className="px-5 py-4 text-[15px] font-medium border-b" style={{ background: C.soft, borderColor: C.line }}>{title}</div>
      <div className="p-5 flex-1">{children}</div>
    </div>
  );
}

function Stat({ label, value, sub, accent = false }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="rounded-[14px] border p-5 flex flex-col gap-2" style={{ borderColor: accent ? C.brand : C.line, background: accent ? C.brandSoft : "#fff" }}>
      <span className="text-[13.5px]" style={{ color: accent ? C.brand : C.muted }}>{label}</span>
      <span className="text-[30px] font-semibold tracking-[-0.03em] tabular leading-none" style={{ color: accent ? C.brand : C.ink }}>{value}</span>
      <span className="text-[13px]" style={{ color: C.muted }}>{sub}</span>
    </div>
  );
}

function Impact({ kind, label }: { kind: "neg" | "pos" | "neutral"; label?: string }) {
  const col = kind === "neg" ? C.neg : kind === "pos" ? C.ok : C.neutral;
  return (
    <span className="flex flex-col items-end gap-0.5 shrink-0">
      {!label && <span className="text-[13px]" style={{ color: C.ink2 }}>Impact</span>}
      <span className="flex items-center gap-1.5 text-[13px]" style={{ color: col }}>
        <span className="size-1.5 rounded-[1px]" style={{ background: col }} />{label ?? (kind === "neg" ? "Négatif" : kind === "pos" ? "Positif" : "Neutre")}
      </span>
    </span>
  );
}

type AlertItem = { id: string; zone?: string; icon: IconName; title: string; sub: string; impact: "neg" | "pos" | "neutral"; go: () => void };
function AlertList({ title, alerts }: { title: string; alerts: AlertItem[] }) {
  return (
    <div data-zone="alerts" className="rounded-[14px] border overflow-hidden" style={{ borderColor: C.line }}>
      <div className="px-5 py-4 text-[15px] font-medium border-b" style={{ background: C.soft, borderColor: C.line }}>{title}</div>
      {alerts.map((a, i) => (
        <button key={a.id} data-zone={a.zone} onClick={a.go} className="rise w-full px-5 py-4 flex items-center gap-4 border-b last:border-b-0 text-left hover:bg-black/[.015] transition-colors" style={{ borderColor: C.line, animationDelay: `${300 + i * 60}ms` }}>
          <span className="size-10 rounded-[9px] border grid place-items-center shrink-0 bg-white" style={{ borderColor: C.line, color: C.ink2 }}><Icon name={a.icon} size={17} stroke={1.5} /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-medium">{a.title}</span>
            <span className="block text-[13.5px] truncate" style={{ color: C.muted }}>{a.sub}</span>
          </span>
          <Impact kind={a.impact} />
        </button>
      ))}
    </div>
  );
}

/** Icône météo selon le risque : soleil (canicule), soleil voilé, nuage. */
function WeatherIcon({ p }: { p: number }) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4, r1 = 10.5, r2 = 14;
    return <line key={i} x1={16 + Math.cos(a) * r1} y1={16 + Math.sin(a) * r1} x2={16 + Math.cos(a) * r2} y2={16 + Math.sin(a) * r2} stroke={C.sun} strokeWidth="1.6" strokeLinecap="round" />;
  });
  if (p >= 0.6) return (
    <svg width="38" height="38" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="6.5" fill="none" stroke={C.sun} strokeWidth="1.6" />{rays}
      <path d="M24.5 23.5c.9 1 .9 2.4 0 3.2-.9-.8-.9-2.2 0-3.2z" fill={C.heat} /></svg>
  );
  if (p >= 0.4) return (
    <svg width="38" height="38" viewBox="0 0 32 32" aria-hidden="true"><g transform="translate(-3 -3)"><circle cx="16" cy="16" r="5.5" fill="none" stroke={C.sun} strokeWidth="1.6" />{rays.slice(4, 8)}</g>
      <path d="M12 26h11a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.6A3.2 3.2 0 0 0 12 26z" fill="#fff" stroke="#6E6D68" strokeWidth="1.6" strokeLinejoin="round" /></svg>
  );
  return (
    <svg width="38" height="38" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 24h14a5 5 0 0 0 0-10 7 7 0 0 0-13.4 2A4 4 0 0 0 9 24z" fill="none" stroke="#6E6D68" strokeWidth="1.6" strokeLinejoin="round" />
      {p < 0.2 && <><line x1="12" y1="27" x2="11" y2="29.5" stroke={C.rain} strokeWidth="1.5" strokeLinecap="round" /><line x1="17" y1="27" x2="16" y2="29.5" stroke={C.rain} strokeWidth="1.5" strokeLinecap="round" /></>}</svg>
  );
}
