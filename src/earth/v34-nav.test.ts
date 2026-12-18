import test from "node:test";
import assert from "node:assert/strict";
import {
  SOLAR_ORDER,
  stepSolarBody,
  solarOrderPos,
  bodyZoomLimits,
  cinematicFlightMs,
  autoOrbitDelta,
  classifyCardSwipe,
  AUTO_HIDE_MS,
  shouldAutoHideChrome,
  showSecondaryLabel,
} from "./v34-nav.ts";
import { BODIES, SUN, bodyRadiusF, ringOuterRatio } from "./bodies.ts";
import type { Cam } from "./solar-cam.ts";

const CAM0: Cam = { tx: 0, tz: 0, dist: 1.5, yaw: 0, pitch: 28, roll: 0, whole: 1, stage: 0 };

test("SOLAR_ORDER parte dal Sole e termina a Nettuno con 9 corpi", () => {
  assert.equal(SOLAR_ORDER.length, 9);
  assert.equal(SOLAR_ORDER[0], "sun");
  assert.equal(SOLAR_ORDER[SOLAR_ORDER.length - 1], "nettuno");
});

test("stepSolarBody scorre avanti, indietro e fa wrap pulito", () => {
  assert.equal(stepSolarBody("sun", 1), "mercurio");
  assert.equal(stepSolarBody("terra", 1), "marte");
  assert.equal(stepSolarBody("terra", -1), "venere");
  assert.equal(stepSolarBody("nettuno", 1), "sun");
  assert.equal(stepSolarBody("sun", -1), "nettuno");
  assert.deepEqual(solarOrderPos("sun"), { index: 1, total: 9 });
  assert.deepEqual(solarOrderPos("saturno"), { index: 7, total: 9 });
});

test("bodyZoomLimits protegge Sole, pianeti e anelli di Saturno dal clipping", () => {
  const sunLim = bodyZoomLimits("sun", "log");
  assert.ok(sunLim.min >= bodyRadiusF(SUN.radiusKm, "log") * 2.2);
  assert.ok(sunLim.max > sunLim.min);

  const satLim = bodyZoomLimits("saturno", "log");
  const satRingR = bodyRadiusF(BODIES.saturno.radiusKm, "log") * ringOuterRatio(BODIES.saturno);
  assert.ok(satLim.min > satRingR, "minDist deve restare fuori dagli anelli di Saturno");

  const moonLim = bodyZoomLimits(null, "log", 1737.4);
  assert.ok(moonLim.min > bodyRadiusF(1737.4, "log") * 2.5);
});

test("cinematicFlightMs rispetta prefers-reduced-motion e scala con la distanza", () => {
  const toPlanet: Cam = { ...CAM0, tx: 0.6, tz: 0.3, dist: 0.02, whole: 0 };
  assert.equal(cinematicFlightMs(CAM0, toPlanet, true), 0);
  const longMs = cinematicFlightMs(CAM0, toPlanet, false);
  const hopMs = cinematicFlightMs(toPlanet, { ...toPlanet, tx: 0.65, tz: 0.31, dist: 0.022 }, false);
  assert.ok(longMs >= 1100 && longMs <= 1750);
  assert.ok(hopMs >= 980 && hopMs < longMs);
});

test("autoOrbitDelta ruota solo quando attivo e senza reduced-motion", () => {
  assert.equal(autoOrbitDelta(0.016, false, false), 0);
  assert.equal(autoOrbitDelta(0.016, true, true), 0);
  assert.ok(autoOrbitDelta(0.016, true, false) > 0);
  assert.ok(autoOrbitDelta(5, true, false) <= 0.5, "clamped dt evita salti");
});

test("classifyCardSwipe distingue swipe orizzontale da scroll verticale e tap", () => {
  assert.equal(classifyCardSwipe(-80, 10, 220), -1);
  assert.equal(classifyCardSwipe(85, -12, 240), 1);
  assert.equal(classifyCardSwipe(20, 5, 150), 0);
  assert.equal(classifyCardSwipe(-60, 55, 220), 0);
  assert.equal(classifyCardSwipe(-90, 5, 1200), 0);
});

test("shouldAutoHideChrome si attiva dopo 3,5 s e rispetta modali, pannello e modalità immersiva", () => {
  const base = {
    idleMs: AUTO_HIDE_MS,
    defenseActive: false,
    panelOpen: false,
    modalOpen: false,
    immersive: false,
    cornerExpanded: false,
    pointerInsideChrome: false,
  };
  assert.equal(shouldAutoHideChrome(base), true);
  assert.equal(shouldAutoHideChrome({ ...base, idleMs: AUTO_HIDE_MS - 100 }), false);
  assert.equal(shouldAutoHideChrome({ ...base, panelOpen: true }), false);
  assert.equal(shouldAutoHideChrome({ ...base, modalOpen: true }), false);
  assert.equal(shouldAutoHideChrome({ ...base, defenseActive: true }), false);
  assert.equal(shouldAutoHideChrome({ ...base, cornerExpanded: true }), false);
  assert.equal(shouldAutoHideChrome({ ...base, pointerInsideChrome: true }), false);
  assert.equal(shouldAutoHideChrome({ ...base, idleMs: 0, immersive: true }), true);
});

test("showSecondaryLabel dirada etichette secondarie in vista d'insieme ma mostra sempre selezione e pianeti", () => {
  assert.equal(showSecondaryLabel("planet", 1.0, false, true), true);
  assert.equal(showSecondaryLabel("sun", 1.0, false, true), true);
  assert.equal(showSecondaryLabel("probe", 1.0, false, true), false);
  assert.equal(showSecondaryLabel("probe", 1.0, true, true), true);
  assert.equal(showSecondaryLabel("probe", 1.8, false, true), true);
  assert.equal(showSecondaryLabel("moon", 1.5, false, false), false);
  assert.equal(showSecondaryLabel("moon", 2.5, false, false), true);
});

test("v34b: con la vista, zoom massimo di Saturno e Sole lascia anelli e alone dentro lo schermo", () => {
  // 1440x900: focale tipica ~ (lato minore) ; usiamo valori plausibili e controlliamo la proporzione
  for (const [focalPx, minSidePx] of [[2600, 900], [1500, 640], [1200, 390]] as const) {
    const view = { focalPx, minSidePx };
    const sat = bodyZoomLimits("saturno", "log", undefined, view);
    const ringR = bodyRadiusF(BODIES.saturno.radiusKm, "log") * ringOuterRatio(BODIES.saturno);
    const ringDiamPx = (2 * ringR * focalPx) / sat.min;
    assert.ok(ringDiamPx <= 0.86 * minSidePx, "anelli di Saturno interi allo zoom massimo");
    assert.ok(sat.min > bodyZoomLimits("saturno", "log").min, "più lontano del vecchio limite");

    const sun = bodyZoomLimits("sun", "log", undefined, view);
    const discDiamPx = (2 * bodyRadiusF(SUN.radiusKm, "log") * focalPx) / sun.min;
    assert.ok(discDiamPx <= 0.62 * minSidePx, "disco solare con alone attorno, senza riempire lo schermo");
    assert.ok(sun.min > bodyZoomLimits("sun", "log").min);
  }
  // senza vista: comportamento precedente invariato
  assert.ok(Math.abs(bodyZoomLimits("sun", "log").min - bodyRadiusF(SUN.radiusKm, "log") * 2.25) < 1e-12);
  // altri pianeti non cambiano
  assert.equal(bodyZoomLimits("giove", "log", undefined, { focalPx: 2600, minSidePx: 900 }).min, bodyZoomLimits("giove", "log").min);
});
