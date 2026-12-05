"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import RiskMap from "@/components/RiskMap";
import ForecastChart from "@/components/ForecastChart";
import { Btn, Chip, Field, Icon, Logo, Toggle } from "@/components/kit";
import { mockRun } from "@/lib/mock";
import { DEFAULT_CLIENT } from "@/lib/types";
import { eur, frDateLong, pct } from "@/lib/format";
import { loadClient, loadSession, saveSession } from "@/lib/store";

export default function Landing() {
  const router = useRouter();
  const [email, setEmail] = useState("energie@dc-demo.fr");
  const [password, setPassword] = useState("demo-amont");
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [known, setKnown] = useState(false);
  const run = useMemo(() => mockRun("2026-07-08", DEFAULT_CLIENT), []);
  const sites = useMemo(() => [...run.sites].sort((a, b) => b.event.p_shutdown - a.event.p_shutdown), [run]);
  const top = sites[0];

  useEffect(() => { setKnown(!!loadSession() && !!loadClient()); }, []);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr("Adresse e-mail invalide.");
    if (password.length < 4) return setErr("Mot de passe trop court.");
    setErr(""); setLoading(true);
    setTimeout(() => {
      saveSession({ email, org: email.split("@")[1] ?? "" });
      router.push(loadClient() ? "/dashboard" : "/onboarding");
    }, 650);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* barre du haut */}
      <header className="h-[72px] px-6 flex items-center gap-4">
        <Logo />
        <span className="w-px h-6 bg-line2 mx-2" />
        <span className="text-muted text-[13px] hidden md:block">Risque d&apos;arrêt des centrales sur fleuve · coût énergie des data centers</span>
        <div className="ml-auto flex items-center gap-2">
          {known && <Btn kind="white" icon="grid" onClick={() => router.push("/dashboard")}>Reprendre ma session</Btn>}
          <Btn kind="white" onClick={() => router.push("/onboarding")}>Créer un compte</Btn>
        </div>
      </header>

      <main className="flex-1 px-6 pb-6 grid grid-cols-1 xl:grid-cols-[400px_1fr] gap-4">
        {/* ============ colonne connexion ============ */}
        <div className="flex flex-col gap-4">
          <form onSubmit={submit} className="card p-7 flex flex-col gap-5 fade">
            <div className="flex items-center justify-between">
              <Chip tone="green">Espace client</Chip>
              <span className="text-[12px] text-muted flex items-center gap-1.5"><Icon name="lock" size={13} />Accès démo</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Connexion</h1>
              <p className="text-muted text-[13px] leading-relaxed">Accédez au tableau de bord de votre site : risque d&apos;arrêt à 10 jours, coût attendu et plan d&apos;action à valider.</p>
            </div>
            <div className="flex flex-col gap-2.5">
              <Field label="E-mail" icon="mail" value={email} onChange={setEmail} type="email" name="email" />
              <Field label="Mot de passe" icon="lock" value={password} onChange={setPassword} type="password" name="password" />
            </div>
            <div className="flex items-center gap-3 text-[13px]">
              <Toggle checked={remember} onChange={setRemember} label="Rester connecté" />
              <span className="text-ink2">Rester connecté</span>
              <span className="ml-auto text-muted text-[12px]">Identifiants démo pré-remplis</span>
            </div>
            {err && <p className="text-[12.5px] text-[#B23B3B] -mt-2">{err}</p>}
            <Btn kind="black" size="lg" type="submit" className="w-full" disabled={loading}>
              {loading ? <><Icon name="refresh" size={16} className="spin" />Connexion…</> : <>Se connecter<Icon name="arrowright" size={16} /></>}
            </Btn>
            <div className="flex items-center gap-3 text-[12px] text-muted"><span className="flex-1 h-px bg-line" />Nouveau site ?<span className="flex-1 h-px bg-line" /></div>
            <Btn kind="white" size="lg" className="w-full" onClick={() => router.push("/onboarding")}>Configurer mon site en 4 étapes</Btn>
          </form>

          <div className="grid grid-cols-3 gap-2">
            {[["10 j", "d'avance sur l'arrêt"], ["3", "actions préparées"], ["0", "envoi sans votre clic"]].map(([v, l], i) => (
              <div key={l} className={`rounded-[14px] p-4 flex flex-col gap-3 fade ${i === 0 ? "bg-white" : "bg-soft"}`} style={{ animationDelay: `${80 + i * 60}ms` }}>
                <span className="text-[22px] font-semibold tracking-[-0.02em] tabular">{v}</span>
                <span className="text-[12px] text-muted leading-snug">{l}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ============ aperçu ============ */}
        <section className="relative rounded-[18px] bg-panel overflow-hidden min-h-[640px] fade" style={{ animationDelay: "60ms" }}>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(255,255,255,.75),rgba(255,255,255,0)_65%)]" />
          <div className="absolute inset-0"><RiskMap sites={sites} selected={top.site} client={DEFAULT_CLIENT} mode="3d" sway /></div>

          <div className="absolute left-6 top-6 right-6 flex flex-wrap items-center gap-3">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] mr-2">Carte des risques</h2>
            <div className="flex items-center gap-1.5">
              <Chip tone="yellow" size="lg">{top.river}</Chip><span className="text-muted">–</span>
              <Chip tone="lime" size="lg">{top.site}</Chip><span className="text-muted">–</span>
              <Chip tone="violet" size="lg">{DEFAULT_CLIENT.name}</Chip>
            </div>
            <span className="ml-auto text-[12px] text-muted bg-white/70 rounded-[8px] h-8 px-3 inline-flex items-center gap-2"><span className="size-1.5 rounded-full bg-[#E19A3C]" />Aperçu · données simulées</span>
          </div>

          <div className="absolute left-6 bottom-6 w-[300px] card shadow-pop p-5 flex flex-col gap-4 slidein" style={{ animationDelay: "300ms" }}>
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-semibold">{top.site}</span>
              <Chip tone="orange">Alerte</Chip>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-[11.5px] text-muted">Risque d&apos;arrêt</p><p className="text-[24px] font-semibold tabular tracking-[-0.02em]">{pct(top.event.p_shutdown)}</p></div>
              <div><p className="text-[11.5px] text-muted">Économie visée</p><p className="text-[24px] font-semibold tabular tracking-[-0.02em]">{eur(top.cost.savings)}</p></div>
            </div>
            <p className="text-[12px] text-muted border-t border-line pt-3">Arrêt prévu {frDateLong(top.event.date)} · {top.river} au-dessus de {top.threshold_c} °C</p>
          </div>

          <div className="absolute right-6 bottom-6 w-[360px] card shadow-pop p-5 hidden lg:flex flex-col gap-3 slidein" style={{ animationDelay: "420ms" }}>
            <div className="flex items-center justify-between"><span className="text-[13px] font-semibold">Prévision 10 jours</span><span className="text-[11.5px] text-muted">q10 – q90</span></div>
            <ForecastChart s={top} height={150} compact />
          </div>
        </section>
      </main>
    </div>
  );
}
