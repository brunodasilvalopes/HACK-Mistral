"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import TempChart from "@/components/TempChart";
import { Btn, CountUp, Icon, LogoMark, Menu, type IconName } from "@/components/kit";
import Palette, { type Command } from "@/components/Palette";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site } from "@/lib/types";
import { deg, dotDate, eur, frDate, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

const LIME = "#C6F25B";
const ALERT = "#FF5A1F";
const DEST: Record<Action["to"], string> = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" };
type View = "overview" | "plan" | "history";
const VIEWS: { v: View; label: string; icon: IconName }[] = [
  { v: "overview", label: "Vue d'ensemble", icon: "grid" },
  { v: "plan", label: "Plan d'action", icon: "send" },
  { v: "history", label: "Historique", icon: "history" },
];
const STATUS_LABEL = { alerte: "Alerte", incertain: "À surveiller", calme: "Calme" } as const;

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState<View>("overview");
  const [date, setDate] = useState("2026-07-08");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [validated, setValidated] = useState<Record<string, boolean>>({});
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [steps, setSteps] = useState<number | null>(null);
  const [lastRun, setLastRun] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [photo, setPhoto] = useState(false);
  const [palette, setPalette] = useState(false);
  const [treeOpen, setTreeOpen] = useState(true);
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const s = loadSession(), c = loadClient();
    if (!s) { router.replace("/"); return; }
    if (!c) { router.replace("/onboarding"); return; }
    setSession(s); setClient(c); setLastRun(now());
  }, [router]);

  useEffect(() => {
    if (!client) return;
    let ok = true;
    getRun(date, client).then((r) => { if (ok) { setRun(r); setError(""); } }).catch((e) => setError(String(e)));
    return () => { ok = false; };
  }, [date, client]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4200); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => { if (img.current?.complete) setPhoto(true); }, [run, view]);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === selected) ?? sites[0];
  const notify = useCallback((t: string) => setToast(t), []);

  if (!client || !session || !cur) {
    return <div className="min-h-screen grid place-items-center bg-[#F4F4F5]"><span className="flex items-center gap-3 text-muted"><Icon name="refresh" className="spin" />{error || "Chargement…"}</span></div>;
  }

  const calm = cur.status === "calme";
  const alert = cur.status === "alerte";
  const isValid = !!validated[cur.site];
  const sentTitles = new Set(outbox.filter((o) => o.site === cur.site).map((o) => o.title));
  const pending = calm ? 0 : cur.actions.length - sentTitles.size;
  const addr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const peak = Math.max(...cur.days.map((d) => d.q50));
  const withShare = cur.cost.without ? Math.min(100, (cur.cost.with / cur.cost.without) * 100) : 100;
  const runId = `AMT-${date.replace(/-/g, "").slice(2)}-${cur.site.slice(0, 3).toUpperCase()}`;

  const validate = () => {
    if (calm || isValid) return;
    setValidated((v) => ({ ...v, [cur.site]: true }));
    const d: Decision = { site: cur.site, action: "validé", at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    notify(`Plan validé · ${cur.actions.length} messages prêts à partir`);
  };
  const refuse = (reason: string) => {
    const d: Decision = { site: cur.site, action: "refusé", reason, at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    notify("Refus enregistré · il sert à évaluer Amont");
  };
  const send = (i: number) => {
    const a = cur.actions[i]; if (!a || !isValid || sentTitles.has(a.title)) return;
    const o: OutboxItem = { id: `${cur.site}-${i}-${Date.now()}`, site: cur.site, title: a.title, to: `${DEST[a.to]} · ${addr[a.to]}`, text: drafts[`${cur.site}-${i}`] ?? a.text, status: "Envoyé", at: now() };
    setOutbox((p) => [o, ...p]); saveOutbox(o);
    notify(`${a.title} · envoyé à ${DEST[a.to].toLowerCase()}`);
  };
  const sendAll = () => cur.actions.forEach((a, i) => { if (!sentTitles.has(a.title)) send(i); });
  const trySend = (i: number) => (isValid ? send(i) : notify("Validez d'abord le plan"));
  const analyse = () => {
    if (steps !== null) return;
    setSteps(0);
    cur.agents.forEach((_, i) => setTimeout(() => setSteps(i + 1), 550 * (i + 1)));
    setTimeout(() => {
      setSteps(null); setLastRun(now());
      const top = sites[0];
      notify(top.status === "alerte" && top.cost.savings >= client.alert_min_keur * 1000
        ? `Alerte WhatsApp envoyée (simulation) · ${top.site} ${pct(top.event.p_shutdown)} · ${eur(top.cost.savings)} en jeu`
        : "Analyse terminée · rien au-dessus de votre seuil d'alerte");
    }, 550 * (cur.agents.length + 1));
  };
  const logout = () => { signOut(); router.push("/"); };

  const activity = [
    ...outbox.map((o) => ({ id: o.id, at: o.at, site: o.site, kind: "Message envoyé", text: o.title, sub: o.to, ok: true })),
    ...decisions.map((d, i) => ({ id: `d${i}${d.at}`, at: d.at, site: d.site, kind: d.action === "validé" ? "Plan validé" : "Plan refusé", text: d.action === "validé" ? "Validation humaine" : (d.reason ?? ""), sub: "", ok: d.action === "validé" })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const idx = Math.max(0, sites.findIndex((s) => s.site === cur.site));
  const title = VIEWS.find((x) => x.v === view)!.label;

  const commands: Command[] = [
    { group: "Actions", label: "Relancer l'analyse", icon: "refresh", hint: "Analyser", run: analyse },
    ...(!calm && !isValid ? [{ group: "Actions", label: `Valider le plan · ${cur.site}`, icon: "check" as IconName, run: validate }] : []),
    ...(isValid && pending > 0 ? [{ group: "Actions", label: `Tout envoyer · ${pending} messages`, icon: "send" as IconName, run: sendAll }] : []),
    { group: "Actions", label: "Imprimer le rapport", icon: "printer", run: () => window.print() },
    ...VIEWS.map((x) => ({ group: "Aller à", label: x.label, icon: (x.v === "overview" ? "home" : x.icon) as IconName, run: () => setView(x.v) })),
    { group: "Aller à", label: "Mon site", icon: "settings", run: () => router.push("/onboarding") },
    ...sites.map((p) => ({ group: "Centrales", label: p.site, icon: "folder" as IconName, hint: `${Math.round(p.event.p_shutdown * 100)} %`, run: () => { setSelected(p.site); setView("overview"); } })),
    { group: "Compte", label: "Se déconnecter", icon: "logout", run: logout },
  ];

  /* ---------------- blocs réutilisés ---------------- */
  const planHeaderActions = !calm && (
    <div className="flex items-center gap-1.5">
      {isValid ? (
        <>
          <span className="h-8 px-3 rounded-[8px] bg-soft inline-flex items-center gap-2 text-[12px]"><span className="size-1.5 rounded-full" style={{ background: LIME }} />Validé · {sentTitles.size}/{cur.actions.length}</span>
          {pending > 0 && <Btn kind="black" size="sm" icon="send" onClick={sendAll} >Tout envoyer</Btn>}
        </>
      ) : (
        <>
          <Menu align="right" width={230} items={["Déjà couvert", "Trop cher", "Pas d'accord avec la prévision"].map((r) => ({ label: r, onClick: () => refuse(r) }))}
            trigger={(o, t) => <button onClick={t} aria-expanded={o} className="h-8 px-3 rounded-[8px] text-[12px] text-ink2 hover:bg-soft transition-colors">Refuser</button>} />
          <Btn kind="black" size="sm" icon="check" onClick={validate} >Valider le plan</Btn>
        </>
      )}
    </div>
  );

  return (
    <div className="h-screen flex bg-[#F4F4F5] text-ink overflow-hidden">
      {/* ================= BARRE LATÉRALE ================= */}
      <aside className="no-print hidden lg:flex w-[252px] shrink-0 bg-[#F7F7F8] border-r border-line flex-col">
        <div className="h-16 px-5 flex items-center gap-2.5">
          <LogoMark size={20} /><span className="text-[16px] font-semibold tracking-[-0.01em]">Amont</span>
        </div>
        <div className="px-3 flex items-center gap-2">
          <button onClick={() => setPalette(true)} className="flex-1 h-9 pl-3 pr-2.5 rounded-[8px] bg-white border border-line hover:border-line2 flex items-center gap-2.5 text-[13px] transition-colors">
            <Icon name="bolt" size={15} /><span className="flex-1 text-left">Actions rapides</span><kbd className="text-[11.5px] text-muted font-sans">⌘K</kbd>
          </button>
          <button onClick={() => setPalette(true)} aria-label="Rechercher" className="size-9 rounded-[8px] bg-white border border-line hover:border-line2 grid place-items-center transition-colors"><Icon name="search" size={15} /></button>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto px-3 pt-4 pb-3 flex flex-col gap-0.5" aria-label="Navigation">
          {VIEWS.map((x) => {
            const on = view === x.v;
            const badge = x.v === "plan" ? pending : x.v === "history" ? activity.length : 0;
            return (
              <button key={x.v} onClick={() => setView(x.v)} aria-current={on ? "page" : undefined}
                className={`h-9 px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13.5px] transition-colors duration-150 ${on ? "bg-[#EBEBED] text-ink" : "text-ink2 hover:bg-[#EFEFF1] hover:text-ink"}`}>
                <Icon name={x.v === "overview" ? "home" : x.icon} size={16} />
                <span className="flex-1 text-left">{x.label}</span>
                {badge > 0 && <span className="min-w-5 h-5 px-1.5 rounded-[6px] text-[11px] grid place-items-center tabular" style={x.v === "plan" ? { background: LIME } : { background: "#E6E6E8" }}>{badge}</span>}
              </button>
            );
          })}

          <p className="px-2.5 pt-5 pb-1.5 text-[12px] text-muted">Centrales</p>
          <button onClick={() => setTreeOpen((o) => !o)} aria-expanded={treeOpen}
            className={`h-9 px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13.5px] transition-colors ${treeOpen ? "bg-[#EBEBED]" : "hover:bg-[#EFEFF1]"}`}>
            <Icon name="folder" size={16} /><span className="flex-1 text-left">Surveillées</span>
            <Icon name="chevron" size={14} className={`text-muted transition-transform duration-200 ${treeOpen ? "" : "-rotate-90"}`} />
          </button>
          <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${treeOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
            <div className="overflow-hidden">
              <div className="relative pl-[14px] pt-1 flex flex-col">
                <span className="absolute left-[24px] top-4 bottom-4 w-px bg-line2" />
                {sites.map((p) => {
                  const on = p.site === cur.site;
                  return (
                    <button key={p.site} onClick={() => { setSelected(p.site); setView("overview"); }}
                      className="relative h-9 pl-0 pr-2 rounded-[8px] flex items-center gap-2.5 text-left hover:bg-[#EFEFF1] transition-colors">
                      <span className={`relative z-10 size-[21px] rounded-full grid place-items-center text-[10.5px] font-semibold shrink-0 transition-colors ${on ? "bg-black text-white" : "bg-[#E6E6E8] text-ink2"}`}>
                        {p.site[0]}
                        {p.status === "alerte" && <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full border-2 border-[#F7F7F8]" style={{ background: ALERT }} />}
                      </span>
                      <span className={`flex-1 truncate text-[13.5px] ${on ? "font-semibold text-ink" : "text-ink2"}`}>{p.site.replace("-sur-Seine", "")}</span>
                      <span className="text-[12px] text-muted tabular">{Math.round(p.event.p_shutdown * 100)} %</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <p className="px-2.5 pt-5 pb-1.5 text-[12px] text-muted">Compte</p>
          <button onClick={() => router.push("/onboarding")} className="h-9 px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13.5px] text-ink2 hover:bg-[#EFEFF1] hover:text-ink transition-colors"><Icon name="settings" size={16} />Mon site</button>
          <button onClick={() => window.print()} className="h-9 px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13.5px] text-ink2 hover:bg-[#EFEFF1] hover:text-ink transition-colors"><Icon name="printer" size={16} />Rapport</button>
        </nav>

        <div className="p-3 flex flex-col gap-2 border-t border-line">
          <div className="rounded-[10px] bg-white border border-line p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between"><span className="text-[13px] font-medium truncate">{client.name}</span><span className="text-[11.5px] text-muted tabular">{client.mw} MW</span></div>
            <div className="h-1.5 rounded-[2px] bg-soft overflow-hidden flex">
              <span className="h-full bg-black" style={{ width: `${client.covered_pct}%` }} />
              <span className="h-full" style={{ width: `${100 - client.covered_pct}%`, background: LIME }} />
            </div>
            <div className="flex justify-between text-[11px] text-muted"><span>{client.covered_pct} % prix fixe</span><span>{exposed} MW exposés</span></div>
          </div>
          <div className="flex items-center gap-2.5 px-1 py-1">
            <span className="size-[26px] rounded-full bg-[#E6E6E8] text-[10.5px] font-semibold grid place-items-center shrink-0">{initials(session.email)}</span>
            <span className="flex-1 min-w-0 text-[12.5px] text-ink2 truncate">{session.email}</span>
            <button onClick={logout} aria-label="Se déconnecter" title="Se déconnecter" className="size-8 rounded-[8px] grid place-items-center text-muted hover:text-ink hover:bg-[#EFEFF1] transition-colors"><Icon name="logout" size={15} /></button>
          </div>
        </div>
      </aside>

      {/* ================= ZONE PRINCIPALE ================= */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* barre du haut */}
        <header className="no-print h-16 shrink-0 bg-white border-b border-line px-4 md:px-6 flex items-center gap-4">
          <div className="lg:hidden">
            <Menu align="left" width={240}
              items={[{ label: "Actions rapides", icon: "bolt" as IconName, onClick: () => setPalette(true) }, ...VIEWS.map((x) => ({ label: x.label, icon: x.icon, onClick: () => setView(x.v) })), { label: "Mon site", icon: "settings" as IconName, onClick: () => router.push("/onboarding") }, { label: "Se déconnecter", icon: "logout" as IconName, onClick: logout, danger: true }]}
              trigger={(o, t) => <button onClick={t} aria-label="Menu" aria-expanded={o} className="size-9 rounded-[8px] border border-line grid place-items-center"><Icon name="menu" /></button>} />
          </div>
          <div className="min-w-0">
            <p className="text-[11.5px] text-muted truncate">{client.name} <span className="text-faint">/</span> {title}</p>
            <h1 className="text-[16px] font-semibold tracking-[-0.01em] leading-tight">{title}</h1>
          </div>

          <div className="hidden xl:block mx-auto"><PlantSwitch sites={sites} idx={idx} onPick={setSelected} /></div>

          <div className="ml-auto xl:ml-0 flex items-center gap-2">
            <span className="hidden md:inline-flex h-9 px-3 rounded-[8px] border border-line items-center gap-2 text-[12px] text-ink2">
              <span className="relative size-1.5"><span className="absolute inset-0 rounded-full" style={{ background: isLive() ? LIME : "#B5B8BE" }} /></span>{isLive() ? "Live" : "Simulation"}
            </span>
            <label className="hidden sm:flex h-9 px-3 rounded-[8px] border border-line items-center gap-2 text-[12px] hover:border-line2 transition-colors">
              <Icon name="clock" size={14} className="text-muted" />
              <input type="date" value={date} min="2026-06-01" max="2026-09-20" aria-label="Date"
                onChange={(e) => { setDate(e.target.value); setValidated({}); }} className="bg-transparent outline-none tabular" />
            </label>
            <button onClick={analyse} disabled={steps !== null}
              className="h-9 pl-3 pr-4 rounded-[8px] bg-black text-white text-[12.5px] font-medium inline-flex items-center gap-2 hover:bg-[#26272B] active:scale-[.98] transition-all disabled:opacity-70">
              <Icon name="refresh" size={14} className={steps !== null ? "spin" : ""} />Analyser
            </button>
          </div>
        </header>
        <div className="xl:hidden no-print bg-white border-b border-line px-4 md:px-6 py-2.5 overflow-x-auto"><PlantSwitch sites={sites} idx={idx} onPick={setSelected} /></div>

        {/* contenu */}
        <main className="flex-1 overflow-y-auto">
          <div key={view} className="p-4 md:p-6 flex flex-col gap-4 max-w-[1480px] mx-auto">
            {error && <p className="text-[13px] text-[#B23B3B]">{error}</p>}

            {/* ======================== VUE D'ENSEMBLE ======================== */}
            {view === "overview" && (
              <>
                {/* indicateurs */}
                <div key={cur.site + date} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <Kpi delay={0} label="Risque d'arrêt · 10 j" icon="thermo"
                    value={<CountUp value={Math.round(cur.event.p_shutdown * 100)} format={(n) => `${Math.round(n)} %`} />}
                    sub={calm ? `${cur.site} · rien à signaler` : `${cur.site} · ${frDate(cur.event.date)}`} dot={alert ? ALERT : undefined}
                    spark={cur.days.map((d) => d.p_over)} />
                  <Kpi delay={60} label="Économie possible" icon="bolt" accent
                    value={<CountUp value={cur.cost.savings} format={eur} />}
                    sub={`fourchette ${eur(cur.cost.savings_min)} – ${eur(cur.cost.savings_max)}`} />
                  <Kpi delay={120} label="Surcoût sans action" icon="chart"
                    value={<CountUp value={cur.cost.without} format={(n) => `+${eur(n)}`} />}
                    sub={`${exposed} MW exposés au marché`} />
                  <Kpi delay={180} label={`Eau · ${cur.river}`} icon="wave"
                    value={deg(cur.temp_now)} sub={`seuil ${cur.threshold_c} °C · pic ${deg(peak)}`} dot={peak > cur.threshold_c ? ALERT : undefined}
                    spark={[...cur.history.slice(-7).map((h) => h.temp_c), ...cur.days.map((d) => d.q50)]} />
                </div>

                {/* courbe + centrale */}
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-4">
                  <Panel delay={200} title={`Température de la ${cur.river}`} sub={`Observé 14 jours · prévision 10 jours · seuil légal ${cur.threshold_c} °C`}
                    right={<span className="hidden sm:inline text-[12px] text-muted tabular whitespace-nowrap">{runId}</span>}>
                    <TempChart s={cur} height={250} />
                  </Panel>

                  <section className="rise relative rounded-[12px] overflow-hidden bg-[#2B2D31] text-white min-h-[320px]" style={{ animationDelay: "260ms" }}>
                    <img ref={img} src="/login.jpg" alt="" aria-hidden="true" onLoad={() => setPhoto(true)}
                      className={`kenburns absolute inset-0 w-full h-full object-cover object-[62%_center] grayscale transition-opacity duration-[1200ms] ${photo ? "opacity-100" : "opacity-0"}`} />
                    <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(14,14,16,.88)_0%,rgba(14,14,16,.2)_60%,rgba(14,14,16,.35)_100%)]" />
                    <div key={cur.site} className="relative h-full p-5 flex flex-col justify-between gap-6">
                      <div className="flex items-center justify-between fade">
                        <span className="h-7 px-2.5 rounded-[8px] bg-white/10 border border-white/15 backdrop-blur-md inline-flex items-center gap-2 text-[11.5px] whitespace-nowrap">
                          <span className="relative size-1.5"><span className="absolute inset-0 rounded-full" style={{ background: alert ? ALERT : calm ? LIME : "#fff" }} />{alert && <span className="absolute inset-0 rounded-full ping" style={{ background: ALERT }} />}</span>
                          {STATUS_LABEL[cur.status]}
                        </span>
                        {!calm && <span className="text-[11.5px] text-white/70 tabular">J-{cur.event.lead_days}</span>}
                      </div>
                      <div className="flex flex-col gap-1 rise">
                        <span className="text-[12px] text-white/55">Centrale suivie</span>
                        <span className="text-[24px] font-semibold tracking-[-0.02em]">{cur.site}</span>
                        <span className="text-[13px] text-white/75 leading-snug">
                          {calm ? `La ${cur.river} reste sous ${cur.threshold_c} °C sur 10 jours.` : `Arrêt probable ${frDateLong(cur.event.date)} : la ${cur.river} dépasserait ${cur.threshold_c} °C.`}
                        </span>
                        <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-white/15">
                          <Mini label="Eau" value={deg(cur.temp_now)} />
                          <Mini label="Pic" value={deg(peak)} />
                          <Mini label="Risque" value={pct(cur.event.p_shutdown)} />
                        </div>
                      </div>
                    </div>
                  </section>
                </div>

                {/* centrales + plan */}
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4">
                  <Panel delay={300} title="Centrales surveillées" sub="Cliquez une ligne pour l'afficher" pad={false}>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] text-[12.5px] whitespace-nowrap">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-[.06em] text-muted text-left">
                            {["Centrale", "Eau", "Pic", "Arrêt", "Risque", "Statut"].map((h) => <th key={h} className="font-medium px-4 py-2.5 first:pl-5 last:pr-5">{h}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {sites.map((s) => {
                            const on = s.site === cur.site;
                            const pk = Math.max(...s.days.map((d) => d.q50));
                            return (
                              <tr key={s.site} onClick={() => setSelected(s.site)} className={`cursor-pointer border-t border-line transition-colors duration-200 ${on ? "bg-soft" : "hover:bg-[#FAFAFB]"}`}>
                                <td className="px-4 py-3 pl-5 relative">
                                  {on && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-black" />}
                                  <p className="font-medium">{s.site}</p><p className="text-[11.5px] text-muted">{s.river}</p>
                                </td>
                                <td className="px-4 py-3 tabular">{deg(s.temp_now)}</td>
                                <td className="px-4 py-3 tabular">{deg(pk)}</td>
                                <td className="px-4 py-3 tabular">{s.status === "calme" ? <span className="text-muted">—</span> : dotDate(s.event.date)}</td>
                                <td className="px-4 py-3">
                                  <span className="flex items-center gap-2.5">
                                    <span className="w-14 h-1.5 rounded-[2px] bg-soft overflow-hidden"><span className="block h-full rounded-full bar-in" style={{ width: `${s.event.p_shutdown * 100}%`, background: s.status === "alerte" ? ALERT : "#0E0E10" }} /></span>
                                    <span className="tabular w-9">{Math.round(s.event.p_shutdown * 100)}%</span>
                                  </span>
                                </td>
                                <td className="px-4 py-3 pr-5"><StatusPill status={s.status} /></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </Panel>

                  <Panel delay={360} title="Plan d'action" sub={calm ? "Aucune action nécessaire" : isValid ? `${sentTitles.size} sur ${cur.actions.length} envoyés` : "En attente de validation"} right={planHeaderActions} pad={false}>
                    {calm ? (
                      <div className="px-5 pb-6 pt-2 flex items-center gap-3 text-[13px] text-muted"><span className="size-7 rounded-full grid place-items-center text-ink" style={{ background: LIME }}><Icon name="check" size={14} stroke={2.4} /></span>Votre contrat actuel suffit.</div>
                    ) : (
                      <div className="flex flex-col">
                        {cur.actions.map((a, i) => {
                          const done = sentTitles.has(a.title);
                          return (
                            <div key={a.title} className="group border-t border-line px-5 py-3 flex items-center gap-4 hover:bg-[#FAFAFB] transition-colors">
                              <span className="text-[12px] text-muted tabular w-5">0{i + 1}</span>
                              <button onClick={() => setOpenMsg(i)} className="flex-1 min-w-0 text-left">
                                <p className="text-[13px] font-medium truncate group-hover:underline underline-offset-4">{a.title}</p>
                                <p className="text-[11.5px] text-muted truncate">{DEST[a.to]} · {addr[a.to]}</p>
                              </button>
                              <span className="hidden sm:flex items-center gap-1.5 text-[12px] w-20"><Dot done={done} ready={isValid} />{done ? "Envoyé" : isValid ? "Prêt" : "Brouillon"}</span>
                              {done
                                ? <button onClick={() => setOpenMsg(i)} className="h-8 w-[84px] rounded-[8px] text-[12px] border border-line hover:border-ink transition-colors">Voir</button>
                                : <button onClick={() => trySend(i)} className={`h-8 w-[84px] rounded-[8px] text-[12px] font-medium transition-all active:scale-[.97] ${isValid ? "bg-black text-white hover:bg-[#26272B]" : "bg-soft text-faint"}`}>Envoyer</button>}
                            </div>
                          );
                        })}
                        <div className="border-t border-line px-5 py-3 flex items-center gap-4 text-[12px] text-muted">
                          <span className="flex-1">Coût avec le plan</span>
                          <span className="w-40 h-1.5 rounded-[2px] bg-soft overflow-hidden flex"><span className="h-full bg-black" style={{ width: `${withShare}%` }} /><span className="h-full" style={{ width: `${100 - withShare}%`, background: LIME }} /></span>
                          <span className="tabular text-ink">+{eur(cur.cost.with)}</span>
                        </div>
                      </div>
                    )}
                  </Panel>
                </div>
              </>
            )}

            {/* ======================== PLAN D'ACTION ======================== */}
            {view === "plan" && (
              <>
                <div className="rise flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] text-muted">{cur.site} · {calm ? "aucune action" : `${cur.actions.length} messages · rien ne part sans validation · envoi en bac à sable`}</p>
                  {planHeaderActions}
                </div>
                {calm ? (
                  <Panel title="Aucune action nécessaire" sub={`La ${cur.river} reste sous le seuil. Votre contrat actuel suffit.`}><span /></Panel>
                ) : (
                  <div key={cur.site} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {cur.actions.map((a, i) => {
                      const done = sentTitles.has(a.title);
                      return (
                        <article key={a.title} className="rise card rounded-[12px] p-5 flex flex-col gap-4 min-h-[280px] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-pop" style={{ animationDelay: `${i * 70}ms` }}>
                          <div className="flex items-center justify-between text-[12px] text-muted"><span className="tabular">Action 0{i + 1}</span><span>{DEST[a.to]}</span></div>
                          <h3 className="text-[18px] font-semibold tracking-[-0.01em]">{a.title}</h3>
                          <p className="text-[13px] text-muted leading-relaxed flex-1 line-clamp-5">{drafts[`${cur.site}-${i}`] ?? a.text}</p>
                          <div className="flex items-center gap-2 pt-3 border-t border-line">
                            <span className="flex items-center gap-1.5 text-[12px] mr-auto"><Dot done={done} ready={isValid} />{done ? "Envoyé" : isValid ? "Prêt" : "Brouillon"}</span>
                            <button onClick={() => setOpenMsg(i)} className="h-8 px-3 rounded-[8px] text-[12px] border border-line hover:border-ink transition-colors">{done ? "Voir" : "Modifier"}</button>
                            {!done && <button onClick={() => trySend(i)} className={`h-8 px-3.5 rounded-[8px] text-[12px] font-medium transition-all active:scale-[.97] ${isValid ? "bg-black text-white hover:bg-[#26272B]" : "bg-soft text-faint"}`}>Envoyer</button>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Kpi delay={240} label="Sans rien faire" icon="chart" value={`+${eur(cur.cost.without)}`} sub="surcoût attendu" />
                  <Kpi delay={300} label="Avec le plan" icon="check" value={`+${eur(cur.cost.with)}`} sub="surcoût restant" />
                  <Kpi delay={360} label="Économie" icon="bolt" accent value={eur(cur.cost.savings)} sub={`${eur(cur.cost.savings_min)} – ${eur(cur.cost.savings_max)}`} />
                </div>
              </>
            )}

            {/* ======================== HISTORIQUE ======================== */}
            {view === "history" && (
              <Panel title="Journal des décisions et envois" sub="Chaque décision est enregistrée et sert à évaluer Amont" pad={false}>
                {activity.length === 0 ? (
                  <div className="px-5 pb-10 pt-6 flex flex-col items-center gap-3 text-center">
                    <span className="size-10 rounded-full bg-soft grid place-items-center"><Icon name="inbox" /></span>
                    <p className="text-[13px] text-muted">Aucune décision pour l&apos;instant.</p>
                    <Btn kind="black" size="sm" onClick={() => setView("plan")} >Ouvrir le plan d&apos;action</Btn>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-[12.5px] whitespace-nowrap">
                      <thead><tr className="text-[11px] uppercase tracking-[.06em] text-muted text-left">{["Heure", "Événement", "Centrale", "Détail", "Destinataire"].map((h) => <th key={h} className="font-medium px-4 py-2.5 first:pl-5">{h}</th>)}</tr></thead>
                      <tbody>
                        {activity.map((a) => (
                          <tr key={a.id} className="fade border-t border-line">
                            <td className="px-4 py-3 pl-5 tabular text-muted">{a.at}</td>
                            <td className="px-4 py-3"><span className="flex items-center gap-2"><span className="size-1.5 rounded-full" style={{ background: a.ok ? LIME : "#B5B8BE" }} />{a.kind}</span></td>
                            <td className="px-4 py-3 font-medium">{a.site}</td>
                            <td className="px-4 py-3">{a.text}</td>
                            <td className="px-4 py-3 text-muted">{a.sub || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            )}
          </div>
        </main>

        {/* barre d'état */}
        <footer className="no-print h-9 shrink-0 bg-white border-t border-line px-4 md:px-6 flex items-center gap-5 text-[11.5px] text-muted">
          <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full" style={{ background: steps !== null ? "#B5B8BE" : LIME }} />{steps !== null ? "Analyse en cours…" : `Dernière analyse ${lastRun}`}</span>
          <span className="hidden md:inline tabular">{runId}</span>
          <span className="hidden md:inline">{cur.sources}</span>
          <a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="ml-auto hover:text-ink transition-colors">Trace Langfuse ↗ · {String(cur.latency_s).replace(".", ",")} s</a>
        </footer>
      </div>

      {/* ================= MESSAGE ================= */}
      {openMsg !== null && cur.actions[openMsg] && (
        <MessageModal a={cur.actions[openMsg]} i={openMsg} to={addr[cur.actions[openMsg].to]}
          text={drafts[`${cur.site}-${openMsg}`] ?? cur.actions[openMsg].text} sent={sentTitles.has(cur.actions[openMsg].title)} valid={isValid}
          onText={(t) => setDrafts((d) => ({ ...d, [`${cur.site}-${openMsg}`]: t }))}
          onSend={() => { send(openMsg); setOpenMsg(null); }} onValidate={validate} onClose={() => setOpenMsg(null)} />
      )}

      {/* ================= ANALYSE ================= */}
      {steps !== null && (
        <div className="pop fixed right-5 top-[76px] z-50 w-[320px] rounded-[12px] bg-black text-white p-5 flex flex-col gap-3 shadow-pop" role="status">
          <span className="text-[13.5px] font-semibold">Analyse en cours</span>
          {cur.agents.map((a, i) => {
            const done = i < steps, active = i === steps;
            return (
              <div key={a.name} className={`flex items-center gap-3 transition-opacity duration-300 ${done || active ? "opacity-100" : "opacity-30"}`}>
                <span className="size-5 rounded-full grid place-items-center shrink-0 text-black transition-colors duration-300" style={{ background: done ? LIME : "rgba(255,255,255,.12)" }}>
                  {done ? <Icon name="check" size={12} stroke={2.6} /> : active ? <Icon name="refresh" size={11} className="spin text-white" /> : null}
                </span>
                <div className="min-w-0"><p className="text-[13px]">{a.name}</p><p className="text-[11.5px] text-white/50 truncate">{a.message}</p></div>
              </div>
            );
          })}
        </div>
      )}

      {/* ================= ACTIONS RAPIDES ================= */}
      {palette && <Palette onClose={() => setPalette(false)} commands={commands} />}

      {/* ================= TOAST ================= */}
      {toast && (
        <div className="slidein fixed bottom-12 right-5 z-50 max-w-[min(440px,calc(100vw-32px))] bg-black text-white rounded-[12px] pl-4 pr-2 py-2 flex items-center gap-3 shadow-pop" role="status">
          <span className="size-2 rounded-full shrink-0" style={{ background: LIME }} />
          <span className="text-[13px] leading-snug">{toast}</span>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="size-7 rounded-[8px] grid place-items-center hover:bg-white/10 shrink-0"><Icon name="x" size={13} /></button>
        </div>
      )}
    </div>
  );
}

/* ================= éléments ================= */
function PlantSwitch({ sites, idx, onPick }: { sites: Site[]; idx: number; onPick: (s: string) => void }) {
  return (
    <div className="relative inline-grid p-[3px] rounded-[9px] bg-soft border border-line" style={{ gridTemplateColumns: `repeat(${sites.length}, minmax(112px, 1fr))` }} role="tablist" aria-label="Centrale">
      <span className="absolute top-[3px] bottom-[3px] left-[3px] rounded-[6px] bg-white border border-line shadow-soft transition-transform duration-300 ease-out"
        style={{ width: `calc((100% - 6px) / ${sites.length})`, transform: `translateX(${idx * 100}%)` }} />
      {sites.map((s, i) => (
        <button key={s.site} role="tab" aria-selected={i === idx} onClick={() => onPick(s.site)}
          className={`relative z-10 h-8 px-3 rounded-[6px] text-[12.5px] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors duration-300 ${i === idx ? "text-ink font-medium" : "text-muted hover:text-ink"}`}>
          {s.status === "alerte" && <span className="size-1.5 rounded-full" style={{ background: ALERT }} />}
          {s.site.replace("-sur-Seine", "")}
          <span className="tabular text-[11.5px] text-muted font-normal">{Math.round(s.event.p_shutdown * 100)}%</span>
        </button>
      ))}
    </div>
  );
}

function Panel({ title, sub, right, children, pad = true, delay = 0 }: { title: string; sub?: string; right?: ReactNode; children: ReactNode; pad?: boolean; delay?: number }) {
  return (
    <section className="rise card rounded-[12px] flex flex-col min-w-0" style={{ animationDelay: `${delay}ms` }}>
      <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="text-[14px] font-semibold">{title}</h2>{sub && <p className="text-[12px] text-muted mt-0.5">{sub}</p>}</div>
        {right}
      </div>
      <div className={pad ? "px-5 pb-5" : ""}>{children}</div>
    </section>
  );
}

function Kpi({ label, value, sub, icon, accent = false, dot, spark, delay = 0 }: { label: string; value: ReactNode; sub: string; icon: IconName; accent?: boolean; dot?: string; spark?: number[]; delay?: number }) {
  return (
    <div className="rise card rounded-[12px] p-5 flex flex-col gap-3 min-w-0 relative overflow-hidden transition-shadow duration-300 hover:shadow-pop" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-muted truncate">{label}</span>
        <span className="size-7 rounded-[8px] grid place-items-center shrink-0" style={accent ? { background: LIME } : { background: "#F2F3F5" }}><Icon name={icon} size={14} /></span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className="text-[30px] font-semibold tracking-[-0.035em] leading-none tabular flex items-center gap-2.5">
          {dot && <span className="relative size-2 shrink-0"><span className="absolute inset-0 rounded-full" style={{ background: dot }} /><span className="absolute inset-0 rounded-full ping" style={{ background: dot }} /></span>}
          {value}
        </span>
        {spark && <Spark data={spark} />}
      </div>
      <span className="text-[12px] text-muted truncate">{sub}</span>
    </div>
  );
}

function Spark({ data }: { data: number[] }) {
  const W = 84, H = 30;
  const lo = Math.min(...data), hi = Math.max(...data);
  const p = data.map((v, i) => `${i ? "L" : "M"}${((i / (data.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - lo) / (hi - lo || 1)) * (H - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="shrink-0 hidden sm:block" aria-hidden="true">
      <path d={p} fill="none" stroke="#0E0E10" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="chart-draw" />
    </svg>
  );
}

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div><p className="text-[11px] text-white/50">{label}</p><p className="text-[14px] font-medium tabular">{value}</p></div>
);
const Dot = ({ done, ready }: { done: boolean; ready: boolean }) => (
  <span className={`size-1.5 rounded-full transition-colors duration-300 ${done ? "" : ready ? "bg-black" : "bg-line2"}`} style={done ? { background: LIME } : undefined} />
);
const StatusPill = ({ status }: { status: Site["status"] }) => (
  <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-[6px] text-[11.5px] whitespace-nowrap ${status === "alerte" ? "bg-black text-white" : status === "incertain" ? "border border-ink text-ink" : "bg-soft text-muted"}`}>
    {status === "alerte" && <span className="size-1.5 rounded-full" style={{ background: ALERT }} />}{STATUS_LABEL[status]}
  </span>
);

function MessageModal({ a, i, to, text, sent, valid, onText, onSend, onValidate, onClose }: {
  a: Action; i: number; to: string; text: string; sent: boolean; valid: boolean;
  onText: (t: string) => void; onSend: () => void; onValidate: () => void; onClose: () => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={a.title}>
      <button className="fade absolute inset-0 bg-black/40 backdrop-blur-sm cursor-default" onClick={onClose} aria-label="Fermer" />
      <div className="pop relative w-full max-w-[520px] bg-white rounded-[12px] p-6 flex flex-col gap-4 shadow-pop">
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-[12px] text-muted tabular">Action 0{i + 1} · {DEST[a.to]}</p><h3 className="text-[19px] font-semibold tracking-[-0.01em] mt-1">{a.title}</h3></div>
          <button onClick={onClose} aria-label="Fermer" className="size-8 rounded-full border border-line grid place-items-center hover:border-ink transition-colors"><Icon name="x" size={13} /></button>
        </div>
        <div className="h-10 px-3.5 rounded-[8px] bg-soft flex items-center gap-3 text-[12.5px]"><span className="text-muted">À</span><span className="truncate">{to}</span></div>
        <textarea value={text} onChange={(e) => onText(e.target.value)} readOnly={sent} rows={6} aria-label="Message"
          className="w-full rounded-[12px] border border-line p-3.5 text-[13.5px] leading-relaxed outline-none focus:border-ink focus:ring-4 focus:ring-black/[.04] transition-all resize-none read-only:bg-soft read-only:text-ink2" />
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-muted mr-auto">{sent ? "Déjà envoyé (bac à sable)" : "Modifiable avant envoi"}</span>
          <button onClick={onClose} className="h-9 px-4 rounded-[8px] text-[12.5px] hover:bg-soft transition-colors">Fermer</button>
          {!sent && (valid
            ? <Btn kind="black" size="sm" icon="send" onClick={onSend} className="rounded-[8px] !h-9">Envoyer</Btn>
            : <Btn kind="black" size="sm" icon="check" onClick={onValidate} className="rounded-[8px] !h-9">Valider le plan</Btn>)}
        </div>
      </div>
    </div>
  );
}
