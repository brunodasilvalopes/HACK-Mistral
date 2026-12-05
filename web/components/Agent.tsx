"use client";
import { useEffect, useRef, useState } from "react";
import { Icon, LogoMark } from "./kit";

export type Step = { text: string; zone?: string; enter?: () => void };
type Msg = { from: "agent" | "user"; text: string; zone?: string; cta?: boolean };

const LIME = "#C6F25B";

/** Agent Amont : visite guidée du dashboard puis questions-réponses. Chaque message peut éclairer une zone de l'écran. */
export default function Agent({ steps, answer, suggestions, onZone, onClose, onValidate, canValidate, runKey, side = "right" }: {
  side?: "left" | "right";
  steps: Step[]; answer: (q: string) => Step; suggestions: string[]; onZone: (z: string | null) => void;
  onClose: () => void; onValidate: () => void; canValidate: boolean; runKey: number;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [step, setStep] = useState(0);
  const [typed, setTyped] = useState(0);
  const [q, setQ] = useState("");
  const [thinking, setThinking] = useState(false);
  const stepsRef = useRef(steps); stepsRef.current = steps;
  const list = useRef<HTMLDivElement>(null);

  const say = (s: Step, cta = false) => {
    setMsgs((m) => [...m, { from: "agent", text: s.text, zone: s.zone, cta }]);
    setTyped(0); s.enter?.(); onZone(s.zone ?? null);
  };

  useEffect(() => {
    const s = stepsRef.current;
    setMsgs([]); setStep(0); setThinking(true);
    const t = setTimeout(() => { setThinking(false); say(s[0], s.length === 1); }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const last = msgs[msgs.length - 1];
  const typing = !!last && last.from === "agent" && typed < last.text.length;
  useEffect(() => {
    if (!typing) return;
    const t = setTimeout(() => setTyped((n) => Math.min(last!.text.length, n + 3)), 18);
    return () => clearTimeout(t);
  }, [typing, typed, last]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [msgs.length, typed, thinking]);

  const touring = step >= 0 && step < steps.length;
  const next = () => {
    if (typing) { setTyped(last!.text.length); return; }
    const n = step + 1;
    if (n < steps.length) { setStep(n); say(steps[n], n === steps.length - 1); }
    else { setStep(-1); onZone(null); }
  };
  const skip = () => { setStep(-1); onZone(null); setTyped(last?.text.length ?? 0); };
  const ask = (text: string) => {
    const t = text.trim(); if (!t || thinking) return;
    setStep(-1); setQ("");
    setMsgs((m) => [...m, { from: "user", text: t }]);
    setThinking(true); onZone(null);
    setTimeout(() => { setThinking(false); say(answer(t)); }, 650);
  };
  const validate = () => {
    onValidate();
    setStep(-1);
    setMsgs((m) => [...m, { from: "user", text: "Valider le plan" }]);
    setThinking(true);
    setTimeout(() => { setThinking(false); say({ text: "C'est fait. Les messages sont partis. Je continue de surveiller et je vous préviens si la situation change.", zone: "map" }); }, 900);
  };

  return (
    <div key={side} className={`pop fixed z-50 right-3 left-3 bottom-3 sm:bottom-[104px] sm:w-[390px] ${side === "left" ? "sm:left-5 sm:right-auto" : "sm:right-5 sm:left-auto"}`} style={{ maxHeight: "min(560px, calc(100vh - 140px))" }} role="dialog" aria-label="Agent Amont">
      <div className="h-full max-h-[inherit] bg-white rounded-[12px] border border-line shadow-pop flex flex-col overflow-hidden">
      <div className="h-14 px-4 flex items-center gap-3 border-b border-line shrink-0">
        <span className="relative size-8 rounded-full bg-black text-white grid place-items-center"><LogoMark size={14} />
          <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-white" style={{ background: LIME }} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[13.5px] font-semibold leading-tight">Agent Amont</p>
          <p className="text-[11.5px] text-muted">{thinking ? "réfléchit…" : typing ? "écrit…" : touring ? `explique votre semaine · ${step + 1}/${steps.length}` : "à votre écoute"}</p>
        </div>
        <button onClick={() => { onZone(null); onClose(); }} aria-label="Réduire l'agent" className="size-8 rounded-[8px] grid place-items-center text-muted hover:text-ink hover:bg-soft transition-colors"><Icon name="x" size={14} /></button>
      </div>

      <div ref={list} className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-3">
        {msgs.map((m, i) => {
          const isLast = i === msgs.length - 1;
          const text = m.from === "agent" && isLast ? m.text.slice(0, typed) : m.text;
          return m.from === "user" ? (
            <div key={i} className="fade self-end max-w-[80%] bg-black text-white rounded-[10px] rounded-br-[3px] px-3 py-2 text-[13px] leading-snug">{m.text}</div>
          ) : (
            <div key={i} className="fade self-start max-w-[92%] flex flex-col gap-2">
              <button onClick={() => m.zone && onZone(m.zone)} disabled={!m.zone}
                className={`text-left bg-soft rounded-[10px] rounded-bl-[3px] px-3.5 py-2.5 text-[13.5px] leading-relaxed ${m.zone ? "hover:bg-[#ECEDEF] cursor-pointer" : "cursor-default"} transition-colors`}>
                {text}{isLast && typing && <span className="inline-block w-[7px] h-[14px] bg-ink/70 align-[-2px] ml-0.5 animate-pulse" />}
                {m.zone && !(isLast && typing) && <span className="flex items-center gap-1.5 mt-1.5 text-[11px] text-muted"><Icon name="search" size={11} />voir sur l&apos;écran</span>}
              </button>
              {m.cta && !(isLast && typing) && canValidate && (
                <div className="flex gap-2 fade">
                  <button onClick={validate} className="h-9 px-3.5 rounded-[8px] bg-black text-white text-[12.5px] font-medium inline-flex items-center gap-2 hover:bg-[#26272B] active:scale-[.98] transition-all"><Icon name="check" size={13} />Valider le plan</button>
                  <button onClick={skip} className="h-9 px-3 rounded-[8px] border border-line text-[12.5px] hover:border-ink transition-colors">J&apos;ai une question</button>
                </div>
              )}
            </div>
          );
        })}
        {thinking && (
          <div className="self-start bg-soft rounded-[10px] rounded-bl-[3px] px-3.5 py-3 flex gap-1">
            {[0, 1, 2].map((d) => <span key={d} className="size-1.5 rounded-full bg-ink/50 animate-bounce" style={{ animationDelay: `${d * 120}ms` }} />)}
          </div>
        )}
      </div>

      <div className="border-t border-line p-3 shrink-0 flex flex-col gap-2.5">
        {touring ? (
          <div className="flex items-center gap-2">
            <div className="flex gap-1 mr-auto">{steps.map((_, i) => <span key={i} className="h-1 rounded-[1px] transition-all duration-300" style={{ width: i === step ? 18 : 6, background: i <= step ? "#0E0E10" : "#E4E5E8" }} />)}</div>
            <button onClick={skip} className="h-9 px-3 rounded-[8px] text-[12.5px] text-muted hover:text-ink hover:bg-soft transition-colors">Passer</button>
            <button onClick={next} className="h-9 px-3.5 rounded-[8px] bg-black text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#26272B] active:scale-[.98] transition-all">
              {typing ? "Afficher" : step === steps.length - 1 ? "Terminer" : "Suivant"}<Icon name="arrowright" size={13} />
            </button>
          </div>
        ) : (
          <>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
              {suggestions.map((s) => (
                <button key={s} onClick={() => ask(s)} className="h-8 px-2.5 rounded-[8px] border border-line text-[12px] whitespace-nowrap hover:border-ink transition-colors shrink-0">{s}</button>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex items-center gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Posez une question à l'agent…" aria-label="Question"
                className="flex-1 h-10 px-3 rounded-[8px] border border-line text-[13px] outline-none focus:border-ink focus:ring-4 focus:ring-black/[.04] transition-all" />
              <button type="submit" disabled={!q.trim() || thinking} aria-label="Envoyer" className="size-10 rounded-[8px] bg-black text-white grid place-items-center disabled:opacity-30 hover:bg-[#26272B] transition-colors"><Icon name="arrowright" size={15} /></button>
            </form>
          </>
        )}
      </div>
      </div>
    </div>
  );
}

/** Cadre lumineux autour de l'élément [data-zone], le reste de l'écran est assombri. */
export function Spotlight({ zone }: { zone: string | null }) {
  const [r, setR] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!zone) { setR(null); return; }
    const upd = () => {
      const el = document.querySelector(`[data-zone="${zone}"]`);
      if (!el) { setR(null); return; }
      const b = el.getBoundingClientRect();
      setR((p) => (p && p.x === b.left && p.y === b.top && p.w === b.width && p.h === b.height ? p : { x: b.left, y: b.top, w: b.width, h: b.height }));
    };
    const el = document.querySelector(`[data-zone="${zone}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    upd();
    const id = setInterval(upd, 200);
    window.addEventListener("resize", upd);
    return () => { clearInterval(id); window.removeEventListener("resize", upd); };
  }, [zone]);
  return (
    <div className={`fixed z-40 pointer-events-none rounded-[12px] transition-all duration-500 ease-[cubic-bezier(.2,.7,.2,1)] ${r ? "opacity-100" : "opacity-0"}`}
      style={r ? { left: r.x - 6, top: r.y - 6, width: r.w + 12, height: r.h + 12, boxShadow: "0 0 0 9999px rgba(14,14,16,.32), 0 0 0 2px #0E0E10, 0 0 0 7px rgba(198,242,91,.75)" } : { left: "50%", top: "50%", width: 0, height: 0 }} />
  );
}
