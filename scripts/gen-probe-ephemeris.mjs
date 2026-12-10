// Genera src/earth/probe-ephemeris.ts: posizioni eliocentriche (eclittica J2000, UA) di alcune sonde,
// campionate da JPL Horizons (API pubblica e gratuita, https://ssd-api.jpl.nasa.gov/doc/horizons.html).
// Serve solo a rigenerare la tabella: l'app NON chiama Horizons, usa la tabella inclusa nel bundle.
// Uso: node scripts/gen-probe-ephemeris.mjs
import { writeFileSync } from "node:fs";

const START = "2025-01-01";
const STOP = "2031-01-01";
/**
 * id Horizons, passo in giorni; escape = dopo l'ultimo campione si prosegue in linea retta (rotte di fuga);
 * period = orbita periodica (giorni): i campioni che Horizons non ha (Parker, da fine novembre 2026 ad aprile 2027)
 * si riempiono ripetendo l'orbita precedente, quindi per quelle date la posizione è indicativa.
 */
const PROBES = [
  { key: "parker", name: "Parker Solar Probe", id: "-96", step: 2, escape: false, period: 88 },
  { key: "europa-clipper", name: "Europa Clipper", id: "-159", step: 10, escape: false },
  { key: "psyche", name: "Psyche", id: "-255", step: 10, escape: false },
  { key: "lucy", name: "Lucy", id: "-49", step: 10, escape: false },
  { key: "new-horizons", name: "New Horizons", id: "-98", step: 30, escape: true },
  { key: "voyager-1", name: "Voyager 1", id: "-31", step: 30, escape: true },
  { key: "voyager-2", name: "Voyager 2", id: "-32", step: 30, escape: true },
];
const AU_KM = 149597870.7;

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

async function fetchProbe(p, stop = STOP) {
  const q = new URLSearchParams({
    format: "text",
    COMMAND: `'${p.id}'`,
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'VECTORS'",
    CENTER: "'500@10'",
    START_TIME: `'${START}'`,
    STOP_TIME: `'${stop}'`,
    STEP_SIZE: `'${p.step} d'`,
    REF_PLANE: "'ECLIPTIC'",
    OUT_UNITS: "'KM-S'",
    VEC_TABLE: "'1'",
    CSV_FORMAT: "'YES'",
  });
  const res = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`);
  const text = await res.text();
  const a = text.indexOf("$$SOE");
  const b = text.indexOf("$$EOE");
  if (a < 0 || b < 0) {
    // Copertura più corta (es. Psyche): Horizons indica l'ultima data disponibile, si ripete fino a lì.
    const m = text.match(/after A\.D\. (\d{4})-([A-Z]{3})-(\d{2})/);
    if (m && stop === STOP) {
      const d = new Date(Date.UTC(Number(m[1]), MONTHS.indexOf(m[2]), Number(m[3]) - 2));
      return fetchProbe(p, d.toISOString().slice(0, 10));
    }
    throw new Error(`${p.name}: nessuna effemeride\n${text.slice(0, 600)}`);
  }
  const rows = text.slice(a + 5, b).trim().split("\n").map((l) => l.split(",").map((s) => s.trim()));
    const pts = rows.map((r) => [Number(r[2]) / AU_KM, Number(r[3]) / AU_KM, Number(r[4]) / AU_KM]);
  // Horizons riempie con zeri (o ripete l'ultimo punto) dove il kernel finisce: si tagliano quei campioni.
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  while (pts.length > 2 && (pts.at(-1).every((v) => v === 0) || same(pts.at(-1), pts.at(-2)))) pts.pop();
  // Buchi interni (Parker: da fine novembre 2026 ad aprile 2027): si ripete l'orbita di 88 giorni precedente.
  if (p.period) {
    const lag = Math.round(p.period / p.step);
    let filled = 0;
    for (let i = 0; i < pts.length; i += 1) {
      if (pts[i].every((v) => v === 0) || (i > 0 && same(pts[i], pts[i - 1]))) {
        if (i - lag >= 0) {
          pts[i] = pts[i - lag];
          filled += 1;
        }
      }
    }
    if (filled) console.log(`  ${p.name}: ${filled} campioni riempiti con l'orbita precedente (${p.period} giorni)`);
  }
  return pts;
}

const out = {};
for (const p of PROBES) {
  const xy = await fetchProbe(p);
  const flat = xy.flatMap(([x, y, z]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4, Math.round(z * 1e4) / 1e4]);
  out[p.key] = { name: p.name, step: p.step, escape: p.escape, ...(p.period ? { period: p.period } : {}), xyz: flat };
  console.log(p.name, xy.length, "campioni", "ultimo r =", Math.hypot(...xy.at(-1)).toFixed(2), "UA");
}

const body = `// File generato da scripts/gen-probe-ephemeris.mjs: non modificare a mano.
// Fonte: NASA/JPL Horizons (https://ssd.jpl.nasa.gov/horizons/), vettori di stato geometrici,
// centro Sole (500@10), piano dell'eclittica J2000, coordinate in UA. Campionamento ${START} … ${STOP}.
// L'app interpola questa tabella: non chiama nessun servizio.

export type ProbeTable = {
  name: string;
  /** Passo del campionamento in giorni. */
  step: number;
  /** Rotta di fuga: dopo l'ultimo campione si prosegue in linea retta. Altrimenti resta l'ultimo punto. */
  escape: boolean;
  /** Orbita periodica (giorni): i campioni mancanti nella fonte sono riempiti ripetendo l'orbita precedente (posizione indicativa). */
  period?: number;
  /** x, y, z alternati (UA, eclittica J2000, Sole al centro). */
  xyz: number[];
};

export const PROBE_EPHEMERIS_START = "${START}T00:00:00Z";
export const PROBE_EPHEMERIS_STOP = "${STOP}T00:00:00Z";

export const PROBE_EPHEMERIS: Record<string, ProbeTable> = ${JSON.stringify(out)};
`;
writeFileSync(new URL("../src/earth/probe-ephemeris.ts", import.meta.url), body);
console.log("scritto src/earth/probe-ephemeris.ts", (body.length / 1024).toFixed(1), "KB");
