"use client";
import type { Action, Client, Site } from "@/lib/types";

const ALERT = "#FF5A1F";
const LIME = "#B9E84A";
const INK = "#0E0E10";

type N = { id: string; x: number; y: number; w: number; h: number };
const W = 1000, H = 700;

const link = (a: N, b: N) => {
  const x1 = a.x + a.w / 2, x2 = b.x - b.w / 2, mx = (x1 + x2) / 2;
  return `M${x1},${a.y} C${mx},${a.y} ${mx},${b.y} ${x2},${b.y}`;
};

/** Carte du réseau énergétique du client : fleuves → centrales → réseau → fournisseur / marché → data center → leviers. */
export default function EnergyMap({ sites, day, focus, onFocus, client, sent, price, build }: {
  sites: Site[]; day: number; focus: string; onFocus: (s: string) => void; client: Client;
  sent: Set<Action["to"]>; price: number; build: number;
}) {
  const ys = [130, 270, 410, 550];
  const rivers: N[] = sites.map((s, i) => ({ id: "r" + s.site, x: 78, y: ys[i], w: 110, h: 40 }));
  const plants: N[] = sites.map((s, i) => ({ id: "p" + s.site, x: 290, y: ys[i], w: 168, h: 56 }));
  const grid: N = { id: "grid", x: 505, y: 340, w: 132, h: 56 };
  const supplier: N = { id: "sup", x: 700, y: 205, w: 168, h: 56 };
  const market: N = { id: "mkt", x: 700, y: 475, w: 168, h: 56 };
  const dc: N = { id: "dc", x: 888, y: 340, w: 176, h: 84 };
  const agg: N = { id: "agg", x: 888, y: 130, w: 150, h: 44 };
  const infra: N = { id: "inf", x: 888, y: 550, w: 150, h: 44 };
  const exposed = Math.round(client.mw * (1 - client.covered_pct / 100));
  const fixed = client.mw - exposed;
  const hot = price > client.contract_price + 30;

  const D = (i: number) => ({ animationDelay: `${0.25 + i * 0.12}s` });
  let k = 0;

  return (
    <svg key={build} viewBox={`0 ${20} ${W} ${H - 40}`} className="w-full h-full" role="img" aria-label={`Réseau énergétique de ${client.name}`}>
      <defs>
        <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#D5D7DB" /></pattern>
      </defs>
      <rect width={W} height={H} fill="url(#dots)" opacity=".7" />

      {/* colonnes */}
      {[["FLEUVES", 78], ["CENTRALES", 290], ["RÉSEAU", 505], ["CONTRATS", 700], ["VOTRE SITE", 888]].map(([t, x], i) => (
        <text key={t as string} x={x as number} y={52} textAnchor="middle" className="chart-fade" style={{ ...D(i), font: "600 10px Inter, sans-serif", letterSpacing: ".12em", fill: "#A3A6AC" }}>{t}</text>
      ))}

      {/* ---------- liens ---------- */}
      {sites.map((s, i) => {
        const p = s.days[day]?.p_over ?? 0;
        const alert = p >= 0.6;
        const dRiver = link(rivers[i], plants[i]);
        const dGrid = link(plants[i], grid);
        return (
          <g key={"l" + s.site}>
            <path d={dRiver} fill="none" stroke="#C9CDD3" strokeWidth="1.5" pathLength={1} className="chart-draw" style={D(k++)} />
            <path d={dGrid} fill="none" stroke={alert ? ALERT : "#B5B8BE"} strokeWidth={alert ? 2 : 1.5} strokeDasharray={alert ? "5 5" : undefined} style={{ transition: "stroke .5s" }} />
            <circle r="2.6" fill={alert ? ALERT : INK} opacity=".8">
              <animateMotion dur={`${alert ? 4.5 : 2.6}s`} begin={`${1.6 + i * 0.2}s`} repeatCount="indefinite" path={dGrid} />
            </circle>
            <circle r="2" fill="#9DB3C8">
              <animateMotion dur="3s" begin={`${1.4 + i * 0.2}s`} repeatCount="indefinite" path={dRiver} />
            </circle>
          </g>
        );
      })}
      {[
        { d: link(grid, supplier), c: "#B5B8BE", w: 1.5, dot: INK, dur: 2.4, label: null },
        { d: link(grid, market), c: hot ? ALERT : "#B5B8BE", w: 1.5, dot: hot ? ALERT : INK, dur: 2.4, label: null },
        { d: link(supplier, dc), c: INK, w: 1 + fixed / 12, dot: INK, dur: 2.2, label: `${fixed} MW à prix fixe` },
        { d: link(market, dc), c: hot ? ALERT : INK, w: 1 + exposed / 12, dot: hot ? ALERT : INK, dur: hot ? 1.3 : 2.2, label: `${exposed} MW au prix du marché` },
      ].map((l, i) => (
        <g key={"m" + i}>
          <path d={l.d} fill="none" stroke={l.c} strokeWidth={l.w} strokeLinecap="round" pathLength={1} className="chart-draw" style={{ ...D(4 + i), transition: "stroke .5s" }} />
          <circle r="3" fill={l.dot}><animateMotion dur={`${l.dur}s`} begin={`${2 + i * 0.15}s`} repeatCount="indefinite" path={l.d} /></circle>
        </g>
      ))}
      {/* leviers d'action */}
      {([[agg, "agregateur"], [supplier, "fournisseur"], [infra, "infra"]] as const).map(([n, to]) => {
        const on = sent.has(to);
        const d = n === supplier
          ? `M${dc.x - dc.w / 2 + 20},${dc.y - dc.h / 2} C${dc.x - 60},${dc.y - 110} ${supplier.x + 110},${supplier.y - 50} ${supplier.x + supplier.w / 2 - 20},${supplier.y - supplier.h / 2}`
          : `M${dc.x},${dc.y + (n.y < dc.y ? -dc.h / 2 : dc.h / 2)} L${n.x},${n.y + (n.y < dc.y ? n.h / 2 : -n.h / 2)}`;
        return (
          <g key={to}>
            <path d={d} fill="none" stroke={on ? LIME : "#C9CDD3"} strokeWidth={on ? 2.5 : 1.2} strokeDasharray={on ? undefined : "3 4"} style={{ transition: "stroke .5s, stroke-width .5s" }} />
            {on && <circle key={"s" + to} r="4" fill={LIME}><animateMotion dur="1.1s" repeatCount="indefinite" path={d} /></circle>}
          </g>
        );
      })}

      {/* ---------- nœuds ---------- */}
      {sites.map((s, i) => {
        const r = rivers[i], p = plants[i];
        const pd = s.days[day]?.p_over ?? 0;
        const alert = pd >= 0.6, unsure = pd >= 0.4 && !alert;
        const on = s.site === focus;
        return (
          <g key={"n" + s.site}>
            <g className="rise" style={D(i)}>
              <rect x={r.x - r.w / 2} y={r.y - r.h / 2} width={r.w} height={r.h} rx="8" fill="#fff" stroke="#E4E5E8" />
              <path d={`M${r.x - 38},${r.y + 1} q6,-6 12,0 t12,0 t12,0`} fill="none" stroke="#9DB3C8" strokeWidth="1.6" strokeLinecap="round" />
              <text x={r.x - 8} y={r.y - 2} style={{ font: "600 11.5px Inter, sans-serif", fill: INK }}>{s.river}</text>
              <text x={r.x - 8} y={r.y + 11} style={{ font: "500 10px Inter, sans-serif", fill: "#8C8F96" }}>{(s.days[day]?.q50 ?? s.temp_now).toFixed(1).replace(".", ",")} °C</text>
            </g>
            <g className="rise cursor-pointer" style={D(i + 2)} onClick={() => onFocus(s.site)} data-zone={`plant-${s.site}`}>
              {alert && <rect x={p.x - p.w / 2 - 6} y={p.y - p.h / 2 - 6} width={p.w + 12} height={p.h + 12} rx="12" fill="none" stroke={ALERT} strokeOpacity=".35" className="ping-svg" />}
              <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx="8" fill="#fff" stroke={on ? INK : "#E4E5E8"} strokeWidth={on ? 1.6 : 1} style={{ transition: "stroke .3s" }} />
              <rect x={p.x - p.w / 2 + 12} y={p.y - 9} width="18" height="18" rx="4" fill={alert ? ALERT : unsure ? INK : "#E6E6E8"} style={{ transition: "fill .5s" }} />
              <text x={p.x - p.w / 2 + 21} y={p.y + 4} textAnchor="middle" style={{ font: "700 9.5px Inter, sans-serif", fill: alert || unsure ? "#fff" : "#3E4045" }}>{s.site[0]}</text>
              <text x={p.x - p.w / 2 + 40} y={p.y - 3} style={{ font: "600 12.5px Inter, sans-serif", fill: INK }}>{s.site.replace("-sur-Seine", "")}</text>
              <text x={p.x - p.w / 2 + 40} y={p.y + 12} style={{ font: "500 10px Inter, sans-serif", fill: alert ? ALERT : "#8C8F96" }}>{alert ? "arrêt probable" : unsure ? "à surveiller" : "production normale"}</text>
              <text x={p.x + p.w / 2 - 12} y={p.y + 4} textAnchor="end" style={{ font: "700 13px Inter, sans-serif", fill: alert ? ALERT : INK, fontVariantNumeric: "tabular-nums" }}>{Math.round(pd * 100)}%</text>
            </g>
          </g>
        );
      })}

      <Box n={grid} delay={D(7)} title="Réseau RTE" sub="prix de gros France" />
      <Box n={supplier} zone="supplier" delay={D(8)} title={client.supplier} sub={`contrat ${client.contract_price} €/MWh`} tag={sent.has("fournisseur") ? "prix bloqué" : undefined} />
      <Box n={market} zone="market" delay={D(9)} title="Marché spot" sub={`${price} €/MWh attendu`} warn={hot} />
      <Box n={agg} delay={D(10)} title="Agrégateur" sub={client.has_aggregator ? "effacement possible" : "non configuré"} small tag={sent.has("agregateur") ? "offre envoyée" : undefined} />
      <Box n={infra} delay={D(10)} title="Équipe infra" sub="calculs décalables" small tag={sent.has("infra") ? "planning reçu" : undefined} />

      {/* data center */}
      <g className="rise" style={D(11)}>
        <rect x={dc.x - dc.w / 2} y={dc.y - dc.h / 2} width={dc.w} height={dc.h} rx="10" fill={INK} />
        {[0, 1, 2, 3].map((i) => <rect key={i} x={dc.x - dc.w / 2 + 14 + i * 9} y={dc.y - 14} width="6" height="28" rx="1.5" fill="#fff" opacity={0.25 + i * 0.15} />)}
        <text x={dc.x - dc.w / 2 + 60} y={dc.y - 6} style={{ font: "600 13px Inter, sans-serif", fill: "#fff" }}>{client.name.length > 15 ? client.name.slice(0, 14) + "…" : client.name}</text>
        <text x={dc.x - dc.w / 2 + 60} y={dc.y + 11} style={{ font: "500 10.5px Inter, sans-serif", fill: "rgba(255,255,255,.6)" }}>{client.mw} MW · {client.city}</text>
        <circle cx={dc.x + dc.w / 2 - 14} cy={dc.y - dc.h / 2 + 14} r="4" fill={hot ? ALERT : LIME}><animate attributeName="opacity" values="1;.35;1" dur="1.6s" repeatCount="indefinite" /></circle>
      </g>
    </svg>
  );
}

function Box({ n, title, sub, delay, warn = false, small = false, tag, zone }: { zone?: string; n: N; title: string; sub: string; delay: React.CSSProperties; warn?: boolean; small?: boolean; tag?: string }) {
  return (
    <g className="rise" style={delay} data-zone={zone}>
      <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx="8" fill="#fff" stroke={warn ? ALERT : "#E4E5E8"} strokeWidth={warn ? 1.5 : 1} style={{ transition: "stroke .5s" }} />
      <text x={n.x - n.w / 2 + 14} y={n.y - (small ? 2 : 3)} style={{ font: `600 ${small ? 11.5 : 12.5}px Inter, sans-serif`, fill: INK }}>{title}</text>
      <text x={n.x - n.w / 2 + 14} y={n.y + (small ? 11 : 13)} style={{ font: "500 10px Inter, sans-serif", fill: warn ? ALERT : "#8C8F96", transition: "fill .5s" }}>{sub}</text>
      {tag && (
        <g className="pop">
          <rect x={n.x + n.w / 2 - 78} y={n.y - n.h / 2 - 10} width="72" height="18" rx="5" fill={LIME} />
          <text x={n.x + n.w / 2 - 42} y={n.y - n.h / 2 + 2.5} textAnchor="middle" style={{ font: "600 9.5px Inter, sans-serif", fill: INK }}>{tag}</text>
        </g>
      )}
    </g>
  );
}
