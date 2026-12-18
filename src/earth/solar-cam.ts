/**
 * v32/v37 · Camera del Sistema solare: stato 3D, orientamento a quaternione 360°, voli SLERP e transizione Terra ⇄ Sistema solare.
 * Logica pura (testata).
 */
import {
  basisFromQuat,
  cameraBasis,
  eulerFromQuat,
  orbitQuat,
  quatFromEuler,
  slerpQuat,
  type Basis3,
  type Quat,
} from "./solar.ts";

export type Cam = {
  tx: number;
  /** v37 · quota eclittica del target (0 sul piano eclittico). */
  ty?: number;
  tz: number;
  dist: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** v37 · orientamento come quaternione unitario [x, y, z, w] per rotazione 360° libera senza gimbal lock. */
  q?: Quat;
  whole: number;
  stage: number;
};

export type Flight = { from: Cam; to: Cam; start: number; ms: number; /** Distanza intermedia (arco) o null = interpolazione diretta. */ mid: number | null };

/** Quaternione effettivo della camera (deriva da yaw/pitch/roll se q non è presente). */
export function camQuat(c: Pick<Cam, "yaw" | "pitch" | "roll" | "q">): Quat {
  return c.q ?? quatFromEuler(c.yaw, c.pitch, c.roll);
}

/** Base ortonormale della camera (destra, alto, verso la camera). */
export function camBasis(c: Pick<Cam, "yaw" | "pitch" | "roll" | "q">): Basis3 {
  return basisFromQuat(camQuat(c));
}

/** Restituisce una copia di Cam con il quaternione aggiornato e yaw/pitch/roll sincronizzati. */
export function withQuat(c: Cam, q: Quat): Cam {
  const { yaw, pitch, roll } = eulerFromQuat(q);
  return { ...c, q, yaw, pitch, roll };
}

/** v37 · Rotazione libera a 360° sugli assi locali della camera (passa sopra e sotto i poli senza gimbal lock). */
export function orbitCam(c: Cam, dYawDeg: number, dPitchDeg: number): Cam {
  return withQuat(c, orbitQuat(camQuat(c), dYawDeg, dPitchDeg));
}

/** Easing lento all'inizio e alla fine (smootherstep). */
export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Interpolazione dell'angolo per la via più corta (gradi). */
export function lerpAngle(a: number, b: number, t: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * t;
}

/**
 * Prepara un volo. Se i due punti sono lontani rispetto alle distanze della camera, la camera si allontana a metà volo
 * (arco), così il passaggio resta leggibile; altrimenti la distanza varia in modo monotono (logaritmico).
 */
export function makeFlight(from: Cam, to: Cam, ms: number, start: number): Flight {
  const span = Math.hypot(to.tx - from.tx, (to.ty ?? 0) - (from.ty ?? 0), to.tz - from.tz);
  const need = span * 1.6;
  const mid = need > Math.max(from.dist, to.dist) * 1.05 ? need : null;
  return { from, to, start, ms, mid };
}

/** Camera del volo all'istante now. Restituisce anche la frazione di tempo trascorsa (1 = arrivato). */
export function flightAt(f: Flight, now: number): { cam: Cam; t: number } {
  const t = f.ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - f.start) / f.ms));
  const e = ease(t);
  const { from: A, to: B } = f;
  const lA = Math.log(A.dist), lB = Math.log(B.dist);
  let dist: number;
  let w: number;
  if (f.mid) {
    const lM = Math.log(f.mid);
    dist = Math.exp((1 - e) * (1 - e) * lA + 2 * e * (1 - e) * lM + e * e * lB);
    w = e;
  } else {
    dist = Math.exp(lerp(lA, lB, e));
    w = Math.abs(B.dist - A.dist) > 1e-9 * Math.max(A.dist, B.dist) ? (dist - A.dist) / (B.dist - A.dist) : e;
  }
  w = Math.min(1, Math.max(0, w));
  const q = slerpQuat(camQuat(A), camQuat(B), e);
  const eu = eulerFromQuat(q);
  // Se entrambi gli estremi usano Euler senza q (es. test storici con pitch/yaw semplici), mantieni la continuità di yaw/pitch.
  const useQuat = Boolean(A.q || B.q);
  return {
    t,
    cam: {
      tx: lerp(A.tx, B.tx, w),
      ty: lerp(A.ty ?? 0, B.ty ?? 0, w),
      tz: lerp(A.tz, B.tz, w),
      dist,
      yaw: useQuat ? eu.yaw : lerpAngle(A.yaw, B.yaw, e),
      pitch: useQuat ? eu.pitch : lerp(A.pitch, B.pitch, e),
      roll: useQuat ? eu.roll : lerpAngle(A.roll, B.roll, e),
      q,
      whole: lerp(A.whole, B.whole, w),
      stage: lerp(A.stage, B.stage, w),
    },
  };
}

/** Distanza della camera che inquadra un'estensione (raggio, unità f) al rapporto «fill» del lato minore dell'area. */
export function distForExtent(extentF: number, focalPx: number, minSidePx: number, fill = 0.38): number {
  return (extentF * focalPx) / Math.max(1, fill * minSidePx);
}

/* ---------------------------------------------------------------- transizione dal globo */

/** Vista del globo (engine): direzione della camera in coordinate del globo (Y = nord), distanza in raggi terrestri. */
export type GlobeCam = { px: number; py: number; pz: number; dist: number; fovDeg: number; height: number };

const DEG = Math.PI / 180;
type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Matrice (righe) che porta un vettore del globo (x = lat 0 lon 0, y = nord, z = −lon 90°E) nel mondo della scena,
 * dato il tempo siderale di Greenwich (ore) e l'obliquità dell'eclittica (gradi).
 */
export function globeToWorld(gmstHours: number, obliquityDeg: number) {
  const th = gmstHours * 15 * DEG, e = obliquityDeg * DEG;
  return (v: V3): V3 => {
    const X = v[0], Y = -v[2], Z = v[1];
    const xq = X * Math.cos(th) - Y * Math.sin(th);
    const yq = X * Math.sin(th) + Y * Math.cos(th);
    const zq = Z;
    const ye = yq * Math.cos(e) + zq * Math.sin(e);
    const ze = -yq * Math.sin(e) + zq * Math.cos(e);
    return [xq, ze, -ye];
  };
}

/**
 * Camera della scena che riproduce la vista del globo: stessa direzione di osservazione, stesso nord in alto (roll),
 * stessa grandezza apparente della Terra (focale della scena focalPx, raggio della Terra nella scena earthRF).
 */
export function camFromGlobe(
  g: GlobeCam,
  toWorld: (v: V3) => V3,
  earth: { X: number; Y?: number; Z: number },
  earthRF: number,
  focalPx: number,
): Cam {
  const b = nrm(toWorld(nrm([g.px, g.py, g.pz])));
  const pitch = Math.asin(Math.max(-1, Math.min(1, b[1]))) / DEG;
  const yaw = Math.atan2(b[0], b[2]) / DEG;
  const north = nrm(toWorld([0, 1, 0]));
  const { right, up } = cameraBasis(yaw, pitch);
  const np = nrm([north[0] - b[0] * dot(north, b), north[1] - b[1] * dot(north, b), north[2] - b[2] * dot(north, b)]);
  const roll = Math.atan2(-dot(np, right as unknown as V3), dot(np, up as unknown as V3)) / DEG;
  const fg = g.height / 2 / Math.tan((g.fovDeg / 2) * DEG);
  const q = quatFromEuler(yaw, pitch, roll);
  return { tx: earth.X, ty: earth.Y ?? 0, tz: earth.Z, dist: g.dist * earthRF * (focalPx / fg), yaw, pitch, roll, q, whole: 0, stage: 1 };
}

/* ---------------------------------------------------------------- v33/v37 · inerzia e smorzamento camera */

export type CamVel = {
  /** Velocità di rotazione yaw (gradi/s). */
  dYaw: number;
  /** Velocità di inclinazione pitch (gradi/s). */
  dPitch: number;
  /** Velocità di zoom logaritmico d(ln dist)/dt (1/s). */
  dLogDist: number;
  /** Velocità di spostamento tx, ty, tz (unità f/s). */
  dTx: number;
  dTy?: number;
  dTz: number;
};

export const ZERO_VEL: CamVel = { dYaw: 0, dPitch: 0, dLogDist: 0, dTx: 0, dTy: 0, dTz: 0 };

export type DampLimits = {
  dMin: number;
  dMax: number;
  pitchMin: number;
  pitchMax: number;
  /** v37 · se true, orbita libera a 360° con quaternione (nessun blocco su pitchMin/pitchMax). */
  freeOrbit?: boolean;
  /** Costante di decadimento esponenziale (1/s). Default 10 (~0,25 s). */
  lambda?: number;
};

/**
 * Avanza la camera con smorzamento esponenziale indipendente dal frame rate.
 * Restituisce active = false quando tutte le velocità sono sotto soglia.
 */
export function stepDamping(
  cam: Cam,
  vel: CamVel,
  dtSec: number,
  limits: DampLimits,
): { cam: Cam; vel: CamVel; active: boolean } {
  const dt = Math.min(0.05, Math.max(0, dtSec));
  if (dt <= 0) return { cam, vel, active: false };
  const lambda = limits.lambda ?? 10;
  const decay = Math.exp(-lambda * dt);
  const k = (1 - decay) / lambda;

  const rawDist = cam.dist * Math.exp(vel.dLogDist * k);
  const nextDist = Math.min(limits.dMax, Math.max(limits.dMin, rawDist));
  const nextTx = cam.tx + vel.dTx * k;
  const nextTy = (cam.ty ?? 0) + (vel.dTy ?? 0) * k;
  const nextTz = cam.tz + vel.dTz * k;

  let nextCam: Cam;
  let pitchHit = false;
  if (limits.freeOrbit) {
    nextCam = orbitCam({ ...cam, dist: nextDist, tx: nextTx, ty: nextTy, tz: nextTz }, vel.dYaw * k, vel.dPitch * k);
  } else {
    const nextYaw = cam.yaw + vel.dYaw * k;
    const rawPitch = cam.pitch + vel.dPitch * k;
    const nextPitch = Math.min(limits.pitchMax, Math.max(limits.pitchMin, rawPitch));
    pitchHit = rawPitch !== nextPitch;
    nextCam = { ...cam, yaw: nextYaw, pitch: nextPitch, dist: nextDist, tx: nextTx, ty: nextTy, tz: nextTz };
  }

  const nextVel: CamVel = {
    dYaw: Math.abs(vel.dYaw * decay) < 0.08 ? 0 : vel.dYaw * decay,
    dPitch: pitchHit || Math.abs(vel.dPitch * decay) < 0.08 ? 0 : vel.dPitch * decay,
    dLogDist: rawDist !== nextDist || Math.abs(vel.dLogDist * decay) < 0.004 ? 0 : vel.dLogDist * decay,
    dTx: Math.abs(vel.dTx * decay) < 1e-5 ? 0 : vel.dTx * decay,
    dTy: Math.abs((vel.dTy ?? 0) * decay) < 1e-5 ? 0 : (vel.dTy ?? 0) * decay,
    dTz: Math.abs(vel.dTz * decay) < 1e-5 ? 0 : vel.dTz * decay,
  };
  const active =
    nextVel.dYaw !== 0 ||
    nextVel.dPitch !== 0 ||
    nextVel.dLogDist !== 0 ||
    nextVel.dTx !== 0 ||
    (nextVel.dTy ?? 0) !== 0 ||
    nextVel.dTz !== 0;

  return {
    cam: nextCam,
    vel: active ? nextVel : ZERO_VEL,
    active,
  };
}

/* ---------------------------------------------------------------- v33b/v37 · zoom + pan atomici 360° */

export function applyZoomAt(
  cam: Cam,
  center: { cx: number; cy: number },
  focal: number,
  sx: number,
  sy: number,
  factor: number,
  dMin: number,
  dMax: number,
  lockedFocus: boolean,
): Cam {
  const d2 = Math.min(dMax, Math.max(dMin, cam.dist / factor));
  if (lockedFocus) return { ...cam, dist: d2 };
  const { right, up } = camBasis(cam);
  const ux = (sx - center.cx) / focal;
  const uy = -(sy - center.cy) / focal;
  // Sposta il target sul piano focale perpendicolare alla vista: funziona a 360° senza singolarità sull'eclittica.
  const shift = cam.dist - d2;
  return {
    ...cam,
    dist: d2,
    tx: cam.tx + (right[0] * ux + up[0] * uy) * shift,
    ty: (cam.ty ?? 0) + (right[1] * ux + up[1] * uy) * shift,
    tz: cam.tz + (right[2] * ux + up[2] * uy) * shift,
    stage: 0,
  };
}

export function applyPanBy(cam: Cam, focal: number, dx: number, dy: number): Cam {
  const { right, up } = camBasis(cam);
  const s = cam.dist / focal;
  return {
    ...cam,
    tx: cam.tx - (right[0] * dx - up[0] * dy) * s,
    ty: (cam.ty ?? 0) - (right[1] * dx - up[1] * dy) * s,
    tz: cam.tz - (right[2] * dx - up[2] * dy) * s,
  };
}
