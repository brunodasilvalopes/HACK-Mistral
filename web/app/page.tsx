"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon, LogoMark } from "@/components/kit";
import { loadClient, loadSession, saveSession } from "@/lib/store";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("energie@dc-demo.fr");
  const [password, setPassword] = useState("demo-amont");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [known, setKnown] = useState(false);

  useEffect(() => { setKnown(!!loadSession() && !!loadClient()); }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr("Adresse e-mail invalide.");
    if (password.length < 4) return setErr("Mot de passe trop court.");
    setErr(""); setLoading(true);
    setTimeout(() => {
      saveSession({ email, org: email.split("@")[1] ?? "" });
      router.push(loadClient() ? "/dashboard" : "/onboarding");
    }, 450);
  };

  return (
    <div className="min-h-screen bg-white text-[#23221F] grid grid-cols-1 lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-6 md:px-14 py-8">
        <div className="flex items-center gap-2.5"><LogoMark size={22} /><span className="text-[18px] font-semibold tracking-[-0.01em]">amont</span></div>
        <form onSubmit={submit} noValidate className="fade my-auto w-full max-w-[380px] flex flex-col gap-5 py-12">
          <div>
            <h1 className="text-[30px] font-semibold tracking-[-0.03em]">Connexion</h1>
            <p className="text-[14.5px] text-[#8E8B84] mt-1.5">Accédez au tableau de bord de votre site.</p>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] text-[#55534E]">E-mail</span>
            <input type="email" name="email" value={email} onChange={(e) => { setEmail(e.target.value); setErr(""); }}
              className="h-11 px-3.5 rounded-[10px] border border-[#E9E7E2] text-[14.5px] outline-none focus:border-[#23221F] transition-colors" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] text-[#55534E]">Mot de passe</span>
            <input type="password" name="password" value={password} onChange={(e) => { setPassword(e.target.value); setErr(""); }}
              className="h-11 px-3.5 rounded-[10px] border border-[#E9E7E2] text-[14.5px] outline-none focus:border-[#23221F] transition-colors" />
          </label>
          {err && <p className="text-[13px] text-[#C2452D] -mt-2" role="alert">{err}</p>}
          <button type="submit" disabled={loading} className="h-11 rounded-[10px] bg-[#23221F] text-white text-[14.5px] font-medium inline-flex items-center justify-center gap-2 hover:bg-[#3A3935] active:scale-[.99] transition-all disabled:opacity-70">
            {loading ? <><Icon name="refresh" className="spin" />Connexion…</> : "Se connecter"}
          </button>
          <div className="flex items-center justify-between text-[13.5px]">
            <button type="button" onClick={() => router.push("/onboarding")} className="text-[#23221F] font-medium hover:underline underline-offset-4">Créer un compte</button>
            {known && <button type="button" onClick={() => router.push("/dashboard")} className="text-[#8E8B84] hover:text-[#23221F]">Reprendre ma session →</button>}
          </div>
          <p className="text-[12px] text-[#8E8B84]">Démo : identifiants pré-remplis.</p>
        </form>
      </div>

      <div className="hidden lg:block p-4">
        <div className="grain h-full rounded-[28px] flex flex-col justify-end">
          <div className="grain-fade absolute inset-x-0 bottom-0 h-1/2 -z-[1]" />
          <div className="p-10 flex flex-col gap-4 max-w-[520px]">
            <span className="size-16 rounded-full bg-white text-[#23221F] grid place-items-center"><LogoMark size={22} /></span>
            <p className="text-[34px] font-medium leading-[1.12] tracking-[-0.02em]">Sachez 10 jours avant quand l&apos;électricité va coûter cher.</p>
            <p className="text-[16px] text-white/75">Prévision des fleuves, risque d&apos;arrêt des centrales, plan d&apos;action validé par vous.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
