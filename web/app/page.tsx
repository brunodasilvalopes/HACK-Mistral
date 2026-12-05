"use client";
import { useEffect, useMemo, useState } from "react";
import FranceMap from "@/components/FranceMap";
import ForecastChart from "@/components/ForecastChart";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import { DEFAULT_CLIENT, type Client, type Decision, type OutboxItem, type Run, type Site } from "@/lib/types";
import { deg, dotDate, eur, frDate, frDateLong, now, pct } from "@/lib/format";

type View = "risques" | "plan" | "previsions" | "historique" | "preuves" | "site";
const NAV: [View, string][] = [["risques", "Risques"], ["previsions", "Prévisions"], ["plan", "Plan d'action"], ["historique", "Historique"], ["preuves", "Preuves"]];

/* ---------- petits éléments ---------- */
const Label = ({ children, dot = "#322D2A", className = "" }: { children: React.ReactNode; dot?: string; className?: string }) => (
  <p className={`label flex items-center gap-2 ${className}`}><span className="inline-block size-[7px]" style={{ background: dot }} />{children}</p>
);
const Btn = ({ children, onClick, dark = false, className = "" }: { children: React.ReactNode; onClick?: () => void; dark?: boolean; className?: string }) => (
  <button onClick={onClick} className={`h-11 px-6 rounded-[4px] text-[15px] transition-colors ${dark ? "bg-night text-white hover:bg-ink" : "bg-white text-ink border border-[#D9D5CE] hover:border-ink"} ${className}`}>{children}</button>
);
const Stat = ({ label, value, sub, dark = false }: { label: string; value: string; sub: string; dark?: boolean }) => (
  <div className={`p-5 flex flex-col gap-2.5 ${dark ? "bg-night text-white" : "bg-white"}`}>
    <span className={`label ${dark ? "text-stone" : "text-muted"}`}>{label}</span>
    <span className="num text-[38px] leading-none">{value}</span>
    <span className={`text-[13px] ${dark ? "text-stone" : "text-muted"}`}>{sub}</span>
  </div>
);

export default function Page() {
  const [view, setView] = useState<View>("risques");
  const [date, setDate] = useState("2026-07-08");
  const [client, setClient] = useState<Client>(DEFAULT_CLIENT);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>("");
  const [validated, setValidated] = useState<Record<string, boolean>>({});
  const [refusing, setRefusing] = useState(false);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [steps, setSteps] = useState<number | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    let ok = true;
    getRun(date, client).then((r) => { if (ok) { setRun(r); setError(""); } }).catch((e) => setError(String(e)));
    return () => { ok = false; };
  }, [date, client]);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === selected) ?? sites[0];

  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(""), 4200); return () => clearTimeout(t); } }, [toast]);

  if (!cur) return <div className="p-10 label">{error || "Chargement…"}</div>;

  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const dest = { fournisseur: `${client.supplier} · ${client.supplier_email}`, infra: `Équipe infra · ${client.infra_email}`, agregateur: `Agrégateur · ${client.aggregator_email}` };
  const sentFor = (site: string) => new Set(outbox.filter((o) => o.site === site).map((o) => o.title));

  const validate = () => {
    setValidated({ ...validated, [cur.site]: true });
    const d: Decision = { site: cur.site, action: "validé", at: now() };
    setDecisions([d, ...decisions]); saveDecision(d);
    setView("plan");
  };
  const refuse = (reason: string) => {
    const d: Decision = { site: cur.site, action: "refusé", reason, at: now() };
    setDecisions([d, ...decisions]); saveDecision(d);
    setRefusing(false); setToast("Refus enregistré. Il sert à évaluer Amont.");
  };
  const send = (i: number) => {
    const a = cur.actions[i];
    const o: OutboxItem = { id: `${cur.site}-${i}-${Date.now()}`, site: cur.site, title: a.title, to: dest[a.to], text: drafts[`${cur.site}-${i}`] ?? a.text, status: "Envoyé", at: now() };
    setOutbox((prev) => [o, ...prev]); saveOutbox(o);
    setEditing({ ...editing, [`${cur.site}-${i}`]: false });
  };
  const analyse = () => {
    setSteps(0);
    cur.agents.forEach((_, i) => setTimeout(() => setSteps(i + 1), 650 * (i + 1)));
    setTimeout(() => {
      setSteps(null);
      const top = sites[0];
      if (top.status === "alerte" && top.cost.savings >= client.alert_min_keur * 1000)
        setToast(`Alerte WhatsApp envoyée (simulation) · ${top.site} ${pct(top.event.p_shutdown)} ${frDate(top.event.date)} · ${eur(top.cost.savings)} en jeu`);
    }, 650 * (cur.agents.length + 1));
  };

  const alert = cur.status === "alerte";
  const unsure = cur.status === "incertain";

  return (
    <div className="min-h-screen bg-white">
      {/* ---------- barre du haut ---------- */}
      <header className="bg-night text-white">
        <div className="max-w-[1440px] mx-auto px-7 min-h-14 flex flex-wrap items-center gap-x-7 gap-y-2 py-2">
          <button onClick={() => setView("risques")} className="flex items-center gap-2.5" aria-label="Accueil Amont">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 20 L10 4 L13 10" fill="none" stroke="#fff" strokeWidth="2.2" /><path d="M11 20 C14 15 17 15 22 20" fill="none" stroke="#fff" strokeWidth="2.2" /></svg>
            <span className="label text-[13px] tracking-[.14em]">Amont</span>
          </button>
          <nav className="flex flex-wrap gap-1 flex-1" aria-label="Navigation">
            {NAV.map(([v, l]) => (
              <button key={v} onClick={() => setView(v)} className={`text-[14px] px-3.5 py-2 rounded-[4px] transition-colors ${view === v ? "bg-white/12 text-white" : "text-stone hover:text-white"}`}>
                {l}{v === "plan" && Object.keys(validated).length > 0 && <span className="ml-2 label text-signal">●</span>}
              </button>
            ))}
          </nav>
          <label className="label text-stone flex items-center gap-2">
            <span>{isLive() ? "Live" : "Simulation"}</span>
            <input type="date" value={date} min="2026-06-01" max="2026-09-20" onChange={(e) => { setDate(e.target.value); setValidated({}); }}
              className="bg-transparent border border-white/25 rounded-[4px] px-2 py-1.5 text-white label [color-scheme:dark]" />
          </label>
          <button onClick={() => setView("site")} className="label border border-white/25 rounded-[4px] px-3 py-2 hover:border-white">{client.name.replace(/ /g, "_")} · {client.mw} MW</button>
          <button onClick={analyse} className="label bg-white text-night rounded-[4px] px-4 py-2 hover:bg-sand">Analyser ↻</button>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-7 pt-10 pb-16 flex flex-col gap-10">
        {error && <p className="label text-signal-ink">{error}</p>}

        {/* =================== RISQUES =================== */}
        {view === "risques" && (
          <div className="fade flex flex-col gap-10">
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 flex flex-col justify-between gap-8">
                <div className="flex flex-col gap-5">
                  {alert && <Label dot="#D9531E" className="text-signal-ink">Alerte · prévue {cur.event.lead_days} jour{cur.event.lead_days > 1 ? "s" : ""} avant</Label>}
                  {unsure && <Label dot="#C08A2B" className="text-[#8C6420]">Incertain · validation humaine demandée</Label>}
                  {cur.status === "calme" && <Label dot="#3E8E5E" className="text-ok">Rien à signaler</Label>}
                  <h1 className="text-[46px] leading-[1.1] font-light tracking-[-0.01em] max-w-[760px]">
                    {cur.status === "calme"
                      ? <>Pas de risque d&apos;arrêt pour {cur.site} sur les 10 prochains jours.</>
                      : <>{pct(cur.event.p_shutdown)} de risque que {cur.site} s&apos;arrête {frDateLong(cur.event.date)}.</>}
                  </h1>
                  <p className="text-[17px] leading-relaxed font-light text-ink2 max-w-[560px]">
                    {cur.status === "calme"
                      ? <>La {cur.river} reste sous {cur.threshold_c} °C. Aucune action nécessaire.</>
                      : <>La {cur.river} dépasserait {cur.threshold_c} °C. La centrale devra baisser ou couper sa production, et le prix de l&apos;électricité montera partout en France.</>}
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-px bg-line border border-line rounded-[4px] overflow-hidden">
                  <Stat label="Sans rien faire" value={`+${eur(cur.cost.without)}`} sub="de surcoût attendu" />
                  <Stat label="Avec le plan" value={`+${eur(cur.cost.with)}`} sub="de surcoût attendu" />
                  <Stat label="Vous économisez" value={eur(cur.cost.savings)} sub={`entre ${eur(cur.cost.savings_min)} et ${eur(cur.cost.savings_max)}`} dark />
                </div>
              </div>
              <figure className="lg:col-span-5 relative rounded-[4px] overflow-hidden min-h-[420px] bg-sand m-0">
                <img src="/img/centrale.jpg" alt={`Centrale de ${cur.site} au bord de la ${cur.river}`} className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute left-4 top-4 flex flex-wrap gap-2">
                  <span className="label bg-night/60 text-white px-3 py-2 rounded-[4px] backdrop-blur-sm">{cur.site}_{cur.river}</span>
                  <span className="label bg-sand/90 text-ink px-3 py-2 rounded-[4px]">J-{cur.event.lead_days}</span>
                </div>
                <div className="absolute inset-x-4 bottom-4 bg-night/60 backdrop-blur-sm text-white rounded-[4px] p-4 grid grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1"><span className="label text-stone">Eau aujourd&apos;hui</span><span className="num text-[24px]">{deg(cur.temp_now)}</span></div>
                  <div className="flex flex-col gap-1"><span className="label text-stone">Pic prévu · {dotDate(cur.event.date)}</span><span className="num text-[24px]">{deg(Math.max(...cur.days.map((d) => d.q50)))}</span></div>
                  <div className="flex flex-col gap-1"><span className="label text-stone">Seuil légal</span><span className="num text-[24px]">{deg(cur.threshold_c)}</span></div>
                </div>
              </figure>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 flex flex-col">
                <Label className="mb-3">Plan recommandé</Label>
                {cur.actions.length === 0 && <p className="text-[15px] text-muted border-t border-line py-5">Aucune action : votre contrat actuel suffit.</p>}
                {cur.actions.map((a, i) => (
                  <div key={i} className={`flex items-center gap-5 py-4 px-1 border-t border-line hover:bg-sand2 ${i === cur.actions.length - 1 ? "border-b" : ""}`}>
                    <span className="label text-muted w-7">0{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[19px]">{a.title}</p>
                      <p className="label normal-case text-muted mt-1.5 tracking-normal text-[12px]">{(() => { const t = a.text.replace("Bonjour, nous souhaitons ", "").replace(" Merci de nous confirmer l'exécution.", ""); return t.charAt(0).toUpperCase() + t.slice(1); })()} → {a.to === "fournisseur" ? "fournisseur" : a.to === "infra" ? "équipe infra" : "agrégateur"}</p>
                    </div>
                    <button onClick={() => setView("plan")} aria-label={`Voir le message : ${a.title}`} className="size-9 rounded-full border border-[#D9D5CE] text-[18px] hover:border-ink">+</button>
                  </div>
                ))}
                {cur.actions.length > 0 && (validated[cur.site] ? (
                  <div className="mt-5 flex flex-wrap items-center gap-4 bg-sand rounded-[4px] px-4 py-3.5">
                    <span className="label">■ Plan validé · {cur.actions.length} messages prêts</span>
                    <button onClick={() => setView("plan")} className="ml-auto text-[14px] underline-offset-4 hover:underline">Ouvrir le plan d&apos;action →</button>
                  </div>
                ) : refusing ? (
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <span className="label text-muted mr-2">Pourquoi ?</span>
                    {["Déjà couvert", "Trop cher", "Pas d'accord avec la prévision"].map((r) => <Btn key={r} onClick={() => refuse(r)} className="!px-4 !h-10 text-[14px]">{r}</Btn>)}
                    <button onClick={() => setRefusing(false)} className="label text-muted ml-2 hover:text-ink">Annuler</button>
                  </div>
                ) : (
                  <div className="mt-5 flex flex-wrap items-center gap-2.5">
                    <Btn dark onClick={validate}>{unsure ? "Valider quand même" : "Valider le plan"}</Btn>
                    <Btn onClick={() => setRefusing(true)}>Refuser</Btn>
                    <span className="text-[13px] text-muted ml-2">Rien ne part sans votre clic.</span>
                  </div>
                ))}
                <p className="text-[13px] text-muted mt-5">L&apos;été dernier, Amont a vu venir 3 arrêts sur 4, en moyenne 4 jours avant.</p>
              </div>
              <div className="lg:col-span-5 bg-sand rounded-[4px] p-5 flex flex-col gap-3">
                <div className="flex justify-between items-center"><Label>France · centrales sur fleuve</Label><span className="label text-muted">Proba d&apos;arrêt · 10 j</span></div>
                <div className="h-[360px]"><FranceMap sites={sites} selected={cur.site} client={client} onSelect={setSelected} /></div>
              </div>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 flex flex-col gap-4">
                <div className="flex flex-wrap justify-between items-baseline gap-2"><Label>{cur.river} à {cur.site} · température de l&apos;eau</Label><span className="label text-muted">Timestral · q10-q90</span></div>
                <ForecastChart s={cur} />
                <div className="grid grid-cols-10 gap-px bg-line border border-line rounded-[4px] overflow-hidden">
                  {cur.days.map((d) => (
                    <div key={d.date} className="bg-white px-2 py-2.5 flex flex-col gap-1.5">
                      <span className="label text-muted text-[10px]">{dotDate(d.date)}</span>
                      <span className="num text-[16px]" style={{ color: d.p_over >= 0.5 ? "#B8441A" : "#322D2A" }}>{Math.round(d.p_over * 100)}%</span>
                      <span className="h-[3px] bg-line"><span className="block h-full" style={{ width: `${d.p_over * 100}%`, background: d.p_over >= 0.5 ? "#D9531E" : "#322D2A" }} /></span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="lg:col-span-5 flex flex-col">
                <Label className="mb-3">Centrales surveillées</Label>
                {sites.map((s, i) => (
                  <button key={s.site} onClick={() => { setSelected(s.site); setRefusing(false); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                    className={`text-left flex items-center gap-4 py-3.5 px-2 border-t border-line hover:bg-sand2 ${i === sites.length - 1 ? "border-b" : ""} ${s.site === cur.site ? "bg-sand2" : ""}`}>
                    <span className="size-2.5 shrink-0" style={{ background: s.status === "alerte" ? "#D9531E" : "#322D2A" }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[17px]">{s.site}</p>
                      <p className="label text-muted mt-1">{s.river} · {s.status === "alerte" ? `arrêt probable ${dotDate(s.event.date)}` : s.status === "incertain" ? "à surveiller" : "rien à signaler"} · {deg(s.temp_now)}</p>
                    </div>
                    <span className="w-24 h-1 bg-line rounded-full overflow-hidden"><span className="block h-full" style={{ width: `${s.event.p_shutdown * 100}%`, background: s.status === "alerte" ? "#D9531E" : "#322D2A" }} /></span>
                    <span className="num text-[22px] w-16 text-right">{pct(s.event.p_shutdown)}</span>
                  </button>
                ))}
                <p className="label text-muted mt-3 normal-case tracking-normal">{cur.sources} · {cur.fetched_at}</p>
              </div>
            </section>
          </div>
        )}

        {/* =================== PLAN D'ACTION =================== */}
        {view === "plan" && (
          <div className="fade grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 flex flex-col gap-6">
              <div className="flex flex-col gap-4">
                <Label>Plan d&apos;action · {cur.site} · {frDate(cur.event.date)}</Label>
                <h1 className="text-[42px] leading-[1.1] font-light">{validated[cur.site] ? `${cur.actions.length} messages prêts. Rien ne part sans votre clic.` : "Validez d'abord le plan."}</h1>
                <p className="text-[16px] font-light text-ink2">Envois en bac à sable pour la démo : chaque message est enregistré dans ClickHouse (table outbox), aucun n&apos;est réellement envoyé.</p>
              </div>
              {!validated[cur.site] ? (
                <div><Btn dark onClick={() => setView("risques")}>Revenir au risque</Btn></div>
              ) : (
                <>
                  {cur.actions.map((a, i) => {
                    const key = `${cur.site}-${i}`;
                    const sent = sentFor(cur.site).has(a.title);
                    const text = drafts[key] ?? a.text;
                    return (
                      <article key={key} className="border border-line rounded-[4px] p-5 flex flex-col gap-3.5">
                        <div className="flex items-center gap-4">
                          <span className="label text-muted">0{i + 1}</span>
                          <h2 className="text-[20px] flex-1">{a.title}</h2>
                          <span className={`label px-2.5 py-1.5 rounded-[4px] ${sent ? "bg-[#E4F0E8] text-ok" : "bg-sand text-ink2"}`}>{sent ? "Envoyé" : "Brouillon"}</span>
                        </div>
                        <p className="label text-muted normal-case tracking-normal text-[12px]">À : {dest[a.to]}</p>
                        {editing[key] ? (
                          <textarea value={text} onChange={(e) => setDrafts({ ...drafts, [key]: e.target.value })} rows={3} aria-label={`Message : ${a.title}`}
                            className="w-full border border-[#D9D5CE] rounded-[4px] p-3 text-[15px] leading-relaxed focus:outline-none focus:border-ink" />
                        ) : (
                          <p className="text-[16px] leading-relaxed font-light bg-sand2 rounded-[4px] p-4">« {text} »</p>
                        )}
                        {!sent && (
                          <div className="flex gap-2.5">
                            <Btn onClick={() => setEditing({ ...editing, [key]: !editing[key] })}>{editing[key] ? "Terminer" : "Modifier"}</Btn>
                            <Btn dark onClick={() => send(i)}>Envoyer</Btn>
                          </div>
                        )}
                      </article>
                    );
                  })}
                  {sentFor(cur.site).size < cur.actions.length ? (
                    <div><Btn onClick={() => cur.actions.forEach((a, i) => { if (!sentFor(cur.site).has(a.title)) send(i); })}>Tout envoyer</Btn></div>
                  ) : (
                    <div className="bg-sand rounded-[4px] px-4 py-3.5 flex items-center gap-4"><span className="label">■ Plan envoyé</span><button onClick={() => setView("historique")} className="ml-auto text-[14px] hover:underline">Voir l&apos;historique →</button></div>
                  )}
                </>
              )}
            </div>
            <aside className="lg:col-span-4 bg-sand rounded-[4px] p-6 flex flex-col gap-4 self-start">
              <Label>Votre site</Label>
              <img src="/img/datacenter.jpg" alt="" aria-hidden="true" className="w-full h-[220px] object-contain" />
              <p className="text-[26px] font-light">{client.name}</p>
              <div className="grid grid-cols-3 gap-3 border-t border-[#D9D5CE] pt-4">
                <div><p className="label text-muted">Conso</p><p className="num text-[22px] mt-1">{client.mw} MW</p></div>
                <div><p className="label text-muted">Prix fixe</p><p className="num text-[22px] mt-1">{client.covered_pct} %</p></div>
                <div><p className="label text-muted">Exposé</p><p className="num text-[22px] mt-1">{exposed} MW</p></div>
              </div>
              <div className="border-t border-[#D9D5CE] pt-4 flex justify-between"><span className="label text-muted">Économie visée</span><span className="num text-[22px]">{eur(cur.cost.savings)}</span></div>
            </aside>
          </div>
        )}

        {/* =================== PRÉVISIONS =================== */}
        {view === "previsions" && (
          <div className="fade grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 flex flex-col gap-5">
              <Label>Prévisions · 10 jours · Timestral</Label>
              <div className="flex flex-wrap gap-2">
                {sites.map((s) => (
                  <button key={s.site} onClick={() => setSelected(s.site)} className={`label px-3 py-2 rounded-[4px] border ${s.site === cur.site ? "bg-night text-white border-night" : "border-[#D9D5CE] hover:border-ink"}`}>{s.site} · {pct(s.event.p_shutdown)}</button>
                ))}
              </div>
              <h1 className="text-[40px] leading-[1.1] font-light">{cur.river} à {cur.site} : {deg(cur.temp_now)} aujourd&apos;hui, seuil à {cur.threshold_c} °C.</h1>
              <ForecastChart s={cur} />
              <div className="border-t border-line">
                {cur.days.map((d) => (
                  <div key={d.date} className="flex items-center gap-4 py-2.5 border-b border-line">
                    <span className="w-28 text-[15px]">{frDate(d.date)}</span>
                    <span className="label text-muted w-44">{deg(d.q10)} – {deg(d.q90)}</span>
                    <span className="flex-1 h-1 bg-line"><span className="block h-full" style={{ width: `${d.p_over * 100}%`, background: d.p_over >= 0.5 ? "#D9531E" : "#322D2A" }} /></span>
                    <span className="num text-[18px] w-16 text-right">{pct(d.p_over)}</span>
                  </div>
                ))}
              </div>
            </div>
            <aside className="lg:col-span-4 bg-sand rounded-[4px] p-6 flex flex-col gap-4 self-start">
              <img src="/img/riviere.jpg" alt="" aria-hidden="true" className="w-full" />
              <Label>Comment on prévoit</Label>
              <p className="text-[15px] font-light leading-relaxed text-ink2">Timestral prévoit la température de l&apos;eau à partir des 14 derniers jours (Hub&apos;Eau) et des prévisions météo émises le jour même (Open-Meteo), sans regarder le futur. La probabilité vient des quantiles q10 à q90.</p>
            </aside>
          </div>
        )}

        {/* =================== HISTORIQUE =================== */}
        {view === "historique" && (
          <div className="fade flex flex-col gap-6 max-w-[980px]">
            <Label>Historique · décisions et messages</Label>
            <h1 className="text-[40px] font-light">Tout ce qui a été validé ou envoyé.</h1>
            {outbox.length === 0 && decisions.length === 0 && <p className="text-muted">Aucune décision pour l&apos;instant.</p>}
            <div className="border-t border-line">
              {outbox.map((o) => (
                <div key={o.id} className="py-4 border-b border-line flex gap-5">
                  <span className="label text-muted w-14 pt-1">{o.at}</span>
                  <div className="flex-1"><p className="text-[17px]">{o.title} · {o.site}</p><p className="label text-muted normal-case tracking-normal mt-1">À : {o.to}</p><p className="text-[15px] font-light mt-2">« {o.text} »</p></div>
                  <span className="label bg-[#E4F0E8] text-ok px-2.5 py-1.5 rounded-[4px] self-start">{o.status}</span>
                </div>
              ))}
              {decisions.map((d, i) => (
                <div key={i} className="py-3.5 border-b border-line flex gap-5 items-center">
                  <span className="label text-muted w-14">{d.at}</span>
                  <p className="flex-1 text-[16px]">Plan {d.action} · {d.site}{d.reason ? ` · ${d.reason}` : ""}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =================== PREUVES =================== */}
        {view === "preuves" && (
          <div className="fade flex flex-col gap-8">
            <div className="flex flex-col gap-3"><Label>Preuves · backtest été 2026 · données non vues</Label><h1 className="text-[42px] font-light">Amont aurait vu venir 3 arrêts sur 4.</h1><p className="text-muted text-[14px]">Chiffres de démonstration, à remplacer par les résultats SQL du back.</p></div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line rounded-[4px] overflow-hidden">
              <Stat label="Arrêts vus venir" value="3 / 4" sub="été 2026" />
              <Stat label="Avance moyenne" value="4 j" sub="avant l'annonce EDF" />
              <Stat label="Erreur moyenne J+5" value="0,6 °C" sub="vs 1,4 °C persistance" />
              <Stat label="Couverture q10-q90" value="81 %" sub="cible 80 %" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <div className="border-t border-line">
                {[["Golfech", "vu 4 jours avant"], ["Bugey", "vu 3 jours avant"], ["Nogent-sur-Seine", "vu 2 jours avant"], ["Chooz", "pas d'arrêt, pas d'alerte"]].map(([a, b]) => (
                  <div key={a} className="flex justify-between py-3.5 border-b border-line"><span className="text-[17px]">{a}</span><span className="label text-muted">{b}</span></div>
                ))}
              </div>
              <div className="flex flex-col gap-4">
                <Label>Coût de l&apos;été · site de 50 MW</Label>
                {[["Attendre l'annonce", 412, "#BFB8B5"], ["Suivre Amont", 318, "#322D2A"]].map(([l, v, c]) => (
                  <div key={l as string} className="flex items-center gap-4"><span className="w-40 text-[15px]">{l}</span><span className="flex-1 h-2 bg-line"><span className="block h-full" style={{ width: `${((v as number) / 412) * 100}%`, background: c as string }} /></span><span className="num text-[22px] w-24 text-right">{v} k€</span></div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* =================== MON SITE =================== */}
        {view === "site" && (
          <SiteForm client={client} onSave={(c) => { setClient(c); setValidated({}); setView("risques"); setToast("Site enregistré."); }} />
        )}

        {/* ---------- agents ---------- */}
        <section className="bg-sand rounded-[4px] px-5 py-4 flex flex-wrap items-center gap-x-7 gap-y-3">
          <span className="label">Comment Amont a décidé</span>
          {cur.agents.map((a) => (
            <span key={a.name} title={a.message} className="label text-ink2 flex items-center gap-2"><span className="size-1.5 rounded-full" style={{ background: a.status === "ok" ? "#3E8E5E" : "#C08A2B" }} />{a.name}</span>
          ))}
          <a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="label ml-auto hover:underline">Trace Langfuse ↗ · {cur.latency_s.toString().replace(".", ",")} s · {cur.cost_eur.toFixed(3).replace(".", ",")} €</a>
        </section>
      </main>

      {/* ---------- analyse en cours ---------- */}
      {steps !== null && (
        <div className="fixed right-6 top-20 w-[380px] bg-white border border-line rounded-[4px] shadow-[0_12px_40px_rgba(0,0,0,.12)] p-5 flex flex-col gap-3 fade z-50">
          <Label>Analyse en cours · {date}</Label>
          {cur.agents.map((a, i) => (
            <div key={a.name} className={`flex gap-3 items-start transition-opacity ${i < steps ? "opacity-100" : "opacity-30"}`}>
              <span className="size-1.5 rounded-full mt-2" style={{ background: i < steps ? (a.status === "ok" ? "#3E8E5E" : "#C08A2B") : "#BFB8B5" }} />
              <div><p className="text-[15px]">{a.name}</p><p className="text-[13px] text-muted">{a.message}</p></div>
            </div>
          ))}
        </div>
      )}
      {toast && <div className="fixed bottom-6 right-6 max-w-[460px] bg-night text-white rounded-[4px] px-5 py-4 text-[14px] fade z-50">{toast}</div>}
    </div>
  );
}

function SiteForm({ client, onSave }: { client: Client; onSave: (c: Client) => void }) {
  const [c, setC] = useState(client);
  const F = ({ k, label, type = "text" }: { k: keyof Client; label: string; type?: string }) => (
    <label className="flex flex-col gap-1.5">
      <span className="label text-muted">{label}</span>
      <input type={type} value={String(c[k])} onChange={(e) => setC({ ...c, [k]: type === "number" ? Number(e.target.value) : e.target.value })}
        className="h-11 border border-[#D9D5CE] rounded-[4px] px-3 text-[15px] focus:outline-none focus:border-ink" />
    </label>
  );
  return (
    <div className="fade grid grid-cols-1 lg:grid-cols-12 gap-8">
      <div className="lg:col-span-7 flex flex-col gap-6">
        <div className="flex flex-col gap-3"><Label>Mon site</Label><h1 className="text-[42px] font-light">Rempli une fois. Sert à calculer votre coût et à rédiger les messages.</h1></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {F({ k: "name", label: "Nom du site" })}
          {F({ k: "mw", label: "Consommation (MW)", type: "number" })}
          {F({ k: "covered_pct", label: "Déjà à prix fixe (%)", type: "number" })}
          {F({ k: "contract_price", label: "Prix du contrat (€/MWh)", type: "number" })}
          {F({ k: "supplier", label: "Fournisseur ou courtier" })}
          {F({ k: "supplier_email", label: "Mail fournisseur" })}
          {F({ k: "infra_email", label: "Mail équipe infra" })}
          {F({ k: "aggregator_email", label: "Mail agrégateur" })}
          {F({ k: "whatsapp", label: "Alertes WhatsApp" })}
          {F({ k: "alert_min_keur", label: "Alerter au-delà de (k€)", type: "number" })}
        </div>
        <label className="flex items-center gap-3 text-[15px]"><input type="checkbox" checked={c.has_aggregator} onChange={(e) => setC({ ...c, has_aggregator: e.target.checked })} className="size-4 accent-[#171717]" />J&apos;ai un agrégateur d&apos;effacement</label>
        <div><Btn dark onClick={() => onSave(c)}>Enregistrer</Btn></div>
      </div>
      <aside className="lg:col-span-5 bg-sand rounded-[4px] p-6 self-start"><img src="/img/datacenter.jpg" alt="" aria-hidden="true" className="w-full" /></aside>
    </div>
  );
}
