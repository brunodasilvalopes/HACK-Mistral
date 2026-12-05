"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn, Field, Icon, Logo, LogoMark } from "@/components/kit";
import { loadClient, loadSession, saveSession } from "@/lib/store";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("energie@dc-demo.fr");
  const [password, setPassword] = useState("demo-amont");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [known, setKnown] = useState(false);
  const [ready, setReady] = useState(false);
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setKnown(!!loadSession() && !!loadClient());
    if (img.current?.complete) setReady(true);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr("Adresse e-mail invalide.");
    if (password.length < 4) return setErr("Mot de passe trop court.");
    setErr(""); setLoading(true);
    setTimeout(() => {
      saveSession({ email, org: email.split("@")[1] ?? "" });
      router.push(loadClient() ? "/dashboard" : "/onboarding");
    }, 500);
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#2B2D31] text-white">
      {/* photo : Zafer Altan / Unsplash */}
      <img ref={img} src="/login.jpg" alt="" aria-hidden="true" onLoad={() => setReady(true)}
        className={`absolute inset-0 w-full h-full object-cover object-[65%_center] transition-[opacity,transform] duration-[1400ms] ease-out ${ready ? "opacity-100 scale-100" : "opacity-0 scale-[1.04]"}`} />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(18,19,22,.55)_0%,rgba(18,19,22,.15)_45%,rgba(18,19,22,0)_70%)]" />

      <div className="relative z-10 min-h-screen flex flex-col px-6 md:px-12 py-7">
        <header className="flex items-center justify-between">
          <Logo className="text-white" />
          {known && (
            <button onClick={() => router.push("/dashboard")} className="h-9 px-4 rounded-[10px] text-[13px] font-medium bg-white text-ink hover:bg-soft transition-colors shadow-soft">
              Reprendre ma session
            </button>
          )}
        </header>

        <main className="flex-1 flex items-center py-10">
          <form onSubmit={submit} noValidate
            className="fade w-full max-w-[380px] bg-white text-ink rounded-[18px] p-8 flex flex-col gap-5 shadow-[0_24px_60px_rgba(0,0,0,.25)]">
            <LogoMark size={30} />
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Connexion</h1>
              <p className="text-muted text-[13px]">Accédez au tableau de bord de votre site.</p>
            </div>
            <div className="flex flex-col gap-2.5">
              <Field label="E-mail" value={email} onChange={(v) => { setEmail(v); setErr(""); }} type="email" name="email" />
              <Field label="Mot de passe" value={password} onChange={(v) => { setPassword(v); setErr(""); }} type="password" name="password" />
            </div>
            {err && <p className="text-[12.5px] text-[#B23B3B] -mt-1 fade" role="alert">{err}</p>}
            <Btn kind="black" size="lg" type="submit" className="w-full" disabled={loading}>
              {loading ? <><Icon name="refresh" className="spin" />Connexion…</> : "Se connecter"}
            </Btn>
            <p className="text-[13px] text-muted text-center">
              Pas encore de compte ?{" "}
              <button type="button" onClick={() => router.push("/onboarding")} className="text-ink font-medium underline-offset-4 hover:underline">Créer un compte</button>
            </p>
          </form>
        </main>

        <footer className="flex items-center justify-between text-[11.5px] text-white/60">
          <span>Démo · identifiants pré-remplis</span>
          <a href="https://unsplash.com/photos/XNTglggkXv8" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">Photo · Zafer Altan / Unsplash</a>
        </footer>
      </div>
    </div>
  );
}
