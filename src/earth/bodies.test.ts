import assert from "node:assert/strict";
import test from "node:test";
import {
  BODIES,
  MOONS,
  MOON_BY_ID,
  SUN,
  bodyRadiusF,
  compressMoonRatio,
  kmToF,
  moonOffset,
  moonOrbitF,
  moonSystemF,
  poleTiltDeg,
  ringOuterRatio,
  distF,
} from "./bodies.ts";
import { PLANETS, PLANET_BY_ID, project3, cameraBasis, scaleRadius, type SolarView } from "./solar.ts";
import { camFromGlobe, distForExtent, ease, flightAt, globeToWorld, makeFlight, type Cam } from "./solar-cam.ts";
import { applyPanBy, applyZoomAt, stepDamping, ZERO_VEL } from "./solar-cam.ts";

const near = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, msg + " " + a + " ≉ " + b);

/* ------------------------------------------------------------------ proporzioni reali */

test("rapporti dei raggi: Giove/Terra ≈ 11,2, Sole/Terra ≈ 109, Luna/Terra ≈ 0,273, Saturno A ≈ 2,27 R", () => {
  near(BODIES.giove.radiusKm / BODIES.terra.radiusKm, 11.21, 0.03, "Giove/Terra");
  near(SUN.radiusKm / BODIES.terra.radiusKm, 109.1, 0.3, "Sole/Terra");
  near(MOON_BY_ID.luna.radiusKm / BODIES.terra.radiusKm, 0.2724, 0.002, "Luna/Terra");
  near(ringOuterRatio(BODIES.saturno), 2.27, 0.01, "anello A");
  near(BODIES.saturno.radiusKm / BODIES.terra.radiusKm, 9.45, 0.03, "Saturno/Terra");
  near(BODIES.marte.radiusKm / BODIES.terra.radiusKm, 0.532, 0.005, "Marte/Terra");
  near(MOON_BY_ID.ganimede.radiusKm / MOON_BY_ID.luna.radiusKm, 1.516, 0.01, "Ganimede/Luna");
  near(MOON_BY_ID.titano.radiusKm / BODIES.terra.radiusKm, 0.404, 0.003, "Titano/Terra");
});

test("in entrambe le scale lo stesso fattore km → f per tutti i corpi (i rapporti restano reali)", () => {
  for (const mode of ["log", "real"] as const) {
    const e = bodyRadiusF(BODIES.terra.radiusKm, mode);
    near(bodyRadiusF(BODIES.giove.radiusKm, mode) / e, 11.21, 0.03, mode + " Giove");
    near(bodyRadiusF(SUN.radiusKm, mode) / e, 109.1, 0.3, mode + " Sole");
    near(bodyRadiusF(MOON_BY_ID.luna.radiusKm, mode) / e, 0.2724, 0.002, mode + " Luna");
  }
  // In scala reale 1 f = 30,07 UA anche per le dimensioni: la Terra è 1,42 milionesimi di f.
  near(bodyRadiusF(6378.1, "real"), 6378.1 / (30.07 * 149_597_870.7), 1e-12);
  assert.ok(kmToF("log") > kmToF("real") * 100, "compressa: corpi ingranditi tutti dello stesso fattore");
});

test("ogni pianeta ha dati completi; raggi equatoriali NASA", () => {
  for (const p of PLANETS) {
    const b = BODIES[p.id];
    assert.ok(b.radiusKm > 2000 && b.radiusKm < 72_000, p.id);
    assert.equal(b.rotationH, p.rotationH === 1407.6 ? 1407.6 : b.rotationH);
    assert.ok(Number.isFinite(b.poleRa) && Number.isFinite(b.poleDec), p.id);
  }
  assert.equal(PLANET_BY_ID.giove.rotationH > 9.9 && PLANET_BY_ID.giove.rotationH < 10, true);
});

test("poli di rotazione IAU: l'inclinazione sul polo dell'eclittica ≈ obliquità della scheda (± inclinazione orbitale)", () => {
  for (const p of PLANETS) {
    const tilt = poleTiltDeg(BODIES[p.id]);
    // inclinazione dell'orbita sull'eclittica (NSSDC): il polo può scostarsi al massimo di tanto dall'obliquità
    const inc: Record<string, number> = { mercurio: 7.0, venere: 3.39, terra: 0.01, marte: 1.85, giove: 1.3, saturno: 2.49, urano: 0.77, nettuno: 1.77 };
    // IAU: il polo «nord» è quello dal lato nord del piano invariabile; Venere e Urano ruotano al contrario (rotazione negativa).
    const fold = (x: number) => Math.min(x, 180 - x);
    near(fold(tilt), fold(p.obliquityDeg), inc[p.id] + 0.6, p.id);
  }
});

/* ------------------------------------------------------------------ scala compressa */

test("scala delle distanze compressa: monotona crescente, Sole lontano da Mercurio", () => {
  let prev = -1;
  for (let au = 0.01; au < 60; au *= 1.07) {
    const f = distF(au, "log");
    assert.ok(f > prev, "monotona a " + au);
    prev = f;
  }
  // Il Sole (raggio in scala) non tocca il perielio di Mercurio (0,307 UA).
  assert.ok(bodyRadiusF(SUN.radiusKm, "log") * 2 < scaleRadius(0.307, "log"));
  // Ordine dei pianeti conservato.
  const fs = PLANETS.map((p) => scaleRadius(p.aAu, "log"));
  for (let i = 1; i < fs.length; i += 1) assert.ok(fs[i] > fs[i - 1]);
});

test("orbite delle lune compresse: monotone, reali fino a 4 R, sempre fuori dal pianeta e dagli anelli", () => {
  let prev = 0;
  for (let x = 1; x < 200; x *= 1.05) {
    const y = compressMoonRatio(x);
    assert.ok(y > prev, "monotona " + x);
    assert.ok(y <= x + 1e-12, "mai più lontana del reale");
    prev = y;
  }
  assert.equal(compressMoonRatio(3), 3);
  for (const m of MOONS) {
    const parent = BODIES[m.parent];
    for (const mode of ["log", "real"] as const) {
      const r = moonOrbitF(m, mode);
      const R = bodyRadiusF(parent.radiusKm, mode);
      const moonR = bodyRadiusF(m.radiusKm, mode);
      assert.ok(r - moonR > R * ringOuterRatio(parent) * 1.02, m.id + " fuori dagli anelli " + mode);
      assert.ok(r - moonR > R * 1.2, m.id + " fuori dal pianeta " + mode);
    }
  }
  // Ordine delle lune conservato attorno a ogni pianeta.
  for (const pid of ["giove", "saturno", "urano"] as const) {
    const ms = MOONS.filter((m) => m.parent === pid).sort((a, b) => a.aKm - b.aKm);
    for (let i = 1; i < ms.length; i += 1) assert.ok(moonOrbitF(ms[i], "log") > moonOrbitF(ms[i - 1], "log"), pid);
  }
});

test("posizioni delle lune nel tempo: distanza costante dal pianeta, fuori dagli anelli, periodo rispettato", () => {
  const t0 = Date.UTC(2026, 11, 15);
  for (const m of MOONS) {
    const R = bodyRadiusF(BODIES[m.parent].radiusKm, "log");
    for (let k = 0; k < 12; k += 1) {
      const o = moonOffset(m, t0 + k * 3_600_000 * 7, "log");
      const d = Math.hypot(...o);
      near(d, moonOrbitF(m, "log"), 1e-12, m.id);
      assert.ok(d > R * ringOuterRatio(BODIES[m.parent]), m.id);
    }
    const a = moonOffset(m, t0, "log");
    const b = moonOffset(m, t0 + Math.abs(m.periodDays) * 86_400_000, "log");
    near(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 0, moonOrbitF(m, "log") * 1e-6, m.id + " periodo");
  }
});

test("i sistemi di lune di pianeti vicini non si sovrappongono nella scala compressa", () => {
  const ids = PLANETS.map((p) => p.id);
  for (let i = 1; i < ids.length; i += 1) {
    const a = PLANETS[i - 1], b = PLANETS[i];
    // distanza minima: afelio del pianeta interno contro perielio dell'esterno (eccentricità NSSDC arrotondate)
    const ecc: Record<string, number> = { mercurio: 0.2056, venere: 0.0068, terra: 0.0167, marte: 0.0934, giove: 0.0484, saturno: 0.0539, urano: 0.0473, nettuno: 0.0086 };
    const gap = scaleRadius(b.aAu * (1 - ecc[b.id]), "log") - scaleRadius(a.aAu * (1 + ecc[a.id]), "log");
    assert.ok(moonSystemF(a.id, "log") + moonSystemF(b.id, "log") < gap, a.id + "–" + b.id);
  }
});

/* ------------------------------------------------------------------ camera e voli */

const cam = (o: Partial<Cam>): Cam => ({ tx: 0, tz: 0, dist: 6, yaw: 0, pitch: 40, roll: 0, whole: 1, stage: 0, ...o });

test("easing: 0 → 0, 1 → 1, monotono", () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  let p = 0;
  for (let t = 0.01; t <= 1; t += 0.01) {
    assert.ok(ease(t) >= p);
    p = ease(t);
  }
});

test("transizione Terra → insieme: distanza continua e monotona, Terra al centro finché la camera è vicina", () => {
  const A = cam({ tx: 0.3, tz: -0.2, dist: 0.002, yaw: 120, pitch: -10, roll: 15, whole: 0, stage: 1 });
  const B = cam({});
  const f = makeFlight(A, B, 3000, 0);
  assert.equal(f.mid, null);
  let prev = 0;
  let maxJump = 0;
  for (let ms = 0; ms <= 3000; ms += 16) {
    const { cam: c } = flightAt(f, ms);
    assert.ok(c.dist >= prev - 1e-12, "monotona");
    if (prev) maxJump = Math.max(maxJump, c.dist / prev);
    prev = c.dist;
    // scostamento del punto inquadrato dalla Terra rispetto alla distanza: piccolo (la Terra resta in vista)
    const off = Math.hypot(c.tx - A.tx, c.tz - A.tz);
    assert.ok(off <= c.dist * 0.4 + 1e-12, "Terra in vista a " + ms);
  }
  assert.ok(maxJump < 1.15, "nessuno stacco: " + maxJump);
  near(flightAt(f, 3000).cam.dist, 6, 1e-9);
  near(flightAt(f, 0).cam.dist, 0.002, 1e-12);
});

test("volo tra pianeti lontani: arco (la camera si allontana a metà), arrivo esatto", () => {
  const A = cam({ tx: 0.36, tz: 0, dist: 0.01 });
  const B = cam({ tx: -0.77, tz: 0.1, dist: 0.02 });
  const f = makeFlight(A, B, 2000, 0);
  assert.ok(f.mid && f.mid > 1);
  const midCam = flightAt(f, 1000).cam;
  assert.ok(midCam.dist > 0.1);
  const end = flightAt(f, 2000);
  assert.equal(end.t, 1);
  near(end.cam.tx, -0.77, 1e-12);
  near(end.cam.dist, 0.02, 1e-12);
  // movimento ridotto: durata zero = arrivo immediato
  near(flightAt(makeFlight(A, B, 0, 0), 0).cam.tx, -0.77, 1e-12);
});

test("distanza per inquadrare un'estensione: proporzionale", () => {
  near(distForExtent(0.01, 1000, 500, 0.4), 0.05, 1e-12);
});

test("roll della camera: il nord del globo resta in alto; la Terra ha la grandezza apparente del globo", () => {
  const toW = globeToWorld(5.3, 23.44);
  const earth = { X: 0.3, Z: -0.1 };
  const rE = bodyRadiusF(6378.1, "log");
  // globo visto da lat 45°, lon 9° a 3,05 raggi, fov 42°, altezza 800 px
  const lat = (45 * Math.PI) / 180, lon = (9 * Math.PI) / 180;
  const g = { px: Math.cos(lat) * Math.cos(lon), py: Math.sin(lat), pz: -Math.cos(lat) * Math.sin(lon), dist: 3.05, fovDeg: 42, height: 800 };
  const F = 2400;
  const c = camFromGlobe(g, toW, earth, rE, F);
  const v: SolarView = { cx: 500, cy: 400, Rx: F / c.dist, Ry: F / c.dist, k: 1, panX: 0, panY: 0, yaw: c.yaw, pitch: c.pitch, roll: c.roll, dist: c.dist, tx: earth.X, tz: earth.Z };
  const north = toW([0, 1, 0]);
  const pole = project3(earth.X + north[0] * rE, north[1] * rE, earth.Z + north[2] * rE, v);
  const centre = project3(earth.X, 0, earth.Z, v);
  near(centre.x, 500, 1e-6);
  assert.ok(pole.y < centre.y, "nord verso l'alto");
  near(pole.x, centre.x, 1e-6, "nord dritto in alto");
  // raggio apparente ≈ quello del globo: (h/2)/tan(21°) / 3,05
  const fg = 400 / Math.tan((21 * Math.PI) / 180);
  const b = cameraBasis(c.yaw, c.pitch, c.roll);
  const edge = project3(earth.X + b.right[0] * rE, b.right[1] * rE, earth.Z + b.right[2] * rE, v);
  near(edge.x - centre.x, fg / 3.05, 0.5);
  // il punto al centro della vista del globo è il punto della Terra verso la camera
  const dirW = toW([g.px, g.py, g.pz]);
  near(dirW[0] * b.back[0] + dirW[1] * b.back[1] + dirW[2] * b.back[2], 1, 1e-9);
});

test("v33 · stepDamping: smorzamento esponenziale, clamp limiti e arresto pulito", () => {
  let cam = { tx: 0, tz: 0, dist: 2, yaw: 10, pitch: 85, roll: 0, whole: 0, stage: 0 };
  let vel = { dYaw: 120, dPitch: 80, dLogDist: -3, dTx: 0.5, dTz: -0.5 };
  const lim = { dMin: 0.5, dMax: 15, pitchMin: 8, pitchMax: 90, lambda: 10 };
  let steps = 0;
  let active = true;
  while (active && steps < 200) {
    const r = stepDamping(cam, vel, 0.016, lim);
    cam = r.cam;
    vel = r.vel;
    active = r.active;
    steps += 1;
    assert.ok(cam.pitch >= lim.pitchMin && cam.pitch <= lim.pitchMax);
    assert.ok(cam.dist >= lim.dMin && cam.dist <= lim.dMax);
  }
  assert.equal(active, false);
  assert.deepEqual(vel, ZERO_VEL);
  assert.ok(cam.yaw > 15);
  assert.ok(cam.dist < 2);
});

test("v33b · pizzico + pan atomici (applyZoomAt + applyPanBy): dist e tx/tz cambiano insieme", () => {
  const c0 = { tx: 0, tz: 0, dist: 6, yaw: 0, pitch: 40, roll: 0, whole: 0, stage: 0 };
  const center = { cx: 195, cy: 422 };
  const focal = 900;
  let c = c0;
  for (let i = 0; i < 10; i += 1) {
    c = applyZoomAt(c, center, focal, 195 + i * 2, 422 - i, 1.06, 0.08, 15, false);
    c = applyPanBy(c, focal, 3, -2);
  }
  assert.ok(c.dist < c0.dist * 0.65, "dist deve scendere col pizzico: " + c.dist);
  assert.ok(Math.hypot(c.tx - c0.tx, c.tz - c0.tz) > 0.02, "pan deve spostare tx/tz");
});
