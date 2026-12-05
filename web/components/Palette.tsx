"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./kit";

export type Command = { group: string; label: string; icon: IconName; hint?: string; run: () => void };

/** Palette « Actions rapides » (⌘K) : recherche, flèches, Entrée, Échap. */
export default function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const items = useMemo(() => commands.filter((c) => norm(`${c.label} ${c.group} ${c.hint ?? ""}`).includes(norm(q.trim()))), [commands, q]);

  useEffect(() => setI(0), [q]);
  useEffect(() => { list.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" }); }, [i]);

  const exec = (c?: Command) => { if (!c) return; onClose(); setTimeout(c.run, 0); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); exec(items[i]); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
  };

  let last = "";
  return (
    <div className="fixed inset-0 z-[70] flex justify-center items-start pt-[14vh] px-4" role="dialog" aria-modal="true" aria-label="Actions rapides">
      <button className="fade absolute inset-0 bg-black/25 backdrop-blur-[2px] cursor-default" onClick={onClose} aria-label="Fermer" />
      <div className="pop relative w-full max-w-[560px] bg-white rounded-[12px] border border-line shadow-pop overflow-hidden" onKeyDown={onKey}>
        <div className="h-12 px-4 flex items-center gap-3 border-b border-line">
          <Icon name="search" size={16} className="text-muted" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher une action, une centrale…"
            className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-faint" aria-label="Rechercher" />
          <kbd className="h-6 px-1.5 rounded-[6px] border border-line text-[11px] text-muted grid place-items-center font-sans">Échap</kbd>
        </div>
        <div ref={list} className="max-h-[360px] overflow-y-auto p-1.5">
          {items.length === 0 && <p className="px-3 py-8 text-center text-[13px] text-muted">Aucun résultat pour « {q} »</p>}
          {items.map((c, k) => {
            const head = c.group !== last ? (last = c.group) : null;
            return (
              <div key={c.group + c.label}>
                {head && <p className="px-2.5 pt-2.5 pb-1 text-[11.5px] text-muted">{head}</p>}
                <button data-i={k} onMouseMove={() => setI(k)} onClick={() => exec(c)}
                  className={`w-full h-9 px-2.5 rounded-[8px] flex items-center gap-2.5 text-left text-[13.5px] transition-colors ${k === i ? "bg-[#EFEFF1]" : ""}`}>
                  <Icon name={c.icon} size={15} className="text-ink2" />
                  <span className="flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="text-[12px] text-muted tabular">{c.hint}</span>}
                  {k === i && <Icon name="enter" size={14} className="text-muted" />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="h-9 px-4 border-t border-line flex items-center gap-4 text-[11.5px] text-muted bg-[#FAFAFB]">
          <span>↑↓ naviguer</span><span>↵ exécuter</span><span className="ml-auto">⌘K pour ouvrir</span>
        </div>
      </div>
    </div>
  );
}
