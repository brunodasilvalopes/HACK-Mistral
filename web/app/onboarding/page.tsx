"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn, Chip, Field, Icon, IconBtn, Logo, Select, Toggle, type IconName, type Tone } from "@/components/kit";
import { mockRun } from "@/lib/mock";
import { DEFAULT_CLIENT, type Client } from "@/lib/types";
import { eur } from "@/lib/format";
import { CITIES, SUPPLIERS, loadClient, loadSession, saveClient, saveSession } from "@/lib/store";

const STEPS: { key: string; title: string; sub: string; icon: IconName; tone: Tone }[] = [
  { key: "site", title: "Site", sub: "Nom, ville, consommation", icon: "building", tone: "yellow" },
  { key: "contrat", title: "Contrat", sub: "Fournisseur, prix fixe", icon: "doc", tone: "lime" },
  { key: "flex", title: "Flexibilité", sub: "Équipe infra, agrégateur", icon: "bolt", tone: "violet" },
  { key: "alertes", title: "Alertes", sub: "WhatsApp, seuil d'alerte", icon: "bell", tone: "sky" },
];
const isMail = (s: string) => /^\S+@\S+\.\S+$/.test(s);

export default function Onboarding() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [c, setC] = useState<Client>(DEFAULT_CLIENT);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const set = <K extends keyof Client>(k: K, v: Client[K]) => setC((p) => ({ ...p, [k]: v }));

  useEffect(() => { const ex = loadClient(); if (ex) { setC(ex); setEditing(true); } }, []);

  const run = useMemo(() => mockRun("2026-07-08", c), [c]);
  const sites = useMemo(() => [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown), [run]);
  const exposed = Math.round(c.mw * (1 - c.covered_pct / 100));
  const worst = sites[0];

  const check = (i: number): string => {
    if (i === 0) { if (!c.name.trim()) return "Donnez un nom à votre site."; if (!(c.mw > 0)) return "Indiquez la consommation en MW."; }
    if (i === 1) { if (!isMail(c.supplier_email)) return "E-mail fournisseur invalide."; if (c.contract_price <= 0) return "Indiquez le prix du contrat."; }
    if (i === 2) { if (!isMail(c.infra_email)) return "E-mail de l'équipe infra invalide."; if (c.has_aggregator && !isMail(c.aggregator_email)) return "E-mail agrégateur invalide."; }
    if (i === 3) { if (c.whatsapp.replace(/\D/g, "").length < 9) return "Numéro WhatsApp incomplet."; }
    return "";
  };
  const next = () => {
    const e = check(step); setErr(e); if (e) return;
    if (step < 3) return setStep(step + 1);
    setSaving(true);
    saveClient(c);
    if (!loadSession()) saveSession({ email: c.infra_email, org: c.name });
    setTimeout(() => router.push("/dashboard"), 900);
  };
  const go = (i: number) => { for (let k = 0; k < i; k++) { const e = check(k); if (e) { setStep(k); setErr(e); return; } } setErr(""); setStep(i); };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="h-[72px] px-6 flex items-center gap-4">
        <button onClick={() => router.push("/")} aria-label="Accueil" className="text-[#1F6B5A]"><Logo /></button>
        <span className="w-px h-6 bg-line2 mx-2" />
        <span className="text-muted text-[13px]">{editing ? "Modifier le profil du site" : "Création du compte"}</span>
        <div className="ml-auto flex items-center gap-2">
          <Btn kind="white" onClick={() => router.push(editing ? "/dashboard" : "/")}>{editing ? "Retour au dashboard" : "Annuler"}</Btn>
        </div>
      </header>

      {/* en-tête */}
      <div className="px-6 pt-2 pb-5 flex flex-wrap items-center gap-4">
        <IconBtn icon="back" label="Étape précédente" size={40} onClick={() => (step ? setStep(step - 1) : router.push(editing ? "/dashboard" : "/"))} />
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Configuration du site</h1>
        <div className="flex items-center gap-1.5">
          {STEPS.map((s, i) => (
            <span key={s.key} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-muted">–</span>}
              <button onClick={() => go(i)} className="transition-all duration-300"><Chip tone={i === step ? "black" : i < step ? "white" : "gray"} size="lg">{i < step && <Icon name="check" size={13} />}{s.title}</Chip></button>
            </span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="h-10 px-4 rounded-[8px] bg-white border border-line inline-flex items-center gap-3 text-[12.5px]">
            <span className="text-muted">Progression</span>
            <span className="w-24 h-1.5 rounded-[2px] bg-soft overflow-hidden"><span className="block h-full bg-black rounded-full transition-all duration-500" style={{ width: `${((step + 1) / 4) * 100}%` }} /></span>
            <span className="tabular">{step + 1}/4</span>
          </span>
          <Btn kind="black" onClick={next} disabled={saving}>{saving ? <><Icon name="refresh" className="spin" />Première analyse…</> : step < 3 ? "Continuer" : "Terminer"}</Btn>
        </div>
      </div>

      <main className="flex-1 px-6 pb-6 grid grid-cols-1 lg:grid-cols-[230px_1fr] xl:grid-cols-[230px_1fr_380px] gap-4">
        {/* étapes */}
        <nav className="flex flex-col gap-1.5" aria-label="Étapes">
          {STEPS.map((s, i) => {
            const cur = i === step, done = i < step;
            return (
              <button key={s.key} onClick={() => go(i)}
                className={`text-left rounded-[12px] p-4 flex flex-col gap-4 transition-all duration-200 ${cur ? "bg-white shadow-soft" : "bg-soft hover:bg-[#ECEDEF]"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[17px] font-semibold tracking-[-0.01em] ${cur ? "text-ink" : "text-muted"}`}>{s.title}</span>
                  <Chip tone={done ? "lime" : cur ? "black" : "gray"} size="sm">{done ? "Terminé" : cur ? "En cours" : "À faire"}</Chip>
                </div>
                <div className="flex items-center gap-2 text-[12px] text-muted"><Icon name={s.icon} size={14} />{s.sub}</div>
              </button>
            );
          })}
          <div className="mt-auto rounded-[12px] bg-soft p-4 text-[12px] text-muted leading-relaxed flex gap-2.5">
            <Icon name="info" size={15} className="mt-px" />
            Ces informations servent à calculer votre coût et à rédiger les messages. Rien n&apos;est envoyé sans votre validation.
          </div>
        </nav>

        {/* formulaire */}
        <section key={step} className="card p-7 flex flex-col gap-6 fade">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-muted">Étape {step + 1} sur 4</span>
              <h2 className="text-[22px] font-semibold tracking-[-0.02em]">
                {["Votre data center", "Votre contrat d'électricité", "Vos leviers de flexibilité", "Vos alertes"][step]}
              </h2>
              <p className="text-muted text-[13px] max-w-[520px] leading-relaxed">
                {[
                  "Où se trouve le site et combien il consomme. Amont calcule votre exposition au prix de marché.",
                  "La part déjà à prix fixe est protégée. Le reste subit les hausses quand une centrale s'arrête.",
                  "Les destinataires des actions préparées : décaler les calculs, proposer un effacement.",
                  "Quand et comment vous prévenir. Une alerte part seulement si l'enjeu dépasse votre seuil.",
                ][step]}
              </p>
            </div>
            <span className="size-12 rounded-[12px] bg-soft grid place-items-center"><Icon name={STEPS[step].icon} size={20} /></span>
          </div>

          {step === 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Nom du site" value={c.name} onChange={(v) => set("name", v)} autoFocus className="md:col-span-2" />
              <Select label="Ville" value={c.city} minWidth={200} className="[&>button]:h-11"
                options={CITIES.map((x) => ({ value: x.name, label: x.name }))}
                onChange={(v) => { const x = CITIES.find((k) => k.name === v)!; setC((p) => ({ ...p, city: x.name, lat: x.lat, lon: x.lon })); }} />
              <Field label="Consommation" type="number" value={c.mw} onChange={(v) => set("mw", Number(v))} suffix="MW" />
              <Range label="Puissance appelée" value={c.mw} min={5} max={200} step={5} unit="MW" onChange={(v) => set("mw", v)} className="md:col-span-2" />
            </div>
          )}
          {step === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Select label="Fournisseur" value={c.supplier} className="[&>button]:h-11" options={SUPPLIERS.map((x) => ({ value: x, label: x }))} onChange={(v) => set("supplier", v)} />
              <Field label="E-mail" icon="mail" value={c.supplier_email} onChange={(v) => set("supplier_email", v)} type="email" />
              <Field label="Prix du contrat" type="number" value={c.contract_price} onChange={(v) => set("contract_price", Number(v))} suffix="€/MWh" />
              <Field label="Déjà à prix fixe" type="number" value={c.covered_pct} onChange={(v) => set("covered_pct", Math.min(100, Math.max(0, Number(v))))} suffix="%" />
              <Range label="Part couverte" value={c.covered_pct} min={0} max={100} step={5} unit="%" onChange={(v) => set("covered_pct", v)} className="md:col-span-2" />
            </div>
          )}
          {step === 2 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="E-mail équipe infra" icon="mail" value={c.infra_email} onChange={(v) => set("infra_email", v)} type="email" className="md:col-span-2" />
              <div className="md:col-span-2 rounded-[12px] border border-line p-4 flex items-center gap-4">
                <span className="size-10 rounded-[8px] bg-soft text-ink grid place-items-center"><Icon name="bolt" /></span>
                <div className="flex-1">
                  <p className="text-[13.5px] font-medium">J&apos;ai un agrégateur d&apos;effacement</p>
                  <p className="text-[12px] text-muted">Amont pourra proposer {Math.round(c.mw * 0.2)} MW d&apos;effacement les jours de pic.</p>
                </div>
                <Toggle checked={c.has_aggregator} onChange={(v) => set("has_aggregator", v)} label="Agrégateur d'effacement" />
              </div>
              <div className={`md:col-span-2 transition-opacity ${c.has_aggregator ? "" : "opacity-40 pointer-events-none"}`}>
                <Field label="E-mail agrégateur" icon="mail" value={c.aggregator_email} onChange={(v) => set("aggregator_email", v)} type="email" />
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="WhatsApp" icon="phone" value={c.whatsapp} onChange={(v) => set("whatsapp", v)} />
              <Field label="Alerter au-delà de" type="number" value={c.alert_min_keur} onChange={(v) => set("alert_min_keur", Number(v))} suffix="k€" />
              <div className="md:col-span-2 rounded-[12px] bg-soft p-4 flex flex-col gap-3">
                <p className="text-[12px] text-muted">Récapitulatif</p>
                {[
                  ["Site", `${c.name} · ${c.city} · ${c.mw} MW`],
                  ["Contrat", `${c.supplier} · ${c.covered_pct} % à ${c.contract_price} €/MWh`],
                  ["Destinataires", [c.supplier_email, c.infra_email, c.has_aggregator ? c.aggregator_email : null].filter(Boolean).join(" · ")],
                  ["Alertes", `${c.whatsapp} · dès ${c.alert_min_keur} k€ en jeu`],
                ].map(([k, v]) => (
                  <div key={k} className="flex gap-4 text-[13px]"><span className="w-28 text-muted shrink-0">{k}</span><span className="text-ink truncate">{v}</span></div>
                ))}
              </div>
            </div>
          )}

          {err && <p className="text-[12.5px] text-[#B23B3B] flex items-center gap-2 fade"><Icon name="info" size={14} />{err}</p>}

          <div className="mt-auto pt-2 flex items-center gap-2 border-t border-line">
            <Btn kind="white" icon="back" onClick={() => (step ? setStep(step - 1) : router.push(editing ? "/dashboard" : "/"))} className="mt-4">Retour</Btn>
            <Btn kind="black" onClick={next} disabled={saving} className="mt-4 ml-auto">
              {saving ? <><Icon name="refresh" className="spin" />Première analyse…</> : step < 3 ? <>Continuer<Icon name="arrowright" /></> : <>Accéder au dashboard<Icon name="arrowright" /></>}
            </Btn>
          </div>
        </section>

        {/* aperçu en direct */}
        <aside className="hidden xl:flex flex-col gap-3">
          <div className="relative rounded-[12px] overflow-hidden h-[300px] bg-[#2B2D31] text-white">
            <img src="/login.jpg" alt="" aria-hidden="true" className="kenburns absolute inset-0 w-full h-full object-cover object-[62%_center] grayscale" />
            <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(14,14,16,.8)_0%,rgba(14,14,16,.1)_60%)]" />
            <div className="absolute left-5 right-5 bottom-5 flex flex-col gap-1">
              <span className="text-[12px] text-white/60">Centrale la plus à risque</span>
              <span className="text-[22px] font-semibold tracking-[-0.02em]">{worst.site} · {Math.round(worst.event.p_shutdown * 100)}%</span>
              <span className="text-[12.5px] text-white/70">{worst.river} · surcoût possible +{eur(worst.cost.without)} pour {c.name}</span>
            </div>
          </div>
          <div className="card p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between"><span className="text-[15px] font-semibold">Exposition</span><Chip tone="gray">{c.city}</Chip></div>
            <div className="grid grid-cols-3 gap-3">
              {[["Conso", `${c.mw} MW`], ["Prix fixe", `${c.covered_pct} %`], ["Exposé", `${exposed} MW`]].map(([k, v]) => (
                <div key={k} className="rounded-[8px] bg-soft p-3"><p className="text-[11.5px] text-muted">{k}</p><p className="text-[17px] font-semibold tabular mt-1">{v}</p></div>
              ))}
            </div>
            <div className="h-2 rounded-[2px] bg-soft overflow-hidden flex">
              <span className="h-full bg-black transition-all duration-500" style={{ width: `${c.covered_pct}%` }} />
              <span className="h-full bg-lime transition-all duration-500" style={{ width: `${100 - c.covered_pct}%` }} />
            </div>
            <div className="flex justify-between text-[11.5px] text-muted"><span>Protégé par le contrat</span><span>Exposé au marché</span></div>
            <div className="border-t border-line pt-4 flex items-center justify-between">
              <div><p className="text-[11.5px] text-muted">Pire scénario actuel · {worst.site}</p><p className="text-[20px] font-semibold tabular">+{eur(worst.cost.without)}</p></div>
              <Chip tone="black">{Math.round(worst.event.p_shutdown * 100)} % de risque</Chip>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

function Range({ label, value, min, max, step, unit, onChange, className = "" }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void; className?: string }) {
  const p = ((value - min) / (max - min)) * 100;
  return (
    <div className={`rounded-[12px] border border-line p-4 flex flex-col gap-3 ${className}`}>
      <div className="flex justify-between text-[12.5px]"><span className="text-muted">{label}</span><span className="tabular font-medium">{value} {unit}</span></div>
      <div className="relative h-5 flex items-center">
        <span className="absolute inset-x-0 h-1.5 rounded-[2px] bg-soft" />
        <span className="absolute left-0 h-1.5 rounded-[2px] bg-lime" style={{ width: `${p}%` }} />
        <span className="absolute size-0 border-x-[7px] border-x-transparent border-t-[9px] border-t-black -translate-x-1/2 -top-1 pointer-events-none" style={{ left: `${p}%` }} />
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}
          className="absolute inset-0 w-full opacity-0 cursor-pointer" />
      </div>
      <div className="flex justify-between text-[11px] text-faint tabular"><span>{min} {unit}</span><span>{max} {unit}</span></div>
    </div>
  );
}
