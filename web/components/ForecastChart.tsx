"use client";
import { useState } from "react";
import type { Site } from "@/lib/types";
import { deg, dotDate, pct } from "@/lib/format";

/** Température observée (14 j) puis prévue (10 j) avec bande q10–q90 et seuil. */
export default function ForecastChart({ s, height = 220, compact = false }: { s: Site; height?: number; compact?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = height, L = compact ? 26 : 34, R = 8, T = 12, B = 22;
  const hist = compact ? s.history.slice(-5) : s.history;
  const all = [...hist.map((h) => h.temp_c), ...s.days.flatMap((d) => [d.q10, d.q90]), s.threshold_c];
  const lo = Math.floor(Math.min(...all) - 0.4), hi = Math.ceil(Math.max(...all) + 0.4);
  const n = hist.length + s.days.length;
  const X = (i: number) => L + (i * (W - L - R)) / (n - 1);
  const Y = (t: number) => T + ((hi - t) * (H - T - B)) / (hi - lo);
  const hi_i = hist.length - 1;
  const last = hist[hi_i].temp_c;
  const histPts = hist.map((h, i) => `${X(i)},${Y(h.temp_c)}`).join(" ");
  const med = [`${X(hi_i)},${Y(last)}`, ...s.days.map((d, i) => `${X(hi_i + 1 + i)},${Y(d.q50)}`)].join(" ");
  const band = [`${X(hi_i)},${Y(last)}`, ...s.days.map((d, i) => `${X(hi_i + 1 + i)},${Y(d.q90)}`), ...s.days.map((d, i) => `${X(hi_i + 1 + i)},${Y(d.q10)}`).reverse()].join(" ");
  const ticks = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((t) => (hi - lo > 5 ? t % 2 === 0 : true));
  const ev = s.days.findIndex((d) => d.date === s.event.date);
  const hd = hover !== null ? s.days[hover] : null;
  const font = { font: "500 10px Inter, sans-serif" };
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" role="img" aria-label={`Température de la ${s.river} à ${s.site}, prévue sur 10 jours, seuil ${s.threshold_c} °C`}
        onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={`band-${s.site}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#6466F1" stopOpacity=".22" /><stop offset="1" stopColor="#6466F1" stopOpacity=".06" /></linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="#EEEFF1" />
            <text x={0} y={Y(t) + 3.5} fill="#A3A6AC" style={font}>{t}°</text>
          </g>
        ))}
        <rect x={X(hi_i)} y={T} width={W - R - X(hi_i)} height={H - T - B} fill="#F7F7F9" />
        <polygon points={band} fill={`url(#band-${s.site})`} />
        <line x1={L} x2={W - R} y1={Y(s.threshold_c)} y2={Y(s.threshold_c)} stroke="#F06464" strokeWidth={1.2} strokeDasharray="4 4" />
        {!compact && <text x={L + 4} y={Y(s.threshold_c) - 5} fill="#D24B4B" style={font}>Seuil {s.threshold_c} °C</text>}
        <polyline points={histPts} fill="none" stroke="#121214" strokeWidth={1.8} strokeLinejoin="round" />
        <polyline points={med} fill="none" stroke="#6466F1" strokeWidth={1.8} strokeDasharray="4 3" strokeLinejoin="round" />
        {ev >= 0 && s.status !== "calme" && (
          <g><circle cx={X(hi_i + 1 + ev)} cy={Y(s.days[ev].q50)} r={8} fill="#F3BB6C" opacity=".35" /><circle cx={X(hi_i + 1 + ev)} cy={Y(s.days[ev].q50)} r={4} fill="#E19A3C" /></g>
        )}
        <circle cx={X(hi_i)} cy={Y(last)} r={3.5} fill="#121214" />
        {hd && hover !== null && <line x1={X(hi_i + 1 + hover)} x2={X(hi_i + 1 + hover)} y1={T} y2={H - B} stroke="#121214" strokeOpacity=".25" />}
        {s.days.map((d, i) => (
          <rect key={d.date} x={X(hi_i + 1 + i) - (W - L - R) / (n - 1) / 2} y={T} width={(W - L - R) / (n - 1)} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
        <text x={L} y={H - 5} fill="#A3A6AC" style={font}>{dotDate(hist[0].date)}</text>
        <text x={X(hi_i)} y={H - 5} textAnchor="middle" fill="#121214" style={font}>Auj. {dotDate(hist[hi_i].date)}</text>
        <text x={W - R} y={H - 5} textAnchor="end" fill="#A3A6AC" style={font}>{dotDate(s.days[s.days.length - 1].date)}</text>
      </svg>
      {hd && hover !== null && (
        <div className="pop absolute top-1 pointer-events-none bg-black text-white rounded-[8px] px-2.5 py-1.5 text-[11px] leading-tight shadow-pop tabular"
          style={{ left: `${(X(hi_i + 1 + hover) / W) * 100}%`, transform: `translateX(${hover > 6 ? "-105%" : "8px"})` }}>
          <div className="font-medium">{dotDate(hd.date)} · {deg(hd.q50)}</div>
          <div className="text-white/60">{deg(hd.q10)} – {deg(hd.q90)} · {pct(hd.p_over)}</div>
        </div>
      )}
    </div>
  );
}
