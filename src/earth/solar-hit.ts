/**
 * v33 · Hit test della vista Sistema solare (logica pura, senza DOM).
 *
 * Un tocco o un clic si risolve sempre qui, in coordinate di schermo. Ordine di priorità:
 * 1. dentro il disco disegnato di un corpo principale (pianeti, Sole, lune): vince il centro più vicino
 *    (una luna dentro il proprio disco vince sul margine esterno del pianeta vicino);
 * 2. etichetta cliccabile (riquadro piazzato da placeLabels) di pianeti, Sole e lune (così toccare un'etichetta
 *    su telefono non viene «rubato» dal margine invisibile di un pianeta vicino);
 * 3. margine sensibile (planetHitRadius) di pianeti, Sole e lune;
 * 4. missioni, gruppo dei satelliti e satelliti lontani (disco, poi etichetta).
 */

export type HitKind = "sun" | "planet" | "moon" | "probe" | "cluster" | "far";

export type HitBody = { key: string; kind: HitKind; x: number; y: number; /** raggio disegnato in px */ r: number };

export type HitLabel = { key: string; kind: HitKind; x: number; y: number; w: number; h: number };

export type HitOptions = {
  /** Raggio minimo della zona di un pianeta/Sole (px). */
  minPlanetR?: number;
  /** Margine oltre il disco disegnato (px). */
  planetPad?: number;
  /** Raggio minimo della zona di una luna (px). */
  minMoonR?: number;
  /** Raggio della zona di una missione (px). */
  probeR?: number;
  /** Margine attorno alle etichette (px). */
  labelPad?: number;
};

export type HitResult = { key: string; kind: HitKind; via: "body" | "label" };

const isMajor = (k: HitKind) => k === "planet" || k === "sun" || k === "moon";

/** Raggio della zona sensibile di un pianeta (o del Sole). */
export function planetHitRadius(r: number, opts: HitOptions = {}): number {
  const { minPlanetR = 14, planetPad = 6 } = opts;
  return Math.max(r + planetPad, minPlanetR);
}

/** Raggio della zona sensibile di una luna. */
export function moonHitRadius(r: number, opts: HitOptions = {}): number {
  const { minMoonR = 12, planetPad = 6 } = opts;
  return Math.max(r + planetPad, minMoonR);
}

export function pickTarget(x: number, y: number, bodies: HitBody[], labels: HitLabel[] = [], opts: HitOptions = {}): HitResult | null {
  const { probeR = 10, labelPad = 3 } = opts;
  const bodyR = (b: HitBody) => (b.kind === "moon" ? moonHitRadius(b.r, opts) : planetHitRadius(b.r, opts));

  // 1 · dentro il disco disegnato (r + 1 px) dei corpi principali: vince il più vicino al centro
  //     (a parità di disco, un corpo piccolo come una luna o un pianeta piccolo vicino a uno grande non viene rubato).
  let inside: { b: HitBody; score: number } | null = null;
  for (const b of bodies) {
    if (!isMajor(b.kind)) continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > b.r + 1) continue;
    // Se dentro il disco, un disco più piccolo (es. Luna davanti o accanto) ha precedenza se molto vicino al suo centro
    const score = d - b.r;
    if (!inside || score < inside.score) inside = { b, score };
  }
  if (inside) return { key: inside.b.key, kind: inside.b.kind, via: "body" };

  // 2 · etichette cliccabili dei corpi principali (prima dei margini invisibili, così su telefono il tap sull'etichetta è esatto)
  const inLabel = (l: HitLabel) => x >= l.x - labelPad && x <= l.x + l.w + labelPad && y >= l.y - labelPad && y <= l.y + l.h + labelPad;
  const lm = labels.find((l) => isMajor(l.kind) && inLabel(l));
  if (lm) return { key: lm.key, kind: lm.kind, via: "label" };

  // 3 · margine sensibile dei corpi principali (pianeti, Sole, lune)
  let nearMajor: { b: HitBody; score: number } | null = null;
  for (const b of bodies) {
    if (!isMajor(b.kind)) continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > bodyR(b)) continue;
    const score = d - b.r;
    if (!nearMajor || score < nearMajor.score) nearMajor = { b, score };
  }
  if (nearMajor) return { key: nearMajor.b.key, kind: nearMajor.b.kind, via: "body" };

  // 4 · missioni e satelliti: il più vicino entro probeR
  let bp: { b: HitBody; d: number } | null = null;
  for (const b of bodies) {
    if (isMajor(b.kind)) continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > Math.max(probeR, b.r + 4)) continue;
    if (!bp || d < bp.d) bp = { b, d };
  }
  if (bp) return { key: bp.b.key, kind: bp.b.kind, via: "body" };

  // 5 · etichette delle missioni
  const lo = labels.find((l) => !isMajor(l.kind) && inLabel(l));
  if (lo) return { key: lo.key, kind: lo.kind, via: "label" };
  return null;
}

/** Pianeta (o Sole) più vicino al punto (doppio clic in uno spazio vuoto): entro maxPx dal bordo del disco. */
export function nearestPlanet(x: number, y: number, bodies: HitBody[], maxPx = 40): string | null {
  let best: string | null = null;
  let bd = maxPx;
  for (const b of bodies) {
    if (b.kind !== "planet" && b.kind !== "sun") continue;
    const d = Math.hypot(x - b.x, y - b.y) - Math.min(b.r, 300);
    if (d < bd) {
      bd = d;
      best = b.key;
    }
  }
  return best;
}

/** Doppio clic: due clic entro ms millisecondi e px pixel. */
export const DBL_MS = 320;
export const DBL_PX = 30;
export function isDoubleClick(prev: { t: number; x: number; y: number } | null, t: number, x: number, y: number): boolean {
  return !!prev && t - prev.t >= 0 && t - prev.t < DBL_MS && Math.hypot(x - prev.x, y - prev.y) < DBL_PX;
}
