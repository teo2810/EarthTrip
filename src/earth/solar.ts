/**
 * Sistema solare (v30): logica pura, senza three.js né DOM, così si prova con i test unitari.
 *
 * Fonti:
 *  - Pianeti: NASA NSSDC Planetary Fact Sheet (https://nssdc.gsfc.nasa.gov/planetary/factsheet/), tabelle
 *    «Orbital parameters», «Observational parameters» e «Mean Orbital Elements (J2000)». Posizioni alla data scelta:
 *    astronomy-engine (VSOP87), già dipendenza del progetto.
 *  - Sonde: tabella JPL Horizons inclusa nel bundle (probe-ephemeris.ts, generata da scripts/gen-probe-ephemeris.mjs).
 *    L1 e L2 sono calcolate: 0,01 UA (1,5 milioni di km) dalla Terra lungo la linea Sole–Terra.
 *  - Filtro missioni: apogeo = a·(1+e) − 6.371 km dal TLE; Terra se ≤ 384.400 km (distanza media della Luna).
 */
import { Body, GeoVector, HelioVector, RotateVector, Rotation_EQJ_ECL } from "astronomy-engine";
import { PROBE_EPHEMERIS, PROBE_EPHEMERIS_START } from "./probe-ephemeris.ts";

export const AU_KM = 149_597_870.7;
export const EARTH_RADIUS_KM = 6371;
/** Distanza media della Luna: oltre questo apogeo una missione non è più «terrestre». */
export const LUNAR_APOGEE_KM = 384_400;
const MU_EARTH = 398_600.4418;

export type MissionFilter = "earth" | "solar" | "all";
export type SolarScale = "log" | "real";

/* ---------------------------------------------------------------- filtro missioni */

/** Apogeo (km sopra la superficie) da moto medio (rad/min, come satrec.no) ed eccentricità. */
export function apogeeKmFromElements(meanMotionRadPerMin: number, ecc: number): number {
  const n = meanMotionRadPerMin / 60;
  const a = Math.cbrt(MU_EARTH / (n * n));
  return a * (1 + ecc) - EARTH_RADIUS_KM;
}

/** «earth» fino a 384.400 km compresi, «solar» oltre. */
export function classifyApogee(apogeeKm: number): "earth" | "solar" {
  // Apogeo non valido (NaN, da un TLE corrotto): trattato come Terra, così non finisce tra le missioni del Sistema solare.
  if (Number.isNaN(apogeeKm)) return "earth";
  return apogeeKm <= LUNAR_APOGEE_KM ? "earth" : "solar";
}

/** Il satellite resta visibile con questo filtro (vista Terra)? Filtro nullo = nessun filtro. */
export function satPassesFilter(filter: MissionFilter | null, apogeeKm: number): boolean {
  if (!filter || filter === "all") return true;
  return classifyApogee(apogeeKm) === filter;
}

export type SolarLayers = {
  /** Satelliti terrestri raccolti in un solo marcatore «Orbita terrestre». */
  earthCluster: boolean;
  /** Satelliti con apogeo oltre l'orbita lunare, attorno alla Terra. */
  farSats: boolean;
  /** Sonde interplanetarie. */
  probes: boolean;
  /** Missioni ai punti di Lagrange L1/L2. */
  lagrange: boolean;
};

/** Cosa mostra la vista Sistema solare con ciascun filtro. */
export function solarLayers(filter: MissionFilter): SolarLayers {
  if (filter === "earth") return { earthCluster: true, farSats: false, probes: false, lagrange: false };
  if (filter === "solar") return { earthCluster: false, farSats: true, probes: true, lagrange: true };
  return { earthCluster: true, farSats: true, probes: true, lagrange: true };
}

/* ---------------------------------------------------------------- scala delle distanze */

/** Semiasse maggiore di Nettuno (UA): a questa distanza il raggio normalizzato vale 1. */
export const NEPTUNE_AU = 30.07;
/** Scala compressa: r = log10(1 + d/0,2 UA), normalizzato su Nettuno. */
const LOG_SOFT_AU = 0.2;
const LOG_NORM = Math.log10(1 + NEPTUNE_AU / LOG_SOFT_AU);
/** Oltre questo raggio normalizzato gli oggetti lontani (Voyager) si fermano sul bordo, fuori scala. */
export const EDGE_F = 1.2;

export function scaleRadius(au: number, mode: SolarScale): number {
  if (au <= 0) return 0;
  return mode === "log" ? Math.log10(1 + au / LOG_SOFT_AU) / LOG_NORM : au / NEPTUNE_AU;
}

export function unscaleRadius(f: number, mode: SolarScale): number {
  if (f <= 0) return 0;
  return mode === "log" ? LOG_SOFT_AU * (Math.pow(10, f * LOG_NORM) - 1) : f * NEPTUNE_AU;
}

export type SolarView = {
  /** Centro del Sole sullo schermo. */
  cx: number;
  cy: number;
  /** Pixel per unità normalizzata f, in orizzontale (Rx) e in verticale (Ry): diversi quando l'area è larga e bassa. */
  Rx: number;
  Ry: number;
  /** Zoom e spostamento. */
  k: number;
  panX: number;
  panY: number;
  /**
   * v31 · camera 3D in prospettiva (facoltativa: senza questi campi la proiezione resta quella piatta v30).
   * yaw: rotazione attorno al polo dell'eclittica (gradi); pitch: elevazione sul piano dell'eclittica (90 = dall'alto);
   * dist: distanza della camera dal punto inquadrato (unità f); tx, tz: punto inquadrato (unità f, Sole = 0, 0).
   */
  yaw?: number;
  pitch?: number;
  dist?: number;
  tx?: number;
  tz?: number;
  /** v32 · rotazione della camera attorno all'asse di vista (gradi): serve alla transizione dal globo (nord in alto). */
  roll?: number;
  /** v37 · quota eclittica del punto inquadrato (unità f, 0 sul piano dell'eclittica). */
  ty?: number;
  /** v37 · orientamento camera come quaternione unitario [x, y, z, w] per rotazione libera a 360° senza gimbal lock. */
  q?: Quat;
};

/** Distanza predefinita della camera 3D (unità f, Nettuno = 1): prospettiva leggera, come la Terra vista da lontano. */
export const CAM_DIST = 6;
/** Limiti dell'elevazione della camera (gradi): mai sotto il piano dell'eclittica, al massimo dall'alto. */
export const PITCH_MIN = 8;
export const PITCH_MAX = 90;

export type Projected = { x: number; y: number; /** Fattore di prospettiva: > 1 più vicino della media. */ s: number; /** Profondità. */ z: number };

/** Quaternione unitario [x, y, z, w] per orientamento camera 360° senza gimbal lock (v37). */
export type Quat = readonly [number, number, number, number];
export type Basis3 = {
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  back: readonly [number, number, number];
};

export function quatNorm(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export function quatMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatAxisAngle(axis: readonly [number, number, number], deg: number): Quat {
  const half = (deg * Math.PI) / 360;
  const s = Math.sin(half);
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  return [axis[0] / l * s, axis[1] / l * s, axis[2] / l * s, Math.cos(half)];
}

/** Converte una base ortonormale destrorsa (colonne right, up, back) in quaternione unitario (metodo di Shepperd). */
export function quatFromBasis(
  right: readonly [number, number, number],
  up: readonly [number, number, number],
  back: readonly [number, number, number],
): Quat {
  const m00 = right[0], m01 = up[0], m02 = back[0];
  const m10 = right[1], m11 = up[1], m12 = back[1];
  const m20 = right[2], m21 = up[2], m22 = back[2];
  const tr = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  return quatNorm([x, y, z, w]);
}

/** Base della camera 3D: destra, alto, verso la camera (assi del mondo: X, Y = polo nord dell'eclittica, Z). */
export function cameraBasis(yawDeg: number, pitchDeg: number, rollDeg = 0): Basis3 {
  const y = (yawDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  const sy = Math.sin(y), cy = Math.cos(y), sp = Math.sin(p), cp = Math.cos(p);
  const r0 = [cy, 0, -sy] as const;
  const u0 = [-sp * sy, cp, -sp * cy] as const;
  const back = [cp * sy, sp, cp * cy] as const;
  if (!rollDeg) return { right: r0, up: u0, back };
  const r = (rollDeg * Math.PI) / 180;
  const cr = Math.cos(r), sr = Math.sin(r);
  return {
    right: [r0[0] * cr + u0[0] * sr, r0[1] * cr + u0[1] * sr, r0[2] * cr + u0[2] * sr] as const,
    up: [-r0[0] * sr + u0[0] * cr, -r0[1] * sr + u0[1] * cr, -r0[2] * sr + u0[2] * cr] as const,
    back,
  };
}

export function quatFromEuler(yawDeg: number, pitchDeg: number, rollDeg = 0): Quat {
  const { right, up, back } = cameraBasis(yawDeg, pitchDeg, rollDeg);
  return quatFromBasis(right, up, back);
}

export function basisFromQuat(q: Quat): Basis3 {
  const [x, y, z, w] = quatNorm(q);
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return {
    right: [1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy)] as const,
    up: [2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx)] as const,
    back: [2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy)] as const,
  };
}

/** Estrae yaw/pitch/roll indicativi da un quaternione (pitch in [-90, 90] = elevazione del vettore back). */
export function eulerFromQuat(q: Quat): { yaw: number; pitch: number; roll: number } {
  const { right, up, back } = basisFromQuat(q);
  const pitch = (Math.asin(Math.max(-1, Math.min(1, back[1]))) * 180) / Math.PI;
  const yaw = (Math.atan2(back[0], back[2]) * 180) / Math.PI;
  const base = cameraBasis(yaw, pitch, 0);
  const dotR = right[0] * base.right[0] + right[1] * base.right[1] + right[2] * base.right[2];
  const dotU = right[0] * base.up[0] + right[1] * base.up[1] + right[2] * base.up[2];
  const roll = (Math.atan2(dotU, dotR) * 180) / Math.PI;
  void up;
  return { yaw, pitch, roll };
}

/** Rotazione incrementale 360° libera sugli assi locali della camera (nessun blocco sui poli, nessun gimbal lock). */
export function orbitQuat(q: Quat, dYawDeg: number, dPitchDeg: number): Quat {
  let out = q;
  if (dYawDeg) out = quatMul(out, quatAxisAngle([0, 1, 0], dYawDeg));
  if (dPitchDeg) out = quatMul(out, quatAxisAngle([1, 0, 0], -dPitchDeg));
  return quatNorm(out);
}

/** Interpolazione sferica (SLERP) per la via più corta tra due quaternioni unitari. */
export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  const qa = quatNorm(a);
  let qb = quatNorm(b);
  let dot = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3];
  if (dot < 0) {
    dot = -dot;
    qb = [-qb[0], -qb[1], -qb[2], -qb[3]];
  }
  if (dot > 0.9995) {
    return quatNorm([
      qa[0] + (qb[0] - qa[0]) * t,
      qa[1] + (qb[1] - qa[1]) * t,
      qa[2] + (qb[2] - qa[2]) * t,
      qa[3] + (qb[3] - qa[3]) * t,
    ]);
  }
  const theta0 = Math.acos(Math.max(-1, Math.min(1, dot)));
  const sin0 = Math.sin(theta0);
  const s0 = Math.sin((1 - t) * theta0) / sin0;
  const s1 = Math.sin(t * theta0) / sin0;
  return quatNorm([
    qa[0] * s0 + qb[0] * s1,
    qa[1] * s0 + qb[1] * s1,
    qa[2] * s0 + qb[2] * s1,
    qa[3] * s0 + qb[3] * s1,
  ]);
}

/** Base della vista corrente (quaternione v37 se presente, altrimenti angoli Euler). */
export function viewBasis(v: Pick<SolarView, "yaw" | "pitch" | "roll" | "q">): Basis3 {
  return v.q ? basisFromQuat(v.q) : cameraBasis(v.yaw ?? 0, v.pitch ?? 90, v.roll ?? 0);
}

/** Punto del mondo (unità f) → pixel, con la camera 3D della vista (pinhole: a distanza `dist` vale la scala k·Rx). */
export function project3(X: number, Y: number, Z: number, v: SolarView): Projected {
  const D = v.dist ?? CAM_DIST;
  const { right, up, back } = viewBasis(v);
  const dx = X - (v.tx ?? 0), dy = Y - (v.ty ?? 0), dz = Z - (v.tz ?? 0);
  const xc = dx * right[0] + dy * right[1] + dz * right[2];
  const yc = dx * up[0] + dy * up[1] + dz * up[2];
  // v32: soglia proporzionale alla distanza (in scala reale la camera arriva a pochi milionesimi di f).
  const zc = Math.max(1e-3 * Math.min(1, D), D - (dx * back[0] + dy * back[1] + dz * back[2]));
  const F = v.k * v.Rx * D;
  return { x: v.cx + v.panX + (F * xc) / zc, y: v.cy + v.panY - (F * yc) / zc, s: D / zc, z: zc };
}

/** Longitudine eliocentrica e raggio normalizzato → coordinate del mondo 3D (piano dell'eclittica, Y = 0). */
export function polarToWorld(lonDeg: number, f: number): { X: number; Z: number } {
  const t = (-lonDeg * Math.PI) / 180;
  return { X: f * Math.cos(t), Z: f * Math.sin(t) };
}

/** v37 · Coordinate eliocentriche 3D (longitudine, latitudine eclittica, raggio f) → mondo 3D. Con flat=true proietta su Y=0. */
export function polarToWorld3(lonDeg: number, latDeg: number, f: number, flat = false): { X: number; Y: number; Z: number } {
  const t = (-lonDeg * Math.PI) / 180;
  if (flat || !latDeg) return { X: f * Math.cos(t), Y: 0, Z: f * Math.sin(t) };
  const b = (latDeg * Math.PI) / 180;
  const cb = Math.cos(b);
  return { X: f * cb * Math.cos(t), Y: f * Math.sin(b), Z: f * cb * Math.sin(t) };
}

/** v37 · Stato eliocentrico → coordinate 3D nel mondo (scala compressa o reale 1:1, orbite 3D reali o appiattite). */
export function helioToWorld(
  s: { lonDeg: number; latDeg?: number; rAu: number },
  mode: SolarScale,
  flat = false,
): { X: number; Y: number; Z: number } {
  return polarToWorld3(s.lonDeg, s.latDeg ?? 0, scaleRadius(s.rAu, mode), flat);
}

export function is3d(v: SolarView): boolean {
  return v.pitch !== undefined;
}

/** Elevazione della camera che riproduce lo schiacciamento verticale/orizzontale Ry/Rx della vista piatta. */
export function pitchForSquash(Rx: number, Ry: number): number {
  return (Math.asin(Math.min(1, Math.max(0.05, Ry / Rx))) * 180) / Math.PI;
}

/**
 * Inquadratura intera in 3D: scala (pixel per f alla distanza della camera) e scostamento verticale del Sole tali che
 * l'anello di raggio FIT_OUT, visto in prospettiva, stia dentro w × h (margine compreso) e al centro.
 */
export function fit3d(w: number, h: number, margin: number, yaw: number, pitch: number, dist = CAM_DIST): { R: number; dy: number; dx: number } {
  const probe: SolarView = { cx: 0, cy: 0, Rx: 1, Ry: 1, k: 1, panX: 0, panY: 0, yaw, pitch, dist };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 96; i += 1) {
    const { X, Z } = polarToWorld((i * 360) / 96, FIT_OUT);
    const q = project3(X, 0, Z, probe);
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  }
  const R = Math.max(18, Math.min((w - 2 * margin) / Math.max(1e-6, x1 - x0), (h - 2 * margin) / Math.max(1e-6, y1 - y0)));
  return { R, dx: (-(x0 + x1) / 2) * R, dy: (-(y0 + y1) / 2) * R };
}

/** Longitudine eliocentrica (gradi, antioraria vista dal polo nord dell'eclittica) e raggio normalizzato → pixel. */
export function projectPolar(lonDeg: number, f: number, v: SolarView): { x: number; y: number } {
  if (is3d(v)) {
    const { X, Z } = polarToWorld(lonDeg, f);
    const q = project3(X, 0, Z, v);
    return { x: q.x, y: q.y };
  }
  const t = (-lonDeg * Math.PI) / 180;
  return {
    x: v.cx + v.panX + v.k * v.Rx * f * Math.cos(t),
    y: v.cy + v.panY + v.k * v.Ry * f * Math.sin(t),
  };
}

/** Inversa di projectPolar. */
export function unprojectPolar(x: number, y: number, v: SolarView): { lonDeg: number; f: number } {
  const dx = (x - v.cx - v.panX) / (v.k * v.Rx);
  const dy = (y - v.cy - v.panY) / (v.k * v.Ry);
  const f = Math.hypot(dx, dy);
  const lon = (-Math.atan2(dy, dx) * 180) / Math.PI;
  return { lonDeg: ((lon % 360) + 360) % 360, f };
}

/** Raggio massimo dell'inquadratura intera: Nettuno più il bordo dei corpi fuori scala e le etichette. */
export const FIT_OUT = 1.3;

/** Vista inclinata: il rapporto verticale/orizzontale delle orbite sta tra questi due valori. */
export const SQUASH_MIN = 0.3;
export const SQUASH_MAX = 0.64;

/**
 * Raggi (pixel per unità normalizzata f = 1, cioè Nettuno) che fanno stare tutto il sistema nel rettangolo libero.
 * In un'area larga e bassa le orbite si allargano in orizzontale (fino a SQUASH_MIN) invece di restare un nodo piccolo.
 */
export function fitRadii(w: number, h: number, margin = 14, squashMin = SQUASH_MIN): { Rx: number; Ry: number } {
  const maxRx = Math.max(24, (w / 2 - margin) / FIT_OUT);
  const maxRy = Math.max(12, (h / 2 - margin) / FIT_OUT);
  // Prima il raggio che rispetta l'inclinazione del mockup (0,64) senza uscire dall'area.
  const base = Math.min(maxRx, maxRy / SQUASH_MAX);
  let Rx = base;
  const Ry = base * SQUASH_MAX;
  // Poi, se avanza larghezza, si allarga in orizzontale senza scendere sotto SQUASH_MIN.
  if (base < maxRx) Rx = Math.min(maxRx, Ry / squashMin);
  return { Rx: Math.max(24, Rx), Ry: Math.max(15, Ry) };
}

/* ---------------------------------------------------------------- pianeti (NASA NSSDC) */

export type PlanetId = "mercurio" | "venere" | "terra" | "marte" | "giove" | "saturno" | "urano" | "nettuno";

export type Planet = {
  id: PlanetId;
  name: string;
  body: Body;
  /** Posto dal Sole. */
  order: number;
  /** Semiasse maggiore, milioni di km e UA. */
  aMkm: number;
  aAu: number;
  /** Periodo orbitale siderale, giorni. */
  periodDays: number;
  /** Rotazione siderale in ore (negativa = retrograda) e durata del giorno solare in ore. */
  rotationH: number;
  dayH: number;
  /** Inclinazione dell'asse sull'orbita, gradi. */
  obliquityDeg: number;
  /** Distanza dalla Terra minima e massima, milioni di km. */
  earthMinMkm: number;
  earthMaxMkm: number;
  moons: number;
  color: string;
  /** Raggio del disco sullo schermo (non in scala), pixel. */
  markerR: number;
  /** Descrizione dell'asse per la scheda. */
  axisNote: string;
  facts: string[];
};

export const PLANETS: Planet[] = [
  {
    id: "mercurio", name: "Mercurio", body: Body.Mercury, order: 1,
    aMkm: 57.909, aAu: 0.38709893, periodDays: 87.969, rotationH: 1407.6, dayH: 4222.6, obliquityDeg: 0.034,
    earthMinMkm: 77.3, earthMaxMkm: 221.9, moons: 0, color: "#a9a29a", markerR: 3.5,
    axisNote: "quasi dritto (0,03°): niente stagioni",
    facts: [
      "È il pianeta più piccolo e più vicino al Sole: un anno dura solo 88 giorni.",
      "Un giorno solare dura 176 giorni terrestri, il doppio del suo anno.",
      "Non ha lune. Le temperature vanno da circa 430 °C di giorno a −180 °C di notte.",
    ],
  },
  {
    id: "venere", name: "Venere", body: Body.Venus, order: 2,
    aMkm: 108.21, aAu: 0.72333199, periodDays: 224.701, rotationH: -5832.6, dayH: 2802.0, obliquityDeg: 177.36,
    earthMinMkm: 38.2, earthMaxMkm: 261.0, moons: 0, color: "#e3c27c", markerR: 5.5,
    axisNote: "capovolto (177,4°): ruota al contrario",
    facts: [
      "Ruota al contrario degli altri pianeti: il Sole vi sorgerebbe a ovest.",
      "Un giorno solare dura 117 giorni terrestri, più di metà del suo anno (225 giorni).",
      "In superficie ci sono 92 bar e 464 °C: il pianeta più caldo del Sistema solare.",
    ],
  },
  {
    id: "terra", name: "Terra", body: Body.Earth, order: 3,
    aMkm: 149.598, aAu: 1, periodDays: 365.256, rotationH: 23.9345, dayH: 24.0, obliquityDeg: 23.44,
    earthMinMkm: 0, earthMaxMkm: 0, moons: 1, color: "#4f9be0", markerR: 6,
    axisNote: "inclinato di 23,4°: da qui le stagioni",
    facts: [
      "È l'unico pianeta noto con acqua liquida in superficie e con vita.",
      "Un giorno siderale dura 23 h 56 min; il giorno solare, 24 h.",
      "Ha una sola luna, a circa 384.400 km, e un anno di 365,26 giorni.",
    ],
  },
  {
    id: "marte", name: "Marte", body: Body.Mars, order: 4,
    aMkm: 227.956, aAu: 1.52366231, periodDays: 686.98, rotationH: 24.6229, dayH: 24.6597, obliquityDeg: 25.19,
    earthMinMkm: 54.6, earthMaxMkm: 401.4, moons: 2, color: "#d0684a", markerR: 5,
    axisNote: "inclinato di 25,2°, come la Terra (23,4°)",
    facts: [
      "Olympus Mons è alto circa 22 km: il vulcano più grande del Sistema solare.",
      "Ha due lune piccole, Phobos e Deimos.",
      "Un anno marziano dura quasi due anni terrestri e ha quattro stagioni.",
    ],
  },
  {
    id: "giove", name: "Giove", body: Body.Jupiter, order: 5,
    aMkm: 778.479, aAu: 5.20336301, periodDays: 4332.589, rotationH: 9.925, dayH: 9.9259, obliquityDeg: 3.13,
    earthMinMkm: 588.5, earthMaxMkm: 968.5, moons: 115, color: "#d8b48a", markerR: 14,
    axisNote: "quasi dritto (3,1°)",
    facts: [
      "Il pianeta più grande: la sua massa è 318 volte quella della Terra.",
      "Ruota in meno di 10 ore, più in fretta di ogni altro pianeta.",
      "Le quattro lune maggiori (Io, Europa, Ganimede e Callisto) le scoprì Galileo nel 1610; ha anche un sottile sistema di anelli.",
    ],
  },
  {
    id: "saturno", name: "Saturno", body: Body.Saturn, order: 6,
    aMkm: 1432.041, aAu: 9.53707032, periodDays: 10755.699, rotationH: 10.656, dayH: 10.656, obliquityDeg: 26.73,
    earthMinMkm: 1205.5, earthMaxMkm: 1658.6, moons: 293, color: "#e6d3a0", markerR: 11.5,
    axisNote: "inclinato di 26,7°: gli anelli si aprono e si chiudono",
    facts: [
      "I suoi anelli sono fatti soprattutto di ghiaccio d'acqua.",
      "La densità media è 687 kg/m³, meno dell'acqua: galleggerebbe.",
      "Titano, la sua luna più grande, ha un'atmosfera più densa di quella terrestre.",
    ],
  },
  {
    id: "urano", name: "Urano", body: Body.Uranus, order: 7,
    aMkm: 2867.043, aAu: 19.19126393, periodDays: 30685.4, rotationH: -17.24, dayH: 17.24, obliquityDeg: 97.77,
    earthMinMkm: 2580.6, earthMaxMkm: 3153.5, moons: 29, color: "#9ad6dc", markerR: 8.5,
    axisNote: "quasi sdraiato (97,8°): ruota di lato",
    facts: [
      "Ruota quasi sdraiato sull'orbita, con l'asse inclinato di 97,8°.",
      "Un anno dura 84 anni terrestri: ogni polo ha circa 42 anni di luce e 42 di buio.",
      "Le sue lune portano nomi di personaggi di Shakespeare e di Pope; ha anche anelli sottili.",
    ],
  },
  {
    id: "nettuno", name: "Nettuno", body: Body.Neptune, order: 8,
    aMkm: 4514.953, aAu: 30.06896348, periodDays: 60189.018, rotationH: 16.11, dayH: 16.11, obliquityDeg: 28.32,
    earthMinMkm: 4319.0, earthMaxMkm: 4711.0, moons: 16, color: "#5b7fe0", markerR: 8,
    axisNote: "inclinato di 28,3°, poco più della Terra",
    facts: [
      "Il pianeta più lontano dal Sole: un anno dura 165 anni terrestri.",
      "I venti arrivano a 580 m/s (oltre 2.000 km/h), i più veloci del Sistema solare.",
      "Fu trovato nel 1846 dopo che Adams e Le Verrier ne avevano calcolato la posizione.",
    ],
  },
];

export const PLANET_BY_ID: Record<PlanetId, Planet> = Object.fromEntries(PLANETS.map((p) => [p.id, p])) as Record<PlanetId, Planet>;

export type SunInfo = {
  name: string;
  type: string;
  color: string;
  radiusKm: number;
  meanDistanceMkm: number;
  rotationEqDays: number;
  rotationPoleDays: number;
  tempPhotosphereK: number;
  tempPhotosphereC: number;
  tempCoreMkmC: number;
  massPercent: string;
  ageGyr: number;
  facts: string[];
};

/** Dati del Sole (NASA NSSDC Sun Fact Sheet). */
export const SUN_INFO: SunInfo = {
  name: "Sole",
  type: "Stella nana gialla (G2V)",
  color: "#f6c453",
  radiusKm: 696_340,
  meanDistanceMkm: 149.6,
  rotationEqDays: 25.05,
  rotationPoleDays: 34.4,
  tempPhotosphereK: 5778,
  tempPhotosphereC: 5505,
  tempCoreMkmC: 15,
  massPercent: "99,86%",
  ageGyr: 4.6,
  facts: [
    "Contiene il 99,86% di tutta la massa del Sistema solare ed è formato soprattutto da idrogeno ed elio.",
    "La luce solare impiega circa 8 minuti e 20 secondi per raggiungere la Terra.",
    "Ruota più velocemente all'equatore che ai poli perché è una sfera di plasma, non un corpo rigido.",
  ],
};


export type HelioState = { x: number; y: number; z: number; lonDeg: number; latDeg: number; rAu: number };

const EQJ_TO_ECL = Rotation_EQJ_ECL();

function toState(x: number, y: number, z: number): HelioState {
  const rAu = Math.hypot(x, y, z);
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  const latDeg = rAu > 0 ? (Math.asin(Math.max(-1, Math.min(1, z / rAu))) * 180) / Math.PI : 0;
  return { x, y, z, lonDeg: ((lon % 360) + 360) % 360, latDeg, rAu };
}

/** Posizione eliocentrica nell'eclittica J2000 (UA). */
export function helioState(body: Body, date: Date): HelioState {
  const v = RotateVector(EQJ_TO_ECL, HelioVector(body, date));
  return toState(v.x, v.y, v.z);
}

/** Distanza dalla Terra in milioni di km alla data data. */
export function earthDistanceMkm(body: Body, date: Date): number {
  const v = GeoVector(body, date, true);
  return (Math.hypot(v.x, v.y, v.z) * AU_KM) / 1e6;
}

/** Percorso 3D di un'orbita: n punti lungo un periodo siderale a partire da `date`, chiuso sul primo punto. */
export function orbitPath(planet: Planet, date: Date, n = 120): { lonDeg: number; latDeg: number; rAu: number }[] {
  const out: { lonDeg: number; latDeg: number; rAu: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = new Date(date.getTime() + (planet.periodDays * 86_400_000 * i) / n);
    const s = helioState(planet.body, t);
    out.push({ lonDeg: s.lonDeg, latDeg: s.latDeg, rAu: s.rAu });
  }
  out.push(out[0]);
  return out;
}

/* ---------------------------------------------------------------- scheda: formattazione */

const nf = new Intl.NumberFormat("it-IT");
const comma = (x: number, digits: number) => x.toFixed(digits).replace(".", ",");

/** «24 h 40 min» sotto i due giorni, «176 giorni» oltre. */
export function fmtDuration(hours: number): string {
  const h = Math.abs(hours);
  if (h < 48) {
    let hh = Math.floor(h);
    let mm = Math.round((h - hh) * 60);
    if (mm === 60) {
      hh += 1;
      mm = 0;
    }
    return mm === 0 ? `${hh} h` : `${hh} h ${mm} min`;
  }
  const d = h / 24;
  return d >= 100 ? `${nf.format(Math.round(d))} giorni` : `${comma(d, 1)} giorni`;
}

/** Periodo orbitale: giorni sotto i mille, anni sopra; la seconda riga dà l'altra unità. */
export function fmtOrbitPeriod(days: number): { main: string; sub: string } {
  const years = days / 365.256;
  if (days < 1000) return { main: `${nf.format(Math.round(days))} giorni`, sub: `${comma(years, years < 1 ? 2 : 2)} anni terrestri` };
  return { main: `${comma(years, years < 100 ? 1 : 0)} anni`, sub: `${nf.format(Math.round(days))} giorni` };
}

export function fmtMkm(mkm: number): string {
  // Sotto i 10 mln km una cifra decimale (virgola italiana): JWST e SOHO «1,5 mln km», coerente con «1,5 mln km» dei punti di Lagrange.
  if (mkm > 0 && mkm < 10) {
    const r = Math.round(mkm * 10) / 10;
    if (!Number.isInteger(r)) return `${comma(r, 1)} mln km`;
  }
  return `${nf.format(Math.round(mkm))} mln km`;
}

export function fmtAu(au: number): string {
  return `${au >= 100 ? nf.format(Math.round(au)) : comma(au, au >= 10 ? 1 : 2)} UA`;
}

/* ---------------------------------------------------------------- sonde e punti di Lagrange */

export type ProbeId = "parker" | "europa-clipper" | "psyche" | "lucy" | "new-horizons" | "voyager-1" | "voyager-2" | "jwst" | "soho";

export type Probe = {
  id: ProbeId;
  name: string;
  /** Etichetta sulla mappa. */
  label: string;
  agency: string;
  kind: "ephemeris" | "lagrange";
  lagrange?: "L1" | "L2";
  blurb: string;
};

export const PROBES: Probe[] = [
  { id: "parker", name: "Parker Solar Probe", label: "Parker Solar Probe", agency: "NASA", kind: "ephemeris",
    blurb: "Passa a circa 6 milioni di km dal Sole ogni 88 giorni: è l'oggetto costruito dall'uomo più vicino alla nostra stella." },
  { id: "europa-clipper", name: "Europa Clipper", label: "Europa Clipper", agency: "NASA", kind: "ephemeris",
    blurb: "Va verso Giove, dove arriverà nel 2030 per studiare l'oceano nascosto sotto il ghiaccio di Europa." },
  { id: "psyche", name: "Psyche", label: "Psyche", agency: "NASA", kind: "ephemeris",
    blurb: "Raggiungerà nel 2029 l'asteroide metallico (16) Psyche, nella fascia principale." },
  { id: "lucy", name: "Lucy", label: "Lucy", agency: "NASA", kind: "ephemeris",
    blurb: "Visita gli asteroidi Troiani di Giove, resti dei primi tempi del Sistema solare." },
  { id: "new-horizons", name: "New Horizons", label: "New Horizons", agency: "NASA", kind: "ephemeris",
    blurb: "Ha sorvolato Plutone nel 2015 e Arrokoth nel 2019: ora esplora la fascia di Kuiper." },
  { id: "voyager-1", name: "Voyager 1", label: "Voyager 1", agency: "NASA", kind: "ephemeris",
    blurb: "Lanciata nel 1977, è l'oggetto umano più lontano dalla Terra: è nello spazio interstellare dal 2012." },
  { id: "voyager-2", name: "Voyager 2", label: "Voyager 2", agency: "NASA", kind: "ephemeris",
    blurb: "Unica sonda ad aver visitato Urano e Nettuno; è nello spazio interstellare dal 2018." },
  { id: "jwst", name: "James Webb Space Telescope", label: "JWST · L2", agency: "NASA · ESA · CSA", kind: "lagrange", lagrange: "L2",
    blurb: "Telescopio a infrarossi nel punto L2, 1,5 milioni di km dalla Terra dal lato opposto al Sole." },
  { id: "soho", name: "SOHO", label: "SOHO · L1", agency: "ESA · NASA", kind: "lagrange", lagrange: "L1",
    blurb: "Osserva il Sole senza pause dal punto L1, 1,5 milioni di km dalla Terra verso il Sole." },
];

export const PROBE_BY_ID: Record<ProbeId, Probe> = Object.fromEntries(PROBES.map((p) => [p.id, p])) as Record<ProbeId, Probe>;

/** Distanza di L1 e L2 dalla Terra: 1,5 milioni di km. */
export const LAGRANGE_AU = 1_500_000 / AU_KM;

const PROBE_T0 = Date.parse(PROBE_EPHEMERIS_START);

/** Interpola la tabella Horizons (lineare tra campioni); prima dell'inizio resta il primo punto, dopo la fine
 * le rotte di fuga proseguono in linea retta e le altre restano sull'ultimo punto. */
export function tablePosition(key: string, date: Date): HelioState | null {
  const tab = PROBE_EPHEMERIS[key];
  if (!tab) return null;
  const n = tab.xyz.length / 3;
  const stepMs = tab.step * 86_400_000;
  const f = (date.getTime() - PROBE_T0) / stepMs;
  const at = (i: number) => [tab.xyz[3 * i], tab.xyz[3 * i + 1], tab.xyz[3 * i + 2]];
  if (f <= 0) {
    const [x, y, z] = at(0);
    return toState(x, y, z);
  }
  if (f >= n - 1) {
    const [x1, y1, z1] = at(n - 1);
    if (!tab.escape) return toState(x1, y1, z1);
    const [x0, y0, z0] = at(n - 2);
    const e = f - (n - 1);
    return toState(x1 + (x1 - x0) * e, y1 + (y1 - y0) * e, z1 + (z1 - z0) * e);
  }
  const i = Math.floor(f);
  const u = f - i;
  const [x0, y0, z0] = at(i);
  const [x1, y1, z1] = at(i + 1);
  return toState(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u);
}

/** horizons = dentro la tabella; estrapolata = fuori dal periodo coperto (posizione indicativa); calcolata = L1/L2. */
export type ProbeSource = "horizons" | "estrapolata" | "calcolata";
export type ProbeState = HelioState & { id: ProbeId; source: ProbeSource };

/** La data cade nel periodo coperto dalla tabella della sonda? */
export function inTableCoverage(key: string, date: Date): boolean {
  const tab = PROBE_EPHEMERIS[key];
  if (!tab) return false;
  const t = date.getTime();
  return t >= PROBE_T0 && t <= PROBE_T0 + (tab.xyz.length / 3 - 1) * tab.step * 86_400_000;
}

/** Posizione eliocentrica di una sonda: tabella Horizons, oppure L1/L2 calcolati dalla posizione della Terra. */
export function probeState(id: ProbeId, date: Date): ProbeState | null {
  const probe = PROBE_BY_ID[id];
  if (!probe) return null;
  if (probe.kind === "lagrange") {
    const e = helioState(Body.Earth, date);
    const sign = probe.lagrange === "L2" ? 1 : -1;
    const k = 1 + (sign * LAGRANGE_AU) / e.rAu;
    return { ...toState(e.x * k, e.y * k, e.z * k), id, source: "calcolata" };
  }
  const s = tablePosition(id, date);
  return s ? { ...s, id, source: inTableCoverage(id, date) ? "horizons" : "estrapolata" } : null;
}

/** Distanza dalla Terra (UA) di un punto eliocentrico. */
export function distanceFromEarthAu(s: HelioState, date: Date): number {
  const e = helioState(Body.Earth, date);
  return Math.hypot(s.x - e.x, s.y - e.y, s.z - e.z);
}

/** Raggio normalizzato disegnato: oltre EDGE_F il corpo resta sul bordo (fuori scala). */
export function drawRadius(rAu: number, mode: SolarScale): { f: number; offScale: boolean } {
  const f = scaleRadius(rAu, mode);
  return f > EDGE_F ? { f: EDGE_F, offScale: true } : { f, offScale: false };
}

/* ---------------------------------------------------------------- etichette senza sovrapposizioni */

export type LabelBox = { x: number; y: number; w: number; h: number };

export type LabelItem = {
  id: string;
  /** Posizione del marcatore e suo raggio. */
  x: number;
  y: number;
  r: number;
  w: number;
  h: number;
  /** Più alto = più importante: se non c'è posto, le etichette meno importanti si nascondono. */
  prio: number;
  /** Se le posizioni attorno al marcatore sono occupate, prova anche più lontano (testo Astro del pianeta scelto). */
  far?: boolean;
};

const overlap = (a: LabelBox, b: LabelBox, pad = 3) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

export type PlacedLabel = LabelBox & {
  /** Punto da cui parte l'eventuale linea di richiamo (bordo del marcatore verso l'etichetta). */
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
};

export type LabelOptions = {
  /** Tratti delle orbite: le etichette li evitano, così non ci si appoggiano sopra. */
  lines?: { x: number; y: number }[][];
  /** Rettangoli da non coprire (interfaccia, fascia dei comandi). */
  obstacles?: LabelBox[];
  /** Distanza massima, dal bordo del marcatore, delle posizioni «lontane» con linea di richiamo. */
  farMax?: number;
};


/** Lunghezza dei tratti di orbita dentro il rettangolo (campionamento), in pixel. */
function lineLengthInBox(lines: { x: number; y: number }[][], b: LabelBox, pad = 1.5): number {
  const bx0 = b.x - pad;
  const by0 = b.y - pad;
  const bx1 = b.x + b.w + pad;
  const by1 = b.y + b.h + pad;
  let total = 0;
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const p = line[i - 1];
      const q = line[i];
      if (Math.max(p.x, q.x) < bx0 || Math.min(p.x, q.x) > bx1 || Math.max(p.y, q.y) < by0 || Math.min(p.y, q.y) > by1) continue;
      const n = 6;
      for (let j = 0; j < n; j += 1) {
        const t = (j + 0.5) / n;
        const x = p.x + (q.x - p.x) * t;
        const y = p.y + (q.y - p.y) * t;
        if (x >= bx0 && x <= bx1 && y >= by0 && y <= by1) total += Math.hypot(q.x - p.x, q.y - p.y) / n;
      }
    }
  }
  return total;
}

/**
 * Sceglie per ogni etichetta (dalla più importante) la posizione attorno al marcatore con il costo più basso.
 * Vincoli rigidi: dentro l'area, mai sopra un'altra etichetta, un marcatore o un ostacolo.
 * Costi: distanza dal marcatore, tratti di orbita sotto il testo (peso alto), preferenza per destra/sinistra/sopra/sotto.
 * Se vicino non c'è posto si va più lontano con una linea di richiamo; se non c'è posto affatto l'etichetta si nasconde.
 */
export function placeLabels(items: LabelItem[], area: LabelBox, opts: LabelOptions = {}): Map<string, PlacedLabel> {
  const obstacles = opts.obstacles ?? [];
  const lines = opts.lines ?? [];
  const farMax = opts.farMax ?? 64;
  const placed = new Map<string, PlacedLabel>();
  const taken: LabelBox[] = [...obstacles];
  taken.push(...items.map((it) => ({ x: it.x - it.r - 3, y: it.y - it.r - 3, w: 2 * it.r + 6, h: 2 * it.r + 6 })));
  const sorted = [...items].sort((a, b) => b.prio - a.prio);
  const inside = (b: LabelBox) => b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h;

  for (const it of sorted) {
    const own = { x: it.x - it.r - 3, y: it.y - it.r - 3, w: 2 * it.r + 6, h: 2 * it.r + 6 };
    const isOwn = (t: LabelBox) => t.x === own.x && t.y === own.y && t.w === own.w && t.h === own.h;
    const free = (c: LabelBox) => inside(c) && !overlap(c, own, 0) && !taken.some((t) => !isOwn(t) && overlap(c, t));
    const maxD = it.far ? Math.max(farMax, 110) : farMax;
    let best: { box: LabelBox; cost: number; d: number } | null = null;
    for (let d = 3; d <= maxD; d += d < 16 ? 3 : 6) {
      const g = it.r + d;
      for (let a = 0; a < 360; a += 15) {
        const ang = (a * Math.PI) / 180;
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const half = (Math.abs(ux) * it.w) / 2 + (Math.abs(uy) * it.h) / 2;
        const cx = it.x + ux * (g + half);
        const cy = it.y + uy * (g + half);
        const c = { x: cx - it.w / 2, y: cy - it.h / 2, w: it.w, h: it.h };
        if (!free(c)) continue;
        // preferenza di direzione: destra (0°) e sinistra, poi sopra e sotto, poi le diagonali
        const cardinal = a % 90 === 0 ? (a === 0 || a === 180 ? 0 : 2) : a % 45 === 0 ? 4 : 6;
        const cost = d * 2.2 + cardinal + lineLengthInBox(lines, c) * 0.7;
        if (!best || cost < best.cost - 1e-9) best = { box: c, cost, d };
      }
      // appena una corona ha una posizione libera e senza orbite, non serve andare più lontano… salvo che la successiva migliori
      if (best && best.d <= d - 12 && d > 16) break;
    }
    if (!best) continue;
    let leader: PlacedLabel["leader"] = null;
    if (best.d >= 16) {
      const c = best.box;
      const cx = c.x + c.w / 2;
      const cy = c.y + c.h / 2;
      let vx = cx - it.x;
      let vy = cy - it.y;
      const len = Math.hypot(vx, vy) || 1;
      vx /= len;
      vy /= len;
      const ex = Math.abs(vx) > 1e-6 ? c.w / 2 / Math.abs(vx) : Infinity;
      const ey = Math.abs(vy) > 1e-6 ? c.h / 2 / Math.abs(vy) : Infinity;
      const e = Math.min(ex, ey);
      leader = { x1: it.x + vx * (it.r + 2), y1: it.y + vy * (it.r + 2), x2: cx - vx * (e + 2), y2: cy - vy * (e + 2) };
    }
    placed.set(it.id, { ...best.box, leader });
    taken.push(best.box);
  }
  return placed;
}
