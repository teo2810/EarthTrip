/**
 * Bilanciamento della modalità Difesa: tutti i numeri regolabili stanno qui.
 *
 * Formule
 * - Upgrade a livelli (cannone, torrette, missili): costo = base × 1.22^livello attuale (v20, era 1.35).
 *   Il livello 0 vuol dire "non ancora comprato": il primo acquisto costa la base.
 * - Torrette: costo = base del tipo × 1.25^torrette già piazzate (di qualsiasi tipo).
 * - Testate dei missili: più potenza vuol dire ricarica più lunga.
 */
export const BALANCE = {
  /** Crescita del costo per ogni livello già comprato. */
  levelGrowth: 1.22,
  /** Livello massimo di ogni upgrade a livelli. */
  maxLevel: 12,

  /** Cannone personale: ogni modalità si sblocca a parte e sale da Liv. 1 a maxLevel. Numeri v20 da Math_Calc. Dalla v28 niente linea né indicatore di gittata, solo il mirino. */
  gun: {
    /** Proiettile grosso e lento a ricaricare. Dalla v22 non perfora: si ferma sul primo nemico (prima pierce 2). */
    singolo: { base: 55, damage: 1.45, cooldown: 0.42, pellets: 1, damagePerLevel: 0.14, ratePerLevel: 0.03, speed: 7.2, size: 0.058, color: 0x7dfff0, pierce: 1, range: 18, spreadDeg: 0 },
    /** Due colpi paralleli medi. */
    doppio: { base: 85, damage: 0.85, cooldown: 0.32, pellets: 2, damagePerLevel: 0.13, ratePerLevel: 0.04, speed: 6.6, size: 0.042, color: 0x9dffb0, pierce: 1, range: 18, spreadDeg: 0 },
    /** Pioggia di colpi piccoli e veloci, un po' imprecisi. */
    mitra: { base: 115, damage: 0.4, cooldown: 0.07, pellets: 1, damagePerLevel: 0.12, ratePerLevel: 0.06, speed: 8.2, size: 0.024, color: 0xe6fff8, pierce: 1, range: 18, spreadDeg: 3 },
    /** Ventaglio a corto raggio: devastante da vicino. */
    rosa: { base: 150, damage: 0.72, cooldown: 0.58, pellets: 7, damagePerLevel: 0.14, ratePerLevel: 0.03, speed: 5.6, size: 0.034, color: 0xfff1c2, pierce: 1, range: 7, spreadDeg: 32 },
  },
  /** A ogni livello il proiettile del cannone cresce di questa frazione. */
  gunSizePerLevel: 0.05,

  /** Torrette automatiche. */
  turrets: {
    max: 10,
    growth: 1.25,
    cannon: { base: 60, damage: 0.9, cooldown: 0.55, coneDeg: 14, range: 2.8 },
    missile: { base: 100, coneDeg: 4, sweepDeg: 10 },
    mortar: { base: 110, damage: 3.0, cooldown: 2.0, coneDeg: 24, radius: 1.45, reach: 2.5 },
  },

  /**
   * Coni delle torrette (v27): sfumano fino a trasparente alla gittata reale dell'arma (cannone, mortaio o testata), compreso il bonus Gittata.
   * Dalla v28 il cannone personale non ha più la linea di mira né altri indicatori di gittata: resta solo il mirino.
   * maxLen è solo un riferimento storico (la lunghezza non viene più tagliata: la sfumatura deve arrivare a 0 in fondo alla gittata).
   */
  aim: {
    maxLen: 12,
    /** Opacità all'inizio del cono / della linea (la torretta, la torretta da piazzare, il mortaio). */
    coneAlpha: 0.4,
    ghostAlpha: 0.7,
    mortarAlpha: 0.26,
    /** Anello tratteggiato di gittata intorno alla torretta da piazzare: trattini, spessore (unità), opacità libera / fissata. */
    ring: { dashes: 72, width: 0.03, alpha: 0.4, alphaLocked: 0.75 },
  },

  /**
   * Modalità di fuoco per singola torretta (v27). Una sola per torretta: si compra dal pannello che si apre toccando la torretta.
   * Cambiarla costa swapFactor × prezzo della nuova (la vecchia si perde); riacquistare la stessa non si può.
   * damage = moltiplicatore del danno di ogni colpo, cooldown = moltiplicatore dell'intervallo tra i colpi.
   * Prezzi in linea con lo shop: sblocco di una modalità del cannone 55–150, torretta 60–110 (×1,25 per ogni torretta già piazzata).
   */
  turretModes: {
    swapFactor: 0.6,
    /** Raggio di tocco su una torretta, in pixel di schermo. */
    pickPx: 30,
    raffica: { cost: 110, damage: 0.75, cooldown: 2.0, shots: 3, spacing: 0.1, color: 0xffe14d, kinds: ["cannon", "mortar", "missile"] },
    perforante: { cost: 130, damage: 0.75, cooldown: 1.0, pierce: 3, color: 0xc77dff, kinds: ["cannon"] },
    rallentante: { cost: 120, damage: 0.8, cooldown: 1.0, slowFor: 2.4, slowRadius: 0.9, color: 0x9ad7ff, kinds: ["cannon", "mortar", "missile"] },
    esplosiva: { cost: 150, damage: 0.85, cooldown: 1.0, splash: 0.6, splashFrac: 0.55, blastMult: 1.35, color: 0xff7a3a, kinds: ["cannon", "mortar", "missile"] },
  },

  /**
   * Siluro (v28): comando extra, visibile solo quando il boss è colpibile ma fuori gittata di TUTTE le armi
   * (cannone nella modalità in uso e ogni torretta, per distanza e cono). Segue il boss, fa pochissimo danno
   * e a ogni impatto accorcia l'orbita del boss di `pull` unità (il boss si avvicina alla zona di tiro, mai oltre
   * l'orbita lunare). Un solo siluro in volo e `cooldown` secondi tra un lancio e l'altro. Gratuito.
   */
  torpedo: { cooldown: 6, speed: 3.6, damage: 0.2, pull: 3, life: 10, size: 0.07, color: 0x7dfff0 },

  /** Upgrade globali, valgono per tutte le torrette. */
  turretUpgrades: {
    rate: { base: 70, perLevel: 0.09 },
    /**
     * Gittata (v28, upgrade): moltiplica la gittata di cannone, mortaio e testate: × (1 + perLevel × livello).
     * A Liv. 12 vale × 1,96: la gittata base di un'arma è almeno il 25% del raggio visibile anche sul telefono
     * (diagonale di mezzo schermo, circa 8,5 su desktop e 9,9 su telefono verticale al livello di zoom di partenza) e al massimo circa il 55–75%.
     */
    range: { base: 75, perLevel: 0.08 },
    calibre: {
      base: 80,
      perLevel: 0.18,
      /** Aspetto dei colpi delle torrette per fascia di livello di Calibro. */
      tiers: [
        { from: 0, name: "Leggero", color: 0xffb15a, size: 0.04 },
        { from: 4, name: "Medio", color: 0xff7a2a, size: 0.056 },
        { from: 7, name: "Pesante", color: 0xff3355, size: 0.074 },
      ],
    },
  },

  /**
   * Testate dei lancia-missili. cooldown in secondi, prima degli upgrade.
   * La testata Singolo è gratuita, le altre si sbloccano una volta per partita.
   */
  missiles: {
    singolo: { cost: 0, cooldown: 1.35, damage: 2.1, radius: 0, range: 2.9 },
    rada: { cost: 120, cooldown: 1.9, damage: 1.1, radius: 2.0, slowFor: 3.4, range: 2.6 },
    grappolo: { cost: 220, cooldown: 3.0, damage: 0.95, radius: 0.85, bomblets: 5, range: 2.5 },
    /** Il colpo diretto fa damage, l'esplosione (40%) non colpisce di nuovo lo stesso nemico. */
    ricerca: { cost: 320, cooldown: 3.8, damage: 4.6, radius: 0.85, range: 3.2 },
    termobarica: { cost: 450, cooldown: 6.2, damage: 14, radius: 3.4, range: 2.5 },
  },

  /**
   * Bonus che cadono dai nemici. chance = probabilità che un nemico lasci un bonus;
   * weights = come si divide tra i tipi. v20: gelo più frequente; durante il gelo torrette e scudo restano attivi.
   */
  drops: {
    chanceTrash: 0.07,
    chanceBoss: 0.45,
    weights: { shield: 0.38, freeze: 0.25, repair: 0.37 },
  },

  /** Nave tesoro: nemico grosso che attraversa lo schermo e spara alla Terra. */
  treasure: {
    /** Probabilità che compaia in un'ondata (dalla wave minWave). */
    chancePerWave: 0.4,
    minWave: 2,
    radius: 0.27,
    hp: 4.5,
    hpPerWave: 1.8,
    speed: 0.56,
    shotEvery: 2.3,
    /** Distanza minima e massima dalla Terra della sua rotta. */
    passMin: 1.8,
    passMax: 3.2,
    /** Il bonus vale il prezzo della prossima torretta Cannone base, arrotondato a 5. */
    pickupLife: 9,
    pickupTapRadius: 0.55,
  },

  /** Boss: teletrasporto dopo l'impatto sulla Terra, raggio, colpi e (v24) Satellite Madre e Asteroide Anomalo. */
  boss: {
    teleportTelegraph: 1.0,
    /** Scarto casuale della destinazione rispetto al lato opposto, in gradi. */
    teleportJitterDeg: 50,
    /** Raggio del boss: base + perWave × ondata, mai oltre max (la Terra ha raggio 1). */
    radiusBase: 0.34,
    radiusPerWave: 0.04,
    radiusMax: 0.75,
    /** Dall'ondata fireCapWave in poi i colpi del boss non crescono più (numero e cadenza). */
    fireCapWave: 10,
    shotsCap: 4,

    /* ── v24: sistema dei boss (valori tarati da Math_Calc) ── */
    /** Ondate dispari: Satellite Madre; pari: Asteroide Anomalo. */
    hpBase: 30,
    hpPerWave: 28,
    /** Danno nel punto debole scoperto. */
    critMult: 3,
    /** Danno fuori dal punto debole (scafo o nucleo coperto). */
    offMult: 0.5,
    /** Ciclo del punto debole: chiuso weakEvery s, suono di carica weakWarn s prima, scoperto weakOpen s. */
    weakEvery: 6,
    weakWarn: 0.7,
    weakOpen: 2.4,
    /** Raggio del punto debole rispetto al raggio del boss. */
    weakFrac: 0.6,
    /** Secondi tra due attacchi comuni (si alternano laser e pioggia). */
    attackEvery: 7.5,
    madre: {
      /** Velocità lungo l'ellisse (unità/s). */
      orbitSpeed: 0.42,
      /** Ampiezza di ogni scudo, angolo dei due laterali rispetto al frontale, oscillazione e velocità del gruppo. */
      shieldArcDeg: 56,
      lateralDeg: 110,
      shieldSwingDeg: 60,
      shieldSpin: 0.9,
      /** Colpi dell'attacco pesante a fine carica. */
      heavyShots: 5,
    },
    anomalo: {
      /** Fase 1: colpi che servono a frantumare la corazza (un critico ne vale critMult). */
      armorHitsBase: 18,
      armorHitsPerWave: 1,
      /** Fase 2 (v26, più leggera): vita del nucleo rispetto a hpBase + hpPerWave × ondata, e raggio rispetto al meteorite. */
      coreHpFrac: 0.42,
      coreScale: 0.7,
      /** Danno fuori dal punto debole nella fase 2 (nella fase 1 vale boss.offMult). */
      coreOffMult: 0.75,
      /** Quote del nucleo: appena fuori dall'orbita lunare (+coreNear) fino a coreFar; ogni scatto cambia quota. */
      coreNear: 0.45,
      coreFar: 5.4,
      /**
       * Ciclo del nucleo (v26): fase LENTA lunga in cui si può colpire, avviso (telegrafo) fermo e luminoso, poi scatto breve.
       * Durata fase lenta (era coreHopEvery 4.0), avviso, scatto, in secondi.
       */
      coreSlowTime: 4.0,
      coreTeleTime: 0.7,
      coreDashTime: 0.55,
      /** Velocità angolare (rad/s): lenta, e nello scatto. Prima era sempre 0,55. */
      coreSlowSpin: 0.2,
      coreDashSpin: 1.5,
      /** Molla radiale (rigidità, smorzamento): morbida nella fase lenta, forte nello scatto. */
      coreSlowStiff: 2.2,
      coreStiff: 12,
      coreDamp: 2.2,
      /** Il punto debole si apre dopo coreWeakDelay s dall'inizio della fase lenta (suono di carica prima) e resta aperto fino all'avviso. */
      coreWeakDelay: 0.8,
      /** Nella fase 2 gli attacchi comuni (laser, pioggia) sono più rari: attackEvery × coreAttackMult. */
      coreAttackMult: 1.6,
      /** Freccia dello scatto mostrata durante l'avviso: lunghezza (unità di scena) e spessore. */
      dashArrowLen: 1.7,
      dashArrowWidth: 0.09,
    },
    laser: {
      /** Preavviso (raggio sottile), arco spazzato, velocità, mezza larghezza utile sul cannone. */
      warn: 0.8,
      arcDeg: 80,
      sweepDegPerS: 18,
      halfWidthDeg: 7,
      /** Danno alla Terra ogni tick secondi con il cannone dentro il raggio. */
      dmg: 3,
      tick: 0.35,
      /** Il raggio parte a leadDeg dal cannone e gli passa sopra. */
      leadDeg: 35,
      /** Leggibilità (v26): settore rosso che mostra l'area spazzata (raggio esterno, opacità), durata del lampo rosso e della scritta al colpo. */
      zoneOuter: 4.6,
      zoneAlpha: 0.14,
      hitFlash: 0.45,
      hitMsg: 1.3,
    },
    rain: {
      /** Asteroidi piccoli: base + perWave × ondata, al massimo max, in span s. */
      countBase: 5,
      countPerWave: 0.5,
      countMax: 11,
      span: 1.6,
      radius: 0.1,
      hpFrac: 0.5,
      speedMult: 1.25,
    },
  },

  /**
   * Vita della Terra nello shop (v26). Riparazione: +amount HP, prezzo base × growth^acquisti, mai oltre priceMax,
   * al massimo maxBuys per partita. Scafo: +perLevel HP di vita massima per livello (si ripara della stessa quantità).
   */
  life: {
    baseMax: 100,
    heal: { amount: 25, base: 45, growth: 1.3, priceMax: 400, maxBuys: 10 },
    hull: { perLevel: 10, base: 90, growth: 1.45, maxLevel: 5 },
  },

  /** Upgrade dei missili. */
  missileUpgrades: {
    reload: { base: 65, perLevel: 0.09 },
    radius: { base: 70, perLevel: 0.1 },
  },
} as const;

export type GunId = keyof typeof BALANCE.gun;
export type WarheadId = keyof typeof BALANCE.missiles;
export type TurretKind = "cannon" | "missile" | "mortar";

/** Costo del prossimo livello, null se al massimo. */
export function levelCost(base: number, level: number): number | null {
  if (level >= BALANCE.maxLevel) return null;
  return Math.round(base * BALANCE.levelGrowth ** level);
}

/** Costo della prossima torretta di quel tipo. */
export function turretPrice(kind: TurretKind, owned: number): number {
  return Math.round(BALANCE.turrets[kind].base * BALANCE.turrets.growth ** owned);
}

/** Moltiplicatore del danno per livello (Liv. 1 = 1). */
export function damageMult(perLevel: number, level: number) {
  return 1 + perLevel * Math.max(0, level - 1);
}

/** Moltiplicatore della ricarica: più livelli, ricarica più corta. */
export function cooldownMult(perLevel: number, level: number) {
  return 1 / (1 + perLevel * Math.max(0, level - 1));
}
