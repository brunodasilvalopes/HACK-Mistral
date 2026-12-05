"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/* ============ Icônes (trait 1.6, 24×24) ============ */
const P: Record<string, ReactNode> = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  left: <path d="m15 18-6-6 6-6" />,
  right: <path d="m9 18 6-6-6-6" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  refresh: <><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" /></>,
  bell: <><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  printer: <><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="7" rx="2" /><path d="M7 14h10v6H7z" /></>,
  move: <><path d="M12 3v18M3 12h18" /><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></>,
  orbit: <><ellipse cx="12" cy="12" rx="9" ry="4" /><ellipse cx="12" cy="12" rx="4" ry="9" /></>,
  zoomin: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2M11 8v6M8 11h6" /></>,
  zoomout: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2M8 11h6" /></>,
  frame: <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />,
  save: <><path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></>,
  filter: <path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  expand: <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />,
  more: <><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="19" cy="12" r="1.4" fill="currentColor" /></>,
  sliders: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
  card: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 10h5M7 14h10" /></>,
  route: <><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  cube: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9" /></>,
  doc: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h4" /></>,
  inbox: <><path d="M4 13h4l1.5 2.5h5L16 13h4" /><path d="M5.5 5h13L20 13v6H4v-6z" /></>,
  thermo: <><path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z" /><path d="M12 9v7" /></>,
  bolt: <path d="M13 3 5 13h6l-1 8 8-10h-6z" />,
  send: <><path d="M21 3 10 14" /><path d="m21 3-7 18-4-7-7-4z" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 1 1 8 0v2.5" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  building: <><path d="M5 21V5l7-2v18M12 8h7v13M3 21h18" /><path d="M8 8h1M8 12h1M8 16h1M15 12h1M15 16h1" /></>,
  wave: <path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 16l-4-4 4-4M6 12h10" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2.1 1.2M17.7 15.3l2.1 1.2M4.2 16.5l2.1-1.2M17.7 8.7l2.1-1.2" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></>,
  arrowright: <path d="M5 12h14m-6-6 6 6-6 6" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></>,
  warning: <><path d="M12 3.5 21.5 20h-19z" /><path d="M12 10v4.5M12 17.2h.01" /></>,
  shield: <><path d="M12 3 19.5 6v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z" /><path d="m8.8 12.2 2.3 2.3 4.3-4.6" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />,
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  home: <><path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15V15h-6v5.5H5.5A1.5 1.5 0 0 1 4 19z" /></>,
  enter: <path d="M20 5v7a3 3 0 0 1-3 3H5m4-4-4 4 4 4" />,
  history: <><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" /><path d="M3 3v5h5M12 7.5V12l3 2" /></>,
};
export type IconName = keyof typeof P;
export const Icon = ({ name, size = 16, className = "", stroke = 1.6 }: { name: IconName; size?: number; className?: string; stroke?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">{P[name]}</svg>
);

/* ============ Logo : anneau de 8 carrés ============ */
const RING: [number, number][] = [[1, 0], [2, 0], [0, 1], [3, 1], [0, 2], [3, 2], [1, 3], [2, 3]];
export const LogoMark = ({ size = 22, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" className={`shrink-0 ${className}`} aria-hidden="true">
    {RING.map(([x, y]) => <rect key={`${x}${y}`} x={x * 10 + 1} y={y * 10 + 1} width="8" height="8" fill="currentColor" />)}
  </svg>
);
export const Logo = ({ className = "", size = 22, word = true }: { className?: string; size?: number; word?: boolean }) => (
  <span className={`flex items-center gap-2.5 ${className}`}>
    <LogoMark size={size} />
    {word && <span className="text-[17px] font-semibold tracking-[-0.01em]">Amont</span>}
  </span>
);

/* ============ Boutons ============ */
type BtnKind = "black" | "white" | "ghost" | "soft";
const BTN: Record<BtnKind, string> = {
  black: "bg-black text-white hover:bg-[#26272B] active:bg-black",
  white: "bg-white text-ink border border-line hover:border-line2 hover:bg-[#FAFAFB]",
  ghost: "text-ink2 hover:bg-black/[.04]",
  soft: "bg-soft text-ink hover:bg-[#E9EAED]",
};
export const Btn = ({ children, kind = "white", onClick, icon, className = "", disabled, type = "button", size = "md" }: {
  children?: ReactNode; kind?: BtnKind; onClick?: () => void; icon?: IconName; className?: string; disabled?: boolean; type?: "button" | "submit"; size?: "sm" | "md" | "lg";
}) => (
  <button type={type} onClick={onClick} disabled={disabled}
    className={`inline-flex items-center justify-center gap-2 rounded-[8px] font-medium whitespace-nowrap transition-all duration-150 active:scale-[.98] disabled:opacity-40 disabled:pointer-events-none ${size === "sm" ? "h-8 px-3 text-[12px]" : size === "lg" ? "h-12 px-6 text-[14px]" : "h-10 px-4 text-[13px]"} ${BTN[kind]} ${className}`}>
    {icon && <Icon name={icon} size={size === "sm" ? 14 : 16} />}
    {children}
  </button>
);

export const IconBtn = ({ icon, onClick, active = false, label, className = "", size = 36, spin = false }: {
  icon: IconName; onClick?: () => void; active?: boolean; label: string; className?: string; size?: number; spin?: boolean;
}) => (
  <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={active}
    style={{ width: size, height: size }}
    className={`grid place-items-center rounded-[8px] transition-all duration-150 active:scale-95 ${active ? "bg-black text-white" : "bg-white text-ink2 border border-line hover:border-line2 hover:text-ink"} ${className}`}>
    <Icon name={icon} size={16} className={spin ? "spin" : ""} />
  </button>
);

/* ============ Puces ============ */
export type Tone = "yellow" | "lime" | "violet" | "green" | "orange" | "sky" | "gray" | "red" | "black" | "white";
const CHIP: Record<Tone, string> = {
  yellow: "bg-yellow text-ink",
  lime: "bg-lime text-ink",
  violet: "bg-violet text-white",
  green: "bg-green-soft text-green-ink",
  orange: "bg-[#FDE8D2] text-orange-ink",
  sky: "bg-[#E2F2FB] text-sky-ink",
  gray: "bg-soft text-muted",
  red: "bg-[#FDE2E2] text-[#B23B3B]",
  black: "bg-black text-white",
  white: "bg-white text-ink border border-line",
};
export const Chip = ({ tone, children, size = "md", className = "" }: { tone: Tone; children: ReactNode; size?: "sm" | "md" | "lg"; className?: string }) => (
  <span className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium whitespace-nowrap ${size === "lg" ? "h-8 px-3 text-[14px]" : size === "sm" ? "h-5 px-1.5 text-[10.5px]" : "h-6 px-2.5 text-[12px]"} ${CHIP[tone]} ${className}`}>{children}</span>
);

/* ============ Popover ============ */
export function useOutside<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open, close]);
  return ref;
}

export type MenuItem = { label: string; icon?: IconName; onClick: () => void; hint?: string; danger?: boolean };
export function Menu({ trigger, items, align = "left", width = 220, header, up = false }: { trigger: (open: boolean, toggle: () => void) => ReactNode; items: MenuItem[]; align?: "left" | "right"; width?: number; header?: ReactNode; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div className={`pop absolute ${up ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"} z-50 bg-white rounded-[10px] shadow-pop border border-line p-1 ${align === "right" ? "right-0" : "left-0"}`} style={{ width }} role="menu">
          {header}
          {items.map((it) => (
            <button key={it.label} role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}
              className={`w-full flex items-center gap-2.5 h-8 px-2.5 rounded-[6px] text-left text-[13px] hover:bg-soft transition-colors ${it.danger ? "text-[#B23B3B]" : "text-ink"}`}>
              {it.icon && <Icon name={it.icon} size={15} className="text-muted" />}
              <span className="flex-1">{it.label}</span>
              {it.hint && <span className="text-[11px] text-muted">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Bouton pilule blanc avec chevron (barre de navigation). */
export const NavPill = ({ label, open, onClick, active = false }: { label: string; open: boolean; onClick: () => void; active?: boolean }) => (
  <button type="button" onClick={onClick} aria-expanded={open}
    className={`h-10 pl-4 pr-3 rounded-[8px] border inline-flex items-center gap-2 text-[13px] transition-colors ${open || active ? "bg-white border-line2 text-ink" : "bg-white border-line text-ink2 hover:border-line2 hover:text-ink"}`}>
    {label}<Icon name="chevron" size={14} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
  </button>
);

/** Liste déroulante « Libellé : valeur ⌄ » (filtres, en-tête). */
export function Select<T extends string>({ label, value, options, onChange, className = "", minWidth = 0, render }: {
  label?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string; minWidth?: number; render?: (v: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const cur = options.find((o) => o.value === value);
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ minWidth }}
        className={`w-full h-10 pl-3.5 pr-2.5 rounded-[8px] bg-white border inline-flex items-center gap-2 text-[12.5px] transition-colors ${open ? "border-line2" : "border-line hover:border-line2"}`}>
        {label && <span className="text-muted">{label}</span>}
        <span className="flex-1 text-left text-ink truncate">{render ? render(value) : cur?.label}</span>
        <Icon name="chevron" size={14} className={`text-ink2 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="pop absolute top-[calc(100%+6px)] left-0 z-50 min-w-full bg-white rounded-[10px] shadow-pop border border-line p-1 max-h-[280px] overflow-auto" role="listbox">
          {options.map((o) => (
            <button key={o.value} role="option" aria-selected={o.value === value} onClick={() => { onChange(o.value); setOpen(false); }}
              className={`w-full flex items-center gap-2 h-8 px-2.5 rounded-[6px] text-left text-[13px] whitespace-nowrap transition-colors ${o.value === value ? "bg-soft text-ink" : "text-ink2 hover:bg-soft"}`}>
              <span className="flex-1">{o.label}</span>
              {o.value === value && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Champ « Libellé  valeur » dans une boîte blanche (comme « Reg: 34521 »). */
export const Field = ({ label, value, onChange, type = "text", placeholder, suffix, icon, autoFocus, name, className = "" }: {
  label: string; value: string | number; onChange: (v: string) => void; type?: string; placeholder?: string; suffix?: string; icon?: IconName; autoFocus?: boolean; name?: string; className?: string;
}) => (
  <label className={`group h-11 px-3.5 rounded-[8px] bg-white border border-line hover:border-line2 focus-within:border-ink focus-within:ring-4 focus-within:ring-black/[.04] flex items-center gap-3 transition-all ${className}`}>
    {icon && <Icon name={icon} size={15} className="text-muted" />}
    <span className="text-muted text-[12.5px] whitespace-nowrap">{label}</span>
    <input name={name} type={type} value={value} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)}
      className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-ink text-right tabular placeholder:text-faint" />
    {suffix && <span className="text-muted text-[12px]">{suffix}</span>}
  </label>
);

export const Toggle = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
    className={`relative w-10 h-6 rounded-full transition-colors duration-200 ${checked ? "bg-black" : "bg-line2"}`}>
    <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow-soft transition-transform duration-200 ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
  </button>
);

/** Onglets soulignés (ZVF / TOW / TXW / LAW). */
export function UnderTabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const i = Math.max(0, tabs.findIndex((t) => t.value === value));
  return (
    <div className="relative grid border-b border-line" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }} role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={t.value === value} onClick={() => onChange(t.value)}
          className={`h-10 text-[13px] font-medium text-left transition-colors ${t.value === value ? "text-ink" : "text-faint hover:text-muted"}`}>{t.label}</button>
      ))}
      <span className="absolute -bottom-px left-0 h-[2px] bg-ink transition-transform duration-300 ease-out" style={{ width: `${100 / tabs.length}%`, transform: `translateX(${i * 100}%)` }} />
    </div>
  );
}

/** Onglets pilules (AWBs / Offloaded cargo history…). */
export function PillTabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={t.value === value} onClick={() => onChange(t.value)}
          className={`h-10 px-4 rounded-[8px] text-[13px] inline-flex items-center gap-2 transition-all duration-150 ${t.value === value ? "bg-black text-white" : "bg-white/70 text-ink2 border border-line hover:bg-white hover:text-ink"}`}>
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className={`min-w-5 h-5 px-1.5 rounded-[6px] text-[11px] grid place-items-center ${t.value === value ? "bg-white/20" : "bg-soft"}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Chiffre qui s'anime vers sa valeur. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now(), a = from.current, b = value;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 650), e = 1 - Math.pow(1 - k, 3);
      setV(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(v)}</>;
}
