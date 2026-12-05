"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TempChart from "@/components/TempChart";
import { Btn, CountUp, Icon, Logo, Menu } from "@/components/kit";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site } from "@/lib/types";
import { deg, eur, frDate, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

const LIME = "#C6F25B";
const ALERT = "#FF5A1F";
const DEST: Record<Action["to"], string> = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" };

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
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
  const [toast, setToast] = useState<string | null>(null);
  const [photo, setPhoto] = useState(false);
  const img = useRef<HTMLImageElement>(null);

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

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4200); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => { if (img.current?.complete) setPhoto(true); }, [run]);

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
  const addr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const peak = Math.max(...cur.days.map((d) => d.q50));
  const withShare = cur.cost.without ? (cur.cost.with / cur.cost.without) * 100 : 0;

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
  const analyse = () => {
    if (steps !== null) return;
    setSteps(0);
    cur.agents.forEach((_, i) => setTimeout(() => setSteps(i + 1), 550 * (i + 1)));
    setTimeout(() => {
      setSteps(null);
      const top = sites[0];
      notify(top.status === "alerte" && top.cost.savings >= client.alert_min_keur * 1000
        ? `Alerte WhatsApp envoyée (simulation) · ${top.site} ${pct(top.event.p_shutdown)} · ${eur(top.cost.savings)} en jeu`
        : "Analyse terminée · rien au-dessus de votre seuil d'alerte");
    }, 550 * (cur.agents.length + 1));
  };
  const toPlan = () => document.getElementById("plan")?.scrollIntoView({ behavior: "smooth", block: "start" });

  const activity = [
    ...outbox.map((o) => ({ id: o.id, at: o.at, text: `${o.title} envoyé`, sub: o.to, ok: true })),
    ...decisions.map((d, i) => ({ id: `d${i}${d.at}`, at: d.at, text: `Plan ${d.action} · ${d.site}`, sub: d.reason ?? "", ok: d.action === "validé" })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const idx = Math.max(0, sites.findIndex((s) => s.site === cur.site));

  return (
    <div className="min-h-screen bg-[#F4F4F5] text-ink">
      {/* ================= BARRE ================= */}
      <header className="sticky top-0 z-40 bg-[#F4F4F5]/85 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-[72px] flex items-center gap-4">
          <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Haut de page"><Logo /></button>

          {/* sélecteur de centrale */}
          <div className="hidden lg:block mx-auto">
            <PlantSwitch sites={sites} idx={idx} onPick={setSelected} />
          </div>

          <div className="ml-auto lg:ml-0 flex items-center gap-2">
            <label className="hidden sm:flex h-10 px-3 rounded-full bg-white border border-line items-center gap-2 text-[12.5px] hover:border-line2 transition-colors">
              <Icon name="clock" size={14} className="text-muted" />
              <input type="date" value={date} min="2026-06-01" max="2026-09-20" aria-label="Date"
                onChange={(e) => { setDate(e.target.value); setValidated({}); }} className="bg-transparent outline-none tabular" />
            </label>
            <button onClick={analyse} disabled={steps !== null}
              className="h-10 pl-3 pr-4 rounded-full bg-black text-white text-[13px] font-medium inline-flex items-center gap-2 hover:bg-[#26272B] active:scale-[.98] transition-all disabled:opacity-70">
              <Icon name="refresh" size={15} className={steps !== null ? "spin" : ""} />Analyser
            </button>
            <Menu align="right" width={240}
              header={<div className="px-2.5 pt-1.5 pb-2.5 border-b border-line mb-1"><p className="text-[13px] font-medium truncate">{session.email}</p><p className="text-[12px] text-muted">{client.name} · {client.mw} MW</p></div>}
              items={[
                { label: "Modifier mon site", icon: "settings", onClick: () => router.push("/onboarding") },
                { label: "Imprimer le rapport", icon: "printer", onClick: () => window.print() },
                { label: "Se déconnecter", icon: "logout", onClick: () => { signOut(); router.push("/"); }, danger: true },
              ]}
              trigger={(o, t) => <button onClick={t} aria-label="Compte" aria-expanded={o} className="size-10 rounded-full bg-white border border-line text-[12px] font-semibold grid place-items-center hover:border-line2 transition-colors">{initials(session.email)}</button>} />
          </div>
        </div>
        <div className="lg:hidden px-5 pb-3 overflow-x-auto"><PlantSwitch sites={sites} idx={idx} onPick={setSelected} /></div>
      </header>

      <main className="max-w-[1200px] mx-auto px-5 md:px-8 pb-16 flex flex-col gap-5">
        {error && <p className="text-[13px] text-[#B23B3B]">{error}</p>}

        {/* ================= HÉRO ================= */}
        <section className="rise relative rounded-[24px] overflow-hidden bg-[#2B2D31] text-white min-h-[440px] md:h-[460px]">
          <img ref={img} src="/login.jpg" alt="" aria-hidden="true" onLoad={() => setPhoto(true)}
            className={`kenburns absolute inset-0 w-full h-full object-cover object-[62%_center] grayscale transition-opacity duration-[1200ms] ${photo ? "opacity-100" : "opacity-0"}`} />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(14,14,16,.78)_0%,rgba(14,14,16,.35)_55%,rgba(14,14,16,.1)_100%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(14,14,16,.55)_0%,rgba(14,14,16,0)_45%)]" />

          <div key={cur.site + date} className="relative h-full p-6 md:p-10 flex flex-col justify-between gap-10">
            <div className="flex items-center justify-between gap-3 rise">
              <span className="h-8 px-3 rounded-full bg-white/10 border border-white/15 backdrop-blur-md inline-flex items-center gap-2 text-[12.5px] whitespace-nowrap">
                <span className="relative size-2 shrink-0">
                  <span className="absolute inset-0 rounded-full" style={{ background: alert ? ALERT : calm ? LIME : "#fff" }} />
                  {alert && <span className="absolute inset-0 rounded-full ping" style={{ background: ALERT }} />}
                </span>
                {alert ? "Alerte" : calm ? "Rien à signaler" : "À surveiller"} · {cur.site}<span className="hidden sm:inline"> · {cur.river}</span>
              </span>
              {!calm && <span className="h-8 px-3 rounded-full bg-white/10 border border-white/15 backdrop-blur-md inline-flex items-center text-[12.5px] tabular whitespace-nowrap">Dans {cur.event.lead_days} jours</span>}
            </div>

            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
              <div className="flex flex-col gap-3 max-w-[620px]">
                <span className="text-[clamp(76px,11vw,148px)] font-semibold leading-[.85] tracking-[-0.055em] tabular rise" style={{ animationDelay: "80ms" }}>
                  <CountUp value={Math.round(cur.event.p_shutdown * 100)} format={(n) => `${Math.round(n)}%`} />
                </span>
                <p className="text-[19px] md:text-[21px] leading-snug text-white/85 rise" style={{ animationDelay: "160ms" }}>
                  {calm
                    ? <>de risque d&apos;arrêt pour {cur.site} sur 10 jours. La {cur.river} reste sous {cur.threshold_c} °C.</>
                    : <>de risque que {cur.site} s&apos;arrête {frDateLong(cur.event.date)}. La {cur.river} dépasserait {cur.threshold_c} °C.</>}
                </p>
              </div>

              <div className="w-full lg:w-[320px] rounded-[18px] bg-white/10 border border-white/15 backdrop-blur-xl p-5 flex flex-col gap-4 rise" style={{ animationDelay: "240ms" }}>
                <div className="flex flex-col gap-1">
                  <span className="text-[12.5px] text-white/60">{calm ? "Surcoût attendu" : "Économie possible"}</span>
                  <span className="text-[44px] font-semibold tracking-[-0.04em] leading-none tabular" style={{ color: calm ? "#fff" : LIME }}>
                    <CountUp value={calm ? cur.cost.without : cur.cost.savings} format={eur} />
                  </span>
                  <span className="text-[12.5px] text-white/60 tabular">{calm ? "Votre contrat suffit" : `sur +${eur(cur.cost.without)} de surcoût si vous ne faites rien`}</span>
                </div>
                {!calm && (
                  <button onClick={toPlan} className="h-11 rounded-[12px] bg-white text-ink text-[13.5px] font-medium inline-flex items-center justify-center gap-2 hover:bg-soft active:scale-[.98] transition-all">
                    Voir le plan d&apos;action<Icon name="arrowright" size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ================= COURBE + COÛT ================= */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-5">
          <section className="rise card rounded-[24px] p-6 md:p-7 flex flex-col gap-5" style={{ animationDelay: "120ms" }}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[18px] font-semibold tracking-[-0.01em]">Température de la {cur.river}</h2>
                <p className="text-[13px] text-muted mt-1">Au-delà de {cur.threshold_c} °C, {cur.site} doit baisser ou couper sa production.</p>
              </div>
              <div className="flex items-end gap-6">
                <Stat label="Aujourd'hui" value={deg(cur.temp_now)} />
                <Stat label="Pic prévu" value={deg(peak)} hot={peak > cur.threshold_c} />
              </div>
            </div>
            <TempChart s={cur} />
          </section>

          <section className="rise card rounded-[24px] p-6 md:p-7 flex flex-col gap-6" style={{ animationDelay: "180ms" }}>
            <div>
              <h2 className="text-[18px] font-semibold tracking-[-0.01em]">Ce que ça vous coûte</h2>
              <p className="text-[13px] text-muted mt-1">{exposed} MW exposés au prix du marché sur {client.mw} MW.</p>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[13px] text-muted">{calm ? "Surcoût attendu" : "Vous économisez"}</span>
              <span className="text-[52px] font-semibold tracking-[-0.045em] leading-none tabular"><CountUp value={calm ? cur.cost.without : cur.cost.savings} format={eur} /></span>
            </div>
            <div key={cur.site + date} className="flex flex-col gap-3">
              <div className="h-3 rounded-full bg-soft overflow-hidden flex bar-in">
                <span className="h-full bg-black transition-all duration-700" style={{ width: `${withShare}%` }} />
                <span className="h-full transition-all duration-700" style={{ width: `${100 - withShare}%`, background: LIME }} />
              </div>
              <Row dot="#E4E5E8" label="Sans rien faire" value={`+${eur(cur.cost.without)}`} />
              <Row dot="#0E0E10" label="Avec le plan" value={`+${eur(cur.cost.with)}`} />
              <Row dot={LIME} label="Économie" value={eur(cur.cost.savings)} strong sub={`${eur(cur.cost.savings_min)} – ${eur(cur.cost.savings_max)}`} />
            </div>
          </section>
        </div>

        {/* ================= PLAN D'ACTION ================= */}
        <section id="plan" className="rise scroll-mt-24 flex flex-col gap-5 pt-4" style={{ animationDelay: "240ms" }}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-[26px] font-semibold tracking-[-0.02em]">Plan d&apos;action</h2>
              <p className="text-[14px] text-muted mt-1">
                {calm ? "Aucune action nécessaire cette semaine." : isValid ? `${sentTitles.size} sur ${cur.actions.length} envoyés. Les messages partent en bac à sable.` : `${cur.actions.length} messages prêts. Rien ne part sans votre validation.`}
              </p>
            </div>
            {!calm && (
              <div className="flex items-center gap-2">
                {isValid ? (
                  <>
                    <span className="h-10 px-4 rounded-full bg-white border border-line inline-flex items-center gap-2 text-[13px]"><span className="size-2 rounded-full" style={{ background: LIME }} />Plan validé</span>
                    {sentTitles.size < cur.actions.length && <Btn kind="black" icon="send" onClick={sendAll} className="rounded-full">Tout envoyer</Btn>}
                  </>
                ) : (
                  <>
                    <Menu align="right" width={230} items={["Déjà couvert", "Trop cher", "Pas d'accord avec la prévision"].map((r) => ({ label: r, onClick: () => refuse(r) }))}
                      trigger={(o, t) => <button onClick={t} aria-expanded={o} className="h-10 px-4 rounded-full text-[13px] text-ink2 hover:bg-white transition-colors">Refuser</button>} />
                    <Btn kind="black" icon="check" onClick={validate} className="rounded-full">Valider le plan</Btn>
                  </>
                )}
              </div>
            )}
          </div>

          {calm ? (
            <div className="card rounded-[24px] p-10 flex flex-col items-center gap-3 text-center">
              <span className="size-12 rounded-full grid place-items-center" style={{ background: LIME }}><Icon name="check" size={20} stroke={2.2} /></span>
              <p className="text-[17px] font-medium">Votre contrat actuel suffit.</p>
              <p className="text-[13.5px] text-muted max-w-[420px]">La {cur.river} reste sous le seuil. Amont vous préviendra si la situation change.</p>
            </div>
          ) : (
            <div key={cur.site + date} className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {cur.actions.map((a, i) => {
                const done = sentTitles.has(a.title);
                const text = drafts[`${cur.site}-${i}`] ?? a.text;
                return (
                  <article key={a.title} className="rise group card rounded-[22px] p-6 flex flex-col gap-4 min-h-[270px] transition-all duration-300 hover:-translate-y-1 hover:shadow-pop" style={{ animationDelay: `${300 + i * 80}ms` }}>
                    <div className="flex items-center justify-between text-[12.5px] text-muted">
                      <span className="tabular">0{i + 1}</span>
                      <span>{DEST[a.to]}</span>
                    </div>
                    <h3 className="text-[21px] font-semibold tracking-[-0.02em] leading-tight">{a.title}</h3>
                    <p className="text-[13.5px] text-muted leading-relaxed line-clamp-4 flex-1">{text}</p>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="flex items-center gap-2 text-[12.5px] mr-auto">
                        <span className={`size-2 rounded-full transition-colors duration-300 ${done ? "" : isValid ? "bg-black" : "bg-line2"}`} style={done ? { background: LIME } : undefined} />
                        {done ? "Envoyé" : isValid ? "Prêt" : "Brouillon"}
                      </span>
                      <button onClick={() => setOpenMsg(i)} className="h-9 px-3.5 rounded-full text-[12.5px] border border-line hover:border-ink transition-colors">{done ? "Voir" : "Modifier"}</button>
                      {!done && (
                        <button onClick={() => (isValid ? send(i) : notify("Validez d'abord le plan"))}
                          className={`h-9 px-4 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-all active:scale-[.97] ${isValid ? "bg-black text-white hover:bg-[#26272B]" : "bg-soft text-faint cursor-not-allowed"}`}>
                          Envoyer<Icon name="arrowright" size={13} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* ================= ACTIVITÉ ================= */}
        {activity.length > 0 && (
          <section className="fade card rounded-[24px] p-6 md:p-7 flex flex-col gap-2">
            <h2 className="text-[16px] font-semibold mb-2">Activité</h2>
            {activity.map((a) => (
              <div key={a.id} className="fade flex items-center gap-4 py-2.5 border-t border-line first-of-type:border-t-0 text-[13.5px]">
                <span className="text-muted tabular w-12">{a.at}</span>
                <span className="size-2 rounded-full shrink-0" style={{ background: a.ok ? LIME : "#B5B8BE" }} />
                <span className="flex-1 min-w-0 truncate">{a.text}</span>
                <span className="text-muted truncate max-w-[45%] hidden sm:block">{a.sub}</span>
              </div>
            ))}
          </section>
        )}

        <footer className="flex flex-wrap justify-between gap-3 text-[12px] text-muted pt-4">
          <span>{isLive() ? "Données en direct" : "Données simulées"} · Hub&apos;Eau · Open-Meteo · prévision Timestral · {frDate(date)}</span>
          <a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="hover:text-ink transition-colors">Comment Amont a décidé ↗</a>
        </footer>
      </main>

      {/* ================= MESSAGE ================= */}
      {openMsg !== null && cur.actions[openMsg] && (
        <MessageModal a={cur.actions[openMsg]} i={openMsg} to={addr[cur.actions[openMsg].to]}
          text={drafts[`${cur.site}-${openMsg}`] ?? cur.actions[openMsg].text} sent={sentTitles.has(cur.actions[openMsg].title)} valid={isValid}
          onText={(t) => setDrafts((d) => ({ ...d, [`${cur.site}-${openMsg}`]: t }))}
          onSend={() => { send(openMsg); setOpenMsg(null); }} onValidate={validate} onClose={() => setOpenMsg(null)} />
      )}

      {/* ================= ANALYSE ================= */}
      {steps !== null && (
        <div className="pop fixed right-5 top-[84px] z-50 w-[320px] rounded-[18px] bg-black text-white p-5 flex flex-col gap-3 shadow-pop" role="status">
          <span className="text-[14px] font-semibold">Analyse en cours</span>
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

      {/* ================= TOAST ================= */}
      {toast && (
        <div className="slidein fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[min(520px,calc(100vw-32px))] bg-black text-white rounded-full pl-4 pr-2 py-2 flex items-center gap-3 shadow-pop" role="status">
          <span className="size-2 rounded-full shrink-0" style={{ background: LIME }} />
          <span className="text-[13px] leading-snug">{toast}</span>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="size-7 rounded-full grid place-items-center hover:bg-white/10 shrink-0"><Icon name="x" size={13} /></button>
        </div>
      )}
    </div>
  );
}

/* ================= éléments ================= */
function PlantSwitch({ sites, idx, onPick }: { sites: Site[]; idx: number; onPick: (s: string) => void }) {
  return (
    <div className="relative inline-grid p-1 rounded-full bg-white border border-line" style={{ gridTemplateColumns: `repeat(${sites.length}, minmax(120px, 1fr))` }} role="tablist" aria-label="Centrale">
      <span className="absolute top-1 bottom-1 left-1 rounded-full bg-black transition-transform duration-300 ease-out"
        style={{ width: `calc((100% - 8px) / ${sites.length})`, transform: `translateX(${idx * 100}%)` }} />
      {sites.map((s, i) => (
        <button key={s.site} role="tab" aria-selected={i === idx} onClick={() => onPick(s.site)}
          className={`relative z-10 h-9 px-4 rounded-full text-[13px] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors duration-300 ${i === idx ? "text-white" : "text-ink2 hover:text-ink"}`}>
          {s.status === "alerte" && <span className="size-1.5 rounded-full" style={{ background: ALERT }} />}
          {s.site.replace("-sur-Seine", "")}
          <span className={`tabular text-[12px] ${i === idx ? "text-white/60" : "text-muted"}`}>{Math.round(s.event.p_shutdown * 100)}%</span>
        </button>
      ))}
    </div>
  );
}

const Stat = ({ label, value, hot = false }: { label: string; value: string; hot?: boolean }) => (
  <div className="text-right">
    <p className="text-[12px] text-muted">{label}</p>
    <p className="text-[22px] font-semibold tracking-[-0.02em] tabular flex items-center gap-2 justify-end">
      {hot && <span className="size-2 rounded-full" style={{ background: ALERT }} />}{value}
    </p>
  </div>
);

const Row = ({ dot, label, value, strong = false, sub }: { dot: string; label: string; value: string; strong?: boolean; sub?: string }) => (
  <div className="flex items-center gap-3 text-[13.5px]">
    <span className="size-2.5 rounded-full shrink-0" style={{ background: dot }} />
    <span className={`flex-1 ${strong ? "font-medium" : "text-ink2"}`}>{label}</span>
    {sub && <span className="text-[12px] text-muted tabular hidden sm:block">{sub}</span>}
    <span className={`tabular ${strong ? "font-semibold" : ""}`}>{value}</span>
  </div>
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
      <div className="pop relative w-full max-w-[520px] bg-white rounded-[24px] p-7 flex flex-col gap-5 shadow-pop">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[12.5px] text-muted tabular">0{i + 1} · {DEST[a.to]}</p>
            <h3 className="text-[22px] font-semibold tracking-[-0.02em] mt-1">{a.title}</h3>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="size-9 rounded-full border border-line grid place-items-center hover:border-ink transition-colors"><Icon name="x" size={14} /></button>
        </div>
        <div className="h-11 px-4 rounded-[12px] bg-soft flex items-center gap-3 text-[13px]"><span className="text-muted">À</span><span className="truncate">{to}</span></div>
        <textarea value={text} onChange={(e) => onText(e.target.value)} readOnly={sent} rows={6} aria-label="Message"
          className="w-full rounded-[14px] border border-line p-4 text-[14px] leading-relaxed outline-none focus:border-ink focus:ring-4 focus:ring-black/[.04] transition-all resize-none read-only:bg-soft read-only:text-ink2" />
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-muted mr-auto">{sent ? "Déjà envoyé (bac à sable)" : "Modifiable avant envoi"}</span>
          <button onClick={onClose} className="h-10 px-4 rounded-full text-[13px] hover:bg-soft transition-colors">Fermer</button>
          {!sent && (valid
            ? <Btn kind="black" icon="send" onClick={onSend} className="rounded-full">Envoyer</Btn>
            : <Btn kind="black" icon="check" onClick={onValidate} className="rounded-full">Valider le plan</Btn>)}
        </div>
      </div>
    </div>
  );
}
