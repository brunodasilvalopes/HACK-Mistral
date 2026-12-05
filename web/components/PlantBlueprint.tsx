"use client";

const INK = "#23221F", MUTED = "#8E8B84", FAINT = "#D9D6CF", HOT = "#E4723A";

/** Plan technique de la centrale (trait seul, sans cadre), annoté avec les valeurs du jour. */
export default function PlantBlueprint({ river, tempNow, peak, threshold, risk, riskDate, price, contract, alert }: {
  river: string; tempNow: string; peak: string; threshold: number; risk: number; riskDate: string; price: number; contract: number; alert: boolean;
}) {
  const d = (i: number) => ({ animationDelay: `${0.1 + i * 0.12}s` });
  const tower = (cx: number) =>
    `M${cx - 78},330 C${cx - 60},252 ${cx - 44},222 ${cx - 44},200 C${cx - 44},172 ${cx - 48},142 ${cx - 50},120 L${cx + 50},120 C${cx + 48},142 ${cx + 44},172 ${cx + 44},200 C${cx + 44},222 ${cx + 60},252 ${cx + 78},330`;
  const label = { font: "500 10.5px Inter, sans-serif", letterSpacing: ".09em", fill: MUTED } as const;
  const value = { font: "600 13px Inter, sans-serif", fill: INK } as const;
  const hot = alert ? HOT : INK;
  return (
    <svg viewBox="0 0 1100 450" className="w-full h-auto block" role="img" aria-label={`Plan de la centrale : eau ${tempNow}, seuil ${threshold} °C, risque d'arrêt ${risk} %`}>
      <defs>
        <pattern id="bp-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill={FAINT} /></pattern>
        <marker id="bp-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10" fill="none" stroke={INK} strokeWidth="1.4" /></marker>
      </defs>
      <rect x="0" y="0" width="1100" height="450" fill="url(#bp-dots)" opacity=".7" />

      {/* sol */}
      <line x1="30" y1="330" x2="1070" y2="330" stroke={INK} strokeWidth="1.2" pathLength={1} className="chart-draw" style={d(0)} />
      {Array.from({ length: 52 }, (_, i) => <line key={i} x1={34 + i * 20} y1="330" x2={26 + i * 20} y2="338" stroke={FAINT} strokeWidth="1" />)}

      {/* fleuve */}
      {[362, 378, 394].map((y, k) => (
        <path key={y} d={Array.from({ length: 27 }, (_, i) => `${i ? "Q" : "M"}${i ? `${30 + i * 40 - 20},${y + (i % 2 ? -5 : 5)} ` : ""}${30 + i * 40},${y}`).join(" ")}
          fill="none" stroke={k === 1 ? INK : FAINT} strokeWidth={k === 1 ? 1.1 : 1} pathLength={1} className="chart-draw" style={d(1 + k * 0.3)} />
      ))}
      <text x="40" y="440" style={label}>{river.toUpperCase()} · EAU DE REFROIDISSEMENT</text>

      {/* tours de refroidissement */}
      {[150, 330].map((cx, k) => (
        <g key={cx}>
          <path d={tower(cx)} fill="none" stroke={INK} strokeWidth="1.4" pathLength={1} className="chart-draw" style={d(2 + k)} />
          <ellipse cx={cx} cy="120" rx="50" ry="6" fill="none" stroke={INK} strokeWidth="1.2" className="chart-fade" style={d(3 + k)} />
          {[160, 200, 240, 280].map((y) => <line key={y} x1={cx - (y < 200 ? 46 : 44 + (y - 200) * 0.24)} y1={y} x2={cx + (y < 200 ? 46 : 44 + (y - 200) * 0.24)} y2={y} stroke={FAINT} strokeWidth="1" />)}
          <line x1={cx} y1="104" x2={cx} y2="336" stroke={FAINT} strokeDasharray="4 4" />
          {[0, 1, 2].map((j) => <circle key={j} cx={cx - 18 + j * 20} cy={92 - j * 14} r={14 + j * 5} fill="none" stroke={MUTED} strokeDasharray="2 4" className="chart-fade" style={d(5 + k + j * 0.3)} />)}
        </g>
      ))}
      <line x1="72" y1="72" x2="228" y2="72" stroke={MUTED} strokeWidth="1" />
      <line x1="72" y1="66" x2="72" y2="78" stroke={MUTED} /><line x1="228" y1="66" x2="228" y2="78" stroke={MUTED} />
      <text x="150" y="60" textAnchor="middle" style={label}>TOURS DE REFROIDISSEMENT</text>

      {/* réacteur */}
      <path d="M480,330 L480,210 A50,42 0 0 1 580,210 L580,330" fill="none" stroke={hot} strokeWidth="1.6" pathLength={1} className="chart-draw" style={d(4)} />
      <line x1="480" y1="226" x2="580" y2="226" stroke={FAINT} />
      <line x1="530" y1="168" x2="530" y2="336" stroke={FAINT} strokeDasharray="4 4" />
      <text x="530" y="300" textAnchor="middle" style={label}>RÉACTEUR</text>

      {/* salle des machines */}
      <path d="M610,330 L610,250 L650,236 L690,250 L730,236 L770,250 L810,236 L850,250 L850,330" fill="none" stroke={INK} strokeWidth="1.4" pathLength={1} className="chart-draw" style={d(5)} />
      {Array.from({ length: 10 }, (_, i) => <rect key={i} x={622 + i * 22} y="270" width="12" height="18" fill="none" stroke={FAINT} />)}
      <text x="730" y="315" textAnchor="middle" style={label}>SALLE DES MACHINES</text>

      {/* prise d'eau et rejet */}
      <path d="M430,370 L430,300 L480,300" fill="none" stroke={INK} strokeWidth="1.2" markerEnd="url(#bp-arrow)" pathLength={1} className="chart-draw" style={d(6)} />
      <path d="M790,330 L790,370" fill="none" stroke={INK} strokeWidth="1.2" markerEnd="url(#bp-arrow)" pathLength={1} className="chart-draw" style={d(6.5)} />
      <path d="M580,290 L610,290" fill="none" stroke={INK} strokeWidth="1.2" />

      {/* pylône et ligne vers le réseau */}
      <path d="M935,330 L955,150 L975,330 M941,276 L969,276 M946,226 L964,226 M937,180 L973,180 M927,196 L983,196" fill="none" stroke={INK} strokeWidth="1.2" pathLength={1} className="chart-draw" style={d(7)} />
      <path d="M850,262 Q900,230 937,182 M983,196 Q1030,220 1070,206" fill="none" stroke={INK} strokeWidth="1" strokeDasharray="1 0" pathLength={1} className="chart-draw" style={d(7.5)} />

      {/* annotations */}
      <g className="chart-fade" style={d(8)}>
        <line x1="430" y1="370" x2="470" y2="408" stroke={INK} strokeWidth=".8" /><circle cx="430" cy="370" r="3" fill={INK} />
        <text x="478" y="404" style={label}>PRISE D&apos;EAU · SEUIL LÉGAL {threshold} °C</text>
        <text x="478" y="421" style={value}>{tempNow} aujourd&apos;hui · pic prévu {peak}</text>
      </g>
      <g className="chart-fade" style={d(9)}>
        <line x1="560" y1="182" x2="640" y2="110" stroke={hot} strokeWidth=".8" /><circle cx="560" cy="182" r="3" fill={hot} />
        <line x1="640" y1="110" x2="700" y2="110" stroke={hot} strokeWidth=".8" />
        <text x="706" y="104" style={{ ...label, fill: hot }}>RISQUE D&apos;ARRÊT</text>
        <text x="706" y="122" style={{ ...value, fill: hot, fontSize: 15 }}>{risk} % · {riskDate}</text>
      </g>
      <g className="chart-fade" style={d(10)}>
        <line x1="1030" y1="206" x2="1030" y2="150" stroke={INK} strokeWidth=".8" /><circle cx="1030" cy="206" r="3" fill={INK} />
        <text x="1050" y="122" textAnchor="end" style={label}>PRIX AU PIC</text>
        <text x="1050" y="140" textAnchor="end" style={{ ...value, fill: price > contract * 1.5 ? HOT : INK }}>{price} €/MWh</text>
      </g>
    </svg>
  );
}
