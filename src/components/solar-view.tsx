/**
 * Vista «Sistema solare»: v30 (SVG), v31 (three.js), v32 (sistema esplorabile in scala).
 *
 * v32: un'unica camera 3D (src/earth/solar-cam.ts) con zoom vero (la camera si avvicina), voli con easing lento verso i
 * pianeti, transizione continua dal globo (la scena parte con la Terra identica a quella del globo e si allontana fino
 * alla vista d'insieme; al ritorno fa il contrario), dimensioni in scala reale (src/earth/bodies.ts) con le distanze
 * compresse o reali. Lo strato SVG sopra tiene etichette, rombi delle missioni e zone sensibili, con la stessa
 * proiezione (project3) della scena three.js. Logica e dati in src/earth/solar.ts e src/earth/bodies.ts.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import { Body, SiderealTime } from "astronomy-engine";
import { Globe2, Minus, Plus, Scan, X } from "lucide-react";
import { SolarGL, type MoonScreen } from "@/components/solar-gl";
import {
  AU_KM,
  CAM_DIST,
  LAGRANGE_AU,
  PITCH_MAX,
  PITCH_MIN,
  LUNAR_APOGEE_KM,
  PLANETS,
  PLANET_BY_ID,
  PROBES,
  cameraBasis,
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
  type PlanetId,
  type Probe,
  type SolarScale,
  type SolarView as View,
} from "@/earth/solar";
import { BODIES, ECLIPTIC_OBLIQUITY, MOONS, MOON_BY_ID, SUN, bodyRadiusF, poleWorld, ringOuterRatio, type Moon, type MoonId } from "@/earth/bodies";
import { camFromGlobe, distForExtent, flightAt, globeToWorld, makeFlight, type Cam, type Flight, type GlobeCam } from "@/earth/solar-cam";

export type FarSat = { name: string; norad: number; apogeeKm: number };
export type SolarPhase = "enter" | "on" | "leave";

type Props = {
  date: Date;
  missions: MissionFilter;
  dist: SolarScale;
  near: number;
  far: FarSat[];
  /** «Torna alla Terra» (con volo di ritorno): il genitore passa la fase a «leave». */
  onEarthView: () => void;
  /** v32 · fase della transizione col globo. */
  phase?: SolarPhase;
  /** Vista attuale del globo (engine), per far partire e arrivare la camera esattamente lì. */
  globe?: () => GlobeCam | null;
  /** La scena copre del tutto il globo (true dopo la dissolvenza d'entrata, false all'inizio di quella d'uscita). */
  onCover?: (covered: boolean) => void;
  /** Uscita finita: il genitore smonta la vista. */
  onLeft?: () => void;
  /** Interruttore «Scala reale». */
  onDist?: (s: SolarScale) => void;
};

type Sel =
  | { kind: "planet"; id: Planet["id"] }
  | { kind: "probe"; id: Probe["id"] }
  | { kind: "cluster" }
  | { kind: "far"; norad: number }
  | { kind: "moon"; id: MoonId };

type Rect = { x0: number; y0: number; x1: number; y1: number };

const PROBE_KIND: Record<string, Probe["kind"]> = Object.fromEntries(PROBES.map((p) => [p.id, p.kind]));
const clampPitch = (p: number) => Math.min(PITCH_MAX, Math.max(PITCH_MIN, p));
const nfIt = new Intl.NumberFormat("it-IT");
const comma = (x: number, d: number) => x.toFixed(d).replace(".", ",");
const dateIt = (d: Date) => d.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }).replace(".", "");
const ordinal = (n: number) => String(n) + "°";
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Durate (ms): transizione dal globo, ritorno, volo verso un corpo, dissolvenza. */
export const T_ENTER = 3200;
export const T_LEAVE = 2600;
export const T_FLY = 1700;
export const T_FADE = 450;

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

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


export function SolarView({ date, missions, dist, near, far, onEarthView, phase = "on", globe, onCover, onLeft, onDist }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [free, setFree] = useState<Rect>({ x0: 0, y0: 0, x1: 0, y1: 0 });
  const [strip, setStrip] = useState(46);
  const [zoomW, setZoomW] = useState(140);
  /** Comandi sovrapposti alla scena (pulsante Difendi, zoom): le etichette non ci passano sotto. */
  const [uiObs, setUiObs] = useState<LabelBox[]>([]);
  const [selRaw, setSel] = useState<Sel | null>(null);
  /** Camera (null = inquadratura intera automatica, segue l'area libera). */
  const [camRaw, setCam] = useState<Cam | null>(null);
  const [focus, setFocus] = useState<PlanetId | null>(null);
  const flightRef = useRef<{ f: Flight; focus: PlanetId | null; done?: () => void } | null>(null);
  const [flying, setFlying] = useState(false);
  const [opaque, setOpaque] = useState(phase !== "enter");
  // fase effettiva: "enter" finché la camera non ha finito di allontanarsi dalla Terra
  const [live, setLive] = useState(phase !== "enter");
  const dragRef = useRef({ moved: false });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ d: number; mx: number; my: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 });

  const layers = solarLayers(missions);
  // Una scelta che il filtro Missioni fa sparire non resta aperta.
  const sel: Sel | null = !selRaw
    ? null
    : selRaw.kind === "planet" || selRaw.kind === "moon"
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
      for (const q of [".et-def-toggle", ".et-sol-zoom", ".et-sol-nav", ".et-sol-caption", ".et-sol-card", ".et-astrobar", ".et-top", ".et-dock", ".et-sheet.is-open"]) {
        for (const el of document.querySelectorAll<HTMLElement>(q)) {
          if (getComputedStyle(el).display === "none" || getComputedStyle(el).visibility === "hidden") continue;
          const b = el.getBoundingClientRect();
          if (b.width < 2) continue;
          boxes.push({ x: Math.round(b.left - sr.left) - 3, y: Math.round(b.top - sr.top) - 3, w: Math.round(b.width) + 6, h: Math.round(b.height) + 6 });
        }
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

  const dayKey = Math.floor(date.getTime() / 86_400_000);
  const paths = useMemo(() => PLANETS.map((p) => orbitPath(p, new Date(dayKey * 86_400_000 + 43_200_000), 120)), [dayKey]);

  // Solo le finestre basse (telefono in orizzontale) allargano le orbite; desktop e telefono verticale restano all'inclinazione 0,64.
  const squashMin = size.h > 0 && size.h <= 500 ? 0.3 : 0.64;
  const fw = Math.max(0, free.x1 - free.x0);
  const fh = Math.max(0, free.y1 - free.y0 - strip);
  // Inclinazione automatica come in v31 (0,64, o fino a 0,3 nelle finestre basse); la focale (pixel) fa stare tutto
  // il sistema nell'area libera alla distanza CAM_DIST e resta fissa: lo zoom avvicina la camera.
  const flat = fitRadii(fw, fh, 14, squashMin);
  const pitchAuto = pitchForSquash(flat.Rx, flat.Ry);
  const fit = fit3d(fw, fh, 14, 0, pitchAuto);
  const focal = fit.R * CAM_DIST;
  const whole: Cam = { tx: 0, tz: 0, dist: CAM_DIST, yaw: 0, pitch: pitchAuto, roll: 0, whole: 1, stage: 0 };
  const cam: Cam = camRaw ?? whole;

  /* ---------------------------------------------------------------- posizioni nel mondo */
  const planetWorld = (id: PlanetId, d: Date = date, mode: SolarScale = dist) => {
    const s = helioState(PLANET_BY_ID[id].body, d);
    return polarToWorld(s.lonDeg, scaleRadius(s.rAu, mode));
  };
  const focusW = focus && !flying ? planetWorld(focus) : null;
  const pitch = cam.pitch;
  const yaw = cam.yaw;
  const D = cam.dist;
  const freeCx = free.x0 + fw / 2;
  const freeCy = free.y0 + fh / 2;
  const view: View = {
    cx: lerp(freeCx + cam.whole * fit.dx, size.w / 2, cam.stage),
    cy: lerp(freeCy + cam.whole * fit.dy, size.h / 2, cam.stage),
    Rx: focal / D,
    Ry: Math.max(1e-9, (focal / D) * Math.sin((Math.max(5, pitch) * Math.PI) / 180)),
    k: 1,
    panX: 0,
    panY: 0,
    yaw,
    pitch,
    roll: cam.roll,
    dist: D,
    tx: focusW?.X ?? cam.tx,
    tz: focusW?.Z ?? cam.tz,
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  const camRef = useRef(cam);
  camRef.current = { ...cam, tx: view.tx ?? 0, tz: view.tz ?? 0 };
  /** Proiezione con fattore di prospettiva. */
  const proj = (lonDeg: number, f: number) => {
    const w = polarToWorld(lonDeg, f);
    return project3(w.X, 0, w.Z, view);
  };
  /** Profondità vera davanti alla camera (project3 la limita a un minimo positivo). */
  const depthOf = (X: number, Y: number, Z: number) => {
    const { back } = cameraBasis(view.yaw ?? 0, view.pitch ?? 90, view.roll ?? 0);
    return D - ((X - (view.tx ?? 0)) * back[0] + Y * back[1] + (Z - (view.tz ?? 0)) * back[2]);
  };
  /** Raggio in pixel di una sfera (unità f) al punto del mondo. */
  const pxRadius = (X: number, Y: number, Z: number, r: number) => {
    const q = project3(X, Y, Z, view);
    return (r * focal) / Math.max(1e-12, q.z);
  };

  /* ---------------------------------------------------------------- voli */
  const reduced = reducedMotion();
  const fly = useCallback(
    (to: Cam, ms: number, nextFocus: PlanetId | null, done?: () => void) => {
      const from = camRef.current;
      flightRef.current = { f: makeFlight(from, to, reduced ? 0 : ms, performance.now()), focus: nextFocus, done };
      setFocus(null);
      setFlying(true);
    },
    [reduced],
  );
  useEffect(() => {
    if (!flying) return;
    let raf = 0;
    const step = () => {
      const fr = flightRef.current;
      if (!fr) return;
      const { cam: c, t } = flightAt(fr.f, performance.now());
      setCam(c);
      if (t >= 1) {
        flightRef.current = null;
        setFocus(fr.focus);
        setFlying(false);
        fr.done?.();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [flying]);

  /**
   * Camera che inquadra un pianeta (con gli anelli): dal lato del Sole (emisfero illuminato, un po' di fase) e, per i
   * pianeti con anelli, ~28° sopra il piano degli anelli, così si vedono aperti.
   */
  const camFor = (id: PlanetId, mode: SolarScale = dist): Cam => {
    const w = planetWorld(id, date, mode);
    const b = BODIES[id];
    const ext = bodyRadiusF(b.radiusKm, mode) * Math.max(1.15, ringOuterRatio(b) * 1.05);
    const d = distForExtent(ext, focal, Math.max(160, Math.min(fw, fh)), 0.36);
    const len = Math.hypot(w.X, w.Z) || 1;
    // verso il Sole, ruotato di 35° (non in piena luce: si vede il terminatore)
    const a = (35 * Math.PI) / 180;
    const sx = -w.X / len, sz = -w.Z / len;
    let bx = sx * Math.cos(a) - sz * Math.sin(a), bz = sx * Math.sin(a) + sz * Math.cos(a), by = Math.sin((20 * Math.PI) / 180);
    if (b.rings.length && b.rings[0].opacity > 0.5) {
      const p = poleWorld(b);
      const dp = bx * p[0] + by * p[1] + bz * p[2];
      let ux = bx - p[0] * dp, uy = by - p[1] * dp, uz = bz - p[2] * dp;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const e = (28 * Math.PI) / 180;
      const sg = p[1] >= 0 ? 1 : -1;
      bx = ux * Math.cos(e) + sg * p[0] * Math.sin(e);
      by = uy * Math.cos(e) + sg * p[1] * Math.sin(e);
      bz = uz * Math.cos(e) + sg * p[2] * Math.sin(e);
    }
    const bl = Math.hypot(bx, by, bz) || 1;
    const yawT = (Math.atan2(bx / bl, bz / bl) * 180) / Math.PI;
    const pitchT = clampPitch(Math.max(12, (Math.asin(by / bl) * 180) / Math.PI));
    return { tx: w.X, tz: w.Z, dist: d, yaw: yawT, pitch: pitchT, roll: 0, whole: 0, stage: 0 };
  };
  const flyTo = (id: PlanetId) => fly(camFor(id), T_FLY, id);
  const flyWhole = () => fly({ ...whole, yaw: 0 }, T_FLY, null, () => setCam(null));

  /* ---------------------------------------------------------------- transizione col globo */
  const glRef = useRef<SolarGL | null>(null);
  const globeCam = (realDate: Date): Cam | null => {
    const g = globe?.();
    if (!g) return null;
    const ew = planetWorld("terra", realDate);
    return camFromGlobe(g, globeToWorld(SiderealTime(realDate), ECLIPTIC_OBLIQUITY), ew, bodyRadiusF(BODIES.terra.radiusKm, dist), focal);
  };
  const ready = size.w > 2 && size.h > 2 && fw > 2;
  const entered = useRef(false);
  useLayoutEffect(() => {
    if (phase !== "enter" || entered.current || !ready) return;
    entered.current = true;
    const start = globeCam(date);
    if (!start) {
      setOpaque(true);
      setLive(true);
      onCover?.(true);
      return;
    }
    setCam(start);
    // la scena appare sopra il globo con la Terra nella stessa posizione, poi la camera si allontana
    const id = window.setTimeout(() => {
      setOpaque(true);
      window.setTimeout(() => {
        onCover?.(true);
        fly(whole, T_ENTER, null, () => {
          setCam(null);
          setLive(true);
        });
      }, reduced ? 0 : T_FADE);
    }, 30);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, ready]);
  const left = useRef(false);
  useEffect(() => {
    if (phase !== "leave" || left.current) return;
    left.current = true;
    setSel(null);
    const real = new Date(date.getTime());
    const target = globeCam(real);
    const finish = () => {
      onCover?.(false);
      setOpaque(false);
      window.setTimeout(() => onLeft?.(), reduced ? 0 : T_FADE);
    };
    if (!target || !ready) {
      finish();
      return;
    }
    glRef.current?.syncSpin(real.getTime(), reduced ? 0 : T_LEAVE);
    fly(target, T_LEAVE, null, finish);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Nuova scala delle distanze: con un pianeta inquadrato lo si tiene (stessa grandezza apparente), altrimenti insieme.
  const prevDist = useRef(dist);
  useEffect(() => {
    if (prevDist.current === dist) return;
    const was = prevDist.current;
    prevDist.current = dist;
    if (focus && camRaw) {
      const k = bodyRadiusF(1, dist) / bodyRadiusF(1, was);
      const w = planetWorld(focus);
      setCam({ ...camRaw, dist: camRaw.dist * k, tx: w.X, tz: w.Z });
    } else {
      setCam(null);
      setFocus(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist]);

  /* ---------------------------------------------------------------- zoom */
  const focusR = focus ? bodyRadiusF(BODIES[focus].radiusKm, dist) : 0;
  const dMin = focus ? focusR * 1.3 : dist === "log" ? 0.004 : 0.00002;
  const dMax = CAM_DIST * 2.5;
  const clampD = (d: number) => Math.min(dMax, Math.max(dMin, d));
  /** Zoom attorno a un punto dello schermo (rotella, pizzico): la camera si avvicina; il punto sotto il dito resta lì. */
  const zoomAt = (sx: number, sy: number, factor: number) => {
    const c = camRef.current;
    const d2 = clampD(c.dist / factor);
    const r = c.dist / d2;
    if (focus) {
      setCam({ ...c, dist: d2 });
      return;
    }
    // punto del piano dell'eclittica sotto il cursore
    const v = viewRef.current;
    const { right, up, back } = cameraBasis(c.yaw, c.pitch, c.roll);
    const C = [c.tx + c.dist * back[0], c.dist * back[1], c.tz + c.dist * back[2]];
    const ux = (sx - v.cx) / focal, uy = -(sy - v.cy) / focal;
    const dir = [-back[0] + right[0] * ux + up[0] * uy, -back[1] + right[1] * ux + up[1] * uy, -back[2] + right[2] * ux + up[2] * uy];
    let px = c.tx, pz = c.tz;
    if (dir[1] < -1e-6) {
      const t = -C[1] / dir[1];
      px = C[0] + dir[0] * t;
      pz = C[2] + dir[2] * t;
    }
    setCam({ ...c, dist: d2, tx: px + (c.tx - px) / r, tz: pz + (c.tz - pz) / r, stage: 0 });
  };
  const panBy = (dx: number, dy: number) => {
    const c = camRef.current;
    const { right, up } = cameraBasis(c.yaw, c.pitch, c.roll);
    // spostamento sul piano dell'eclittica: destra dello schermo e «alto» proiettato sul piano
    const fwd = [up[0], 0, up[2]];
    const fl = Math.hypot(fwd[0], fwd[2]) || 1;
    const s = c.dist / focal;
    const kk = 1 / Math.max(0.2, Math.sin((Math.max(8, c.pitch) * Math.PI) / 180));
    setFocus(null);
    setCam({ ...c, tx: c.tx - (right[0] * dx - (fwd[0] / fl) * dy * kk) * s, tz: c.tz - (right[2] * dx - (fwd[2] / fl) * dy * kk) * s });
  };

  /* ---------------------------------------------------------------- oggetti sulla scena */
  const earth = helioState(Body.Earth, date);
  const mr = compact ? 0.78 : 1;
  const sun = proj(0, 0);
  const earthXY = projectPolar(earth.lonDeg, scaleRadius(earth.rAu, dist), view);

  type Mk = { id: string; x: number; y: number; r: number; label: string; prio: number; kind: "planet" | "mission"; selected: boolean; off?: boolean; dim?: boolean };
  const markers: Mk[] = [];
  const planetPos = new Map<string, { x: number; y: number; r: number; X: number; Z: number; rPx: number; front: boolean }>();
  for (const p of PLANETS) {
    const s = helioState(p.body, date);
    const f = scaleRadius(s.rAu, dist);
    const xy = proj(s.lonDeg, f);
    const w = polarToWorld(s.lonDeg, f);
    // Raggio visto: quello vero in scala (almeno 3 px, il puntino).
    const rPx = pxRadius(w.X, 0, w.Z, bodyRadiusF(BODIES[p.id].radiusKm, dist));
    const front = depthOf(w.X, 0, w.Z) > D * 0.02 && rPx < 5000;
    const r = Math.max(3 * mr, Math.min(rPx, 4000));
    planetPos.set(p.id, { x: xy.x, y: xy.y, r, X: w.X, Z: w.Z, rPx, front });
    const selected = sel?.kind === "planet" && sel.id === p.id;
    if (front) markers.push({ id: "p-" + p.id, x: xy.x, y: xy.y, r, label: p.name, prio: selected ? 130 : 60 - p.order, kind: "planet", selected });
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
  const earthR = planetPos.get("terra")!.r;
  if (layers.lagrange) {
    const ex = earthXY.x - sun.x;
    const ey = earthXY.y - sun.y;
    const len = Math.hypot(ex, ey) || 1;
    for (const pr of PROBES.filter((p) => p.kind === "lagrange")) {
      const sgn = pr.lagrange === "L1" ? -1 : 1;
      const off = (Math.max(6 * mr, earthR) + 16) * sgn;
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
      id: "m-" + row.probe.id,
      x: row.x,
      y: row.y,
      r: 5,
      label: row.off ? row.probe.label + " · " + Math.round(row.rAu) + " UA" : row.probe.label,
      prio: selected ? 100 : 30,
      kind: "mission",
      selected,
      off: row.off,
    });
  }
  // Satelliti terrestri raccolti in un solo marcatore e satelliti oltre l'orbita lunare attorno alla Terra.
  const eo = Math.max(15 * mr, earthR + 12);
  const clusterXY = { x: earthXY.x + eo, y: earthXY.y - eo };
  if (layers.earthCluster) {
    const selected = sel?.kind === "cluster";
    markers.push({ id: "m-cluster", x: clusterXY.x, y: clusterXY.y, r: 5, label: "Orbita terrestre", prio: selected ? 100 : 40, kind: "mission", selected });
  }
  const farRows: { sat: FarSat; x: number; y: number }[] = [];
  if (layers.farSats) {
    far.slice(0, 8).forEach((sat, i) => {
      const a = (Math.PI * (200 + 35 * i)) / 180;
      const rr = Math.max((16 + 3 * Math.floor(i / 8)) * mr, earthR + 14);
      const xy = { x: earthXY.x + Math.cos(a) * rr, y: earthXY.y + Math.sin(a) * rr * 0.9 };
      farRows.push({ sat, ...xy });
      const selected = sel?.kind === "far" && sel.norad === sat.norad;
      markers.push({ id: "m-far-" + sat.norad, x: xy.x, y: xy.y, r: 4.5, label: sat.name, prio: selected ? 100 : 25, kind: "mission", selected });
    });
  }

  // Etichette: larghezza stimata da font monospace.
  const cw = (n: number, upper: boolean) => n * fs * (upper ? 0.76 : 0.7) + 3;
  const items: LabelItem[] = markers.map((m) => ({
    id: m.id,
    x: m.x,
    y: m.y,
    r: Math.min(m.r, 400) + (m.selected ? 5 : 0),
    w: cw(m.label.length, m.kind === "planet") + 4,
    h: fs + 5,
    prio: m.prio,
  }));
  const selPlanet = sel?.kind === "planet" ? PLANETS.find((p) => p.id === sel.id) : undefined;
  const selXY = selPlanet ? planetPos.get(selPlanet.id) : undefined;
  const astroLines: string[] = [];
  if (selPlanet) {
    astroLines.push("Asse · " + comma(selPlanet.obliquityDeg, selPlanet.obliquityDeg < 1 ? 2 : 1) + "°");
    if (!compact && fh >= 230) astroLines.push("Rotazione · " + fmtDuration(selPlanet.rotationH) + (selPlanet.rotationH < 0 ? " ↺" : ""));
  }
  if (selPlanet && selXY && selXY.front && selXY.r < 160) {
    const lw = Math.max(...astroLines.map((l) => cw(l.length, false))) + 4;
    items.push({ id: "astro", x: selXY.x, y: selXY.y, r: selXY.r + 6, w: lw, h: astroLines.length * (fs + 3) + 2, prio: 120, far: true });
  }
  // Il Sole è un marcatore come gli altri: la sua etichetta passa dallo stesso algoritmo (e non finisce nel bagliore).
  const sunPx = pxRadius(0, 0, 0, bodyRadiusF(SUN.radiusKm, dist));
  const sunR = Math.max(compact ? 7 : 9, Math.min(sunPx, 4000));
  if (sun.z > 0) items.push({ id: "sun", x: sun.x, y: sun.y, r: Math.min(sunR * 1.5, 400), w: cw(4, true) + 4, h: fs + 5, prio: 70 });
  // Tratti delle orbite e della fascia, proiettati: le etichette li evitano.
  const lines: { x: number; y: number }[][] = flying ? [] : paths.map((path) => path.map((q) => projectPolar(q.lonDeg, scaleRadius(q.rAu, dist), view)));
  if (!flying) lines.push(Array.from({ length: 73 }, (_, i) => projectPolar(i * 5, scaleRadius(2.7, dist), view)));
  const area: LabelBox = size.w > 0 ? { x: 4, y: 4, w: size.w - 8, h: size.h - 8 } : { x: free.x0 + 2, y: free.y0 + 2, w: Math.max(0, fw - 4), h: Math.max(0, fh - 4) };
  // In volo le etichette si nascondono (si ricalcolano all'arrivo): niente lavoro a ogni fotogramma.
  const itemsKey = flying ? "fly" : JSON.stringify(items.map((i) => [i.id, Math.round(i.x), Math.round(i.y), i.w, Math.round(i.r)]));
  const linesKey = flying ? "fly" : JSON.stringify(lines.map((l) => l.filter((_, i) => i % 3 === 0).map((q) => [Math.round(q.x), Math.round(q.y)])));
  const uiKey = JSON.stringify(uiObs);
  const farMax = size.h > 0 && size.h <= 500 ? 130 : compact ? 40 : 64;
  const placed = useMemo(
    () => (flying ? new Map() : placeLabels(items.filter((i) => i.x > -200 && i.x < size.w + 200 && i.y > -200 && i.y < size.h + 200), area, { lines, obstacles: uiObs, farMax })),
    // Le chiavi riassumono posizioni e dimensioni: si ricalcola solo quando cambiano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itemsKey, linesKey, uiKey, area.x, area.y, area.w, area.h, farMax, flying],
  );

  /* ---------------------------------------------------------------- interazione */
  const busy = flying || phase === "leave" || !opaque;
  // un puntatore rilasciato fuori dalla scena (su un'etichetta, un pulsante o fuori finestra) non deve restare "premuto"
  useEffect(() => {
    const drop = (ev: PointerEvent) => {
      pointers.current.delete(ev.pointerId);
      if (pointers.current.size < 2) gesture.current = null;
    };
    window.addEventListener("pointerup", drop, true);
    window.addEventListener("pointercancel", drop, true);
    return () => {
      window.removeEventListener("pointerup", drop, true);
      window.removeEventListener("pointercancel", drop, true);
    };
  }, []);
  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== "touch") pointers.current.clear();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragRef.current.moved = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
  };
  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || busy) return;
    const cur = { x: e.clientX, y: e.clientY };
    const sr = stageRef.current?.getBoundingClientRect();
    if (pointers.current.size === 1) {
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      if (!dragRef.current.moved && Math.hypot(dx, dy) < 5) return;
      dragRef.current.moved = true;
      pointers.current.set(e.pointerId, cur);
      // trascinare ruota la camera attorno al punto inquadrato; con Maiusc o tasto destro/centrale si sposta la vista
      if (e.shiftKey || (e.buttons & 6) !== 0) panBy(dx, dy);
      else setCam({ ...camRef.current, yaw: camRef.current.yaw - dx * 0.35, pitch: clampPitch(camRef.current.pitch + dy * 0.3) });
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
        if (Math.abs(factor - 1) > 0.002) zoomAt(mx - sr.left, my - sr.top, factor);
        else if (!focus) panBy(mx - gesture.current.mx, my - gesture.current.my);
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
    if (!sr || busy) return;
    zoomAt(e.clientX - sr.left, e.clientY - sr.top, e.deltaY < 0 ? 1.18 : 1 / 1.18);
  };
  const zoomCentre = (f: number) => {
    if (busy) return;
    zoomAt(viewRef.current.cx, viewRef.current.cy, f);
  };

  const select = (s: Sel, forceFly = false) => {
    if (dragRef.current.moved) return;
    const same = sel && JSON.stringify(sel) === JSON.stringify(s);
    setSel(same && !forceFly ? null : s);
    // v32: scegliendo un pianeta la camera vola lì (sfera 3D, lune, anelli). Gli altri oggetti: si inquadrano col pulsante.
    if (s.kind === "planet" && (!same || forceFly) && focus !== s.id) flyTo(s.id);
  };
  const keySelect = (s: Sel) => (e: RKeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSel(s);
      if (s.kind === "planet") flyTo(s.id);
    }
  };
  /** Doppio tocco (anche dove non c'è una zona sensibile): vola sul corpo più vicino al dito. */
  const nearestPlanet = (x: number, y: number): PlanetId | null => {
    let best: PlanetId | null = null;
    let bd = 40;
    for (const [id, q] of planetPos) {
      if (!q.front) continue;
      const d = Math.hypot(q.x - x, q.y - y) - Math.min(q.r, 300);
      if (d < bd) {
        bd = d;
        best = id as PlanetId;
      }
    }
    return best;
  };

  // Inquadra: vola sull'oggetto scelto.
  const frame = (target: Sel | null = sel) => {
    if (!target) return;
    if (target.kind === "planet") return flyTo(target.id);
    if (target.kind === "moon") return flyTo(MOON_BY_ID[target.id].parent);
    let f = 0;
    let lon = 0;
    if (target.kind === "probe") {
      const row = probeRows.find((r) => r.probe.id === target.id);
      if (!row) return;
      const st = probeState(row.probe.id, date);
      f = drawRadius(st ? st.rAu : earth.rAu, dist).f;
      lon = st ? st.lonDeg : earth.lonDeg;
      if (row.probe.kind === "lagrange") return flyTo("terra");
    } else return flyTo("terra");
    const w = polarToWorld(lon, f);
    fly({ tx: w.X, tz: w.Z, dist: Math.max(0.08, f * 0.6), yaw: cam.yaw, pitch: cam.pitch, roll: 0, whole: 0, stage: 0 }, T_FLY, null);
  };

  /* ---------------------------------------------------------------- disegno */
  const orbitD = (path: { lonDeg: number; rAu: number }[]) =>
    path
      .map((q, i) => {
        const xy = projectPolar(q.lonDeg, scaleRadius(q.rAu, dist), view);
        return (i === 0 ? "M" : "L") + xy.x.toFixed(1) + " " + xy.y.toFixed(1);
      })
      .join("");
  const beltPts = Array.from({ length: 73 }, (_, i) => ({ lonDeg: i * 5, rAu: 2.7 }));
  const beltWidth = Math.max(4, Math.min(60, Math.abs(scaleRadius(3.2, dist) - scaleRadius(2.2, dist)) * view.k * view.Ry * 0.9));

  /* ---------------------------------------------------------------- scena 3D (three.js) */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moonLayer = useRef<HTMLDivElement>(null);
  const [gl, setGl] = useState<"pending" | "on" | "off">("pending");
  const flyingRef = useRef(false);
  /** Etichette già piazzate e comandi: le etichette delle lune non ci finiscono sopra. */
  const moonObs = useRef<LabelBox[]>([]);
  flyingRef.current = flying || phase === "leave" || !opaque;
  const onMoons = useCallback((list: MoonScreen[]) => {
    const layer = moonLayer.current;
    if (!layer) return;
    const taken: { x: number; y: number; w: number }[] = [];
    for (const m of list) {
      const el = layer.querySelector('[data-moon="' + m.id + '"]') as HTMLElement | null;
      if (!el) continue;
      let show = m.show && !flyingRef.current;
      const w = el.offsetWidth || 60;
      const lx = m.x + Math.max(4, m.rPx) + 4, ly = m.y - 9;
      if (show && taken.some((t) => Math.abs(t.y - m.y) < 16 && Math.abs(t.x - m.x) < (t.w + w) / 2 + 6)) show = false;
      if (show && moonObs.current.some((b) => lx < b.x + b.w && lx + w > b.x && ly < b.y + b.h && ly + 18 > b.y)) show = false;
      if (show) taken.push({ x: m.x, y: m.y, w });
      el.style.display = show ? "" : "none";
      if (show) el.style.transform = "translate(" + Math.round(m.x + Math.max(4, m.rPx) + 4) + "px," + Math.round(m.y - 9) + "px)";
      el.dataset.x = String(Math.round(m.x));
      el.dataset.y = String(Math.round(m.y));
    }
  }, []);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    try {
      glRef.current = new SolarGL(c);
      glRef.current.onMoons = onMoons;
      setGl("on");
    } catch {
      // Senza WebGL resta il disegno piatto in SVG (stessa proiezione 3D, senza sfere).
      setGl("off");
    }
    return () => {
      glRef.current?.dispose();
      glRef.current = null;
    };
  }, [onMoons]);
  const light = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || Math.min(size.w, size.h) < 600);
  useEffect(() => {
    if (!glRef.current || size.w < 2 || size.h < 2) return;
    glRef.current.draw({
      w: Math.round(size.w),
      h: Math.round(size.h),
      view,
      mode: dist,
      dateMs: date.getTime(),
      planets: PLANETS.map((p) => {
        const q = planetPos.get(p.id)!;
        return { id: p.id, X: q.X, Z: q.Z, selected: selPlanet?.id === p.id };
      }),
      orbits: PLANETS.map((p, i) => ({
        id: p.id,
        earth: p.id === "terra",
        selected: selPlanet?.id === p.id,
        pts: paths[i].slice(0, -1).map((q) => polarToWorld(q.lonDeg, scaleRadius(q.rAu, dist))),
      })),
      belt: { r0: scaleRadius(2.2, dist), r1: scaleRadius(3.2, dist) },
      geoKey: dist + "|" + dayKey,
      freeze: phase === "enter" && !opaque,
      light,
    });
  });

  moonObs.current = [...[...placed.values()].map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h })), ...uiObs];
  // Per i test e2e: stato della camera e della scena.
  useEffect(() => {
    const w = window as unknown as { __etSolar?: unknown };
    w.__etSolar = {
      cam: () => ({ ...camRef.current }),
      view: () => ({ ...viewRef.current }),
      flying: () => !!flightRef.current,
      focus: () => focus,
      stats: () => glRef.current?.stats() ?? null,
      planet: (id: PlanetId) => planetPos.get(id) ?? null,
    };
  });

  const selPole = selPlanet && selXY && selXY.front ? poleWorld(BODIES[selPlanet.id]) : null;
  let axis: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (selPole && selXY && selXY.r < 140) {
    const rr = bodyRadiusF(BODIES[selPlanet!.id].radiusKm, dist);
    const q = project3(selXY.X + selPole[0] * rr, selPole[1] * rr, selXY.Z + selPole[2] * rr, view);
    let vx = q.x - selXY.x, vy = q.y - selXY.y;
    const l = Math.hypot(vx, vy);
    if (l < 1e-6) { vx = 0; vy = -1; } else { vx /= l; vy /= l; }
    const L = selXY.r + 13;
    axis = { x1: selXY.x - vx * L, y1: selXY.y - vy * L, x2: selXY.x + vx * L, y2: selXY.y + vy * L };
  }
  // Didascalia: da sinistra fino ai pulsanti di zoom; se lo spazio è troppo stretto (Pannello aperto) si nasconde.
  const capLeft = Math.max(16, free.x0 + 16);
  const capRoom = Math.round(free.x1 - 8 - zoomW - 12 - capLeft);
  const caption = dist === "log" ? "Distanze non in scala · dimensioni in scala" : "Scala reale · distanze e dimensioni vere";
  const low = size.h > 0 && size.h <= 500;

  const probeSel = sel?.kind === "probe" ? probeRows.find((r) => r.probe.id === sel.id) : undefined;
  const farSel = sel?.kind === "far" ? far.find((f) => f.norad === sel.norad) : undefined;
  const moonSel = sel?.kind === "moon" ? MOON_BY_ID[sel.id] : undefined;

  return (
    <div
      className={(gl === "on" ? "et-solar is-gl" : "et-solar") + (opaque ? " is-opaque" : " is-fading") + (flying ? " is-flying" : "")}
      ref={stageRef}
      style={{ opacity: opaque ? 1 : 0, transition: reduced ? "none" : "opacity " + T_FADE + "ms ease" }}
      data-scale={dist}
      data-missions={missions}
      data-gl={gl}
      data-yaw={Math.round(yaw)}
      data-pitch={Math.round(pitch)}
      data-phase={phase === "leave" ? "leave" : live ? "on" : "enter"}
      data-focus={focus ?? ""}
      data-cam-dist={D.toPrecision(5)}
    >
      <canvas className="et-sol-gl" ref={canvasRef} aria-hidden="true" data-testid="sol-gl" />
      <svg
        className="et-sol-svg"
        width={size.w}
        height={size.h}
        viewBox={"0 0 " + Math.max(size.w, 1) + " " + Math.max(size.h, 1)}
        role="group"
        aria-label="Sistema solare in 3D: trascina per ruotare, rotella o pizzico per lo zoom, Maiusc+trascina o due dita per spostare, doppio tocco su un pianeta per volarci"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => {
          onPointerUp(e);
          // doppio tocco sul telefono (il dblclick non arriva sempre con il touch)
          if (e.pointerType === "touch" && !dragRef.current.moved) {
            const now = performance.now();
            const lt = lastTap.current;
            if (now - lt.t < 320 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 30) {
              const sr = stageRef.current?.getBoundingClientRect();
              const id = sr ? nearestPlanet(e.clientX - sr.left, e.clientY - sr.top) : null;
              if (id && !busy) select({ kind: "planet", id }, true);
              lastTap.current = { t: 0, x: 0, y: 0 };
            } else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
          }
        }}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onDoubleClick={(e) => {
          const sr = stageRef.current?.getBoundingClientRect();
          const id = sr ? nearestPlanet(e.clientX - sr.left, e.clientY - sr.top) : null;
          if (id && !busy) select({ kind: "planet", id }, true);
        }}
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
            className={"et-sol-orbit" + (p.id === "terra" ? " is-earth" : "") + (selPlanet?.id === p.id ? " is-sel" : "")}
            d={orbitD(paths[i])}
          />
        ))}
        {sun.z > 0 ? <circle className="et-sol-glow" cx={sun.x} cy={sun.y} r={Math.min(sunR * 3.2, 4000)} fill="url(#et-sol-glow)" /> : null}
        {sun.z > 0 ? <circle className="et-sol-body" cx={sun.x} cy={sun.y} r={Math.min(sunR, 4000)} fill="#ffc857" /> : null}

        {PLANETS.map((p) => {
          const xy = planetPos.get(p.id)!;
          if (!xy.front) return null;
          const selected = selPlanet?.id === p.id;
          const r = Math.min(xy.r, 4000);
          return (
            <g key={p.id} data-planet={p.id} data-rpx={xy.rPx.toFixed(2)}>
              {p.id === "saturno" ? (
                <ellipse className="et-sol-ring" cx={xy.x} cy={xy.y} rx={r * 2.27} ry={r * 0.55} fill="none" stroke="#cdb98a" strokeWidth="1.2" transform={"rotate(-14 " + xy.x + " " + xy.y + ")"} />
              ) : null}
              {/* Con WebGL la sfera la disegna three.js: il disco SVG resta come sagoma trasparente (geometria per i test e le etichette). */}
              <circle className="et-sol-body" cx={xy.x} cy={xy.y} r={r} fill={p.color} />
              {selected && r < 140 ? (
                <>
                  {r < 24 ? <circle cx={xy.x} cy={xy.y} r={r + 4.5} className="et-sol-selring" /> : null}
                  {axis ? <line className="et-sol-axis" x1={axis.x1} y1={axis.y1} x2={axis.x2} y2={axis.y2} /> : null}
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
              className={"et-sol-diamond" + (m.off ? " is-off" : "") + (m.selected ? " is-sel" : "")}
              x={m.x - 4}
              y={m.y - 4}
              width={8}
              height={8}
              transform={"rotate(45 " + m.x + " " + m.y + ")"}
              data-mission={m.id}
            />
          ))}

        </g>
        {/* Etichette e richiami fuori dal ritaglio dell'area delle orbite: possono stare negli spazi liberi vicini. */}
        <g>
        {[...placed.entries()].map(([id, b]) =>
          b.leader ? <line key={"ld-" + id} className={"et-sol-leader" + (id.startsWith("p-") || id === "sun" ? " is-planet" : "")} x1={b.leader.x1} y1={b.leader.y1} x2={b.leader.x2} y2={b.leader.y2} /> : null,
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
              className={(m.kind === "planet" ? "et-sol-plabel" : "et-sol-mlabel") + (m.selected ? " is-sel" : "")}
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
          if (!xy.front) return null;
          return (
            <g
              key={p.id}
              className="et-sol-hit"
              role="button"
              tabIndex={0}
              aria-label={p.name + ", pianeta"}
              aria-pressed={selPlanet?.id === p.id}
              data-hit={"planet-" + p.id}
              onClick={() => select({ kind: "planet", id: p.id })}
              onDoubleClick={(e) => {
                e.stopPropagation();
                select({ kind: "planet", id: p.id }, true);
              }}
              onKeyDown={keySelect({ kind: "planet", id: p.id })}
            >
              <circle cx={xy.x} cy={xy.y} r={Math.min(Math.max(xy.r + 8, 18), 2000)} />
            </g>
          );
        })}
        {probeRows.map((row) => (
          <g
            key={row.probe.id}
            className="et-sol-hit"
            role="button"
            tabIndex={0}
            aria-label={row.probe.name + ", missione"}
            data-hit={"probe-" + row.probe.id}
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
            aria-label={row.sat.name + ", oltre l'orbita lunare"}
            data-hit={"far-" + row.sat.norad}
            onClick={() => select({ kind: "far", norad: row.sat.norad })}
            onKeyDown={keySelect({ kind: "far", norad: row.sat.norad })}
          >
            <circle cx={row.x} cy={row.y} r={10} />
          </g>
        ))}
        </g>
      </svg>

      {/* Etichette delle lune: posizionate a ogni fotogramma dalla scena 3D (le lune si muovono). */}
      <div className="et-sol-moons" ref={moonLayer} aria-label="Lune">
        {MOONS.map((m) => (
          <button
            key={m.id}
            type="button"
            className={"et-sol-moon" + (sel?.kind === "moon" && sel.id === m.id ? " is-sel" : "")}
            data-moon={m.id}
            style={{ display: "none" }}
            onClick={() => setSel({ kind: "moon", id: m.id })}
          >
            {m.name}
          </button>
        ))}
      </div>

      <div className="et-sol-nav" style={{ top: free.y0 + 8, right: Math.max(8, size.w - free.x1 + 8) }}>
        <button type="button" className="et-text-btn" onClick={() => !busy && flyWhole()} disabled={busy} data-testid="sol-whole">
          <Scan aria-hidden="true" /> Vista d'insieme
        </button>
        <button type="button" className="et-text-btn" onClick={() => !busy && onEarthView()} disabled={phase === "leave"} data-testid="sol-earth">
          <Globe2 aria-hidden="true" /> Torna alla Terra
        </button>
      </div>

      <div
        className="et-sol-caption"
        style={{ left: capLeft, top: free.y1 - strip + 8, height: strip - 12, maxWidth: capRoom, display: capRoom < 110 || low ? "none" : undefined }}
        data-testid="sol-caption"
      >
        {caption}
      </div>
      <div
        className="et-sol-zoom"
        style={
          low
            ? { right: Math.max(8, size.w - free.x1 + 8), top: free.y0 + 52, flexDirection: "row" }
            : { right: Math.max(0, size.w - free.x1) + 8, top: free.y1 - strip + 4 }
        }
      >
        <button
          type="button"
          className={dist === "real" ? "et-sol-zbtn et-sol-real is-on" : "et-sol-zbtn et-sol-real"}
          aria-pressed={dist === "real"}
          title={dist === "real" ? "Scala reale: distanze e dimensioni vere" : "Distanze compresse, dimensioni in scala"}
          onClick={() => onDist?.(dist === "real" ? "log" : "real")}
          data-testid="sol-real"
        >
          Scala reale
        </button>
        <button type="button" className="et-sol-zbtn" aria-label="Avvicina" onClick={() => zoomCentre(1.4)}>
          <Plus />
        </button>
        <button type="button" className="et-sol-zbtn" aria-label="Allontana" onClick={() => zoomCentre(1 / 1.4)}>
          <Minus />
        </button>
        <button type="button" className="et-sol-zbtn" aria-label="Inquadra tutto il Sistema solare" onClick={() => !busy && flyWhole()}>
          <Scan />
        </button>
      </div>
      {low ? (
        <div className="et-sol-caption is-low" data-testid="sol-caption-low" style={{ left: free.x0 + 12, top: free.y0 + 8, height: 36, maxWidth: Math.max(120, size.w - free.x0 - 12 - 340) }}>{dist === "log" ? "Distanze non in scala · dimensioni in scala" : "Scala reale"}
        </div>
      ) : null}

      {selPlanet ? <PlanetCard planet={selPlanet} date={date} onClose={() => setSel(null)} onFrame={() => frame()} /> : null}
      {moonSel ? <MoonCard moon={moonSel} onClose={() => setSel(null)} onFrame={() => frame()} /> : null}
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
          <dt>Raggio</dt>
          <dd>{nfIt.format(Math.round(BODIES[p.id].radiusKm))} km{isEarth ? "" : " · " + comma(BODIES[p.id].radiusKm / BODIES.terra.radiusKm, 2) + " × Terra"}</dd>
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
        <span className="et-sol-src">
          Fonte: NASA NSSDC · Texture:{" "}
          <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener noreferrer">
            Solar System Scope
          </a>{" "}
          (CC BY 4.0)
        </span>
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


function MoonCard({ moon: m, onClose, onFrame }: { moon: Moon; onClose: () => void; onFrame: () => void }) {
  const parent = PLANET_BY_ID[m.parent];
  const pb = BODIES[m.parent];
  const orb = fmtOrbitPeriod(Math.abs(m.periodDays));
  return (
    <article className="et-card et-sol-card" aria-label={"Scheda " + m.name} data-testid="sol-card">
      <CardHead title={m.name} sub={"Luna di " + parent.name + " · raggio " + nfIt.format(Math.round(m.radiusKm)) + " km"} color={m.color} onClose={onClose} />
      <div className="et-stats">
        <div>
          <b>{nfIt.format(Math.round(m.aKm / 1000)) + " mila km"}</b>
          <p>
            Dal pianeta<small>{comma(m.aKm / pb.radiusKm, 1)} raggi di {parent.name}</small>
          </p>
        </div>
        <div>
          <b>{orb.main}</b>
          <p>
            Periodo orbitale<small>{m.periodDays < 0 ? "retrogrado" : orb.sub}</small>
          </p>
        </div>
        <div>
          <b>{comma(m.radiusKm / BODIES.terra.radiusKm, 3).replace(/0+$/, "")} ×</b>
          <p>
            Raggio della Terra<small>{comma(m.radiusKm / MOON_BY_ID.luna.radiusKm, 2)} × la Luna</small>
          </p>
        </div>
      </div>
      <p className="et-blurb">{m.fact}</p>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra {parent.name}
        </button>
        <span className="et-sol-src">Fonte: NASA/JPL SSD</span>
      </div>
    </article>
  );
}
