import type { ReactNode } from "react";

/** Étiquette mono majuscule précédée d'un carré (■ MISSION). */
export const Label = ({ children, dot = "currentColor", className = "" }: { children: ReactNode; dot?: string; className?: string }) => (
  <p className={`label flex items-center gap-2 self-start ${className}`}>
    <span className="inline-block size-[6px] shrink-0" style={{ background: dot }} />
    {children}
  </p>
);

type Variant = "dark" | "light" | "glass" | "white";
const VARIANTS: Record<Variant, string> = {
  dark: "bg-night text-white hover:bg-ink",
  light: "bg-white text-ink border border-[#D9D5CE] hover:border-ink",
  glass: "glass text-white border border-white/15 hover:bg-white/20",
  white: "bg-white text-night hover:bg-sand",
};

/** Bouton pilule, avec flèche ronde optionnelle. */
export const Pill = ({ children, onClick, variant = "dark", arrow = false, disabled = false, className = "", ariaLabel }: {
  children: ReactNode; onClick?: () => void; variant?: Variant; arrow?: boolean; disabled?: boolean; className?: string; ariaLabel?: string;
}) => (
  <button type="button" onClick={onClick} disabled={disabled} aria-label={ariaLabel}
    className={`h-10 rounded-full text-[14px] inline-flex items-center gap-3 transition-colors disabled:opacity-40 disabled:pointer-events-none ${arrow ? "pl-5 pr-1" : "px-5"} ${VARIANTS[variant]} ${className}`}>
    {children}
    {arrow && (
      <span className={`size-8 rounded-full grid place-items-center text-[13px] ${variant === "dark" || variant === "glass" ? "bg-white text-night" : "bg-night text-white"}`} aria-hidden="true">→</span>
    )}
  </button>
);

/** Rond + / − des listes dépliables. */
export const PlusIcon = ({ open }: { open: boolean }) => (
  <span className={`size-9 shrink-0 rounded-full border grid place-items-center text-[18px] font-light transition-colors ${open ? "bg-night border-night text-white" : "border-[#D2CDC5] text-ink"}`} aria-hidden="true">
    {open ? "−" : "+"}
  </span>
);

/** Grand chiffre fin + légende mono. */
export const BigNumber = ({ value, caption, tone = "ink", size = "lg" }: { value: string; caption: string; tone?: "ink" | "signal" | "muted"; size?: "lg" | "md" }) => (
  <div className="flex flex-col gap-2">
    <span className={`num leading-[0.95] ${size === "lg" ? "text-[clamp(56px,6.4vw,104px)]" : "text-[clamp(40px,4vw,64px)]"} ${tone === "signal" ? "text-signal" : tone === "muted" ? "text-stone" : ""}`}>{value}</span>
    <span className="label text-muted">{caption}</span>
  </div>
);
