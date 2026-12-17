import { test } from "node:test";
import assert from "node:assert/strict";
import { DBL_MS, isDoubleClick, nearestPlanet, pickTarget, planetHitRadius, type HitBody, type HitLabel } from "./solar-hit.ts";

// Vista d'insieme su telefono: Venere, Terra e Marte a pochi pixel, sonde vicino alla Terra e a Marte.
const phone: HitBody[] = [
  { key: "venere", kind: "planet", x: 190, y: 400, r: 3 },
  { key: "terra", kind: "planet", x: 204, y: 396, r: 3 },
  { key: "marte", kind: "planet", x: 214, y: 410, r: 3 },
  { key: "europa-clipper", kind: "probe", x: 205, y: 398, r: 5 },
  { key: "psyche", kind: "probe", x: 216, y: 412, r: 5 },
  { key: "cluster", kind: "cluster", x: 219, y: 381, r: 5 },
];

test("pianeti prima delle missioni: Terra sotto Europa Clipper resta Terra", () => {
  assert.equal(pickTarget(204, 396, phone)?.key, "terra");
  assert.equal(pickTarget(205, 398, phone)?.key, "terra");
});

test("pianeti vicini: vince il centro più vicino (Venere → Venere, Marte → Marte)", () => {
  assert.equal(pickTarget(190, 400, phone)?.key, "venere");
  assert.equal(pickTarget(214, 410, phone)?.key, "marte");
  assert.equal(pickTarget(216, 412, phone)?.key, "marte");
  assert.equal(pickTarget(196, 399, phone)?.key, "venere");
});

test("missione lontana dai pianeti: si sceglie la missione", () => {
  const b: HitBody[] = [...phone, { key: "voyager-1", kind: "probe", x: 40, y: 300, r: 5 }];
  assert.deepEqual(pickTarget(43, 302, b), { key: "voyager-1", kind: "probe", via: "body" });
  assert.equal(pickTarget(260, 300, b), null);
});

test("disco grande: dentro il disco vince sempre quel pianeta, anche con una luna o una sonda sopra", () => {
  const b: HitBody[] = [
    { key: "giove", kind: "planet", x: 500, y: 300, r: 120 },
    { key: "juno", kind: "probe", x: 560, y: 300, r: 5 },
  ];
  assert.equal(pickTarget(560, 300, b)?.key, "giove");
  assert.equal(pickTarget(500 + 124, 300, b)?.key, "giove");
});

test("pianeta piccolo accanto a un disco grande: il tocco sul piccolo resta al piccolo", () => {
  const b: HitBody[] = [
    { key: "saturno", kind: "planet", x: 300, y: 300, r: 40 },
    { key: "urano", kind: "planet", x: 352, y: 300, r: 4 },
  ];
  assert.equal(pickTarget(350, 300, b)?.key, "urano");
  assert.equal(pickTarget(320, 300, b)?.key, "saturno");
});

test("etichette cliccabili: prima quelle dei pianeti, poi le altre", () => {
  const labels: HitLabel[] = [
    { key: "terra", kind: "planet", x: 230, y: 420, w: 50, h: 16 },
    { key: "psyche", kind: "probe", x: 260, y: 426, w: 48, h: 16 },
  ];
  assert.deepEqual(pickTarget(240, 428, phone, labels), { key: "terra", kind: "planet", via: "label" });
  assert.deepEqual(pickTarget(300, 436, phone, labels), { key: "psyche", kind: "probe", via: "label" });
});

test("raggio minimo della zona di un pianeta", () => {
  assert.equal(planetHitRadius(2), 14);
  assert.equal(planetHitRadius(2, { minPlanetR: 18 }), 18);
  assert.equal(planetHitRadius(100), 106);
});

test("pianeta più vicino per il doppio clic nel vuoto", () => {
  assert.equal(nearestPlanet(230, 410, phone), "marte");
  assert.equal(nearestPlanet(600, 600, phone), null);
});

test("doppio clic: entro il tempo e la distanza", () => {
  assert.equal(isDoubleClick(null, 100, 0, 0), false);
  assert.equal(isDoubleClick({ t: 100, x: 10, y: 10 }, 100 + DBL_MS - 1, 20, 12), true);
  assert.equal(isDoubleClick({ t: 100, x: 10, y: 10 }, 100 + DBL_MS + 1, 10, 10), false);
  assert.equal(isDoubleClick({ t: 100, x: 10, y: 10 }, 200, 60, 10), false);
});

test("v33 · Sole cliccabile da sfera ed etichetta + nearestPlanet", () => {
  const bodies: HitBody[] = [
    { key: "sun", kind: "sun", x: 500, y: 400, r: 22 },
    { key: "mercurio", kind: "planet", x: 560, y: 400, r: 4 },
  ];
  const labels: HitLabel[] = [{ key: "sun", kind: "sun", x: 480, y: 350, w: 40, h: 16 }];
  assert.deepEqual(pickTarget(500, 400, bodies, labels), { key: "sun", kind: "sun", via: "body" });
  assert.deepEqual(pickTarget(495, 358, bodies, labels), { key: "sun", kind: "sun", via: "label" });
  assert.equal(nearestPlanet(510, 430, bodies, 40), "sun");
});

test("v33 · sfera 3D della Luna cliccabile accanto alla Terra", () => {
  const bodies: HitBody[] = [
    { key: "terra", kind: "planet", x: 400, y: 300, r: 30 },
    { key: "luna", kind: "moon", x: 460, y: 300, r: 8 },
  ];
  assert.deepEqual(pickTarget(460, 300, bodies, []), { key: "luna", kind: "moon", via: "body" });
  assert.deepEqual(pickTarget(400, 300, bodies, []), { key: "terra", kind: "planet", via: "body" });
});

test("v33 · N3: tocco sull'etichetta di Venere non rubato dal margine invisibile di Marte", () => {
  const bodies: HitBody[] = [
    { key: "venere", kind: "planet", x: 180, y: 200, r: 4 },
    { key: "marte", kind: "planet", x: 210, y: 200, r: 4 },
  ];
  const labels: HitLabel[] = [{ key: "venere", kind: "planet", x: 196, y: 192, w: 44, h: 14 }];
  // Il punto (202, 198) è dentro l'etichetta VENERE ma fuori dal disco di Marte (d=8.2 > r=4), pur dentro minPlanetR=14 di Marte
  assert.deepEqual(pickTarget(202, 198, bodies, labels), { key: "venere", kind: "planet", via: "label" });
});
