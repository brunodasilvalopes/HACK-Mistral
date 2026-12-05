"use client";

const INK = "#23221F";
const FAINT = "#D9D6CF";

/** Centrale en fil de fer posée sur une plateforme, comme un dessin technique (statique). */
export default function WirePlant({ alert = false }: { alert?: boolean }) {
  const E = 0.3; // aplatissement des ellipses (vue en perspective)
  const ell = (cx: number, cy: number, rx: number, e = E) => `M${cx - rx},${cy} A${rx},${rx * e} 0 1 0 ${cx + rx},${cy} A${rx},${rx * e} 0 1 0 ${cx - rx},${cy}`;
  const dome = alert ? "#E4723A" : INK;

  // tour hyperboloïde : r² = Rw² + b²(h − h0)², r(0) = 1, r(0,68) = 0,62, r(1) = 0,72
  const prof = (h: number) => Math.sqrt(0.3844 + 1.331 * (h - 0.68) ** 2);
  const tower = (cx: number, base: number, R: number, H: number, spin: number, key: string) => {
    const par = Array.from({ length: 12 }, (_, i) => i / 11);
    const M = 24;
    return (
      <g key={key}>
        {/* silhouette pleine en blanc pour masquer ce qui est derrière */}
        <path d={[...Array.from({ length: 18 }, (_, j) => { const h = j / 17; return `${j ? "L" : "M"}${(cx - prof(h) * R).toFixed(1)},${(base - h * H).toFixed(1)}`; }),
          ...Array.from({ length: 18 }, (_, j) => { const h = 1 - j / 17; return `L${(cx + prof(h) * R).toFixed(1)},${(base - h * H).toFixed(1)}`; })].join(" ") + "Z"} fill="#fff" />
        {par.map((h, i) => <path key={key + "p" + i} d={ell(cx, base - h * H, prof(h) * R)} fill="none" stroke={INK}
          strokeWidth={i === 0 || i === 11 ? 1.1 : 0.55} strokeOpacity={i === 0 || i === 11 ? 0.9 : 0.5} />)}
        {Array.from({ length: M }, (_, k) => {
          const th = (2 * Math.PI * k) / M + spin;
          const front = Math.sin(th) > 0;
          const d = Array.from({ length: 18 }, (_, j) => {
            const h = j / 17, r = prof(h) * R;
            return `${j ? "L" : "M"}${(cx + r * Math.cos(th)).toFixed(1)},${(base - h * H + r * Math.sin(th) * E).toFixed(1)}`;
          }).join(" ");
          return <path key={key + "m" + k} d={d} fill="none" stroke={INK} strokeWidth={front ? 0.7 : 0.4} strokeOpacity={front ? 0.8 : 0.25} />;
        })}
        <line x1={cx} y1={base - H - 14} x2={cx} y2={base + 8} stroke={FAINT} strokeDasharray="4 4" />
      </g>
    );
  };

  const reactor = (cx: number, base: number, R: number) => {
    const lat = Array.from({ length: 6 }, (_, i) => (i / 6) * (Math.PI / 2));
    const wall = R * 0.45;
    return (
      <g>
        <path d={`M${cx - R},${base} L${cx - R},${base - wall} A${R},${R * E} 0 0 1 ${cx + R},${base - wall} L${cx + R},${base} A${R},${R * E} 0 0 1 ${cx - R},${base}`} fill="#fff" stroke={dome} strokeWidth="1" />
        <path d={`M${cx - R},${base - wall} A${R},${R} 0 0 1 ${cx + R},${base - wall}`} fill="#fff" stroke={dome} strokeWidth="1.1" />
        {lat.slice(1).map((p, i) => (
          <path key={i} d={`M${cx - R * Math.cos(p)},${base - wall - R * Math.sin(p)} A${R * Math.cos(p)},${R * Math.cos(p) * E} 0 0 0 ${cx + R * Math.cos(p)},${base - wall - R * Math.sin(p)}`}
            fill="none" stroke={dome} strokeWidth=".5" strokeOpacity=".7" />
        ))}
        {Array.from({ length: 9 }, (_, k) => {
          const th = Math.PI * (k + 0.5) / 9;
          return <path key={"v" + k} d={`M${cx - R * Math.cos(th)},${base - wall + R * Math.sin(th) * E} L${cx - R * Math.cos(th)},${base - wall + R * Math.sin(th) * E}`} stroke={dome} />;
        })}
        {Array.from({ length: 9 }, (_, k) => {
          const th = Math.PI * (k + 0.5) / 9;
          const d = Array.from({ length: 10 }, (_, j) => {
            const p = (j / 9) * (Math.PI / 2), r = R * Math.cos(p);
            return `${j ? "L" : "M"}${(cx - r * Math.cos(th)).toFixed(1)},${(base - wall - R * Math.sin(p) + r * Math.sin(th) * E).toFixed(1)}`;
          }).join(" ");
          return <path key={"m" + k} d={d} fill="none" stroke={dome} strokeWidth=".55" strokeOpacity=".75" />;
        })}
        {Array.from({ length: 9 }, (_, k) => {
          const x = cx - R + (2 * R * (k + 0.5)) / 9;
          return <line key={"w" + k} x1={x} y1={base - wall + Math.sqrt(Math.max(0, R * R - (x - cx) ** 2)) * E} x2={x} y2={base + Math.sqrt(Math.max(0, R * R - (x - cx) ** 2)) * E} stroke={dome} strokeWidth=".45" strokeOpacity=".6" />;
        })}
      </g>
    );
  };

  // plateforme
  const P = { cx: 285, cy: 420, rx: 262, ry: 74, h: 26 };
  const label = { font: "500 9.5px Inter, sans-serif", letterSpacing: ".12em", fill: "#8E8B84" } as const;

  return (
    <div className="relative w-full select-none" aria-hidden="true">
      <svg viewBox="0 0 570 580" className="w-full h-auto block overflow-visible">
        <defs>
          <clipPath id="wp-top"><ellipse cx={P.cx} cy={P.cy} rx={P.rx} ry={P.ry} /></clipPath>
        </defs>

        {/* plateforme : dessus quadrillé + tranche */}
        <path d={`M${P.cx - P.rx},${P.cy} L${P.cx - P.rx},${P.cy + P.h} A${P.rx},${P.ry} 0 0 0 ${P.cx + P.rx},${P.cy + P.h} L${P.cx + P.rx},${P.cy}`} fill="#F3F1EC" stroke={INK} strokeWidth="1" />
        <ellipse cx={P.cx} cy={P.cy} rx={P.rx} ry={P.ry} fill="#fff" stroke={INK} strokeWidth="1.1" />
        <g clipPath="url(#wp-top)">
          {Array.from({ length: 23 }, (_, i) => <line key={"gx" + i} x1={P.cx - P.rx + i * 24} y1={P.cy - P.ry} x2={P.cx - P.rx + i * 24 - 40} y2={P.cy + P.ry} stroke={FAINT} strokeWidth=".8" />)}
          {Array.from({ length: 8 }, (_, i) => <line key={"gy" + i} x1={P.cx - P.rx} y1={P.cy - P.ry + i * 20} x2={P.cx + P.rx} y2={P.cy - P.ry + i * 20} stroke={FAINT} strokeWidth=".8" />)}
        </g>
        <ellipse cx={P.cx} cy={P.cy} rx={P.rx - 14} ry={P.ry - 4} fill="none" stroke={FAINT} strokeDasharray="3 5" />

        {/* bâtiments, de l'arrière vers l'avant */}
        {tower(388, 410, 104, 250, 0.4, "b")}
        {tower(222, 432, 118, 290, 0.15, "a")}
        {reactor(430, 452, 50)}

        {/* vapeur (dessin) */}
        {[0, 1, 2].map((i) => <circle key={i} cx={212 + i * 16} cy={112 - i * 22} r={14 + i * 7} fill="none" stroke={INK} strokeOpacity={0.3 - i * 0.07} strokeDasharray="2 4" />)}

        {/* cotes et légendes */}
        <line x1={P.cx - P.rx} y1={P.cy + P.ry + P.h + 18} x2={P.cx + P.rx} y2={P.cy + P.ry + P.h + 18} stroke="#B9B5AC" strokeWidth=".8" />
        <line x1={P.cx - P.rx} y1={P.cy + P.ry + P.h + 12} x2={P.cx - P.rx} y2={P.cy + P.ry + P.h + 24} stroke="#B9B5AC" strokeWidth=".8" />
        <line x1={P.cx + P.rx} y1={P.cy + P.ry + P.h + 12} x2={P.cx + P.rx} y2={P.cy + P.ry + P.h + 24} stroke="#B9B5AC" strokeWidth=".8" />
        <text x={P.cx} y={P.cy + P.ry + P.h + 38} textAnchor="middle" style={label}>SITE DE PRODUCTION · VUE AXONOMÉTRIQUE</text>
        <text x="96" y="160" style={label}>TOUR A</text>
        <text x="455" y="140" style={label}>TOUR B</text>
        <text x="486" y="398" style={{ ...label, fill: alert ? "#E4723A" : "#8E8B84" }}>RÉACTEUR</text>
      </svg>
    </div>
  );
}
