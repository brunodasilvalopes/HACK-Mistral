"use client";
import map from "@/lib/map_data.json";
import type { Client, Site } from "@/lib/types";

type MapData = { W: number; H: number; K: number; cos: number; lon0: number; lat0: number; dots: number[][]; rivers: { name: string; pts: number[][] }[]; outline: number[][][] };
const m = map as unknown as MapData;

const proj = (lon: number, lat: number) => [m.W / 2 + (lon - m.lon0) * m.cos * m.K, m.H / 2 - (lat - m.lat0) * m.K];
const pts = (a: number[][]) => a.map(([x, y]) => `${x.toFixed(0)},${y.toFixed(0)}`).join(" ");

const all = m.outline.flat();
const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
const VB = [Math.min(...xs) - 40, Math.min(...ys) - 30, Math.max(...xs) - Math.min(...xs) + 300, Math.max(...ys) - Math.min(...ys) + 60];

export default function FranceMap({ sites, selected, client, onSelect }: { sites: Site[]; selected: string; client: Client; onSelect: (s: string) => void }) {
  const watched = new Set(sites.map((s) => s.river));
  const [cx, cy] = proj(client.lon, client.lat);
  const top = sites[0];
  const [tx, ty] = proj(top.lon, top.lat);
  return (
    <svg viewBox={VB.join(" ")} className="w-full h-full" role="img" aria-label="Carte des centrales surveillées et de votre site">
      {m.outline.map((poly, i) => <polygon key={i} points={pts(poly)} fill="#F7F6F2" stroke="#D9D5CE" strokeWidth={1.4} />)}
      {m.dots.filter((_, i) => i % 2 === 0).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.3} fill="#DCD8D0" />)}
      {m.rivers.map((r, i) => (
        <polyline key={i} points={pts(r.pts)} fill="none" stroke={watched.has(r.name) ? "#625B58" : "#CFCAC2"} strokeWidth={watched.has(r.name) ? 2.2 : 1.2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {top.status !== "calme" && (
        <path d={`M${tx},${ty} Q${(tx + cx) / 2 - 90},${(ty + cy) / 2} ${cx},${cy}`} fill="none" stroke="#D9531E" strokeWidth={1.6} strokeDasharray="5 5" />
      )}
      <rect x={cx - 11} y={cy - 11} width={22} height={22} fill="#fff" stroke="#322D2A" strokeWidth={3} />
      <text x={cx - 22} y={cy + 6} textAnchor="end" fill="#322D2A" style={{ font: "500 18px var(--font-mono)", letterSpacing: ".04em", textTransform: "uppercase" }}>{client.name}</text>
      {sites.map((s) => {
        const [x, y] = proj(s.lon, s.lat);
        const alert = s.status === "alerte";
        const sel = s.site === selected;
        return (
          <g key={s.site} onClick={() => onSelect(s.site)} style={{ cursor: "pointer" }}>
            {sel && <rect x={x - 19} y={y - 19} width={38} height={38} fill="none" stroke="#322D2A" strokeWidth={1.6} strokeDasharray="4 4" />}
            <rect x={x - 10} y={y - 10} width={20} height={20} fill={alert ? "#D9531E" : "#322D2A"} />
            <g transform={`translate(${x + 26},${y - 19})`}>
              <rect width={s.site.length * 12.2 + 82} height={38} rx={4} fill={sel ? "#171717" : "rgba(23,23,23,.72)"} />
              <text x={13} y={25} fill="#fff" style={{ font: "500 18px var(--font-mono)", letterSpacing: ".04em", textTransform: "uppercase" }}>{s.site}</text>
              <text x={s.site.length * 12.2 + 70} y={25} textAnchor="end" fill={alert ? "#F0A27F" : "#BFB8B5"} style={{ font: "500 18px var(--font-mono)" }}>{Math.round(s.event.p_shutdown * 100)}%</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
