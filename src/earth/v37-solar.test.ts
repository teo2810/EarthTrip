import test from "node:test";
import assert from "node:assert/strict";
import {
  AU_KM,
  PLANETS,
  PLANET_BY_ID,
  basisFromQuat,
  helioState,
  helioToWorld,
  orbitPath,
  polarToWorld3,
  quatFromEuler,
  scaleRadius,
  slerpQuat,
} from "./solar.ts";
import {
  BODIES,
  LUNAR_INCLINATION_DEG,
  MOON_BY_ID,
  SUN,
  bodyRadiusF,
  moonOffset,
  moonOrbitF,
  moonPole,
  ringOuterRatio,
} from "./bodies.ts";
import {
  ZERO_VEL,
  applyPanBy,
  applyZoomAt,
  camBasis,
  flightAt,
  makeFlight,
  orbitCam,
  stepDamping,
  type Cam,
} from "./solar-cam.ts";

const near = (a: number, b: number, eps: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg ?? "near"}: ${a} vs ${b} (eps ${eps})`);

test("v37 · movimento 360° libero con quaternioni: passaggio continuo sopra Polo Nord, capovolto e sotto Polo Sud senza gimbal lock", () => {
  let c: Cam = {
    tx: 0,
    ty: 0,
    tz: 0,
    dist: 6,
    yaw: 0,
    pitch: 0,
    roll: 0,
    q: quatFromEuler(0, 0, 0),
    whole: 0,
    stage: 0,
  };
  let sawNorthPole = false;
  let sawSouthPole = false;
  let sawUpsideDown = false;

  for (let i = 0; i < 72; i += 1) {
    c = orbitCam(c, 0, 5);
    assert.ok(c.q, "quaternione presente");
    const qLen = Math.hypot(c.q[0], c.q[1], c.q[2], c.q[3]);
    near(qLen, 1, 1e-9, "quaternione unitario step " + i);
    const { right, up, back } = basisFromQuat(c.q);
    for (const v of [...right, ...up, ...back]) assert.ok(Number.isFinite(v), "nessun NaN");
    near(right[0] * up[0] + right[1] * up[1] + right[2] * up[2], 0, 1e-9, "right·up = 0");
    near(up[0] * back[0] + up[1] * back[1] + up[2] * back[2], 0, 1e-9, "up·back = 0");
    if (back[1] > 0.99) sawNorthPole = true;
    if (back[1] < -0.99) sawSouthPole = true;
    if (up[1] < -0.99) sawUpsideDown = true;
  }

  assert.ok(sawNorthPole, "passa sopra il Polo Nord eclittico");
  assert.ok(sawSouthPole, "passa sotto il Polo Sud eclittico");
  assert.ok(sawUpsideDown, "ruota capovolto oltre i poli senza flip");
  // Dopo 360° torna alla base iniziale
  const end = camBasis(c);
  near(end.back[2], 1, 1e-6, "back.z torna a +1 dopo 360°");
  near(end.up[1], 1, 1e-6, "up.y torna a +1 dopo 360°");
});

test("v37 · stepDamping con freeOrbit attraversa i poli e applyPanBy/applyZoomAt funzionano a 0° e -45°", () => {
  let c: Cam = {
    tx: 0,
    ty: 0,
    tz: 0,
    dist: 4,
    yaw: 0,
    pitch: 80,
    roll: 0,
    q: quatFromEuler(0, 80, 0),
    whole: 0,
    stage: 0,
  };
  let vel = { ...ZERO_VEL, dPitch: 180 };
  let crossed = false;
  for (let i = 0; i < 40; i += 1) {
    const r = stepDamping(c, vel, 0.02, { dMin: 0.01, dMax: 20, pitchMin: 8, pitchMax: 90, freeOrbit: true, lambda: 4 });
    c = r.cam;
    vel = r.vel;
    if (camBasis(c).up[1] < 0) crossed = true;
  }
  assert.ok(crossed, "inerzia supera il polo Nord senza bloccarsi");

  // Pan e zoom a pitch = 0° (vista di taglio) e pitch = -45° (sotto l'eclittica)
  for (const p of [0, -45]) {
    const base: Cam = { tx: 0.2, ty: 0.05, tz: -0.1, dist: 3, yaw: 25, pitch: p, roll: 0, q: quatFromEuler(25, p, 0), whole: 0, stage: 0 };
    const panned = applyPanBy(base, 600, 40, -30);
    assert.ok(Number.isFinite(panned.tx) && Number.isFinite(panned.ty ?? 0) && Number.isFinite(panned.tz));
    assert.notEqual(panned.ty, base.ty, "pan 3D aggiorna anche ty");
    const zoomed = applyZoomAt(panned, { cx: 400, cy: 300 }, 600, 520, 220, 1.35, 0.01, 20, false);
    assert.ok(Number.isFinite(zoomed.tx) && Number.isFinite(zoomed.ty ?? 0) && Number.isFinite(zoomed.tz));
    assert.ok(zoomed.dist < panned.dist);
  }

  // Volo SLERP tra emisfero sud e emisfero nord
  const qA = quatFromEuler(10, -40, 0);
  const qB = quatFromEuler(160, 35, 0);
  const f = makeFlight(
    { tx: 0, ty: -0.1, tz: 0, dist: 4, yaw: 10, pitch: -40, roll: 0, q: qA, whole: 0, stage: 0 },
    { tx: 0.5, ty: 0.08, tz: 0.2, dist: 1.5, yaw: 160, pitch: 35, roll: 0, q: qB, whole: 0, stage: 0 },
    1000,
    0,
  );
  const mid = flightAt(f, 500).cam;
  assert.ok(mid.q && Number.isFinite(mid.ty ?? 0));
  near(Math.hypot(...slerpQuat(qA, qB, 0.5)), 1, 1e-9, "slerp unitario");
});

test("v37 · orbite 3D reali di default (inclinazioni vere) e proiezione piatta con Appiattito (flat=true)", () => {
  const date = new Date(Date.UTC(2026, 11, 18, 12));
  const expectedInc: Record<string, [number, number]> = {
    mercurio: [6.7, 7.3],
    venere: [3.2, 3.6],
    terra: [0, 0.05],
    marte: [1.7, 2.0],
    giove: [1.15, 1.45],
    saturno: [2.35, 2.65],
    urano: [0.65, 0.9],
    nettuno: [1.65, 1.9],
  };

  for (const p of PLANETS) {
    const path = orbitPath(p, date, 120);
    const maxLat = Math.max(...path.map((q) => Math.abs(q.latDeg)));
    const [lo, hi] = expectedInc[p.id];
    assert.ok(maxLat >= lo && maxLat <= hi, `${p.id} inclinazione ${maxLat.toFixed(2)}° fuori [${lo}, ${hi}]`);

    const maxY3d = Math.max(...path.map((q) => Math.abs(polarToWorld3(q.lonDeg, q.latDeg, scaleRadius(q.rAu, "log"), false).Y)));
    const maxYFlat = Math.max(...path.map((q) => Math.abs(polarToWorld3(q.lonDeg, q.latDeg, scaleRadius(q.rAu, "log"), true).Y)));
    if (p.id !== "terra") assert.ok(maxY3d > 0.002, `${p.id} ha quota Y 3D non nulla (${maxY3d})`);
    assert.equal(maxYFlat, 0, `${p.id} appiattito ha Y === 0`);
  }

  // Luna: inclinazione reale ~5,145° sull'eclittica con flat=false, Y=0 con flat=true
  const luna = MOON_BY_ID.luna;
  const p3d = moonPole(luna, false);
  near((Math.acos(p3d[1]) * 180) / Math.PI, LUNAR_INCLINATION_DEG, 1e-4, "polo Luna 5,145°");
  const pFlat = moonPole(luna, true);
  assert.deepEqual(pFlat, [0, 1, 0]);
  const rOrb = moonOrbitF(luna, "real");
  let maxLunaY3d = 0;
  let maxLunaYFlat = 0;
  for (let k = 0; k < 24; k += 1) {
    const t = date.getTime() + (k / 24) * luna.periodDays * 86_400_000;
    maxLunaY3d = Math.max(maxLunaY3d, Math.abs(moonOffset(luna, t, "real", false)[1]));
    maxLunaYFlat = Math.max(maxLunaYFlat, Math.abs(moonOffset(luna, t, "real", true)[1]));
  }
  near(maxLunaY3d, rOrb * Math.sin((LUNAR_INCLINATION_DEG * Math.PI) / 180), rOrb * 1e-3, "Luna Y max 3D");
  near(maxLunaYFlat, 0, 1e-15, "Luna Y flat = 0");
});

test("v37 · Scala reale 1:1 astronomica esatta: bodyRadius / orbitDistance === km / km (< 1e-6 errore relativo)", () => {
  const date = new Date(Date.UTC(2026, 11, 18, 12));
  const checkRatio = (radiusKm: number, distAu: number, label: string) => {
    const rScene = bodyRadiusF(radiusKm, "real");
    const dScene = scaleRadius(distAu, "real");
    const got = rScene / dScene;
    const expected = radiusKm / (distAu * AU_KM);
    const relErr = Math.abs(got - expected) / expected;
    assert.ok(relErr < 1e-6, `${label}: relErr=${relErr} (got=${got}, expected=${expected})`);
  };

  // Sole rispetto a 1 UA (orbita terrestre)
  checkRatio(SUN.radiusKm, 1, "Sole / 1 UA");

  // Pianeti (Terra, Giove, Saturno + anelli esterni, Nettuno) alla distanza istantanea reale
  for (const id of ["terra", "giove", "saturno", "nettuno"] as const) {
    const p = PLANET_BY_ID[id];
    const st = helioState(p.body, date);
    checkRatio(BODIES[id].radiusKm, st.rAu, id);
    const w = helioToWorld(st, "real", false);
    near(Math.hypot(w.X, w.Y, w.Z), scaleRadius(st.rAu, "real"), 1e-12, id + " norma 3D 1:1");
  }

  // Anelli di Saturno in 1:1
  const sat = BODIES.saturno;
  const satRingKm = sat.radiusKm * ringOuterRatio(sat);
  checkRatio(satRingKm, PLANET_BY_ID.saturno.aAu, "Anelli di Saturno");

  // Sistema Terra-Luna 1:1 (~60,27 raggi terrestri)
  const luna = MOON_BY_ID.luna;
  const earthR = bodyRadiusF(BODIES.terra.radiusKm, "real");
  const moonR = bodyRadiusF(luna.radiusKm, "real");
  const moonDist = moonOrbitF(luna, "real");
  near(moonDist / earthR, luna.aKm / BODIES.terra.radiusKm, 1e-10, "distanza Terra-Luna / R_Terra");
  near(moonR / moonDist, luna.radiusKm / luna.aKm, 1e-10, "R_Luna / distanza Terra-Luna");
});
