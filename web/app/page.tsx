"use client";
import { useEffect, useMemo, useState } from "react";
import FranceMap from "@/components/FranceMap";
import ForecastChart from "@/components/ForecastChart";
import { BigNumber, Label, Pill, PlusIcon } from "@/components/ui";
import { getRun, isLive, saveDecision, saveOutbox } from "@/lib/api";
import { DEFAULT_CLIENT, type Client, type Decision, type OutboxItem, type Run, type Site } from "@/lib/types";
import { deg, dotDate, eur, frDate, frDateLong, now, pct } from "@/lib/format";

const NAV: [string, string][] = [
  ["risque", "Risque"], ["prevision", "Prévision"], ["plan", "Plan d'action"],
  ["carte", "Carte"], ["preuves", "Preuves"], ["historique", "Historique"],
];
const DEST_LABEL = { fournisseur: "Fournisseur", infra: "Équipe infra", agregateur: "Agrégateur" } as const;
const SIGNAL = "#D9531E", AMBER = "#C08A2B", INK = "#322D2A";

const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });

export default function Page() {
  const [date, setDate] = useState("2026-07-08");
  const [client, setClient] = useState<Client>(DEFAULT_CLIENT);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [validated, setValidated] = useState<Record<string, boolean>>({});
  const [refusing, setRefusing] = useState(false);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [steps, setSteps] = useState<number | null>(null);
  const [toast, setToast] = useState("");
  const [panel, setPanel] = useState(false);
  const [active, setActive] = useState("");
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let ok = true;
    getRun(date, client).then((r) => { if (ok) { setRun(r); setError(""); } }).catch((e) => setError(String(e)));
    return () => { ok = false; };
  }, [date, client]);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > window.innerHeight - 120);
      let cur = "";
      for (const [id] of NAV) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 140) cur = id; }
      setActive(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [run]);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(""), 4500); return () => clearTimeout(t); } }, [toast]);

  const sites = useMemo(() => (run ? [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown) : []), [run]);
  const cur: Site | undefined = sites.find((s) => s.site === selected) ?? sites[0];

  if (!cur) return <div className="min-h-screen grid place-items-center"><Label className="text-muted">{error || "Chargement des prévisions…"}</Label></div>;

  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const dest = { fournisseur: `${client.supplier} · ${client.supplier_email}`, infra: `Équipe infra · ${client.infra_email}`, agregateur: `Agrégateur · ${client.aggregator_email}` };
  const sent = new Set(outbox.filter((o) => o.site === cur.site).map((o) => o.title));
  const alert = cur.status === "alerte", unsure = cur.status === "incertain", calm = cur.status === "calme";
  const statusDot = alert ? SIGNAL : unsure ? AMBER : "#fff";
  const peak = Math.max(...cur.days.map((d) => d.q50));
  const isValidated = !!validated[cur.site];

  const pick = (site: string) => { setSelected(site); setRefusing(false); };
  const validate = () => {
    setValidated({ ...validated, [cur.site]: true });
    const d: Decision = { site: cur.site, action: "validé", at: now() };
    setDecisions([d, ...decisions]); saveDecision(d);
    setToast(`Plan validé pour ${cur.site}. ${cur.actions.length} messages prêts à partir.`);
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
    setEditing((e) => ({ ...e, [`${cur.site}-${i}`]: false }));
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

  return (
    <div className="bg-white">
      {/* ================= NAVIGATION ================= */}
      <div className="fixed inset-x-0 top-0 z-40 p-3 md:p-4 flex items-start justify-between gap-3 pointer-events-none">
        <div className="glass pointer-events-auto rounded-full h-12 pl-4 pr-1.5 flex items-center gap-3 text-white">
          <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center gap-2" aria-label="Haut de page Amont">
            <Logo />
            <span className="label text-[13px] tracking-[.16em]">Amont</span>
          </button>
          <span className="w-px h-5 bg-white/20 hidden sm:block" />
          <label className="label text-stone hidden sm:flex items-center gap-2">
            <span className="flex items-center gap-1.5"><span className={`size-1.5 rounded-full ${isLive() ? "bg-ok pulse" : "bg-stone"}`} />{isLive() ? "Live" : "Simulation"}</span>
            <input type="date" value={date} min="2026-06-01" max="2026-09-20" aria-label="Date de simulation"
              onChange={(e) => { setDate(e.target.value); setValidated({}); }}
              className="bg-transparent text-white label [color-scheme:dark] outline-none" />
          </label>
          <button onClick={() => setPanel(true)} className="label h-9 px-3.5 rounded-full border border-white/20 hover:bg-white/10 hidden md:block">{client.name} · {client.mw} MW</button>
        </div>
        <nav className="glass pointer-events-auto rounded-full h-12 pl-2 pr-1.5 flex items-center gap-1 text-white" aria-label="Sections">
          {NAV.map(([id, l]) => (
            <button key={id} onClick={() => go(id)}
              className={`hidden lg:block text-[14px] px-3.5 h-9 rounded-full transition-colors ${active === id ? "bg-white/15 text-white" : "text-white/75 hover:text-white"}`}>
              {l}{id === "plan" && Object.keys(validated).length > 0 && <span className="ml-1.5 text-signal-soft">●</span>}
            </button>
          ))}
          <Pill variant="white" onClick={analyse} className="!h-9 ml-1">Analyser ↻</Pill>
        </nav>
      </div>

      {/* ================= HERO ================= */}
      <header className="relative h-[100svh] min-h-[680px] overflow-hidden bg-coal text-white">
        <img src="/img/centrale.jpg" alt={`Centrale de ${cur.site} au bord de la ${cur.river}`} className="photo absolute inset-0 w-full h-full object-cover scale-[1.02]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(15,14,18,.35)_0%,rgba(15,14,18,0)_30%,rgba(15,14,18,.15)_55%,rgba(15,14,18,.82)_100%)]" />
        <div key={cur.site + date} className="fade absolute inset-x-0 bottom-0 px-5 md:px-10 pb-8 md:pb-12 flex flex-col lg:flex-row lg:items-end gap-8 justify-between">
          <div className="flex flex-col gap-6 max-w-[920px]">
            <Label dot={statusDot} className="text-white/85">
              {alert ? `Alerte · prévue ${cur.event.lead_days} jour${cur.event.lead_days > 1 ? "s" : ""} avant` : unsure ? "Incertain · validation humaine demandée" : "Rien à signaler sur 10 jours"}
            </Label>
            <h1 className="font-light text-[clamp(40px,5vw,76px)] leading-[1.02] tracking-[-0.025em]">
              {calm
                ? <>Pas de risque d&apos;arrêt pour {cur.site} sur les 10 prochains jours.</>
                : <>{pct(cur.event.p_shutdown)} de risque que {cur.site} s&apos;arrête {frDateLong(cur.event.date)}.</>}
            </h1>
            <p className="text-[17px] leading-relaxed font-light text-white/80 max-w-[620px]">
              {calm
                ? <>La {cur.river} reste sous {cur.threshold_c} °C. Votre contrat actuel suffit, aucune action.</>
                : <>La {cur.river} dépasserait {cur.threshold_c} °C. La centrale devra baisser ou couper sa production et le prix de l&apos;électricité montera partout en France.</>}
            </p>
            <div className="flex flex-wrap gap-2.5">
              {!calm && <Pill variant="white" arrow onClick={() => go("plan")}>Voir le plan d&apos;action</Pill>}
              <Pill variant="glass" onClick={() => go("prevision")}>Prévision 10 jours</Pill>
            </div>
          </div>

          <aside className="glass rounded-[18px] p-5 w-full lg:w-[380px] shrink-0 flex flex-col gap-5 border border-white/10">
            <div className="flex items-center justify-between">
              <Label dot={statusDot} className="text-white/85">{cur.site} · {cur.river}</Label>
              {!calm && <span className="label text-white/60">J-{cur.event.lead_days}</span>}
            </div>
            <div className="flex flex-col gap-1">
              <span className="label text-white/60">{calm ? "Proba d'arrêt · 10 jours" : "Vous économisez"}</span>
              <span className="num text-[64px] leading-none">{calm ? pct(cur.event.p_shutdown) : eur(cur.cost.savings)}</span>
              <span className="label text-white/50 normal-case tracking-normal text-[12px]">{calm ? `Aucun surcoût attendu · ${client.name}` : `entre ${eur(cur.cost.savings_min)} et ${eur(cur.cost.savings_max)} · ${client.name}`}</span>
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-white/15 pt-4">
              <TempCell label="Eau auj." value={deg(cur.temp_now)} />
              <TempCell label={`Pic · ${dotDate(cur.event.date)}`} value={deg(peak)} hot={peak > cur.threshold_c} />
              <TempCell label="Seuil" value={deg(cur.threshold_c)} />
            </div>
          </aside>
        </div>
      </header>

      <main>
        {error && <p className="label text-signal-ink px-10 pt-6">{error}</p>}

        {/* ================= RISQUE ================= */}
        <section id="risque" className="px-5 md:px-10 pt-28 md:pt-36 pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <Label className="lg:col-span-5">Le risque · {client.name}</Label>
            <p className="statement lg:col-span-7 max-w-[820px]">
              Amont prévoit à 10 jours l&apos;arrêt des centrales nucléaires refroidies par un fleuve, dit à votre data center combien cela va lui coûter, et prépare trois actions qu&apos;un humain valide avant envoi.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-20 md:mt-28">
            <figure className="lg:col-span-5 m-0 bg-sand rounded-[18px] overflow-hidden relative aspect-[4/3.4] lg:aspect-auto lg:min-h-[560px]">
              <img src="/img/datacenter.jpg" alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-contain p-8 mix-blend-multiply" />
              <div className="absolute left-5 right-5 bottom-5 flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="label text-muted">Votre site</span>
                  <span className="text-[24px] font-light">{client.name}</span>
                </div>
                <Pill variant="dark" arrow onClick={() => setPanel(true)}>Mon site</Pill>
              </div>
            </figure>
            <div className="lg:col-span-6 lg:col-start-7 flex flex-col">
              {[
                { v: `+${eur(cur.cost.without)}`, c: "Surcoût attendu sans rien faire", t: alert ? "signal" as const : "ink" as const },
                { v: `+${eur(cur.cost.with)}`, c: "Surcoût attendu avec le plan Amont", t: "ink" as const },
                { v: eur(cur.cost.savings), c: `Économie · fourchette ${eur(cur.cost.savings_min)} – ${eur(cur.cost.savings_max)}`, t: "ink" as const },
              ].map((n, i) => (
                <div key={i} className={`py-7 ${i ? "border-t border-line" : ""}`}><BigNumber value={n.v} caption={n.c} tone={n.t} /></div>
              ))}
              <div className="grid grid-cols-3 gap-6 border-t border-line pt-7">
                <MiniStat label="Consommation" value={`${client.mw} MW`} />
                <MiniStat label="Déjà à prix fixe" value={`${client.covered_pct} %`} />
                <MiniStat label="Exposé au marché" value={`${exposed} MW`} />
              </div>
            </div>
          </div>
        </section>

        {/* ================= PRÉVISION ================= */}
        <section id="prevision" className="mx-2 md:mx-3 bg-sand rounded-[28px] md:rounded-[48px] px-5 md:px-10 py-16 md:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
            <div className="lg:col-span-7 flex flex-col gap-6 min-w-0">
              <Label>Prévision · 10 jours · Timestral</Label>
              <p className="statement max-w-[640px]">{cur.river} à {cur.site} : {deg(cur.temp_now)} aujourd&apos;hui, seuil légal à {cur.threshold_c} °C.</p>
              <div className="bg-white rounded-[18px] p-5 md:p-6 flex flex-col gap-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="label text-muted">Température de l&apos;eau · observée puis prévue</span>
                  <span className="label text-muted flex items-center gap-4">
                    <span className="flex items-center gap-1.5"><span className="w-4 h-px bg-ink" />Médiane</span>
                    <span className="flex items-center gap-1.5"><span className="w-4 h-2 bg-ink/10" />q10–q90</span>
                  </span>
                </div>
                <ForecastChart s={cur} />
              </div>
              <div className="grid grid-cols-5 md:grid-cols-10 gap-1.5">
                {cur.days.map((d) => {
                  const hot = d.p_over >= 0.5;
                  return (
                    <div key={d.date} className={`rounded-[10px] px-2.5 py-3 flex flex-col gap-2 ${hot ? "bg-white ring-1 ring-signal/40" : "bg-white/60"}`}>
                      <span className="label text-muted text-[10px]">{dotDate(d.date)}</span>
                      <span className={`num text-[20px] leading-none ${hot ? "text-signal-ink" : ""}`}>{Math.round(d.p_over * 100)}%</span>
                      <span className="h-[3px] bg-line rounded-full overflow-hidden"><span className="block h-full" style={{ width: `${d.p_over * 100}%`, background: hot ? SIGNAL : INK }} /></span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col">
              <Label className="mb-6">Centrales surveillées · proba d&apos;arrêt</Label>
              <div className="border-t border-[#D6D1C9]">
                {sites.map((s) => {
                  const open = s.site === cur.site;
                  const dot = s.status === "alerte" ? SIGNAL : s.status === "incertain" ? AMBER : INK;
                  return (
                    <div key={s.site} className="border-b border-[#D6D1C9]">
                      <button onClick={() => pick(s.site)} aria-expanded={open} className="w-full text-left flex items-center gap-4 py-5">
                        <span className="size-2 shrink-0" style={{ background: dot }} />
                        <span className={`flex-1 text-[22px] font-light ${open ? "" : "text-ink2"}`}>{s.site}</span>
                        <span className={`num text-[26px] ${s.status === "alerte" ? "text-signal-ink" : ""}`}>{pct(s.event.p_shutdown)}</span>
                        <PlusIcon open={open} />
                      </button>
                      {open && (
                        <div className="fade pb-6 pl-6 pr-12 flex flex-col gap-4">
                          <p className="label text-ink2 leading-relaxed">
                            {s.river} · eau {deg(s.temp_now)} · pic {deg(Math.max(...s.days.map((d) => d.q50)))} le {dotDate(s.event.date)} ·{" "}
                            {s.status === "alerte" ? "arrêt probable" : s.status === "incertain" ? "à surveiller, validation humaine" : "rien à signaler"}
                          </p>
                          <div className="h-1 bg-[#D6D1C9] rounded-full overflow-hidden"><span className="block h-full" style={{ width: `${s.event.p_shutdown * 100}%`, background: dot }} /></div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="label text-muted normal-case tracking-normal mt-6">{cur.sources} · {cur.fetched_at}</p>
            </div>
          </div>
        </section>

        {/* ================= PLAN D'ACTION ================= */}
        <section id="plan" className="px-5 md:px-10 pt-28 md:pt-36 pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <Label className="lg:col-span-5">Plan d&apos;action · {cur.site} · {frDate(cur.event.date)}</Label>
            <div className="lg:col-span-7 flex flex-col gap-8">
              <p className="statement max-w-[760px]">
                {calm ? "Aucune action : votre contrat actuel suffit."
                  : isValidated ? `Plan validé. ${cur.actions.length} messages prêts, rien ne part sans votre clic.`
                  : `${cur.actions.length} actions préparées pour éviter ${eur(cur.cost.savings)} de surcoût. Un humain valide avant tout envoi.`}
              </p>
              {!calm && (
                isValidated ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="label bg-sand rounded-full h-10 px-4 inline-flex items-center gap-2"><span className="size-1.5 rounded-full bg-ok" />Validé · {sent.size}/{cur.actions.length} envoyés</span>
                    {sent.size < cur.actions.length && <Pill variant="light" onClick={() => cur.actions.forEach((a, i) => { if (!sent.has(a.title)) send(i); })}>Tout envoyer</Pill>}
                  </div>
                ) : refusing ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="label text-muted mr-2">Pourquoi ?</span>
                    {["Déjà couvert", "Trop cher", "Pas d'accord avec la prévision"].map((r) => <Pill key={r} variant="light" onClick={() => refuse(r)}>{r}</Pill>)}
                    <button onClick={() => setRefusing(false)} className="label text-muted ml-2 hover:text-ink">Annuler</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Pill arrow onClick={validate}>{unsure ? "Valider quand même" : "Valider le plan"}</Pill>
                    <Pill variant="light" onClick={() => setRefusing(true)}>Refuser</Pill>
                    <span className="text-[13px] text-muted ml-2">Envois en bac à sable : chaque message est tracé dans ClickHouse, aucun ne part réellement.</span>
                  </div>
                )
              )}
            </div>
          </div>

          {!calm && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-16">
              {cur.actions.map((a, i) => {
                const key = `${cur.site}-${i}`;
                const done = sent.has(a.title);
                const text = drafts[key] ?? a.text;
                return (
                  <article key={key} className={`rounded-[18px] p-6 flex flex-col gap-5 min-h-[360px] transition-colors ${done ? "bg-sand2" : "bg-sand"}`}>
                    <div className="flex items-center justify-between">
                      <span className="label text-muted">0{i + 1} · {DEST_LABEL[a.to]}</span>
                      <span className={`label rounded-full px-3 h-7 inline-flex items-center gap-1.5 ${done ? "bg-white text-ok" : "bg-white/70 text-ink2"}`}>
                        <span className={`size-1.5 rounded-full ${done ? "bg-ok" : "bg-stone"}`} />{done ? "Envoyé" : isValidated ? "Prêt" : "Brouillon"}
                      </span>
                    </div>
                    <h3 className="text-[28px] font-light leading-tight">{a.title}</h3>
                    <p className="label text-muted normal-case tracking-normal text-[12px]">À : {dest[a.to]}</p>
                    {editing[key] ? (
                      <textarea value={text} onChange={(e) => setDrafts({ ...drafts, [key]: e.target.value })} rows={5} aria-label={`Message : ${a.title}`}
                        className="flex-1 w-full bg-white border border-[#D9D5CE] rounded-[12px] p-4 text-[15px] leading-relaxed focus:outline-none focus:border-ink resize-none" />
                    ) : (
                      <p className="flex-1 text-[16px] leading-relaxed font-light bg-white rounded-[12px] p-4">« {text} »</p>
                    )}
                    {!done && (
                      <div className="flex gap-2">
                        <Pill variant="light" onClick={() => setEditing({ ...editing, [key]: !editing[key] })}>{editing[key] ? "Terminer" : "Modifier"}</Pill>
                        <Pill arrow disabled={!isValidated} onClick={() => send(i)}>Envoyer</Pill>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <p className="text-[13px] text-muted mt-6">L&apos;été dernier, Amont a vu venir 3 arrêts sur 4, en moyenne 4 jours avant l&apos;annonce.</p>
        </section>

        {/* ================= CARTE ================= */}
        <section id="carte" className="px-2 md:px-3 pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 md:gap-3">
            <div className="relative bg-sand rounded-[28px] md:rounded-[40px] overflow-hidden min-h-[520px] lg:min-h-[680px] p-6 md:p-10 flex flex-col">
              <div className="flex justify-between items-start gap-4">
                <Label>France · centrales sur fleuve</Label>
                <span className="label text-muted">Clic = détail</span>
              </div>
              <div className="flex-1 min-h-[380px] mt-4"><FranceMap sites={sites} selected={cur.site} client={client} onSelect={pick} /></div>
              <div className="flex justify-center"><Pill variant="dark" arrow onClick={() => go("prevision")}>{cur.site} · {pct(cur.event.p_shutdown)}</Pill></div>
            </div>
            <div className="relative bg-sand rounded-[28px] md:rounded-[40px] overflow-hidden min-h-[520px] lg:min-h-[680px] p-6 md:p-10 flex flex-col">
              <Label>Comment on prévoit</Label>
              <img src="/img/riviere.jpg" alt="" aria-hidden="true" className="flex-1 min-h-0 w-full object-contain mix-blend-multiply my-6 max-h-[380px] self-center" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end">
                <p className="text-[20px] font-light leading-snug">14 jours de mesures Hub&apos;Eau + la météo émise le jour même. Jamais le futur.</p>
                <p className="label text-ink2 leading-relaxed">Timestral prévoit la température de l&apos;eau à 10 jours. La probabilité d&apos;arrêt vient des quantiles q10 à q90 comparés au seuil légal de {cur.threshold_c} °C.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ================= PREUVES ================= */}
        <section id="preuves" className="px-5 md:px-10 pt-12 pb-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <Label className="lg:col-span-5">Preuves · backtest été 2026 · données non vues</Label>
            <div className="lg:col-span-7 flex flex-col gap-4">
              <p className="statement max-w-[760px]">Rejoué sur l&apos;été 2026, Amont aurait vu venir 3 arrêts sur 4, en moyenne 4 jours avant l&apos;annonce.</p>
              <p className="text-[13px] text-muted">Chiffres de démonstration, à remplacer par les résultats SQL du back.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-12 mt-20 border-t border-line pt-10">
            <BigNumber size="md" value="3 / 4" caption="Arrêts vus venir · été 2026" />
            <BigNumber size="md" value="4 j" caption="Avance moyenne sur EDF" />
            <BigNumber size="md" value="0,6 °C" caption="Erreur J+5 · 1,4 °C persistance" />
            <BigNumber size="md" value="81 %" caption="Couverture q10–q90 · cible 80 %" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 mt-20">
            <div>
              <Label className="mb-4">Par centrale</Label>
              <div className="border-t border-line">
                {[["Golfech", "vu 4 jours avant", true], ["Bugey", "vu 3 jours avant", true], ["Nogent-sur-Seine", "vu 2 jours avant", true], ["Chooz", "pas d'arrêt, pas d'alerte", false]].map(([a, b, hit]) => (
                  <div key={a as string} className="flex items-center gap-4 py-4 border-b border-line">
                    <span className="size-2" style={{ background: hit ? INK : "#BFB8B5" }} />
                    <span className="flex-1 text-[20px] font-light">{a}</span>
                    <span className="label text-muted">{b}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <Label className="mb-4">Coût de l&apos;été · site de 50 MW</Label>
              <div className="flex flex-col gap-6 border-t border-line pt-6">
                {([["Attendre l'annonce", 412, "#BFB8B5"], ["Suivre Amont", 318, INK]] as const).map(([l, v, c]) => (
                  <div key={l} className="flex flex-col gap-2">
                    <div className="flex justify-between items-baseline"><span className="text-[16px]">{l}</span><span className="num text-[34px]">{v} k€</span></div>
                    <span className="h-2 bg-sand rounded-full overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${(v / 412) * 100}%`, background: c }} /></span>
                  </div>
                ))}
                <p className="label text-muted">Écart · 94 k€ sur l&apos;été</p>
              </div>
            </div>
          </div>
        </section>

        {/* ================= HISTORIQUE ================= */}
        <section id="historique" className="mx-2 md:mx-3 bg-sand2 rounded-[28px] md:rounded-[48px] px-5 md:px-10 py-16 md:py-24 mb-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <Label className="lg:col-span-5">Historique · décisions et messages</Label>
            <p className="statement lg:col-span-7">Tout ce qui a été validé, refusé ou envoyé. Chaque décision sert à évaluer Amont.</p>
          </div>
          <div className="mt-14 lg:ml-[calc(41.666%+0.5rem)]">
            {outbox.length === 0 && decisions.length === 0 && (
              <div className="border-t border-line py-8 flex flex-wrap items-center gap-4">
                <p className="text-muted text-[15px] flex-1">Aucune décision pour l&apos;instant.</p>
                {!calm && <Pill variant="light" arrow onClick={() => go("plan")}>Aller au plan</Pill>}
              </div>
            )}
            {(outbox.length > 0 || decisions.length > 0) && (
              <div className="border-t border-line">
                {outbox.map((o) => (
                  <div key={o.id} className="py-5 border-b border-line flex gap-5">
                    <span className="label text-muted w-12 pt-1.5">{o.at}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[20px] font-light">{o.title} · {o.site}</p>
                      <p className="label text-muted normal-case tracking-normal mt-1">À : {o.to}</p>
                      <p className="text-[15px] font-light mt-2 text-ink2">« {o.text} »</p>
                    </div>
                    <span className="label bg-white text-ok rounded-full px-3 h-7 inline-flex items-center gap-1.5 self-start"><span className="size-1.5 rounded-full bg-ok" />{o.status}</span>
                  </div>
                ))}
                {decisions.map((d, i) => (
                  <div key={i} className="py-4 border-b border-line flex gap-5 items-center">
                    <span className="label text-muted w-12">{d.at}</span>
                    <p className="flex-1 text-[17px] font-light">Plan {d.action} · {d.site}{d.reason ? ` · ${d.reason}` : ""}</p>
                    <span className="size-2 rounded-full" style={{ background: d.action === "validé" ? "#3E8E5E" : "#BFB8B5" }} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* ================= AGENTS + PIED DE PAGE ================= */}
      <footer className="bg-coal text-white px-5 md:px-10 pt-20 md:pt-28 pb-8 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <Label className="lg:col-span-5 text-stone">Comment Amont a décidé · {cur.site}</Label>
          <div className="lg:col-span-7 flex flex-col">
            {cur.agents.map((a, i) => (
              <div key={a.name} className="grid grid-cols-[48px_1fr_auto] items-baseline gap-4 py-4 border-t border-white/10">
                <span className="label text-white/40">1.{i + 1}</span>
                <div>
                  <p className="text-[20px] font-light">{a.name}</p>
                  <p className="label text-white/50 normal-case tracking-normal mt-1">{a.message}</p>
                </div>
                <span className={`label flex items-center gap-1.5 ${a.status === "ok" ? "text-white/70" : "text-[#E2B661]"}`}>
                  <span className="size-1.5 rounded-full" style={{ background: a.status === "ok" ? "#3E8E5E" : AMBER }} />{a.status === "ok" ? "OK" : "Bloqué"}
                </span>
              </div>
            ))}
            <div className="border-t border-white/10 pt-5 flex flex-wrap gap-x-6 gap-y-2 label text-white/50">
              <a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="text-white hover:underline">Trace Langfuse ↗</a>
              <span>{cur.latency_s.toString().replace(".", ",")} s</span>
              <span>{cur.cost_eur.toFixed(3).replace(".", ",")} € par analyse</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mt-24 md:mt-32">
          {[
            [["Risque", "risque"], ["Prévision", "prevision"], ["Plan d'action", "plan"]],
            [["Carte", "carte"], ["Preuves", "preuves"], ["Historique", "historique"]],
          ].map((col, c) => (
            <ul key={c} className="flex flex-col gap-2">
              {col.map(([l, id], i) => (
                <li key={id}><button onClick={() => go(id)} className="label flex gap-5 text-white/70 hover:text-white"><span className="text-white/35 w-6 text-left">{c + 1}.{i + 1}</span>{l}</button></li>
              ))}
            </ul>
          ))}
          <ul className="flex flex-col gap-2">
            <li><button onClick={() => setPanel(true)} className="label flex gap-5 text-white/70 hover:text-white"><span className="text-white/35 w-6 text-left">3.1</span>Mon site</button></li>
            <li><a href={cur.langfuse_url} target="_blank" rel="noreferrer" className="label flex gap-5 text-white/70 hover:text-white"><span className="text-white/35 w-6">3.2</span>Langfuse</a></li>
            <li><span className="label flex gap-5 text-white/70"><span className="text-white/35 w-6">3.3</span>{isLive() ? "Back connecté" : "Données simulées"}</span></li>
          </ul>
          <div className="label text-white/40 flex flex-col gap-2 col-span-2 md:col-span-1">
            <span>Hackathon Mistral · 2026</span>
            <span className="normal-case tracking-normal">Hub&apos;Eau · Open-Meteo · Timestral</span>
          </div>
        </div>

        <p aria-hidden="true" className="font-light text-[clamp(96px,22vw,340px)] leading-[0.8] tracking-[-0.06em] text-white/[0.06] mt-20 -mb-4 select-none">Amont</p>
      </footer>

      {/* ================= ANALYSE EN COURS ================= */}
      {steps !== null && (
        <div className="bg-night/92 backdrop-blur-md fade fixed right-3 md:right-4 top-20 shadow-[0_20px_60px_rgba(0,0,0,.25)] w-[min(400px,calc(100vw-24px))] rounded-[18px] p-5 flex flex-col gap-3 z-50 text-white border border-white/10" role="status">
          <Label dot="#fff" className="text-white/80">Analyse en cours · {dotDate(date)}</Label>
          {cur.agents.map((a, i) => (
            <div key={a.name} className={`flex gap-3 items-start transition-opacity ${i < steps ? "opacity-100" : "opacity-30"}`}>
              <span className={`size-1.5 rounded-full mt-2 ${i === steps ? "pulse bg-white" : ""}`} style={i < steps ? { background: a.status === "ok" ? "#3E8E5E" : AMBER } : undefined} />
              <div><p className="text-[15px]">{a.name}</p><p className="text-[13px] text-white/60">{a.message}</p></div>
            </div>
          ))}
        </div>
      )}

      {/* ================= TOAST ================= */}
      {toast && (
        <div className="fade fixed bottom-4 left-1/2 -translate-x-1/2 w-max max-w-[min(720px,calc(100vw-24px))] bg-night text-white rounded-[18px] pl-5 pr-2 py-2 text-[14px] z-50 flex items-center gap-4 shadow-[0_12px_40px_rgba(0,0,0,.18)]" role="status">
          <span className="size-1.5 rounded-full bg-signal-soft shrink-0" />
          <span>{toast}</span>
          <button onClick={() => setToast("")} className="size-8 rounded-full bg-white/10 hover:bg-white/20 shrink-0" aria-label="Fermer">×</button>
        </div>
      )}

      {/* ================= MON SITE (panneau) ================= */}
      {panel && (
        <SitePanel client={client} onClose={() => setPanel(false)}
          onSave={(c) => { setClient(c); setValidated({}); setPanel(false); setToast("Site enregistré. Coûts et messages recalculés."); }} />
      )}
    </div>
  );
}

/* ---------- petits éléments ---------- */
const Logo = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2 20 L10 4 L13 10" fill="none" stroke="currentColor" strokeWidth="2.2" />
    <path d="M11 20 C14 15 17 15 22 20" fill="none" stroke="currentColor" strokeWidth="2.2" />
  </svg>
);
const TempCell = ({ label, value, hot = false }: { label: string; value: string; hot?: boolean }) => (
  <div className="flex flex-col gap-1">
    <span className="label text-white/55 text-[10px]">{label}</span>
    <span className={`num text-[24px] ${hot ? "text-signal-soft" : ""}`}>{value}</span>
  </div>
);
const MiniStat = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col gap-1.5">
    <span className="label text-muted">{label}</span>
    <span className="num text-[30px] leading-none">{value}</span>
  </div>
);

const FIELDS: { k: keyof Client; label: string; type?: "number" }[] = [
  { k: "name", label: "Nom du site" },
  { k: "mw", label: "Consommation (MW)", type: "number" },
  { k: "covered_pct", label: "Déjà à prix fixe (%)", type: "number" },
  { k: "contract_price", label: "Prix du contrat (€/MWh)", type: "number" },
  { k: "supplier", label: "Fournisseur ou courtier" },
  { k: "supplier_email", label: "Mail fournisseur" },
  { k: "infra_email", label: "Mail équipe infra" },
  { k: "aggregator_email", label: "Mail agrégateur" },
  { k: "whatsapp", label: "Alertes WhatsApp" },
  { k: "alert_min_keur", label: "Alerter au-delà de (k€)", type: "number" },
];

function SitePanel({ client, onSave, onClose }: { client: Client; onSave: (c: Client) => void; onClose: () => void }) {
  const [c, setC] = useState(client);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true" aria-label="Mon site">
      <button className="absolute inset-0 bg-coal/40 backdrop-blur-[2px] cursor-default" onClick={onClose} aria-label="Fermer" />
      <div className="fade relative w-full max-w-[560px] h-full bg-white overflow-y-auto m-0 md:m-3 md:h-[calc(100%-24px)] md:rounded-[24px] p-6 md:p-8 flex flex-col gap-7">
        <div className="flex items-center justify-between">
          <Label>Mon site</Label>
          <button onClick={onClose} className="size-9 rounded-full border border-[#D2CDC5] hover:border-ink" aria-label="Fermer">×</button>
        </div>
        <div className="bg-sand rounded-[18px] h-[200px] overflow-hidden"><img src="/img/datacenter.jpg" alt="" aria-hidden="true" className="w-full h-full object-contain p-4 mix-blend-multiply" /></div>
        <p className="statement !text-[26px]">Rempli une fois. Sert à calculer votre coût et à rédiger les messages.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {FIELDS.map(({ k, label, type }) => (
            <label key={k} className="flex flex-col gap-1.5">
              <span className="label text-muted">{label}</span>
              <input type={type ?? "text"} value={String(c[k])} onChange={(e) => setC({ ...c, [k]: type === "number" ? Number(e.target.value) : e.target.value })}
                className="h-11 border border-[#D9D5CE] rounded-[10px] px-3 text-[15px] focus:outline-none focus:border-ink" />
            </label>
          ))}
        </div>
        <label className="flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={c.has_aggregator} onChange={(e) => setC({ ...c, has_aggregator: e.target.checked })} className="size-4 accent-[#171717]" />
          J&apos;ai un agrégateur d&apos;effacement
        </label>
        <div className="flex gap-2.5 mt-auto pt-2">
          <Pill arrow onClick={() => onSave(c)}>Enregistrer</Pill>
          <Pill variant="light" onClick={onClose}>Annuler</Pill>
        </div>
      </div>
    </div>
  );
}
