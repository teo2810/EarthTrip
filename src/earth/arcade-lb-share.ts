/**
 * v35 · Condivisione del tabellone arcade come link (#lb=<base64url>) — codifica/decodifica pura e rigorosa.
 * Nessun dato personale: solo sigla (3 caratteri), punteggio e ondata. Nessun accesso a localStorage.
 */

export type SharedEntry = { name: string; score: number; wave: number };

export const SHARE_MAX_ROWS = 10;
export const SHARE_MAX_SCORE = 999_999_999;
export const SHARE_MAX_WAVE = 9999;
export const SHARE_MAX_PAYLOAD = 512;

const NAME_RE = /^[A-Z0-9]{1,3}$/;

function toBase64Url(ascii: string): string {
  let bin = "";
  for (let i = 0; i < ascii.length; i += 1) bin += String.fromCharCode(ascii.charCodeAt(i) & 0x7f);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(s: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) return null;
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  try {
    const bin = atob(b64);
    for (let i = 0; i < bin.length; i += 1) if (bin.charCodeAt(i) > 0x7e || bin.charCodeAt(i) < 0x20) return null;
    return bin;
  } catch {
    return null;
  }
}

function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.toUpperCase();
  return NAME_RE.test(n) && n === raw ? n : null;
}

function cleanInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  if (typeof raw === "string" && !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

/** Normalizza righe arbitrarie: scarta quelle non valide, toglie campi extra, ordina per punteggio decrescente, max 10. */
export function sanitizeShared(rows: unknown): SharedEntry[] {
  if (!Array.isArray(rows)) return [];
  const out: SharedEntry[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const name = cleanName(typeof o.name === "string" ? o.name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) : o.name);
    const score = cleanInt(o.score, 0, SHARE_MAX_SCORE);
    const wave = cleanInt(o.wave, 1, SHARE_MAX_WAVE);
    if (!name || score === null || wave === null) continue;
    out.push({ name, score, wave });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, SHARE_MAX_ROWS);
}

/**
 * Formato compatto: "1;" + righe "NOME,PUNTI,ONDA" separate da ";". Poi base64url.
 */
export function encodeLeaderboard(rows: readonly { name: string; score: number; wave: number }[]): string {
  const clean = sanitizeShared(rows.map((r) => ({ ...r })));
  if (clean.length === 0) return "";
  return toBase64Url("1;" + clean.map((r) => `${r.name},${r.score},${r.wave}`).join(";"));
}

/** Decodifica rigorosa: null se il payload è vuoto, corrotto o senza righe valide. */
export function decodeLeaderboard(payload: string | null | undefined): SharedEntry[] | null {
  if (typeof payload !== "string" || payload.length === 0 || payload.length > SHARE_MAX_PAYLOAD) return null;
  const text = fromBase64Url(payload);
  if (text === null) return null;
  const parts = text.split(";");
  if (parts[0] !== "1" || parts.length < 2) return null;
  const rows: SharedEntry[] = [];
  for (const p of parts.slice(1)) {
    if (p === "") continue;
    const f = p.split(",");
    if (f.length !== 3) return null;
    const [name, score, wave] = f;
    if (!/^[A-Z0-9]{1,3}$/.test(name) || !/^\d{1,9}$/.test(score) || !/^\d{1,4}$/.test(wave)) return null;
    const s = Number(score);
    const w = Number(wave);
    if (s > SHARE_MAX_SCORE || w < 1 || w > SHARE_MAX_WAVE) return null;
    rows.push({ name, score: s, wave: w });
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => b.score - a.score);
  return rows.slice(0, SHARE_MAX_ROWS);
}

export type HashShare =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "ok"; rows: SharedEntry[] };

/** Legge un fragment tipo "#lb=..." (anche con altri parametri "&x=1"). */
export function readShareHash(hash: string): HashShare {
  if (typeof hash !== "string") return { kind: "none" };
  const h = hash.startsWith("#") ? hash.slice(1) : hash;
  const m = /(?:^|&)lb=([^&]*)/.exec(h);
  if (!m && !/(?:^|&)lb(?:&|$)/.test(h)) return { kind: "none" };
  const payload = m ? safeDecode(m[1]) : "";
  const rows = decodeLeaderboard(payload);
  return rows ? { kind: "ok", rows } : { kind: "invalid" };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return "";
  }
}

/** Toglie solo il parametro lb dal fragment, lasciando eventuali altri parametri. */
export function stripShareHash(hash: string): string {
  const h = hash.startsWith("#") ? hash.slice(1) : hash;
  const rest = h
    .split("&")
    .filter((p) => p !== "" && p !== "lb" && !p.startsWith("lb="))
    .join("&");
  return rest ? "#" + rest : "";
}

export function buildShareUrl(origin: string, pathname: string, search: string, rows: readonly SharedEntry[]): string {
  const enc = encodeLeaderboard(rows);
  return enc ? `${origin}${pathname}${search}#lb=${enc}` : "";
}
