/**
 * v32 · Corpi del Sistema solare in 3D: raggi reali, anelli, lune principali, poli di rotazione e scala delle dimensioni.
 * Logica pura (nessun three.js né DOM), provata in src/earth/bodies.test.ts.
 *
 * Fonti:
 *  - Raggi equatoriali, schiacciamento, rotazione siderale: NASA NSSDC Planetary Fact Sheets
 *    (https://nssdc.gsfc.nasa.gov/planetary/factsheet/) e Sun Fact Sheet (raggio fotosferico IAU 695.700 km).
 *  - Lune (raggio medio, semiasse maggiore, periodo siderale): NASA NSSDC e JPL Solar System Dynamics,
 *    «Planetary Satellite Physical Parameters / Mean Orbital Parameters» (https://ssd.jpl.nasa.gov/sats/).
 *  - Anelli (raggi interno ed esterno dal centro del pianeta): NASA NSSDC Ring Fact Sheets
 *    (Jupiter, Saturn, Uranus, Neptune Rings).
 *  - Poli nord di rotazione (ascensione retta e declinazione J2000): IAU WGCCRE 2015 (Archinal et al. 2018).
 */
import { AU_KM, NEPTUNE_AU, scaleRadius, type PlanetId, type SolarScale } from "./solar.ts";

export type RingBand = { name: string; innerKm: number; outerKm: number; /** Opacità indicativa (anelli tenui ≈ 0,1). */ opacity: number };

export type BodyPhys = {
  id: PlanetId | "sole";
  /** Raggio equatoriale, km. */
  radiusKm: number;
  /** Schiacciamento polare (1 − r_polare/r_equatoriale). */
  flattening: number;
  /** Rotazione siderale in ore (negativa = retrograda). */
  rotationH: number;
  /** Polo nord di rotazione, J2000 equatoriale (gradi). */
  poleRa: number;
  poleDec: number;
  /** Texture in public/textures (nome senza estensione) o null = materiale procedurale. */
  texture: string | null;
  /** Variante leggera da 1024 px (telefono, scena lontana). */
  texture1k?: boolean;
  color: string;
  /** Alone atmosferico: colore e intensità (null = nessuno). */
  atmosphere: { color: string; strength: number; scale: number } | null;
  rings: RingBand[];
};

export const SUN_RADIUS_KM = 695_700;

export const SUN: BodyPhys = {
  id: "sole", radiusKm: SUN_RADIUS_KM, flattening: 0, rotationH: 609.12, poleRa: 286.13, poleDec: 63.87,
  texture: "sun", color: "#ffc857", atmosphere: null, rings: [],
};

export const BODIES: Record<PlanetId, BodyPhys> = {
  mercurio: { id: "mercurio", radiusKm: 2440.5, flattening: 0, rotationH: 1407.6, poleRa: 281.01, poleDec: 61.41, texture: "mercury", texture1k: true, color: "#a9a29a", atmosphere: null, rings: [] },
  venere: { id: "venere", radiusKm: 6051.8, flattening: 0, rotationH: -5832.6, poleRa: 272.76, poleDec: 67.16, texture: "venus", color: "#e3c27c", atmosphere: { color: "#ffd9a0", strength: 0.9, scale: 1.035 }, rings: [] },
  terra: { id: "terra", radiusKm: 6378.1, flattening: 0.00335, rotationH: 23.9345, poleRa: 0, poleDec: 90, texture: "earth", color: "#4f9be0", atmosphere: { color: "#6fb4ff", strength: 0.85, scale: 1.03 }, rings: [] },
  marte: { id: "marte", radiusKm: 3396.2, flattening: 0.00589, rotationH: 24.6229, poleRa: 317.68, poleDec: 52.89, texture: "mars", texture1k: true, color: "#d0684a", atmosphere: { color: "#f0a080", strength: 0.35, scale: 1.02 }, rings: [] },
  giove: {
    id: "giove", radiusKm: 71_492, flattening: 0.06487, rotationH: 9.925, poleRa: 268.06, poleDec: 64.5, texture: "jupiter", texture1k: true, color: "#d8b48a",
    atmosphere: { color: "#f3dcc0", strength: 0.35, scale: 1.02 },
    rings: [
      { name: "Anello principale", innerKm: 122_500, outerKm: 129_000, opacity: 0.22 },
      { name: "Anelli Gossamer", innerKm: 129_000, outerKm: 226_000, opacity: 0.06 },
    ],
  },
  saturno: {
    id: "saturno", radiusKm: 60_268, flattening: 0.09796, rotationH: 10.656, poleRa: 40.59, poleDec: 83.54, texture: "saturn", texture1k: true, color: "#e2cf9b",
    atmosphere: { color: "#f5e6bf", strength: 0.3, scale: 1.02 },
    // Anelli principali: dal bordo interno dell'anello C al bordo esterno dell'anello A (2,27 raggi di Saturno).
    rings: [{ name: "Anelli C, B, A", innerKm: 74_658, outerKm: 136_775, opacity: 0.9 }],
  },
  urano: {
    id: "urano", radiusKm: 25_559, flattening: 0.02293, rotationH: -17.24, poleRa: 257.31, poleDec: -15.18, texture: "uranus", color: "#9fd8e0",
    atmosphere: { color: "#bff0f5", strength: 0.45, scale: 1.025 },
    rings: [{ name: "Anelli 6 … ε", innerKm: 41_837, outerKm: 51_149, opacity: 0.16 }],
  },
  nettuno: {
    id: "nettuno", radiusKm: 24_764, flattening: 0.01708, rotationH: 16.11, poleRa: 299.36, poleDec: 43.46, texture: "neptune", color: "#4f7be0",
    atmosphere: { color: "#8fb0ff", strength: 0.45, scale: 1.025 },
    rings: [{ name: "Anelli Galle … Adams", innerKm: 41_900, outerKm: 62_932, opacity: 0.1 }],
  },
};

export type MoonId =
  | "luna" | "phobos" | "deimos" | "io" | "europa" | "ganimede" | "callisto"
  | "mimas" | "encelado" | "teti" | "dione" | "rea" | "titano" | "titania" | "oberon" | "tritone";

export type Moon = {
  id: MoonId;
  name: string;
  parent: PlanetId;
  /** Raggio medio, km. */
  radiusKm: number;
  /** Semiasse maggiore, km. */
  aKm: number;
  /** Periodo orbitale siderale, giorni (negativo = retrogrado). */
  periodDays: number;
  color: string;
  /** Fase iniziale (gradi) alla data J2000: indicativa, le lune non hanno effemeridi esatte nell'app. */
  phase0: number;
  fact: string;
};

export const MOONS: Moon[] = [
  { id: "luna", name: "Luna", parent: "terra", radiusKm: 1737.4, aKm: 384_400, periodDays: 27.3217, color: "#bdb8b0", phase0: 0, fact: "Mostra sempre la stessa faccia alla Terra: ruota in 27,3 giorni, quanto la sua orbita." },
  { id: "phobos", name: "Phobos", parent: "marte", radiusKm: 11.27, aKm: 9376, periodDays: 0.31891, color: "#8a7a6a", phase0: 40, fact: "Gira attorno a Marte in 7 h 39 min, più in fretta della rotazione del pianeta." },
  { id: "deimos", name: "Deimos", parent: "marte", radiusKm: 6.2, aKm: 23_463, periodDays: 1.26244, color: "#a39484", phase0: 200, fact: "Ha un diametro di circa 12 km: dalla superficie di Marte sembra una stella." },
  { id: "io", name: "Io", parent: "giove", radiusKm: 1821.6, aKm: 421_700, periodDays: 1.769138, color: "#e8d36a", phase0: 10, fact: "È il corpo più vulcanico del Sistema solare: oltre 400 vulcani attivi." },
  { id: "europa", name: "Europa", parent: "giove", radiusKm: 1560.8, aKm: 671_034, periodDays: 3.551181, color: "#d9cbb0", phase0: 100, fact: "Sotto la crosta di ghiaccio c'è un oceano d'acqua salata: la meta di Europa Clipper." },
  { id: "ganimede", name: "Ganimede", parent: "giove", radiusKm: 2634.1, aKm: 1_070_412, periodDays: 7.154553, color: "#9c907f", phase0: 220, fact: "È la luna più grande del Sistema solare, più grande di Mercurio." },
  { id: "callisto", name: "Callisto", parent: "giove", radiusKm: 2410.3, aKm: 1_882_709, periodDays: 16.689017, color: "#6f6658", phase0: 300, fact: "Ha la superficie più craterizzata del Sistema solare." },
  { id: "mimas", name: "Mimas", parent: "saturno", radiusKm: 198.2, aKm: 185_539, periodDays: 0.942422, color: "#c8c4bc", phase0: 30, fact: "Il cratere Herschel, largo 130 km, è un terzo del suo diametro." },
  { id: "encelado", name: "Encelado", parent: "saturno", radiusKm: 252.1, aKm: 237_948, periodDays: 1.370218, color: "#f2f4f6", phase0: 140, fact: "Dal polo sud escono getti di vapore d'acqua che alimentano l'anello E." },
  { id: "teti", name: "Teti", parent: "saturno", radiusKm: 531.1, aKm: 294_619, periodDays: 1.887802, color: "#dcdad4", phase0: 250, fact: "È fatta quasi solo di ghiaccio d'acqua." },
  { id: "dione", name: "Dione", parent: "saturno", radiusKm: 561.4, aKm: 377_396, periodDays: 2.736915, color: "#cfcac2", phase0: 330, fact: "Ha lunghe scogliere di ghiaccio luminose sul lato posteriore." },
  { id: "rea", name: "Rea", parent: "saturno", radiusKm: 763.8, aKm: 527_108, periodDays: 4.518212, color: "#c9c3b9", phase0: 70, fact: "È la seconda luna di Saturno per grandezza." },
  { id: "titano", name: "Titano", parent: "saturno", radiusKm: 2574.7, aKm: 1_221_870, periodDays: 15.945, color: "#d9a85a", phase0: 180, fact: "Ha un'atmosfera densa di azoto e laghi di metano: la sonda Huygens vi è scesa nel 2005." },
  { id: "titania", name: "Titania", parent: "urano", radiusKm: 788.4, aKm: 435_910, periodDays: 8.706234, color: "#b9ada0", phase0: 60, fact: "È la luna più grande di Urano." },
  { id: "oberon", name: "Oberon", parent: "urano", radiusKm: 761.4, aKm: 583_520, periodDays: 13.463234, color: "#a59a8e", phase0: 240, fact: "È la luna più esterna tra le cinque maggiori di Urano." },
  { id: "tritone", name: "Tritone", parent: "nettuno", radiusKm: 1353.4, aKm: 354_759, periodDays: -5.876854, color: "#d8c9c4", phase0: 120, fact: "Orbita al contrario della rotazione di Nettuno: probabilmente è un oggetto catturato." },
];

export const MOON_BY_ID: Record<MoonId, Moon> = Object.fromEntries(MOONS.map((m) => [m.id, m])) as Record<MoonId, Moon>;

/* ---------------------------------------------------------------- scala delle dimensioni */

/**
 * Raggio del Sole in unità f (Nettuno = 1) nella scala compressa: tutti i corpi usano lo stesso fattore
 * (km → unità f), quindi i rapporti tra le dimensioni sono reali. 0,05 tiene il Sole lontano da Mercurio (f ≈ 0,19).
 */
export const LOG_SUN_F = 0.05;

/** Unità f per km. Compressa: stesso fattore per tutti i corpi; reale: 1 f = 30,07 UA anche per le dimensioni. */
export function kmToF(mode: SolarScale): number {
  return mode === "log" ? LOG_SUN_F / SUN_RADIUS_KM : 1 / (NEPTUNE_AU * AU_KM);
}

export function bodyRadiusF(radiusKm: number, mode: SolarScale): number {
  return radiusKm * kmToF(mode);
}

/** Raggio esterno degli anelli (o del pianeta, senza anelli) in raggi del pianeta. */
export function ringOuterRatio(b: BodyPhys): number {
  return b.rings.length ? Math.max(...b.rings.map((r) => r.outerKm)) / b.radiusKm : 1;
}

/**
 * Orbite delle lune (scala compressa): fino a 4 raggi del pianeta la distanza è reale, oltre cresce col logaritmo,
 * y = 4 + 3,5·ln(x/4) (x = a / R_pianeta). Monotona, sempre ≥ distanza reale fino a 4 R e mai dentro gli anelli
 * (le lune reali sono tutte oltre il bordo esterno degli anelli principali). In scala reale: distanza reale.
 */
export const MOON_X0 = 4;
export const MOON_A = 3.5;
export function compressMoonRatio(x: number): number {
  return x <= MOON_X0 ? x : MOON_X0 + MOON_A * Math.log(x / MOON_X0);
}

export function moonOrbitF(m: Moon, mode: SolarScale): number {
  const parent = BODIES[m.parent];
  const x = m.aKm / parent.radiusKm;
  const ratio = mode === "log" ? compressMoonRatio(x) : x;
  return ratio * bodyRadiusF(parent.radiusKm, mode);
}

/* ---------------------------------------------------------------- orientamento */

const DEG = Math.PI / 180;
/** Obliquità dell'eclittica J2000. */
export const ECLIPTIC_OBLIQUITY = 23.4392911;

export type Vec3 = [number, number, number];

/**
 * Equatoriale J2000 → mondo della scena (X = eclittica x, Y = polo nord dell'eclittica, Z = −eclittica y),
 * la stessa convenzione di polarToWorld in solar.ts.
 */
export function eqToWorld(x: number, y: number, z: number): Vec3 {
  const e = ECLIPTIC_OBLIQUITY * DEG;
  const xe = x;
  const ye = y * Math.cos(e) + z * Math.sin(e);
  const ze = -y * Math.sin(e) + z * Math.cos(e);
  return [xe, ze, -ye];
}

/** Direzione del polo nord di rotazione nel mondo della scena. */
export function poleWorld(b: BodyPhys): Vec3 {
  const ra = b.poleRa * DEG, dec = b.poleDec * DEG;
  return eqToWorld(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
}

/** Angolo (gradi) tra il polo di rotazione e il polo dell'eclittica: ≈ obliquità (meno l'inclinazione dell'orbita). */
export function poleTiltDeg(b: BodyPhys): number {
  const p = poleWorld(b);
  return Math.acos(Math.max(-1, Math.min(1, p[1]))) / DEG;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Base del piano equatoriale (e, n, polo): due assi nel piano e il polo. Per la Luna si usa l'eclittica. */
export function equatorBasis(pole: Vec3): { e1: Vec3; e2: Vec3; pole: Vec3 } {
  const p = norm(pole);
  const ref: Vec3 = Math.abs(p[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  const e1 = norm(cross(ref, p));
  const e2 = cross(p, e1);
  return { e1, e2, pole: p };
}

/** Inclinazione orbitale reale della Luna sull'eclittica (gradi, NASA NSSDC) e nodo ascendente J2000. */
export const LUNAR_INCLINATION_DEG = 5.145396;
export const LUNAR_NODE_J2000_DEG = 125.0445;

/** Polo del piano orbitale di una luna (v37: Luna inclinata di 5,145° sull'eclittica, o piatta se flat=true). */
export function moonPole(m: Moon, flat = false): Vec3 {
  if (m.parent === "terra") {
    if (flat) return [0, 1, 0];
    const inc = LUNAR_INCLINATION_DEG * DEG;
    const om = LUNAR_NODE_J2000_DEG * DEG;
    return [Math.sin(inc) * Math.sin(om), Math.cos(inc), Math.sin(inc) * Math.cos(om)];
  }
  return flat ? [0, 1, 0] : poleWorld(BODIES[m.parent]);
}

/**
 * Posizione di una luna relativa al pianeta (unità f) all'istante t (ms): orbita circolare nel piano equatoriale
 * del pianeta (Luna: piano inclinato di 5,145° sull'eclittica, o piatto con flat=true), moto antiorario (Tritone retrogrado).
 */
export function moonOffset(m: Moon, tMs: number, mode: SolarScale, flat = false): Vec3 {
  const r = moonOrbitF(m, mode);
  const days = (tMs - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
  const ang = (m.phase0 * DEG) + (2 * Math.PI * days) / m.periodDays;
  const pole = moonPole(m, flat);
  const { e1, e2 } = equatorBasis(pole);
  const c = Math.cos(ang) * r, s = Math.sin(ang) * r;
  return [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s];
}

/* ---------------------------------------------------------------- distanze, per i test e la scheda */

/** Raggio massimo del sistema di lune di un pianeta (unità f), per verificare che i sistemi vicini non si tocchino. */
export function moonSystemF(parent: PlanetId, mode: SolarScale): number {
  const ms = MOONS.filter((m) => m.parent === parent);
  const b = BODIES[parent];
  return Math.max(bodyRadiusF(b.radiusKm * ringOuterRatio(b), mode), ...ms.map((m) => moonOrbitF(m, mode)));
}

/** Distanza eliocentrica (UA) → raggio nella scena, solo per i test della monotonia. */
export function distF(au: number, mode: SolarScale): number {
  return scaleRadius(au, mode);
}
