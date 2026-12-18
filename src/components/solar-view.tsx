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
import { ChevronDown, ChevronLeft, ChevronRight, Globe2, Minus, Orbit, Plus, Scan, X } from "lucide-react";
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
  SUN_INFO,
  drawRadius,
  earthDistanceMkm,
  fit3d,
  fitRadii,
  fmtAu,
  fmtDuration,
  fmtMkm,
  fmtOrbitPeriod,
  helioState,
  helioToWorld,
  orbitPath,
  pitchForSquash,
  placeLabels,
  polarToWorld,
  polarToWorld3,
  probeState,
  distanceFromEarthAu,
  project3,
  projectPolar,
  quatFromEuler,
  viewBasis,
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
import { BODIES, ECLIPTIC_OBLIQUITY, MOONS, MOON_BY_ID, SUN, bodyRadiusF, moonOffset, poleWorld, ringOuterRatio, type Moon, type MoonId } from "@/earth/bodies";
import { ZERO_VEL, applyPanBy, applyZoomAt, camBasis, camFromGlobe, camQuat, distForExtent, flightAt, globeToWorld, makeFlight, orbitCam, stepDamping, type Cam, type CamVel, type Flight, type GlobeCam } from "@/earth/solar-cam";
import { autoOrbitDelta, bodyZoomLimits, cinematicFlightMs, classifyCardSwipe, showSecondaryLabel, solarOrderPos, stepSolarBody } from "@/earth/v34-nav";
import { DBL_MS, isDoubleClick, nearestPlanet as nearestHit, pickTarget, type HitBody, type HitKind, type HitLabel } from "@/earth/solar-hit";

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

type FocusTarget = PlanetId | "sun";

type Sel =
  | { kind: "sun" }
  | { kind: "planet"; id: Planet["id"] }
  | { kind: "probe"; id: Probe["id"] }
  | { kind: "cluster" }
  | { kind: "far"; norad: number }
  | { kind: "moon"; id: MoonId };

type Rect = { x0: number; y0: number; x1: number; y1: number };

const PROBE_KIND: Record<string, Probe["kind"]> = Object.fromEntries(PROBES.map((p) => [p.id, p.kind]));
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

/**
 * Parti dell'interfaccia che stanno sopra la scena: il rettangolo libero è ciò che resta.
 * v32b: la scheda NON entra nell'inquadratura della vista d'insieme (scala fissa): aprirla non sposta né ridimensiona
 * la scena fra i due clic di un doppio clic. Il suo rettangolo serve solo a centrare il pianeta inquadrato, con un
 * passaggio animato che parte dopo la finestra del doppio clic.
 */
const BASE_OBS = [".et-dock", ".et-top", ".et-astrobar", ".et-def-cluster", ".et-def-toggle", ".et-lb-toggle", ".et-sheet.is-open", ".et-corner-pill"];
const CARD_OBS = [...BASE_OBS, ".et-sol-card"];
const ZERO: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
const sameRect = (a: Rect, b: Rect) => Math.abs(a.x0 - b.x0) < 1 && Math.abs(a.y0 - b.y0) < 1 && Math.abs(a.x1 - b.x1) < 1 && Math.abs(a.y1 - b.y1) < 1;
/** Comandi sovrapposti alla scena, dato il rettangolo a cui si ancorano (coordinate della scena). */
function ctlRects(anchor: Rect, low: boolean, nav: { w: number; h: number }, col: { w: number; h: number }): Rect[] {
  if (anchor.x1 - anchor.x0 < 2) return [];
  if (low) return col.w > 1 ? [{ x0: anchor.x0 + 8, y0: anchor.y0 + 4, x1: anchor.x0 + 8 + col.w, y1: anchor.y0 + 4 + col.h }] : [];
  return nav.w > 1 ? [{ x0: anchor.x1 - 8 - nav.w, y0: anchor.y0 + 8, x1: anchor.x1 - 8, y1: anchor.y0 + 8 + nav.h }] : [];
}

function measureFree(stage: HTMLElement, obstacles: string[] = BASE_OBS, extra: Rect[] = []): Rect {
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
  for (const e of extra) obs.push({ x0: e.x0 - pad, y0: e.y0 - pad, x1: e.x1 + pad, y1: e.y1 + pad });
  // Rettangolo libero più grande: si provano tutte le combinazioni di bordi dati dagli ostacoli (sono pochi).
  const xs = [...new Set([full.x0, full.x1, ...obs.flatMap((o) => [o.x0, o.x1]).filter((x) => x > full.x0 && x < full.x1)])].sort((a, b) => a - b);
  const ys = [...new Set([full.y0, full.y1, ...obs.flatMap((o) => [o.y0, o.y1]).filter((y) => y > full.y0 && y < full.y1)])].sort((a, b) => a - b);
  let best: Rect | null = null;
  let bestArea = -1;
  // v33 · soglie minime (evitano fessure laterali di pochi px su telefoni bassi 360x640/375x667 e 320x568).
  const minW = Math.min(120, Math.max(40, sr.width - 16));
  const minH = Math.min(72, Math.max(40, sr.height - 16));
  const squashMin = sr.height > 0 && sr.height <= 500 ? 0.3 : 0.64;
  const stripEst = sr.height <= 500 ? 0 : sr.height <= 700 ? 32 : 46;
  const score = (c: Rect) => {
    const { Rx, Ry } = fitRadii(c.x1 - c.x0, Math.max(24, c.y1 - c.y0 - stripEst), 10, squashMin);
    return Rx * Ry;
  };
  for (let i = 0; i < xs.length; i += 1)
    for (let j = i + 1; j < xs.length; j += 1) {
      if (xs[j] - xs[i] < minW) continue;
      for (let k = 0; k < ys.length; k += 1)
        for (let l = k + 1; l < ys.length; l += 1) {
          if (ys[l] - ys[k] < minH) continue;
          const c = { x0: xs[i], x1: xs[j], y0: ys[k], y1: ys[l] };
          if (obs.some((o) => o.x0 < c.x1 && o.x1 > c.x0 && o.y0 < c.y1 && o.y1 > c.y0)) continue;
          // a parità di dimensione del sistema vince il rettangolo più largo (scena centrata)
          const area = score(c) * 1e6 + (c.x1 - c.x0) * 10 + (c.y1 - c.y0);
          if (area > bestArea) {
            bestArea = area;
            best = c;
          }
        }
    }
  if (best) return best;
  // Fallback per schermi molto stretti o bassi (es. 320x568 o 360x640 con Astro + scheda):
  // fascia orizzontale piena strettamente fra gli ostacoli in alto (Astro/header) e quelli in basso (scheda/dock).
  let topY = 4;
  let botY = Math.max(80, sr.height - 4);
  for (const o of obs) {
    const cy = (o.y0 + o.y1) / 2;
    if (cy < sr.height * 0.5) topY = Math.max(topY, o.y1 - pad + 2);
    else botY = Math.min(botY, o.y0 + pad - 2);
  }
  if (botY - topY < 48) {
    const mid = Math.max(40, Math.min(sr.height - 40, (topY + botY) / 2));
    topY = Math.max(4, mid - 28);
    botY = Math.min(sr.height - 4, mid + 28);
  }
  return { x0: 4, y0: topY, x1: Math.max(44, sr.width - 4), y1: Math.max(topY + 48, botY) };
}


export function SolarView({ date, missions, dist, near, far, onEarthView, phase = "on", globe, onCover, onLeft, onDist }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** Rettangoli liberi: base (senza scheda, con i comandi) = scala e vista d'insieme; card = con la scheda aperta. */
  const [free, setFree] = useState<Rect>(ZERO);
  const [freeCard, setFreeCard] = useState<Rect>(ZERO);
  /** Ancore dei comandi: senza scheda e con la scheda (si usa la seconda solo dopo la finestra del doppio clic). */
  const [anchor0, setAnchor0] = useState<Rect>(ZERO);
  const [anchorC, setAnchorC] = useState<Rect>(ZERO);
  /** Didascalia sulle finestre basse: accanto alla barra Astro, fuori dalla scena. */
  const [capLowBox, setCapLowBox] = useState<{ left: number; top: number; w: number } | null>(null);
  const [strip, setStrip] = useState(46);
  const [zoomW, setZoomW] = useState(140);
  /** Comandi sovrapposti alla scena (pulsante Difendi, zoom): le etichette non ci passano sotto. */
  const [uiObs, setUiObs] = useState<LabelBox[]>([]);
  const [selRaw, setSel] = useState<Sel | null>(null);
  const [gl, setGl] = useState<"pending" | "on" | "off">("pending");
  /** Shader compilati e texture della Terra pronte (o tempo scaduto): solo allora parte la transizione. */
  const [glReady, setGlReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setGlReady(true), 2500);
    return () => window.clearTimeout(id);
  }, []);
  /** Camera (null = inquadratura intera automatica, segue l'area libera). */
  const [camRaw, setCam] = useState<Cam | null>(null);
  const [flatOrbits, setFlatOrbits] = useState(false);
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const flightRef = useRef<{ f: Flight; focus: FocusTarget | null; done?: () => void } | null>(null);
  const [flying, setFlying] = useState(false);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const autoOrbitRef = useRef(false);
  const stopAutoOrbit = useCallback(() => {
    if (autoOrbitRef.current) {
      autoOrbitRef.current = false;
      setAutoOrbit(false);
    }
  }, []);
  const [opaque, setOpaque] = useState(phase !== "enter");
  // fase effettiva: "enter" finché la camera non ha finito di allontanarsi dalla Terra
  const [live, setLive] = useState(phase !== "enter");
  const dragRef = useRef({ moved: false });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ d: number; mx: number; my: number } | null>(null);

  const layers = solarLayers(missions);
  // Una scelta che il filtro Missioni fa sparire non resta aperta.
  const sel: Sel | null = !selRaw
    ? null
    : selRaw.kind === "sun" || selRaw.kind === "planet" || selRaw.kind === "moon"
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
      const low = sr.height <= 500;
      const dims = (q: string) => {
        const el = stage.querySelector(q) as HTMLElement | null;
        if (!el || getComputedStyle(el).display === "none") return { w: 0, h: 0 };
        const b = el.getBoundingClientRect();
        return { w: b.width, h: b.height };
      };
      const nav = dims(".et-sol-nav");
      const col = dims(".et-sol-col");
      const a0 = measureFree(stage, BASE_OBS);
      const aC = measureFree(stage, CARD_OBS);
      const f = measureFree(stage, BASE_OBS, ctlRects(a0, low, nav, col));
      const fc = measureFree(stage, CARD_OBS, ctlRects(aC, low, nav, col));
      setAnchor0((o) => (sameRect(o, a0) ? o : a0));
      setAnchorC((o) => (sameRect(o, aC) ? o : aC));
      setFree((o) => (sameRect(o, f) ? o : f));
      setFreeCard((o) => (sameRect(o, fc) ? o : fc));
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
      // finestra bassa: la didascalia va a sinistra della barra Astro (spazio che la scena non usa)
      let cl: { left: number; top: number; w: number } | null = null;
      const ab = document.querySelector(".et-astrobar") as HTMLElement | null;
      if (low && ab) {
        const b = ab.getBoundingClientRect();
        const w = Math.round(b.left - sr.left - 20);
        if (w >= 120) cl = { left: 10, top: Math.round(b.top - sr.top + 4), w };
      }
      setCapLowBox((o) => (JSON.stringify(o) === JSON.stringify(cl) ? o : cl));
    };
    const measureUi = () => {
      const sr = stage.getBoundingClientRect();
      const boxes: LabelBox[] = [];
      for (const q of [".et-def-cluster", ".et-def-toggle", ".et-lb-toggle", ".et-sol-zoom", ".et-sol-nav", ".et-sol-col", ".et-sol-caption", ".et-sol-card", ".et-astrobar", ".et-top", ".et-dock", ".et-sheet.is-open"]) {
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
    for (const s of CARD_OBS) {
      const el = document.querySelector(s);
      if (el) ro.observe(el);
    }
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  });

  /* ---------------------------------------------------------------- scheda: niente salti fra due clic */
  const hasCard = !!sel;
  /** La scheda «conta» per inquadratura e comandi solo dopo la finestra del doppio clic (poi transizione animata). */
  const [cardOn, setCardOn] = useState(false);
  useEffect(() => {
    if (hasCard === cardOn) return;
    const id = window.setTimeout(() => setCardOn(hasCard), DBL_MS + 20);
    return () => window.clearTimeout(id);
  }, [hasCard, cardOn]);
  const [frameK, setFrameK] = useState(0);
  const frameKRef = useRef(0);
  frameKRef.current = frameK;
  useEffect(() => {
    const to = cardOn ? 1 : 0;
    const from = frameKRef.current;
    if (from === to) return;
    if (reducedMotion()) {
      setFrameK(to);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 380);
      const e = k * k * (3 - 2 * k);
      setFrameK(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [cardOn]);
  const anchor = cardOn && hasCard ? anchorC : anchor0;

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
  const whole: Cam = {
    tx: 0,
    ty: 0,
    tz: 0,
    dist: CAM_DIST,
    yaw: 0,
    pitch: pitchAuto,
    roll: 0,
    q: quatFromEuler(0, pitchAuto, 0),
    whole: 1,
    stage: 0,
  };
  const cam: Cam = camRaw ?? whole;

  /* ---------------------------------------------------------------- posizioni nel mondo (v37: 3D reali o appiattite) */
  const planetWorld = (id: PlanetId, d: Date = date, mode: SolarScale = dist, flatMode: boolean = flatOrbits) => {
    const s = helioState(PLANET_BY_ID[id].body, d);
    return helioToWorld(s, mode, flatMode);
  };
  const focusWorld = (id: FocusTarget, d: Date = date, mode: SolarScale = dist, flatMode: boolean = flatOrbits) =>
    id === "sun" ? { X: 0, Y: 0, Z: 0 } : planetWorld(id, d, mode, flatMode);
  const focusW = focus && !flying ? focusWorld(focus) : null;
  const pitch = cam.pitch;
  const yaw = cam.yaw;
  const D = cam.dist;
  const freeCx = free.x0 + fw / 2;
  const freeCy = free.y0 + fh / 2;
  // Area con la scheda aperta: centra il corpo inquadrato (non la vista d'insieme), con il passaggio animato frameK.
  const fwC = Math.max(0, freeCard.x1 - freeCard.x0);
  const fhC = Math.max(0, freeCard.y1 - freeCard.y0 - strip);
  const kC = fwC > 2 && fhC > 2 ? frameK * (1 - cam.whole) : 0;
  const view: View = {
    cx: lerp(lerp(freeCx + cam.whole * fit.dx, freeCard.x0 + fwC / 2, kC), size.w / 2, cam.stage),
    cy: lerp(lerp(freeCy + cam.whole * fit.dy, freeCard.y0 + fhC / 2, kC), size.h / 2, cam.stage),
    Rx: focal / D,
    Ry: Math.max(1e-9, (focal / D) * Math.sin((Math.max(5, Math.abs(pitch)) * Math.PI) / 180)),
    k: 1,
    panX: 0,
    panY: 0,
    yaw,
    pitch,
    roll: cam.roll,
    q: camQuat(cam),
    dist: D,
    tx: focusW?.X ?? cam.tx,
    ty: focusW?.Y ?? cam.ty ?? 0,
    tz: focusW?.Z ?? cam.tz,
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  const camRef = useRef(cam);
  camRef.current = { ...cam, tx: view.tx ?? 0, ty: view.ty ?? 0, tz: view.tz ?? 0, q: view.q };
  /** Proiezione 3D con fattore di prospettiva. */
  const proj = (lonDeg: number, f: number, latDeg = 0) => {
    const w = polarToWorld3(lonDeg, latDeg, f, flatOrbits);
    return project3(w.X, w.Y, w.Z, view);
  };
  /** Profondità vera davanti alla camera (project3 la limita a un minimo positivo). */
  const depthOf = (X: number, Y: number, Z: number) => {
    const { back } = viewBasis(view);
    return D - ((X - (view.tx ?? 0)) * back[0] + (Y - (view.ty ?? 0)) * back[1] + (Z - (view.tz ?? 0)) * back[2]);
  };
  /** Raggio in pixel di una sfera (unità f) al punto del mondo. */
  const pxRadius = (X: number, Y: number, Z: number, r: number) => {
    const q = project3(X, Y, Z, view);
    return (r * focal) / Math.max(1e-12, q.z);
  };

  /* ---------------------------------------------------------------- voli e smorzamento (v33) */
  const reduced = reducedMotion();
  const velRef = useRef<CamVel>(ZERO_VEL);
  const dampRafRef = useRef(0);
  const wheelPtRef = useRef<{ x: number; y: number } | null>(null);
  const lastDragRef = useRef<{ t: number; dx: number; dy: number; pan: boolean } | null>(null);
  const stopDamping = useCallback(() => {
    if (dampRafRef.current) {
      cancelAnimationFrame(dampRafRef.current);
      dampRafRef.current = 0;
    }
    velRef.current = ZERO_VEL;
    wheelPtRef.current = null;
  }, []);
  useEffect(() => () => stopDamping(), [stopDamping]);

  const fly = useCallback(
    (to: Cam, ms: number, nextFocus: FocusTarget | null, done?: () => void) => {
      stopDamping();
      stopAutoOrbit();
      const from = camRef.current;
      const dur = reduced ? 0 : ms === T_FLY ? cinematicFlightMs(from, to, false) : ms;
      flightRef.current = { f: makeFlight(from, to, dur, performance.now()), focus: nextFocus, done };
      setFocus(null);
      setFlying(true);
    },
    [reduced, stopDamping, stopAutoOrbit],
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
        if (fr.focus && !reduced) {
          autoOrbitRef.current = true;
          setAutoOrbit(true);
        }
        fr.done?.();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [flying, reduced]);

  // v34 · Leggera rotazione automatica attorno al corpo inquadrato quando è fermo (spenta con reduced-motion o al primo tocco).
  useEffect(() => {
    if (!autoOrbit || !focus || flying || reduced || phase === "leave") return;
    let raf = 0;
    let last = performance.now();
    const tick = () => {
      if (!autoOrbitRef.current) return;
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      const dYaw = autoOrbitDelta(dt, true, reduced);
      if (dYaw > 0) {
        const cur = camRef.current;
        const next = orbitCam(cur, dYaw, 0);
        camRef.current = next;
        setCam(next);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoOrbit, focus, flying, reduced, phase]);

  /**
   * Camera che inquadra un pianeta (con gli anelli): dal lato del Sole (emisfero illuminato, un po' di fase) e, per i
   * pianeti con anelli, ~28° sopra il piano degli anelli, così si vedono aperti.
   */
  const camFor = (id: FocusTarget, mode: SolarScale = dist): Cam => {
    const room = fwC > 2 && fhC > 2 ? Math.min(fwC, fhC) : Math.min(fw, fh);
    if (id === "sun") {
      const ext = bodyRadiusF(SUN.radiusKm, mode) * 1.18;
      const d = distForExtent(ext, focal, Math.max(120, room), 0.34);
      const ySun = camRef.current.yaw;
      return { tx: 0, ty: 0, tz: 0, dist: Math.max(bodyRadiusF(SUN.radiusKm, mode) * 1.55, d), yaw: ySun, pitch: 22, roll: 0, q: quatFromEuler(ySun, 22, 0), whole: 0, stage: 0 };
    }
    const w = planetWorld(id, date, mode);
    const b = BODIES[id];
    // solo gli anelli ben visibili (Saturno) allargano l'inquadratura: quelli tenui di Giove e Urano no (v32b)
    const ringR = b.rings.some((r) => r.opacity > 0.5) ? ringOuterRatio(b) : 1;
    const ext = bodyRadiusF(b.radiusKm, mode) * Math.max(1.15, ringR * 1.05);
    // il pianeta scelto apre la sua scheda: deve stare nell'area che resta libera con la scheda aperta
    const d = distForExtent(ext, focal, Math.max(120, room), 0.36);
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
    const pitchT = Math.min(82, Math.max(12, (Math.asin(by / bl) * 180) / Math.PI));
    return { tx: w.X, ty: w.Y, tz: w.Z, dist: d, yaw: yawT, pitch: pitchT, roll: 0, q: quatFromEuler(yawT, pitchT, 0), whole: 0, stage: 0 };
  };
  const flyTo = (id: FocusTarget) => fly(camFor(id), T_FLY, id);
  const camForMoon = (id: MoonId): Cam => {
    const m = MOON_BY_ID[id];
    const pw = planetWorld(m.parent, date, dist);
    const off = moonOffset(m, date.getTime(), dist, flatOrbits);
    const mx = pw.X + off[0];
    const my = pw.Y + off[1];
    const mz = pw.Z + off[2];
    const room = fwC > 2 && fhC > 2 ? Math.min(fwC, fhC) : Math.min(fw, fh);
    const ext = Math.max(bodyRadiusF(m.radiusKm, dist) * 3.5, Math.hypot(off[0], off[1], off[2]) * 0.42);
    const curD = camRef.current.dist;
    const targetD = Math.min(curD, distForExtent(ext, focal, Math.max(90, room), 0.36));
    const minMoonD = bodyRadiusF(m.radiusKm, dist) * 3.0;
    const qCur = camQuat(camRef.current);
    return { tx: mx, ty: my, tz: mz, dist: Math.max(minMoonD, targetD), yaw: camRef.current.yaw, pitch: camRef.current.pitch, roll: camRef.current.roll, q: qCur, whole: 0, stage: 0 };
  };
  const flyToMoon = (id: MoonId) => fly(camForMoon(id), Math.min(T_FLY, 950), null);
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
  const startSet = useRef(false);
  useLayoutEffect(() => {
    if (phase !== "enter" || entered.current || !ready) return;
    // camera subito sulla Terra del globo (la scena è ancora invisibile): nessuno stato intermedio «vista d'insieme»
    if (!startSet.current) {
      startSet.current = true;
      const st = globeCam(date);
      if (st) setCam(st);
    }
    // v32b: si aspetta la preparazione della scena 3D (shader e texture della Terra) senza bloccare la pagina:
    // il globo resta visibile e interattivo, poi la transizione parte e non si ferma a metà.
    if (gl === "pending" || (gl === "on" && !glReady)) return;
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
  }, [phase, ready, gl, glReady]);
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
      const w = focusWorld(focus);
      setCam({ ...camRaw, dist: camRaw.dist * k, tx: w.X, ty: w.Y, tz: w.Z });
    } else {
      setCam(null);
      setFocus(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist]);

  /* ---------------------------------------------------------------- zoom */
  const moonLimKm = sel?.kind === "moon" ? MOON_BY_ID[sel.id].radiusKm : undefined;
  const zoomLim = bodyZoomLimits(focus, dist, focus ? undefined : moonLimKm, { focalPx: focal, minSidePx: Math.min(size.w, size.h) });
  const dMin = zoomLim.min;
  const dMax = zoomLim.max;
  const dMinRef = useRef(dMin);
  dMinRef.current = dMin;
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const commitCam = (next: Cam) => {
    camRef.current = next;
    setCam(next);
  };
  /** Zoom attorno a un punto dello schermo (rotella, pizzico): la camera si avvicina; il punto sotto il dito resta lì. */
  const zoomAt = (sx: number, sy: number, factor: number) => {
    const next = applyZoomAt(camRef.current, viewRef.current, focal, sx, sy, factor, dMinRef.current, dMax, Boolean(focusRef.current));
    commitCam(next);
  };
  const panBy = (dx: number, dy: number) => {
    setFocus(null);
    focusRef.current = null;
    commitCam(applyPanBy(camRef.current, focal, dx, dy));
  };
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;
  const startDamping = () => {
    if (reduced || dampRafRef.current) return;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const cur = camRef.current;
      const vel = velRef.current;
      const { cam: next, vel: nextVel, active } = stepDamping(cur, vel, dt, {
        dMin: dMinRef.current,
        dMax,
        pitchMin: PITCH_MIN,
        pitchMax: PITCH_MAX,
        freeOrbit: true,
        lambda: 11,
      });
      velRef.current = nextVel;
      if (wheelPtRef.current && !focusRef.current && Math.abs(next.dist - cur.dist) > 1e-12) {
        const factor = cur.dist / next.dist;
        zoomAtRef.current(wheelPtRef.current.x, wheelPtRef.current.y, factor);
      } else {
        setCam(next);
      }
      if (active) {
        dampRafRef.current = requestAnimationFrame(tick);
      } else {
        dampRafRef.current = 0;
        wheelPtRef.current = null;
      }
    };
    dampRafRef.current = requestAnimationFrame(tick);
  };

  /* ---------------------------------------------------------------- oggetti sulla scena */
  const earth = helioState(Body.Earth, date);
  const mr = compact ? 0.78 : 1;
  const sun = proj(0, 0);
  const earthW = helioToWorld(earth, dist, flatOrbits);
  const earthXY = project3(earthW.X, earthW.Y, earthW.Z, view);

  type Mk = { id: string; x: number; y: number; r: number; label: string; prio: number; kind: "planet" | "mission"; selected: boolean; off?: boolean; dim?: boolean };
  const zoomFactor = whole.dist / Math.max(1e-6, cam.dist);
  const markers: Mk[] = [];
  const planetPos = new Map<string, { x: number; y: number; r: number; X: number; Y: number; Z: number; rPx: number; front: boolean }>();
  for (const p of PLANETS) {
    const s = helioState(p.body, date);
    const w = helioToWorld(s, dist, flatOrbits);
    const xy = project3(w.X, w.Y, w.Z, view);
    // Raggio visto: quello vero in scala (almeno 3-4,5 px, il puntino cliccabile anche in Scala reale 1:1).
    const rPx = pxRadius(w.X, w.Y, w.Z, bodyRadiusF(BODIES[p.id].radiusKm, dist));
    const front = depthOf(w.X, w.Y, w.Z) > D * 0.02 && rPx < 5000;
    const minDotR = (dist === "real" ? 4.5 : 3) * mr;
    const r = Math.max(minDotR, Math.min(rPx, 4000));
    planetPos.set(p.id, { x: xy.x, y: xy.y, r, X: w.X, Y: w.Y, Z: w.Z, rPx, front });
    const selected = sel?.kind === "planet" && sel.id === p.id;
    if (front) markers.push({ id: "p-" + p.id, x: xy.x, y: xy.y, r, label: p.name, prio: selected ? 130 : 60 - p.order, kind: "planet", selected });
  }

  // Sonde: da tabella Horizons (posizione eliocentrica 3D) o L1/L2 calcolati.
  const probeRows: { probe: Probe; x: number; y: number; off: boolean; distAu: number; rAu: number; source: string }[] = [];
  if (layers.probes) {
    for (const pr of PROBES.filter((p) => p.kind === "ephemeris")) {
      const st = probeState(pr.id, date);
      if (!st) continue;
      const dr = drawRadius(st.rAu, dist);
      const pw = polarToWorld3(st.lonDeg, st.latDeg, dr.f, flatOrbits);
      const xy = project3(pw.X, pw.Y, pw.Z, view);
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
    if (showSecondaryLabel("probe", zoomFactor, selected, compact)) markers.push({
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
    if (showSecondaryLabel("cluster", zoomFactor, selected, compact)) markers.push({ id: "m-cluster", x: clusterXY.x, y: clusterXY.y, r: 5, label: "Orbita terrestre", prio: selected ? 100 : 40, kind: "mission", selected });
  }
  const farRows: { sat: FarSat; x: number; y: number }[] = [];
  if (layers.farSats) {
    far.slice(0, 8).forEach((sat, i) => {
      const a = (Math.PI * (200 + 35 * i)) / 180;
      const rr = Math.max((16 + 3 * Math.floor(i / 8)) * mr, earthR + 14);
      const xy = { x: earthXY.x + Math.cos(a) * rr, y: earthXY.y + Math.sin(a) * rr * 0.9 };
      farRows.push({ sat, ...xy });
      const selected = sel?.kind === "far" && sel.norad === sat.norad;
      if (showSecondaryLabel("far", zoomFactor, selected, compact)) markers.push({ id: "m-far-" + sat.norad, x: xy.x, y: xy.y, r: 4.5, label: sat.name, prio: selected ? 100 : 25, kind: "mission", selected });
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
  const sunFront = depthOf(0, 0, 0) > D * 0.02 && sunPx < 5000;
  const sunR = Math.max(compact ? 7 : 9, Math.min(sunPx, 4000));
  const selSun = sel?.kind === "sun";
  if (sunFront) items.push({ id: "sun", x: sun.x, y: sun.y, r: Math.min(sunR * 1.35, 400), w: cw(4, true) + 4, h: fs + 5, prio: selSun ? 135 : 70 });
  // Tratti delle orbite e della fascia, proiettati: le etichette li evitano.
  const lines: { x: number; y: number }[][] = flying ? [] : paths.map((path) => path.map((q) => proj(q.lonDeg, scaleRadius(q.rAu, dist), q.latDeg)));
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
    stopDamping();
    stopAutoOrbit();
    lastDragRef.current = null;
    if (flying && phase === "on") {
      flightRef.current = null;
      setFlying(false);
    }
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
      const isPan = e.shiftKey || (e.buttons & 6) !== 0;
      lastDragRef.current = { t: performance.now(), dx, dy, pan: isPan };
      // trascinare ruota la camera attorno al punto inquadrato; con Maiusc o tasto destro/centrale si sposta la vista
      if (isPan) panBy(dx, dy);
      else commitCam(orbitCam(camRef.current, -dx * 0.35, dy * 0.3));
    } else if (pointers.current.size === 2 && gesture.current && sr) {
      pointers.current.set(e.pointerId, cur);
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (gesture.current.d > 0 && d > 0) {
        dragRef.current.moved = true;
        // v33b · Due dita: pizzico (zoom) + spostamento (pan) applicati in modo atomico sullo stesso stato camera.
        const factor = d / gesture.current.d;
        const mdx = mx - gesture.current.mx;
        const mdy = my - gesture.current.my;
        let next = camRef.current;
        let locked = Boolean(focusRef.current);
        if (Math.abs(factor - 1) > 0.002) {
          next = applyZoomAt(next, viewRef.current, focal, mx - sr.left, my - sr.top, factor, dMinRef.current, dMax, locked);
        }
        if (Math.hypot(mdx, mdy) > 0.5 && (!locked || Math.hypot(mdx, mdy) > 3)) {
          if (locked) {
            setFocus(null);
            focusRef.current = null;
            locked = false;
          }
          next = applyPanBy(next, focal, mdx, mdy);
        }
        commitCam(next);
        gesture.current = { d, mx, my };
      }
    }
  };
  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    if (wasSingle && dragRef.current.moved && lastDragRef.current && !reduced && !busy) {
      const ld = lastDragRef.current;
      if (performance.now() - ld.t < 75 && Math.hypot(ld.dx, ld.dy) > 1.5) {
        if (ld.pan) {
          const c = camRef.current;
          const { right, up } = camBasis(c);
          const s = (c.dist / focal) * 28;
          velRef.current = {
            ...velRef.current,
            dTx: -(right[0] * ld.dx - up[0] * ld.dy) * s,
            dTy: -(right[1] * ld.dx - up[1] * ld.dy) * s,
            dTz: -(right[2] * ld.dx - up[2] * ld.dy) * s,
          };
          startDamping();
        } else {
          velRef.current = {
            ...velRef.current,
            dYaw: Math.max(-240, Math.min(240, -ld.dx * 9)),
            dPitch: Math.max(-160, Math.min(160, ld.dy * 7.5)),
          };
          startDamping();
        }
      }
    }
    lastDragRef.current = null;
    window.setTimeout(() => {
      if (pointers.current.size === 0) dragRef.current.moved = false;
    }, 0);
  };
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const sr = stageRef.current?.getBoundingClientRect();
    if (!sr || phase === "leave" || !opaque) return;
    stopAutoOrbit();
    if (flying && phase === "on") {
      flightRef.current = null;
      setFlying(false);
    }
    const sx = e.clientX - sr.left;
    const sy = e.clientY - sr.top;
    const raw = e.deltaMode === 1 ? e.deltaY * 24 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
    const step = Math.max(-180, Math.min(180, raw));
    if (reduced) {
      zoomAt(sx, sy, Math.exp(-step * 0.0018));
      return;
    }
    wheelPtRef.current = { x: sx, y: sy };
    velRef.current = {
      ...velRef.current,
      dLogDist: Math.max(-9, Math.min(9, velRef.current.dLogDist + step * 0.022)),
    };
    startDamping();
  };
  const zoomCentre = (f: number) => {
    if (busy) return;
    stopAutoOrbit();
    zoomAt(viewRef.current.cx, viewRef.current.cy, f);
  };

  /* ---------------------------------------------------------------- clic, doppio clic e hit test (v33) */
  // Zone sensibili in coordinate di schermo: Sole, pianeti e lune 3D prima delle missioni, etichette cliccabili.
  const moonsScreenRef = useRef<MoonScreen[]>([]);
  const hitBodies: HitBody[] = [];
  if (sunFront) hitBodies.push({ key: "sun", kind: "sun", x: sun.x, y: sun.y, r: Math.min(sunR, 4000) });
  for (const p of PLANETS) {
    const q = planetPos.get(p.id)!;
    if (q.front) hitBodies.push({ key: p.id, kind: "planet", x: q.x, y: q.y, r: Math.min(q.r, 4000) });
  }
  const glMoons = new Map(moonsScreenRef.current.map((m) => [m.id, m]));
  for (const m of MOONS) {
    const gm = glMoons.get(m.id);
    if (gm && gm.show && gm.rPx >= 1) {
      hitBodies.push({ key: m.id, kind: "moon", x: gm.x, y: gm.y, r: Math.max(4, Math.min(gm.rPx, 4000)) });
      continue;
    }
    const pq = planetPos.get(m.parent);
    if (!pq || !pq.front) continue;
    const off = moonOffset(m, date.getTime(), dist, flatOrbits);
    const mx = pq.X + off[0], my = pq.Y + off[1], mz = pq.Z + off[2];
    if (depthOf(mx, my, mz) <= D * 0.02) continue;
    const mp = project3(mx, my, mz, view);
    const mrPx = pxRadius(mx, my, mz, bodyRadiusF(m.radiusKm, dist));
    const sep = Math.hypot(mp.x - pq.x, mp.y - pq.y);
    if (mrPx >= 1.2 || (m.id === "luna" && sep >= pq.r + 8)) {
      hitBodies.push({ key: m.id, kind: "moon", x: mp.x, y: mp.y, r: Math.max(4, Math.min(mrPx, 4000)) });
    }
  }
  for (const row of probeRows) hitBodies.push({ key: row.probe.id, kind: "probe", x: row.x, y: row.y, r: 5 });
  if (layers.earthCluster) hitBodies.push({ key: "cluster", kind: "cluster", x: clusterXY.x, y: clusterXY.y, r: 5 });
  for (const row of farRows) hitBodies.push({ key: String(row.sat.norad), kind: "far", x: row.x, y: row.y, r: 4.5 });
  const hitLabels: HitLabel[] = [];
  for (const [id, b] of placed) {
    let kind: HitKind | null = null;
    let key = "";
    if (id === "sun") [kind, key] = ["sun", "sun"];
    else if (id.startsWith("p-")) [kind, key] = ["planet", id.slice(2)];
    else if (id === "m-cluster") [kind, key] = ["cluster", "cluster"];
    else if (id.startsWith("m-far-")) [kind, key] = ["far", id.slice(6)];
    else if (id.startsWith("m-")) [kind, key] = ["probe", id.slice(2)];
    if (kind) hitLabels.push({ key, kind, x: b.x, y: b.y, w: b.w, h: b.h });
  }
  const targetOf = (kind: HitKind, key: string): Sel =>
    kind === "sun"
      ? { kind: "sun" }
      : kind === "planet"
        ? { kind: "planet", id: key as PlanetId }
        : kind === "moon"
          ? { kind: "moon", id: key as MoonId }
          : kind === "probe"
            ? { kind: "probe", id: key as Probe["id"] }
            : kind === "cluster"
              ? { kind: "cluster" }
              : { kind: "far", norad: Number(key) };
  const coarse = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const hitOpts = { minPlanetR: coarse || compact ? 22 : 16, minMoonR: coarse || compact ? 16 : 13, probeR: coarse ? 12 : 10, labelPad: coarse || compact ? 5 : 4 };
  const sameSel = (a: Sel | null, b: Sel | null) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

  // Il volo dopo un clic singolo parte alla fine della finestra del doppio clic: fra i due clic la scena è ferma.
  const flyTimer = useRef(0);
  const pendingFly = useRef<FocusTarget | null>(null);
  const flyToRef = useRef(flyTo);
  flyToRef.current = flyTo;
  const cancelFly = () => {
    window.clearTimeout(flyTimer.current);
    pendingFly.current = null;
  };
  const scheduleFly = (id: FocusTarget, ms: number) => {
    cancelFly();
    pendingFly.current = id;
    flyTimer.current = window.setTimeout(() => {
      pendingFly.current = null;
      flyToRef.current(id);
    }, ms);
  };
  useEffect(() => () => window.clearTimeout(flyTimer.current), []);
  const lastClick = useRef<{ t: number; x: number; y: number; target: Sel | null } | null>(null);

  /** Sceglie un oggetto (scheda) e, se è un pianeta o il Sole, ci vola dopo «delay» ms. */
  const choose = (s: Sel, delay: number) => {
    setSel(s);
    if (s.kind === "planet" && (focus !== s.id || flying)) scheduleFly(s.id, delay);
    else if (s.kind === "sun" && (focus !== "sun" || flying)) scheduleFly("sun", delay);
    else if (s.kind === "moon") {
      cancelFly();
      flyToMoon(s.id);
    }
  };
  /**
   * Un solo gestore per clic e tocchi: il bersaglio si calcola dalle coordinate (pickTarget). Un evento sintetico
   * senza coordinate (tastiera, script) usa l'elemento [data-hit] su cui è stato inviato.
   */
  const onSceneClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current.moved || phase === "leave") return;
    const sr = stageRef.current?.getBoundingClientRect();
    if (!sr) return;
    const x = e.clientX - sr.left;
    const y = e.clientY - sr.top;
    const trusted = e.nativeEvent.isTrusted && (e.clientX !== 0 || e.clientY !== 0);
    let target: Sel | null = null;
    if (trusted) {
      const liveBodies: HitBody[] = hitBodies.filter((b) => b.kind !== "moon");
      const seenMoons = new Set<string>();
      for (const gm of moonsScreenRef.current) {
        if (gm.show && gm.rPx >= 0.8) {
          liveBodies.push({ key: gm.id, kind: "moon", x: gm.x, y: gm.y, r: Math.max(5, Math.min(gm.rPx, 4000)) });
          seenMoons.add(gm.id);
        }
      }
      for (const b of hitBodies) {
        if (b.kind === "moon" && !seenMoons.has(b.key)) liveBodies.push(b);
      }
      const h = pickTarget(x, y, liveBodies, hitLabels, hitOpts);
      target = h ? targetOf(h.kind, h.key) : null;
    } else {
      const own = (e.target as Element).closest?.("[data-hit]")?.getAttribute("data-hit") ?? "";
      const m = /^(planet|moon|probe|far)-(.+)$/.exec(own);
      target = own === "sun" ? { kind: "sun" } : own === "cluster" ? { kind: "cluster" } : m ? targetOf(m[1] as HitKind, m[2]) : null;
    }
    const now = performance.now();
    const prev = lastClick.current;
    const dbl = trusted ? isDoubleClick(prev, now, x, y) : !!prev && now - prev.t < DBL_MS && sameSel(prev.target, target);
    if (dbl && prev) {
      // Doppio clic: vale il bersaglio del PRIMO clic (la scena non si è mossa); nel vuoto, il pianeta più vicino.
      lastClick.current = null;
      let t = prev.target ?? target;
      if (!t) {
        const n = nearestHit(x, y, hitBodies);
        if (n) t = n === "sun" ? { kind: "sun" } : { kind: "planet", id: n as PlanetId };
      }
      if (!t) return;
      setSel(t);
      if (t.kind === "planet") {
        cancelFly();
        if (focus !== t.id || flying) flyTo(t.id);
      } else if (t.kind === "sun") {
        cancelFly();
        if (focus !== "sun" || flying) flyTo("sun");
      }
      return;
    }
    lastClick.current = { t: now, x, y, target };
    if (!target) {
      cancelFly();
      setSel(null);
      return;
    }
    const focusMatch = (target.kind === "planet" && focus === target.id && !flying) || (target.kind === "sun" && focus === "sun" && !flying);
    if (sameSel(sel, target) && ((target.kind !== "planet" && target.kind !== "sun") || focusMatch)) {
      cancelFly();
      setSel(null);
      return;
    }
    choose(target, DBL_MS);
  };
  const keySelect = (s: Sel) => (e: RKeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(s, 30);
    }
  };
  /** Elenco dei pianeti (scelta semplice anche quando i puntini sono vicini). */
  const [listOpen, setListOpen] = useState(false);
  /** «Curiosità» aperte di default solo dove c'è spazio (desktop alto): così «Inquadra» e i crediti restano visibili. */
  const [curOpen, setCurOpen] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(min-width: 960px) and (min-height: 760px)").matches);
  const colRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!listOpen) return;
    const close = (ev: PointerEvent) => {
      const t = ev.target as Element | null;
      if (t?.closest?.(".et-sol-list, [data-testid=sol-planets]")) return;
      setListOpen(false);
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setListOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", esc);
    };
  }, [listOpen]);
  const pickFromList = (id: FocusTarget) => {
    setListOpen(false);
    lastClick.current = null;
    choose(id === "sun" ? { kind: "sun" } : { kind: "planet", id }, 30);
  };
  const stepBody = (dir: -1 | 1) => {
    const cur: FocusTarget = sel?.kind === "sun" ? "sun" : sel?.kind === "planet" ? sel.id : focus ?? "sun";
    const next = stepSolarBody(cur, dir);
    pickFromList(next);
  };
  const stepBodyRef = useRef(stepBody);
  stepBodyRef.current = stepBody;
  useEffect(() => {
    if (!sel || (sel.kind !== "sun" && sel.kind !== "planet")) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
      if (ev.key === "ArrowRight") {
        ev.preventDefault();
        stepBodyRef.current(1);
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        stepBodyRef.current(-1);
      } else if (ev.key === "Escape") {
        setSel(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel]);

  // Inquadra: vola sull'oggetto scelto.
  const frame = (target: Sel | null = sel) => {
    if (!target) return;
    if (target.kind === "sun") return flyTo("sun");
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
  const orbitD = (path: { lonDeg: number; latDeg?: number; rAu: number }[]) =>
    path
      .map((q, i) => {
        const xy = proj(q.lonDeg, scaleRadius(q.rAu, dist), q.latDeg ?? 0);
        return (i === 0 ? "M" : "L") + xy.x.toFixed(1) + " " + xy.y.toFixed(1);
      })
      .join("");
  const beltPts = Array.from({ length: 73 }, (_, i) => ({ lonDeg: i * 5, rAu: 2.7 }));
  const beltWidth = Math.max(4, Math.min(60, Math.abs(scaleRadius(3.2, dist) - scaleRadius(2.2, dist)) * view.k * view.Ry * 0.9));

  /* ---------------------------------------------------------------- scena 3D (three.js) */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moonLayer = useRef<HTMLDivElement>(null);
  const flyingRef = useRef(false);
  /** Etichette già piazzate e comandi: le etichette delle lune non ci finiscono sopra. */
  const moonObs = useRef<LabelBox[]>([]);
  flyingRef.current = flying || phase === "leave" || !opaque;
  const onMoons = useCallback((list: MoonScreen[]) => {
    moonsScreenRef.current = list;
    const layer = moonLayer.current;
    if (!layer) return;
    const taken: { x: number; y: number; w: number }[] = [];
    for (const m of list) {
      const el = layer.querySelector('[data-moon="' + m.id + '"]') as HTMLElement | null;
      if (!el) continue;
      let show = m.show && !flyingRef.current;
      const w = el.offsetWidth || 60;
      const lw = layer.clientWidth || 1e9;
      // a destra della luna; se esce dalla scena, a sinistra (le etichette restano dentro)
      let lx = m.x + Math.max(4, m.rPx) + 4;
      if (lx + w > lw - 4) lx = m.x - Math.max(4, m.rPx) - 4 - w;
      const ly = m.y - 9;
      if (lx < 4 || lx + w > lw - 4 || ly < 2 || ly + 18 > layer.clientHeight) show = false;
      if (show && taken.some((t) => Math.abs(t.y - m.y) < 16 && Math.abs(t.x - m.x) < (t.w + w) / 2 + 6)) show = false;
      if (show && moonObs.current.some((b) => lx < b.x + b.w && lx + w > b.x && ly < b.y + b.h && ly + 18 > b.y)) show = false;
      if (show) taken.push({ x: m.x, y: m.y, w });
      el.style.display = show ? "" : "none";
      if (show) el.style.transform = "translate(" + Math.round(lx) + "px," + Math.round(ly) + "px)";
      el.dataset.x = String(Math.round(m.x));
      el.dataset.y = String(Math.round(m.y));
    }
  }, []);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    try {
      const light0 = !!window.matchMedia?.("(pointer: coarse)").matches || Math.min(c.clientWidth, c.clientHeight) < 600;
      const g = new SolarGL(c, { light: light0 });
      glRef.current = g;
      g.onMoons = onMoons;
      setGl("on");
      g.prepare().then(() => {
        if (glRef.current === g) setGlReady(true);
      });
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
    // prima della preparazione la scena è invisibile: niente disegni (compilerebbero gli shader in modo sincrono)
    if (!glReady && phase === "enter" && !entered.current) return;
    glRef.current.draw({
      w: Math.round(size.w),
      h: Math.round(size.h),
      view,
      mode: dist,
      dateMs: date.getTime(),
      planets: PLANETS.map((p) => {
        const q = planetPos.get(p.id)!;
        return { id: p.id, X: q.X, Y: q.Y, Z: q.Z, selected: selPlanet?.id === p.id };
      }),
      orbits: PLANETS.map((p, i) => ({
        id: p.id,
        earth: p.id === "terra",
        selected: selPlanet?.id === p.id,
        pts: paths[i].slice(0, -1).map((q) => polarToWorld3(q.lonDeg, q.latDeg, scaleRadius(q.rAu, dist), flatOrbits)),
      })),
      flat: flatOrbits,
      belt: { r0: scaleRadius(2.2, dist), r1: scaleRadius(3.2, dist) },
      geoKey: dist + "|" + (flatOrbits ? "flat" : "3d") + "|" + dayKey,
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
      flying: () => !!flightRef.current || pendingFly.current !== null,
      cardOn: () => cardOn,
      frameK: () => frameK,
      bodies: () => hitBodies.map((b) => ({ ...b })),
      focus: () => focus,
      stats: () => glRef.current?.stats() ?? null,
      planet: (id: PlanetId) => planetPos.get(id) ?? null,
      flat: () => flatOrbits,
      basis: () => viewBasis(viewRef.current),
    };
  });

  const selPole = selPlanet && selXY && selXY.front ? poleWorld(BODIES[selPlanet.id]) : null;
  let axis: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (selPole && selXY && selXY.r < 140) {
    const rr = bodyRadiusF(BODIES[selPlanet!.id].radiusKm, dist);
    const q = project3(selXY.X + selPole[0] * rr, selXY.Y + selPole[1] * rr, selXY.Z + selPole[2] * rr, view);
    let vx = q.x - selXY.x, vy = q.y - selXY.y;
    const l = Math.hypot(vx, vy);
    if (l < 1e-6) { vx = 0; vy = -1; } else { vx /= l; vy /= l; }
    const L = selXY.r + 13;
    axis = { x1: selXY.x - vx * L, y1: selXY.y - vy * L, x2: selXY.x + vx * L, y2: selXY.y + vy * L };
  }
  // Didascalia: da sinistra fino ai pulsanti di zoom; se lo spazio è troppo stretto (Pannello aperto) si nasconde.
  const safeX0 = Math.max(4, Math.min(Math.max(4, size.w - 44), anchor.x0));
  const safeX1 = Math.max(safeX0 + 40, Math.min(size.w - 4, anchor.x1));
  const safeY0 = Math.max(4, Math.min(Math.max(4, size.h - 44), anchor.y0));
  const safeY1 = Math.max(safeY0 + 40, Math.min(size.h - 4, anchor.y1));
  const capLeft = Math.max(12, safeX0 + 12);
  const capRoom = Math.round(safeX1 - 8 - zoomW - 12 - capLeft);
  const caption =
    dist === "log"
      ? flatOrbits
        ? "Distanze non in scala · orbite appiattite"
        : "Distanze non in scala · orbite 3D reali"
      : flatOrbits
        ? "Scala reale 1:1 · orbite appiattite"
        : "Scala reale 1:1 · orbite 3D reali";
  const low = size.h > 0 && size.h <= 500;

  /** Comandi a icona (finestre basse e telefono verticale). */
  const iconBtns = (
    <>
      <button type="button" className="et-sol-zbtn" aria-label="Vista d'insieme: inquadra tutto il Sistema solare" title="Vista d'insieme" onClick={() => !busy && flyWhole()} disabled={busy} data-testid="sol-whole">
        <Scan aria-hidden="true" />
      </button>
      <button type="button" className="et-sol-zbtn" aria-label="Torna alla Terra" title="Torna alla Terra" onClick={() => !busy && onEarthView()} disabled={phase === "leave"} data-testid="sol-earth">
        <Globe2 aria-hidden="true" />
      </button>
      <button
        type="button"
        className={listOpen ? "et-sol-zbtn is-on" : "et-sol-zbtn"}
        aria-label="Pianeti"
        title="Pianeti"
        aria-expanded={listOpen}
        onClick={() => setListOpen((o) => !o)}
        data-testid="sol-planets"
      >
        <Orbit aria-hidden="true" />
      </button>
      <button
        type="button"
        className={dist === "real" ? "et-sol-zbtn et-sol-real1 is-on" : "et-sol-zbtn et-sol-real1"}
        aria-pressed={dist === "real"}
        aria-label="Scala reale"
        title={dist === "real" ? "Scala reale 1:1: distanze e dimensioni vere" : "Scala reale 1:1 (ora: distanze compresse, dimensioni in scala)"}
        onClick={() => onDist?.(dist === "real" ? "log" : "real")}
        data-testid="sol-real"
      >
        1:1
      </button>
      <button
        type="button"
        className={flatOrbits ? "et-sol-zbtn et-sol-real1 is-on" : "et-sol-zbtn et-sol-real1"}
        aria-pressed={flatOrbits}
        aria-label="Appiattito"
        title={flatOrbits ? "Orbite appiattite sul piano eclittico (clicca per inclinazioni 3D reali)" : "Appiattito: proietta le orbite sul piano eclittico (ora: 3D reali)"}
        onClick={() => setFlatOrbits((v) => !v)}
        data-testid="sol-flat"
      >
        2D
      </button>
      <button type="button" className="et-sol-zbtn" aria-label="Avvicina" onClick={() => zoomCentre(1.4)}>
        <Plus />
      </button>
      <button type="button" className="et-sol-zbtn" aria-label="Allontana" onClick={() => zoomCentre(1 / 1.4)}>
        <Minus />
      </button>
    </>
  );

  const probeSel = sel?.kind === "probe" ? probeRows.find((r) => r.probe.id === sel.id) : undefined;
  const farSel = sel?.kind === "far" ? far.find((f) => f.norad === sel.norad) : undefined;
  const moonSel = sel?.kind === "moon" ? MOON_BY_ID[sel.id] : undefined;

  return (
    <div
      className={(gl === "on" ? "et-solar is-gl" : "et-solar") + (opaque ? " is-opaque" : " is-fading") + (flying ? " is-flying" : "")}
      ref={stageRef}
      style={{ opacity: opaque ? 1 : 0, transition: reduced ? "none" : "opacity " + T_FADE + "ms ease" }}
      data-scale={dist}
      data-flat={flatOrbits ? "1" : "0"}
      data-missions={missions}
      data-gl={gl}
      data-auto-orbit={autoOrbit ? "1" : "0"}
      data-cam-yaw={cam.yaw.toFixed(2)}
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
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
        onClick={onSceneClick}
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
        {sunFront ? <circle className="et-sol-glow" cx={sun.x} cy={sun.y} r={Math.min(sunR * 3.2, 4000)} fill="url(#et-sol-glow)" /> : null}
        {sunFront ? (
          <g data-sun="true" data-rpx={sunPx.toFixed(2)}>
            <circle className="et-sol-body" cx={sun.x} cy={sun.y} r={Math.min(sunR, 4000)} fill="#ffc857" />
            {selSun && sunR < 140 && sunR < 32 ? <circle cx={sun.x} cy={sun.y} r={sunR + 5} className="et-sol-selring" /> : null}
          </g>
        ) : null}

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
            className={"et-sol-plabel" + (selSun ? " is-sel" : "")}
            x={placed.get("sun")!.x + 2}
            y={placed.get("sun")!.y + placed.get("sun")!.h - 4}
            fontSize={fs}
            data-label="sun"
            data-x={placed.get("sun")!.x}
            data-y={placed.get("sun")!.y}
            data-w={placed.get("sun")!.w}
            data-h={placed.get("sun")!.h}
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

        {/* Zone sensibili per tastiera e lettori di schermo: il clic lo risolve onSceneClick (pickTarget). */}
        {sunFront ? (
          <g
            className="et-sol-hit"
            role="button"
            tabIndex={0}
            aria-label="Sole, stella"
            aria-pressed={selSun}
            data-hit="sun"
            onKeyDown={keySelect({ kind: "sun" })}
          >
            <circle cx={sun.x} cy={sun.y} r={Math.min(Math.max(sunR + 8, 18), 2000)} />
          </g>
        ) : null}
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
            onClick={() => choose({ kind: "moon", id: m.id }, 0)}
          >
            {m.name}
          </button>
        ))}
      </div>

      {low ? (
        // Finestra bassa (telefono in orizzontale): tutti i comandi in una colonna compatta a sinistra, fuori dalla scena
        // (la colonna è un ostacolo per l'inquadratura: nessun pianeta ci finisce sotto).
        <div
          className="et-sol-col"
          ref={colRef}
          style={{ left: Math.max(8, safeX0 + 8), top: Math.max(52, safeY0 + 4), maxHeight: Math.max(120, safeY1 - Math.max(52, safeY0 + 4) - 24) }}
          data-testid="sol-controls"
        >
          {iconBtns}
        </div>
      ) : compact ? (
        // Telefono verticale: una sola fascia in basso con i comandi a icona (niente riga in alto: la scena resta grande).
        <>
          <div
            className="et-sol-caption is-compact"
            style={{ left: capLeft, top: Math.max(8, safeY1 - strip + 4), height: Math.max(20, strip - 8), maxWidth: capRoom, display: capRoom < 80 ? "none" : undefined }}
            data-testid="sol-caption"
          >
            {caption}
          </div>
          <div className="et-sol-zoom is-icons" style={{ right: Math.max(8, Math.min(Math.max(8, size.w - 40), size.w - safeX1 + 8)), top: Math.max(8, safeY1 - strip + 4) }} data-testid="sol-controls">
            {iconBtns}
          </div>
        </>
      ) : (
        <>
          <div className="et-sol-nav" style={{ top: Math.max(8, safeY0 + 8), right: Math.max(8, size.w - safeX1 + 8) }} data-testid="sol-controls">
            <button type="button" className="et-text-btn" onClick={() => !busy && flyWhole()} disabled={busy} data-testid="sol-whole">
              <Scan aria-hidden="true" /> Vista d'insieme
            </button>
            <button type="button" className="et-text-btn" onClick={() => !busy && onEarthView()} disabled={phase === "leave"} data-testid="sol-earth">
              <Globe2 aria-hidden="true" /> Torna alla Terra
            </button>
            <button
              type="button"
              className={listOpen ? "et-text-btn is-on" : "et-text-btn"}
              aria-expanded={listOpen}
              onClick={() => setListOpen((o) => !o)}
              data-testid="sol-planets"
            >
              <Orbit aria-hidden="true" /> Pianeti
            </button>
          </div>
          <div
            className="et-sol-caption"
            style={{ left: capLeft, top: Math.max(8, safeY1 - strip + 8), height: Math.max(20, strip - 12), maxWidth: capRoom, display: capRoom < 110 ? "none" : undefined }}
            data-testid="sol-caption"
          >
            {caption}
          </div>
          <div className="et-sol-zoom" style={{ right: Math.max(8, size.w - safeX1 + 8), top: Math.max(8, safeY1 - strip + 4) }}>
            <button
              type="button"
              className={flatOrbits ? "et-sol-zbtn et-sol-real is-on" : "et-sol-zbtn et-sol-real"}
              aria-pressed={flatOrbits}
              title={flatOrbits ? "Orbite appiattite sul piano eclittico (clicca per inclinazioni 3D reali)" : "Appiattisci le orbite sul piano eclittico (ora: inclinazioni 3D reali)"}
              onClick={() => setFlatOrbits((v) => !v)}
              data-testid="sol-flat"
            >
              Appiattito
            </button>
            <button
              type="button"
              className={dist === "real" ? "et-sol-zbtn et-sol-real is-on" : "et-sol-zbtn et-sol-real"}
              aria-pressed={dist === "real"}
              title={dist === "real" ? "Scala reale 1:1: distanze e dimensioni vere" : "Distanze compresse, dimensioni in scala"}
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
        </>
      )}
      {low ? (
        <div
          className="et-sol-caption is-low"
          data-testid="sol-caption-low"
          style={
            capLowBox
              ? { left: capLowBox.left, top: capLowBox.top, maxWidth: capLowBox.w }
              : { left: anchor.x0 + 60, top: anchor.y0 + 4, maxWidth: Math.max(120, size.w - anchor.x0 - 60 - 220) }
          }
        >
          {dist === "log" ? (flatOrbits ? "Non in scala · appiattito" : "Non in scala · 3D reali") : flatOrbits ? "Scala reale 1:1 · appiattito" : "Scala reale 1:1 · 3D reali"}
        </div>
      ) : null}
      {listOpen ? (
        <div
          className="et-sol-list"
          role="menu"
          aria-label="Pianeti"
          data-testid="sol-list"
          style={
            low
              ? { left: Math.max(8, safeX0 + 8 + (colRef.current?.offsetWidth ?? 80) + 8), top: Math.max(8, safeY0 + 4), maxHeight: Math.max(140, size.h - 16) }
              : compact
                ? { right: Math.max(8, size.w - safeX1 + 8), bottom: Math.max(8, size.h - (safeY1 - strip) + 4), maxHeight: Math.max(160, size.h - 24) }
                : { right: Math.max(8, size.w - safeX1 + 8), top: Math.max(8, safeY0 + 8 + 44), maxHeight: Math.max(160, size.h - 24) }
          }
        >
          <button
            type="button"
            role="menuitem"
            className={"is-sun" + (selSun ? " is-sel" : "")}
            onClick={() => pickFromList("sun")}
            data-testid="sol-pick-sun"
          >
            <i className="et-sol-dot" style={{ background: SUN_INFO.color }} />
            {SUN_INFO.name}
          </button>
          {PLANETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="menuitem"
              className={selPlanet?.id === p.id ? "is-sel" : undefined}
              onClick={() => pickFromList(p.id)}
              data-testid={"sol-pick-" + p.id}
            >
              <i className="et-sol-dot" style={{ background: p.color }} />
              {p.name}
            </button>
          ))}
        </div>
      ) : null}

      {selSun ? <SunCard date={date} curOpen={curOpen} onCur={setCurOpen} onClose={() => setSel(null)} onFrame={() => frame()} onPrev={() => stepBody(-1)} onNext={() => stepBody(1)} orderPos={solarOrderPos("sun")} /> : null}
      {selPlanet ? <PlanetCard planet={selPlanet} date={date} curOpen={curOpen} onCur={setCurOpen} onClose={() => setSel(null)} onFrame={() => frame()} onPrev={() => stepBody(-1)} onNext={() => stepBody(1)} orderPos={solarOrderPos(selPlanet.id)} /> : null}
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

function useCardSwipe(onPrev?: () => void, onNext?: () => void) {
  const startRef = useRef<{ x: number; y: number; t: number; id: number } | null>(null);
  return {
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      if ((e.target as Element).closest?.("button, a")) return;
      startRef.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    },
    onPointerUp: (e: RPointerEvent<HTMLElement>) => {
      const s = startRef.current;
      startRef.current = null;
      if (!s || s.id !== e.pointerId) return;
      const dir = classifyCardSwipe(e.clientX - s.x, e.clientY - s.y, performance.now() - s.t);
      if (dir === -1) onNext?.();
      else if (dir === 1) onPrev?.();
    },
    onPointerCancel: () => {
      startRef.current = null;
    },
  };
}

function CardHead({
  title,
  sub,
  color,
  onClose,
  onPrev,
  onNext,
  orderPos,
}: {
  title: string;
  sub: string;
  color: string;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  orderPos?: { index: number; total: number };
}) {
  return (
    <header>
      <div>
        <h2>
          <i className="et-sol-dot" style={{ background: color }} />
          {title}
          {orderPos ? <span className="et-sol-pos">{orderPos.index}/{orderPos.total}</span> : null}
        </h2>
        <p>{sub}</p>
      </div>
      <div className="et-sol-head-acts">
        {onPrev && onNext ? (
          <div className="et-sol-step" role="group" aria-label="Corpo precedente o successivo">
            <button type="button" className="et-icon-btn et-sol-step-btn" aria-label="Corpo precedente" data-testid="sol-prev" onClick={onPrev}>
              <ChevronLeft />
            </button>
            <button type="button" className="et-icon-btn et-sol-step-btn" aria-label="Corpo successivo" data-testid="sol-next" onClick={onNext}>
              <ChevronRight />
            </button>
          </div>
        ) : null}
        <button type="button" className="et-icon-btn" aria-label="Chiudi scheda" onClick={onClose}>
          <X />
        </button>
      </div>
    </header>
  );
}

function SunCard({ date, curOpen, onCur, onClose, onFrame, onPrev, onNext, orderPos }: { date: Date; curOpen: boolean; onCur: (open: boolean) => void; onClose: () => void; onFrame: () => void; onPrev: () => void; onNext: () => void; orderPos: { index: number; total: number } }) {
  const distMkm = earthDistanceMkm(Body.Sun, date);
  const distAu = (distMkm * 1e6) / AU_KM;
  const rRatio = Math.round(SUN_INFO.radiusKm / BODIES.terra.radiusKm);
  const swipe = useCardSwipe(onPrev, onNext);
  return (
    <article className="et-card et-sol-card" aria-label={"Scheda " + SUN_INFO.name} data-testid="sol-card" {...swipe}>
      <CardHead title={SUN_INFO.name} sub={SUN_INFO.type + " · " + fmtAu(distAu)} color={SUN_INFO.color} onClose={onClose} onPrev={onPrev} onNext={onNext} orderPos={orderPos} />
      <div className="et-stats">
        <div>
          <b>{fmtMkm(distMkm)}</b>
          <p>
            Dalla Terra
            <small>{dateIt(date)} · media ~150 mln km</small>
          </p>
        </div>
        <div>
          <b>~{nfIt.format(SUN_INFO.tempPhotosphereC)} °C</b>
          <p>
            Fotosfera
            <small>{nfIt.format(SUN_INFO.tempPhotosphereK)} K · nucleo ~{SUN_INFO.tempCoreMkmC} mln °C</small>
          </p>
        </div>
        <div>
          <b>~{comma(SUN_INFO.rotationEqDays, 1)} g</b>
          <p>
            Rotazione
            <small>equatore · ~{comma(SUN_INFO.rotationPoleDays, 1)} g ai poli</small>
          </p>
        </div>
      </div>
      <dl className="et-facts">
        <div>
          <dt>Raggio equatoriale</dt>
          <dd>{nfIt.format(SUN_INFO.radiusKm)} km · {rRatio} × Terra</dd>
        </div>
        <div>
          <dt>Tipo</dt>
          <dd>{SUN_INFO.type}</dd>
        </div>
        <div>
          <dt>Massa</dt>
          <dd>{SUN_INFO.massPercent} del Sistema solare</dd>
        </div>
        <div>
          <dt>Età</dt>
          <dd>~{comma(SUN_INFO.ageGyr, 1)} miliardi di anni</dd>
        </div>
      </dl>
      <details className="et-sol-cur" open={curOpen} onToggle={(e) => onCur((e.currentTarget as HTMLDetailsElement).open)}>
        <summary data-testid="sol-cur">
          <h3>Curiosità</h3>
          <ChevronDown aria-hidden="true" />
        </summary>
        <ul>
          {SUN_INFO.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </details>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra
        </button>
        <span className="et-sol-src" data-testid="sol-src">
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

function PlanetCard({ planet: p, date, curOpen, onCur, onClose, onFrame, onPrev, onNext, orderPos }: { planet: Planet; date: Date; curOpen: boolean; onCur: (open: boolean) => void; onClose: () => void; onFrame: () => void; onPrev: () => void; onNext: () => void; orderPos: { index: number; total: number } }) {
  const s = helioState(p.body, date);
  const isEarth = p.id === "terra";
  const dEarth = isEarth ? 0 : earthDistanceMkm(p.body, date);
  const orb = fmtOrbitPeriod(p.periodDays);
  const sidereal = fmtDuration(p.rotationH);
  const swipe = useCardSwipe(onPrev, onNext);
  return (
    <article className="et-card et-sol-card" aria-label={`Scheda ${p.name}`} data-testid="sol-card" {...swipe}>
      <CardHead title={p.name} sub={`Pianeta · ${ordinal(p.order)} dal Sole · ${comma(s.rAu, 2)} UA`} color={p.color} onClose={onClose} onPrev={onPrev} onNext={onNext} orderPos={orderPos} />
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
          <dt>Raggio equatoriale</dt>
          <dd>{nfIt.format(Math.round(BODIES[p.id].radiusKm))} km{isEarth ? "" : " · " + comma(BODIES[p.id].radiusKm / BODIES.terra.radiusKm, 2) + " × Terra"}</dd>
        </div>
        <div>
          <dt>Lune</dt>
          <dd>{p.moons === 0 ? "nessuna" : nfIt.format(p.moons)}</dd>
        </div>
      </dl>
      <details className="et-sol-cur" open={curOpen} onToggle={(e) => onCur((e.currentTarget as HTMLDetailsElement).open)}>
        <summary data-testid="sol-cur">
          <h3>Curiosità</h3>
          <ChevronDown aria-hidden="true" />
        </summary>
        <ul>
          {p.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </details>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra
        </button>
        <span className="et-sol-src" data-testid="sol-src">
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
            Raggio della Terra{m.id === "luna" ? null : <small>{comma(m.radiusKm / MOON_BY_ID.luna.radiusKm, 2)} × la Luna</small>}
          </p>
        </div>
      </div>
      <p className="et-blurb">{m.fact}</p>
      <div className="et-card-actions">
        <button type="button" className="et-text-btn is-on" onClick={onFrame}>
          Inquadra {parent.name}
        </button>
        <span className="et-sol-src" data-testid="sol-src">
          Fonte: NASA/JPL SSD ·{" "}
          {m.id === "luna" ? (
            <>
              Texture:{" "}
              <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener noreferrer">
                Solar System Scope
              </a>{" "}
              (CC BY 4.0)
            </>
          ) : (
            "texture procedurale"
          )}
        </span>
      </div>
    </article>
  );
}
