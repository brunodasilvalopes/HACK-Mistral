"use client";
import { useState } from "react";
import type { Site } from "@/lib/types";
import { deg, dotDate, pct } from "@/lib/format";

/** Courbe sobre : 14 jours observés (trait plein) puis 10 jours prévus (pointillé + bande), seuil légal. */
export default function TempChart({ s, height = 280 }: { s: Site; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = height, L = 8, R = 8, T = 28, B = 30;
  const hist = s.history;
  const all = [...hist.map((h) => h.temp_c), ...s.days.flatMap((d) => [d.q10, d.q90]), s.threshold_c];
  const lo = Math.floor(Math.min(...all) - 0.6), hi = Math.ceil(Math.max(...all) + 0.6);
  const n = hist.length + s.days.length;
  const X = (i: number) => L + (i * (W - L - R)) / (n - 1);
  const Y = (t: number) => T + ((hi - t) * (H - T - B)) / (hi - lo);
  const k = hist.length - 1;
  const last = hist[k].temp_c;
  const line = (p: [number, number][]) => p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const histD = line(hist.map((h, i) => [X(i), Y(h.temp_c)]));
  const medD = line([[X(k), Y(last)], ...s.days.map((d, i) => [X(k + 1 + i), Y(d.q50)] as [number, number])]);
  const band = [[X(k), Y(last)], ...s.days.map((d, i) => [X(k + 1 + i), Y(d.q90)]), ...s.days.map((d, i) => [X(k + 1 + i), Y(d.q10)]).reverse()] as [number, number][];
  const bandD = line(band) + "Z";
  const ev = s.days.findIndex((d) => d.date === s.event.date);
  const alert = s.status !== "calme" && ev >= 0;
  const hd = hover !== null ? s.days[hover] : null;
  const step = (W - L - R) / (n - 1);
  const mono = { font: "500 10.5px Inter, sans-serif", letterSpacing: ".02em" };

  return (
    <div className="relative select-none">
      <svg key={s.site + s.history[0].date} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block overflow-visible" role="img"
        aria-label={`Température de la ${s.river} à ${s.site} : ${deg(last)} aujourd'hui, seuil ${s.threshold_c} °C`} onMouseLeave={() => setHover(null)}>
        {/* zone au-dessus du seuil */}
        <rect x={L} y={T} width={W - L - R} height={Math.max(0, Y(s.threshold_c) - T)} fill="#0E0E10" opacity=".035" />
        {/* futur */}
        <rect x={X(k)} y={T - 18} width={W - R - X(k)} height={H - T - B + 18} fill="#0E0E10" opacity=".025" rx="10" />
        <text x={X(k) + 10} y={T - 5} fill="#8C8F96" style={mono}>PRÉVISION 10 JOURS</text>
        <text x={L} y={T - 5} fill="#8C8F96" style={mono}>OBSERVÉ</text>

        <path d={bandD} fill="#0E0E10" fillOpacity=".07" className="chart-fade" />
        <line x1={L} x2={W - R} y1={Y(s.threshold_c)} y2={Y(s.threshold_c)} stroke="#0E0E10" strokeWidth="1" strokeDasharray="3 5" opacity=".5" />
        <text x={L} y={Y(s.threshold_c) - 7} fill="#0E0E10" style={mono}>SEUIL {s.threshold_c} °C</text>

        <path d={histD} fill="none" stroke="#0E0E10" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="chart-draw" />
        <path d={medD} fill="none" stroke="#0E0E10" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray="1 6" className="chart-fade" style={{ animationDelay: ".7s" }} />

        <circle cx={X(k)} cy={Y(last)} r="5" fill="#fff" stroke="#0E0E10" strokeWidth="2.2" className="chart-fade" style={{ animationDelay: ".6s" }} />
        {alert && (
          <g className="chart-fade" style={{ animationDelay: "1s" }}>
            <circle cx={X(k + 1 + ev)} cy={Y(s.days[ev].q50)} r="14" fill="#FF5A1F" opacity=".18" className="ping-svg" />
            <circle cx={X(k + 1 + ev)} cy={Y(s.days[ev].q50)} r="6" fill="#FF5A1F" />
          </g>
        )}

        {hd && hover !== null && (
          <g>
            <line x1={X(k + 1 + hover)} x2={X(k + 1 + hover)} y1={T} y2={H - B} stroke="#0E0E10" opacity=".2" />
            <circle cx={X(k + 1 + hover)} cy={Y(hd.q50)} r="4" fill="#0E0E10" />
          </g>
        )}
        {s.days.map((d, i) => (
          <rect key={d.date} x={X(k + 1 + i) - step / 2} y={T} width={step} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}

        <text x={L} y={H - 8} fill="#8C8F96" style={mono}>{dotDate(hist[0].date)}</text>
        <text x={X(k)} y={H - 8} textAnchor="middle" fill="#0E0E10" style={mono}>AUJOURD&apos;HUI</text>
        <text x={W - R} y={H - 8} textAnchor="end" fill="#8C8F96" style={mono}>{dotDate(s.days[s.days.length - 1].date)}</text>
      </svg>

      {hd && hover !== null && (
        <div className="pop absolute top-0 pointer-events-none bg-black text-white rounded-[10px] px-3 py-2 text-[12px] leading-snug shadow-pop tabular"
          style={{ left: `${(X(k + 1 + hover) / W) * 100}%`, transform: `translateX(${hover > 5 ? "calc(-100% - 10px)" : "10px"})` }}>
          <div className="font-medium">{dotDate(hd.date)} · {deg(hd.q50)}</div>
          <div className="text-white/55">Risque de dépassement {pct(hd.p_over)}</div>
        </div>
      )}
    </div>
  );
}
