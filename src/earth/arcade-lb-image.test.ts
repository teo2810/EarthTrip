import { test } from "node:test";
import assert from "node:assert/strict";
import { PNG_W, PNG_H, PNG_FILENAME, PNG_FOOTER, formatCardScore, normalizeCardRows, cardListLayout } from "./arcade-lb-image.ts";

test("v36: scheda 1080×1350 (4:5), nome file e footer invariati", () => {
  assert.equal(PNG_W, 1080);
  assert.equal(PNG_H, 1350);
  assert.equal(PNG_W * 5, PNG_H * 4);
  assert.equal(PNG_FILENAME, "earthtrip-record.png");
  assert.equal(PNG_FOOTER, "teo2810.github.io/EarthTrip");
});

test("v36: punteggio in formato italiano con il punto", () => {
  assert.equal(formatCardScore(4200), "4.200");
  assert.equal(formatCardScore(520), "520");
  assert.equal(formatCardScore(999_999_999), "999.999.999");
  assert.equal(formatCardScore(0), "0");
  assert.equal(formatCardScore(Number.NaN), "0");
  assert.equal(formatCardScore(-5), "0");
  assert.equal(formatCardScore(5_000_000_000), "999.999.999");
});

test("v36: normalizzazione righe (max 10, sigle, limiti, valori non validi)", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ name: "ab<c>", score: 100 - i, wave: 1 }));
  const out = normalizeCardRows(rows);
  assert.equal(out.length, 10);
  assert.equal(out[0].n, "ABC");
  const bad = normalizeCardRows([
    { name: "", score: Number.NaN, wave: Number.POSITIVE_INFINITY },
    { name: "luna", score: -3, wave: 20000 },
    { name: "XYZ", score: 12.9, wave: 3 },
  ]);
  assert.deepEqual(bad, [
    { n: "???", s: 0, w: 1 },
    { n: "LUN", s: 0, w: 9999 },
    { n: "XYZ", s: 12, w: 3 },
  ]);
  assert.deepEqual(normalizeCardRows([]), []);
});

test("v36: disposizione lista per numero di record", () => {
  assert.equal(cardListLayout(0), "none");
  assert.equal(cardListLayout(1), "none");
  for (const n of [2, 3, 4, 5]) assert.equal(cardListLayout(n), "rows");
  for (const n of [6, 7, 8, 9, 10]) assert.equal(cardListLayout(n), "grid");
});
