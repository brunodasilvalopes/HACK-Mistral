"use client";
import type { Site } from "@/lib/types";
import { dotDate } from "@/lib/format";

export default function ForecastChart({ s }: { s: Site }) {
  const W = 680, H = 240, L = 40, R = 10, T = 14, B = 26;
  const all = [...s.history.map((h) => h.temp_c), ...s.days.flatMap((d) => [d.q10, d.q90]), s.threshold_c];
  const lo = Math.floor(Math.min(...all) - 0.5), hi = Math.ceil(Math.max(...all) + 0.5);
  const n = s.history.length + s.days.length;
  const X = (i: number) => L + (i * (W - L - R)) / (n - 1);
  const Y = (t: number) => T + ((hi - t) * (H - T - B)) / (hi - lo);
  const hi_i = s.history.length - 1;
  const last = s.history[hi_i].temp_c;
  const hist = s.history.map((h, i) => `${X(i)},${Y(h.temp_c)}`).join(" ");
  const med = [`${X(hi_i)},${Y(last)}`, ...s.days.map((d, i) => `${X(hi_i + 1 + i)},${Y(d.q50)}`)].join(" ");
  const band = [`${X(hi_i)},${Y(last)}`, ...s.days.map((d, i) => `${X(hi_i + 1 + i)},${Y(d.q90)}`), ...s.days.map((d, i) => `${X(hi_i + 1 + i)},${Y(d.q10)}`).reverse()].join(" ");
  const ticks = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((t) => (hi - lo > 6 ? t % 2 === 0 : true));
  const ev = s.days.findIndex((d) => d.date === s.event.date);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Température de la ${s.river} à ${s.site}, observée puis prévue sur 10 jours, seuil ${s.threshold_c} °C`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="#EFECE6" />
          <text x={0} y={Y(t) + 4} fill="#8A827E" style={{ font: "10px var(--font-mono)" }}>{t}°</text>
        </g>
      ))}
      <line x1={X(hi_i)} x2={X(hi_i)} y1={T} y2={H - B} stroke="#BFB8B5" strokeDasharray="2 3" />
      <polygon points={band} fill="#322D2A" fillOpacity={0.08} />
      <line x1={L} x2={W - R} y1={Y(s.threshold_c)} y2={Y(s.threshold_c)} stroke="#D9531E" strokeWidth={1.2} strokeDasharray="5 4" />
      <text x={L + 6} y={Y(s.threshold_c) + 14} fill="#B8441A" style={{ font: "10px var(--font-mono)", letterSpacing: ".06em" }}>SEUIL {s.threshold_c} °C</text>
      <polyline points={hist} fill="none" stroke="#322D2A" strokeWidth={1.8} />
      <polyline points={med} fill="none" stroke="#322D2A" strokeWidth={1.8} strokeDasharray="4 4" />
      {ev >= 0 && s.status !== "calme" && <circle cx={X(hi_i + 1 + ev)} cy={Y(s.days[ev].q50)} r={4.5} fill="#D9531E" />}
      <text x={L} y={H - 6} fill="#8A827E" style={{ font: "10px var(--font-mono)" }}>{dotDate(s.history[0].date)}</text>
      <text x={X(hi_i)} y={H - 6} textAnchor="middle" fill="#322D2A" style={{ font: "10px var(--font-mono)" }}>AUJ. {dotDate(s.history[hi_i].date)}</text>
      <text x={W - R} y={H - 6} textAnchor="end" fill="#8A827E" style={{ font: "10px var(--font-mono)" }}>{dotDate(s.days[s.days.length - 1].date)}</text>
    </svg>
  );
}
