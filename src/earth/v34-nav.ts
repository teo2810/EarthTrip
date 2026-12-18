/**
 * v34 · Logica pura per navigazione cinematica del Sistema solare, auto-hide dell'interfaccia,
 * swipe sulle schede e LOD delle etichette (testata senza DOM).
 */
import { BODIES, SUN, bodyRadiusF, ringOuterRatio } from "./bodies.ts";
import { CAM_DIST, type PlanetId, type SolarScale } from "./solar.ts";
import type { Cam } from "./solar-cam.ts";

export type SolarFocusId = "sun" | PlanetId;

/** Ordine canonico dei corpi del Sistema solare (Sole → Nettuno). */
export const SOLAR_ORDER: readonly SolarFocusId[] = [
  "sun",
  "mercurio",
  "venere",
  "terra",
  "marte",
  "giove",
  "saturno",
  "urano",
  "nettuno",
] as const;

/** Passa al corpo precedente (-1) o successivo (+1) nell'ordine Sole → Nettuno (con wrap circolare). */
export function stepSolarBody(current: SolarFocusId, dir: -1 | 1): SolarFocusId {
  const idx = SOLAR_ORDER.indexOf(current);
  const base = idx < 0 ? 0 : idx;
  const next = (base + dir + SOLAR_ORDER.length) % SOLAR_ORDER.length;
  return SOLAR_ORDER[next];
}

/** Indice 1-based e totale per l'indicatore compatto nella scheda. */
export function solarOrderPos(id: SolarFocusId): { index: number; total: number } {
  const i = SOLAR_ORDER.indexOf(id);
  return { index: i < 0 ? 1 : i + 1, total: SOLAR_ORDER.length };
}

/**
 * Limiti di zoom sicuri per ogni corpo (unità f):
 * impedisce alla camera di entrare nella sfera, negli anelli (Saturno) o di perdersi nel vuoto.
 */
/** Vista per i limiti di zoom legati allo schermo: focale in px e lato minore del viewport in px. */
export type ZoomView = { focalPx: number; minSidePx: number };

/** Raggio del bagliore del Sole in raggi solari (sprite three.js: scala = diametro 6,4 · rSun). */
export const SUN_GLOW_RATIO = 3.2;

/** Distanza camera a cui un'estensione (raggio, unità f) occupa la frazione «fill» del lato minore. */
function fitDist(extentF: number, view: ZoomView | undefined, fill: number): number {
  if (!view || !(view.focalPx > 0) || !(view.minSidePx > 0)) return 0;
  return (extentF * view.focalPx) / (fill * view.minSidePx);
}

/**
 * Limiti di zoom sicuri per ogni corpo (unità f):
 * impedisce alla camera di entrare nella sfera, negli anelli (Saturno) o di perdersi nel vuoto.
 * v34b: con «view», Saturno (anelli interi) e Sole (disco + alone) restano inquadrati anche allo zoom massimo.
 */
export function bodyZoomLimits(
  focus: SolarFocusId | null,
  dist: SolarScale,
  moonRadiusKm?: number,
  view?: ZoomView,
): { min: number; max: number } {
  const max = CAM_DIST * 2.5;
  if (moonRadiusKm != null && moonRadiusKm > 0) {
    const mr = bodyRadiusF(moonRadiusKm, dist);
    return { min: Math.max(mr * 2.8, dist === "log" ? 0.0004 : 0.00001), max };
  }
  if (!focus) {
    return { min: dist === "log" ? 0.08 : 0.0002, max };
  }
  if (focus === "sun") {
    const sr = bodyRadiusF(SUN.radiusKm, dist);
    // disco + alone come nell'inquadratura «Inquadra» (disco ≈ 68% del lato minore): niente zoom dentro il plasma
    return { min: Math.max(sr * 2.25, fitDist(sr * 1.18, view, 0.36)), max };
  }
  const b = BODIES[focus];
  const pr = bodyRadiusF(b.radiusKm, dist);
  const hasVisibleRings = b.rings.some((r) => r.opacity > 0.5);
  const ringSafe = hasVisibleRings ? pr * ringOuterRatio(b) * 1.18 : 0;
  // anelli interi con margine: diametro degli anelli al massimo ~84% del lato minore
  const ringFramed = hasVisibleRings ? fitDist(pr * ringOuterRatio(b) * 1.1, view, 0.42) : 0;
  return { min: Math.max(pr * 2.15, ringSafe, ringFramed), max };
}

/**
 * Durata cinematica del volo camera (ms) adattata a distanza e salto di scala:
 * 0 ms se prefers-reduced-motion è attivo; morbida (~1050–1750 ms) altrimenti.
 */
export function cinematicFlightMs(from: Cam, to: Cam, reduced: boolean): number {
  if (reduced) return 0;
  const span = Math.hypot(to.tx - from.tx, to.tz - from.tz);
  const logRatio = Math.abs(Math.log(Math.max(1e-9, to.dist) / Math.max(1e-9, from.dist)));
  const raw = 950 + Math.min(480, span * 420) + Math.min(340, logRatio * 75);
  return Math.round(Math.max(980, Math.min(1750, raw)));
}

/** Velocità di rotazione automatica leggera attorno al corpo inquadrato (gradi/secondo). */
export const AUTO_ORBIT_DEG_PER_SEC = 4.5;

/** Avanzamento yaw della rotazione automatica (0 se disattiva, in volo o con reduced-motion). */
export function autoOrbitDelta(dtSec: number, active: boolean, reduced: boolean): number {
  if (!active || reduced || dtSec <= 0) return 0;
  return Math.min(0.1, dtSec) * AUTO_ORBIT_DEG_PER_SEC;
}

/**
 * Classifica un gesto di trascinamento sulla scheda:
 * -1 = swipe verso sinistra (corpo successivo), +1 = swipe verso destra (corpo precedente), 0 = scroll verticale o tap.
 */
export function classifyCardSwipe(dx: number, dy: number, dtMs: number): -1 | 0 | 1 {
  if (dtMs <= 0 || dtMs > 900) return 0;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 48 || ax < ay * 1.55) return 0;
  return dx < 0 ? -1 : 1;
}

/** Tempo di inattività prima di nascondere i comandi (3,5 s). */
export const AUTO_HIDE_MS = 3500;

export type AutoHideInput = {
  idleMs: number;
  defenseActive: boolean;
  panelOpen: boolean;
  modalOpen: boolean;
  immersive: boolean;
  cornerExpanded: boolean;
  pointerInsideChrome: boolean;
};

/**
 * Decide se i comandi (dock, Astro, zoom) devono nascondersi automaticamente.
 * Nota: le schede aperte dall'utente (pianeta, ISS, Luna, tabellone) NON rientrano mai nell'auto-hide.
 */
export function shouldAutoHideChrome(input: AutoHideInput): boolean {
  if (input.immersive) return true;
  if (input.defenseActive || input.panelOpen || input.modalOpen || input.cornerExpanded || input.pointerInsideChrome) {
    return false;
  }
  return input.idleMs >= AUTO_HIDE_MS;
}

/**
 * Soglia LOD per mostrare etichette secondarie (sonde e satelliti lontani) in base allo zoom:
 * in vista d'insieme le etichette secondarie si diradano per evitare affollamento.
 */
export function showSecondaryLabel(
  kind: "sun" | "planet" | "moon" | "probe" | "cluster" | "far",
  zoomFactor: number,
  selected: boolean,
  compact: boolean,
): boolean {
  if (selected || kind === "sun" || kind === "planet") return true;
  if (kind === "moon") return zoomFactor >= 2.2;
  if (kind === "cluster") return zoomFactor >= (compact ? 1.35 : 1.0);
  if (kind === "probe") return zoomFactor >= (compact ? 1.45 : 1.05);
  return zoomFactor >= (compact ? 2.4 : 1.6);
}
