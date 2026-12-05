"use client";
import { useEffect, useState } from "react";

const INK = "#23221F";

/** Centrale en fil de fer (deux tours de refroidissement + dôme du réacteur), qui tourne lentement et flotte. */
export default function WirePlant({ alert = false }: { alert?: boolean }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0, last = 0;
    const loop = (now: number) => {
      if (now - last > 40) { setT(now / 1000); last = now; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const E = 0.3; // aplatissement des ellipses (vue en perspective)
  const ell = (cx: number, cy: number, rx: number) => `M${cx - rx},${cy} A${rx},${rx * E} 0 1 0 ${cx + rx},${cy} A${rx},${rx * E} 0 1 0 ${cx - rx},${cy}`;

  // tour hyperboloïde : r² = Rw² + b²(h − h0)², r(0) = 1, r(0,68) = 0,62, r(1) = 0,72
  const prof = (h: number) => Math.sqrt(0.3844 + 1.331 * (h - 0.68) ** 2);
  const tower = (cx: number, base: number, R: number, H: number, spin: number, key: string) => {
    const par = Array.from({ length: 12 }, (_, i) => i / 11);
    const M = 26;
    const mer = Array.from({ length: M }, (_, k) => {
      const th = (2 * Math.PI * k) / M + spin;
      const front = Math.sin(th) > 0;
      const d = Array.from({ length: 18 }, (_, j) => {
        const h = j / 17, r = prof(h) * R;
        return `${j ? "L" : "M"}${(cx + r * Math.cos(th)).toFixed(1)},${(base - h * H + r * Math.sin(th) * E).toFixed(1)}`;
      }).join(" ");
      return <path key={key + "m" + k} d={d} fill="none" stroke={INK} strokeWidth={front ? 0.75 : 0.45} strokeOpacity={front ? 0.85 : 0.35} />;
    });
    return (
      <g key={key}>
        {par.map((h, i) => <path key={key + "p" + i} d={ell(cx, base - h * H, prof(h) * R)} fill="none" stroke={INK} strokeWidth={i === 0 || i === 11 ? 1.1 : 0.6} strokeOpacity={i === 0 || i === 11 ? 0.9 : 0.55} />)}
        {mer}
      </g>
    );
  };

  const dome = (cx: number, base: number, R: number, spin: number) => {
    const lat = Array.from({ length: 7 }, (_, i) => (i / 7) * (Math.PI / 2));
    const M = 20;
    return (
      <g>
        <path d={ell(cx, base, R)} fill="#fff" stroke={alert ? "#E4723A" : INK} strokeWidth="1.1" />
        <path d={`M${cx - R},${base} L${cx - R},${base + R * 0.35} A${R},${R * E} 0 0 0 ${cx + R},${base + R * 0.35} L${cx + R},${base}`} fill="#fff" stroke={alert ? "#E4723A" : INK} strokeWidth=".9" />
        {lat.slice(1).map((p, i) => <path key={"l" + i} d={ell(cx, base - R * Math.sin(p), R * Math.cos(p))} fill="none" stroke={alert ? "#E4723A" : INK} strokeWidth=".55" strokeOpacity=".7" />)}
        {Array.from({ length: M }, (_, k) => {
          const th = (2 * Math.PI * k) / M + spin;
          if (Math.sin(th) < -0.05) return null;
          const d = Array.from({ length: 12 }, (_, j) => {
            const p = (j / 11) * (Math.PI / 2), r = R * Math.cos(p);
            return `${j ? "L" : "M"}${(cx + r * Math.cos(th)).toFixed(1)},${(base - R * Math.sin(p) + r * Math.sin(th) * E).toFixed(1)}`;
          }).join(" ");
          return <path key={"d" + k} d={d} fill="none" stroke={alert ? "#E4723A" : INK} strokeWidth=".6" strokeOpacity=".8" />;
        })}
      </g>
    );
  };

  const spin = t * 0.25;
  return (
    <div className="relative w-full select-none" aria-hidden="true">
      <div className="float-y">
        <svg viewBox="0 0 560 470" className="w-full h-auto block overflow-visible">
          {/* vapeur */}
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={210 + Math.sin(t * 0.6 + i) * 6} cy={62 - ((t * 9 + i * 18) % 54)} r={14 + i * 6 + ((t * 9 + i * 18) % 54) * 0.25}
              fill="none" stroke={INK} strokeOpacity={0.35 * (1 - ((t * 9 + i * 18) % 54) / 54)} strokeDasharray="2 4" />
          ))}
          {tower(395, 395, 132, 270, -spin * 0.9, "b")}
          {tower(205, 420, 145, 305, spin, "a")}
          {dome(92, 420, 60, spin * 1.2)}
        </svg>
      </div>
      <div className="mx-auto w-[70%] h-6 rounded-[50%] float-shadow" style={{ background: "radial-gradient(closest-side, rgba(35,34,31,.16), rgba(35,34,31,0))" }} />
    </div>
  );
}
