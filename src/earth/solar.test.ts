import assert from "node:assert/strict";
import test from "node:test";
import { Body } from "astronomy-engine";
import {
  AU_KM,
  CAM_DIST,
  EDGE_F,
  LAGRANGE_AU,
  LUNAR_APOGEE_KM,
  NEPTUNE_AU,
  PLANETS,
  SUN_INFO,
  fmtMkm,
  PROBES,
  apogeeKmFromElements,
  classifyApogee,
  distanceFromEarthAu,
  drawRadius,
  earthDistanceMkm,
  cameraBasis,
  fit3d,
  fitRadii,
  fmtDuration,
  fmtOrbitPeriod,
  helioState,
  inTableCoverage,
  pitchForSquash,
  placeLabels,
  polarToWorld,
  probeState,
  project3,
  projectPolar,
  satPassesFilter,
  scaleRadius,
  solarLayers,
  tablePosition,
  unprojectPolar,
  unscaleRadius,
  type LabelBox,
  type SolarView,
} from "./solar.ts";

const rad = (revPerDay: number) => (revPerDay * 2 * Math.PI) / 1440;
const D = new Date("2026-12-10T12:00:00Z");

/* ------------------------------------------------------------------ filtro missioni */

test("soglia apogeo: 384.400 km compresi sono «Terra», oltre «Sistema solare»", () => {
  assert.equal(LUNAR_APOGEE_KM, 384_400);
  assert.equal(classifyApogee(384_400), "earth");
  assert.equal(classifyApogee(384_400.5), "solar");
  assert.equal(classifyApogee(400), "earth");
  assert.equal(classifyApogee(35_786), "earth");
  assert.equal(classifyApogee(1_500_000), "solar");
});

test("apogeo da moto medio ed eccentricità: ISS, GEO, XMM-Newton", () => {
  const iss = apogeeKmFromElements(rad(15.5), 0.0005);
  assert.ok(iss > 400 && iss < 450, `ISS ${iss}`);
  const geo = apogeeKmFromElements(rad(1.0027), 0.0001);
  assert.ok(Math.abs(geo - 35_790) < 30, `GEO ${geo}`);
  // XMM-Newton: ~0,5 giri/giorno, e≈0,76 → apogeo ≈ 91.600 km (come nel TLE di fallback)
  const xmm = apogeeKmFromElements(rad(0.5), 0.0);
  assert.ok(xmm > 60_000 && xmm < 70_000);
  assert.equal(classifyApogee(apogeeKmFromElements(rad(0.5), 0.5)), "earth");
  // un'orbita molto eccentrica oltre la Luna
  assert.equal(classifyApogee(apogeeKmFromElements(rad(0.04), 0.2)), "solar");
});

test("filtro: Terra tiene gli apogei ≤ soglia, Sistema solare gli altri, Tutte e null niente", () => {
  assert.equal(satPassesFilter("earth", 400), true);
  assert.equal(satPassesFilter("earth", 400_000), false);
  assert.equal(satPassesFilter("solar", 400), false);
  assert.equal(satPassesFilter("solar", 400_000), true);
  assert.equal(satPassesFilter("all", 400), true);
  assert.equal(satPassesFilter("all", 400_000), true);
  assert.equal(satPassesFilter(null, 400), true);
  assert.equal(satPassesFilter(null, 9e9), true);
});

test("livelli della vista Sistema solare per filtro", () => {
  assert.deepEqual(solarLayers("earth"), { earthCluster: true, farSats: false, probes: false, lagrange: false });
  assert.deepEqual(solarLayers("solar"), { earthCluster: false, farSats: true, probes: true, lagrange: true });
  assert.deepEqual(solarLayers("all"), { earthCluster: true, farSats: true, probes: true, lagrange: true });
});

/* ------------------------------------------------------------------ scala logaritmica */

test("scala compressa: Nettuno = 1, valori del mockup, monotona, inversa esatta", () => {
  assert.equal(scaleRadius(0, "log"), 0);
  assert.ok(Math.abs(scaleRadius(NEPTUNE_AU, "log") - 1) < 1e-12);
  const want: Record<string, number> = { mercurio: 0.22, venere: 0.31, terra: 0.36, marte: 0.43, giove: 0.66, saturno: 0.77, urano: 0.91, nettuno: 1 };
  let prev = 0;
  for (const p of PLANETS) {
    const f = scaleRadius(p.aAu, "log");
    assert.ok(Math.abs(f - want[p.id]) < 0.02, `${p.id} ${f}`);
    assert.ok(f > prev);
    prev = f;
    assert.ok(Math.abs(unscaleRadius(f, "log") - p.aAu) < 1e-9);
  }
});

test("scala reale: lineare, Nettuno = 1, la Terra è 1/30", () => {
  assert.equal(scaleRadius(NEPTUNE_AU, "real"), 1);
  assert.ok(Math.abs(scaleRadius(1, "real") - 1 / NEPTUNE_AU) < 1e-12);
  assert.ok(Math.abs(unscaleRadius(scaleRadius(7.3, "real"), "real") - 7.3) < 1e-12);
  // la compressa allarga i pianeti interni: la Terra sta a oltre un terzo del raggio, in reale a un trentesimo
  assert.ok(scaleRadius(1, "log") > 10 * scaleRadius(1, "real"));
});

test("oggetti oltre il bordo restano sul bordo e sono segnati fuori scala", () => {
  assert.deepEqual(drawRadius(5.2, "log"), { f: scaleRadius(5.2, "log"), offScale: false });
  const v1 = drawRadius(172, "log");
  assert.equal(v1.offScale, true);
  assert.equal(v1.f, EDGE_F);
  assert.equal(drawRadius(172, "real").offScale, true);
  assert.equal(drawRadius(NEPTUNE_AU, "real").offScale, false);
});

test("proiezione: andata e ritorno, inclinazione, zoom e spostamento", () => {
  const v: SolarView = { cx: 400, cy: 300, Rx: 200, Ry: 128, k: 1, panX: 0, panY: 0 };
  const c = projectPolar(0, 0, v);
  assert.deepEqual(c, { x: 400, y: 300 });
  const east = projectPolar(0, 1, v);
  assert.ok(Math.abs(east.x - 600) < 1e-9 && Math.abs(east.y - 300) < 1e-9);
  const north = projectPolar(90, 1, v); // antioraria: longitudine 90° è «su» sullo schermo
  assert.ok(Math.abs(north.x - 400) < 1e-9 && Math.abs(north.y - (300 - 200 * 0.64)) < 1e-9);
  const z: SolarView = { ...v, k: 2.5, panX: 30, panY: -12 };
  for (const [lon, f] of [[10, 0.3], [123, 0.9], [271, 0.55], [359, 1.1]] as const) {
    const q = projectPolar(lon, f, z);
    const back = unprojectPolar(q.x, q.y, z);
    assert.ok(Math.abs(back.f - f) < 1e-9 && Math.abs(back.lonDeg - lon) < 1e-9);
  }
});

test("v31 · camera 3D: dall'alto coincide con la vista piatta, inclinata è in prospettiva", () => {
  const flat: SolarView = { cx: 400, cy: 300, Rx: 200, Ry: 200, k: 1, panX: 0, panY: 0 };
  // pitch 90 e camera molto lontana = proiezione piatta senza schiacciamento
  const top: SolarView = { ...flat, yaw: 0, pitch: 90, dist: 1e6 };
  for (const [lon, f] of [[0, 1], [90, 0.5], [200, 0.8]] as const) {
    const a = projectPolar(lon, f, flat);
    const b = projectPolar(lon, f, top);
    assert.ok(Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3, `${lon}`);
  }
  // elevazione 40°: schiacciamento ≈ sin 40° e lato vicino (in basso) più grande di quello lontano
  const tilt: SolarView = { ...flat, yaw: 0, pitch: 40, dist: CAM_DIST };
  const near = project3(0, 0, 1, tilt);
  const far = project3(0, 0, -1, tilt);
  assert.ok(near.y > 300 && far.y < 300);
  assert.ok(near.s > 1 && far.s < 1, `${near.s} ${far.s}`);
  assert.ok(near.y - 300 > 300 - far.y, "prospettiva: il lato vicino è più lungo");
  // yaw ruota attorno al Sole: il Sole resta fermo, un pianeta si sposta
  const r0 = project3(1, 0, 0, tilt);
  const r1 = project3(1, 0, 0, { ...tilt, yaw: 60 });
  assert.deepEqual(project3(0, 0, 0, { ...tilt, yaw: 60 }), project3(0, 0, 0, tilt));
  assert.ok(Math.hypot(r1.x - r0.x, r1.y - r0.y) > 50);
  // base ortonormale e destrorsa
  for (const [y, p] of [[0, 90], [33, 40], [-120, 12]]) {
    const { right, up, back } = cameraBasis(y, p);
    const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    assert.ok(Math.abs(dot(right, up)) < 1e-12 && Math.abs(dot(up, back)) < 1e-12 && Math.abs(dot(right, back)) < 1e-12);
    const cross = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]];
    assert.ok(Math.abs(dot(cross, back) - 1) < 1e-12);
  }
  // punto inquadrato: va al centro dello schermo
  const w = polarToWorld(123, 0.7);
  const foc = project3(w.X, 0, w.Z, { ...tilt, tx: w.X, tz: w.Z });
  assert.ok(Math.abs(foc.x - 400) < 1e-9 && Math.abs(foc.y - 300) < 1e-9);
  assert.ok(Math.abs(pitchForSquash(100, 64) - 39.79) < 0.01);
});

test("v31 · fit3d: l'anello intero (FIT_OUT) in prospettiva sta nell'area, centrato", () => {
  for (const [w, h, p] of [[1366, 440, 40], [368, 300, 40], [820, 150, 17.5], [300, 600, 60]]) {
    const f = fit3d(w, h, 14, 0, p);
    const v: SolarView = { cx: w / 2 + f.dx, cy: h / 2 + f.dy, Rx: f.R, Ry: f.R, k: 1, panX: 0, panY: 0, yaw: 0, pitch: p, dist: CAM_DIST };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 360; i += 2) {
      const q = projectPolar(i, 1.3, v);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    assert.ok(x0 >= 14 - 0.5 && x1 <= w - 14 + 0.5 && y0 >= 14 - 0.5 && y1 <= h - 14 + 0.5, `${w}x${h}: ${x0},${y0}–${x1},${y1}`);
    assert.ok(Math.abs((x0 + x1) / 2 - w / 2) < 1 && Math.abs((y0 + y1) / 2 - h / 2) < 1);
  }
});

test("fitRadii: il sistema sta nel rettangolo libero; in un'area larga e bassa si allarga in orizzontale", () => {
  for (const [w, h] of [[1366, 440], [368, 200], [480, 140], [300, 600], [820, 150]]) {
    const { Rx, Ry } = fitRadii(w, h);
    assert.ok(Rx * 1.3 <= w / 2 + 1e-9, `Rx ${Rx} w ${w}`);
    assert.ok(Ry * 1.3 <= h / 2 + 1e-9 || Ry === 15, `Ry ${Ry} h ${h}`);
    const ratio = Ry / Rx;
    assert.ok(ratio >= 0.3 - 1e-9 && ratio <= 0.64 + 1e-9, `rapporto ${ratio}`);
  }
  // telefono in orizzontale: il sistema usa la larghezza, non resta un nodo
  const land = fitRadii(820, 150);
  const square = fitRadii(230, 150);
  assert.ok(land.Rx > square.Rx * 1.3, `${land.Rx} vs ${square.Rx}`);
  // area alta: inclinazione del mockup 0,64
  const tall = fitRadii(368, 400);
  assert.ok(Math.abs(tall.Ry / tall.Rx - 0.64) < 1e-9);
});

/* ------------------------------------------------------------------ pianeti */

test("pianeti: dati NSSDC e distanza dalla Terra (Marte al 10 dic 2026 ≈ 164 mln km, dentro l'intervallo)", () => {
  assert.equal(PLANETS.length, 8);
  const mars = PLANETS.find((p) => p.id === "marte")!;
  assert.ok(Math.abs(mars.periodDays - 686.98) < 1e-9);
  assert.ok(Math.abs(mars.obliquityDeg - 25.19) < 1e-9);
  assert.ok(Math.abs(mars.rotationH - 24.6229) < 1e-9);
  const d = earthDistanceMkm(Body.Mars, D);
  assert.ok(Math.abs(d - 164) < 3, `Marte ${d}`);
  for (const p of PLANETS.filter((q) => q.id !== "terra")) {
    const dist = earthDistanceMkm(p.body, D);
    assert.ok(dist >= p.earthMinMkm - 1 && dist <= p.earthMaxMkm + 1, `${p.id} ${dist}`);
  }
  const e = helioState(Body.Earth, D);
  assert.ok(Math.abs(e.rAu - 0.985) < 0.01);
  const n = helioState(Body.Neptune, D);
  assert.ok(Math.abs(n.rAu - 29.9) < 0.3);
});

test("formati della scheda", () => {
  assert.equal(fmtDuration(24.6597), "24 h 40 min");
  assert.equal(fmtDuration(24.6229), "24 h 37 min");
  assert.equal(fmtDuration(-17.24), "17 h 14 min");
  assert.equal(fmtDuration(4222.6), "176 giorni");
  assert.deepEqual(fmtOrbitPeriod(686.98), { main: "687 giorni", sub: "1,88 anni terrestri" });
  assert.equal(fmtOrbitPeriod(4332.589).main, "11,9 anni");
});

/* ------------------------------------------------------------------ sonde */

test("sonde: posizioni da tabella JPL Horizons (ordini di grandezza al 10 dic 2026)", () => {
  const v1 = probeState("voyager-1", D)!;
  assert.equal(v1.source, "horizons");
  assert.ok(v1.rAu > 168 && v1.rAu < 178, `V1 ${v1.rAu}`);
  const v2 = probeState("voyager-2", D)!;
  assert.ok(v2.rAu > 140 && v2.rAu < 150, `V2 ${v2.rAu}`);
  const nh = probeState("new-horizons", D)!;
  assert.ok(nh.rAu > 60 && nh.rAu < 72, `NH ${nh.rAu}`);
  const parker = probeState("parker", D)!;
  assert.ok(parker.rAu > 0.05 && parker.rAu < 0.75, `Parker ${parker.rAu}`);
  const lucy = probeState("lucy", D)!;
  assert.ok(lucy.rAu > 3 && lucy.rAu < 6, `Lucy ${lucy.rAu}`);
  // Europa Clipper: sorvolo della Terra del 3 dic 2026
  const ec = probeState("europa-clipper", D)!;
  assert.ok(distanceFromEarthAu(ec, D) < 0.12, `EC ${distanceFromEarthAu(ec, D)}`);
});

test("sonde: interpolazione lineare tra due campioni e continuità", () => {
  const a = tablePosition("voyager-1", new Date("2026-06-01T00:00:00Z"))!;
  const b = tablePosition("voyager-1", new Date("2026-06-15T00:00:00Z"))!;
  const m = tablePosition("voyager-1", new Date("2026-06-08T00:00:00Z"))!;
  assert.ok(Math.abs(m.rAu - (a.rAu + b.rAu) / 2) < 0.01);
  const x1 = tablePosition("parker", new Date("2026-03-01T00:00:00Z"))!;
  const x2 = tablePosition("parker", new Date("2026-03-01T06:00:00Z"))!;
  assert.ok(Math.hypot(x1.x - x2.x, x1.y - x2.y, x1.z - x2.z) < 0.02);
  assert.equal(tablePosition("nessuna", D), null);
});

test("sonde: fuori tabella restano indicative (non inventano un valore «esatto»)", () => {
  assert.equal(inTableCoverage("voyager-1", D), true);
  assert.equal(inTableCoverage("voyager-1", new Date("2040-01-01T00:00:00Z")), false);
  assert.equal(probeState("voyager-1", new Date("2040-01-01T00:00:00Z"))!.source, "estrapolata");
  assert.equal(probeState("voyager-1", new Date("2010-01-01T00:00:00Z"))!.source, "estrapolata");
  // le rotte di fuga proseguono in linea retta oltre l'ultimo campione
  const far = probeState("voyager-1", new Date("2035-01-01T00:00:00Z"))!;
  const near = probeState("voyager-1", new Date("2031-01-01T00:00:00Z"))!;
  assert.ok(far.rAu > near.rAu + 10);
});

test("L1 e L2: 1,5 mln km dalla Terra lungo la linea Sole–Terra", () => {
  const e = helioState(Body.Earth, D);
  const l1 = probeState("soho", D)!;
  const l2 = probeState("jwst", D)!;
  assert.equal(l1.source, "calcolata");
  assert.ok(Math.abs(distanceFromEarthAu(l1, D) - LAGRANGE_AU) < 1e-9);
  assert.ok(Math.abs(distanceFromEarthAu(l2, D) - LAGRANGE_AU) < 1e-9);
  assert.ok(l1.rAu < e.rAu && l2.rAu > e.rAu);
  assert.ok(Math.abs(LAGRANGE_AU * AU_KM - 1_500_000) < 1e-3);
  assert.ok(Math.abs(l1.lonDeg - e.lonDeg) < 0.01);
});

test("elenco sonde: ogni sonda ha dati e ogni tabella una sonda", () => {
  for (const p of PROBES) assert.ok(probeState(p.id, D), p.id);
  assert.equal(PROBES.filter((p) => p.kind === "lagrange").length, 2);
});

/* ------------------------------------------------------------------ etichette */

test("etichette: nessuna sovrapposizione né uscita dall'area, le meno importanti cadono", () => {
  const area: LabelBox = { x: 0, y: 0, w: 300, h: 160 };
  const items = Array.from({ length: 14 }, (_, i) => ({ id: `i${i}`, x: 150 + (i % 3) * 7, y: 80 + (i % 4) * 5, r: 5, w: 70, h: 17, prio: 100 - i }));
  const out = placeLabels(items, area);
  const boxes = [...out.values()];
  assert.ok(boxes.length > 0);
  // con le posizioni lontane quasi tutte trovano posto; se non c'è spazio (ostacolo pieno) nessuna
  for (const b of boxes) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 300 && b.y + b.h <= 160);
  for (let i = 0; i < boxes.length; i += 1)
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const c = boxes[j];
      assert.ok(!(a.x < c.x + c.w && a.x + a.w > c.x && a.y < c.y + c.h && a.y + a.h > c.y), "etichette sovrapposte");
    }
  assert.ok(out.has("i0"), "la più importante ha sempre posto");
  const blocked = placeLabels([{ id: "a", x: 50, y: 50, r: 4, w: 60, h: 16, prio: 1 }], area, { obstacles: [{ x: 0, y: 0, w: 300, h: 160 }] });
  assert.equal(blocked.size, 0);
});

test("etichette: a parità di distanza preferiscono il lato senza tratti di orbita", () => {
  const area: LabelBox = { x: 0, y: 0, w: 400, h: 300 };
  const item = { id: "a", x: 200, y: 150, r: 5, w: 50, h: 16, prio: 10 };
  const plain = placeLabels([item], area, {}).get("a")!;
  // tratto d'orbita verticale che attraversa la posizione scelta senza orbite
  const x = plain.x + plain.w / 2;
  const seg = [{ x, y: plain.y - 30 }, { x, y: plain.y + plain.h + 30 }];
  const moved = placeLabels([item], area, { lines: [seg] }).get("a")!;
  assert.ok(moved, "etichetta piazzata");
  const hit = moved.x < x + 1 && moved.x + moved.w > x - 1 && moved.y < plain.y + plain.h + 30 && moved.y + moved.h > plain.y - 30;
  assert.ok(!hit, "l'etichetta si sposta dal tratto d'orbita");
  // resta comunque vicina al marcatore: niente richiami lunghi
  const dist = Math.hypot(moved.x + moved.w / 2 - 200, moved.y + moved.h / 2 - 150);
  assert.ok(dist < 60, `vicina al marcatore (${dist.toFixed(1)})`);
});

test("etichette: un'orbita attorno al marcatore non le spinge lontano (orbita ammessa, testo con alone)", () => {
  const area: LabelBox = { x: 0, y: 0, w: 400, h: 300 };
  const orbit = Array.from({ length: 73 }, (_, i) => ({ x: 200 + 22 * Math.cos((i * 5 * Math.PI) / 180), y: 150 + 22 * Math.sin((i * 5 * Math.PI) / 180) }));
  const b = placeLabels([{ id: "a", x: 200, y: 150, r: 5, w: 50, h: 16, prio: 10 }], area, { lines: [orbit] }).get("a")!;
  assert.ok(b, "etichetta piazzata");
  const dist = Math.hypot(b.x + b.w / 2 - 200, b.y + b.h / 2 - 150);
  assert.ok(dist < 40, `vicina al marcatore (${dist.toFixed(1)})`);
});

test("apogeo NaN: classificato Terra, mai Sistema solare", () => {
  assert.equal(classifyApogee(Number.NaN), "earth");
  assert.equal(satPassesFilter("solar", Number.NaN), false);
  assert.equal(satPassesFilter("earth", Number.NaN), true);
  assert.equal(classifyApogee(1_500_000), "solar");
});

test("distanze in mln km: una cifra decimale sotto i 10 mln km, virgola italiana", () => {
  assert.equal(fmtMkm(1.5), "1,5 mln km");
  assert.equal(fmtMkm(1.46), "1,5 mln km");
  assert.equal(fmtMkm(2), "2 mln km");
  assert.equal(fmtMkm(164.2), "164 mln km");
});

test("lune: conteggi NASA 2026", () => {
  const m = Object.fromEntries(PLANETS.map((p) => [p.id, p.moons]));
  assert.deepEqual(m, { mercurio: 0, venere: 0, terra: 1, marte: 2, giove: 115, saturno: 293, urano: 29, nettuno: 16 });
});

test("curiosità: niente testo di servizio e nessun numero di lune che contraddica la scheda", () => {
  for (const p of PLANETS) {
    for (const f of p.facts) {
      assert.ok(!/numero nella scheda|\(.*scheda.*\)/i.test(f), p.id + ": " + f);
      const m = /(\d[\d.]*)\s+lune/.exec(f);
      if (m) assert.equal(Number(m[1].replace(/\./g, "")), p.moons, p.id + ": " + f);
    }
  }
});

test("v33 · SUN_INFO: dati NASA coerenti e distanza Terra–Sole ≈ 150 mln km", () => {
  assert.equal(SUN_INFO.name, "Sole");
  assert.equal(SUN_INFO.radiusKm, 696_340);
  assert.ok(SUN_INFO.facts.length >= 3);
  for (const f of SUN_INFO.facts) assert.ok(!/\(numero/i.test(f));
  const d = earthDistanceMkm(Body.Sun, new Date("2026-12-17T12:00:00Z"));
  assert.ok(d > 146 && d < 153, "distanza Terra–Sole attesa ~147-152 mln km, ottenuta " + d);
});
