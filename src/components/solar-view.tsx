/**
 * Vista «Sistema solare» (v30): scena SVG vista dall'alto e inclinata, con Sole, orbite dei pianeti, fascia degli
 * asteroidi, sonde e punti di Lagrange. Nessun WebGL: la scena 3D della Terra resta ferma sotto (vedi engine.setSolar).
 * Logica e dati (NASA NSSDC, tabella JPL Horizons) in src/earth/solar.ts.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import { Body } from "astronomy-engine";
import { Minus, Plus, Scan, X } from "lucide-react";
import { SolarGL } from "@/components/solar-gl";
import {
  AU_KM,
  CAM_DIST,
  LAGRANGE_AU,
  PITCH_MAX,
  PITCH_MIN,
  LUNAR_APOGEE_KM,
  PLANETS,
  PROBES,
  drawRadius,
  earthDistanceMkm,
  fit3d,
  fitRadii,
  fmtAu,
  fmtDuration,
  fmtMkm,
  fmtOrbitPeriod,
  helioState,
  orbitPath,
  pitchForSquash,
  placeLabels,
  polarToWorld,
  probeState,
  distanceFromEarthAu,
  project3,
  projectPolar,
  scaleRadius,
  solarLayers,
  type LabelBox,
  type LabelItem,
  type MissionFilter,
  type Planet,
  type Probe,
  type SolarScale,
  type SolarView as View,
} from "@/earth/solar";

export type FarSat = { name: string; norad: number; apogeeKm: number };

type Props = {
  date: Date;
  missions: MissionFilter;
  dist: SolarScale;
  near: number;
  far: FarSat[];
  onEarthView: () => void;
};

type Sel = { kind: "planet"; id: Planet["id"] } | { kind: "probe"; id: Probe["id"] } | { kind: "cluster" } | { kind: "far"; norad: number };

type Rect = { x0: number; y0: number; x1: number; y1: number };

const PROBE_KIND: Record<string, Probe["kind"]> = Object.fromEntries(PROBES.map((p) => [p.id, p.kind]));
/** Zoom e spostamento. Con `focus` il corpo inquadrato resta al centro anche se l'area libera cambia (scheda che si apre). */
/** v31: `yaw` e `pitch` sono la rotazione della camera 3D (pitch null = inclinazione automatica adatta all'area). */
type Zoom = { k: number; panX: number; panY: number; focus: { f: number; lon: number } | null; autoK: boolean; yaw: number; pitch: number | null };
const WHOLE: Zoom = { k: 1, panX: 0, panY: 0, focus: null, autoK: false, yaw: 0, pitch: null };
const clampPitch = (p: number) => Math.min(PITCH_MAX, Math.max(PITCH_MIN, p));
const nfIt = new Intl.NumberFormat("it-IT");
const comma = (x: number, d: number) => x.toFixed(d).replace(".", ",");
const dateIt = (d: Date) => d.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }).replace(".", "");
const ordinal = (n: number) => `${n}°`;

/** Parti dell'interfaccia che stanno sopra la scena: il rettangolo libero è ciò che resta. */
const OBSTACLES = [".et-dock", ".et-top", ".et-astrobar", ".et-def-toggle", ".et-sol-card", ".et-sheet.is-open"];

function measureFree(stage: HTMLElement, obstacles: string[] = OBSTACLES): Rect {
  const sr = stage.getBoundingClientRect();
  const full: Rect = { x0: 0, y0: 0, x1: sr.width, y1: sr.height };
  const pad = 8;
  const obs: Rect[] = [];
  for (const sel of obstacles) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || getComputedStyle(el).visibility === "hidden") continue;
    const o = { x0: b.left - sr.left - pad, y0: b.top - sr.top - pad, x1: b.right - sr.left + pad, y1: b.bottom - sr.top + pad };
    if (o.x1 <= 0 || o.x0 >= sr.width || o.y1 <= 0 || o.y0 >= sr.height) continue;
    obs.push(o);
  }
  // Rettangolo libero più grande: si provano tutte le combinazioni di bordi dati dagli ostacoli (sono pochi).
  const xs = [...new Set([full.x0, full.x1, ...obs.flatMap((o) => [o.x0, o.x1]).filter((x) => x > full.x0 && x < full.x1)])].sort((a, b) => a - b);
  const ys = [...new Set([full.y0, full.y1, ...obs.flatMap((o) => [o.y0, o.y1]).filter((y) => y > full.y0 && y < full.y1)])].sort((a, b) => a - b);
  let best = full;
  let bestArea = -1;
  // Si sceglie il rettangolo in cui il sistema disegnato è più grande (non solo l'area del rettangolo):
  // così una finestra bassa ma larga non perde la larghezza per un ostacolo in un angolo.
  const squashMin = sr.height > 0 && sr.height <= 500 ? 0.3 : 0.64;
  const score = (c: Rect) => {
    const { Rx, Ry } = fitRadii(c.x1 - c.x0, c.y1 - c.y0 - 46, 14, squashMin);
    return Rx * Ry;
  };
  for (let i = 0; i < xs.length; i += 1)
    for (let j = i + 1; j < xs.length; j += 1)
      for (let k = 0; k < ys.length; k += 1)
        for (let l = k + 1; l < ys.length; l += 1) {
          const c = { x0: xs[i], x1: xs[j], y0: ys[k], y1: ys[l] };
          if (obs.some((o) => o.x0 < c.x1 && o.x1 > c.x0 && o.y0 < c.y1 && o.y1 > c.y0)) continue;
          // a parità di dimensione del sistema vince il rettangolo più largo (scena centrata)
          const area = score(c) * 1e6 + (c.x1 - c.x0);
          if (area > bestArea) {
            bestArea = area;
            best = c;
          }
        }
  return best;
}

export function SolarView({ date, missions, dist, near, far, onEarthView }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [free, setFree] = useState<Rect>({ x0: 0, y0: 0, x1: 0, y1: 0 });
  const [strip, setStrip] = useState(46);
  const [zoomW, setZoomW] = useState(140);
  /** Comandi sovrapposti alla scena (pulsante Difendi, zoom): le etichette non ci passano sotto. */
  const [uiObs, setUiObs] = useState<LabelBox[]>([]);
  const [selRaw, setSel] = useState<Sel | null>(null);
  const [zoom, setZoom] = useState<Zoom>(WHOLE);
  const dragRef = useRef({ moved: false });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ d: number; mx: number; my: number } | null>(null);

  const layers = solarLayers(missions);
  // Una scelta che il filtro Missioni fa sparire non resta aperta.
  const sel: Sel | null = !selRaw
    ? null
    : selRaw.kind === "planet"
      ? selRaw
      : selRaw.kind === "cluster"
        ? layers.earthCluster
          ? selRaw
          : null
        : selRaw.kind === "far"
          ? layers.farSats && far.some((f) => f.norad === selRaw.norad)
            ? selRaw
            : null
          : (PROBE_KIND[selRaw.id] === "lagrange" ? layers.lagrange : layers.probes)
            ? selRaw
            : null;
  const compact = size.w > 0 && size.w < 520;
  const fs = compact ? 11 : 12;

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const sr = stage.getBoundingClientRect();
      setSize((s) => (Math.round(s.w) === Math.round(sr.width) && Math.round(s.h) === Math.round(sr.height) ? s : { w: sr.width, h: sr.height }));
      const low = stage.getBoundingClientRect().height <= 500;
      const f = measureFree(stage);
      setFree((o) =>
        Math.abs(o.x0 - f.x0) < 1 && Math.abs(o.y0 - f.y0) < 1 && Math.abs(o.x1 - f.x1) < 1 && Math.abs(o.y1 - f.y1) < 1 ? o : f,
      );
      // Fascia in basso per didascalia e comandi di zoom: la scena non ci entra.
      const z = stage.querySelector(".et-sol-zoom") as HTMLElement | null;
      if (z) {
        const zw = Math.round(z.getBoundingClientRect().width);
        setZoomW((o) => (o === zw ? o : zw));
      }
      setStrip((o) => {
        const n = low ? 0 : z ? Math.round(z.getBoundingClientRect().height) + 8 : 46;
        return o === n ? o : n;
      });
    };
    const measureUi = () => {
      const sr = stage.getBoundingClientRect();
      const boxes: LabelBox[] = [];
      for (const q of [".et-def-toggle", ".et-sol-zoom", ".et-sol-caption", ".et-sol-card", ".et-astrobar", ".et-top", ".et-dock", ".et-sheet.is-open"]) {
        const el = document.querySelector(q) as HTMLElement | null;
        if (!el || getComputedStyle(el).display === "none" || getComputedStyle(el).visibility === "hidden") continue;
        const b = el.getBoundingClientRect();
        if (b.width < 2) continue;
        boxes.push({ x: Math.round(b.left - sr.left) - 3, y: Math.round(b.top - sr.top) - 3, w: Math.round(b.width) + 6, h: Math.round(b.height) + 6 });
      }
      setUiObs((o) => (JSON.stringify(o) === JSON.stringify(boxes) ? o : boxes));
    };
    measure();
    measureUi();
    const ro = new ResizeObserver(() => {
      measure();
      measureUi();
    });
    ro.observe(stage);
    for (const s of OBSTACLES) {
      const el = document.querySelector(s);
      if (el) ro.observe(el);
    }
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  });

  // Nuova scala delle distanze: si riparte dall'inquadratura intera.
  useEffect(() => setZoom((z) => ({ ...WHOLE, yaw: z.yaw, pitch: z.pitch })), [dist]);

  const dayKey = Math.floor(date.getTime() / 86_400_000);
  const paths = useMemo(() => PLANETS.map((p) => orbitPath(p, new Date(dayKey * 86_400_000 + 43_200_000), 120)), [dayKey]);

  // Solo le finestre basse (telefono in orizzontale) allargano le orbite; desktop e telefono verticale restano all'inclinazione 0,64.
  const squashMin = size.h > 0 && size.h <= 500 ? 0.3 : 0.64;
  const fw = Math.max(0, free.x1 - free.x0);
  const fh = Math.max(0, free.y1 - free.y0 - strip);
  // v31 · camera 3D: l'inclinazione automatica riproduce lo schiacciamento della vista v30 (0,64, o fino a 0,3 nelle
  // finestre basse); la scala tiene conto della prospettiva (il lato vicino è più grande) e centra l'anello intero.
  const flat = fitRadii(fw, fh, 14, squashMin);
  const pitchAuto = pitchForSquash(flat.Rx, flat.Ry);
  const pitch = clampPitch(zoom.pitch ?? pitchAuto);
  const yaw = zoom.yaw;
  const fit = fit3d(fw, fh, 14, 0, pitchAuto);
  const Rx = fit.R;
  const Ry = Math.max(1, fit.R * Math.sin((pitch * Math.PI) / 180));
  const kMax = dist === "real" ? 60 : 10;
  const kMin = 0.6;
  const focusK = (f: number) => Math.min(kMax, Math.max(1.2, (0.38 * Math.min(fw, fh * (Rx / Ry))) / (Rx * Math.max(f, 0.02))));
  const kNow = zoom.focus && zoom.autoK ? focusK(zoom.focus.f) : zoom.k;
  // Con un corpo inquadrato la camera guarda lui (ruotando gli si gira attorno); altrimenti guarda il Sole.
  const focusW = zoom.focus ? polarToWorld(zoom.focus.lon, zoom.focus.f) : null;
  const panNow = { x: zoom.panX, y: zoom.panY };
  const view: View = {
    cx: free.x0 + fw / 2 + (focusW ? 0 : fit.dx),
    cy: free.y0 + fh / 2 + (focusW ? 0 : fit.dy),
    Rx,
    Ry,
    k: kNow,
    panX: panNow.x,
    panY: panNow.y,
    yaw,
    pitch,
    dist: CAM_DIST,
    tx: focusW?.X ?? 0,
    tz: focusW?.Z ?? 0,
  };
  /** Proiezione con fattore di prospettiva: i corpi vicini alla camera sono un po' più grandi. */
  const proj = (lonDeg: number, f: number) => {
    const w = polarToWorld(lonDeg, f);
    return project3(w.X, 0, w.Z, view);
  };

  /** Zoom attorno a un punto dello schermo (rotella, pizzico): da qui in poi la vista è libera. */
  const zoomAt = (px: number, py: number, factor: number) => {
    const k2 = Math.min(kMax, Math.max(kMin, kNow * factor));
    const r = k2 / kNow;
    setZoom({
      ...zoom,
      k: k2,
      panX: px - view.cx - (px - view.cx - panNow.x) * r,
      panY: py - view.cy - (py - view.cy - panNow.y) * r,
      autoK: false,
    });
  };

  /* ---------------------------------------------------------------- oggetti sulla scena */
  const earth = helioState(Body.Earth, date);
  const mr = compact ? 0.78 : 1;
  const sun = proj(0, 0);
  const earthXY = projectPolar(earth.lonDeg, scaleRadius(earth.rAu, dist), view);

  type Mk = { id: string; x: number; y: number; r: number; label: string; prio: number; kind: "planet" | "mission"; selected: boolean; off?: boolean; dim?: boolean };
  const markers: Mk[] = [];
  const planetPos = new Map<string, { x: number; y: number; r: number; X: number; Z: number }>();
  for (const p of PLANETS) {
    const s = helioState(p.body, date);
    const f = scaleRadius(s.rAu, dist);
    const xy = proj(s.lonDeg, f);
    const w = polarToWorld(s.lonDeg, f);
    // Raggio visto: quello del marcatore v30 per la prospettiva (lato vicino un po' più grande).
    const r = p.markerR * mr * Math.min(1.5, Math.max(0.6, xy.s));
    planetPos.set(p.id, { x: xy.x, y: xy.y, r, X: w.X, Z: w.Z });
    const selected = sel?.kind === "planet" && sel.id === p.id;
    markers.push({ id: `p-${p.id}`, x: xy.x, y: xy.y, r, label: p.name, prio: selected ? 130 : 60 - p.order, kind: "planet", selected });
  }

  // Sonde: da tabella Horizons (posizione eliocentrica) o L1/L2 calcolati.
  const probeRows: { probe: Probe; x: number; y: number; off: boolean; distAu: number; rAu: number; source: string }[] = [];
  if (layers.probes) {
    for (const pr of PROBES.filter((p) => p.kind === "ephemeris")) {
      const st = probeState(pr.id, date);
      if (!st) continue;
      const dr = drawRadius(st.rAu, dist);
      const xy = projectPolar(st.lonDeg, dr.f, view);
      probeRows.push({ probe: pr, x: xy.x, y: xy.y, off: dr.offScale, distAu: distanceFromEarthAu(st, date), rAu: st.rAu, source: st.source });
    }
  }
  if (layers.lagrange) {
    const ex = earthXY.x - sun.x;
    const ey = earthXY.y - sun.y;
    const len = Math.hypot(ex, ey) || 1;
    for (const pr of PROBES.filter((p) => p.kind === "lagrange")) {
      const sgn = pr.lagrange === "L1" ? -1 : 1;
      const off = (6 * mr + 16) * sgn;
      probeRows.push({
        probe: pr,
        x: earthXY.x + (ex / len) * off,
        y: earthXY.y + (ey / len) * off,
        off: false,
        distAu: LAGRANGE_AU,
        rAu: earth.rAu + sgn * LAGRANGE_AU,
        source: "calcolata",
      });
    }
  }
  for (const row of probeRows) {
    const selected = sel?.kind === "probe" && sel.id === row.probe.id;
    markers.push({
      id: `m-${row.probe.id}`,
      x: row.x,
      y: row.y,
      r: 5,
      label: row.off ? `${row.probe.label} · ${Math.round(row.rAu)} UA` : row.probe.label,
      prio: selected ? 100 : 30,
      kind: "mission",
      selected,
      off: row.off,
    });
  }
  // Satelliti terrestri raccolti in un solo marcatore e satelliti oltre l'orbita lunare attorno alla Terra.
  const clusterXY = { x: earthXY.x + 15 * mr, y: earthXY.y - 15 * mr };
  if (layers.earthCluster) {
    const selected = sel?.kind === "cluster";
    markers.push({ id: "m-cluster", x: clusterXY.x, y: clusterXY.y, r: 5, label: "Orbita terrestre", prio: selected ? 100 : 40, kind: "mission", selected });
  }
  const farRows: { sat: FarSat; x: number; y: number }[] = [];
  if (layers.farSats) {
    far.slice(0, 8).forEach((sat, i) => {
      const a = (Math.PI * (200 + 35 * i)) / 180;
      const rr = (16 + 3 * Math.floor(i / 8)) * mr;
      const xy = { x: earthXY.x + Math.cos(a) * rr, y: earthXY.y + Math.sin(a) * rr * 0.9 };
      farRows.push({ sat, ...xy });
      const selected = sel?.kind === "far" && sel.norad === sat.norad;
      markers.push({ id: `m-far-${sat.norad}`, x: xy.x, y: xy.y, r: 4.5, label: sat.name, prio: selected ? 100 : 25, kind: "mission", selected });
    });
  }

  // Etichette: larghezza stimata da font monospace.
  // Stima prudente della larghezza (il testo vero può essere un po' più largo: alone di 3 px e spaziatura).
  const cw = (n: number, upper: boolean) => n * fs * (upper ? 0.76 : 0.7) + 3;
  const items: LabelItem[] = markers.map((m) => ({
    id: m.id,
    x: m.x,
    y: m.y,
    r: m.r + (m.selected ? 5 : 0),
    w: cw(m.label.length, m.kind === "planet") + 4,
    h: fs + 5,
    prio: m.prio,
  }));
  const selPlanet = sel?.kind === "planet" ? PLANETS.find((p) => p.id === sel.id) : undefined;
  const selXY = selPlanet ? planetPos.get(selPlanet.id) : undefined;
  const astroLines: string[] = [];
  if (selPlanet) {
    astroLines.push(`Asse · ${comma(selPlanet.obliquityDeg, selPlanet.obliquityDeg < 1 ? 2 : 1)}°`);
    if (!compact && fh >= 230) astroLines.push(`Rotazione · ${fmtDuration(selPlanet.rotationH)}${selPlanet.rotationH < 0 ? " ↺" : ""}`);
  }
  if (selPlanet && selXY) {
    const lw = Math.max(...astroLines.map((l) => cw(l.length, false))) + 4;
    items.push({ id: "astro", x: selXY.x, y: selXY.y, r: selXY.r + 6, w: lw, h: astroLines.length * (fs + 3) + 2, prio: 120, far: true });
  }
  // Il Sole è un marcatore come gli altri: la sua etichetta passa dallo stesso algoritmo (e non finisce nel bagliore).
  const sunR = (compact ? 7 : 10) * Math.min(1.5, Math.max(0.6, sun.s));
  items.push({ id: "sun", x: sun.x, y: sun.y, r: sunR * 1.7, w: cw(4, true) + 4, h: fs + 5, prio: 70 });
  // Tratti delle orbite e della fascia, proiettati: le etichette li evitano.
  const lines: { x: number; y: number }[][] = paths.map((path) => path.map((q) => projectPolar(q.lonDeg, scaleRadius(q.rAu, dist), view)));
  lines.push(Array.from({ length: 73 }, (_, i) => projectPolar(i * 5, scaleRadius(2.7, dist), view)));
  // Le etichette possono usare tutta la scena (anche gli spazi liberi accanto all'area delle orbite, per esempio
  // a destra sotto «Difendi la Terra» quando la scheda è aperta in orizzontale): i comandi sono ostacoli.
  const area: LabelBox = size.w > 0 ? { x: 4, y: 4, w: size.w - 8, h: size.h - 8 } : { x: free.x0 + 2, y: free.y0 + 2, w: Math.max(0, fw - 4), h: Math.max(0, fh - 4) };
  const itemsKey = JSON.stringify(items.map((i) => [i.id, Math.round(i.x), Math.round(i.y), i.w, Math.round(i.r)]));
  const linesKey = JSON.stringify(lines.map((l) => l.filter((_, i) => i % 3 === 0).map((q) => [Math.round(q.x), Math.round(q.y)])));
  const uiKey = JSON.stringify(uiObs);
  const farMax = size.h > 0 && size.h <= 500 ? 130 : compact ? 40 : 64;
  const placed = useMemo(
    () => placeLabels(items, area, { lines, obstacles: uiObs, farMax }),
    // Le chiavi riassumono posizioni e dimensioni: si ricalcola solo quando cambiano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itemsKey, linesKey, uiKey, area.x, area.y, area.w, area.h, farMax],
  );

  /* ---------------------------------------------------------------- interazione */
  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragRef.current.moved = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
  };
  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    const sr = stageRef.current?.getBoundingClientRect();
    if (pointers.current.size === 1) {
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      if (!dragRef.current.moved && Math.hypot(dx, dy) < 5) return;
      dragRef.current.moved = true;
      pointers.current.set(e.pointerId, cur);
      // v31: trascinare ruota la camera 3D (come il globo); con Maiusc o tasto destro/centrale si sposta la vista.
      if (e.shiftKey || (e.buttons & 6) !== 0) setZoom({ ...zoom, k: kNow, panX: panNow.x + dx, panY: panNow.y + dy, autoK: zoom.autoK });
      else setZoom({ ...zoom, k: kNow, yaw: zoom.yaw - dx * 0.35, pitch: clampPitch(pitch + dy * 0.3) });
    } else if (pointers.current.size === 2 && gesture.current && sr) {
      pointers.current.set(e.pointerId, cur);
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (gesture.current.d > 0 && d > 0) {
        dragRef.current.moved = true;
        // Due dita: pizzico = zoom attorno al punto medio, spostamento del punto medio = sposta la vista.
        const factor = d / gesture.current.d;
        const k2 = Math.min(kMax, Math.max(kMin, kNow * factor));
        const r = k2 / kNow;
        const px = mx - sr.left;
        const py = my - sr.top;
        setZoom({
          ...zoom,
          k: k2,
          panX: px - view.cx - (px - (mx - gesture.current.mx) - view.cx - panNow.x) * r,
          panY: py - view.cy - (py - (my - gesture.current.my) - view.cy - panNow.y) * r,
          autoK: false,
        });
        gesture.current = { d, mx, my };
      }
    }
  };
  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    window.setTimeout(() => {
      if (pointers.current.size === 0) dragRef.current.moved = false;
    }, 0);
  };
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const sr = stageRef.current?.getBoundingClientRect();
    if (!sr) return;
    zoomAt(e.clientX - sr.left, e.clientY - sr.top, e.deltaY < 0 ? 1.18 : 1 / 1.18);
  };
  const zoomCentre = (f: number) => {
    if (zoom.focus) setZoom({ ...zoom, k: Math.min(kMax, Math.max(kMin, kNow * f)), autoK: false });
    else zoomAt(view.cx, view.cy, f);
  };

  const select = (s: Sel) => {
    if (dragRef.current.moved) return;
    const same = sel && JSON.stringify(sel) === JSON.stringify(s);
    setSel(same ? null : s);
    // Scena piccola (telefono): scegliendo un corpo lo si inquadra, così etichetta e asse restano leggibili.
    // Scena stretta (scheda aperta in orizzontale): niente inquadratura automatica, il sistema intero resta visibile
    // nell'area libera e lontano da «Difendi la Terra». Il pulsante «Inquadra» della scheda resta disponibile.
    const narrow = (size.h > 0 && size.h <= 500) || compact;
    if (!same && !narrow && (fh < 260 || fw < 420 || kNow !== 1)) frame(s);
  };
  const keySelect = (s: Sel) => (e: RKeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSel(s);
    }
  };

  // Inquadra: centra l'oggetto scelto e avvicina la camera.
  const frame = (target: Sel | null = sel) => {
    if (!target) return;
    let f = 0;
    let lon = 0;
    if (target.kind === "planet") {
      const p = PLANETS.find((q) => q.id === target.id)!;
      const s = helioState(p.body, date);
      f = scaleRadius(s.rAu, dist);
      lon = s.lonDeg;
    } else if (target.kind === "probe") {
      const row = probeRows.find((r) => r.probe.id === target.id);
      if (!row) return;
      const st = probeState(row.probe.id, date);
      const rAu = st ? st.rAu : earth.rAu;
      f = drawRadius(rAu, dist).f;
      lon = st ? st.lonDeg : earth.lonDeg;
      if (row.probe.kind === "lagrange") {
        f = scaleRadius(earth.rAu, dist);
        lon = earth.lonDeg;
      }
    } else {
      f = scaleRadius(earth.rAu, dist);
      lon = earth.lonDeg;
    }
    setZoom({ ...zoom, k: focusK(f), panX: 0, panY: 0, focus: { f, lon }, autoK: true });
  };

  /* ---------------------------------------------------------------- disegno */
  const orbitD = (path: { lonDeg: number; rAu: number }[]) =>
    path
      .map((q, i) => {
        const xy = projectPolar(q.lonDeg, scaleRadius(q.rAu, dist), view);
        return `${i === 0 ? "M" : "L"}${xy.x.toFixed(1)} ${xy.y.toFixed(1)}`;
      })
      .join("");
  // Fascia principale degli asteroidi: tra 2,2 e 3,2 UA, al centro 2,7 UA.
  const beltPts = Array.from({ length: 73 }, (_, i) => ({ lonDeg: i * 5, rAu: 2.7 }));
  const beltWidth = Math.max(4, Math.abs(scaleRadius(3.2, dist) - scaleRadius(2.2, dist)) * view.k * Ry * 0.9);

  /* ---------------------------------------------------------------- scena 3D (three.js) */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<SolarGL | null>(null);
  const [gl, setGl] = useState<"pending" | "on" | "off">("pending");
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    try {
      glRef.current = new SolarGL(c);
      setGl("on");
    } catch {
      // Senza WebGL resta il disegno piatto in SVG (stessa proiezione 3D, senza sfere).
      setGl("off");
    }
    return () => {
      glRef.current?.dispose();
      glRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (!glRef.current || size.w < 2 || size.h < 2) return;
    glRef.current.draw({
      w: Math.round(size.w),
      h: Math.round(size.h),
      view,
      sun: { rPx: sunR },
      planets: PLANETS.map((p) => {
        const q = planetPos.get(p.id)!;
        return { id: p.id, X: q.X, Z: q.Z, rPx: q.r, color: p.color, ring: p.id === "saturno", obliquityDeg: p.obliquityDeg, selected: selPlanet?.id === p.id };
      }),
      orbits: PLANETS.map((p, i) => ({
        id: p.id,
        earth: p.id === "terra",
        selected: selPlanet?.id === p.id,
        pts: paths[i].slice(0, -1).map((q) => polarToWorld(q.lonDeg, scaleRadius(q.rAu, dist))),
      })),
      belt: { r0: scaleRadius(2.2, dist), r1: scaleRadius(3.2, dist) },
      geoKey: `${dist}|${dayKey}`,
    });
  });

  const tilt = selPlanet ? (selPlanet.obliquityDeg * Math.PI) / 180 : 0;
  const axisLen = selPlanet && selXY ? selXY.r + 13 : 0;
  // Didascalia: da sinistra fino ai pulsanti di zoom; se lo spazio è troppo stretto (Pannello aperto) si nasconde.
  const capLeft = Math.max(16, free.x0 + 16);
  const capRoom = Math.round(free.x1 - 8 - zoomW - 12 - capLeft);
  const caption = `${compact ? "" : "Sistema solare · "}scala ${dist === "log" ? "compressa (log)" : "reale"} · Sole al centro`;

  const probeSel = sel?.kind === "probe" ? probeRows.find((r) => r.probe.id === sel.id) : undefined;
  const farSel = sel?.kind === "far" ? far.find((f) => f.norad === sel.norad) : undefined;

  return (
    <div className={gl === "on" ? "et-solar is-gl" : "et-solar"} ref={stageRef} data-scale={dist} data-missions={missions} data-gl={gl} data-yaw={Math.round(yaw)} data-pitch={Math.round(pitch)}>
      <canvas className="et-sol-gl" ref={canvasRef} aria-hidden="true" data-testid="sol-gl" />
      <svg
        className="et-sol-svg"
        width={size.w}
        height={size.h}
        viewBox={`0 0 ${Math.max(size.w, 1)} ${Math.max(size.h, 1)}`}
        role="group"
        aria-label="Sistema solare in 3D: trascina per ruotare, rotella o pizzico per lo zoom, Maiusc+trascina per spostare"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onClick={(e) => {
          if (e.target === e.currentTarget && !dragRef.current.moved) setSel(null);
        }}
      >
        <defs>
          <radialGradient id="et-sol-glow">
            <stop offset="0" stopColor="#ffd37a" stopOpacity="0.55" />
            <stop offset="1" stopColor="#ffd37a" stopOpacity="0" />
          </radialGradient>
          <clipPath id="et-sol-clip">
            <rect x={free.x0} y={free.y0} width={fw} height={fh} data-testid="clip" />
          </clipPath>
        </defs>
        <g clipPath="url(#et-sol-clip)">
        <path className="et-sol-belt" d={orbitD(beltPts)} strokeWidth={beltWidth} data-testid="belt" />
        {PLANETS.map((p, i) => (
          <path
            key={p.id}
            className={`et-sol-orbit${p.id === "terra" ? " is-earth" : ""}${selPlanet?.id === p.id ? " is-sel" : ""}`}
            d={orbitD(paths[i])}
          />
        ))}
        <circle className="et-sol-glow" cx={sun.x} cy={sun.y} r={sunR * 3.2} fill="url(#et-sol-glow)" />
        <circle className="et-sol-body" cx={sun.x} cy={sun.y} r={sunR} fill="#ffc857" />

        {PLANETS.map((p) => {
          const xy = planetPos.get(p.id)!;
          const selected = selPlanet?.id === p.id;
          const r = xy.r;
          return (
            <g key={p.id} data-planet={p.id}>
              {p.id === "saturno" ? (
                <ellipse className="et-sol-ring" cx={xy.x} cy={xy.y} rx={r * 1.9} ry={r * 0.55} fill="none" stroke="#cdb98a" strokeWidth="1.2" transform={`rotate(-14 ${xy.x} ${xy.y})`} />
              ) : null}
              {/* Con WebGL la sfera la disegna three.js: il disco SVG resta come sagoma trasparente (geometria per i test e le etichette). */}
              <circle className="et-sol-body" cx={xy.x} cy={xy.y} r={r} fill={p.color} />
              {selected ? (
                <>
                  <circle cx={xy.x} cy={xy.y} r={r + 4.5} className="et-sol-selring" />
                  <line
                    className="et-sol-axis"
                    x1={xy.x - Math.sin(tilt) * axisLen}
                    y1={xy.y + Math.cos(tilt) * axisLen}
                    x2={xy.x + Math.sin(tilt) * axisLen}
                    y2={xy.y - Math.cos(tilt) * axisLen}
                  />
                </>
              ) : null}
            </g>
          );
        })}

        {markers
          .filter((m) => m.kind === "mission")
          .map((m) => (
            <rect
              key={m.id}
              className={`et-sol-diamond${m.off ? " is-off" : ""}${m.selected ? " is-sel" : ""}`}
              x={m.x - 4}
              y={m.y - 4}
              width={8}
              height={8}
              transform={`rotate(45 ${m.x} ${m.y})`}
              data-mission={m.id}
            />
          ))}

        </g>
        {/* Etichette e richiami fuori dal ritaglio dell'area delle orbite: possono stare negli spazi liberi vicini. */}
        <g>
        {[...placed.entries()].map(([id, b]) =>
          b.leader ? <line key={`ld-${id}`} className={`et-sol-leader${id.startsWith("p-") || id === "sun" ? " is-planet" : ""}`} x1={b.leader.x1} y1={b.leader.y1} x2={b.leader.x2} y2={b.leader.y2} /> : null,
        )}
        {placed.get("sun") ? (
          <text
            className="et-sol-plabel"
            x={placed.get("sun")!.x + 2}
            y={placed.get("sun")!.y + placed.get("sun")!.h - 4}
            fontSize={fs}
            data-label="sun"
          >
            Sole
          </text>
        ) : null}
        {markers.map((m) => {
          const b = placed.get(m.id);
          if (!b) return null;
          return (
            <text
              key={m.id}
              className={`${m.kind === "planet" ? "et-sol-plabel" : "et-sol-mlabel"}${m.selected ? " is-sel" : ""}`}
              x={b.x + 2}
              y={b.y + b.h - 4}
              fontSize={fs}
              data-label={m.id}
              data-x={b.x}
              data-y={b.y}
              data-w={b.w}
              data-h={b.h}
            >
              {m.label}
            </text>
          );
        })}
        {selPlanet && placed.get("astro")
          ? astroLines.map((l, i) => {
              const b = placed.get("astro")!;
              return (
                <text key={l} className="et-sol-astro" x={b.x + 2} y={b.y + (fs + 3) * (i + 1)} fontSize={fs} data-label="astro" data-x={b.x} data-y={b.y} data-w={b.w} data-h={b.h}>
                  {l}
                </text>
              );
            })
          : null}

        {/* Zone sensibili: sempre ≥ 36 px */}
        {PLANETS.map((p) => {
          const xy = planetPos.get(p.id)!;
          return (
            <g
              key={p.id}
              className="et-sol-hit"
              role="button"
              tabIndex={0}
              aria-label={`${p.name}, pianeta`}
              aria-pressed={selPlanet?.id === p.id}
              data-hit={`planet-${p.id}`}
              onClick={() => select({ kind: "planet", id: p.id })}
              onKeyDown={keySelect({ kind: "planet", id: p.id })}
            >
              <circle cx={xy.x} cy={xy.y} r={Math.max(xy.r + 8, 18)} />
            </g>
          );
        })}
        {probeRows.map((row) => (
          <g
            key={row.probe.id}
            className="et-sol-hit"
            role="button"
            tabIndex={0}
            aria-label={`${row.probe.name}, missione`}
            data-hit={`probe-${row.probe.id}`}
            onClick={() => select({ kind: "probe", id: row.probe.id })}
            onKeyDown={keySelect({ kind: "probe", id: row.probe.id })}
          >
            <circle cx={row.x} cy={row.y} r={11} />
          </g>
        ))}
        {layers.earthCluster ? (
          <g
            className="et-sol-hit"
            role="button"
            tabIndex={0}
            aria-label="Orbita terrestre, satelliti raccolti"
            data-hit="cluster"
            onClick={() => select({ kind: "cluster" })}
            onKeyDown={keySelect({ kind: "cluster" })}
          >
            <circle cx={clusterXY.x} cy={clusterXY.y} r={11} />
          </g>
        ) : null}
        {farRows.map((row) => (
          <g
            key={row.sat.norad}
            className="et-sol-hit"
            role="button"
            tabIndex={0}
            aria-label={`${row.sat.name}, oltre l'orbita lunare`}
            data-hit={`far-${row.sat.norad}`}
            onClick={() => select({ kind: "far", norad: row.sat.norad })}
            onKeyDown={keySelect({ kind: "far", norad: row.sat.norad })}
          >
            <circle cx={row.x} cy={row.y} r={10} />
          </g>
        ))}
        </g>
      </svg>

      <div
        className="et-sol-caption"
        // v31: la didascalia si ferma prima dei pulsanti di zoom (con il Pannello aperto l'area libera è più stretta).
        style={{ left: capLeft, top: free.y1 - strip + 8, height: strip - 12, maxWidth: capRoom, display: capRoom < 110 ? "none" : undefined }}
        data-testid="sol-caption"
      >
        {caption}
      </div>
      <div
        className="et-sol-zoom"
        style={
          size.h > 0 && size.h <= 500
            ? { right: Math.max(10, size.w - free.x1 + 4), top: Math.max(free.y0 + 4, free.y1 - 118) }
            : { right: Math.max(0, size.w - free.x1) + 8, top: free.y1 - strip + 4 }
        }
      >
        <button type="button" className="et-sol-zbtn" aria-label="Avvicina" onClick={() => zoomCentre(1.4)}>
          <Plus />
        </button>
        <button type="button" className="et-sol-zbtn" aria-label="Allontana" onClick={() => zoomCentre(1 / 1.4)}>
          <Minus />
        </button>
        <button type="button" className="et-sol-zbtn" aria-label="Inquadra tutto il Sistema solare" onClick={() => setZoom(WHOLE)}>
          <Scan />
        </button>
      </div>

      {selPlanet ? <PlanetCard planet={selPlanet} date={date} onClose={() => setSel(null)} onFrame={() => frame()} /> : null}
      {probeSel ? <ProbeCard row={probeSel} date={date} onClose={() => setSel(null)} onFrame={() => frame()} /> : null}
      {sel?.kind === "cluster" ? (
        <ClusterCard near={near} far={far.length} onClose={() => setSel(null)} onEarthView={onEarthView} onFrame={() => frame()} />
      ) : null}
      {farSel ? <FarCard sat={farSel} onClose={() => setSel(null)} onEarthView={onEarthView} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ schede (stessa .et-card dei satelliti) */

function CardHead({ title, sub, color, onClose }: { title: string; sub: string; color: string; onClose: () => void }) {
  return (
    <header>
      <div>
        <h2>
          <i className="et-sol-dot" style={{ background: color }} />
          {title}
        </h2>
        <p>{sub}</p>
      </div>
      <button type="button" className="et-icon-btn" aria-label="Chiudi scheda" onClick={onClose}>
        <X />
      </button>
    </header>
  );
}

function PlanetCard({ planet: p, date, onClose, onFrame }: { planet: Planet; date: Date; onClose: () => void; onFrame: () => void }) {
  const s = helioState(p.body, date);
  const isEarth = p.id === "terra";
  const dEarth = isEarth ? 0 : earthDistanceMkm(p.body, date);
  const orb = fmtOrbitPeriod(p.periodDays);
  const sidereal = fmtDuration(p.rotationH);
  return (
    <article className="et-card et-sol-card" aria-label={`Scheda ${p.name}`} data-testid="sol-card">
      <CardHead title={p.name} sub={`Pianeta · ${ordinal(p.order)} dal Sole · ${comma(s.rAu, 2)} UA`} color={p.color} onClose={onClose} />
      <div className="et-stats">
        <div>
          <b>{isEarth ? "—" : fmtMkm(dEarth)}</b>
          <p>
            Distanza dalla Terra
            <small>
              {dateIt(date)}
              {isEarth ? <br /> : <><br />intervallo {nfIt.format(Math.round(p.earthMinMkm))}–{nfIt.format(Math.round(p.earthMaxMkm))}</>}
            </small>
          </p>
        </div>
        <div>
          <b>{orb.main}</b>
          <p>
            Periodo orbitale<small>{orb.sub}</small>
          </p>
        </div>
        <div>
          <b>{fmtDuration(p.dayH)}</b>
          <p>
            Durata del giorno
            <small>
              solare · rotazione<br />siderale {sidereal}
              {p.rotationH < 0 ? " (retrograda)" : ""}
            </small>
          </p>
        </div>
      </div>
      <dl className="et-facts">
        <div>
          <dt>Dal Sole</dt>
          <dd>{nfIt.format(Math.round(p.aMkm))} mln km in media</dd>
        </div>
        <div>
          <dt>Asse</dt>
          <dd>{p.axisNote}</dd>
        </div>
        <div>
          <dt>Lune</dt>
          <dd>{p.moons === 0 ? "nessuna" : nfIt.format(p.moons)}</dd>
        </div>
      </dl>
      <div className="et-sol-cur">
        <h3>Curiosità</h3>
        <ul>
          {p.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </div>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra
        </button>
        <span className="et-sol-src">Fonte: NASA NSSDC</span>
      </div>
    </article>
  );
}

function ProbeCard({ row, date, onClose, onFrame }: { row: { probe: Probe; distAu: number; rAu: number; source: string }; date: Date; onClose: () => void; onFrame: () => void }) {
  const { probe: pr } = row;
  const lag = pr.kind === "lagrange";
  const km = row.distAu * AU_KM;
  return (
    <article className="et-card et-sol-card" aria-label={`Scheda ${pr.name}`} data-testid="sol-card">
      <CardHead title={pr.name} sub={`${lag ? `Punto di Lagrange ${pr.lagrange}` : "Sonda"} · ${pr.agency}`} color="#22d3ee" onClose={onClose} />
      <div className="et-stats">
        <div>
          <b>{km >= 1e9 ? `${comma(km / 1e9, 1)} mld km` : fmtMkm(km / 1e6)}</b>
          <p>
            Distanza dalla Terra<small>{dateIt(date)} · {fmtAu(row.distAu)}</small>
          </p>
        </div>
        <div>
          <b>{lag ? "1,5 mln km" : fmtAu(row.rAu)}</b>
          <p>
            {lag ? "Dalla Terra" : "Dal Sole"}
            <small>{lag ? (pr.lagrange === "L1" ? "verso il Sole" : "lato opposto al Sole") : "distanza eliocentrica"}</small>
          </p>
        </div>
        <div>
          <b>{row.source === "horizons" ? "JPL Horizons" : row.source === "estrapolata" ? "Indicativa" : "Calcolata"}</b>
          <p>
            Posizione
            <small>
              {row.source === "horizons"
                ? "tabella inclusa nell'app"
                : row.source === "estrapolata"
                  ? "data fuori dalla tabella"
                  : "0,01 UA dalla Terra"}
            </small>
          </p>
        </div>
      </div>
      <p className="et-blurb">{pr.blurb}</p>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra
        </button>
      </div>
    </article>
  );
}

function ClusterCard({ near, far, onClose, onEarthView, onFrame }: { near: number; far: number; onClose: () => void; onEarthView: () => void; onFrame: () => void }) {
  return (
    <article className="et-card et-sol-card" aria-label="Scheda Orbita terrestre" data-testid="sol-card">
      <CardHead title="Orbita terrestre" sub="Satelliti con apogeo ≤ 384.400 km" color="#22d3ee" onClose={onClose} />
      <div className="et-stats">
        <div>
          <b>{nfIt.format(near)}</b>
          <p>Satelliti raccolti</p>
        </div>
        <div>
          <b>{nfIt.format(Math.round(LUNAR_APOGEE_KM / 1000))} mila km</b>
          <p>Soglia di apogeo</p>
        </div>
        {far > 0 ? (
          <div>
            <b>{far}</b>
            <p>Oltre la Luna</p>
          </div>
        ) : null}
      </div>
      <p className="et-blurb">Alla scala del Sistema solare tutti i satelliti attorno alla Terra stanno in un punto solo. Nella vista Terra si vedono uno per uno.</p>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra
        </button>
        <button type="button" className="et-text-btn" onClick={onEarthView}>
          Vista Terra
        </button>
      </div>
    </article>
  );
}

function FarCard({ sat, onClose, onEarthView }: { sat: FarSat; onClose: () => void; onEarthView: () => void }) {
  return (
    <article className="et-card et-sol-card" aria-label={`Scheda ${sat.name}`} data-testid="sol-card">
      <CardHead title={sat.name} sub={`Satellite · NORAD ${sat.norad}`} color="#22d3ee" onClose={onClose} />
      <div className="et-stats">
        <div>
          <b>{nfIt.format(sat.apogeeKm)} km</b>
          <p>Apogeo</p>
        </div>
        <div>
          <b>{comma(sat.apogeeKm / LUNAR_APOGEE_KM, 2)}×</b>
          <p>Distanza lunare</p>
        </div>
      </div>
      <p className="et-blurb">Orbita ellittica che si spinge oltre la Luna: per questo compare tra le missioni «Sistema solare».</p>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onEarthView}>
          Vista Terra
        </button>
      </div>
    </article>
  );
}
