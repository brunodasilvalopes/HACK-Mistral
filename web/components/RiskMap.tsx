"use client";
import { useEffect, useRef, useState } from "react";
import map from "@/lib/map_data.json";
import type { Client, Site } from "@/lib/types";

type MapData = { W: number; H: number; K: number; cos: number; lon0: number; lat0: number; dots: number[][]; rivers: { name: string; pts: number[][] }[]; outline: number[][][] };
const m = map as unknown as MapData;

const proj = (lon: number, lat: number) => [m.W / 2 + (lon - m.lon0) * m.cos * m.K, m.H / 2 - (lat - m.lat0) * m.K];
const pts = (a: number[][]) => a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const all = m.outline.flat();
const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
const PAD = 60;
const VB = [Math.min(...xs) - PAD, Math.min(...ys) - PAD, Math.max(...xs) - Math.min(...xs) + 2 * PAD, Math.max(...ys) - Math.min(...ys) + 2 * PAD];
const pos = (lon: number, lat: number) => { const [x, y] = proj(lon, lat); return [((x - VB[0]) / VB[2]) * 100, ((y - VB[1]) / VB[3]) * 100]; };

export const TONE = {
  alerte: { fill: "#F3BB6C", edge: "#E19A3C", side: "#E6A452", top: "#F8D29C", text: "#7A4210" },
  incertain: { fill: "#FFE45C", edge: "#E9C92F", side: "#EFD145", top: "#FFF0A0", text: "#6B5800" },
  calme: { fill: "#BFE3F6", edge: "#8FC7E6", side: "#A6D3EC", top: "#DDF0FA", text: "#235F80" },
} as const;

export type Tool = "pan" | "orbit" | null;

export default function RiskMap({ sites, selected, client, onSelect, mode, zoom = 1, tool = null, resetKey = 0, river = "all", sway = false, compact = false }: {
  sites: Site[]; selected?: string; client: Client; onSelect?: (s: string) => void; mode: "2d" | "3d"; zoom?: number; tool?: Tool; resetKey?: number; river?: string; sway?: boolean; compact?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rot, setRot] = useState(-10);
  const [hover, setHover] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; px: number; py: number; r: number } | null>(null);

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const W = e.contentRect.width, H = e.contentRect.height;
      const flat = mode === "3d" ? 0.66 : 1;
      const s = Math.min(W / VB[2], H / (VB[3] * flat)) * (compact ? 0.98 : mode === "3d" ? 0.86 : 0.9);
      setBox({ w: VB[2] * s, h: VB[3] * s });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [compact, mode]);

  useEffect(() => { setPan({ x: 0, y: 0 }); setRot(-10); }, [resetKey]);

  const d3 = mode === "3d";
  const tilt = d3 ? 50 : 0;
  const r = d3 ? rot : 0;
  const top = sites[0];
  const [cx, cy] = proj(client.lon, client.lat);
  const [tx, ty] = top ? proj(top.lon, top.lat) : [0, 0];
  const watched = new Set(sites.map((s) => s.river));
  const scale = box.w / VB[2] || 1;

  const onDown = (e: React.PointerEvent) => {
    if (!tool) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, r: rot });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (tool === "pan") setPan({ x: drag.px + dx, y: drag.py + dy });
    if (tool === "orbit" && d3) setRot(drag.r + dx * 0.35);
  };

  return (
    <div ref={wrap} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => setDrag(null)} onPointerLeave={() => setDrag(null)}
      className={`relative w-full h-full overflow-hidden select-none ${tool === "pan" ? (drag ? "cursor-grabbing" : "cursor-grab") : tool === "orbit" && d3 ? "cursor-ew-resize" : ""}`}
      style={{ perspective: 1800, perspectiveOrigin: "50% 30%" }}>
      <div className="absolute left-1/2 top-1/2" style={{ width: box.w, height: box.h, marginLeft: -box.w / 2, marginTop: -box.h / 2, transformStyle: "preserve-3d" }}>
        <div className="absolute inset-0" style={{
          transformStyle: "preserve-3d",
          transform: `translate3d(${pan.x}px, ${pan.y + (d3 ? box.h * 0.04 : 0)}px, 0) rotateX(${tilt}deg) rotateZ(${r}deg) scale(${zoom})`,
          transition: drag ? "none" : "transform .9s cubic-bezier(.2,.75,.2,1)",
        }}>
          <div className="absolute inset-0" style={{ transformStyle: "preserve-3d", animation: sway && d3 ? "sway 14s ease-in-out infinite" : undefined }}>
            {/* ombre portée (3D) */}
            <svg viewBox={VB.join(" ")} className="absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-700" style={{ transform: "translateZ(-14px)", opacity: d3 ? 1 : 0 }}>
              {m.outline.map((poly, i) => <polygon key={i} points={pts(poly)} fill="rgba(20,24,32,.10)" style={{ filter: "blur(6px)" }} />)}
            </svg>
            {/* socle */}
            <svg viewBox={VB.join(" ")} className="absolute inset-0 w-full h-full">
              <defs>
                <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1" /></pattern>
              </defs>
              <rect x={VB[0]} y={VB[1]} width={VB[2]} height={VB[3]} fill="url(#grid)" opacity={d3 ? 0.9 : 0.45} style={{ transition: "opacity .7s" }} />
              {m.outline.map((poly, i) => <polygon key={i} points={pts(poly)} fill="rgba(255,255,255,.62)" stroke="#fff" strokeWidth={3} strokeLinejoin="round" />)}
              {m.dots.filter((_, i) => i % 3 === 0).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.6} fill="#D3D7DD" />)}
              {m.rivers.map((rv, i) => {
                const on = watched.has(rv.name) && (river === "all" || river === rv.name);
                return <polyline key={i} points={pts(rv.pts)} fill="none" stroke={on ? "#7FB2D3" : "#D5DAE0"} strokeWidth={on ? 3.2 : 1.6} strokeLinecap="round" strokeLinejoin="round" style={{ transition: "stroke .3s" }} />;
              })}
              {top && top.status !== "calme" && (
                <path d={`M${tx},${ty} Q${(tx + cx) / 2 - 120},${(ty + cy) / 2 - 40} ${cx},${cy}`} fill="none" stroke="#E19A3C" strokeWidth={2.4} strokeDasharray="7 7">
                  <animate attributeName="stroke-dashoffset" from="28" to="0" dur="1.1s" repeatCount="indefinite" />
                </path>
              )}
            </svg>

            {/* votre site */}
            <Marker x={pos(client.lon, client.lat)[0]} y={pos(client.lon, client.lat)[1]} ariaLabel={`Votre site : ${client.name}`} h={d3 ? 26 : 0} tilt={tilt} rot={r} scale={scale}
              color={{ fill: "#6466F1", edge: "#4B4DD8", side: "#5658E3", top: "#8C8EF6", text: "#fff" }} square
              label={<span className="flex items-center gap-1.5 h-6 pl-1.5 pr-2 rounded-[6px] bg-violet text-white text-[10.5px] font-medium whitespace-nowrap shadow-soft"><span className="size-1.5 rounded-full bg-white" />{client.name}</span>} />

            {/* centrales */}
            {sites.map((s) => {
              const [x, y] = pos(s.lon, s.lat);
              const t = TONE[s.status];
              const dim = river !== "all" && river !== s.river;
              const sel = s.site === selected;
              return (
                <Marker key={s.site} x={x} y={y} h={d3 ? 16 + s.event.p_shutdown * 115 : 0} tilt={tilt} rot={r} scale={scale} color={t} dim={dim} selected={sel}
                  ariaLabel={`${s.site} : ${Math.round(s.event.p_shutdown * 100)} % de risque d'arrêt`} pulse={s.status === "alerte"} onClick={onSelect ? () => onSelect(s.site) : undefined}
                  onHover={(on) => setHover(on ? s.site : null)} lift={hover === s.site || sel}
                  label={
                    !d3 || sel || hover === s.site ? (
                      <span className={`flex items-center gap-1.5 h-6 pl-2 pr-1.5 rounded-[6px] text-[10.5px] font-medium whitespace-nowrap border transition-colors ${sel ? "bg-black text-white border-black" : "bg-white text-ink border-line shadow-soft"}`}>
                        {s.site.toUpperCase()}
                        <span className="h-4 px-1 rounded-[4px] grid place-items-center tabular" style={{ background: t.fill, color: t.text }}>{Math.round(s.event.p_shutdown * 100)}%</span>
                      </span>
                    ) : (
                      <span title={s.site} className="h-5 px-1.5 rounded-[5px] grid place-items-center text-[10px] font-semibold tabular border shadow-soft" style={{ background: t.fill, color: t.text, borderColor: t.edge }}>{Math.round(s.event.p_shutdown * 100)}%</span>
                    )
                  } />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

type Col = { fill: string; edge: string; side: string; top: string; text: string };
function Marker({ x, y, h, tilt, rot, color, label, onClick, dim = false, selected = false, pulse = false, square = false, scale, ariaLabel, labelScale = 1.1, onHover, lift = false }: {
  labelScale?: number; onHover?: (on: boolean) => void; lift?: boolean;
  ariaLabel?: string; x: number; y: number; h: number; tilt: number; rot: number; color: Col; label: React.ReactNode; onClick?: () => void; dim?: boolean; selected?: boolean; pulse?: boolean; square?: boolean; scale: number;
}) {
  const S = square ? 18 : 22;
  const W = 16;
  const ease = "1s cubic-bezier(.2,.75,.2,1)";
  return (
    <div className="absolute" onMouseEnter={onHover ? () => onHover(true) : undefined} onMouseLeave={onHover ? () => onHover(false) : undefined} style={{ left: `${x}%`, top: `${y}%`, width: 0, height: 0, transformStyle: "preserve-3d", opacity: dim ? 0.25 : 1, transition: "opacity .3s", zIndex: lift ? 5 : 1 }}>
      {/* tuile au sol */}
      <button type="button" onClick={onClick} tabIndex={onClick ? 0 : -1} aria-label={ariaLabel}
        className={`absolute rounded-[5px] border-2 ${onClick ? "cursor-pointer" : "cursor-default"}`}
        style={{ width: S, height: S, left: -S / 2, top: -S / 2, background: color.fill, borderColor: color.edge }} />
      {pulse && h === 0 && <span className="absolute rounded-[6px] ping pointer-events-none" style={{ width: S, height: S, left: -S / 2, top: -S / 2, background: color.edge }} />}
      {selected && <span className="absolute rounded-[8px] border-[1.5px] border-dashed border-ink pointer-events-none" style={{ width: S + 16, height: S + 16, left: -S / 2 - 8, top: -S / 2 - 8 }} />}

      {/* colonne 3D : deux faces croisées + chapeau */}
      {[0, 90].map((ry) => (
        <div key={ry} className="absolute pointer-events-none" style={{
          width: W, height: Math.max(h, 0.01), left: -W / 2, top: -Math.max(h, 0.01),
          transformOrigin: "50% 100%", transform: `rotateX(-90deg) rotateY(${ry}deg)`,
          background: `linear-gradient(180deg, ${ry ? color.side : color.fill}, ${color.edge})`, borderRadius: "3px 3px 0 0",
          opacity: h ? 1 : 0, transition: `height ${ease}, top ${ease}, opacity .4s`,
        }} />
      ))}
      <div className="absolute pointer-events-none rounded-[3px]" style={{ width: W, height: W, left: -W / 2, top: -W / 2, background: color.top, transform: `translateZ(${h}px)`, opacity: h ? 1 : 0, transition: `transform ${ease}, opacity .4s` }} />

      {/* étiquette toujours face caméra */}
      <div className="absolute left-0 top-0" style={{ transformOrigin: "0 0", transform: `translateZ(${h + 2}px) rotateZ(${-rot}deg) rotateX(${-tilt}deg) scale(${labelScale})`, transition: drag(ease) }}>
        <button type="button" onClick={onClick} tabIndex={-1} className={`absolute ${onClick ? "cursor-pointer" : "cursor-default"}`}
          style={{ transform: square ? (h ? "translate(calc(-100% - 12px), -100%)" : "translate(calc(-100% - 16px), -50%)") : h ? "translate(-50%, calc(-100% - 6px))" : "translate(18px, -50%)", transition: `transform ${ease}` }}>
          {label}
        </button>
      </div>
    </div>
  );
}
const drag = (ease: string) => `transform ${ease}`;
