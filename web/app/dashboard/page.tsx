"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import EnergyMap from "@/components/EnergyMap";
import Agent, { Spotlight, type Step } from "@/components/Agent";
import { CountUp, Icon, LogoMark, Menu } from "@/components/kit";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site } from "@/lib/types";
import { deg, dotDate, eur, frDate, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

const LIME = "#C6F25B";
const ALERT = "#FF5A1F";
const DEST: Record<Action["to"], string> = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" };
const SUGGEST = ["Pourquoi ce risque ?", "Et si je ne fais rien ?", "Quand exactement ?", "Que font les actions ?", "C'est fiable ?"];
const BOOT = ["Connexion aux mesures des fleuves", "Récupération de la météo", "Prévision à 10 jours", "Calcul de votre exposition", "Construction de votre réseau"];

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [date, setDate] = useState("2026-07-08");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState("");
  const [day, setDay] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [stopAt, setStopAt] = useState(9);
  const [intro, setIntro] = useState(false);
  const [boot, setBoot] = useState(0);
  const [live, setLive] = useState(false);
  const [build, setBuild] = useState(0);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState(false);
  const [alertBox, setAlertBox] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentRun, setAgentRun] = useState(0);
  const [zone, setZone] = useState<string | null>(null);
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
    getRun(date, client).then((r) => { if (ok) { setRun(r); setError(""); } }).catch((e) => setError(String(e)));
    return () => { ok = false; };
  }, [date, client]);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === focus) ?? sites[0];
  const target = sites[0] ? Math.max(0, sites[0].days.findIndex((d) => d.date === sites[0].event.date)) : 0;

  /* ---------- séquence d'ouverture ---------- */
  useEffect(() => {
    if (!run) return;
    timers.current.forEach(clearTimeout); timers.current = [];
    const T = (ms: number, f: () => void) => timers.current.push(setTimeout(f, ms));
    setLive(false); setBoot(0); setDay(0); setPlaying(false); setIntro(false); setAlertBox(false); setAgentOpen(false); setZone(null);
    BOOT.forEach((_, i) => T(260 + i * 300, () => setBoot(i + 1)));
    T(260 + BOOT.length * 300 + 200, () => setLive(true));
    T(260 + BOOT.length * 300 + 2000, () => { setIntro(true); setStopAt(-1); setPlaying(true); });
    return () => timers.current.forEach(clearTimeout);
  }, [run, build]);

  /* ---------- lecture de la timeline ---------- */
  useEffect(() => {
    if (!playing) return;
    const goal = stopAt < 0 ? (sites[0]?.status === "calme" ? 9 : target) : stopAt;
    if (day >= goal) {
      setPlaying(false);
      if (intro) { setIntro(false); setAgentOpen(true); setAgentRun((k) => k + 1); }
      return;
    }
    const t = setTimeout(() => setDay((x) => x + 1), 520);
    return () => clearTimeout(t);
  }, [playing, day, stopAt, intro, target, sites]);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setHistory(false); setOpenMsg(null); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  if (!client || !session || !cur) {
    return <div className="h-screen grid place-items-center bg-white"><span className="flex items-center gap-3 text-muted"><Icon name="refresh" className="spin" />{error || "Chargement…"}</span></div>;
  }

  /* ---------- dérivés ---------- */
  const d = cur.days[day];
  const pDay = d?.p_over ?? 0;
  const maxDay = Math.max(...sites.map((s) => s.days[day]?.p_over ?? 0));
  const price = Math.round(client.contract_price + 120 * maxDay);
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const calm = cur.status === "calme";
  const decided = decisions.find((x) => x.site === cur.site);
  const sentHere = outbox.filter((o) => o.site === cur.site);
  const titleTo = Object.fromEntries(sites.flatMap((x) => x.actions.map((a) => [a.title, a.to] as const)));
  const sentTo = new Set(outbox.map((o) => titleTo[o.title]).filter(Boolean) as Action["to"][]);
  const key = (i: number) => `${cur.site}-${i}`;
  const isOn = (i: number) => checked[key(i)] !== false;
  const nOn = cur.actions.filter((_, i) => isOn(i)).length;
  const addr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };
  const withShare = cur.cost.without ? Math.min(100, (cur.cost.with / cur.cost.without) * 100) : 100;
  const evIdx = Math.max(0, cur.days.findIndex((x) => x.date === cur.event.date));

  const approve = () => {
    if (!nOn || sending || calm) return;
    setSending(true); setAlertBox(false);
    setTimeout(() => {
      const dec: Decision = { site: cur.site, action: "validé", at: now() };
      setDecisions((p) => [dec, ...p]); saveDecision(dec);
      const items: OutboxItem[] = cur.actions.flatMap((a, i) => isOn(i)
        ? [{ id: `${cur.site}-${i}-${Date.now()}`, site: cur.site, title: a.title, to: `${DEST[a.to]} · ${addr[a.to]}`, text: drafts[key(i)] ?? a.text, status: "Envoyé" as const, at: now() }] : []);
      setOutbox((p) => [...items, ...p]); items.forEach(saveOutbox);
      setSending(false);
      setToast(`${items.length} message${items.length > 1 ? "s" : ""} envoyé${items.length > 1 ? "s" : ""} · suivez-les sur la carte`);
    }, 800);
  };
  const decline = (reason: string) => {
    const dec: Decision = { site: cur.site, action: "refusé", reason, at: now() };
    setDecisions((p) => [dec, ...p]); saveDecision(dec); setAlertBox(false);
    setToast("Noté. Amont vous préviendra si le risque augmente.");
  };
  const replay = () => { setBuild((b) => b + 1); };
  const pickDay = (i: number) => { setPlaying(false); setIntro(false); setDay(i); };
  /* ---------- agent ---------- */
  const top = sites[0];
  const topEv = Math.max(0, top.days.findIndex((x) => x.date === top.event.date));
  const topPeak = Math.max(...top.days.map((x) => x.q50));
  const peakPrice = Math.round(client.contract_price + 120 * Math.max(...top.days.map((x) => x.p_over)));
  const others = sites.slice(1);
  const goTop = (i = topEv) => () => { setFocus(top.site); setPlaying(false); setIntro(false); setDay(i); };
  const tour: Step[] = top.status === "calme" ? [
    { text: `Bonne nouvelle : aucune des ${sites.length} centrales que je surveille pour ${client.name} ne risque de s'arrêter dans les 10 prochains jours.`, zone: "map" },
    { text: `Le prix de l'électricité devrait rester proche de votre contrat (${client.contract_price} €/MWh). Vous n'avez rien à faire, je vous préviens si ça change.`, zone: "price" },
  ] : [
    { text: `Bonjour. Je surveille ${sites.length} centrales pour ${client.name}. Une seule demande votre attention cette semaine : regardez ${frDateLong(top.event.date)}.`, zone: `day-${topEv}`, enter: goTop() },
    { text: `Une vague de chaleur arrive. La ${top.river} va passer de ${deg(top.temp_now)} aujourd'hui à ${deg(topPeak)}. Au-dessus de ${top.threshold_c} °C, la loi oblige la centrale à baisser sa production pour ne pas réchauffer le fleuve.`, zone: "water", enter: goTop() },
    { text: `Conséquence : ${pct(top.event.p_shutdown)} de chances que la centrale de ${top.site} s'arrête ce jour-là. C'est elle qui est en orange sur votre réseau.`, zone: `plant-${top.site}`, enter: goTop() },
    { text: `Quand une centrale s'arrête, le prix de l'électricité monte pour tout le monde. Sur le marché, on passerait de ${client.contract_price} € à environ ${peakPrice} € le MWh. Vos ${exposed} MW qui ne sont pas à prix fixe paieraient ce prix.`, zone: "price", enter: goTop() },
    { text: `Si vous ne faites rien, cela vous coûterait environ +${eur(top.cost.without)} cette semaine. Avec le plan, ce serait +${eur(top.cost.with)} : vous économisez ${eur(top.cost.savings)}.`, zone: "cost", enter: goTop() },
    { text: `J'ai préparé ${top.actions.length} actions : ${top.actions.map((a) => a.title.toLowerCase()).join(", ")}. Les messages sont prêts, rien ne part sans votre accord.`, zone: "plan", enter: goTop() },
  ];
  const answer = (raw: string): Step => {
    const q = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const has = (...w: string[]) => w.some((x) => q.includes(x));
    if (has("fiable", "confiance", "precis", "sur ?", "erreur")) return { text: `Rejoué sur l'été 2026, j'aurais vu venir 3 arrêts sur 4, en moyenne 4 jours avant l'annonce officielle. La prévision donne une fourchette : ici, la ${top.river} serait entre ${deg(top.days[topEv].q10)} et ${deg(top.days[topEv].q90)} le jour du risque.`, zone: "timeline" };
    if (has("rien", "ne fais", "attend", "ignore")) return { text: `Sans rien faire, vous paieriez environ +${eur(top.cost.without)} de surcoût, à cause des ${exposed} MW achetés au prix du marché pendant le pic.`, zone: "cost", enter: goTop() };
    if (has("action", "plan", "faire", "bloquer", "decaler", "effacement")) return { text: top.actions.length ? top.actions.map((a, i) => `${i + 1}. ${a.title} : ${a.type === "clic" ? `vous fixez dès maintenant le prix d'une partie de votre consommation chez ${client.supplier}.` : a.type === "decalage" ? "vos calculs non urgents tournent après le pic, quand l'électricité est moins chère." : "votre agrégateur vend votre baisse de consommation, vous êtes payé pour ça."}`).join(" ") : "Aucune action n'est nécessaire en ce moment.", zone: "plan" };
    if (has("prix", "marche", "cher", "euro", "€")) return { text: `Le prix monterait jusqu'à environ ${peakPrice} €/MWh au moment du pic, contre ${client.contract_price} € dans votre contrat. ${client.covered_pct} % de votre consommation est protégée, le reste (${exposed} MW) est exposé.`, zone: "market", enter: goTop() };
    if (has("quand", "jour", "date")) return { text: `Le jour le plus risqué est ${frDateLong(top.event.date)}, dans ${top.event.lead_days} jours, avec ${pct(top.event.p_shutdown)} de risque d'arrêt pour ${top.site}.`, zone: `day-${topEv}`, enter: goTop() };
    if (has("autre", "bugey", "nogent", "chooz", "golfech", "centrale")) return { text: `${top.site} est la seule centrale à risque. ${others.map((o) => `${o.site.replace("-sur-Seine", "")} : ${pct(o.event.p_shutdown)}`).join(", ")}. Rien à faire pour elles.`, zone: "map" };
    if (has("pourquoi", "risque", "chaleur", "canicule", "temperature", "eau", "fleuve")) return { text: `La ${top.river} refroidit la centrale de ${top.site}. Avec la chaleur, elle passerait de ${deg(top.temp_now)} à ${deg(topPeak)}. Au-delà de ${top.threshold_c} °C, la centrale doit réduire sa production : c'est ce qui crée le risque.`, zone: "water", enter: goTop() };
    return { text: "Je peux vous expliquer le risque, le jour le plus critique, l'impact sur le prix, ce que ça vous coûte ou ce que fait chaque action. Que voulez-vous savoir ?" };
  };


  return (
    <div className="h-screen flex flex-col bg-[#F4F4F5] text-ink overflow-hidden">
      {/* ================= BARRE ================= */}
      <header className="no-print h-14 shrink-0 bg-white border-b border-line px-4 md:px-5 flex items-center gap-3">
        <LogoMark size={20} /><span className="text-[15px] font-semibold tracking-[-0.01em]">Amont</span>
        <span className="hidden sm:block w-px h-5 bg-line mx-1.5" />
        <span className="hidden sm:block text-[13px] text-ink2">{client.name}</span>

        <div className="hidden md:flex mx-auto items-center gap-2.5 h-9 px-3.5 rounded-[8px] bg-soft text-[12.5px]">
          <span className="relative size-2"><span className="absolute inset-0 rounded-full" style={{ background: playing ? ALERT : LIME }} />{playing && <span className="absolute inset-0 rounded-full ping" style={{ background: ALERT }} />}</span>
          <span className="text-muted">{isLive() ? "Live" : "Simulation"}</span>
          <span className="font-medium tabular">J+{day + 1} · {frDate(cur.days[day]?.date ?? date)}</span>
        </div>

        <div className="ml-auto md:ml-0 flex items-center gap-2">
          <label className="hidden lg:flex h-9 px-3 rounded-[8px] border border-line items-center gap-2 text-[12.5px]" title="Date de départ">
            <Icon name="clock" size={14} className="text-muted" />
            <input type="date" value={date} min="2026-06-01" max="2026-09-20" aria-label="Date"
              onChange={(e) => { setDate(e.target.value); setDecisions([]); setOutbox([]); setFocus(""); }} className="bg-transparent outline-none tabular" />
          </label>
          <button onClick={() => { setAgentOpen(true); setAgentRun((k) => k + 1); }} className="h-9 px-3 rounded-[8px] bg-black text-white text-[12.5px] font-medium inline-flex items-center gap-2 hover:bg-[#26272B] transition-colors">
            <LogoMark size={12} /><span className="hidden sm:inline">Agent</span>
          </button>
          <button onClick={replay} className="h-9 px-3 rounded-[8px] border border-line text-[12.5px] inline-flex items-center gap-2 hover:border-line2 transition-colors">
            <Icon name="refresh" size={14} /><span className="hidden sm:inline">Rejouer</span>
          </button>
          <button onClick={() => setHistory(true)} className="h-9 px-3 rounded-[8px] border border-line text-[12.5px] inline-flex items-center gap-2 hover:border-line2 transition-colors">
            <Icon name="history" size={14} /><span className="hidden sm:inline">Historique</span>
            {decisions.length > 0 && <span className="min-w-5 h-5 px-1 rounded-[6px] bg-soft text-[11px] grid place-items-center tabular">{decisions.length}</span>}
          </button>
          <Menu align="right" width={240}
            header={<div className="px-2.5 pt-1.5 pb-2.5 border-b border-line mb-1"><p className="text-[13px] font-medium truncate">{session.email}</p><p className="text-[12px] text-muted">{client.name} · {client.mw} MW</p></div>}
            items={[
              { label: "Mon site et mes contacts", icon: "settings", onClick: () => router.push("/onboarding") },
              { label: "Imprimer", icon: "printer", onClick: () => window.print() },
              { label: "Se déconnecter", icon: "logout", onClick: () => { signOut(); router.push("/"); }, danger: true },
            ]}
            trigger={(o, t) => <button onClick={t} aria-label="Compte" aria-expanded={o} className="size-9 rounded-full bg-soft text-[11px] font-semibold grid place-items-center hover:bg-[#E9EAED] transition-colors">{initials(session.email)}</button>} />
        </div>
      </header>

      {/* ================= CORPS ================= */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
        {live && (
          <div key={build} className="lg:h-full p-3 md:p-4 grid gap-3 md:gap-4 grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)_auto]">
            {/* ---------- gauche : indicateurs ---------- */}
            <aside className="flex flex-col gap-3 md:gap-4 min-h-0 order-2 lg:order-none">
              <Card zone="risk" cls="in-l" delay={1.6} title={`Risque d'arrêt · ${cur.site.replace("-sur-Seine", "")}`} icon="thermo">
                <div className="flex items-center gap-2.5">
                  {pDay >= 0.6 && <span className="relative size-2.5"><span className="absolute inset-0 rounded-full" style={{ background: ALERT }} /><span className="absolute inset-0 rounded-full ping" style={{ background: ALERT }} /></span>}
                  <span className="text-[38px] font-semibold tracking-[-0.04em] leading-none tabular" style={{ color: pDay >= 0.6 ? ALERT : undefined, transition: "color .4s" }}>{Math.round(pDay * 100)} %</span>
                </div>
                <p className="text-[12px] text-muted">{calm ? "rien à signaler sur 10 jours" : `pic ${pct(cur.event.p_shutdown)} le ${dotDate(cur.event.date)}`}</p>
                <div className="flex items-end gap-1 h-9 mt-1">
                  {cur.days.map((x, i) => (
                    <button key={x.date} onClick={() => pickDay(i)} aria-label={`Jour ${i + 1}`} className="flex-1 h-full flex items-end">
                      <span className="w-full rounded-[2px] transition-all duration-300" style={{ height: `${Math.max(8, x.p_over * 100)}%`, background: i === day ? INK_OR(x.p_over) : x.p_over >= 0.6 ? "#FFC3A8" : "#E1E2E5" }} />
                    </button>
                  ))}
                </div>
              </Card>
              <Card zone="water" cls="in-l" delay={1.75} title={`Eau · ${cur.river}`} icon="wave">
                <span className="text-[38px] font-semibold tracking-[-0.04em] leading-none tabular">{deg(d?.q50 ?? cur.temp_now)}</span>
                <p className="text-[12px] text-muted">seuil légal {cur.threshold_c} °C · aujourd&apos;hui {deg(cur.temp_now)}</p>
                <Gauge v={d?.q50 ?? cur.temp_now} min={cur.threshold_c - 4} max={cur.threshold_c + 1.5} mark={cur.threshold_c} />
              </Card>
              <Card zone="price" cls="in-l" delay={1.9} title="Prix de l'électricité" icon="bolt">
                <span className="text-[38px] font-semibold tracking-[-0.04em] leading-none tabular" style={{ color: price > client.contract_price + 30 ? ALERT : undefined, transition: "color .4s" }}>
                  <CountUp value={price} format={(n) => `${Math.round(n)} €`} />
                </span>
                <p className="text-[12px] text-muted">par MWh sur le marché · votre contrat {client.contract_price} €</p>
                <div className="flex justify-between text-[11.5px] mt-1"><span className="text-muted">Exposé au marché</span><span className="tabular font-medium">{exposed} / {client.mw} MW</span></div>
                <div className="h-1.5 rounded-[2px] bg-soft overflow-hidden"><span className="block h-full bar-in" style={{ width: `${(exposed / client.mw) * 100}%`, background: ALERT }} /></div>
              </Card>
            </aside>

            {/* ---------- centre : carte ---------- */}
            <section data-zone="map" className="in-u card relative overflow-hidden min-h-[420px] order-1 lg:order-none flex flex-col" style={{ animationDelay: ".05s" }}>
              <div className="absolute left-4 top-3.5 right-4 flex flex-wrap items-center justify-between gap-2 z-10 pointer-events-none">
                <div>
                  <h1 className="text-[14px] font-semibold">Réseau énergétique de {client.name}</h1>
                  <p className="text-[11.5px] text-muted">D&apos;où vient votre électricité, et ce qui peut faire monter son prix</p>
                </div>
                <div className="hidden xl:flex items-center gap-3 text-[11px] text-muted">
                  <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-black" />flux</span>
                  <span className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: ALERT }} />risque</span>
                  <span className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: LIME }} />action envoyée</span>
                </div>
              </div>
              <div className="flex-1 min-h-0 pt-10">
                <EnergyMap sites={sites} day={day} focus={cur.site} onFocus={(s) => setFocus(s)} client={client} sent={sentTo} price={price} build={build} />
              </div>

            </section>

            {/* ---------- droite : coût + plan ---------- */}
            <aside className="flex flex-col gap-3 md:gap-4 min-h-0 order-3 lg:order-none">
              <Card zone="cost" cls="in-r" delay={2.05} title="Coût de la semaine" icon="chart">
                {calm ? (
                  <p className="text-[13px] text-muted">Aucun surcoût attendu à cause de {cur.site}.</p>
                ) : (
                  <>
                    <div className="flex items-end justify-between gap-3">
                      <div><p className="text-[11.5px] text-muted">Vous économisez</p><p className="text-[34px] font-semibold tracking-[-0.04em] leading-none tabular mt-1"><CountUp value={cur.cost.savings} format={eur} /></p></div>
                      <span className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium tabular inline-flex items-center" style={{ background: LIME }}>avec le plan</span>
                    </div>
                    <div className="h-2 rounded-[2px] bg-soft overflow-hidden flex mt-1 bar-in" style={{ animationDelay: ".9s" }}>
                      <span className="h-full bg-black" style={{ width: `${withShare}%` }} /><span className="h-full" style={{ width: `${100 - withShare}%`, background: LIME }} />
                    </div>
                    <div className="flex justify-between text-[12px]"><span className="text-muted">Sans rien faire</span><span className="tabular">+{eur(cur.cost.without)}</span></div>
                    <div className="flex justify-between text-[12px]"><span className="text-muted">Avec le plan</span><span className="tabular">+{eur(cur.cost.with)}</span></div>
                  </>
                )}
              </Card>

              <Card zone="plan" cls="in-r flex-1 min-h-0" delay={2.2} title="Plan d'action" icon="send" right={!calm && !decided ? <span className="text-[11.5px] text-muted">prêt</span> : undefined}>
                {calm ? (
                  <p className="text-[13px] text-muted">Rien à faire pour {cur.site}. Votre contrat suffit.</p>
                ) : decided ? (
                  <div className="flex flex-col gap-1 fade">
                    <div className="flex items-center gap-2.5 mb-2">
                      <span className="size-8 rounded-full grid place-items-center" style={{ background: decided.action === "validé" ? LIME : "#F2F3F5" }}><Icon name={decided.action === "validé" ? "check" : "x"} size={15} stroke={2.2} /></span>
                      <div><p className="text-[14px] font-semibold">{decided.action === "validé" ? "Plan envoyé" : "Aucune action"}</p><p className="text-[11.5px] text-muted">{decided.action === "validé" ? `${sentHere.length} message${sentHere.length > 1 ? "s" : ""} à ${decided.at}` : decided.reason}</p></div>
                    </div>
                    {sentHere.map((o) => (
                      <div key={o.id} className="flex items-center gap-2 py-2 border-t border-line text-[12.5px]"><Icon name="check" size={13} className="text-[#4C9A2A]" /><span className="flex-1 truncate">{o.title}</span><span className="text-muted text-[11.5px]">{o.to.split(" · ")[0]}</span></div>
                    ))}
                    {decided.action === "refusé" && <button onClick={() => setDecisions((p) => p.filter((x) => x !== decided))} className="self-start mt-2 h-8 px-3 rounded-[8px] border border-line text-[12px] hover:border-ink transition-colors">Revoir le plan</button>}
                  </div>
                ) : (
                  <div className="flex flex-col min-h-0">
                    <div className="flex flex-col">
                      {cur.actions.map((a, i) => {
                        const on = isOn(i);
                        return (
                          <div key={a.title} className="flex items-center gap-3 py-2.5 border-t border-line first:border-t-0">
                            <button role="checkbox" aria-checked={on} aria-label={a.title} onClick={() => setChecked((c) => ({ ...c, [key(i)]: !on }))}
                              className={`size-[18px] rounded-[5px] border grid place-items-center shrink-0 transition-all duration-150 ${on ? "bg-black border-black text-white" : "bg-white border-line2 hover:border-ink"}`}>
                              {on && <Icon name="check" size={11} stroke={2.8} />}
                            </button>
                            <div className={`flex-1 min-w-0 transition-opacity ${on ? "" : "opacity-45"}`}>
                              <p className="text-[13px] font-medium truncate">{a.title}</p>
                              <p className="text-[11.5px] text-muted truncate">{DEST[a.to]}</p>
                            </div>
                            <button onClick={() => setOpenMsg(i)} className="h-7 px-2 rounded-[6px] text-[11.5px] text-ink2 hover:bg-soft transition-colors">Lire</button>
                          </div>
                        );
                      })}
                    </div>
                    <button onClick={approve} disabled={!nOn || sending}
                      className="mt-3 h-10 rounded-[8px] bg-black text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 hover:bg-[#26272B] active:scale-[.98] transition-all disabled:opacity-40">
                      {sending ? <><Icon name="refresh" size={14} className="spin" />Envoi…</> : <>Valider et envoyer {nOn}<Icon name="arrowright" size={14} /></>}
                    </button>
                    <Menu align="left" width={250} items={["Je suis déjà couvert", "C'est trop cher", "Je ne crois pas à la prévision"].map((r) => ({ label: r, onClick: () => decline(r) }))}
                      trigger={(o, t) => <button onClick={t} aria-expanded={o} className="mt-1 w-full h-8 rounded-[8px] text-[12px] text-muted hover:text-ink hover:bg-soft transition-colors">Ne rien faire</button>} />
                  </div>
                )}
              </Card>
            </aside>

            {/* ---------- bas : timeline ---------- */}
            <section data-zone="timeline" className="in-u card lg:col-span-3 px-4 md:px-5 py-3.5 order-4 lg:order-none" style={{ animationDelay: ".8s" }}>
              <div className="flex items-center gap-4">
                <button onClick={() => { if (day >= 9) setDay(0); setAlertBox(false); setIntro(false); setStopAt(9); setPlaying((p) => !p); }} aria-label={playing ? "Pause" : "Lancer la simulation"}
                  className="size-10 rounded-[8px] bg-black text-white grid place-items-center shrink-0 hover:bg-[#26272B] active:scale-95 transition-all">
                  {playing ? <span className="flex gap-[3px]"><span className="w-[3px] h-3 bg-white rounded-[1px]" /><span className="w-[3px] h-3 bg-white rounded-[1px]" /></span> : <span className="ml-0.5 size-0 border-y-[6px] border-y-transparent border-l-[9px] border-l-white" />}
                </button>
                <div className="hidden md:block w-[140px] shrink-0">
                  <p className="text-[13px] font-semibold">Simulation 10 jours</p>
                  <p className="text-[11.5px] text-muted">{cur.site.replace("-sur-Seine", "")} · cliquez un jour</p>
                </div>
                <div className="flex-1 min-w-0 overflow-x-auto"><div className="relative min-w-[620px] grid grid-cols-10 gap-1.5">
                  <span className="absolute -top-1 -bottom-1 w-[calc(10%-5.4px)] rounded-[8px] border-[1.5px] border-black pointer-events-none transition-[left] duration-500 ease-out" style={{ left: `calc(${day * 10}% + ${day * 0.15}px)` }} />
                  {cur.days.map((x, i) => {
                    const hot = x.p_over >= 0.6, ev = i === evIdx && !calm;
                    return (
                      <button key={x.date} data-zone={`day-${i}`} onClick={() => pickDay(i)} className={`relative h-[58px] rounded-[7px] px-2 py-1.5 flex flex-col justify-between text-left transition-colors ${i <= day ? "bg-soft" : "bg-white hover:bg-[#FAFAFB]"}`}>
                        <span className="flex justify-between items-center text-[10.5px] text-muted tabular"><span>{frDate(x.date).split(" ").slice(0, 2).join(" ")}</span>{ev && <span className="size-1.5 rounded-full" style={{ background: ALERT }} />}</span>
                        <span className="text-[13px] font-semibold tabular" style={{ color: hot ? ALERT : undefined }}>{Math.round(x.p_over * 100)}%</span>
                        <span className="h-[3px] rounded-[1px] bg-[#E6E6E8] overflow-hidden"><span className="block h-full transition-all duration-500" style={{ width: `${x.p_over * 100}%`, background: hot ? ALERT : "#0E0E10" }} /></span>
                      </button>
                    );
                  })}
                </div></div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= DÉMARRAGE ================= */}
      <div className={`fixed inset-0 z-[80] bg-white grid place-items-center transition-opacity duration-700 ${live ? "opacity-0 pointer-events-none" : "opacity-100"}`} aria-hidden={live}>
        <div className="w-[320px] flex flex-col gap-6">
          <div className="flex items-center gap-3"><LogoMark size={26} /><span className="text-[18px] font-semibold tracking-[-0.01em]">Amont</span></div>
          <div>
            <p className="text-[20px] font-semibold tracking-[-0.02em]">Préparation de votre espace</p>
            <p className="text-[13px] text-muted mt-1">{client.name} · {client.mw} MW · {client.city}</p>
          </div>
          <div className="flex flex-col gap-2.5">
            {BOOT.map((b, i) => (
              <div key={b} className={`flex items-center gap-3 text-[13px] transition-opacity duration-300 ${i <= boot ? "opacity-100" : "opacity-25"}`}>
                <span className="size-[18px] rounded-full grid place-items-center shrink-0 transition-colors duration-300" style={{ background: i < boot ? LIME : "#F2F3F5" }}>
                  {i < boot ? <Icon name="check" size={11} stroke={2.8} /> : i === boot ? <Icon name="refresh" size={10} className="spin" /> : null}
                </span>
                {b}
              </div>
            ))}
          </div>
          <div className="h-[3px] rounded-[2px] bg-soft overflow-hidden"><span className="block h-full bg-black transition-all duration-300" style={{ width: `${(boot / BOOT.length) * 100}%` }} /></div>
        </div>
      </div>

      {/* ================= MESSAGE ================= */}
      {openMsg !== null && cur.actions[openMsg] && (
        <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={cur.actions[openMsg].title}>
          <button className="fade absolute inset-0 bg-black/30 backdrop-blur-[2px] cursor-default" onClick={() => setOpenMsg(null)} aria-label="Fermer" />
          <div className="pop relative w-full max-w-[500px] bg-white rounded-[12px] border border-line p-6 flex flex-col gap-4 shadow-pop">
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-[12px] text-muted">{DEST[cur.actions[openMsg].to]} · {addr[cur.actions[openMsg].to]}</p><h3 className="text-[18px] font-semibold tracking-[-0.01em] mt-1">{cur.actions[openMsg].title}</h3></div>
              <button onClick={() => setOpenMsg(null)} aria-label="Fermer" className="size-8 rounded-[8px] border border-line grid place-items-center hover:border-ink transition-colors"><Icon name="x" size={13} /></button>
            </div>
            <textarea value={drafts[key(openMsg)] ?? cur.actions[openMsg].text} onChange={(e) => setDrafts((x) => ({ ...x, [key(openMsg)]: e.target.value }))} rows={5} aria-label="Message"
              className="w-full rounded-[8px] border border-line p-3 text-[13.5px] leading-relaxed outline-none focus:border-ink focus:ring-4 focus:ring-black/[.04] transition-all resize-none" />
            <div className="flex justify-end"><button onClick={() => setOpenMsg(null)} className="h-9 px-4 rounded-[8px] bg-black text-white text-[12.5px] font-medium hover:bg-[#26272B] transition-colors">Enregistrer</button></div>
          </div>
        </div>
      )}

      {/* ================= HISTORIQUE ================= */}
      {history && (
        <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true" aria-label="Historique">
          <button className="fade absolute inset-0 bg-black/25 cursor-default" onClick={() => setHistory(false)} aria-label="Fermer" />
          <div className="slidein relative w-full max-w-[420px] h-full bg-white border-l border-line flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-line">
              <h2 className="text-[15px] font-semibold">Historique</h2>
              <button onClick={() => setHistory(false)} aria-label="Fermer" className="size-8 rounded-[8px] border border-line grid place-items-center hover:border-ink transition-colors"><Icon name="x" size={13} /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {decisions.length === 0 ? <p className="text-[13px] text-muted py-10 text-center">Aucune décision pour l&apos;instant.</p> : decisions.map((x, i) => (
                <div key={i} className="py-3.5 border-b border-line last:border-b-0">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="size-2 rounded-full" style={{ background: x.action === "validé" ? LIME : "#C9CBD0" }} />
                    <span className="font-medium flex-1">{x.site} · {x.action === "validé" ? "plan validé" : "rien fait"}</span>
                    <span className="text-muted tabular text-[12px]">{x.at}</span>
                  </div>
                  {x.reason && <p className="text-[12px] text-muted mt-1 pl-4">{x.reason}</p>}
                  {outbox.filter((o) => o.site === x.site).map((o) => <p key={o.id} className="text-[12px] text-ink2 mt-1 pl-4 truncate">{o.title} → {o.to}</p>)}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Spotlight zone={agentOpen ? zone : null} />
      {agentOpen && live && (
        <Agent runKey={agentRun} steps={tour} answer={answer} suggestions={SUGGEST} onZone={setZone}
          onClose={() => setAgentOpen(false)} onValidate={approve} canValidate={!calm && !decided} side={zone === "cost" || zone === "plan" || zone === "map" || zone === "market" ? "left" : "right"} />
      )}
      {!agentOpen && live && (
        <button onClick={() => setAgentOpen(true)} className="pop fixed z-50 right-5 bottom-[104px] h-11 pl-2 pr-4 rounded-[10px] bg-black text-white text-[13px] font-medium inline-flex items-center gap-2.5 shadow-pop hover:bg-[#26272B] transition-colors">
          <span className="size-7 rounded-full bg-white/10 grid place-items-center"><LogoMark size={12} /></span>Demander à l&apos;agent
        </button>
      )}

      {toast && (
        <div className="slidein fixed bottom-5 right-5 z-50 max-w-[min(420px,calc(100vw-32px))] bg-black text-white rounded-[10px] pl-4 pr-2 py-2 flex items-center gap-3 shadow-pop" role="status">
          <span className="size-2 rounded-full shrink-0" style={{ background: LIME }} />
          <span className="text-[13px] leading-snug">{toast}</span>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="size-7 rounded-[6px] grid place-items-center hover:bg-white/10 shrink-0"><Icon name="x" size={13} /></button>
        </div>
      )}
    </div>
  );
}

const INK_OR = (p: number) => (p >= 0.6 ? ALERT : "#0E0E10");

function Card({ title, icon, children, cls = "", delay = 0, right, zone }: { zone?: string; title: string; icon: Parameters<typeof Icon>[0]["name"]; children: React.ReactNode; cls?: string; delay?: number; right?: React.ReactNode }) {
  return (
    <section data-zone={zone} className={`card p-4 flex flex-col gap-2 min-w-0 ${cls}`} style={{ animationDelay: `${delay - 1.5}s` }}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="flex items-center gap-2 text-[12px] text-muted min-w-0"><Icon name={icon} size={14} /><span className="truncate">{title}</span></span>
        {right}
      </div>
      {children}
    </section>
  );
}

function Gauge({ v, min, max, mark }: { v: number; min: number; max: number; mark: number }) {
  const P = (x: number) => Math.min(100, Math.max(0, ((x - min) / (max - min)) * 100));
  const over = v > mark;
  return (
    <div className="relative h-6 mt-1">
      <span className="absolute inset-x-0 top-2.5 h-1.5 rounded-[2px] bg-soft" />
      <span className="absolute left-0 top-2.5 h-1.5 rounded-[2px] transition-all duration-500" style={{ width: `${P(v)}%`, background: over ? ALERT : "#0E0E10" }} />
      <span className="absolute top-1 w-px h-4 bg-black/40" style={{ left: `${P(mark)}%` }} />
      <span className="absolute -bottom-1.5 text-[10px] text-muted -translate-x-1/2 tabular" style={{ left: `${P(mark)}%` }}>{mark} °C</span>
    </div>
  );
}
