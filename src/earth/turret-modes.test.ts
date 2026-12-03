import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BALANCE } from "./defense-balance.ts";
import { TARGET_IDS, TARGET_NAME, chooseTarget, isTargetId, MODE_IDS, MODE_NAME, canUseMode, dpsFactor, groupDpsFactor, isModeId, modePrice, modeSpec, modesFor } from "./turret-modes.ts";

const KINDS = ["cannon", "missile", "mortar"] as const;

describe("modalità delle torrette: logica", () => {
  it("ogni tipo di torretta ha almeno una modalità e ogni modalità serve almeno un tipo", () => {
    for (const k of KINDS) assert.ok(modesFor(k).length >= 1, k);
    for (const id of MODE_IDS) assert.ok(KINDS.some((k) => modesFor(k).includes(id)), id);
    assert.equal(MODE_IDS.length, 4);
  });

  it("il cannone le ha tutte e quattro, perforante solo il cannone", () => {
    assert.deepEqual(modesFor("cannon"), MODE_IDS);
    assert.ok(!modesFor("mortar").includes("perforante"));
    assert.ok(!modesFor("missile").includes("perforante"));
  });

  it("canUseMode rifiuta valori sconosciuti e modalità non adatte", () => {
    assert.ok(canUseMode("cannon", "raffica"));
    assert.ok(!canUseMode("mortar", "perforante"));
    assert.ok(!canUseMode("cannon", "inventata"));
    assert.ok(!canUseMode("cannon", null));
    assert.ok(!canUseMode("cannon", 3));
    assert.ok(isModeId("esplosiva") && !isModeId("Raffica"));
  });

  it("una sola modalità per torretta: prezzo pieno la prima volta, ridotto per cambiare, mai la stessa", () => {
    for (const id of MODE_IDS) {
      assert.equal(modePrice(id, null), BALANCE.turretModes[id].cost);
      assert.equal(modePrice(id, id), null);
      const other = MODE_IDS.find((x) => x !== id)!;
      const swap = modePrice(id, other)!;
      assert.equal(swap, Math.round(BALANCE.turretModes[id].cost * BALANCE.turretModes.swapFactor));
      assert.ok(swap < modePrice(id, null)!);
    }
  });

  it("senza modalità la torretta resta com'è", () => {
    const n = modeSpec(null);
    assert.deepEqual([n.damage, n.cooldown, n.shots, n.pierce, n.slowFor, n.splash, n.blastMult], [1, 1, 1, 0, 0, 0, 1]);
  });

  it("gli effetti corrispondono ai numeri di BALANCE", () => {
    const r = modeSpec("raffica");
    assert.equal(r.shots, BALANCE.turretModes.raffica.shots);
    assert.ok(r.shots >= 2 && r.spacing > 0 && r.cooldown > 1);
    assert.equal(modeSpec("perforante").pierce, BALANCE.turretModes.perforante.pierce);
    assert.ok(modeSpec("perforante").pierce >= 2);
    assert.ok(modeSpec("rallentante").slowFor > 0 && modeSpec("rallentante").slowRadius > 0);
    const e = modeSpec("esplosiva");
    assert.ok(e.splash > 0 && e.splashFrac > 0 && e.splashFrac < 1 && e.blastMult > 1);
  });

  it("i nomi sono in italiano e tutti diversi", () => {
    const names = MODE_IDS.map((id) => MODE_NAME[id]);
    assert.equal(new Set(names).size, names.length);
    assert.deepEqual(names, ["Raffica", "Perforante", "Rallentante", "Esplosiva"]);
  });
});

describe("modalità delle torrette: bilanciamento", () => {
  const cheapestTurret = Math.min(BALANCE.turrets.cannon.base, BALANCE.turrets.missile.base, BALANCE.turrets.mortar.base);
  const dearestGun = Math.max(...Object.values(BALANCE.gun).map((g) => g.base));

  it("i prezzi stanno nella fascia dello shop (una modalità del cannone o una torretta)", () => {
    for (const id of MODE_IDS) {
      const c = BALANCE.turretModes[id].cost;
      assert.ok(c >= cheapestTurret, `${id} costa troppo poco (${c})`);
      assert.ok(c <= dearestGun * 1.25, `${id} costa troppo (${c})`);
    }
  });

  it("nessuna modalità è chiaramente migliore o peggiore delle altre", () => {
    for (const id of MODE_IDS) {
      const single = dpsFactor(id);
      const group = groupDpsFactor(id);
      assert.ok(single >= 0.7 && single <= 1.3, `${id}: su un bersaglio ${single.toFixed(2)}`);
      assert.ok(group >= 0.7 && group <= 1.6, `${id}: su un gruppo ${group.toFixed(2)}`);
    }
    const costs = MODE_IDS.map((id) => BALANCE.turretModes[id].cost);
    assert.ok(Math.max(...costs) / Math.min(...costs) <= 1.6);
  });

  it("la raffica ricarica più a lungo, il danno per colpo scende", () => {
    const r = modeSpec("raffica");
    assert.ok(r.damage < 1 && r.cooldown > 1);
    assert.ok(r.spacing * (r.shots - 1) < BALANCE.turrets.cannon.cooldown * r.cooldown);
  });

  it("la linea di mira ha opacità valide e un tetto di lunghezza sensato", () => {
    const a = BALANCE.aim;
    for (const v of [a.coneAlpha, a.ghostAlpha, a.mortarAlpha, a.lineAlpha]) assert.ok(v > 0 && v <= 1);
    assert.ok(a.maxLen >= 3.4);
    assert.ok(a.lineWidth > 0 && a.lineWidth < 0.2);
  });

  it("le gittate usate dalle linee esistono per ogni arma", () => {
    assert.ok(BALANCE.turrets.cannon.range > 0 && BALANCE.turrets.mortar.reach > 0);
    for (const m of Object.values(BALANCE.missiles)) assert.ok(m.range > 0);
    for (const g of Object.values(BALANCE.gun)) assert.ok(g.range > 0);
  });
});

describe("bersaglio delle torrette", () => {
  const c = (dTurret: number, dEarth: number, hp: number, boss = false) => ({ dTurret, dEarth, hp, boss });
  const near = c(1, 3, 2);
  const strong = c(2, 4, 9);
  const first = c(3, 1.5, 3);
  const last = c(4, 6, 1);
  const boss = c(5, 5, 50, true);
  const all = [near, strong, first, last];

  it("cinque modalità, tutte con un nome italiano", () => {
    assert.equal(TARGET_IDS.length, 5);
    for (const id of TARGET_IDS) assert.ok(TARGET_NAME[id].length > 2 && isTargetId(id));
    assert.ok(!isTargetId("Vicino") && !isTargetId(null));
  });

  it("ogni modalità sceglie il bersaglio giusto", () => {
    assert.equal(chooseTarget(all, "vicino"), near);
    assert.equal(chooseTarget(all, "forte"), strong);
    assert.equal(chooseTarget(all, "primo"), first);
    assert.equal(chooseTarget(all, "ultimo"), last);
    assert.equal(chooseTarget([...all, boss], "boss"), boss);
    assert.equal(chooseTarget(all, "boss"), near, "senza boss ripiega sul più vicino");
  });

  it("a parità di vita vince il più vicino; senza candidati niente", () => {
    assert.equal(chooseTarget([c(3, 1, 2), c(1, 2, 2)], "forte")?.dTurret, 1);
    assert.equal(chooseTarget([], "vicino"), null);
  });
});
