/**
 * v33 · Tabellone record arcade anni '90 per «Difendi la Terra» (logica pura + fallback in memoria se localStorage è bloccato).
 */

export type ScoreEntry = {
  name: string;
  score: number;
  wave: number;
  at: number;
};

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

export const LB_KEY = "earthtrip-arcade-lb";
export const MAX_SCORES = 10;

let memScores: ScoreEntry[] = [];

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function sanitizeInitials(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
}

function normalizeEntries(raw: unknown): ScoreEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: ScoreEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const score = Number(o.score);
    const wave = Number(o.wave);
    const at = Number(o.at);
    const name = typeof o.name === "string" ? sanitizeInitials(o.name) || "YOU" : "YOU";
    if (!Number.isFinite(score) || score < 0) continue;
    valid.push({
      name,
      score: Math.floor(score),
      wave: Number.isFinite(wave) && wave >= 1 ? Math.floor(wave) : 1,
      at: Number.isFinite(at) ? at : 0,
    });
  }
  valid.sort((a, b) => b.score - a.score || a.at - b.at);
  return valid.slice(0, MAX_SCORES);
}

export function loadScores(storage: StorageLike | null = defaultStorage()): ScoreEntry[] {
  if (storage) {
    try {
      const raw = storage.getItem(LB_KEY);
      if (!raw) return memScores.map((s) => ({ ...s }));
      const parsed = normalizeEntries(JSON.parse(raw));
      memScores = parsed;
      return parsed.map((s) => ({ ...s }));
    } catch {
      return memScores.map((s) => ({ ...s }));
    }
  }
  return memScores.map((s) => ({ ...s }));
}

export function isHighScore(score: number, storage: StorageLike | null = defaultStorage()): boolean {
  const s = Math.floor(score);
  if (!Number.isFinite(s) || s <= 0) return false;
  const list = loadScores(storage);
  if (list.length < MAX_SCORES) return true;
  return s > list[MAX_SCORES - 1].score;
}

export function addScore(
  name: string,
  score: number,
  wave: number,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): { list: ScoreEntry[]; entry: ScoreEntry } {
  const cleanName = sanitizeInitials(name) || "YOU";
  const cleanScore = Math.max(0, Math.floor(Number.isFinite(score) ? score : 0));
  const cleanWave = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  const entry: ScoreEntry = { name: cleanName, score: cleanScore, wave: cleanWave, at: now };
  const list = loadScores(storage);
  list.push(entry);
  const next = normalizeEntries(list);
  memScores = next;
  if (storage) {
    try {
      storage.setItem(LB_KEY, JSON.stringify(next));
    } catch {
      // localStorage bloccato o pieno: il record resta in memoria per la sessione
    }
  }
  return { list: next.map((s) => ({ ...s })), entry };
}

export function resetMemoryScores(): void {
  memScores = [];
}

export function isStorageAvailable(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    const k = "__et_lb_probe__";
    const prev = storage.getItem(LB_KEY);
    storage.setItem(k, "1");
    if (prev !== null) storage.setItem(LB_KEY, prev);
    try {
      if (typeof localStorage !== "undefined" && storage === localStorage) localStorage.removeItem(k);
    } catch {
      // ignora errore removeItem
    }
    return true;
  } catch {
    return false;
  }
}
