/**
 * v32b · Hit test della vista Sistema solare (logica pura, senza DOM).
 *
 * Un tocco o un clic si risolve sempre qui, in coordinate di schermo, e non con le zone sensibili SVG sovrapposte
 * (che premiavano l'ultimo elemento disegnato: le missioni stavano sopra i pianeti). Ordine di priorità:
 * 1. disco del pianeta (raggio disegnato + margine, almeno minPlanetR px): vince il centro più vicino;
 * 2. etichetta cliccabile (riquadro piazzato da placeLabels) di pianeti, missioni e Sole;
 * 3. missioni, gruppo dei satelliti e satelliti lontani (raggio piccolo).
 * Il Sole non ha una scheda: non è un bersaglio.
 */

export type HitKind = "planet" | "probe" | "cluster" | "far";

export type HitBody = { key: string; kind: HitKind; x: number; y: number; /** raggio disegnato in px */ r: number };

export type HitLabel = { key: string; kind: HitKind; x: number; y: number; w: number; h: number };

export type HitOptions = {
  /** Raggio minimo della zona di un pianeta (px). */
  minPlanetR?: number;
  /** Margine oltre il disco disegnato (px). */
  planetPad?: number;
  /** Raggio della zona di una missione (px). */
  probeR?: number;
  /** Margine attorno alle etichette (px). */
  labelPad?: number;
};

export type HitResult = { key: string; kind: HitKind; via: "body" | "label" };

/** Raggio della zona sensibile di un pianeta. */
export function planetHitRadius(r: number, opts: HitOptions = {}): number {
  const { minPlanetR = 14, planetPad = 6 } = opts;
  return Math.max(r + planetPad, minPlanetR);
}

export function pickTarget(x: number, y: number, bodies: HitBody[], labels: HitLabel[] = [], opts: HitOptions = {}): HitResult | null {
  const { probeR = 10, labelPad = 3 } = opts;
  // 1 · pianeti: distanza dal bordo del disco (dentro il disco = negativa), così un pianeta grande non «ruba»
  // il tocco a un pianeta piccolo vicino e, a parità, vince il centro più vicino.
  let best: { b: HitBody; score: number } | null = null;
  for (const b of bodies) {
    if (b.kind !== "planet") continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > planetHitRadius(b.r, opts)) continue;
    const score = d <= b.r ? d - b.r - 1e6 : d - b.r;
    if (!best || score < best.score) best = { b, score };
  }
  if (best) return { key: best.b.key, kind: "planet", via: "body" };
  // 2 · etichette (prima i pianeti, poi le altre); dentro il riquadro con un piccolo margine
  const inLabel = (l: HitLabel) => x >= l.x - labelPad && x <= l.x + l.w + labelPad && y >= l.y - labelPad && y <= l.y + l.h + labelPad;
  const lp = labels.find((l) => l.kind === "planet" && inLabel(l));
  if (lp) return { key: lp.key, kind: lp.kind, via: "label" };
  // 3 · missioni e satelliti: il più vicino entro probeR
  let bp: { b: HitBody; d: number } | null = null;
  for (const b of bodies) {
    if (b.kind === "planet") continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > Math.max(probeR, b.r + 4)) continue;
    if (!bp || d < bp.d) bp = { b, d };
  }
  if (bp) return { key: bp.b.key, kind: bp.b.kind, via: "body" };
  const lo = labels.find((l) => l.kind !== "planet" && inLabel(l));
  if (lo) return { key: lo.key, kind: lo.kind, via: "label" };
  return null;
}

/** Pianeta più vicino al punto (doppio clic in uno spazio vuoto): entro maxPx dal bordo del disco. */
export function nearestPlanet(x: number, y: number, bodies: HitBody[], maxPx = 40): string | null {
  let best: string | null = null;
  let bd = maxPx;
  for (const b of bodies) {
    if (b.kind !== "planet") continue;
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
