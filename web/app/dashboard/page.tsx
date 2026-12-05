"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TempChart from "@/components/TempChart";
import { Icon, LogoMark, Menu } from "@/components/kit";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import type { Action, Client, Decision, OutboxItem, Run, Site } from "@/lib/types";
import { deg, eur, frDateLong, now, pct } from "@/lib/format";
import { initials, loadClient, loadSession, signOut, type Session } from "@/lib/store";

const LIME = "#C6F25B";
const ALERT = "#FF5A1F";
const DEST: Record<Action["to"], string> = { fournisseur: "votre fournisseur", infra: "votre équipe infra", agregateur: "votre agrégateur" };
const DEST_TITLE: Record<Action["to"], string> = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" };
const WHY: Record<Action["type"], string> = {
  clic: "Fixe le prix avant que le marché ne monte.",
  decalage: "Évite de consommer pendant le pic de prix.",
  effacement: "Vous êtes payé pour réduire votre consommation.",
};

export default function Dashboard() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [date, setDate] = useState("2026-07-08");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState("");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [openText, setOpenText] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [why, setWhy] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [history, setHistory] = useState(false);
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

  useEffect(() => {
    if (!history) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setHistory(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [history]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); } }, [toast]);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === focus) ?? sites[0];

  if (!client || !session || !cur) {
    return <div className="min-h-screen grid place-items-center bg-[#F4F4F5]"><span className="flex items-center gap-3 text-muted"><Icon name="refresh" className="spin" />{error || "Chargement…"}</span></div>;
  }

  const toDo = sites.filter((s) => s.status !== "calme" && !decisions.some((d) => d.site === s.site));
  const decided = decisions.find((d) => d.site === cur.site);
  const sentHere = outbox.filter((o) => o.site === cur.site);
  const calm = cur.status === "calme";
  const key = (i: number) => `${cur.site}-${i}`;
  const isOn = (i: number) => checked[key(i)] !== false;
  const nOn = cur.actions.filter((_, i) => isOn(i)).length;
  const addr: Record<Action["to"], string> = { fournisseur: client.supplier_email, infra: client.infra_email, agregateur: client.aggregator_email };
  const others = sites.filter((s) => s.site !== cur.site);
  const today = new Date(date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

  const approve = () => {
    if (!nOn || sending) return;
    setSending(true);
    setTimeout(() => {
      const d: Decision = { site: cur.site, action: "validé", at: now() };
      setDecisions((p) => [d, ...p]); saveDecision(d);
      const items: OutboxItem[] = cur.actions.flatMap((a, i) => isOn(i)
        ? [{ id: `${cur.site}-${i}-${Date.now()}`, site: cur.site, title: a.title, to: `${DEST_TITLE[a.to]} · ${addr[a.to]}`, text: drafts[key(i)] ?? a.text, status: "Envoyé" as const, at: now() }]
        : []);
      setOutbox((p) => [...items, ...p]); items.forEach(saveOutbox);
      setSending(false); setOpenText(null);
      setToast(`${items.length} message${items.length > 1 ? "s" : ""} envoyé${items.length > 1 ? "s" : ""}`);
    }, 900);
  };
  const decline = (reason: string) => {
    const d: Decision = { site: cur.site, action: "refusé", reason, at: now() };
    setDecisions((p) => [d, ...p]); saveDecision(d);
    setToast("Noté. Amont vous préviendra si le risque augmente.");
  };
  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    setTimeout(() => { setRefreshing(false); setToast("Prévisions mises à jour"); }, 1400);
  };

  /* ------------------- titre de la page ------------------- */
  const headline = toDo.length === 0
    ? "Rien à faire cette semaine."
    : toDo.length === 1 ? "Une décision à prendre cette semaine." : `${toDo.length} décisions à prendre cette semaine.`;

  return (
    <div className="min-h-screen bg-[#F4F4F5] text-ink">
      {/* ================= BARRE ================= */}
      <header className="no-print h-16 px-5 md:px-8 flex items-center gap-3 border-b border-line bg-white">
        <button onClick={() => { setFocus(""); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="flex items-center gap-2.5" aria-label="Accueil">
          <LogoMark size={20} /><span className="text-[16px] font-semibold tracking-[-0.01em]">Amont</span>
        </button>
        <span className="hidden sm:block w-px h-5 bg-line mx-2" />
        <span className="hidden sm:block text-[13px] text-ink2">{client.name}</span>

        <div className="ml-auto flex items-center gap-2">
          <label className="hidden md:flex h-9 px-3 rounded-[8px] border border-line items-center gap-2 text-[12.5px] hover:border-line2 transition-colors" title="Date simulée">
            <span className="text-muted">{isLive() ? "Live" : "Simulation"}</span>
            <input type="date" value={date} min="2026-06-01" max="2026-09-20" aria-label="Date"
              onChange={(e) => { setDate(e.target.value); setDecisions([]); setOutbox([]); setFocus(""); }} className="bg-transparent outline-none tabular" />
          </label>
          <button onClick={refresh} aria-label="Mettre à jour" title="Mettre à jour les prévisions" className="size-9 rounded-[8px] border border-line grid place-items-center hover:border-line2 transition-colors">
            <Icon name="refresh" size={15} className={refreshing ? "spin" : ""} />
          </button>
          <button onClick={() => setHistory(true)} className="h-9 px-3 rounded-[8px] border border-line text-[12.5px] inline-flex items-center gap-2 hover:border-line2 transition-colors">
            <Icon name="history" size={15} /><span className="hidden sm:inline">Historique</span>
            {outbox.length + decisions.length > 0 && <span className="min-w-5 h-5 px-1 rounded-[6px] bg-soft text-[11px] grid place-items-center tabular">{decisions.length}</span>}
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

      <main className="max-w-[760px] mx-auto px-5 py-10 md:py-14 flex flex-col gap-6">
        {error && <p className="text-[13px] text-[#B23B3B]">{error}</p>}

        {/* ================= EN-TÊTE ================= */}
        <div className="rise flex flex-col gap-2">
          <p className="text-[13px] text-muted first-letter:uppercase">{today}</p>
          <h1 className="text-[30px] md:text-[34px] font-semibold tracking-[-0.03em] leading-tight">{headline}</h1>
        </div>

        {/* ================= LA SITUATION ================= */}
        <section key={cur.site + date} className="rise card p-6 md:p-7 flex flex-col gap-6" style={{ animationDelay: "60ms" }}>
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="flex items-center gap-2">
              <span className="relative size-2">
                <span className="absolute inset-0 rounded-full" style={{ background: calm ? LIME : ALERT }} />
                {!calm && !decided && <span className="absolute inset-0 rounded-full ping" style={{ background: ALERT }} />}
              </span>
              <span className="font-medium whitespace-nowrap">Centrale de {cur.site.replace("-sur-Seine", "")}</span><span className="text-muted hidden sm:inline">· {cur.river}</span>
            </span>
            {!calm && <span className="text-muted tabular whitespace-nowrap">dans {cur.event.lead_days} jour{cur.event.lead_days > 1 ? "s" : ""}</span>}
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-[22px] md:text-[26px] font-semibold tracking-[-0.02em] leading-snug">
              {calm
                ? <>Pas de risque d&apos;arrêt d&apos;ici 10 jours.</>
                : <>{pct(cur.event.p_shutdown)} de risque que la centrale s&apos;arrête {frDateLong(cur.event.date)}.</>}
            </p>
            <p className="text-[14.5px] text-ink2 leading-relaxed">
              {calm
                ? <>La {cur.river} reste sous {cur.threshold_c} °C. Votre contrat actuel suffit, vous n&apos;avez rien à faire.</>
                : <>La {cur.river} devrait dépasser {cur.threshold_c} °C. Quand une centrale s&apos;arrête, le prix de l&apos;électricité monte pour tout le monde, y compris pour les {Math.round(client.mw * (1 - client.covered_pct / 100))} MW de {client.name} qui ne sont pas à prix fixe.</>}
            </p>
          </div>

          {!calm && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-stretch gap-3">
              <div className="rounded-[10px] bg-soft p-4">
                <p className="text-[12.5px] text-muted">Si vous ne faites rien</p>
                <p className="text-[26px] font-semibold tracking-[-0.03em] tabular mt-1">+{eur(cur.cost.without)}</p>
              </div>
              <span className="hidden sm:grid place-items-center text-muted"><Icon name="arrowright" size={16} /></span>
              <div className="rounded-[10px] border border-line p-4 relative">
                <p className="text-[12.5px] text-muted">Avec le plan Amont</p>
                <p className="text-[26px] font-semibold tracking-[-0.03em] tabular mt-1">+{eur(cur.cost.with)}</p>
                <span className="absolute top-3.5 right-3.5 h-6 px-2 rounded-[6px] text-[12px] font-medium inline-flex items-center tabular" style={{ background: LIME }}>−{eur(cur.cost.savings)}</span>
              </div>
            </div>
          )}

          <div className="border-t border-line pt-4">
            <button onClick={() => setWhy((w) => !w)} aria-expanded={why} className="flex items-center gap-2 text-[13px] text-ink2 hover:text-ink transition-colors">
              <Icon name="chevron" size={14} className={`transition-transform duration-200 ${why ? "" : "-rotate-90"}`} />
              Pourquoi ? Voir la température de la {cur.river}
            </button>
            <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${why ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
              <div className="overflow-hidden">
                {why && (
                  <div className="pt-5 flex flex-col gap-3">
                    <TempChart s={cur} height={230} />
                    <p className="text-[12.5px] text-muted leading-relaxed">
                      Aujourd&apos;hui {deg(cur.temp_now)}, pic prévu {deg(Math.max(...cur.days.map((d) => d.q50)))}. Au-delà de {cur.threshold_c} °C, la loi oblige la centrale à baisser ou couper sa production. Prévision sur 10 jours à partir des mesures du fleuve et de la météo.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ================= LA DÉCISION ================= */}
        {!calm && (
          <section key={"plan" + cur.site + date} className="rise card p-6 md:p-7 flex flex-col gap-5" style={{ animationDelay: "140ms" }}>
            {decided?.action === "validé" ? (
              <div className="flex flex-col gap-5 fade">
                <div className="flex items-center gap-3">
                  <span className="size-10 rounded-full grid place-items-center pop" style={{ background: LIME }}><Icon name="check" size={18} stroke={2.4} /></span>
                  <div><p className="text-[18px] font-semibold tracking-[-0.01em]">C&apos;est envoyé.</p><p className="text-[13px] text-muted">Amont suit la situation et vous prévient si elle change.</p></div>
                </div>
                <div className="flex flex-col">
                  {sentHere.map((o) => (
                    <div key={o.id} className="fade flex items-center gap-3 py-3 border-t border-line text-[13.5px]">
                      <Icon name="check" size={14} className="text-[#4C9A2A]" />
                      <span className="flex-1 min-w-0 truncate">{o.title}</span>
                      <span className="text-muted truncate max-w-[50%]">{o.to}</span>
                      <span className="text-muted tabular w-12 text-right">{o.at}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : decided?.action === "refusé" ? (
              <div className="flex items-center gap-3 fade">
                <span className="size-10 rounded-full bg-soft grid place-items-center"><Icon name="x" size={16} /></span>
                <div className="flex-1"><p className="text-[16px] font-semibold">Vous avez choisi de ne rien faire.</p><p className="text-[13px] text-muted">Motif : {decided.reason}. Amont vous préviendra si le risque augmente.</p></div>
                <button onClick={() => setDecisions((p) => p.filter((d) => d !== decided))} className="h-9 px-3 rounded-[8px] border border-line text-[12.5px] hover:border-ink transition-colors">Revoir</button>
              </div>
            ) : (
              <>
                <div>
                  <h2 className="text-[18px] font-semibold tracking-[-0.01em]">Ce qu&apos;Amont vous propose</h2>
                  <p className="text-[13px] text-muted mt-1">Les messages sont prêts. Décochez ce que vous ne voulez pas, relisez si besoin, puis validez.</p>
                </div>

                <div className="flex flex-col">
                  {cur.actions.map((a, i) => {
                    const on = isOn(i), open = openText === key(i);
                    return (
                      <div key={a.title} className="border-t border-line first:border-t-0">
                        <div className="flex items-start gap-3.5 py-4">
                          <button role="checkbox" aria-checked={on} aria-label={a.title} onClick={() => setChecked((c) => ({ ...c, [key(i)]: !on }))}
                            className={`mt-0.5 size-5 rounded-[6px] border grid place-items-center shrink-0 transition-all duration-150 ${on ? "bg-black border-black text-white" : "bg-white border-line2 hover:border-ink"}`}>
                            {on && <Icon name="check" size={12} stroke={2.6} />}
                          </button>
                          <div className={`flex-1 min-w-0 transition-opacity ${on ? "" : "opacity-45"}`}>
                            <p className="text-[15px] font-medium">{a.title}</p>
                            <p className="text-[13px] text-muted mt-0.5">{WHY[a.type]} Message à {DEST[a.to]}.</p>
                          </div>
                          <button onClick={() => setOpenText(open ? null : key(i))} className="h-8 px-2.5 rounded-[8px] text-[12.5px] text-ink2 hover:bg-soft inline-flex items-center gap-1.5 shrink-0 transition-colors">
                            {open ? "Fermer" : "Lire"}<Icon name="chevron" size={13} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                          </button>
                        </div>
                        <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                          <div className="overflow-hidden">
                            <div className="pl-[34px] pb-4 flex flex-col gap-2">
                              <p className="text-[12px] text-muted">À : {addr[a.to]}</p>
                              <textarea value={drafts[key(i)] ?? a.text} onChange={(e) => setDrafts((d) => ({ ...d, [key(i)]: e.target.value }))} rows={3} aria-label={`Message : ${a.title}`}
                                className="w-full rounded-[8px] border border-line p-3 text-[13.5px] leading-relaxed outline-none focus:border-ink focus:ring-4 focus:ring-black/[.04] transition-all resize-none" />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3 pt-1">
                  <Menu align="left" width={260} items={["Je suis déjà couvert", "C'est trop cher", "Je ne crois pas à la prévision"].map((r) => ({ label: r, onClick: () => decline(r) }))}
                    trigger={(o, t) => <button onClick={t} aria-expanded={o} className="h-11 px-4 rounded-[8px] text-[13.5px] text-ink2 hover:bg-soft transition-colors">Ne rien faire</button>} />
                  <button onClick={approve} disabled={!nOn || sending}
                    className="sm:ml-auto h-11 px-5 rounded-[8px] bg-black text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 hover:bg-[#26272B] active:scale-[.98] transition-all disabled:opacity-40">
                    {sending ? <><Icon name="refresh" size={15} className="spin" />Envoi…</> : <>Valider et envoyer {nOn} message{nOn > 1 ? "s" : ""}<Icon name="arrowright" size={15} /></>}
                  </button>
                </div>
                <p className="text-[12px] text-muted -mt-2 sm:text-right">Rien ne part sans votre clic. Démo : les messages restent en bac à sable.</p>
              </>
            )}
          </section>
        )}

        {/* ================= LES AUTRES CENTRALES ================= */}
        <section className="rise flex flex-col gap-3 pt-2" style={{ animationDelay: "220ms" }}>
          <p className="text-[13px] text-muted">Les autres centrales qui peuvent influencer votre prix</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {others.map((s) => {
              const pend = s.status !== "calme" && !decisions.some((d) => d.site === s.site);
              return (
                <button key={s.site} onClick={() => { setFocus(s.site); setWhy(false); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className="group text-left card p-4 flex items-center gap-3 hover:border-line2 hover:-translate-y-px transition-all duration-200">
                  <span className="size-2 rounded-full shrink-0" style={{ background: pend ? ALERT : s.status === "calme" ? "#C9CBD0" : "#0E0E10" }} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14px] font-medium truncate">{s.site.replace("-sur-Seine", "")}</span>
                    <span className="block text-[12px] text-muted">{pend ? "Décision à prendre" : s.status === "calme" ? "Rien à faire" : "Traité"}</span>
                  </span>
                  <span className="text-[13px] tabular text-ink2">{Math.round(s.event.p_shutdown * 100)} %</span>
                  <Icon name="right" size={14} className="text-faint group-hover:text-ink transition-colors" />
                </button>
              );
            })}
          </div>
        </section>

        <footer className="text-[12px] text-muted pt-6 flex flex-wrap justify-between gap-2">
          <span>Mesures Hub&apos;Eau · météo Open-Meteo · prévision Timestral</span>
          <a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="hover:text-ink transition-colors">Comment Amont a décidé ↗</a>
        </footer>
      </main>

      {/* ================= HISTORIQUE ================= */}
      {history && (
        <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true" aria-label="Historique">
          <button className="fade absolute inset-0 bg-black/25 cursor-default" onClick={() => setHistory(false)} aria-label="Fermer" />
          <div className="slidein relative w-full max-w-[440px] h-full bg-white border-l border-line flex flex-col">
            <div className="h-16 px-6 flex items-center justify-between border-b border-line">
              <h2 className="text-[16px] font-semibold">Historique</h2>
              <button onClick={() => setHistory(false)} aria-label="Fermer" className="size-8 rounded-[8px] border border-line grid place-items-center hover:border-ink transition-colors"><Icon name="x" size={13} /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {decisions.length === 0 ? (
                <p className="text-[13px] text-muted py-10 text-center">Aucune décision pour l&apos;instant.</p>
              ) : decisions.map((d, i) => (
                <div key={i} className="py-4 border-b border-line last:border-b-0">
                  <div className="flex items-center gap-2 text-[13.5px]">
                    <span className="size-2 rounded-full" style={{ background: d.action === "validé" ? LIME : "#C9CBD0" }} />
                    <span className="font-medium flex-1">{d.site} · {d.action === "validé" ? "plan validé" : "rien fait"}</span>
                    <span className="text-muted tabular text-[12.5px]">{d.at}</span>
                  </div>
                  {d.reason && <p className="text-[12.5px] text-muted mt-1 pl-4">{d.reason}</p>}
                  {outbox.filter((o) => o.site === d.site).map((o) => (
                    <p key={o.id} className="text-[12.5px] text-ink2 mt-1.5 pl-4 truncate">{o.title} → {o.to}</p>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= TOAST ================= */}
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
