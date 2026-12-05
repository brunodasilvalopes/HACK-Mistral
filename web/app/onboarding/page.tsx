"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon, LogoMark } from "@/components/kit";
import { DEFAULT_CLIENT, type Client } from "@/lib/types";
import { CITIES, SUPPLIERS, loadClient, loadSession, saveClient, saveSession } from "@/lib/store";

const isMail = (s: string) => /^\S+@\S+\.\S+$/.test(s);
const inputCls = "h-11 px-3.5 rounded-[10px] border border-[#E9E7E2] bg-white text-[14.5px] outline-none focus:border-[#23221F] transition-colors w-full";

function F({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] text-[#55534E]">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-[#8E8B84]">{hint}</span>}
    </label>
  );
}

/** Profil du site en une seule page : le strict nécessaire pour calculer le coût et rédiger les messages. */
export default function Onboarding() {
  const router = useRouter();
  const [c, setC] = useState<Client>(DEFAULT_CLIENT);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Client>(k: K, v: Client[K]) => { setC((p) => ({ ...p, [k]: v })); setErr(""); };

  useEffect(() => { const ex = loadClient(); if (ex) { setC(ex); setEditing(true); } }, []);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = !c.name.trim() ? "Donnez un nom à votre site." : !(c.mw > 0) ? "Indiquez la consommation en MW."
      : !(c.contract_price > 0) ? "Indiquez le prix du contrat (€/MWh)."
      : !isMail(c.supplier_email) ? "E-mail du fournisseur invalide." : !isMail(c.infra_email) ? "E-mail de l'équipe infra invalide."
      : c.has_aggregator && !isMail(c.aggregator_email) ? "E-mail de l'agrégateur invalide." : "";
    if (problem) return setErr(problem);
    setSaving(true);
    saveClient(c);
    if (!loadSession()) saveSession({ email: c.infra_email, org: c.name });
    setTimeout(() => router.push("/dashboard"), 400);
  };

  return (
    <div className="min-h-screen bg-white text-[#23221F]">
      <header className="h-16 px-6 md:px-14 flex items-center justify-between">
        <button onClick={() => router.push("/")} className="flex items-center gap-2.5" aria-label="Accueil"><LogoMark size={22} /><span className="text-[18px] font-semibold tracking-[-0.01em]">amont</span></button>
        <button onClick={() => router.push(editing ? "/dashboard" : "/")} className="h-9 px-3.5 rounded-[10px] border border-[#E9E7E2] text-[13.5px] hover:border-[#23221F] transition-colors">{editing ? "Retour au dashboard" : "Annuler"}</button>
      </header>

      <form onSubmit={save} noValidate className="fade max-w-[720px] mx-auto px-6 py-10 flex flex-col gap-10">
        <div>
          <h1 className="text-[30px] font-semibold tracking-[-0.03em]">{editing ? "Votre site" : "Configurer votre site"}</h1>
          <p className="text-[14.5px] text-[#8E8B84] mt-1.5">Une seule fois. Ces informations servent à calculer votre coût et à préparer les messages.</p>
        </div>

        <section className="flex flex-col gap-4">
          <h2 className="text-[15px] font-semibold">Le site</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-3"><F label="Nom du site"><input className={inputCls} value={c.name} onChange={(e) => set("name", e.target.value)} /></F></div>
            <F label="Ville">
              <select className={inputCls} value={c.city} onChange={(e) => { const x = CITIES.find((k) => k.name === e.target.value)!; setC((p) => ({ ...p, city: x.name, lat: x.lat, lon: x.lon })); }}>
                {CITIES.map((x) => <option key={x.name}>{x.name}</option>)}
              </select>
            </F>
            <F label="Consommation (MW)"><input className={inputCls} type="number" min={1} value={c.mw} onChange={(e) => set("mw", Number(e.target.value))} /></F>
            <F label="Déjà à prix fixe (%)"><input className={inputCls} type="number" min={0} max={100} value={c.covered_pct} onChange={(e) => set("covered_pct", Math.min(100, Math.max(0, Number(e.target.value))))} /></F>
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-[15px] font-semibold">Le contrat</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <F label="Fournisseur"><select className={inputCls} value={c.supplier} onChange={(e) => set("supplier", e.target.value)}>{SUPPLIERS.map((x) => <option key={x}>{x}</option>)}</select></F>
            <F label="Prix du contrat (€/MWh)"><input className={inputCls} type="number" min={1} value={c.contract_price} onChange={(e) => set("contract_price", Number(e.target.value))} /></F>
            <F label="E-mail du fournisseur"><input className={inputCls} type="email" value={c.supplier_email} onChange={(e) => set("supplier_email", e.target.value)} /></F>
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-[15px] font-semibold">Les contacts</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <F label="E-mail de l'équipe infra"><input className={inputCls} type="email" value={c.infra_email} onChange={(e) => set("infra_email", e.target.value)} /></F>
            <F label="WhatsApp pour les alertes"><input className={inputCls} value={c.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /></F>
            <label className="sm:col-span-2 flex items-center gap-3 text-[14px] cursor-pointer select-none">
              <input type="checkbox" checked={c.has_aggregator} onChange={(e) => set("has_aggregator", e.target.checked)} className="size-4 accent-[#23221F]" />
              J&apos;ai un agrégateur d&apos;effacement
            </label>
            {c.has_aggregator && <div className="sm:col-span-2 fade"><F label="E-mail de l'agrégateur"><input className={inputCls} type="email" value={c.aggregator_email} onChange={(e) => set("aggregator_email", e.target.value)} /></F></div>}
          </div>
        </section>

        {err && <p className="text-[13.5px] text-[#C2452D] -mt-4" role="alert">{err}</p>}
        <div className="flex items-center justify-end gap-3 border-t border-[#E9E7E2] pt-6">
          <button type="submit" disabled={saving} className="h-11 px-6 rounded-[10px] bg-[#23221F] text-white text-[14.5px] font-medium inline-flex items-center gap-2 hover:bg-[#3A3935] transition-colors disabled:opacity-70">
            {saving ? <><Icon name="refresh" className="spin" />Enregistrement…</> : <>{editing ? "Enregistrer" : "Accéder au dashboard"}<Icon name="arrowright" size={15} /></>}
          </button>
        </div>
      </form>
    </div>
  );
}
