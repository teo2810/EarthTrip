/**
 * Modalità di fuoco per singola torretta (v27): logica pura, senza three.js, così si prova con i test unitari.
 * I numeri stanno in BALANCE.turretModes.
 */
import { BALANCE } from "./defense-balance.ts";

export type TurretKindId = "cannon" | "missile" | "mortar";
export type TurretModeId = "raffica" | "perforante" | "rallentante" | "esplosiva";

export const MODE_IDS: TurretModeId[] = ["raffica", "perforante", "rallentante", "esplosiva"];

export const MODE_NAME: Record<TurretModeId, string> = {
  raffica: "Raffica",
  perforante: "Perforante",
  rallentante: "Rallentante",
  esplosiva: "Esplosiva",
};

export function isModeId(v: unknown): v is TurretModeId {
  return typeof v === "string" && (MODE_IDS as string[]).includes(v);
}

/** Modalità disponibili per un tipo di torretta, nell'ordine dello shop. */
export function modesFor(kind: TurretKindId): TurretModeId[] {
  return MODE_IDS.filter((id) => (BALANCE.turretModes[id].kinds as readonly string[]).includes(kind));
}

export function canUseMode(kind: TurretKindId, id: unknown): id is TurretModeId {
  return isModeId(id) && modesFor(kind).includes(id);
}

/** Prezzo per mettere la modalità `id` su una torretta che ora ha `current` (null = nessuna). Null = non si può. */
export function modePrice(id: TurretModeId, current: TurretModeId | null): number | null {
  if (current === id) return null;
  const base = BALANCE.turretModes[id].cost;
  return current == null ? base : Math.round(base * BALANCE.turretModes.swapFactor);
}

export type ModeSpec = {
  /** Moltiplicatori di danno e di intervallo tra i colpi. */
  damage: number;
  cooldown: number;
  /** Colpi in sequenza e distanza in secondi tra l'uno e l'altro. */
  shots: number;
  spacing: number;
  /** Colpi che attraversano più nemici (0 = invariato). */
  pierce: number;
  /** Rallentamento in secondi e raggio per i colpi ad area (0 = nessuno). */
  slowFor: number;
  slowRadius: number;
  /** Scheggia ad area sul colpo diretto (raggio, frazione del danno) e ingrandimento delle esplosioni già ad area. */
  splash: number;
  splashFrac: number;
  blastMult: number;
};

const NEUTRAL: ModeSpec = { damage: 1, cooldown: 1, shots: 1, spacing: 0, pierce: 0, slowFor: 0, slowRadius: 0, splash: 0, splashFrac: 0, blastMult: 1 };

/** Effetto di una modalità (o nessuna) su una torretta. */
export function modeSpec(id: TurretModeId | null): ModeSpec {
  if (!id) return { ...NEUTRAL };
  const m = BALANCE.turretModes[id] as Record<string, number | readonly string[]>;
  const n = (k: string, d: number) => (typeof m[k] === "number" ? (m[k] as number) : d);
  return {
    damage: n("damage", 1),
    cooldown: n("cooldown", 1),
    shots: n("shots", 1),
    spacing: n("spacing", 0),
    pierce: n("pierce", 0),
    slowFor: n("slowFor", 0),
    slowRadius: n("slowRadius", 0),
    splash: n("splash", 0),
    splashFrac: n("splashFrac", 0),
    blastMult: n("blastMult", 1),
  };
}

/** Danno al secondo rispetto alla torretta senza modalità, sul singolo bersaglio (esclusi perforazione, rallentamento e schegge). */
export function dpsFactor(id: TurretModeId): number {
  const s = modeSpec(id);
  return (s.shots * s.damage) / s.cooldown;
}

/** Stima con i bonus della modalità su un gruppo di 2 nemici vicini: schegge e perforazione contano. */
export function groupDpsFactor(id: TurretModeId): number {
  const s = modeSpec(id);
  const extra = s.pierce > 1 ? Math.min(s.pierce, 2) : 1 + s.splashFrac;
  return dpsFactor(id) * (s.pierce > 1 ? extra : s.splash > 0 ? extra : 1);
}

/** Bersaglio scelto dalla torretta tra i nemici dentro il suo cono (audit UI v27). */
export type TargetId = "vicino" | "forte" | "primo" | "ultimo" | "boss";
export const TARGET_IDS: TargetId[] = ["vicino", "forte", "primo", "ultimo", "boss"];
export const TARGET_NAME: Record<TargetId, string> = {
  vicino: "Più vicino",
  forte: "Più forte",
  primo: "Primo",
  ultimo: "Ultimo",
  boss: "Boss",
};
export const TARGET_HINT: Record<TargetId, string> = {
  vicino: "Il più vicino alla torretta.",
  forte: "Quello con più vita.",
  primo: "Il più vicino alla Terra: il primo che arriva.",
  ultimo: "Il più lontano dalla Terra: l'ultimo arrivato.",
  boss: "Il boss se è nel cono, altrimenti il più vicino.",
};

export function isTargetId(v: unknown): v is TargetId {
  return typeof v === "string" && (TARGET_IDS as string[]).includes(v);
}

export type TargetCand = { dTurret: number; dEarth: number; hp: number; boss: boolean };

/** Sceglie il bersaglio; a parità vince il più vicino alla torretta. Vuoto = nessun bersaglio. */
export function chooseTarget<T extends TargetCand>(cands: readonly T[], mode: TargetId): T | null {
  const better = (a: T, b: T) => {
    if (mode === "forte" && a.hp !== b.hp) return a.hp > b.hp;
    if (mode === "primo" && a.dEarth !== b.dEarth) return a.dEarth < b.dEarth;
    if (mode === "ultimo" && a.dEarth !== b.dEarth) return a.dEarth > b.dEarth;
    if (mode === "boss" && a.boss !== b.boss) return a.boss;
    return a.dTurret < b.dTurret;
  };
  let best: T | null = null;
  for (const c of cands) if (best == null || better(c, best)) best = c;
  return best;
}

/** Testo del bonus di un upgrade a livelli. A Liv. 0 mostra solo l'effetto del prossimo, mai ±0%. */
export function upgradeHint(level: number, perLevel: number, max: number, kind: "plus" | "rate"): string {
  const n = (lv: number) =>
    kind === "plus" ? Math.round(perLevel * lv * 100) : Math.round((1 - 1 / (1 + perLevel * lv)) * 100);
  const fmt = (lv: number) => `${kind === "rate" ? "−" : "+"}${n(lv)}%`;
  if (level <= 0) return `Prossimo: ${fmt(1)}`;
  if (level >= max) return fmt(level);
  return `${fmt(level)} · prossimo: ${fmt(level + 1)}`;
}
