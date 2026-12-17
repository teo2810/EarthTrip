import * as THREE from "three";
import { BALANCE, cooldownMult, damageMult, levelCost, turretPrice, type GunId, type TurretKind, type WarheadId } from "./defense-balance";
import { MODE_NAME, TARGET_HINT, TARGET_IDS, TARGET_NAME, canUseMode, chooseTarget, isTargetId, modePrice, modeSpec, modesFor, upgradeHint, type ModeSpec, type TargetId, type TurretModeId } from "./turret-modes";

export type DefenseHooks = {
  getEarth: () => THREE.Object3D;
  getMoon: () => THREE.Object3D;
  getMoonPivot: () => THREE.Object3D;
  getCamera: () => THREE.Camera;
  getScene: () => THREE.Scene;
  getControls: () => { enabled: boolean; target: THREE.Vector3; autoRotate: boolean };
  onExit: () => void;
  hideSim: () => void;
  restoreSim: () => void;
};

export type MainGun = GunId;
export type MissileId = WarheadId;
export type RunLog = { score: number; wave: number; at: number };

export type DefenseState = {
  active: boolean;
  wave: number;
  earthHP: number;
  exp: number;
  score: number;
  lunarEnergy: number;
  highscore: number;
  over: boolean;
  missile: MissileId;
  ownedMissiles: Record<MissileId, boolean>;
  shield: number;
  freezeCharges: number;
  freezeLeft: number;
  mainGun: MainGun;
  gunLevels: Record<MainGun, number>;
  turretRate: number;
  turretCalibre: number;
  turretRange: number;
  missileReload: number;
  missileRadius: number;
  cleared: number;
  bestCleared: number;
  bestRun: RunLog | null;
  lastRun: RunLog | null;
  shop: boolean;
  shopKind: "wave" | "freeze" | null;
  guide: boolean;
  /** v26: vita massima (livello scafo) e riparazioni comprate in questa partita. */
  hullLevel: number;
  healBought: number;
};

/** Partita salvata a fine ondata, per riprendere dopo un ricarica. */
type RunSave = {
  wave: number;
  earthHP: number;
  /** v26: assenti nei salvataggi vecchi (valgono 0). */
  hullLevel: number;
  healBought: number;
  exp: number;
  score: number;
  lunarEnergy: number;
  shield: number;
  cleared: number;
  mainGun: MainGun;
  gunLevels: Record<MainGun, number>;
  turrets: { kind: TurretKind; angle: number; mode?: TurretModeId | null; target?: TargetId }[];
  turretRate: number;
  turretCalibre: number;
  turretRange: number;
  missile: MissileId;
  ownedMissiles: Record<MissileId, boolean>;
  missileReload: number;
  missileRadius: number;
};

type SaveFile = {
  v: 2;
  highscore: number;
  best: RunLog | null;
  last: RunLog | null;
  bestCleared: number;
  run: RunSave | null;
};

type Enemy = {
  id: number;
  mesh: THREE.Mesh;
  speed: number;
  hp: number;
  maxHp: number;
  boss: boolean;
  radius: number;
  mode: "in" | "strafe" | "blink";
  /** Pausa tra due urti del boss contro la Luna. */
  modeT: number;
  strafe: number;
  shotT: number;
  slow: number;
  /** Il boss diventa colpibile solo dopo essere entrato del tutto nello schermo. */
  entering: number;
  /** Nave tesoro: attraversa lo schermo, non punta la Terra. */
  treasure: boolean;
  vel: THREE.Vector3 | null;
  seen: boolean;
  /** Secondi al teletrasporto del boss (0 = nessuno in corso). */
  tele: number;
  teleAngle: number;
  /** v24: stato del boss (Satellite Madre o Asteroide Anomalo); assente sui nemici normali e sui manichini dei test. */
  bt?: BossRT;
  /** Asteroide piccolo della pioggia del boss. */
  small?: boolean;
};
type BossKind = "madre" | "anomalo";
type BossRT = {
  kind: BossKind;
  phase: 1 | 2;
  /** Gruppo figlio dello scafo che non ruota con lui: scudi e nucleo. */
  rig: THREE.Group;
  shields: THREE.Mesh[];
  core: THREE.Mesh;
  /** Ciclo del punto debole. */
  weakT: number;
  exposed: boolean;
  warned: boolean;
  attackT: number;
  nextAtk: "laser" | "rain";
  swing: number;
  flash: number;
  /** Fase 2 dell'Anomalo: quota d'orbita voluta, velocità radiale, tempo al prossimo salto. */
  goalR: number;
  rVel: number;
  hopT: number;
  /** v26, fase 2 dell'Anomalo: ciclo lenta → avviso → scatto e tempo rimasto nella tappa. */
  cs: "slow" | "tele" | "dash";
  cT: number;
  /** Freccia dello scatto (figlia del rig) mostrata solo durante l'avviso. */
  arrow: THREE.Mesh | null;
  last: { kind: "crit" | "hull" | "armor" | "ricochet"; dmg: number; base: number } | null;
  /** v28: quanto il siluro ha accorciato l'orbita del boss (unità di scena). Sposta il boss verso la zona di tiro. */
  pull: number;
  /** Test: boss fermo, scudi fermi, ciclo e attacchi in pausa. */
  hold: boolean;
};
type Coin = { mesh: THREE.Group; arc: THREE.Mesh; life: number; value: number; q: number };
type ShotKind = "bolt" | "bomb" | "msingle" | "rada" | "grappolo" | "ricerca" | "termobarica";
type Shot = {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  kind: ShotKind;
  traveled: number;
  range: number;
  pierce: number;
  blast: number;
  blastDmg: number;
  color: number;
  /** Id dei nemici già colpiti da questo proiettile: ogni nemico al massimo una volta. */
  hits: Set<number>;
  /** Ultimo nemico colpito direttamente: l'esplosione non lo colpisce una seconda volta. */
  direct: Enemy | null;
  /** Posizione al frame precedente, per il test di collisione sul segmento percorso. */
  prev: THREE.Vector3;
  /** Rimbalzato su uno scudo: vola via senza più colpire nessuno. */
  dud?: boolean;
  /** v27: effetti della modalità della torretta che l'ha sparato. */
  mod?: { slowFor: number; slowRadius: number; splash: number; splashFrac: number };
};

let enemySeq = 1;

/** Raggio visibile: anelli del boss (×1,9) e della nave tesoro (×1,5) compresi. */
function visualRadius(e: Enemy) {
  if (e.bt) return e.bt.kind === "madre" ? e.radius * 1.5 + 0.03 : e.radius * 1.05 + 0.02;
  if (e.boss) return e.radius * 1.9 + 0.018;
  if (e.treasure) return e.radius * 1.5 + 0.025;
  return e.radius;
}

function shotPad(kind: ShotKind) {
  return kind === "bolt" ? 0.16 : 0.26;
}
type Spark = { mesh: THREE.Mesh; vel: THREE.Vector3; life: number };
type Shard = { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3 };
type DropKind = "shield" | "freeze" | "repair";
type Drop = { mesh: THREE.Object3D; kind: DropKind };
type Hostile = { mesh: THREE.Mesh; vel: THREE.Vector3; hp: number };

const RIM = 1.1;

/** Anello di trattini (spessore w, raggio r) per la gittata della torretta da piazzare. */
function dashedRingGeo(r: number, w: number, dashes: number) {
  const pos: number[] = [];
  const step = (Math.PI * 2) / dashes;
  const len = step * 0.55;
  const sub = 3;
  const quad = (a0: number, a1: number) => {
    const ri = r - w / 2;
    const ro = r + w / 2;
    const p = [
      [Math.cos(a0) * ri, Math.sin(a0) * ri],
      [Math.cos(a0) * ro, Math.sin(a0) * ro],
      [Math.cos(a1) * ro, Math.sin(a1) * ro],
      [Math.cos(a1) * ri, Math.sin(a1) * ri],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) pos.push(p[k][0], p[k][1], 0);
  };
  for (let i = 0; i < dashes; i += 1) for (let k = 0; k < sub; k += 1) quad(i * step + (len * k) / sub, i * step + (len * (k + 1)) / sub);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/*
 * v27: coni con sfumatura fino a trasparente (aT = 0 all'inizio, 1 alla gittata reale).
 * La geometria ha lunghezza 1 e si scala alla gittata: la sfumatura finisce sempre dove finisce l'arma.
 */
const FADE_VERT = `attribute float aT; varying float vT; void main() { vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FADE_FRAG = `\nuniform vec3 uColor; uniform float uAlpha; varying float vT; void main() { float a = uAlpha * (1.0 - clamp(vT, 0.0, 1.0)); gl_FragColor = vec4(uColor, a);\n#include <colorspace_fragment>\n}`;
const fadeCones = new Map<number, THREE.BufferGeometry>();
function fadeGeo(pos: number[], aT: number[], index: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aT", new THREE.Float32BufferAttribute(aT, 1));
  g.setIndex(index);
  g.userData.shared = true;
  return g;
}
function fadeConeGeo(half: number) {
  let g = fadeCones.get(half);
  if (!g) {
    g = fadeGeo([0, 0, 0, Math.cos(half), Math.sin(half), 0, Math.cos(half), -Math.sin(half), 0], [0, 1, 1], [0, 1, 2]);
    fadeCones.set(half, g);
  }
  return g;
}
function makeFade(geo: THREE.BufferGeometry, color: number, alpha: number) {
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha } },
      vertexShader: FADE_VERT,
      fragmentShader: FADE_FRAG,
      transparent: true,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.renderOrder = 4;
  return mesh;
}
function setFadeColor(mesh: THREE.Mesh, color: number) {
  (mesh.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(color);
}

const MOON_ORBIT = 2.48;
const GUNS: MainGun[] = ["singolo", "doppio", "mitra", "rosa"];
const MISSILES: MissileId[] = ["singolo", "rada", "grappolo", "ricerca", "termobarica"];
const HIST_KEY = "earthtrip-defense-log";
const SAVE_KEY = "earthtrip-defense-save";
/** Metà del lato corto inquadrato, in unità di gioco: zoom vicino e zoom largo. */
const VIEW_NEAR = 3.05;
const VIEW_FAR = 8.6;
const BOSS_WARN = 1.6;
/** Segmenti degli archi di avanzamento (energia lunare, timer delle monete). */
const ARC_SEGS = 72;
const COIN_SEGS = 48;

const noMissiles = (): Record<MissileId, boolean> => ({ singolo: true, rada: false, grappolo: false, ricerca: false, termobarica: false });
const startGuns = (): Record<MainGun, number> => ({ singolo: 1, doppio: 0, mitra: 0, rosa: 0 });
const lvl = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(BALANCE.maxLevel, Math.floor(v))) : 0);
const isLog = (v: unknown): v is RunLog => !!v && typeof (v as RunLog).score === "number";

/** Vecchi nomi delle armi (fino alla v17) verso i nuovi. */
const OLD_GUN: Record<string, MainGun> = { singolo: "singolo", raffica: "doppio", doppio: "doppio", mitra: "mitra", rosa: "rosa" };
const OLD_MISSILE: Record<string, MissileId> = { none: "singolo", singolo: "singolo", limited: "singolo", slow: "rada", rada: "rada", cluster: "grappolo", grappolo: "grappolo", homing: "ricerca", ricerca: "ricerca", termobarica: "termobarica" };

function migrateRun(raw: unknown): RunSave | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.wave !== "number" || r.wave < 1) return null;
  const gunLevels = startGuns();
  const gl = (r.gunLevels ?? {}) as Record<string, unknown>;
  const og = (r.ownedGuns ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries({ ...og, ...gl })) {
    const id = OLD_GUN[k];
    if (!id) continue;
    gunLevels[id] = Math.max(gunLevels[id], v === true ? 1 : lvl(v));
  }
  gunLevels.singolo = Math.max(1, gunLevels.singolo);
  const ownedMissiles = noMissiles();
  for (const [k, v] of Object.entries((r.ownedMissiles ?? {}) as Record<string, unknown>)) {
    const id = OLD_MISSILE[k];
    if (id && v) ownedMissiles[id] = true;
  }
  const mg = OLD_GUN[String(r.mainGun)] ?? "singolo";
  const ms = OLD_MISSILE[String(r.missile)] ?? "singolo";
  const turrets = (Array.isArray(r.turrets) ? r.turrets : [])
    .filter((t): t is { kind: string; angle: number } => !!t && typeof t.angle === "number")
    .map((t) => {
      const kind = (t.kind === "missile" || t.kind === "mortar" ? t.kind : "cannon") as TurretKind;
      const mode = (t as { mode?: unknown }).mode;
      const target = (t as { target?: unknown }).target;
      return { kind, angle: t.angle, mode: canUseMode(kind, mode) ? mode : null, target: isTargetId(target) ? target : ("vicino" as TargetId) };
    })
    .slice(0, BALANCE.turrets.max);
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const hullLevel = Math.max(0, Math.min(BALANCE.life.hull.maxLevel, Math.floor(num(r.hullLevel, 0))));
  const healBought = Math.max(0, Math.min(BALANCE.life.heal.maxBuys, Math.floor(num(r.healBought, 0))));
  return {
    wave: Math.floor(r.wave),
    earthHP: Math.max(1, Math.min(BALANCE.life.baseMax + BALANCE.life.hull.perLevel * hullLevel, num(r.earthHP, BALANCE.life.baseMax))),
    hullLevel,
    healBought,
    exp: Math.max(0, num(r.exp, 0)),
    score: Math.max(0, num(r.score, 0)),
    lunarEnergy: Math.max(0, Math.min(100, num(r.lunarEnergy, 0))),
    shield: Math.max(0, Math.min(3, num(r.shield, 0))),
    cleared: Math.max(0, num(r.cleared, 0)),
    mainGun: gunLevels[mg] > 0 ? mg : "singolo",
    gunLevels,
    turrets,
    turretRate: lvl(r.turretRate),
    turretCalibre: lvl(r.turretCalibre),
    turretRange: lvl(r.turretRange),
    missile: ownedMissiles[ms] ? ms : "singolo",
    ownedMissiles,
    missileReload: lvl(r.missileReload),
    missileRadius: lvl(r.missileRadius),
  };
}

/**
 * Legge il salvataggio. Se c'è solo il formato vecchio (record in "earthtrip-hs"
 * e storico in "earthtrip-defense-log"), lo converte senza perdere nulla.
 */
export function loadSave(): SaveFile {
  const read = (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const hs = parseInt(read("earthtrip-hs") || "0", 10) || 0;
  let log: { best?: unknown; last?: unknown; bestCleared?: unknown } | null = null;
  try {
    log = JSON.parse(read(HIST_KEY) || "null");
  } catch {
    log = null;
  }
  let file: Partial<SaveFile> & { run?: unknown } = {};
  try {
    file = JSON.parse(read(SAVE_KEY) || "null") || {};
  } catch {
    file = {};
  }
  const pick = (a: unknown, b: unknown) => (isLog(a) && isLog(b) ? (a.score >= b.score ? a : b) : isLog(a) ? a : isLog(b) ? b : null);
  const best = pick(file.best, log?.best) ?? (hs > 0 ? { score: hs, wave: 1, at: 0 } : null);
  const last = isLog(file.last) ? file.last : isLog(log?.last) ? log.last : null;
  const bestCleared = Math.max(typeof file.bestCleared === "number" ? file.bestCleared : 0, typeof log?.bestCleared === "number" ? log.bestCleared : 0);
  const highscore = Math.max(hs, typeof file.highscore === "number" ? file.highscore : 0, best?.score ?? 0);
  return { v: 2, highscore, best, last, bestCleared, run: migrateRun(file.run) };
}

/** Punto più vicino a p sul segmento a→b (piano di gioco) e distanza al quadrato. */
function segClosest(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len = abx * abx + aby * aby;
  let t = len > 1e-12 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = a.x + abx * t - p.x;
  const dy = a.y + aby * t - p.y;
  return { t, d2: dx * dx + dy * dy };
}

export function createDefenseMode(hooks: DefenseHooks) {
  const reduceMotion = typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saved = loadSave();
  let savedRun: RunSave | null = saved.run;
  /** Test automatici: niente spawn, niente armi automatiche, i nemici restano fermi. */
  let sandbox = false;
  const state: DefenseState = {
    active: false,
    wave: 1,
    earthHP: BALANCE.life.baseMax,
    hullLevel: 0,
    healBought: 0,
    exp: 0,
    score: 0,
    lunarEnergy: 0,
    highscore: saved.highscore,
    over: false,
    missile: "singolo",
    ownedMissiles: noMissiles(),
    shield: 0,
    freezeCharges: 0,
    freezeLeft: 0,
    mainGun: "singolo",
    gunLevels: startGuns(),
    turretRate: 0,
    turretCalibre: 0,
    turretRange: 0,
    missileReload: 0,
    missileRadius: 0,
    cleared: 0,
    bestCleared: saved.bestCleared,
    bestRun: saved.best,
    lastRun: saved.last,
    shop: false,
    shopKind: null,
    guide: true,
  };

  const cannons: THREE.Group[] = [];
  type Turret = {
    angle: number;
    kind: TurretKind;
    cd: number;
    mesh: THREE.Group;
    /** v27: modalità di fuoco propria della torretta, colpi di raffica ancora da sparare, cono e pallino della modalità. */
    mode: TurretModeId | null;
    /** Bersaglio scelto nel cono (Più vicino, Più forte, Primo, Ultimo, Boss). */
    target: TargetId;
    burstLeft: number;
    burstT: number;
    cone: THREE.Mesh | null;
    mark: THREE.Mesh | null;
  };
  const turrets: Turret[] = [];
  /** locked: dopo il primo clic (o tocco) la torretta da piazzare resta ferma finché non si clicca di nuovo. */
  let place: { kind: TurretKind; angle: number; locked: boolean } | null = null;
  /** v27: ultimo puntatore usato per piazzare (mouse o tocco), solo per il testo di aiuto. */
  let placeTouch = false;
  /** Torretta aperta nel pannello delle modalità, anello di selezione, e se il pannello ha messo in pausa la partita. */
  let selTurret: Turret | null = null;
  let selRing: THREE.Mesh | null = null;
  let panelPaused = false;
  /** Altezza in pixel dello schermo di gioco all'ultimo evento, per convertire il raggio di tocco in unità di scena. */
  let canvasH = 800;
  let ghost: THREE.Group | null = null;
  let placeMsg = "";
  /** Descrizione del cono della torretta da piazzare, resta visibile mentre la si trascina. */
  let placeCone = "";
  const enemies: Enemy[] = [];
  const projectiles: Shot[] = [];
  const particles: Spark[] = [];
  const drops: Drop[] = [];
  const hostiles: Hostile[] = [];
  const aimPoint = new THREE.Vector3(0, 4, 0);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3();
  const savedCam = new THREE.Vector3();
  /** Rotazione della Terra all'ingresso: in Difesa gira, all'uscita torna allineata a confini, capitali e satelliti. */
  let savedEarthRot = 0;
  let exitEarthFrom = 0;
  const savedTarget = new THREE.Vector3();
  const camFrom = new THREE.Vector3();
  const camTo = new THREE.Vector3();
  const targetFrom = new THREE.Vector3();
  const targetTo = new THREE.Vector3();

  let aimAngle = Math.PI / 2;
  let spawnTimer = 0;
  let fireCooldown = 0;
  /** v28: ricarica del siluro e siluri in volo. */
  let torpedoCd = 0;
  type Torpedo = { mesh: THREE.Mesh; target: number; life: number; trail: number };
  const torpedoes: Torpedo[] = [];
  let bossWarn = 0;
  let bossWarnAngle = 0;
  let treasureAt = -1;
  let teleGhost: THREE.Mesh | null = null;
  const coins: Coin[] = [];
  let trashQuota = 5;
  let trashSpawned = 0;
  let bossSpawned = false;
  let camT = 1;
  let phase: "idle" | "enter" | "play" | "exit" | "boom" = "idle";
  let moonRing: THREE.Mesh | null = null;
  let moonArc: THREE.Mesh | null = null;
  let cross: THREE.Group | null = null;
  let shieldMesh: THREE.Mesh | null = null;
  let crackGroup: THREE.Group | null = null;
  let arcProgress = -1;
  let zoom = 0.3;
  let zoomGoal = 0.3;
  let boomT = 0;
  let flash = 0;
  let veil = 0;
  let pendingFinale = false;
  let finale: {
    score: number;
    wave: number;
    highscore: number;
    lastScore: number | null;
    lastWave: number | null;
  } | null = null;
  let hitShake = 0;
  const shards: Shard[] = [];
  let boomRing: THREE.Mesh | null = null;
  let boomCore: THREE.Mesh | null = null;

  function holdsCamera() {
    return phase !== "idle";
  }

  function hidesPlanet() {
    return phase === "boom" || (phase === "exit" && veil > 0.28);
  }

  /** Tangenti dei semi-angoli di vista, verticale e orizzontale. */
  function viewTans(cam: THREE.PerspectiveCamera) {
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5);
    return { tv, th: tv * Math.max(0.35, cam.aspect) };
  }

  /**
   * Lo zoom (0 vicino, 1 largo) fissa quanto spazio si vede sul lato corto dello schermo,
   * così telefono verticale e desktop inquadrano sempre Terra, Luna e nemici in modo sensato.
   */
  function viewZ(cam: THREE.PerspectiveCamera) {
    const { tv, th } = viewTans(cam);
    const half = VIEW_NEAR * (VIEW_FAR / VIEW_NEAR) ** zoom;
    return THREE.MathUtils.clamp(half / Math.min(tv, th), 5.2, 60);
  }

  /** Metà larghezza e metà altezza visibili sul piano di gioco. */
  function viewHalf() {
    const cam = hooks.getCamera() as THREE.PerspectiveCamera;
    const { tv, th } = viewTans(cam);
    const z = Math.max(1, cam.position.z || viewZ(cam));
    return { w: z * th, h: z * tv };
  }

  function visibleRadius() {
    const v = viewHalf();
    return Math.max(4.8, Math.hypot(v.w, v.h));
  }

  /** Vero se il punto è dentro lo schermo, con un margine interno. */
  function onScreen(p: THREE.Vector3, margin = 0) {
    const v = viewHalf();
    return Math.abs(p.x) <= v.w - margin && Math.abs(p.y) <= v.h - margin;
  }

  /** Almeno una parte del nemico (raggio visibile) è dentro lo schermo. */
  function inView(e: Enemy) {
    return onScreen(e.mesh.position, -visualRadius(e));
  }

  /**
   * Nemico colpibile. Detriti e nave tesoro: appena se ne vede un pezzo (prima il centro doveva essere
   * dentro lo schermo e i colpi attraversavano quelli sul bordo). Boss: solo dopo essere entrato del tutto.
   */
  function targetable(e: Enemy) {
    if (e.boss) return e.entering <= 0 && onScreen(e.mesh.position, e.radius);
    return inView(e);
  }

  function horizon() {
    return visibleRadius();
  }

  function setZoom01(t: number) {
    if (phase === "idle" || phase === "exit" || phase === "boom") return;
    zoomGoal = THREE.MathUtils.clamp(t, 0, 1);
  }

  function zoom01() {
    return zoomGoal;
  }

  function freshArcade() {
    state.hullLevel = 0;
    state.healBought = 0;
    state.missile = "singolo";
    state.mainGun = "singolo";
    state.gunLevels = startGuns();
    state.ownedMissiles = noMissiles();
    state.turretRate = 0;
    state.turretCalibre = 0;
    state.turretRange = 0;
    state.missileReload = 0;
    state.missileRadius = 0;
    state.shop = false;
    state.shopKind = null;
    state.guide = true;
    state.shield = 0;
    state.freezeCharges = 0;
    state.freezeLeft = 0;
    state.cleared = 0;
    bossWarn = 0;
    place = null;
    placeMsg = "";
    clearGhost();
    for (const t of turrets) disposeObject(t.mesh);
    turrets.length = 0;
  }



  function gunStats(id: MainGun) {
    const g = BALANCE.gun[id];
    const l = Math.max(1, state.gunLevels[id]);
    return { damage: g.damage * damageMult(g.damagePerLevel, l), cooldown: g.cooldown * cooldownMult(g.ratePerLevel, l), pellets: g.pellets };
  }

  function turretDamage() {
    return 1 + BALANCE.turretUpgrades.calibre.perLevel * state.turretCalibre;
  }

  /** Gittata di un colpo della torretta, dal punto in cui parte (RIM + 0,28), con l'upgrade Gittata. */
  function turretReach(kind: TurretKind) {
    const c = BALANCE.turrets;
    const r = kind === "cannon" ? c.cannon.range : kind === "mortar" ? c.mortar.reach : BALANCE.missiles[state.missile].range;
    return r * rangeMult();
  }

  /** Moltiplicatore di gittata dell'upgrade Gittata (v28). */
  function rangeMult() {
    return 1 + BALANCE.turretUpgrades.range.perLevel * state.turretRange;
  }

  function turretRate() {
    return 1 / (1 + BALANCE.turretUpgrades.rate.perLevel * state.turretRate);
  }

  /** Ricarica effettiva di una testata, in secondi. */
  function warheadCooldown(id: MissileId) {
    return BALANCE.missiles[id].cooldown * turretRate() / (1 + BALANCE.missileUpgrades.reload.perLevel * state.missileReload);
  }

  function warheadRadius(id: MissileId) {
    return BALANCE.missiles[id].radius * (1 + BALANCE.missileUpgrades.radius.perLevel * state.missileRadius);
  }

  function turretCost(kind: TurretKind) {
    return turretPrice(kind, turrets.length);
  }

  function angDelta(a: number, b: number) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function tooClose(angle: number) {
    return turrets.some((t) => Math.abs(angDelta(t.angle, angle)) < 0.32);
  }

  let previousRun: RunLog | null = null;
  /** La partita in corso è già stata registrata nello storico (evita il doppio salvataggio). */
  let runPersisted = false;
  /** Pausa esplicita (pulsante Pausa o scheda in background). */
  let paused = false;
  let muted = false;

  function writeLog() {
    const file: SaveFile = {
      v: 2,
      highscore: state.highscore,
      best: state.bestRun,
      last: state.lastRun,
      bestCleared: state.bestCleared,
      run: savedRun,
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(file));
      localStorage.setItem(HIST_KEY, JSON.stringify({ best: state.bestRun, last: state.lastRun, bestCleared: state.bestCleared }));
      localStorage.setItem("earthtrip-hs", String(state.highscore));
    } catch {
      /* memoria piena o bloccata: si gioca lo stesso */
    }
  }

  /** Salva la partita a fine ondata, con livelli, sblocchi e torrette. */
  function saveRun() {
    savedRun = {
      wave: state.wave,
      earthHP: state.earthHP,
      hullLevel: state.hullLevel,
      healBought: state.healBought,
      exp: state.exp,
      score: state.score,
      lunarEnergy: state.lunarEnergy,
      shield: state.shield,
      cleared: state.cleared,
      mainGun: state.mainGun,
      gunLevels: { ...state.gunLevels },
      turrets: turrets.map((t) => ({ kind: t.kind, angle: t.angle, mode: t.mode, target: t.target })),
      turretRate: state.turretRate,
      turretCalibre: state.turretCalibre,
      turretRange: state.turretRange,
      missile: state.missile,
      ownedMissiles: { ...state.ownedMissiles },
      missileReload: state.missileReload,
      missileRadius: state.missileRadius,
    };
    writeLog();
  }

  function dropRun() {
    savedRun = null;
    writeLog();
  }

  function resumeRun(run: RunSave) {
    freshArcade();
    state.wave = run.wave;
    state.hullLevel = run.hullLevel;
    state.healBought = run.healBought;
    state.earthHP = run.earthHP;
    state.exp = run.exp;
    state.score = run.score;
    state.lunarEnergy = run.lunarEnergy;
    state.shield = run.shield;
    state.cleared = run.cleared;
    state.gunLevels = { ...run.gunLevels };
    state.mainGun = run.mainGun;
    state.turretRate = run.turretRate;
    state.turretCalibre = run.turretCalibre;
    state.turretRange = run.turretRange;
    state.ownedMissiles = { ...run.ownedMissiles };
    state.missile = run.missile;
    state.missileReload = run.missileReload;
    state.missileRadius = run.missileRadius;
    for (const t of run.turrets) addTurret(t.kind, t.angle, t.mode ?? null, t.target ?? "vicino");
    bossSpawned = true;
    state.guide = false;
    state.shop = true;
    state.shopKind = "wave";
    syncShield();
  }

  function persistRun(force: boolean) {
    if (runPersisted) return;
    runPersisted = true;
    const run = { score: Math.floor(state.score), wave: state.wave, at: Date.now() };
    previousRun = state.lastRun;
    if (!force && run.score <= 0 && state.wave <= 1 && state.cleared <= 0) return;
    state.lastRun = run;
    if (!state.bestRun || run.score > state.bestRun.score) state.bestRun = run;
    state.highscore = Math.max(state.highscore, run.score);
    if (state.cleared > state.bestCleared) state.bestCleared = state.cleared;
    writeLog();
  }

  function armWave() {
    trashQuota = 8 + state.wave * 2;
    trashSpawned = 0;
    bossSpawned = false;
    spawnTimer = 0.45;
    const t = BALANCE.treasure;
    treasureAt = state.wave >= t.minWave && Math.random() < t.chancePerWave
      ? Math.floor(trashQuota * (0.3 + Math.random() * 0.5))
      : -1;
  }

  /** Vita massima della Terra: base + livelli di scafo comprati. */
  function maxHP() {
    return BALANCE.life.baseMax + BALANCE.life.hull.perLevel * state.hullLevel;
  }
  function healPrice() {
    const h = BALANCE.life.heal;
    return Math.min(h.priceMax, Math.round(h.base * h.growth ** state.healBought));
  }
  function hullPrice() {
    const h = BALANCE.life.hull;
    return state.hullLevel >= h.maxLevel ? null : Math.round(h.base * h.growth ** state.hullLevel);
  }

  type ShopAction = { id: string; label: string; cost: number | null; disabled: boolean };
  type ShopCard = {
    key: string;
    name: string;
    icon: string;
    copy: string;
    stat: string;
    level: number | null;
    max: number;
    selected: boolean;
    main: ShopAction | null;
    side: ShopAction | null;
  };

  const GUN_NAME: Record<MainGun, string> = { singolo: "Singolo", doppio: "Doppio", mitra: "Mitra", rosa: "Rosa" };
  const TURRET_NAME: Record<TurretKind, string> = { cannon: "Cannone base", missile: "Lancia-missili", mortar: "Mortaio" };
  const WARHEAD_NAME: Record<MissileId, string> = { singolo: "Singolo", rada: "Rada", grappolo: "Grappolo", ricerca: "Ricerca", termobarica: "Termobarica" };
  const fmt = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1)).replace(".", ",");

  function upAction(id: string, base: number, level: number): ShopAction {
    const cost = levelCost(base, level);
    return { id, label: cost == null ? "Max" : level === 0 ? "Compra" : "Liv. +1", cost, disabled: cost == null || state.exp < cost };
  }

  /** Modello dello shop: ogni card sa già prezzo, livello e se si può comprare. */
  function shopModel() {
    const exp = state.exp;
    const shopOpen = state.shop;
    const guns: ShopCard[] = GUNS.map((id) => {
      const level = state.gunLevels[id];
      const st = gunStats(id);
      const base = BALANCE.gun[id].base;
      const owned = level > 0;
      return {
        key: `gun-${id}`,
        name: GUN_NAME[id],
        icon: `gun-${id}`,
        copy: "",
        stat: `Danno ${fmt(st.damage * st.pellets)} · ${fmt(1 / st.cooldown)} colpi/s`,
        level: owned ? level : 0,
        max: BALANCE.maxLevel,
        selected: state.mainGun === id,
        main: owned
          ? { id: `gun-${id}`, label: state.mainGun === id ? "In uso" : "Usa", cost: null, disabled: state.mainGun === id }
          : { id: `gun-${id}`, label: "Sblocca", cost: base, disabled: !shopOpen || exp < base },
        side: owned ? upAction(`up-gun-${id}`, base, level) : null,
      };
    });
    const full = turrets.length >= BALANCE.turrets.max;
    const kinds: TurretKind[] = ["cannon", "missile", "mortar"];
    const tc = BALANCE.turrets;
    const towerCopy: Record<TurretKind, string> = {
      cannon: `Spara in avanti, cono ±${tc.cannon.coneDeg}°, e non ruota.`,
      missile: `Spara la testata scelta nella scheda Missili (la gittata dipende dalla testata), cono ±${tc.missile.coneDeg}° che oscilla di ±${tc.missile.sweepDeg}°.`,
      mortar: `Bomba ad area sui nemici vicini (gittata ${fmt(turretReach("mortar"))}), lenta.`,
    };
    const towers: ShopCard[] = kinds.map((kind) => {
      const cost = turretCost(kind);
      const n = turrets.filter((t) => t.kind === kind).length;
      return {
        key: `arm-${kind}`,
        name: TURRET_NAME[kind],
        icon: `arm-${kind}`,
        copy: towerCopy[kind],
        stat: n ? `Ne hai ${n}` : "",
        level: null,
        max: 0,
        selected: false,
        main: { id: `arm-${kind}`, label: full ? "Pieno" : "Piazza", cost: full ? null : cost, disabled: full || exp < cost },
        side: null,
      };
    });
    const tu = BALANCE.turretUpgrades;
    towers.push(
      {
        key: "up-rate", name: "Cadenza", icon: "up-rate", copy: "",
        stat: upgradeHint(state.turretRate, tu.rate.perLevel, BALANCE.maxLevel, "rate"),
        level: state.turretRate, max: BALANCE.maxLevel, selected: false, main: null,
        side: upAction("up-rate", tu.rate.base, state.turretRate),
      },
      {
        key: "up-range", name: "Gittata", icon: "up-range", copy: "",
        stat: upgradeHint(state.turretRange, tu.range.perLevel, BALANCE.maxLevel, "plus"),
        level: state.turretRange, max: BALANCE.maxLevel, selected: false, main: null,
        side: upAction("up-range", tu.range.base, state.turretRange),
      },
      {
        key: "up-cal", name: "Calibro", icon: "up-cal", copy: "",
        stat: `${calibreTier().name} · ${upgradeHint(state.turretCalibre, tu.calibre.perLevel, BALANCE.maxLevel, "plus")}`,
        level: state.turretCalibre, max: BALANCE.maxLevel, selected: false, main: null,
        side: upAction("up-cal", tu.calibre.base, state.turretCalibre),
      },
    );
    const mu = BALANCE.missileUpgrades;
    const warheads: ShopCard[] = MISSILES.map((id) => {
      const owned = state.ownedMissiles[id];
      const cost = BALANCE.missiles[id].cost;
      const r = warheadRadius(id);
      return {
        key: `wh-${id}`,
        name: WARHEAD_NAME[id],
        icon: `wh-${id}`,
        copy: "",
        stat: `Ricarica ${fmt(warheadCooldown(id))} s${r > 0 ? ` · raggio ${fmt(r)}` : ""}`,
        level: null,
        max: 0,
        selected: state.missile === id,
        main: owned
          ? { id: `wh-${id}`, label: state.missile === id ? "In uso" : "Usa", cost: null, disabled: state.missile === id }
          : { id: `wh-${id}`, label: "Sblocca", cost, disabled: exp < cost },
        side: null,
      };
    });
    warheads.push(
      {
        key: "up-reload", name: "Ricarica rapida", icon: "up-reload", copy: "",
        stat: upgradeHint(state.missileReload, mu.reload.perLevel, BALANCE.maxLevel, "rate"),
        level: state.missileReload, max: BALANCE.maxLevel, selected: false, main: null,
        side: upAction("up-reload", mu.reload.base, state.missileReload),
      },
      {
        key: "up-radius", name: "Raggio esplosione", icon: "up-radius", copy: "",
        stat: upgradeHint(state.missileRadius, mu.radius.perLevel, BALANCE.maxLevel, "plus"),
        level: state.missileRadius, max: BALANCE.maxLevel, selected: false, main: null,
        side: upAction("up-radius", mu.radius.base, state.missileRadius),
      },
    );
    const launchers = turrets.some((t) => t.kind === "missile");
    const pct = (n: number) => `${Math.round(n * 100)}%`;
    const modes = guns.map((c) => ({ ...c, side: null, level: c.level ? c.level : null }));
    const powers = guns
      .filter((c) => (c.level ?? 0) > 0)
      .map((c) => {
        const g = BALANCE.gun[c.key.slice(4) as MainGun];
        return {
          ...c,
          key: `pow-${c.key}`,
          name: `Potenza ${c.name}`,
          copy: `Ogni livello: danno +${pct(g.damagePerLevel)}, cadenza +${pct(g.ratePerLevel)}, colpo più grosso.`,
          selected: false,
          main: null,
        };
      });
    // v26: vita della Terra (riparazione e scafo) e guida agli attacchi dei boss.
    const LF = BALANCE.life;
    const hpNow = Math.round(state.earthHP);
    const healCost = healPrice();
    const healMaxed = state.healBought >= LF.heal.maxBuys;
    const healFull = state.earthHP >= maxHP() - 0.5;
    const hullCost = hullPrice();
    const life: ShopCard[] = [
      {
        key: "life-heal", name: "Riparazione", icon: "life-heal",
        copy: `Ripara la Terra di ${LF.heal.amount} HP. Il prezzo cresce a ogni acquisto.`,
        stat: `Terra ${hpNow}/${maxHP()} HP · riparazioni ${state.healBought}/${LF.heal.maxBuys}`,
        level: null, max: 0, selected: false,
        main: healMaxed
          ? { id: "life-heal", label: "Max", cost: null, disabled: true }
          : healFull
            ? { id: "life-heal", label: "Terra intatta", cost: null, disabled: true }
            : { id: "life-heal", label: "Ripara", cost: healCost, disabled: exp < healCost },
        side: null,
      },
      {
        key: "up-hull", name: "Scafo rinforzato", icon: "up-hull",
        copy: `Ogni livello: +${LF.hull.perLevel} HP di vita massima e ripara della stessa quantità.`,
        stat: `Vita massima ${maxHP()} HP`,
        level: state.hullLevel, max: LF.hull.maxLevel, selected: false, main: null,
        side: {
          id: "up-hull",
          label: hullCost == null ? "Max" : state.hullLevel === 0 ? "Compra" : "Liv. +1",
          cost: hullCost,
          disabled: hullCost == null || exp < hullCost,
        },
      },
    ];
    const BL = BALANCE.boss.laser;
    const guide: ShopCard[] = [
      {
        key: "info-laser", name: "Laser del boss", icon: "info-laser",
        copy: `Il boss spara un raggio rosso che spazza un arco di ${BL.arcDeg}° attorno alla Terra. Sposta il cannone fuori dal raggio: se lo tocca perdi ${BL.dmg} HP ogni ${BL.tick.toFixed(2).replace(".", ",")} s (lo scudo lo assorbe).`,
        stat: "Preavviso di " + fmt(BL.warn) + " s, poi il raggio passa",
        level: null, max: 0, selected: false, main: null, side: null,
      },
      {
        key: "info-rain", name: "Pioggia di asteroidi", icon: "info-rain",
        copy: "Il boss lancia una raffica di piccoli asteroidi dai bordi: abbattili prima che arrivino alla Terra.",
        stat: "Ogni asteroide ha poca vita",
        level: null, max: 0, selected: false, main: null, side: null,
      },
    ];
    const mine: ShopCard[] = turrets.map((t, i) => ({
      key: `mine-${i}`,
      name: `${TURRET_NAME[t.kind]} ${i + 1}`,
      icon: t.kind === "cannon" ? "arm-cannon" : t.kind === "missile" ? "arm-missile" : "arm-mortar",
      copy: "",
      stat: t.mode ? `Modalità ${MODE_NAME[t.mode]}` : "Nessuna modalità",
      level: null,
      max: 0,
      selected: false,
      main: { id: `tsel-${i}`, label: "Modalità", cost: null, disabled: false },
      side: null,
    }));
    type Group = { key: string; title: string; note: string; cards: ShopCard[] };
    const tab = (key: string, title: string, groups: Group[]) => ({
      key,
      title,
      groups,
      ready: groups.some((g) => g.cards.some((c) => [c.main, c.side].some((a) => a && a.cost != null && !a.disabled))),
    });
    return [
      tab("gun", "Cannone", [
        { key: "gun-modes", title: "Modalità", note: "Sblocca e scegli il colpo. Le cambi anche in partita.", cards: modes },
        { key: "gun-pow", title: "Potenziamenti", note: powers.length ? "" : "Sblocca una modalità per potenziarla.", cards: powers },
      ]),
      tab("tower", "Torrette", [
        { key: "tower-place", title: `Piazza · ${turrets.length}/${BALANCE.turrets.max}`, note: `Ogni torretta in più costa il ${Math.round((BALANCE.turrets.growth - 1) * 100)}% in più.`, cards: towers.slice(0, 3) },
        { key: "tower-pow", title: "Potenziamenti per tutte", note: "", cards: towers.slice(3) },
        {
          key: "tower-mine",
          title: "Le tue torrette",
          note: turrets.length ? "Ogni torretta può avere una sua modalità di fuoco. Si apre anche toccando la torretta in partita." : "Piazza una torretta per darle una modalità di fuoco.",
          cards: mine,
        },
      ]),
      tab("life", "Terra", [
        { key: "life-buy", title: "Vita", note: "Cura la Terra o alza la vita massima. Più compri, più costa.", cards: life },
        { key: "life-guide", title: "Attacchi dei boss", note: "", cards: guide },
      ]),
      tab("missile", "Missili", launchers
        ? [
            { key: "wh", title: "Testate", note: "Più è potente, più tarda a ricaricare.", cards: warheads.slice(0, MISSILES.length) },
            { key: "wh-pow", title: "Potenziamenti", note: "", cards: warheads.slice(MISSILES.length) },
          ]
        : [{ key: "wh", title: "Testate", note: "Piazza un lancia-missili per scegliere le testate.", cards: [] }]),
    ];
  }

  /** Avvisi grandi in HUD: laser (preavviso, raggio, colpo) e scatto del nucleo. */
  function bossAlert() {
    const bossE = enemies.find((e) => e.bt);
    if (laser && enemies.indexOf(laser.src) >= 0) {
      const inZone = Math.abs(angDelta(aimAngle, laser.ang)) <= rad(BALANCE.boss.laser.halfWidthDeg);
      if (laserMsgT > 0) return { kind: "laser", text: laserMsgTxt, hot: true };
      if (laser.warn > 0) return { kind: "laser", text: "Laser! Sposta la mira", hot: false };
      return { kind: "laser", text: inZone ? "Esci dal raggio!" : "Laser in corso: resta fuori dal raggio", hot: inZone };
    }
    if (laserMsgT > 0) return { kind: "laser", text: laserMsgTxt, hot: true };
    if (bossE?.bt && bossE.bt.phase === 2 && bossE.bt.kind === "anomalo" && bossE.bt.cs === "tele") {
      return { kind: "dash", text: "Scatto in arrivo!", hot: false };
    }
    return null;
  }

  function snapshot() {
    const bossE = enemies.find((e) => e.boss);
    const ownedGuns = GUNS.filter((id) => state.gunLevels[id] > 0);
    const bossOff = bossE && !onScreen(bossE.mesh.position, 0);
    const bossHint = bossE && bossE.tele > 0
      ? { angle: bossE.teleAngle, warn: false, tele: true }
      : bossWarn > 0
      ? { angle: bossWarnAngle, warn: true }
      : bossOff
        ? { angle: Math.atan2(bossE.mesh.position.y, bossE.mesh.position.x), warn: false }
        : null;
    return {
      ...state,
      gunLevels: { ...state.gunLevels },
      ownedMissiles: { ...state.ownedMissiles },
      phase,
      flash,
      veil,
      finale,
      zoom: zoom01(),
      boss: Boolean(bossE),
      bossHp: bossE ? Math.max(0, bossE.hp) : 0,
      bossMax: bossE ? bossE.maxHp : 0,
      bossShielded: Boolean(bossE && bossE.entering > 0),
      bossName: bossE?.bt ? (bossE.bt.kind === "madre" ? "Satellite Madre" : "Asteroide Anomalo") : null,
      bossPhase: bossE?.bt ? bossE.bt.phase : 0,
      bossWeak: bossE?.bt ? (bossE.bt.exposed ? "open" : bossE.bt.warned ? "charge" : "closed") : null,
      placing: place?.kind ?? null,
      placeMsg,
      paused: paused && !panelPaused,
      muted,
      turretPanel: turretPanel(),
      placeLocked: place?.locked ?? false,
      placeValid: place ? !tooClose(place.angle) : true,
      placeTouch,
      placeCost: place ? turretCost(place.kind) : 0,
      placeAnchor: placeAnchor(),
      bossHint,
      torpedo: torpedoState(),
      earthMax: maxHP(),
      bossAlert: bossAlert(),
      laserFlash: laserFlashT > 0 ? Math.min(1, laserFlashT / BALANCE.boss.laser.hitFlash) : 0,
      resume: state.guide && savedRun ? { wave: savedRun.wave, exp: Math.floor(savedRun.exp) } : null,
      turrets: turrets.map((t) => ({ kind: t.kind, angle: t.angle, mode: t.mode, target: t.target })),
      turretCount: turrets.length,
      turretMax: BALANCE.turrets.max,
      guns: ownedGuns.map((id) => ({ id: `gun-${id}`, name: GUN_NAME[id], level: state.gunLevels[id], selected: state.mainGun === id })),
      tabs: shopModel(),
      bossTele: bossE && bossE.tele > 0 ? { angle: bossE.teleAngle, left: bossE.tele / BALANCE.boss.teleportTelegraph } : null,
      treasure: enemies.some((e) => e.treasure),
      coins: coins.map((c) => ({ left: c.life, value: c.value })),
    };
  }

  function makeCannon(primary: boolean) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: primary ? 0xd5e7f5 : 0x8ea3b8,
      metalness: 0.72,
      roughness: 0.28,
      emissive: primary ? 0x123228 : 0x000000,
      emissiveIntensity: 0.4,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.07, 12), mat);
    base.rotation.x = Math.PI / 2;
    const barrel = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.055, 0.055),
      new THREE.MeshStandardMaterial({
        color: primary ? 0x3ee0a0 : 0xb7c6d6,
        metalness: 0.45,
        roughness: 0.35,
        emissive: primary ? 0x0d3b2c : 0x000000,
        emissiveIntensity: 0.55,
      }),
    );
    barrel.position.x = 0.22;
    g.add(base, barrel);
    hooks.getScene().add(g);
    return g;
  }

  function makeLauncher() {
    const g = new THREE.Group();
    const pod = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.16, 0.08),
      new THREE.MeshStandardMaterial({
        color: 0xffb15a,
        emissive: 0x5a2a08,
        emissiveIntensity: 0.7,
        metalness: 0.4,
        roughness: 0.35,
      }),
    );
    pod.position.x = 0.08;
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xffe0a8,
      emissive: 0xff9a2a,
      emissiveIntensity: 0.45,
      metalness: 0.3,
      roughness: 0.4,
    });
    const left = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.28, 8), tubeMat);
    const right = left.clone();
    left.rotation.z = Math.PI / 2;
    right.rotation.z = Math.PI / 2;
    left.position.set(0.16, 0.045, 0);
    right.position.set(0.16, -0.045, 0);
    g.add(pod, left, right);
    hooks.getScene().add(g);
    return g;
  }

  function makeMortar() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xff7a3a, emissive: 0x5a1e08, emissiveIntensity: 0.7, metalness: 0.4, roughness: 0.4 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.07, 12), mat);
    base.rotation.x = Math.PI / 2;
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.075, 0.2, 10),
      new THREE.MeshStandardMaterial({ color: 0xffc29a, emissive: 0xff6a22, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.4 }),
    );
    tube.rotation.z = Math.PI / 2;
    tube.position.x = 0.13;
    g.add(base, tube);
    hooks.getScene().add(g);
    return g;
  }

  function makeTurretMesh(kind: TurretKind) {
    return kind === "cannon" ? makeCannon(false) : kind === "missile" ? makeLauncher() : makeMortar();
  }

  function turretCone(kind: TurretKind) {
    const deg = kind === "cannon" ? BALANCE.turrets.cannon.coneDeg : kind === "mortar" ? BALANCE.turrets.mortar.coneDeg : BALANCE.turrets.missile.coneDeg;
    return (deg * Math.PI) / 180;
  }

  function turretColor(kind: TurretKind) {
    return kind === "cannon" ? 0x7dfff0 : kind === "missile" ? 0xffb15a : 0xff7a3a;
  }

  function disposeObject(obj: THREE.Object3D) {
    hooks.getScene().remove(obj);
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry && !mesh.geometry.userData.shared) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      if (Array.isArray(mat)) mat.forEach((m) => !m.userData.shared && m.dispose());
      else if (!mat.userData.shared) mat.dispose();
    });
  }

  /*
   * Geometrie e materiali condivisi per gli oggetti che nascono e muoiono a ogni frame
   * (scintille, proiettili, colpi ostili, nemici comuni, anelli delle esplosioni).
   * Sono marcati "shared": disposeObject li salta, così restano in GPU una volta sola.
   */
  function share<T extends THREE.BufferGeometry | THREE.Material>(x: T): T {
    x.userData.shared = true;
    return x;
  }
  const GEO = {
    spark: share(new THREE.SphereGeometry(0.035, 4, 4)),
    ball: share(new THREE.SphereGeometry(1, 6, 6)),
    trash: share(new THREE.OctahedronGeometry(0.16, 0)),
    blast: share(new THREE.RingGeometry(0.15, 0.28, 28)),
  };
  const basicMats = new Map<number, THREE.MeshBasicMaterial>();
  function basicMat(color: number) {
    let m = basicMats.get(color);
    if (!m) {
      m = share(new THREE.MeshBasicMaterial({ color }));
      basicMats.set(color, m);
    }
    return m;
  }
  const trashMat = share(new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0x5a1020, emissiveIntensity: 0.7, metalness: 0.25, roughness: 0.38 }));
  /** Vettori di appoggio riusati nel ciclo di gioco, per non allocare a ogni frame. */
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  function clearShield() {
    if (shieldMesh) {
      disposeObject(shieldMesh);
      shieldMesh = null;
    }
    if (crackGroup) {
      disposeObject(crackGroup);
      crackGroup = null;
    }
  }
  /** Lunghezza del cono o della linea: gittata reale dell'arma, senza tetto. La sfumatura arriva a 0 proprio in fondo. */
  function aimLen(range: number) {
    return range;
  }

  /** Gittata reale di una torretta dal suo punto di partenza (la punta del cono parte a 0,22 dal bordo, il colpo a 0,28). */
  function turretRange(kind: TurretKind) {
    return turretReach(kind) + 0.06;
  }


  function clearGhost() {
    if (!ghost) return;
    disposeObject(ghost);
    ghost = null;
  }

  function syncGhost() {
    if (!place || phase !== "play") {
      clearGhost();
      return;
    }
    if (!ghost || ghost.userData.kind !== place.kind) {
      clearGhost();
      ghost = makeTurretMesh(place.kind);
      ghost.userData.kind = place.kind;
      const cone = makeFade(fadeConeGeo(turretCone(place.kind)), 0x3ee0a0, BALANCE.aim.ghostAlpha);
      cone.position.x = 0.22;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.2, 0.25, 32),
        new THREE.MeshBasicMaterial({ color: 0x3ee0a0, transparent: true, opacity: 0.5, depthTest: false, side: THREE.DoubleSide }),
      );
      ring.renderOrder = 6;
      ghost.userData.cone = cone;
      ghost.userData.ring = ring;
      ghost.add(cone, ring);
    }
    // Feedback: verde se si può piazzare, rosso se è troppo vicina a un'altra; anello pieno quando la posizione è fissata.
    const valid = !tooClose(place.angle);
    const col = valid ? 0x3ee0a0 : 0xff8d7c;
    const ringCol = valid ? 0x9dffe8 : 0xff8d7c;
    const cone = ghost.userData.cone as THREE.Mesh;
    const ring = ghost.userData.ring as THREE.Mesh;
    const reach = aimLen(turretRange(place.kind));
    setFadeColor(cone, col);
    cone.scale.set(reach, reach, 1);
    const rm = ring.material as THREE.MeshBasicMaterial;
    rm.color.setHex(ringCol);
    rm.opacity = place.locked ? 0.95 : 0.45;
    ring.scale.setScalar(place.locked ? 1.2 : 1);
    // Anello tratteggiato alla gittata dell'arma (si ricostruisce solo se cambia il raggio).
    const R = BALANCE.aim.ring;
    let rr = ghost.userData.range as THREE.Mesh | undefined;
    if (!rr || Math.abs((ghost.userData.rangeR as number) - reach) > 1e-3) {
      if (rr) {
        ghost.remove(rr);
        rr.geometry.dispose();
        (rr.material as THREE.Material).dispose();
      }
      rr = new THREE.Mesh(
        dashedRingGeo(reach, R.width, R.dashes),
        new THREE.MeshBasicMaterial({ color: ringCol, transparent: true, opacity: R.alpha, depthTest: false, side: THREE.DoubleSide }),
      );
      rr.renderOrder = 5;
      ghost.userData.range = rr;
      ghost.userData.rangeR = reach;
      ghost.add(rr);
    }
    const rrm = rr.material as THREE.MeshBasicMaterial;
    rrm.color.setHex(ringCol);
    rrm.opacity = place.locked ? R.alphaLocked : R.alpha;
    ghost.position.set(Math.cos(place.angle) * RIM, Math.sin(place.angle) * RIM, 0.08);
    ghost.rotation.set(0, 0, place.kind === "missile" ? missileFacing(place.angle) : place.angle);
    ghost.visible = true;
  }

  function addTurret(kind: TurretKind, angle: number, mode: TurretModeId | null = null, target: TargetId = "vicino") {
    const mesh = makeTurretMesh(kind);
    const cone = makeFade(fadeConeGeo(turretCone(kind)), turretColor(kind), kind === "mortar" ? BALANCE.aim.mortarAlpha : BALANCE.aim.coneAlpha);
    cone.position.x = 0.22;
    mesh.add(cone);
    const turret: Turret = { angle, kind, cd: 0.35, mesh, mode: null, target, burstLeft: 0, burstT: 0, cone, mark: null };
    turrets.push(turret);
    setTurretMode(turret, mode);
    placeTurret(turret);
  }

  /** Imposta la modalità di una torretta: cambia il colore del cono e il pallino sul corpo. */
  function setTurretMode(t: Turret, mode: TurretModeId | null) {
    t.mode = mode;
    t.burstLeft = 0;
    if (t.mark) {
      t.mesh.remove(t.mark);
      t.mark.geometry.dispose();
      (t.mark.material as THREE.Material).dispose();
      t.mark = null;
    }
    if (t.cone) setFadeColor(t.cone, mode ? BALANCE.turretModes[mode].color : turretColor(t.kind));
    if (mode) {
      t.mark = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: BALANCE.turretModes[mode].color, depthTest: false }));
      t.mark.position.set(0.02, 0, 0.09);
      t.mark.renderOrder = 6;
      t.mesh.add(t.mark);
    }
  }

  function missileFacing(base: number) {
    return base + Math.sin(performance.now() * 0.0021) * ((BALANCE.turrets.missile.sweepDeg * Math.PI) / 180);
  }

  function placeTurret(t: { angle: number; kind?: TurretKind; mesh: THREE.Group; cone?: THREE.Mesh | null }) {
    const show = phase === "play" || phase === "enter";
    if (t.cone && t.kind) {
      const len = aimLen(turretRange(t.kind));
      t.cone.scale.set(len, len, 1);
    }
    const facing = t.kind === "missile" ? missileFacing(t.angle) : t.angle;
    t.mesh.position.set(Math.cos(t.angle) * RIM, Math.sin(t.angle) * RIM, 0.05);
    t.mesh.rotation.set(0, 0, facing);
    t.mesh.visible = show;
  }

  function syncCannons() {
    const show = phase === "play" || phase === "enter";
    while (cannons.length < 1) cannons.push(makeCannon(true));
    while (cannons.length > 1) {
      const extra = cannons.pop();
      if (extra) disposeObject(extra);
    }
    const gun = cannons[0];
    const wobble = state.mainGun === "mitra" ? Math.sin(performance.now() * 0.02) * 0.045 : 0;
    const aim = aimAngle + wobble;
    gun.position.set(Math.cos(aim) * RIM, Math.sin(aim) * RIM, 0.04);
    gun.rotation.set(0, 0, aim);
    gun.visible = show && !state.over;
    for (const t of turrets) placeTurret(t);
    syncGhost();
    syncSelRing();
  }

  function syncSelRing() {
    if (!selTurret || turrets.indexOf(selTurret) < 0 || (phase !== "play" && phase !== "enter")) {
      if (selRing) {
        disposeObject(selRing);
        selRing = null;
      }
      return;
    }
    if (!selRing) {
      selRing = new THREE.Mesh(
        new THREE.RingGeometry(0.21, 0.255, 40),
        new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }),
      );
      selRing.renderOrder = 10;
      hooks.getScene().add(selRing);
    }
    selRing.position.set(Math.cos(selTurret.angle) * RIM, Math.sin(selTurret.angle) * RIM, 0.1);
  }

  function syncShield() {
    const scene = hooks.getScene();
    if (state.shield <= 0) {
      clearShield();
      return;
    }
    if (!shieldMesh) {
      shieldMesh = new THREE.Mesh(
        new THREE.SphereGeometry(1.22, 28, 18),
        new THREE.MeshBasicMaterial({
          color: 0x9ad7ff,
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
          side: THREE.BackSide,
        }),
      );
      shieldMesh.renderOrder = 3;
      scene.add(shieldMesh);
    }
    (shieldMesh.material as THREE.MeshBasicMaterial).opacity = 0.1 + state.shield * 0.07;
    if (crackGroup) {
      disposeObject(crackGroup);
      crackGroup = null;
    }
    crackGroup = new THREE.Group();
    const cracks = 3 - state.shield;
    for (let c = 0; c < cracks; c += 1) {
      const a = c * 2.1 + 0.4;
      const pts = [
        new THREE.Vector3(Math.cos(a) * 1.16, Math.sin(a) * 1.16, 0.04),
        new THREE.Vector3(Math.cos(a + 0.35) * 1.05, Math.sin(a + 0.22) * 1.02, 0.05),
        new THREE.Vector3(Math.cos(a + 0.7) * 1.18, Math.sin(a + 0.55) * 1.12, 0.04),
      ];
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xd7f4ff, transparent: true, opacity: 0.85 }),
      );
      crackGroup.add(line);
    }
    scene.add(crackGroup);
  }

  function ensureAimGfx() {
    if (!cross) {
      cross = new THREE.Group();
      const mat = new THREE.LineBasicMaterial({ color: 0xe9fff8, transparent: true, opacity: 0.95, depthTest: false });
      const r = 0.16;
      const bits: [number, number, number, number][] = [
        [-r, 0, -r * 0.38, 0],
        [r * 0.38, 0, r, 0],
        [0, -r, 0, -r * 0.38],
        [0, r * 0.38, 0, r],
      ];
      for (const [x1, y1, x2, y2] of bits) {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x1, y1, 0),
          new THREE.Vector3(x2, y2, 0),
        ]);
        const line = new THREE.Line(geo, mat);
        line.renderOrder = 9;
        cross.add(line);
      }
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.2, 0.228, 40),
        new THREE.MeshBasicMaterial({
          color: 0x7dfff0,
          transparent: true,
          opacity: 0.75,
          side: THREE.DoubleSide,
          depthTest: false,
        }),
      );
      ring.renderOrder = 9;
      cross.add(ring);
      hooks.getScene().add(cross);
    }
  }

  function updateAimGfx() {
    if (!cross) return;
    cross.position.set(aimPoint.x, aimPoint.y, 0.06);
    cross.visible = phase === "play" && !state.shop;
  }

  function ensureMoonRing() {
    if (moonRing) return;
    moonRing = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.47, 64),
      new THREE.MeshBasicMaterial({
        color: 0x6f8cff,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    moonArc = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.52, ARC_SEGS, 1, Math.PI / 2, Math.PI * 2),
      new THREE.MeshBasicMaterial({
        color: 0x9fd0ff,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    moonRing.renderOrder = 6;
    moonArc.renderOrder = 7;
    hooks.getScene().add(moonRing, moonArc);
  }

  function updateMoonRing() {
    if (!moonRing || !moonArc) return;
    const p = hooks.getMoonPivot().position;
    moonRing.position.set(p.x, p.y, 0.08);
    moonArc.position.set(p.x, p.y, 0.09);
    const ready = state.lunarEnergy >= 100;
    (moonRing.material as THREE.MeshBasicMaterial).color.set(ready ? 0xffe29a : 0x6f8cff);
    (moonArc.material as THREE.MeshBasicMaterial).color.set(ready ? 0xfff1c2 : 0xb7dcff);
    const q = Math.round(state.lunarEnergy);
    if (q !== arcProgress) {
      arcProgress = q;
      // Anello completo creato una volta: si disegna solo la parte carica (6 indici per segmento).
      moonArc.geometry.setDrawRange(0, Math.max(1, Math.ceil((state.lunarEnergy / 100) * ARC_SEGS)) * 6);
    }
  }

  function burst(pos: THREE.Vector3, color: number, count: number) {
    for (let i = 0; i < count; i += 1) {
      const p = new THREE.Mesh(GEO.spark, basicMat(color));
      p.position.copy(pos);
      hooks.getScene().add(p);
      const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.25)
        .normalize()
        .multiplyScalar(0.7 + Math.random() * 0.8);
      particles.push({ mesh: p, vel, life: 0.45 + Math.random() * 0.25 });
    }
  }

  /** Distanza dal centro al bordo dello schermo lungo un angolo. */
  function edgeDist(angle: number) {
    const v = viewHalf();
    const c = Math.abs(Math.cos(angle));
    const sn = Math.abs(Math.sin(angle));
    return Math.min(c > 1e-3 ? v.w / c : Infinity, sn > 1e-3 ? v.h / sn : Infinity);
  }

  /** Distanza a cui il boss gira intorno alla Terra: sempre dentro lo schermo. */
  function bossHold(radius: number) {
    const v = viewHalf();
    // Mai dentro l'orbita della Luna: niente danni gratis dalla collisione lunare.
    const low = MOON_ORBIT + radius + 0.35;
    return THREE.MathUtils.clamp(Math.min(v.w, v.h) - radius * 1.9 - 0.25, low, Math.max(4.4, low));
  }

  /** Zoom minimo con un boss in campo, così la sua orbita (fuori da quella lunare) resta nello schermo. */
  function bossZoomMin() {
    const b = enemies.find((e) => e.boss);
    if (!b) return 0;
    // Nucleo dell'Anomalo: cambia quota apposta, lo zoom lo regola il giocatore con lo slider.
    if (b.bt?.kind === "anomalo" && b.bt.phase === 2) return 0;
    const need = MOON_ORBIT + b.radius * 2.9 + 0.6;
    return THREE.MathUtils.clamp(Math.log(need / VIEW_NEAR) / Math.log(VIEW_FAR / VIEW_NEAR), 0, 1);
  }

  /** v24: i due boss si alternano, ondate dispari Satellite Madre, pari Asteroide Anomalo. */
  function bossKindFor(wave: number): BossKind {
    return wave % 2 === 1 ? "madre" : "anomalo";
  }

  /** Scafo, scudi e nucleo del boss. Il rig è figlio dello scafo ma non ne segue la rotazione. */
  function makeBoss(kind: BossKind, radius: number) {
    const BB = BALANCE.boss;
    const mesh = kind === "madre"
      ? new THREE.Mesh(
          new THREE.IcosahedronGeometry(radius, 1),
          new THREE.MeshStandardMaterial({ color: 0x9fc4d6, emissive: 0x1d4a5c, emissiveIntensity: 0.9, metalness: 0.5, roughness: 0.35, flatShading: true }),
        )
      : new THREE.Mesh(
          new THREE.DodecahedronGeometry(radius, 0),
          new THREE.MeshStandardMaterial({ color: 0x7b5e45, emissive: 0x3a1a08, emissiveIntensity: 0.9, metalness: 0.1, roughness: 0.9, flatShading: true }),
        );
    const rig = new THREE.Group();
    const shields: THREE.Mesh[] = [];
    if (kind === "madre") {
      const arc = (BB.madre.shieldArcDeg * Math.PI) / 180;
      for (let k = 0; k < 3; k += 1) {
        const sh = new THREE.Mesh(
          new THREE.TorusGeometry(radius * 1.45, 0.06, 6, 14, arc),
          new THREE.MeshBasicMaterial({ color: k === 0 ? 0x7fe3ff : 0x5fb8e6, transparent: true, opacity: 0.92, depthTest: false }),
        );
        sh.renderOrder = 4;
        shields.push(sh);
        rig.add(sh);
      }
      const belt = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 1.12, 0.02, 6, 32),
        new THREE.MeshBasicMaterial({ color: 0xd8f3ff, transparent: true, opacity: 0.55 }),
      );
      rig.add(belt);
    }
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(radius * BB.weakFrac * 0.55, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff3b6b, transparent: true, opacity: 0.25, depthTest: false }),
    );
    core.renderOrder = 5;
    core.position.z = radius * 1.05;
    rig.add(core);
    mesh.add(rig);
    const bt: BossRT = {
      kind, phase: 1, rig, shields, core, weakT: 0, exposed: false, warned: false,
      attackT: BB.attackEvery * 0.5, nextAtk: Math.random() < 0.5 ? "laser" : "rain", swing: 0, flash: 0,
      goalR: 0, rVel: 0, hopT: 0, cs: "slow", cT: BB.anomalo.coreSlowTime, arrow: null, last: null, pull: 0, hold: false,
    };
    const base = BB.hpBase + state.wave * BB.hpPerWave;
    const hp = kind === "madre" ? base : BB.anomalo.armorHitsBase + state.wave * BB.anomalo.armorHitsPerWave;
    return { mesh, bt, hp };
  }

  function spawnEnemy(boss = false, at?: number, small = false) {
    const angle = at ?? Math.random() * Math.PI * 2;
    const bb = BALANCE.boss;
    const rain = bb.rain;
    const radius0 = boss ? Math.min(bb.radiusMax, bb.radiusBase + state.wave * bb.radiusPerWave) : small ? rain.radius : 0.16;
    const dist = edgeDist(angle) + (boss ? radius0 * 2 + 0.35 : small ? 0.25 + Math.random() * 0.25 : 0.45 + Math.random() * 0.35);
    const radius = radius0;
    const made = boss ? makeBoss(bossKindFor(state.wave), radius) : null;
    const hp = made ? made.hp : (1.6 + state.wave * 0.45) * (small ? rain.hpFrac : 1);
    const mesh = made ? made.mesh : new THREE.Mesh(GEO.trash, trashMat);
    if (small) mesh.scale.setScalar(radius / 0.16);
    mesh.position.set(Math.cos(angle) * dist, Math.sin(angle) * dist, boss ? 0 : (Math.random() - 0.5) * 0.15);
    hooks.getScene().add(mesh);
    const speed = boss ? 0.34 + state.wave * 0.025 : (0.46 + state.wave * 0.04) * (small ? rain.speedMult : 1);
    enemies.push({
      bt: made?.bt,
      small,
      id: enemySeq++,
      mesh,
      speed,
      hp,
      maxHp: hp,
      boss,
      radius,
      mode: "in",
      modeT: 0,
      strafe: Math.random() < 0.5 ? 1 : -1,
      shotT: 0.85,
      slow: 0,
      entering: boss ? 1 : 0,
      treasure: false,
      vel: null,
      seen: false,
      tele: 0,
      teleAngle: 0,
    });
    if (boss) burst(mesh.position, made?.bt.kind === "madre" ? 0x9fe6ff : 0xffb15a, 18);
  }

  function spawnDrop(pos: THREE.Vector3, kind: DropKind = "shield") {
    const color = kind === "shield" ? 0x7ecbff : kind === "freeze" ? 0xd7f6ff : 0x3ee0a0;
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.028, 8, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false }),
    );
    ring.renderOrder = 6;
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.3, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthTest: false }),
    );
    glow.renderOrder = 5;
    const markMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false });
    if (kind === "repair") {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.04), markMat);
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.04), markMat);
      group.add(h, v);
    } else if (kind === "freeze") {
      for (let i = 0; i < 3; i += 1) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.045, 0.04), markMat);
        arm.rotation.z = (i * Math.PI) / 3;
        group.add(arm);
      }
    } else {
      const plate = new THREE.Mesh(new THREE.CircleGeometry(0.16, 6), markMat);
      group.add(plate);
    }
    group.add(ring, glow);
    group.position.copy(pos);
    hooks.getScene().add(group);
    drops.push({ mesh: group, kind });
  }

  function rollDrop(boss: boolean) {
    const d = BALANCE.drops;
    if (Math.random() > (boss ? d.chanceBoss : d.chanceTrash)) return null;
    const w = d.weights;
    let roll = Math.random() * (w.shield + w.freeze + w.repair);
    if ((roll -= w.shield) < 0) return "shield" as const;
    if ((roll -= w.freeze) < 0) return "freeze" as const;
    return "repair" as const;
  }

  function coinValue() {
    return Math.max(5, Math.round(turretPrice("cannon", turrets.length) / 5) * 5);
  }

  function spawnCoin(pos: THREE.Vector3) {
    const group = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd24a, depthTest: false }),
    );
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.02), new THREE.MeshBasicMaterial({ color: 0x7a4a00, depthTest: false }));
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.27, 32),
      new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthTest: false }),
    );
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.36, COIN_SEGS, 1, Math.PI / 2, Math.PI * 2),
      new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false }),
    );
    for (const m of [glow, disc, mark, arc]) m.renderOrder = 10;
    group.add(glow, disc, mark, arc);
    // resta toccabile: lontano dalla barra in basso, dall'intestazione e dallo zoom
    const v = viewHalf();
    const px = (2 * v.h) / Math.max(1, window.innerHeight);
    const x = THREE.MathUtils.clamp(pos.x, -v.w + 40 * px, v.w - 70 * px);
    const y = THREE.MathUtils.clamp(pos.y, -v.h + 150 * px, v.h - 120 * px);
    group.position.set(x, y, 0.1);
    hooks.getScene().add(group);
    coins.push({ mesh: group, arc, life: BALANCE.treasure.pickupLife, value: coinValue(), q: -1 });
  }

  function tickCoins(dt: number) {
    const life = BALANCE.treasure.pickupLife;
    for (let i = coins.length - 1; i >= 0; i -= 1) {
      const c = coins[i];
      c.life -= dt;
      if (c.life <= 0) {
        burst(c.mesh.position, 0x8a7a50, 6);
        disposeObject(c.mesh);
        coins.splice(i, 1);
        continue;
      }
      const q = Math.ceil((c.life / life) * 60);
      if (q !== c.q) {
        c.q = q;
        c.arc.geometry.setDrawRange(0, Math.max(1, Math.ceil((c.life / life) * COIN_SEGS)) * 6);
      }
      const blink = c.life < 2 ? 0.5 + 0.5 * Math.sin(performance.now() * 0.025) : 1;
      c.mesh.scale.setScalar((1 + Math.sin(performance.now() * 0.006) * 0.06) * (0.75 + 0.25 * blink));
    }
  }

  function collectAt(p: THREE.Vector3) {
    const r = BALANCE.treasure.pickupTapRadius;
    for (let i = coins.length - 1; i >= 0; i -= 1) {
      const c = coins[i];
      if (Math.hypot(c.mesh.position.x - p.x, c.mesh.position.y - p.y) > r) continue;
      state.exp += c.value;
      state.score += c.value;
      burst(c.mesh.position, 0xffd24a, 18);
      disposeObject(c.mesh);
      coins.splice(i, 1);
      return true;
    }
    return false;
  }

  function spawnTreasure() {
    const t = BALANCE.treasure;
    const a = Math.random() * Math.PI * 2;
    const start = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(edgeDist(a) + t.radius * 2 + 0.3);
    const side = Math.random() < 0.5 ? 1 : -1;
    const pass = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0).multiplyScalar(side * (t.passMin + Math.random() * (t.passMax - t.passMin)));
    const vel = pass.clone().sub(start).normalize().multiplyScalar(t.speed);
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(t.radius, 0),
      new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0x6a4a00, emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.3 }),
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(t.radius * 1.5, 0.025, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.85 }),
    );
    mesh.add(ring);
    mesh.position.copy(start);
    hooks.getScene().add(mesh);
    const hp = t.hp + state.wave * t.hpPerWave;
    enemies.push({
      id: enemySeq++,
      mesh, speed: t.speed, hp, maxHp: hp, boss: false, radius: t.radius, mode: "strafe", modeT: 0,
      strafe: side, shotT: 1.2, slow: 0, entering: 0, treasure: true, vel, seen: false, tele: 0, teleAngle: 0,
    });
  }

  function clearTeleGhost() {
    if (!teleGhost) return;
    disposeObject(teleGhost);
    teleGhost = null;
  }

  /** Sagoma tremolante del boss dove ricomparirà. */
  function syncTeleGhost(e: Enemy) {
    if (!teleGhost) {
      teleGhost = new THREE.Mesh(
        new THREE.IcosahedronGeometry(e.radius, 0),
        new THREE.MeshBasicMaterial({ color: 0x5dff9a, wireframe: true, transparent: true, opacity: 0.8, depthTest: false }),
      );
      teleGhost.renderOrder = 11;
      hooks.getScene().add(teleGhost);
    }
    const h = bossHold(e.radius);
    teleGhost.position.set(Math.cos(e.teleAngle) * h + (Math.random() - 0.5) * 0.12, Math.sin(e.teleAngle) * h, 0);
    teleGhost.visible = Math.random() > 0.35;
    teleGhost.rotation.z += 0.3;
    (teleGhost.material as THREE.MeshBasicMaterial).opacity = 0.35 + (1 - e.tele / BALANCE.boss.teleportTelegraph) * 0.6;
  }

  /* ───────────── v24: sistema dei boss ─────────────
   * Un solo sistema per Satellite Madre e Asteroide Anomalo: stesso ciclo del punto debole (suono di carica,
   * nucleo scoperto, critico ×critMult), stessi attacchi comuni (laser che spazza, pioggia di asteroidi piccoli
   * dai bordi, fatta con i detriti normali). Cambiano solo il movimento e la difesa: scudi che fanno rimbalzare
   * i colpi (Madre) oppure corazza da frantumare e nucleo che cambia quota (Anomalo). */
  const rad = (deg: number) => (deg * Math.PI) / 180;
  let laser: { mesh: THREE.Mesh; zone: THREE.Mesh; ang: number; dir: number; swept: number; warn: number; tickT: number; src: Enemy } | null = null;
  /** v26: lampo rosso e scritta quando il laser colpisce il cannone. */
  let laserFlashT = 0;
  let laserMsgT = 0;
  let laserMsgTxt = "";
  let rainLeft = 0;
  let rainT = 0;
  let rainEvery = 0.2;
  const bossStats = { ricochets: 0, crits: 0, shatters: 0, laserHits: 0, lasers: 0, rains: 0, rainSpawned: 0 };
  const sounds = { carica: 0, rimbalzo: 0, critico: 0, laser: 0 };
  type Fx = { obj: THREE.Object3D; life: number; max: number; rise: number };
  const fx: Fx[] = [];
  let critTex: THREE.CanvasTexture | null = null;
  const popTex = new Map<string, THREE.CanvasTexture>();

  /** Audio sintetizzato con WebAudio, creato al primo tocco (i browser lo richiedono). */
  let actx: AudioContext | null = null;
  function audio() {
    if (typeof window === "undefined") return null;
    if (!actx) {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      try {
        actx = new C();
      } catch {
        return null;
      }
    }
    if (actx.state === "suspended") void actx.resume().catch(() => {});
    return actx;
  }

  function sfx(kind: keyof typeof sounds) {
    sounds[kind] += 1;
    const ctx = actx;
    if (muted || !ctx || ctx.state !== "running" || document.hidden) return;
    const t0 = ctx.currentTime;
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.connect(out);
    let dur = 0.1;
    const g = out.gain;
    g.setValueAtTime(0.0001, t0);
    if (kind === "carica") {
      // Carica: dente di sega che sale con un tremolo veloce, poi un "ping" all'apertura.
      dur = BALANCE.boss.weakWarn;
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, t0);
      osc.frequency.exponentialRampToValueAtTime(900, t0 + dur);
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = 16;
      lg.gain.value = 45;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
      g.linearRampToValueAtTime(0.05, t0 + dur);
      g.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.05);
      const ping = ctx.createOscillator();
      const pg = ctx.createGain();
      ping.type = "triangle";
      ping.frequency.value = 1320;
      pg.gain.setValueAtTime(0.0001, t0 + dur);
      pg.gain.exponentialRampToValueAtTime(0.06, t0 + dur + 0.01);
      pg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.3);
      ping.connect(pg).connect(ctx.destination);
      ping.start(t0 + dur);
      ping.stop(t0 + dur + 0.32);
    } else {
      const cfg = {
        rimbalzo: { type: "triangle", f0: 2400, f1: 1500, d: 0.08, v: 0.035 },
        critico: { type: "square", f0: 220, f1: 70, d: 0.2, v: 0.05 },
        laser: { type: "sawtooth", f0: 95, f1: 55, d: 0.6, v: 0.03 },
      }[kind] as { type: OscillatorType; f0: number; f1: number; d: number; v: number };
      dur = cfg.d;
      osc.type = cfg.type;
      osc.frequency.setValueAtTime(cfg.f0, t0);
      osc.frequency.exponentialRampToValueAtTime(cfg.f1, t0 + dur);
      g.exponentialRampToValueAtTime(cfg.v, t0 + 0.012);
      g.exponentialRampToValueAtTime(0.0001, t0 + dur);
    }
    osc.start(t0);
    osc.stop(t0 + dur + 0.06);
  }

  /** Morto davvero? La corazza dell'Anomalo a zero non lo uccide: si frantuma e parte la fase 2. */
  function isDead(e: Enemy) {
    if (e.hp > 0) return false;
    if (e.bt && e.bt.kind === "anomalo" && e.bt.phase === 1) {
      shatter(e);
      return false;
    }
    return true;
  }

  function shatter(e: Enemy) {
    const b = e.bt!;
    const A = BALANCE.boss.anomalo;
    const BB = BALANCE.boss;
    b.phase = 2;
    bossStats.shatters += 1;
    burst(e.mesh.position, 0xb08560, 30);
    burst(e.mesh.position, 0xc77dff, 16);
    sfx("critico");
    hitShake = reduceMotion ? 0 : Math.min(0.5, hitShake + 0.3);
    e.radius *= A.coreScale;
    e.mesh.geometry.dispose();
    e.mesh.geometry = new THREE.IcosahedronGeometry(e.radius, 1);
    const mat = e.mesh.material as THREE.MeshStandardMaterial;
    mat.color.setHex(0xc77dff);
    mat.emissive.setHex(0x5a1a9a);
    mat.roughness = 0.4;
    b.core.scale.setScalar(A.coreScale);
    b.core.position.z = e.radius * 1.05;
    e.maxHp = (BB.hpBase + state.wave * BB.hpPerWave) * A.coreHpFrac;
    e.hp = e.maxHp;
    b.exposed = false;
    b.warned = false;
    b.weakT = 0;
    b.hopT = 0;
    b.rVel = 0;
    b.cs = "slow";
    b.cT = A.coreSlowTime;
    b.attackT = Math.max(b.attackT, BB.attackEvery * A.coreAttackMult * 0.5);
    b.goalR = e.mesh.position.length();
  }

  /** Angoli dei tre scudi del Madre: il frontale guarda la Terra e oscilla; durante la carica si apre. */
  function shieldAngles(e: Enemy) {
    const b = e.bt!;
    const m = BALANCE.boss.madre;
    const toEarth = Math.atan2(-e.mesh.position.y, -e.mesh.position.x);
    const base = toEarth + Math.sin(b.swing * m.shieldSpin) * rad(m.shieldSwingDeg);
    const lat = rad(m.lateralDeg);
    return [
      { a: base, on: !b.exposed },
      { a: base + lat, on: true },
      { a: base - lat, on: true },
    ];
  }

  /** Colpo diretto su un boss. Vero = rimbalzato su uno scudo (il proiettile è già stato deviato). */
  function bossImpact(e: Enemy, p: Shot, at: THREE.Vector3, dist: number) {
    const b = e.bt!;
    const BB = BALANCE.boss;
    if (b.kind === "madre") {
      // Lo scudo che conta è quello rivolto verso la provenienza del colpo.
      const phi = Math.atan2(-p.vel.y, -p.vel.x);
      const half = rad(BB.madre.shieldArcDeg) / 2;
      if (shieldAngles(e).some((sh) => sh.on && Math.abs(angDelta(phi, sh.a)) <= half)) {
        const n = tmpA.set(Math.cos(phi), Math.sin(phi), 0);
        const vn = p.vel.dot(n);
        p.vel.addScaledVector(n, -2 * vn).multiplyScalar(0.75);
        p.mesh.position.copy(e.mesh.position).addScaledVector(n, visualRadius(e) + 0.06);
        p.mesh.position.z = 0.05;
        p.prev.copy(p.mesh.position);
        p.dud = true;
        p.damage = 0;
        p.blast = 0;
        p.blastDmg = 0;
        p.kind = "bolt";
        p.range = p.traveled + 1.4;
        p.life = Math.min(p.life, 0.5);
        p.hits.add(e.id);
        burst(p.mesh.position, 0xbff4ff, 6);
        b.last = { kind: "ricochet", dmg: 0, base: 0 };
        bossStats.ricochets += 1;
        sfx("rimbalzo");
        return true;
      }
    }
    if (p.damage <= 0) return false;
    // Mira: distanza dal centro della retta del colpo (il punto d'impatto è sul bordo, non sul nucleo).
    const vl = Math.hypot(p.vel.x, p.vel.y) || 1;
    const miss = Math.min(dist, Math.abs(p.vel.x * (e.mesh.position.y - at.y) - p.vel.y * (e.mesh.position.x - at.x)) / vl);
    const crit = b.exposed && miss <= e.radius * BB.weakFrac + shotPad(p.kind) * 0.5;
    bossDamage(e, p.damage, crit, at);
    return false;
  }

  /** Danno al boss: critico nel punto debole scoperto, ridotto altrove; la corazza dell'Anomalo conta i colpi. */
  function bossDamage(e: Enemy, base: number, crit: boolean, at: THREE.Vector3, area = false) {
    const b = e.bt!;
    const BB = BALANCE.boss;
    if (base <= 0) return;
    const armor = b.kind === "anomalo" && b.phase === 1;
    const off = b.kind === "anomalo" ? BB.anomalo.coreOffMult : BB.offMult;
    const d = armor ? (crit ? BB.critMult : 1) : base * (crit ? BB.critMult : area && b.exposed ? 1 : off);
    e.hp -= d;
    b.last = { kind: crit ? "crit" : armor ? "armor" : "hull", dmg: d, base };
    if (crit) critFx(at);
    else burst(at, 0x9aa4b2, 3);
  }

  /** Feedback del critico: scritta che sale (ferma con riduzione del movimento), lampo dello scafo, suono. */
  function critFx(at: THREE.Vector3) {
    bossStats.crits += 1;
    sfx("critico");
    if (!critTex) {
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 96;
      const g = c.getContext("2d");
      if (g) {
        g.font = "900 54px system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 9;
        g.strokeStyle = "#3a0010";
        const txt = `CRITICO ×${BALANCE.boss.critMult}`;
        g.strokeText(txt, 160, 48);
        g.fillStyle = "#ffe14d";
        g.fillText(txt, 160, 48);
      }
      critTex = new THREE.CanvasTexture(c);
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: critTex, transparent: true, depthTest: false }));
    sp.scale.set(1.35, 0.4, 1);
    sp.position.set(at.x, at.y + 0.35, 0.3);
    sp.renderOrder = 9;
    hooks.getScene().add(sp);
    fx.push({ obj: sp, life: 0.9, max: 0.9, rise: reduceMotion ? 0 : 0.6 });
    burst(at, 0xffe14d, reduceMotion ? 6 : 14);
    const boss = enemies.find((x) => x.bt);
    if (boss?.bt && !reduceMotion) boss.bt.flash = 0.12;
  }

  /** Scritta che sale (ferma con riduzione del movimento), per danni e messaggi in scena. */
  function popText(at: THREE.Vector3, text: string, color: string) {
    const key = `${text}|${color}`;
    let tex = popTex.get(key);
    if (!tex) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 96;
      const g = c.getContext("2d");
      if (g) {
        g.font = "900 56px system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 9;
        g.strokeStyle = "#1a0008";
        g.strokeText(text, 128, 48);
        g.fillStyle = color;
        g.fillText(text, 128, 48);
      }
      tex = new THREE.CanvasTexture(c);
      popTex.set(key, tex);
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(1.5, 0.56, 1);
    sp.position.copy(at);
    sp.renderOrder = 9;
    hooks.getScene().add(sp);
    fx.push({ obj: sp, life: 1.0, max: 1.0, rise: reduceMotion ? 0 : 0.55 });
  }

  function tickFx(dt: number) {
    for (let i = fx.length - 1; i >= 0; i -= 1) {
      const f = fx[i];
      f.life -= dt;
      f.obj.position.y += f.rise * dt;
      const m = (f.obj as THREE.Sprite).material as THREE.SpriteMaterial;
      m.opacity = Math.max(0, Math.min(1, (f.life / f.max) * 1.6));
      if (f.life <= 0) {
        hooks.getScene().remove(f.obj);
        m.dispose();
        fx.splice(i, 1);
      }
    }
  }

  function clearFx() {
    for (const f of fx) {
      hooks.getScene().remove(f.obj);
      ((f.obj as THREE.Sprite).material as THREE.Material).dispose();
    }
    fx.length = 0;
  }

  /** Orbita del Madre (ellisse fissa adattata allo schermo, sempre fuori dalla Luna) e del nucleo dell'Anomalo. */
  function moveBoss(e: Enemy, dt: number) {
    const b = e.bt!;
    const pos = e.mesh.position;
    const v = viewHalf();
    if (b.kind === "madre") {
      const low = MOON_ORBIT + visualRadius(e) + 0.35;
      const ax = Math.max(low, v.w - visualRadius(e) - 0.25 - b.pull);
      const ay = Math.max(low, v.h - visualRadius(e) - 0.25 - b.pull);
      const t = Math.atan2(pos.y / ay, pos.x / ax) + (e.strafe * BALANCE.boss.madre.orbitSpeed * dt * 2) / (ax + ay);
      tmpA.set(Math.cos(t) * ax, Math.sin(t) * ay, 0);
      pos.lerp(tmpA, 1 - Math.exp(-dt * 2.5));
      return;
    }
    // Nucleo instabile (v26): fase LENTA lunga (si colpisce), avviso fermo e luminoso, scatto breve con rimbalzo.
    const A = BALANCE.boss.anomalo;
    const near = MOON_ORBIT + e.radius + A.coreNear;
    const far = Math.max(near + 0.5, A.coreFar - b.pull);
    const mid = (near + far) / 2;
    b.cT -= dt;
    if (b.cT <= 0) {
      if (b.cs === "slow") {
        b.cs = "tele";
        b.cT = A.coreTeleTime;
        // Quota d'arrivo: da vicina e lontana si va all'altro estremo (70%), dalla media a caso.
        const cur = b.goalR;
        const goalNear = Math.abs(cur - near) < 0.3;
        const goalFar = Math.abs(cur - far) < 0.3;
        const ext = goalNear ? far : goalFar ? near : Math.random() < 0.5 ? near : far;
        const alt = goalNear || goalFar ? mid : cur < mid ? far : near;
        b.goalR = goalNear || goalFar ? (Math.random() < 0.7 ? ext : alt) : ext;
        if (Math.random() < 0.5) e.strafe = -e.strafe;
      } else if (b.cs === "tele") {
        b.cs = "dash";
        b.cT = A.coreDashTime;
        sfx("rimbalzo");
      } else {
        b.cs = "slow";
        b.cT = A.coreSlowTime;
      }
    }
    const spin = b.cs === "dash" ? A.coreDashSpin : b.cs === "slow" ? A.coreSlowSpin : 0;
    const stiff = b.cs === "dash" ? A.coreStiff : b.cs === "slow" ? A.coreSlowStiff : 0;
    let r = Math.max(0.001, pos.length());
    b.rVel += (b.goalR - r) * stiff * dt;
    b.rVel *= Math.exp(-A.coreDamp * dt);
    r += b.rVel * dt;
    const floor = MOON_ORBIT + e.radius + 0.15;
    if (r < floor) {
      r = floor;
      b.rVel = Math.abs(b.rVel);
    }
    const th = Math.atan2(pos.y, pos.x) + e.strafe * spin * dt;
    pos.set(Math.cos(th) * r, Math.sin(th) * r, 0);
  }

  /** Freccia dello scatto: parte dal nucleo e punta dove andrà (tangente + salto di quota). */
  function dashArrow(e: Enemy) {
    const b = e.bt!;
    const A = BALANCE.boss.anomalo;
    if (!b.arrow) {
      b.arrow = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color: 0xffa23c, transparent: true, opacity: 0, depthTest: false, blending: THREE.AdditiveBlending }),
      );
      b.arrow.renderOrder = 8;
      b.rig.add(b.arrow);
    }
    const mat = b.arrow.material as THREE.MeshBasicMaterial;
    const show = b.phase === 2 && b.cs === "tele";
    b.arrow.visible = show;
    if (!show) return;
    const pos = e.mesh.position;
    const r = Math.max(0.001, pos.length());
    const rad = Math.sign(b.goalR - r) * Math.min(1, Math.abs(b.goalR - r) / 1.2);
    const tx = (-pos.y / r) * e.strafe;
    const ty = (pos.x / r) * e.strafe;
    const dx = tx * 0.8 + (pos.x / r) * rad;
    const dy = ty * 0.8 + (pos.y / r) * rad;
    const n = Math.hypot(dx, dy) || 1;
    const ux = dx / n;
    const uy = dy / n;
    const off = visualRadius(e) + A.dashArrowLen / 2 + 0.05;
    b.arrow.position.set(ux * off, uy * off, 0.1);
    b.arrow.rotation.z = Math.atan2(uy, ux);
    b.arrow.scale.set(A.dashArrowLen, A.dashArrowWidth, 1);
    mat.opacity = reduceMotion ? 0.8 : 0.55 + 0.4 * Math.sin(performance.now() * 0.025);
  }

  /** Ciclo del punto debole, scudi, attacchi comuni. */
  function tickBosses(dt: number) {
    const BB = BALANCE.boss;
    for (const e of enemies) {
      const b = e.bt;
      if (!b) continue;
      // Rig fermo rispetto allo schermo anche se lo scafo gira.
      b.rig.rotation.z = -e.mesh.rotation.z;
      const ready = e.entering <= 0 && e.tele <= 0;
      const core2 = b.kind === "anomalo" && b.phase === 2;
      if (ready && !b.hold && core2) {
        // Nucleo instabile: il punto debole si apre nella fase lenta e si chiude all'avviso dello scatto.
        b.swing += dt;
        const A = BALANCE.boss.anomalo;
        if (b.cs === "slow") {
          const el = A.coreSlowTime - b.cT;
          if (!b.warned && el >= Math.max(0, A.coreWeakDelay - BB.weakWarn)) {
            b.warned = true;
            sfx("carica");
          }
          if (el >= A.coreWeakDelay) b.exposed = true;
        } else {
          b.exposed = false;
          b.warned = false;
        }
        b.attackT -= dt;
        if (b.attackT <= 0 && !laser && rainLeft <= 0) {
          b.attackT = BB.attackEvery * A.coreAttackMult;
          if (b.nextAtk === "laser") startLaser(e);
          else startRain();
          b.nextAtk = b.nextAtk === "laser" ? "rain" : "laser";
        }
      } else if (ready && !b.hold) {
        b.swing += dt;
        b.weakT += dt;
        if (!b.exposed) {
          if (!b.warned && b.weakT >= BB.weakEvery - BB.weakWarn) {
            b.warned = true;
            sfx("carica");
          }
          if (b.weakT >= BB.weakEvery) {
            b.exposed = true;
            b.weakT = 0;
          }
        } else if (b.weakT >= BB.weakOpen) {
          b.exposed = false;
          b.warned = false;
          b.weakT = 0;
          // Attacco pesante del Madre a fine carica.
          if (b.kind === "madre") for (let k = 0; k < BB.madre.heavyShots; k += 1) spawnHostile(e.mesh.position, visualRadius(e));
        }
        b.attackT -= dt;
        if (b.attackT <= 0 && !laser && rainLeft <= 0) {
          b.attackT = BB.attackEvery;
          if (b.nextAtk === "laser") startLaser(e);
          else startRain();
          b.nextAtk = b.nextAtk === "laser" ? "rain" : "laser";
        }
      }
      // Scudi.
      const arc = rad(BB.madre.shieldArcDeg);
      if (b.kind === "madre") {
        const sa = shieldAngles(e);
        b.shields.forEach((sh, k) => {
          sh.rotation.z = sa[k].a - arc / 2;
          (sh.material as THREE.MeshBasicMaterial).opacity = sa[k].on ? 0.92 : 0.12;
        });
      }
      // Nucleo: spento, poi pulsa durante la carica, acceso quando è scoperto.
      const cm = b.core.material as THREE.MeshBasicMaterial;
      const pulse = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(performance.now() * 0.03);
      const dashTele = core2 && b.cs === "tele";
      cm.opacity = dashTele ? 0.55 + 0.45 * pulse : b.exposed ? 1 : b.warned ? 0.35 + 0.5 * pulse : 0.22;
      cm.color.setHex(dashTele ? 0xffa23c : b.exposed ? 0xfff066 : 0xff3b6b);
      const k = (b.phase === 2 ? BALANCE.boss.anomalo.coreScale : 1) * (b.exposed ? 1.35 : dashTele ? 1.2 + 0.25 * pulse : 1);
      b.core.scale.setScalar(k);
      if (b.kind === "anomalo") dashArrow(e);
      const mat = e.mesh.material as THREE.MeshStandardMaterial;
      if (b.flash > 0) {
        b.flash = Math.max(0, b.flash - dt);
        mat.emissiveIntensity = 2.4;
      }
    }
    laserFlashT = Math.max(0, laserFlashT - dt);
    laserMsgT = Math.max(0, laserMsgT - dt);
    tickLaser(dt);
    if (phase !== "play") return;
    tickRain(dt);
  }

  function startLaser(src: Enemy) {
    const L = BALANCE.boss.laser;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xff3048, transparent: true, opacity: 0.3, depthTest: false, blending: THREE.AdditiveBlending }),
    );
    mesh.renderOrder = 7;
    hooks.getScene().add(mesh);
    // Settore rosso: l'area che il raggio spazzerà, visibile già durante l'avviso.
    const ang0 = aimAngle - dir * rad(L.leadDeg);
    const arc = rad(L.arcDeg);
    const zone = new THREE.Mesh(
      new THREE.RingGeometry(RIM + 0.05, L.zoneOuter, 48, 1, dir > 0 ? ang0 : ang0 - arc, arc),
      new THREE.MeshBasicMaterial({ color: 0xff2a3d, transparent: true, opacity: L.zoneAlpha, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    zone.renderOrder = 6;
    zone.position.z = 0.02;
    hooks.getScene().add(zone);
    laser = { mesh, zone, ang: ang0, dir, swept: 0, warn: L.warn, tickT: 0, src };
    bossStats.lasers += 1;
    sfx("laser");
  }

  function clearLaser() {
    if (!laser) return;
    disposeObject(laser.mesh);
    disposeObject(laser.zone);
    laser = null;
  }

  /** Il raggio va dal boss al bordo della Terra e spazza l'arco: il cannone dentro il raggio fa danno alla Terra. */
  function tickLaser(dt: number) {
    if (!laser) return;
    const L = BALANCE.boss.laser;
    if (enemies.indexOf(laser.src) < 0) {
      clearLaser();
      return;
    }
    const z = laser;
    const ex = Math.cos(z.ang) * RIM;
    const ey = Math.sin(z.ang) * RIM;
    if (z.warn > 0) z.warn = Math.max(0, z.warn - dt);
    else {
      const step = rad(L.sweepDegPerS) * dt;
      z.ang += z.dir * step;
      z.swept += step;
      if (z.swept >= rad(L.arcDeg)) {
        clearLaser();
        return;
      }
      if (Math.abs(angDelta(aimAngle, z.ang)) <= rad(L.halfWidthDeg)) {
        z.tickT -= dt;
        if (z.tickT <= 0) {
          z.tickT = L.tick;
          bossStats.laserHits += 1;
          const absorbed = state.shield > 0;
          hurtEarth(L.dmg, new THREE.Vector3(ex, ey, 0));
          // Feedback: lampo rosso, numero di danno sul cannone e scritta.
          laserFlashT = reduceMotion ? L.hitFlash * 0.5 : L.hitFlash;
          laserMsgT = L.hitMsg;
          laserMsgTxt = absorbed ? "Laser! Lo scudo lo ha assorbito" : `Colpito dal laser! −${L.dmg} HP`;
          popText(new THREE.Vector3(Math.cos(aimAngle) * (RIM + 0.55), Math.sin(aimAngle) * (RIM + 0.55), 0.3), absorbed ? "Scudo!" : `−${L.dmg} HP`, absorbed ? "#8ee7ff" : "#ff4d5e");
          if (phase !== "play") return;
        }
      } else z.tickT = 0;
    }
    const s = z.src.mesh.position;
    const len = Math.hypot(ex - s.x, ey - s.y);
    z.mesh.position.set((s.x + ex) / 2, (s.y + ey) / 2, 0.08);
    z.mesh.rotation.z = Math.atan2(ey - s.y, ex - s.x);
    const flicker = reduceMotion ? 1 : 0.85 + 0.15 * Math.sin(performance.now() * 0.04);
    z.mesh.scale.set(len, z.warn > 0 ? 0.03 : 0.12 * flicker, 1);
    (z.mesh.material as THREE.MeshBasicMaterial).opacity = z.warn > 0 ? 0.35 : 0.85;
    // Il settore pulsa durante l'avviso, poi resta più tenue mentre il raggio passa.
    const zp = reduceMotion ? 1.6 : 1 + 1.4 * (0.5 + 0.5 * Math.sin(performance.now() * 0.014));
    (z.zone.material as THREE.MeshBasicMaterial).opacity = z.warn > 0 ? L.zoneAlpha * zp : L.zoneAlpha * 0.9;
  }

  function startRain() {
    const R = BALANCE.boss.rain;
    const n = Math.min(R.countMax, Math.round(R.countBase + state.wave * R.countPerWave));
    rainLeft = n;
    rainEvery = R.span / Math.max(1, n);
    rainT = 0;
    bossStats.rains += 1;
  }

  function tickRain(dt: number) {
    if (rainLeft <= 0) return;
    rainT -= dt;
    if (rainT > 0) return;
    rainT = rainEvery;
    rainLeft -= 1;
    bossStats.rainSpawned += 1;
    spawnEnemy(false, undefined, true);
  }

  function killEnemy(index: number) {
    const e = enemies[index];
    if (!e) return;
    const wasBoss = e.boss;
    gain(wasBoss ? 60 + state.wave * 3 : e.treasure ? 10 + state.wave : 6 + state.wave, wasBoss ? 16 : 3);
    burst(e.mesh.position, wasBoss ? 0xffb15a : e.treasure ? 0xffd24a : 0xff6688, wasBoss || e.treasure ? 26 : 10);
    if (e.treasure) spawnCoin(e.mesh.position.clone());
    const drop = e.treasure ? null : rollDrop(wasBoss);
    if (drop) spawnDrop(e.mesh.position.clone(), drop);
    if (wasBoss) {
      clearTeleGhost();
      clearLaser();
      rainLeft = 0;
    }
    disposeObject(e.mesh);
    enemies.splice(index, 1);
    if (!wasBoss) return;
    state.cleared += 1;
    if (state.cleared > state.bestCleared) {
      state.bestCleared = state.cleared;
      writeLog();
    }
    state.shop = true;
    state.shopKind = "wave";
    place = null;
    placeMsg = "";
    clearGhost();
    bossSpawned = true;
    saveRun();
  }

  function hurtEarth(dmg: number, pos: THREE.Vector3) {
    if (state.shield > 0) {
      state.shield -= 1;
      hitShake = Math.min(0.45, hitShake + 0.28);
      burst(pos, 0xbfe9ff, 12);
      if (state.shield <= 0) {
        burst(new THREE.Vector3(0, 0, 0), 0xe8f7ff, 20);
        state.shield = 0;
      }
      syncShield();
      return;
    }
    state.earthHP = Math.max(0, state.earthHP - dmg);
    hitShake = Math.min(1, hitShake + 0.75);
    burst(pos, 0xff5533, 16);
    if (state.earthHP <= 0) beginBoom();
  }

  function fireBolt(angle: number, kind: ShotKind, speed: number, damage: number, color: number, range: number, life: number, pierce = 1, blast = 0, blastDmg = 0, side = 0, size = 0) {
    const rad = size > 0 ? size : kind === "bolt" ? 0.04 : kind === "bomb" ? 0.075 : kind === "termobarica" ? 0.12 : kind === "ricerca" ? 0.095 : 0.062;
    const mesh = new THREE.Mesh(GEO.ball, basicMat(color));
    mesh.scale.setScalar(rad);
    const r0 = RIM + 0.28;
    mesh.position.set(Math.cos(angle) * r0 - Math.sin(angle) * side, Math.sin(angle) * r0 + Math.cos(angle) * side, 0.05);
    hooks.getScene().add(mesh);
    const ranged = kind === "bomb" || kind === "grappolo" || kind === "termobarica" || kind === "msingle" || kind === "ricerca" || kind === "rada";
    const reach = ranged ? Math.max(life, range / Math.max(0.3, speed) + 0.2) : Math.max(life, (visibleRadius() + 1.6) / Math.max(0.3, speed));
    const shot: Shot = {
      mesh,
      vel: new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0).multiplyScalar(speed),
      life: reach,
      damage,
      kind,
      traveled: 0,
      range,
      pierce,
      blast,
      blastDmg,
      color,
      hits: new Set<number>(),
      direct: null,
      prev: mesh.position.clone(),
    };
    projectiles.push(shot);
    return shot;
  }

  function fireMainOnce() {
    const id = state.mainGun;
    const g = BALANCE.gun[id];
    const st = gunStats(id);
    const size = g.size * (1 + BALANCE.gunSizePerLevel * (Math.max(1, state.gunLevels[id]) - 1));
    const life = g.range / g.speed + 0.2;
    const spread = (g.spreadDeg * Math.PI) / 180;
    if (id === "rosa") {
      for (let i = 0; i < st.pellets; i += 1) {
        const a = aimAngle - spread / 2 + (spread * i) / (st.pellets - 1);
        fireBolt(a, "bolt", g.speed, st.damage, g.color, g.range, life, g.pierce, 0, 0, 0, size);
      }
      return;
    }
    const a = aimAngle + (Math.random() - 0.5) * spread;
    if (id === "doppio") {
      fireBolt(a, "bolt", g.speed, st.damage, g.color, g.range, life, g.pierce, 0, 0, -0.07, size);
      fireBolt(a, "bolt", g.speed, st.damage, g.color, g.range, life, g.pierce, 0, 0, 0.07, size);
      return;
    }
    fireBolt(a, "bolt", g.speed, st.damage, g.color, g.range, life, g.pierce, 0, 0, 0, size);
  }

  /** Il boss in campo è colpibile ma nessuna arma lo raggiunge: cannone (nella modalità in uso) e tutte le torrette (distanza e cono). */
  function bossOutOfReach(e: Enemy | undefined) {
    if (!e || !e.bt || !targetable(e)) return false;
    const pos = e.mesh.position;
    const d = pos.length();
    const vr = visualRadius(e);
    const r0 = RIM + 0.28;
    if (d - vr <= r0 + BALANCE.gun[state.mainGun].range) return false;
    const ang = Math.atan2(pos.y, pos.x);
    const slack = Math.asin(Math.min(1, vr / Math.max(vr, d)));
    for (const t of turrets) {
      if (d - vr > r0 + turretReach(t.kind)) continue;
      const half = turretCone(t.kind) + (t.kind === "missile" ? (BALANCE.turrets.missile.sweepDeg * Math.PI) / 180 : 0) + slack;
      if (Math.abs(angDelta(ang, t.angle)) <= half) return false;
    }
    return true;
  }

  function torpedoState() {
    const e = enemies.find((x) => x.boss);
    const available = bossOutOfReach(e);
    return { available, cd: torpedoCd, cdMax: BALANCE.torpedo.cooldown, ready: available && torpedoCd <= 0 && torpedoes.length === 0, flying: torpedoes.length };
  }

  /** Siluro: parte dalla Terra verso il boss fuori portata e lo spinge verso la zona di tiro. Si usa solo se il boss è fuori portata di tutte le armi. */
  function launchTorpedo() {
    if (phase !== "play" || state.shop || state.guide || state.over || paused) return false;
    const e = enemies.find((x) => x.boss);
    if (!e || !torpedoState().ready) return false;
    const T = BALANCE.torpedo;
    const ang = Math.atan2(e.mesh.position.y, e.mesh.position.x);
    const mesh = new THREE.Mesh(GEO.ball, basicMat(T.color));
    mesh.scale.set(T.size * 2.6, T.size, T.size);
    const r0 = RIM + 0.28;
    mesh.position.set(Math.cos(ang) * r0, Math.sin(ang) * r0, 0.07);
    mesh.rotation.z = ang;
    hooks.getScene().add(mesh);
    torpedoes.push({ mesh, target: e.id, life: T.life, trail: 0 });
    torpedoCd = T.cooldown;
    sfx("carica");
    return true;
  }

  function tickTorpedoes(dt: number) {
    const T = BALANCE.torpedo;
    for (let i = torpedoes.length - 1; i >= 0; i -= 1) {
      const t = torpedoes[i];
      const e = enemies.find((x) => x.id === t.target);
      t.life -= dt;
      if (!e || !e.bt || t.life <= 0) {
        disposeObject(t.mesh);
        torpedoes.splice(i, 1);
        continue;
      }
      const to = tmpA.copy(e.mesh.position).sub(t.mesh.position);
      to.z = 0;
      const dist = to.length();
      if (dist <= visualRadius(e) + T.size) {
        // Impatto: poco danno (scudi aggirati) e l'orbita del boss si accorcia di T.pull.
        e.bt.pull += T.pull;
        const at = t.mesh.position.clone();
        bossDamage(e, T.damage, false, at);
        burst(at, T.color, 14);
        popText(at.clone().add(new THREE.Vector3(0, 0.35, 0.2)), "Spinto!", "#7dfff0");
        hitShake = Math.min(0.5, hitShake + 0.2);
        const ji = enemies.indexOf(e);
        if (ji >= 0 && isDead(e)) killEnemy(ji);
        disposeObject(t.mesh);
        torpedoes.splice(i, 1);
        continue;
      }
      to.multiplyScalar(1 / Math.max(1e-6, dist));
      t.mesh.rotation.z = Math.atan2(to.y, to.x);
      t.mesh.position.addScaledVector(to, Math.min(dist, T.speed * dt));
      t.trail -= dt;
      if (t.trail <= 0) {
        burst(t.mesh.position, T.color, 1);
        t.trail = 0.05;
      }
    }
  }

  function calibreTier() {
    const tiers = BALANCE.turretUpgrades.calibre.tiers;
    let t: (typeof tiers)[number] = tiers[0];
    for (const x of tiers) if (state.turretCalibre >= x.from) t = x;
    return t;
  }

  /** Bersaglio dentro il cono secondo la modalità della torretta; angle/dist sono visti dal centro della Terra, come i colpi. */
  function coneAim(facing: number, cone: number, maxDist: number, from: THREE.Vector3, mode: TargetId) {
    type Cand = { angle: number; dist: number; dTurret: number; dEarth: number; hp: number; boss: boolean };
    const cands: Cand[] = [];
    const consider = (p: THREE.Vector3, hp: number, boss: boolean) => {
      const dist = p.length();
      if (dist > maxDist) return;
      const d = angDelta(Math.atan2(p.y, p.x), facing);
      if (Math.abs(d) > cone + 1e-6) return;
      cands.push({ angle: facing + d, dist, dTurret: Math.hypot(p.x - from.x, p.y - from.y), dEarth: dist, hp, boss });
    };
    for (const e of enemies) if (targetable(e)) consider(e.mesh.position, e.hp, e.boss);
    for (const h of hostiles) if (onScreen(h.mesh.position)) consider(h.mesh.position, h.hp, false);
    return chooseTarget(cands, mode);
  }

  function fireWarhead(angle: number) {
    const id = state.missile;
    const w = BALANCE.missiles[id];
    const cal = turretDamage();
    const r = warheadRadius(id);
    const rg = turretReach("missile");
    if (id === "termobarica") return fireBolt(angle, "termobarica", 2.7, 0, 0xff5a2a, rg, 3.5, 1, r, w.damage * cal);
    if (id === "ricerca") return fireBolt(angle, "ricerca", 5.3, w.damage * cal, 0xffc14d, rg, 3.5, 1, r, w.damage * cal * 0.4);
    if (id === "grappolo") return fireBolt(angle, "grappolo", 3.6, 0, 0xffd27a, rg, 2.3, 1, r, w.damage * cal);
    if (id === "rada") return fireBolt(angle, "rada", 3.7, 0, 0xc9b6ff, rg, 2.8, 1, r, w.damage * cal);
    return fireBolt(angle, "msingle", 5.6, w.damage * cal, 0xffd27a, rg, 2.3);
  }

  /** Applica a un colpo appena sparato gli effetti della modalità della torretta. */
  function applyMode(sh: Shot, ms: ModeSpec) {
    sh.damage *= ms.damage;
    sh.blastDmg *= ms.damage;
    if (ms.pierce > 1 && sh.kind === "bolt") sh.pierce = ms.pierce;
    if (ms.slowFor > 0 || ms.splash > 0) sh.mod = { slowFor: ms.slowFor, slowRadius: ms.slowRadius, splash: ms.splash, splashFrac: ms.splashFrac };
    if (ms.blastMult !== 1 && sh.blast > 0) sh.blast *= ms.blastMult;
  }

  /** Un colpo della torretta (con la sua modalità); false se non c'è nessun bersaglio nel cono. */
  function shootTurret(t: Turret) {
    const facing = t.kind === "missile" ? missileFacing(t.angle) : t.angle;
    const cfg = BALANCE.turrets;
    const from = new THREE.Vector3(Math.cos(t.angle) * RIM, Math.sin(t.angle) * RIM, 0);
    // v28: solo i bersagli dentro la gittata reale (punto di partenza del colpo + gittata con l'upgrade Gittata).
    const aim = coneAim(facing, turretCone(t.kind), RIM + 0.28 + turretReach(t.kind), from, t.target);
    if (aim == null) return false;
    const cal = turretDamage();
    const ms = modeSpec(t.mode);
    let sh: Shot | null = null;
    if (t.kind === "missile") {
      sh = fireWarhead(aim.angle);
      t.cd = warheadCooldown(state.missile);
    } else if (t.kind === "mortar") {
      const range = THREE.MathUtils.clamp(aim.dist - RIM - 0.28, 0.6, turretReach("mortar"));
      const tier = calibreTier();
      sh = fireBolt(aim.angle, "bomb", 3.25, 0, tier.color, range, 0.5, 1, cfg.mortar.radius, cfg.mortar.damage * cal, 0, tier.size * 1.7);
      t.cd = cfg.mortar.cooldown * turretRate();
    } else {
      const tier = calibreTier();
      sh = fireBolt(aim.angle, "bolt", 5.6, cfg.cannon.damage * cal, tier.color, turretReach("cannon"), 2.2, 1, 0, 0, 0, tier.size);
      t.cd = cfg.cannon.cooldown * turretRate();
    }
    if (sh && t.mode) applyMode(sh, ms);
    return true;
  }

  function fireTurret(t: Turret) {
    if (!shootTurret(t)) return false;
    const ms = modeSpec(t.mode);
    t.cd *= ms.cooldown;
    if (ms.shots > 1) {
      t.burstLeft = ms.shots - 1;
      t.burstT = ms.spacing;
    }
    return true;
  }

  function fireAuto() {
    for (const t of turrets) {
      // Raffica: i colpi successivi partono a intervalli brevi, senza toccare l'intervallo di ricarica.
      if (t.burstLeft > 0 && t.burstT <= 0) {
        const keep = t.cd;
        if (shootTurret(t)) {
          t.burstLeft -= 1;
          t.burstT = modeSpec(t.mode).spacing;
        } else t.burstLeft = 0;
        t.cd = keep;
      }
      if (t.cd > 0) continue;
      if (!fireTurret(t)) t.cd = 0.1;
    }
  }



  function spawnHostile(origin: THREE.Vector3, radius: number) {
    const dir = origin.clone().negate();
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
    const ang = Math.atan2(dir.y, dir.x) + (Math.random() - 0.5) * 0.38;
    const d = new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0);
    const mesh = new THREE.Mesh(GEO.ball, basicMat(0xff5a3a));
    mesh.scale.setScalar(0.055);
    mesh.position.copy(origin).addScaledVector(d, radius + 0.7);
    hooks.getScene().add(mesh);
    hostiles.push({ mesh, vel: d.multiplyScalar(2.3 + Math.min(state.wave, BALANCE.boss.fireCapWave) * 0.07), hp: 1 });
  }

  /** Esplosione ad area. skip = nemico già colpito in pieno dallo stesso missile (niente doppio danno). */
  function areaBlast(pos: THREE.Vector3, radius: number, dmg: number, color: number, skip: Enemy | null = null) {
    burst(pos, color, 14);
    const ring = new THREE.Mesh(
      GEO.blast,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthTest: false }),
    );
    ring.position.copy(pos);
    hooks.getScene().add(ring);
    const started = performance.now();
    const grow = () => {
      const k = (performance.now() - started) / 280;
      ring.scale.setScalar(1 + k * radius * 3.4);
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 - k);
      if (k < 1) requestAnimationFrame(grow);
      else {
        hooks.getScene().remove(ring);
        (ring.material as THREE.Material).dispose();
      }
    };
    grow();
    for (let j = enemies.length - 1; j >= 0; j -= 1) {
      if (enemies[j] === skip || !targetable(enemies[j])) continue;
      if (enemies[j].mesh.position.distanceTo(pos) > radius + visualRadius(enemies[j])) continue;
      if (enemies[j].bt) bossDamage(enemies[j], dmg, false, pos, true);
      else enemies[j].hp -= dmg;
      if (isDead(enemies[j])) killEnemy(j);
    }
    for (let j = hostiles.length - 1; j >= 0; j -= 1) {
      if (hostiles[j].mesh.position.distanceTo(pos) > radius) continue;
      disposeObject(hostiles[j].mesh);
      hostiles.splice(j, 1);
    }
  }

  /** Rallenta (senza danno) i nemici comuni nel raggio. I boss non rallentano. */
  function slowArea(pos: THREE.Vector3, radius: number, secs: number) {
    for (const e of enemies) {
      if (!e.bt && targetable(e) && e.mesh.position.distanceTo(pos) < radius + visualRadius(e)) e.slow = Math.max(e.slow, secs);
    }
  }

  function applySlow(pos: THREE.Vector3, radius: number, dmg: number) {
    const slowFor = BALANCE.missiles.rada.slowFor;
    for (const e of enemies) {
      if (targetable(e) && e.mesh.position.distanceTo(pos) < radius + visualRadius(e)) e.slow = Math.max(e.slow, slowFor);
    }
    areaBlast(pos, radius, dmg, 0xc9b6ff);
  }

  function clearActors() {
    selTurret = null;
    panelPaused = false;
    if (selRing) {
      disposeObject(selRing);
      selRing = null;
    }
    clearLaser();
    rainLeft = 0;
    clearFx();
    for (const e of enemies) disposeObject(e.mesh);
    for (const p of projectiles) disposeObject(p.mesh);
    for (const tp of torpedoes) disposeObject(tp.mesh);
    torpedoes.length = 0;
    for (const p of particles) disposeObject(p.mesh);
    enemies.length = 0;
    projectiles.length = 0;
    particles.length = 0;
    for (const g of cannons) disposeObject(g);
    cannons.length = 0;
    for (const t of turrets) disposeObject(t.mesh);
    turrets.length = 0;
    clearGhost();
    for (const d of drops) disposeObject(d.mesh);
    drops.length = 0;
    for (const h of hostiles) disposeObject(h.mesh);
    hostiles.length = 0;
    for (const c of coins) disposeObject(c.mesh);
    coins.length = 0;
    clearTeleGhost();
    clearShield();
    if (cross) disposeObject(cross);
    if (moonRing) disposeObject(moonRing);
    if (moonArc) disposeObject(moonArc);
    cross = null;
    moonRing = null;
    moonArc = null;
    arcProgress = -1;
  }

  function clearBoom() {
    const scene = hooks.getScene();
    for (const shard of shards) {
      scene.remove(shard.mesh);
      shard.mesh.geometry.dispose();
      (shard.mesh.material as THREE.Material).dispose();
    }
    shards.length = 0;
    if (boomRing) {
      scene.remove(boomRing);
      boomRing.geometry.dispose();
      (boomRing.material as THREE.Material).dispose();
      boomRing = null;
    }
    if (boomCore) {
      scene.remove(boomCore);
      boomCore.geometry.dispose();
      (boomCore.material as THREE.Material).dispose();
      boomCore = null;
    }
  }

  function tickParticles(dt: number) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.96);
      p.life -= dt;
      if (p.life <= 0) {
        disposeObject(p.mesh);
        particles.splice(i, 1);
      }
    }
  }

  function beginBoom() {
    if (phase === "boom" || phase === "exit" || phase === "idle") return;
    state.over = true;
    state.earthHP = 0;
    phase = "boom";
    paused = false;
    savedRun = null;
    persistRun(true);
    boomT = 0;
    flash = reduceMotion ? 0.35 : 1;
    veil = 0;
    for (const e of enemies) disposeObject(e.mesh);
    for (const shot of projectiles) disposeObject(shot.mesh);
    for (const tp of torpedoes) disposeObject(tp.mesh);
    torpedoes.length = 0;
    torpedoCd = 0;
    for (const d of drops) disposeObject(d.mesh);
    enemies.length = 0;
    projectiles.length = 0;
    drops.length = 0;
    for (const h of hostiles) disposeObject(h.mesh);
    hostiles.length = 0;
    for (const c of coins) disposeObject(c.mesh);
    coins.length = 0;
    clearTeleGhost();
    clearShield();
    if (cross) cross.visible = false;
    for (const cannon of cannons) cannon.visible = false;
    for (const t of turrets) t.mesh.visible = false;
    if (ghost) ghost.visible = false;
    state.shop = false;
    place = null;
    const scene = hooks.getScene();
    for (let i = 0; i < 56; i += 1) {
      const hot = i % 4;
      const mesh = new THREE.Mesh(
        new THREE.TetrahedronGeometry(0.05 + Math.random() * 0.12, 0),
        new THREE.MeshStandardMaterial({
          color: hot === 0 ? 0xfff6d8 : hot === 1 ? 0xff5a1f : hot === 2 ? 0xffb15a : 0x163a66,
          emissive: hot === 3 ? 0x0b1c33 : 0xff6a22,
          emissiveIntensity: hot === 3 ? 0.2 : 1.6,
          roughness: 0.4,
          metalness: 0.18,
          transparent: true,
        }),
      );
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.55).normalize();
      mesh.position.copy(dir).multiplyScalar(0.12 + Math.random() * 0.4);
      scene.add(mesh);
      shards.push({
        mesh,
        vel: dir.clone().multiplyScalar(1.15 + Math.random() * 2.9),
        spin: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 5),
      });
    }
    boomRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.42, 80),
      new THREE.MeshBasicMaterial({
        color: 0xfff6e8,
        transparent: true,
        opacity: 1,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    boomRing.renderOrder = 12;
    scene.add(boomRing);
    boomCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthTest: false }),
    );
    boomCore.renderOrder = 13;
    scene.add(boomCore);
    burst(new THREE.Vector3(0, 0, 0), 0xfff1d2, 18);
  }

  function updateBoom(dt: number, cam: THREE.PerspectiveCamera) {
    boomT += dt;
    flash = boomT < 0.18 ? 1 : Math.max(0, 1 - (boomT - 0.18) / 0.62);
    veil = boomT > 1.35 ? Math.min(0.78, (boomT - 1.35) / 0.5) : 0;
    cam.position.set(0, 0, viewZ(cam));
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
    placeMoon(performance.now() * 0.00035, dt);
    for (const shard of shards) {
      shard.mesh.position.addScaledVector(shard.vel, dt);
      shard.mesh.rotation.x += shard.spin.x * dt;
      shard.mesh.rotation.y += shard.spin.y * dt;
      shard.vel.multiplyScalar(0.988);
      const mat = shard.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.max(0, 1 - Math.max(0, boomT - 0.35) / 1.35);
    }
    if (boomRing) {
      const k = Math.min(1, boomT / 1.2);
      boomRing.scale.setScalar(1 + k * 22);
      (boomRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.95 * (1 - k));
    }
    if (boomCore) {
      const k = Math.min(1, boomT / 0.48);
      boomCore.scale.setScalar(1 + k * 8);
      (boomCore.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k);
    }
    tickParticles(dt);
    if (boomT >= 1.9) exit("boom");
  }

  function placeMoon(spin: number, dt: number) {
    const pivot = hooks.getMoonPivot();
    const moon = hooks.getMoon();
    pivot.position.set(Math.cos(spin) * MOON_ORBIT, Math.sin(spin) * MOON_ORBIT, 0);
    pivot.quaternion.identity();
    pivot.scale.set(1, 1, 1);
    moon.position.set(0, 0, 0);
    moon.rotation.y += dt * 0.25;
  }

  function lunarShockwave() {
    if (state.lunarEnergy < 100 || phase !== "play" || paused) return false;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.38, 64),
      new THREE.MeshBasicMaterial({
        color: 0xfff3c4,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    hooks.getScene().add(ring);
    const started = performance.now();
    const grow = () => {
      const k = (performance.now() - started) / 700;
      const s = 1 + k * 28;
      ring.scale.setScalar(s);
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 - k);
      if (k < 1) requestAnimationFrame(grow);
      else {
        hooks.getScene().remove(ring);
        ring.geometry.dispose();
        (ring.material as THREE.Material).dispose();
      }
    };
    grow();
    for (let i = enemies.length - 1; i >= 0; i -= 1) {
      const e = enemies[i];
      if (e.boss) {
        burst(e.mesh.position, 0x9ecbff, 6);
        continue;
      }
      killEnemy(i);
    }
    for (let i = hostiles.length - 1; i >= 0; i -= 1) {
      burst(hostiles[i].mesh.position, 0xffe29a, 4);
      disposeObject(hostiles[i].mesh);
      hostiles.splice(i, 1);
    }
    state.lunarEnergy = 0;
    arcProgress = -1;
    return true;
  }

  function gain(exp: number, energy: number) {
    state.exp += exp;
    state.score += exp;
    state.lunarEnergy = Math.min(100, state.lunarEnergy + energy);
  }

  function update(dt: number) {
    if (phase === "idle") return;
    const cam = hooks.getCamera() as THREE.PerspectiveCamera;
    const controls = hooks.getControls();
    controls.enabled = false;
    controls.autoRotate = false;

    if (phase === "enter" || phase === "exit") {
      camT += dt;
      const k = Math.min(1, camT / 1);
      const e = k * k * (3 - 2 * k);
      if (phase === "enter") camTo.set(0, 0, viewZ(cam));
      if (phase === "exit") {
        flash = Math.max(0, flash - dt * 2.4);
        veil = Math.max(0, veil - dt * 0.72);
        hooks.getEarth().rotation.y = exitEarthFrom + (savedEarthRot - exitEarthFrom) * e;
      }
      cam.position.lerpVectors(camFrom, camTo, e);
      controls.target.lerpVectors(targetFrom, targetTo, e);
      cam.up.set(0, 1, 0);
      cam.lookAt(controls.target);
      if (phase === "enter") {
        placeMoon(performance.now() * 0.00035, dt);
        syncCannons();
        updateMoonRing();
      }
      if (k >= 1) {
        if (phase === "enter") phase = "play";
        else {
          cam.position.copy(savedCam);
          hooks.getEarth().rotation.y = savedEarthRot;
          controls.target.copy(savedTarget);
          controls.enabled = true;
          phase = "idle";
          state.active = false;
          if (pendingFinale) {
            finale = {
              score: Math.floor(state.score),
              wave: state.wave,
              highscore: state.highscore,
              lastScore: previousRun ? previousRun.score : null,
              lastWave: previousRun ? previousRun.wave : null,
            };
            pendingFinale = false;
          } else finale = null;
          flash = 0;
          veil = 0;
          hooks.onExit();
        }
      }
      return;
    }

    if (phase === "boom") {
      updateBoom(dt, cam);
      return;
    }

    const goal = Math.max(zoomGoal, bossZoomMin());
    zoom += (goal - zoom) * (1 - Math.exp(-dt * 7));
    if (Math.abs(goal - zoom) < 1e-4) zoom = goal;
    if (reduceMotion || paused) hitShake = 0;
    cam.position.set((Math.random() - 0.5) * hitShake * 0.22, (Math.random() - 0.5) * hitShake * 0.22, viewZ(cam));
    hitShake = Math.max(0, hitShake - dt * 1.8);
    cam.up.set(0, 1, 0);
    controls.target.set(0, 0, 0);
    cam.lookAt(0, 0, 0);

    hooks.getEarth().rotation.y += dt * 0.12;
    placeMoon(performance.now() * 0.00035, dt);
    updateMoonRing();
    syncCannons();
    updateAimGfx();

    if (state.over) return;

    if (state.guide || paused) return;

    if (!sandbox) {
    if (state.freezeLeft > 0 && !state.shop) {
      state.freezeLeft = Math.max(0, state.freezeLeft - dt);
    } else if (!state.shop && state.freezeLeft <= 0 && !bossSpawned) {
      const trashAlive = enemies.some((e) => !e.boss && !e.treasure);
      if (treasureAt >= 0 && trashSpawned >= treasureAt) {
        treasureAt = -1;
        spawnTreasure();
      }
      spawnTimer += dt;
      if (trashSpawned < trashQuota) {
        const every = Math.max(0.28, 0.78 - state.wave * 0.04);
        if (spawnTimer > every) {
          spawnTimer = 0;
          spawnEnemy(false);
          trashSpawned += 1;
          if (state.wave > 4 && trashSpawned < trashQuota && Math.random() < 0.22) {
            spawnEnemy(false);
            trashSpawned += 1;
          }
        }
      } else if (!trashAlive && spawnTimer > 0.35 && bossWarn <= 0) {
        bossWarn = BOSS_WARN;
        bossWarnAngle = Math.random() * Math.PI * 2;
      }
    }
    if (bossWarn > 0 && !state.shop && state.freezeLeft <= 0) {
      bossWarn = Math.max(0, bossWarn - dt);
      if (bossWarn === 0) {
        spawnEnemy(true, bossWarnAngle);
        bossSpawned = true;
      }
    }

    const frozen = state.freezeLeft > 0;
    const moonPos = hooks.getMoonPivot().position;
    for (let i = enemies.length - 1; i >= 0; i -= 1) {
      const e = enemies[i];
      if (!frozen) {
        if (e.slow > 0) e.slow = Math.max(0, e.slow - dt);
        const pace = e.speed * (e.slow > 0 ? 0.36 : 1);
        if (e.boss) {
          const mat = e.mesh.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 0.65 + Math.sin(performance.now() * 0.008) * 0.35;
          if (!e.bt) {
            const halo = e.mesh.children[0];
            if (halo) halo.rotation.z += dt * 2.4;
            const ring = e.mesh.children[1];
            if (ring) ring.rotation.z -= dt * 1.5;
          }
          const pos = e.mesh.position;
          const dist = Math.max(0.001, pos.length());
          const hold = bossHold(e.radius);
          if (e.entering > 0) {
            if (onScreen(pos, e.radius)) e.entering = 0;
            else pos.addScaledVector(tmpA.copy(pos).negate().normalize(), Math.max(0.9, pace * 2.2) * dt);
          }
          const diving = e.entering <= 0 && e.hp <= e.maxHp * 0.25;
          if (e.tele > 0) {
            e.tele = Math.max(0, e.tele - dt);
            const j = 0.07;
            e.mesh.position.x += (Math.random() - 0.5) * j;
            e.mesh.position.y += (Math.random() - 0.5) * j;
            e.mesh.visible = Math.random() > 0.3;
            e.mesh.scale.set(1 + (Math.random() - 0.5) * 0.5, 1 + (Math.random() - 0.5) * 0.5, 1);
            syncTeleGhost(e);
            if (e.tele === 0) {
              const h = bossHold(e.radius);
              burst(e.mesh.position, 0x5dff9a, 18);
              e.mesh.position.set(Math.cos(e.teleAngle) * h, Math.sin(e.teleAngle) * h, 0);
              e.mesh.visible = true;
              e.mesh.scale.set(1, 1, 1);
              burst(e.mesh.position, 0x5dff9a, 18);
              clearTeleGhost();
            }
          } else if (e.entering > 0) {
            /* entra nello schermo prima di tutto il resto */
          } else if (e.bt?.hold) {
            /* test: fermo */
          } else if (diving) {
            pos.addScaledVector(tmpA.copy(pos).negate().normalize(), Math.min(0.62, pace + 0.18) * dt);
          } else if (e.bt && (e.bt.kind === "madre" || e.bt.phase === 2)) {
            moveBoss(e, dt);
          } else if (dist < hold) {
            pos.addScaledVector(tmpA.copy(pos).normalize(), 0.7 * dt);
          } else {
            const tang = tmpA.set(-pos.y, pos.x, 0).normalize();
            pos.addScaledVector(tang, e.strafe * 0.38 * dt);
            // Avvicinamento alla quota d'attesa uguale su lato lungo e lato corto dello schermo.
            if (dist > hold + 0.4) pos.addScaledVector(tmpA.copy(pos).negate().normalize(), Math.min(dist - hold, Math.max(0.6, pace * 1.6)) * dt);
          }
          if (!e.bt && state.wave >= 3 && e.entering <= 0) {
            e.shotT -= dt;
            if (e.shotT <= 0) {
              const bb = BALANCE.boss;
              const w = Math.min(state.wave, bb.fireCapWave);
              const n = Math.min(bb.shotsCap, 1 + Math.floor((w - 3) / 2));
              e.shotT = Math.max(0.82, 2.05 - w * 0.05);
              for (let s = 0; s < n; s += 1) spawnHostile(e.mesh.position, e.radius);
            }
          }
        } else if (e.treasure && e.vel) {
          e.mesh.position.addScaledVector(e.vel, (pace / e.speed) * dt);
          const ring = e.mesh.children[0];
          if (ring) ring.rotation.x += dt * 2;
          const vis = onScreen(e.mesh.position, 0);
          if (vis) e.seen = true;
          if (vis) {
            e.shotT -= dt;
            if (e.shotT <= 0) {
              e.shotT = BALANCE.treasure.shotEvery;
              spawnHostile(e.mesh.position, e.radius);
            }
          }
          if (e.seen && !vis) {
            disposeObject(e.mesh);
            enemies.splice(i, 1);
            continue;
          }
        } else {
          e.mesh.position.addScaledVector(tmpA.copy(e.mesh.position).negate().normalize(), pace * dt);
        }
        e.mesh.rotation.z += dt * (e.boss ? 0.8 : 2.2);
      }
      const moonHit = e.radius + 0.32;
      if (e.boss) e.modeT = Math.max(0, e.modeT - dt);
      if (!e.treasure && e.mesh.position.distanceTo(moonPos) < moonHit && targetable(e)) {
        burst(e.mesh.position, 0x9ecbff, e.boss ? 16 : 12);
        if (!e.boss) {
          killEnemy(i);
          continue;
        }
        if (e.modeT <= 0) {
          e.modeT = 1.2;
          e.hp -= e.maxHp * 0.12;
          if (isDead(e)) {
            killEnemy(i);
            continue;
          }
        }
      }
      if (frozen || e.tele > 0) continue;
      if (e.mesh.position.length() < 1.02 + e.radius) {
        const dmg = e.boss ? 12 + state.wave * 2 : (6 + state.wave) * (e.small ? 0.5 : 1);
        const pos = e.mesh.position.clone();
        if (e.boss) {
          const away = Math.atan2(pos.y, pos.x) + Math.PI;
          const jit = (BALANCE.boss.teleportJitterDeg * Math.PI) / 180;
          e.hp = Math.max(1, e.hp);
          e.tele = BALANCE.boss.teleportTelegraph;
          e.teleAngle = away + (Math.random() * 2 - 1) * jit;
          e.mesh.position.copy(pos.clone().normalize().multiplyScalar(1.08 + e.radius));
          burst(pos, 0xff8a1e, 14);
          hurtEarth(dmg, pos);
          if (phase !== "play") return;
          continue;
        }
        disposeObject(e.mesh);
        enemies.splice(i, 1);
        hurtEarth(dmg, pos);
        if (phase !== "play") return;
      }
    }
    if (!frozen) {
      for (let i = hostiles.length - 1; i >= 0; i -= 1) {
        const h = hostiles[i];
        h.mesh.position.addScaledVector(h.vel, dt);
        h.mesh.rotation.z += dt * 4;
        if (h.mesh.position.length() < 1.16) {
          const pos = h.mesh.position.clone();
          disposeObject(h.mesh);
          hostiles.splice(i, 1);
          hurtEarth(4 + state.wave * 0.45, pos);
          if (phase !== "play") return;
        }
      }
    }
    if (!frozen) {
      for (let i = drops.length - 1; i >= 0; i -= 1) {
        const d = drops[i];
        const dir = tmpB.copy(d.mesh.position).negate();
        const len = dir.length();
        d.mesh.scale.setScalar(1 + Math.sin(performance.now() * 0.008 + i) * 0.18);
        if (len < 1.35) {
          if (d.kind === "shield") {
            state.shield = 3;
            syncShield();
          } else if (d.kind === "freeze") {
            state.freezeLeft = Math.max(state.freezeLeft, 4.2);
          } else {
            state.earthHP = Math.min(maxHP(), state.earthHP + 22);
          }
          const color = d.kind === "repair" ? 0x3ee0a0 : d.kind === "freeze" ? 0xd7f4ff : 0x8ee7ff;
          burst(d.mesh.position, color, 8);
          disposeObject(d.mesh);
          drops.splice(i, 1);
          continue;
        }
        dir.multiplyScalar(1 / len);
        d.mesh.position.addScaledVector(dir, 0.72 * dt);
        d.mesh.rotation.z += dt * 2.4;
      }
    }

    if (!frozen && !state.shop) tickCoins(dt);
    fireCooldown -= dt;
    torpedoCd = Math.max(0, torpedoCd - dt);
    for (const t of turrets) {
      t.cd = Math.max(0, t.cd - dt);
      t.burstT = Math.max(0, t.burstT - dt);
    }
    const threats = enemies.length > 0 || hostiles.length > 0;
    if (!state.shop && threats) {
      // Il ritardo si somma invece di essere riassegnato: a 60 fps il Mitra non perde più colpi.
      const cd = gunStats(state.mainGun).cooldown;
      for (let n = 0; fireCooldown <= 0 && n < 4; n += 1) {
        fireMainOnce();
        fireCooldown += cd;
      }
      if (fireCooldown <= 0) fireCooldown = cd;
    } else if (fireCooldown < 0) fireCooldown = 0;
    // Gelo: i nemici sono fermi, ma torrette, missili e scudo continuano a lavorare.
    if (!state.shop && threats) fireAuto();
    }

    // v24: punto debole, scudi, laser e pioggia dei boss (anche nella sandbox dei test, dove i boss stanno fermi).
    if (!state.shop && state.freezeLeft <= 0) {
      tickBosses(dt);
      if (phase !== "play") return;
    }

    tickTorpedoes(dt);
    for (let i = projectiles.length - 1; i >= 0; i -= 1) {
      const p = projectiles[i];
      const homing = p.kind === "rada" || p.kind === "ricerca" || p.kind === "termobarica";
      if (homing && enemies.length) {
        let best: Enemy | null = null;
        let bestD = Infinity;
        for (const e of enemies) {
          if (!targetable(e)) continue;
          const d = e.mesh.position.distanceToSquared(p.mesh.position);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        const desired = best ? tmpA.copy(best.mesh.position).sub(p.mesh.position) : tmpA.set(0, 0, 0);
        desired.z = 0;
        if (best && desired.lengthSq() > 1e-6) {
          const speed = p.kind === "ricerca" ? 6.4 : p.kind === "rada" ? 3.8 : 2.7;
          const turn = p.kind === "ricerca" ? 7.2 : p.kind === "rada" ? 4.2 : 1.6;
          desired.normalize().multiplyScalar(speed);
          p.vel.lerp(desired, 1 - Math.exp(-dt * turn));
        }
      }
      p.prev.copy(p.mesh.position);
      p.mesh.position.addScaledVector(p.vel, dt);
      p.traveled += p.vel.length() * dt;
      p.life -= dt;
      const ranged = p.traveled >= p.range;
      let spent = p.life <= 0 || ranged;
      // Collisioni sul segmento: si prende il bersaglio più vicino, non il primo in lista.
      // Senza pierce il colpo si ferma lì; con pierce ogni nemico viene danneggiato al massimo una volta.
      let bounced = false;
      if (!spent && !p.dud) {
        const cand: { t: number; d2: number; enemy?: Enemy; hostile?: Hostile }[] = [];
        for (const h of hostiles) {
          const hit = segClosest(p.prev, p.mesh.position, h.mesh.position);
          if (hit.d2 <= 0.09) cand.push({ t: hit.t, d2: hit.d2, hostile: h });
        }
        for (const e of enemies) {
          // Anche un boss ancora in ingresso ferma il colpo (senza danno): niente proiettili che lo attraversano.
          if (p.hits.has(e.id) || !inView(e)) continue;
          const reach = visualRadius(e) + shotPad(p.kind);
          const hit = segClosest(p.prev, p.mesh.position, e.mesh.position);
          if (hit.d2 <= reach * reach) cand.push({ t: hit.t, d2: hit.d2, enemy: e });
        }
        cand.sort((a, b) => a.t - b.t);
        for (const c of cand) {
          const atX = p.prev.x + (p.mesh.position.x - p.prev.x) * c.t;
          const atY = p.prev.y + (p.mesh.position.y - p.prev.y) * c.t;
          const at = tmpB.set(atX, atY, p.mesh.position.z);
          if (c.hostile) {
            const h = c.hostile;
            const hi = hostiles.indexOf(h);
            if (hi < 0) continue;
            h.hp -= p.kind === "bolt" || p.kind === "bomb" ? 1 : 2;
            burst(at, 0xffb199, 4);
            if (h.hp <= 0) {
              disposeObject(h.mesh);
              hostiles.splice(hi, 1);
              gain(3, 1);
            }
            if (p.pierce > 1) p.pierce -= 1;
            else {
              p.mesh.position.copy(at);
              spent = true;
              break;
            }
            continue;
          }
          const e = c.enemy;
          if (!e || p.hits.has(e.id) || enemies.indexOf(e) < 0) continue;
          if (!targetable(e)) {
            // Boss non ancora colpibile: il colpo si spegne sullo scafo, senza danno né esplosione.
            burst(at, 0x9aa4b2, 3);
            p.mesh.position.copy(at);
            p.blast = 0;
            p.blastDmg = 0;
            p.kind = "msingle";
            spent = true;
            break;
          }
          if (e.bt) {
            // Scudo del Satellite Madre: il colpo rimbalza, niente danno.
            if (bossImpact(e, p, at, Math.sqrt(c.d2))) {
              bounced = true;
              break;
            }
          } else e.hp -= p.damage;
          p.hits.add(e.id);
          p.direct = p.damage > 0 ? e : null;
          burst(at, p.color, Math.min(14, 3 + Math.round(p.damage * 3)));
          if (p.mod) {
            // Modalità della torretta: rallenta il nemico colpito, scheggia ad area sui colpi senza esplosione propria.
            if (p.mod.slowFor > 0 && !e.bt) e.slow = Math.max(e.slow, p.mod.slowFor);
            if (p.mod.splash > 0 && p.blast <= 0) areaBlast(at.clone(), p.mod.splash, p.damage * p.mod.splashFrac, p.color, e);
          }
          const ji = enemies.indexOf(e);
          if (ji >= 0 && isDead(e)) killEnemy(ji);
          if (p.pierce > 1) p.pierce -= 1;
          else {
            p.mesh.position.copy(at);
            spent = true;
            break;
          }
        }
      }
      if (!spent || bounced) continue;
      const pos = p.mesh.position.clone();
      if (p.kind === "grappolo") {
        const n = BALANCE.missiles.grappolo.bomblets;
        for (let k = 0; k < n; k += 1) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.6;
          const off = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(0.35 + Math.random() * 0.55);
          areaBlast(pos.clone().add(off), p.blast, p.blastDmg, 0xffe29a);
        }
      } else if (p.kind === "bomb") areaBlast(pos, p.blast, p.blastDmg, 0xff7a3a);
      else if (p.kind === "ricerca") areaBlast(pos, p.blast, p.blastDmg, 0xffc14d, p.direct);
      else if (p.kind === "termobarica") {
        areaBlast(pos, p.blast, p.blastDmg, 0xff5a2a);
        hitShake = Math.min(0.6, hitShake + 0.35);
      } else if (p.kind === "rada") applySlow(pos, p.blast, p.blastDmg);
      if (p.mod && p.mod.slowFor > 0 && p.blast > 0 && p.kind !== "rada") slowArea(pos, Math.max(p.blast, p.mod.slowRadius), p.mod.slowFor);
      else if (p.kind === "msingle") burst(pos, 0xffd27a, 4);
      disposeObject(p.mesh);
      projectiles.splice(i, 1);
    }

    tickParticles(dt);
    tickFx(dt);
  }

  function readPointer(e: PointerEvent | TouchEvent) {
    const canvas = (e.target as HTMLElement | null)?.closest?.("canvas") || document.querySelector("canvas");
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    canvasH = rect.height || canvasH;
    const clientX = "touches" in e ? e.touches[0]?.clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0]?.clientY : e.clientY;
    if (clientX == null || clientY == null) return false;
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, hooks.getCamera());
    return true;
  }

  /** Torretta sotto il punto toccato (raggio in pixel di BALANCE.turretModes.pickPx, convertito in unità di scena). */
  function pickTurret(at: THREE.Vector3) {
    if (phase !== "play" || state.guide || state.over || !turrets.length) return false;
    const pxPerUnit = canvasH / (2 * viewHalf().h);
    const reach = BALANCE.turretModes.pickPx / Math.max(1, pxPerUnit);
    let best: Turret | null = null;
    let bestD = reach;
    for (const t of turrets) {
      const d = Math.hypot(Math.cos(t.angle) * RIM - at.x, Math.sin(t.angle) * RIM - at.y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    if (!best) return false;
    openPanel(best);
    return true;
  }

  function openPanel(t: Turret) {
    selTurret = t;
    // In partita il pannello ferma il gioco; nello shop il gioco è già fermo.
    if (phase === "play" && !state.shop && !state.guide && !paused) {
      paused = true;
      panelPaused = true;
    }
    syncSelRing();
  }

  function closePanel() {
    selTurret = null;
    if (panelPaused) {
      paused = false;
      panelPaused = false;
    }
    syncSelRing();
  }

  /** Pannello della torretta scelta: una card per modalità, con prezzo, effetto e stato. */
  function turretPanel() {
    const t = selTurret;
    if (!t || turrets.indexOf(t) < 0) return null;
    const M = BALANCE.turretModes;
    const pct = (n: number) => `${Math.round(n * 100)}%`;
    /** «al 75%», «all'80%»: elisione davanti a 8 (otto), 11 (undici) e 1 (uno). */
    const alPct = (n: number) => {
      const m = Math.round(n * 100);
      const elide = m === 1 || m === 8 || m === 11 || (m >= 80 && m <= 89);
      return `${elide ? "all'" : "al "}${pct(n)}`;
    };
    const info: Record<TurretModeId, { copy: string; stat: string }> = {
      raffica: { copy: `Spara ${M.raffica.shots} colpi di fila, ciascuno ${alPct(M.raffica.damage)} del danno, poi ricarica il doppio.`, stat: `Intervallo ×${fmt(M.raffica.cooldown)}` },
      perforante: { copy: `Il colpo attraversa fino a ${M.perforante.pierce} nemici in fila, ${alPct(M.perforante.damage)} del danno.`, stat: "Solo cannone" },
      rallentante: { copy: `I nemici colpiti vanno a passo ridotto per ${fmt(M.rallentante.slowFor)} s; danno ${alPct(M.rallentante.damage)}.`, stat: "I boss non rallentano" },
      esplosiva: { copy: `Il colpo scoppia: ${pct(M.esplosiva.splashFrac)} del danno ai nemici vicini (raggio ${fmt(M.esplosiva.splash)}); le esplosioni già ad area crescono del ${Math.round((M.esplosiva.blastMult - 1) * 100)}%.`, stat: `Danno colpo ${pct(M.esplosiva.damage)}` },
    };
    const cards: ShopCard[] = modesFor(t.kind).map((id) => {
      const price = modePrice(id, t.mode);
      const inUse = t.mode === id;
      return {
        key: `mode-${id}`,
        name: MODE_NAME[id],
        icon: `mode-${id}`,
        copy: info[id].copy,
        stat: info[id].stat,
        level: null,
        max: 0,
        selected: inUse,
        main: inUse
          ? { id: `tmode-${id}`, label: "In uso", cost: null, disabled: true }
          : { id: `tmode-${id}`, label: t.mode ? "Cambia" : "Compra", cost: price, disabled: price == null || state.exp < price },
        side: null,
      };
    });
    // Dati della torretta (con la modalità di fuoco in uso), dai valori di BALANCE.
    const cal = turretDamage();
    const ms = modeSpec(t.mode);
    const cfgT = BALANCE.turrets;
    const baseDmg = t.kind === "cannon" ? cfgT.cannon.damage : t.kind === "mortar" ? cfgT.mortar.damage : BALANCE.missiles[state.missile].damage;
    const baseCd = t.kind === "cannon" ? cfgT.cannon.cooldown * turretRate() : t.kind === "mortar" ? cfgT.mortar.cooldown * turretRate() : warheadCooldown(state.missile);
    const stats = [
      { k: "Danno", v: fmt(baseDmg * cal * ms.damage) },
      { k: "Cadenza", v: `${fmt(ms.shots / (baseCd * ms.cooldown))}/s` },
      { k: "Gittata", v: fmt(turretRange(t.kind)) },
      { k: "Cono", v: `±${Math.round((turretCone(t.kind) * 180) / Math.PI)}°` },
    ];
    const targets = TARGET_IDS.map((id) => ({ id, name: TARGET_NAME[id], hint: TARGET_HINT[id], selected: t.target === id }));
    return {
      index: turrets.indexOf(t),
      total: turrets.length,
      stats,
      targets,
      target: t.target,
      kind: t.kind,
      name: TURRET_NAME[t.kind],
      mode: t.mode,
      modeName: t.mode ? MODE_NAME[t.mode] : null,
      note: t.mode ? `Una sola modalità per torretta: cambiarla costa il ${pct(M.swapFactor)} del prezzo.` : "Una sola modalità per torretta. Vale solo per questa torretta.",
      cards,
    };
  }

  /** Dove sta sullo schermo (px, finestra) la torretta da piazzare: serve a ancorarle accanto Conferma e Annulla. */
  function placeAnchor() {
    if (!place || phase !== "play" || typeof document === "undefined") return null;
    const canvas = document.querySelector("canvas");
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const v = new THREE.Vector3(Math.cos(place.angle) * RIM, Math.sin(place.angle) * RIM, 0.08).project(hooks.getCamera());
    return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height };
  }

  function onPointer(e: PointerEvent | TouchEvent) {
    if (phase !== "play" || state.over || paused) return;
    if (!readPointer(e)) return;
    if (!raycaster.ray.intersectPlane(plane, hit)) return;
    const down = e.type === "pointerdown" || e.type === "touchstart";
    if (down) audio();
    // v27: un tocco o un clic su una torretta già piazzata apre il suo pannello delle modalità.
    if (down && !place && pickTurret(hit)) return;
    if (down && !state.shop && !place && collectAt(hit)) return;
    if (hit.length() < 0.45) return;
    const a = Math.atan2(hit.y, hit.x);
    if (place) {
      const ptype = "pointerType" in e ? (e as PointerEvent).pointerType : "touch";
      const touch = ptype !== "mouse";
      placeTouch = touch;
      const dragging = "buttons" in e && ((e as PointerEvent).buttons & 1) === 1;
      // Mouse: il fantasma segue il cursore solo finché non si clicca; dopo il clic resta fermo e un nuovo clic lo sposta.
      // Tocco: segue il dito mentre lo si trascina e resta dove lo si lascia.
      if (down || touch || dragging || !place.locked) {
        place.angle = a;
        placeMsg = tooClose(a) ? "Troppo vicina" : placeCone;
        if (down || touch) place.locked = true;
        syncGhost();
      }
      return;
    }
    if (state.shop) return;
    aimAngle = a;
    const dist = THREE.MathUtils.clamp(hit.length(), RIM + 0.55, Math.max(8.2, horizon()));
    aimPoint.set(Math.cos(aimAngle) * dist, Math.sin(aimAngle) * dist, 0);
  }

  function onPointerUp(e: PointerEvent) {
    if (phase !== "play" || state.lunarEnergy < 100) return;
    if (!readPointer(e)) return;
    const moon = hooks.getMoon();
    const hits = raycaster.intersectObject(moon, true);
    if (hits.length) lunarShockwave();
  }

  function enter() {
    if (phase !== "idle") return;
    phase = "enter";
    state.active = true;
    state.earthHP = BALANCE.life.baseMax;
    state.exp = 0;
    state.score = 0;
    state.lunarEnergy = 0;
    state.wave = 1;
    freshArcade();
    armWave();
    state.over = false;
    runPersisted = false;
    paused = false;
    finale = null;
    pendingFinale = false;
    flash = 0;
    veil = 0;
    zoom = 0.3;
    zoomGoal = 0.3;
    spawnTimer = 0.4;
    fireCooldown = 0.2;
    hitShake = 0;
    aimAngle = Math.PI / 2;
    aimPoint.set(0, 4.2, 0);
    const cam = hooks.getCamera();
    const controls = hooks.getControls();
    savedCam.copy(cam.position);
    savedTarget.copy(controls.target);
    savedEarthRot = hooks.getEarth().rotation.y;
    camFrom.copy(cam.position);
    camTo.set(0, 0, viewZ(cam as THREE.PerspectiveCamera));
    targetFrom.copy(controls.target);
    targetTo.set(0, 0, 0);
    camT = 0;
    controls.enabled = false;
    controls.autoRotate = false;
    hooks.hideSim();
    ensureMoonRing();
    ensureAimGfx();
    syncCannons();
  }

  function exit(kind: "user" | "boom" = "user") {
    if (phase === "idle" || phase === "exit") return;
    pendingFinale = kind === "boom";
    paused = false;
    if (kind === "boom") savedRun = null;
    clearBoom();
    clearActors();
    persistRun(kind === "boom");
    const cam = hooks.getCamera();
    const controls = hooks.getControls();
    camFrom.copy(cam.position);
    camTo.copy(savedCam);
    targetFrom.copy(controls.target);
    targetTo.copy(savedTarget);
    // Rientro sul giro più corto: la texture torna dove stanno confini e capitali.
    const spin = hooks.getEarth().rotation.y - savedEarthRot;
    exitEarthFrom = savedEarthRot + Math.atan2(Math.sin(spin), Math.cos(spin));
    hooks.getEarth().rotation.y = exitEarthFrom;
    camT = 0;
    phase = "exit";
    hooks.restoreSim();
  }

  /** Mette in pausa il combattimento (pulsante Pausa, scheda in background). */
  function pause() {
    if (phase !== "play" || state.over || state.guide || state.shop || paused) return false;
    paused = true;
    return true;
  }

  /** Paga un upgrade a livelli e restituisce il nuovo livello, o null se non si può. */
  function payLevel(base: number, level: number) {
    const cost = levelCost(base, level);
    if (cost == null || state.exp < cost) return null;
    state.exp -= cost;
    return level + 1;
  }

  function buyUpgrade(type: string) {
    const done = buyInner(type);
    if (done && state.shop && state.shopKind === "wave" && type !== "shop-next") saveRun();
    return done;
  }

  function buyInner(type: string) {
    if (phase === "idle" || phase === "exit" || phase === "boom" || state.over) return false;
    if (type === "guide-ok") {
      if (savedRun) dropRun();
      state.guide = false;
      return true;
    }
    if (type === "resume") {
      if (!state.guide || !savedRun) return false;
      resumeRun(savedRun);
      return true;
    }
    // Lo shop ripreso funziona già durante l'ingresso della camera: un tocco su Continua non va perso sui dispositivi lenti.
    if (phase !== "play" && phase !== "enter") return false;
    if (type === "pause") return pause();
    if (type === "torpedo") return launchTorpedo();
    if (type === "unpause") {
      if (!paused) return false;
      paused = false;
      return true;
    }
    if (type === "mute-toggle") {
      muted = !muted;
      return true;
    }
    if (type === "open-guide") {
      paused = false;
      state.guide = true;
      return true;
    }
    // v27: pannello delle modalità della torretta (funziona anche con il gioco fermo dal pannello stesso).
    if (type === "tpanel-close") {
      if (!selTurret) return false;
      closePanel();
      return true;
    }
    if (type.startsWith("tsel-")) {
      const t = turrets[Number(type.slice(5))];
      if (!t || place || paused) return false;
      openPanel(t);
      return true;
    }
    if (type.startsWith("ttarget-")) {
      const id = type.slice(8);
      const t = selTurret;
      if (!t || turrets.indexOf(t) < 0 || !isTargetId(id)) return false;
      t.target = id;
      return true;
    }
    if (type.startsWith("tmode-")) {
      const id = type.slice(6);
      const t = selTurret;
      if (!t || turrets.indexOf(t) < 0 || !canUseMode(t.kind, id)) return false;
      const price = modePrice(id, t.mode);
      if (price == null || state.exp < price) return false;
      state.exp -= price;
      setTurretMode(t, id);
      burst(new THREE.Vector3(Math.cos(t.angle) * (RIM + 0.15), Math.sin(t.angle) * (RIM + 0.15), 0.1), BALANCE.turretModes[id].color, 10);
      return true;
    }
    if (paused) return false;
    if (state.shop && state.shopKind === "wave" && type === "life-heal") {
      const price = healPrice();
      if (state.healBought >= BALANCE.life.heal.maxBuys || state.earthHP >= maxHP() - 0.5 || state.exp < price) return false;
      state.exp -= price;
      state.healBought += 1;
      state.earthHP = Math.min(maxHP(), state.earthHP + BALANCE.life.heal.amount);
      burst(new THREE.Vector3(0, 0, 0), 0x3ee0a0, 14);
      return true;
    }
    if (state.shop && state.shopKind === "wave" && type === "up-hull") {
      const price = hullPrice();
      if (price == null || state.exp < price) return false;
      state.exp -= price;
      state.hullLevel += 1;
      state.earthHP = Math.min(maxHP(), state.earthHP + BALANCE.life.hull.perLevel);
      burst(new THREE.Vector3(0, 0, 0), 0x8ee7ff, 14);
      return true;
    }
    if (type === "freeze-shop") {
      if (state.guide || state.shop || state.freezeLeft <= 0) return false;
      state.shop = true;
      state.shopKind = "freeze";
      return true;
    }
    if (type === "shop-close") {
      if (!state.shop || state.shopKind !== "freeze") return false;
      state.shop = false;
      state.shopKind = null;
      place = null;
      placeMsg = "";
      clearGhost();
      return true;
    }
    if (type === "shop-next") {
      if (!state.shop || place || state.shopKind === "freeze") return false;
      state.shop = false;
      state.shopKind = null;
      placeMsg = "";
      clearGhost();
      state.wave += 1;
      armWave();
      return true;
    }
    if (type === "place-no") {
      place = null;
      placeMsg = "";
      clearGhost();
      return true;
    }
    if (type === "place-ok") {
      if (!place || !state.shop || !place.locked) return false;
      if (turrets.length >= BALANCE.turrets.max) {
        placeMsg = "Massimo raggiunto";
        return false;
      }
      if (tooClose(place.angle)) {
        placeMsg = "Troppo vicina";
        return false;
      }
      const cost = turretCost(place.kind);
      if (state.exp < cost) return false;
      state.exp -= cost;
      addTurret(place.kind, place.angle);
      place = null;
      placeMsg = "";
      clearGhost();
      return true;
    }
    if (type.startsWith("gun-")) {
      const id = type.slice(4) as MainGun;
      if (!(id in BALANCE.gun)) return false;
      if (state.gunLevels[id] > 0) {
        state.mainGun = id;
        fireCooldown = 0;
        return true;
      }
      if (!state.shop) return false;
      const next = payLevel(BALANCE.gun[id].base, 0);
      if (next == null) return false;
      state.gunLevels[id] = next;
      state.mainGun = id;
      fireCooldown = 0;
      return true;
    }
    if (!state.shop) return false;
    if (type.startsWith("up-gun-")) {
      const id = type.slice(7) as MainGun;
      if (!(id in BALANCE.gun) || state.gunLevels[id] <= 0) return false;
      const next = payLevel(BALANCE.gun[id].base, state.gunLevels[id]);
      if (next == null) return false;
      state.gunLevels[id] = next;
      return true;
    }
    if (type === "up-rate" || type === "up-cal" || type === "up-range") {
      const key = type === "up-rate" ? "turretRate" : type === "up-range" ? "turretRange" : "turretCalibre";
      const base = type === "up-rate" ? BALANCE.turretUpgrades.rate.base : type === "up-range" ? BALANCE.turretUpgrades.range.base : BALANCE.turretUpgrades.calibre.base;
      const next = payLevel(base, state[key]);
      if (next == null) return false;
      state[key] = next;
      if (type === "up-range") syncCannons();
      return true;
    }
    if (type === "up-reload" || type === "up-radius") {
      if (!turrets.some((t) => t.kind === "missile")) return false;
      const key = type === "up-reload" ? "missileReload" : "missileRadius";
      const base = type === "up-reload" ? BALANCE.missileUpgrades.reload.base : BALANCE.missileUpgrades.radius.base;
      const next = payLevel(base, state[key]);
      if (next == null) return false;
      state[key] = next;
      return true;
    }
    if (type === "arm-cannon" || type === "arm-missile" || type === "arm-mortar") {
      const kind = type.slice(4) as TurretKind;
      if (turrets.length >= BALANCE.turrets.max) return false;
      if (state.exp < turretCost(kind)) return false;
      place = { kind, angle: aimAngle, locked: false };
      const cone = kind === "cannon" ? `Cono ±${BALANCE.turrets.cannon.coneDeg}°, non ruota` : kind === "missile" ? `±${BALANCE.turrets.missile.coneDeg}° che oscilla su ±${BALANCE.turrets.missile.sweepDeg}°` : `Cono ±${BALANCE.turrets.mortar.coneDeg}°, gittata ${fmt(turretReach("mortar"))}`;
      placeCone = cone;
      placeMsg = tooClose(aimAngle) ? "Troppo vicina" : cone;
      syncGhost();
      return true;
    }
    if (type.startsWith("wh-")) {
      const id = type.slice(3) as MissileId;
      if (!(id in BALANCE.missiles) || !turrets.some((t) => t.kind === "missile")) return false;
      if (!state.ownedMissiles[id]) {
        const cost = BALANCE.missiles[id].cost;
        if (state.exp < cost) return false;
        state.exp -= cost;
        state.ownedMissiles[id] = true;
      }
      state.missile = id;
      return true;
    }
    return false;
  }

  /** Sonda per i test automatici (attiva solo con ?etdebug nell'indirizzo). */
  const debug = {
    probe: () => ({
      view: viewHalf(),
      zoom,
      zoomGoal,
      camZ: hooks.getCamera().position.z,
      bossWarn,
      coins: coins.length,
      hostiles: hostiles.length,
      enemies: enemies.map((e) => ({ id: e.id, treasure: e.treasure, tele: e.tele, teleAngle: e.teleAngle, boss: e.boss, entering: e.entering, hp: e.hp, maxHp: e.maxHp, x: e.mesh.position.x, y: e.mesh.position.y, radius: e.radius, visual: visualRadius(e), onScreen: onScreen(e.mesh.position, e.boss ? e.radius : 0), targetable: targetable(e) })),
      projectiles: projectiles.length,
      turrets: turrets.map((t) => ({ kind: t.kind, cd: t.cd })),
      cooldowns: Object.fromEntries(MISSILES.map((id) => [id, warheadCooldown(id)])),
      gun: gunStats(state.mainGun),
    }),
    addExp: (n: number) => {
      state.exp += n;
    },
    rollDrop: (boss: boolean) => rollDrop(boss),
    spawnTreasure: () => spawnTreasure(),
    killTreasure: () => {
      const i = enemies.findIndex((e) => e.treasure);
      if (i >= 0) killEnemy(i);
      return i >= 0;
    },
    coinValue: () => coinValue(),
    coinScreen: () => {
      const cam = hooks.getCamera();
      const canvas = document.querySelector("canvas");
      if (!canvas) return [];
      const r = canvas.getBoundingClientRect();
      return coins.map((c) => {
        const v = c.mesh.position.clone().project(cam);
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, left: c.life, value: c.value };
      });
    },
    bossHurt: (frac: number) => {
      const b = enemies.find((e) => e.boss);
      if (b) b.hp = b.maxHp * frac;
      return Boolean(b);
    },
    sandbox: (on: boolean) => {
      sandbox = on;
      if (!on) return;
      for (const e of enemies) disposeObject(e.mesh);
      for (const p of projectiles) disposeObject(p.mesh);
      for (const tp of torpedoes) disposeObject(tp.mesh);
      torpedoes.length = 0;
      for (const h of hostiles) disposeObject(h.mesh);
      enemies.length = 0;
      projectiles.length = 0;
      hostiles.length = 0;
      clearLaser();
      rainLeft = 0;
      clearFx();
      spawnTimer = 0;
      bossWarn = 0;
      trashSpawned = trashQuota;
      treasureAt = -1;
      fireCooldown = 99;
      state.freezeLeft = 0;
      state.shop = false;
      state.earthHP = maxHP();
    },
    spawnDummy: (opts: { x: number; y: number; radius?: number; hp?: number; boss?: boolean; treasure?: boolean; entering?: number }) => {
      const radius = opts.radius ?? 0.16;
      const boss = !!opts.boss;
      const treasure = !!opts.treasure;
      const mesh = boss
        ? new THREE.Mesh(
            new THREE.IcosahedronGeometry(radius, 0),
            new THREE.MeshStandardMaterial({ color: 0xff8a1e, emissive: 0x7a2c00, emissiveIntensity: 0.9, metalness: 0.25, roughness: 0.38 }),
          )
        : new THREE.Mesh(
            new THREE.OctahedronGeometry(radius, 0),
            treasure
              ? new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0x6a4a00, emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.3 })
              : trashMat,
          );
      if (boss) {
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(radius * 1.55, 0.04, 8, 28),
          new THREE.MeshBasicMaterial({ color: 0xffb15a, transparent: true, opacity: 0.95 }),
        );
        halo.rotation.x = Math.PI / 2;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radius * 1.9, 0.018, 6, 32),
          new THREE.MeshBasicMaterial({ color: 0xfff1c2, transparent: true, opacity: 0.8 }),
        );
        mesh.add(halo, ring);
      }
      if (treasure) {
        mesh.add(
          new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.5, 0.025, 6, 28),
            new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.85 }),
          ),
        );
      }
      mesh.position.set(opts.x, opts.y, 0);
      hooks.getScene().add(mesh);
      const hp = opts.hp ?? 20;
      const e: Enemy = {
        id: enemySeq++,
        mesh,
        speed: 0,
        hp,
        maxHp: hp,
        boss,
        radius,
        mode: "strafe",
        modeT: 0,
        strafe: 1,
        shotT: 99,
        slow: 0,
        entering: opts.entering ?? 0,
        treasure,
        vel: null,
        seen: true,
        tele: 0,
        teleAngle: 0,
      };
      enemies.push(e);
      return { id: e.id, radius: e.radius, visual: visualRadius(e) };
    },
    /** v24: mette in campo un boss vero (già entrato), di default fermo e con ciclo e attacchi in pausa. */
    forceBoss: (kind: BossKind, opts: { x?: number; y?: number; hold?: boolean; radius?: number } = {}) => {
      for (let i = enemies.length - 1; i >= 0; i -= 1) if (enemies[i].boss) {
        disposeObject(enemies[i].mesh);
        enemies.splice(i, 1);
      }
      clearLaser();
      rainLeft = 0;
      const bb = BALANCE.boss;
      const radius = opts.radius ?? Math.min(bb.radiusMax, bb.radiusBase + state.wave * bb.radiusPerWave);
      const made = makeBoss(kind, radius);
      made.bt.hold = opts.hold ?? true;
      made.mesh.position.set(opts.x ?? 0, opts.y ?? 3.4, 0);
      hooks.getScene().add(made.mesh);
      const e: Enemy = {
        id: enemySeq++, mesh: made.mesh, speed: 0.34 + state.wave * 0.025, hp: made.hp, maxHp: made.hp, boss: true, radius,
        mode: "in", modeT: 0, strafe: 1, shotT: 99, slow: 0, entering: 0, treasure: false, vel: null, seen: true,
        tele: 0, teleAngle: 0, bt: made.bt,
      };
      enemies.push(e);
      bossSpawned = true;
      return e.id;
    },
    bossInfo: () => {
      const e = enemies.find((x) => x.bt);
      if (!e?.bt) return null;
      const b = e.bt;
      return {
        id: e.id, kind: b.kind, phase: b.phase, exposed: b.exposed, warned: b.warned, hp: e.hp, maxHp: e.maxHp,
        radius: e.radius, visual: visualRadius(e), x: e.mesh.position.x, y: e.mesh.position.y, r: e.mesh.position.length(),
        goalR: b.goalR, cs: b.cs, cT: b.cT, arrow: Boolean(b.arrow?.visible), alert: bossAlert(), laserFlash: laserFlashT, targetable: targetable(e), shields: b.kind === "madre" ? shieldAngles(e) : [], last: b.last,
        laser: laser ? { ang: laser.ang, warn: laser.warn, swept: laser.swept, zone: laser.zone.visible } : null, rainLeft,
        stats: { ...bossStats }, sounds: { ...sounds }, fx: fx.length, aim: aimAngle, earthHP: state.earthHP,
        enemies: enemies.length, small: enemies.filter((x) => x.small).length,
      };
    },
    bossSet: (o: { exposed?: boolean; hold?: boolean; attack?: "laser" | "rain"; aim?: number; hp?: number; strafe?: number; at?: { x: number; y: number }; cs?: "slow" | "tele" | "dash"; cT?: number }) => {
      const e = enemies.find((x) => x.bt);
      if (!e?.bt) return false;
      if (o.at) e.mesh.position.set(o.at.x, o.at.y, 0);
      if (o.cs) {
        e.bt.exposed = false;
        e.bt.warned = false;
        e.bt.cs = o.cs;
        e.bt.cT = o.cT ?? BALANCE.boss.anomalo[o.cs === "slow" ? "coreSlowTime" : o.cs === "tele" ? "coreTeleTime" : "coreDashTime"];
      }
      if (o.exposed != null) {
        e.bt.exposed = o.exposed;
        e.bt.warned = o.exposed;
        e.bt.weakT = 0;
      }
      if (o.hold != null) e.bt.hold = o.hold;
      if (o.hp != null) e.hp = o.hp;
      if (o.strafe != null) e.strafe = o.strafe;
      if (o.aim != null) aimAngle = o.aim;
      if (o.attack === "laser") startLaser(e);
      if (o.attack === "rain") startRain();
      return true;
    },
    /** Fa avanzare il movimento del boss (nella sandbox il ciclo dei nemici è fermo). */
    bossStep: (dt: number, n = 1) => {
      const e = enemies.find((x) => x.bt);
      if (!e?.bt) return null;
      for (let i = 0; i < n; i += 1) moveBoss(e, dt);
      return { r: e.mesh.position.length(), goalR: e.bt.goalR };
    },
    /** v27: torrette con modalità, pannello, linea di mira. */
    addTurret: (kind: TurretKind, angle: number, mode: TurretModeId | null = null, target: TargetId = "vicino") => {
      addTurret(kind, angle, mode, target);
      return turrets.length - 1;
    },
    turretInfo: () => turrets.map((t, i) => ({ i, kind: t.kind, angle: t.angle, mode: t.mode, target: t.target, cd: t.cd, burstLeft: t.burstLeft })),
    /** v28: un colpo del cannone personale (nella sandbox non spara da solo). */
    fireMain: () => fireMainOnce(),
    torpedoInfo: () => ({ ...torpedoState(), pull: enemies.find((x) => x.bt)?.bt?.pull ?? 0, torpedoes: torpedoes.length }),
    resetTorpedoCd: () => {
      torpedoCd = 0;
    },
    stepTorpedoes: (dt: number, n = 1) => {
      for (let k = 0; k < n; k += 1) tickTorpedoes(dt);
    },
    fireTurretNow: (i: number) => {
      const t = turrets[i];
      if (!t) return false;
      t.cd = 0;
      return fireTurret(t);
    },
    stepTurrets: (dt: number, n = 1) => {
      for (let k = 0; k < n; k += 1) {
        for (const t of turrets) {
          t.cd = Math.max(0, t.cd - dt);
          t.burstT = Math.max(0, t.burstT - dt);
        }
        fireAuto();
      }
    },
    shots: () => projectiles.map((p) => ({ ang: Math.atan2(p.vel.y, p.vel.x), kind: p.kind, damage: p.damage, blastDmg: p.blast ? p.blastDmg : 0, blast: p.blast, pierce: p.pierce, mod: p.mod ? { ...p.mod } : null })),
    enemyInfo: () => enemies.map((e) => ({ id: e.id, hp: e.hp, slow: e.slow, x: e.mesh.position.x, y: e.mesh.position.y })),
    aimInfo: () => {
      const g = cannons[0];
      const last = (m: THREE.Mesh | null | undefined) => (m ? { len: m.scale.x, alpha: (m.material as THREE.ShaderMaterial).uniforms.uAlpha.value as number } : null);
      return {
        maxLen: BALANCE.aim.maxLen,
        gunRange: BALANCE.gun[state.mainGun].range,
        gunHasLine: !!(g && g.children.some((c) => (c as THREE.Mesh).material instanceof THREE.ShaderMaterial)),
        gunChildren: g ? g.children.length : 0,
        crosshair: cross ? { visible: cross.visible, x: cross.position.x, y: cross.position.y } : null,
        turrets: turrets.map((t) => ({ kind: t.kind, ...last(t.cone), range: turretRange(t.kind) })),
        ghost: ghost ? { ...last(ghost.userData.cone as THREE.Mesh), valid: place ? !tooClose(place.angle) : null, locked: place?.locked ?? null, angle: place?.angle ?? null } : null,
      };
    },
    fireTest: (opts: { x: number; y: number; vx: number; vy: number; damage?: number; pierce?: number; range?: number }) => {
      const mesh = new THREE.Mesh(GEO.ball, basicMat(0x7dfff0));
      mesh.scale.setScalar(0.04);
      mesh.position.set(opts.x, opts.y, 0.05);
      hooks.getScene().add(mesh);
      projectiles.push({
        mesh,
        vel: new THREE.Vector3(opts.vx, opts.vy, 0),
        life: 8,
        damage: opts.damage ?? 1,
        kind: "bolt",
        traveled: 0,
        range: opts.range ?? 18,
        pierce: opts.pierce ?? 1,
        blast: 0,
        blastDmg: 0,
        color: 0x7dfff0,
        hits: new Set<number>(),
        direct: null,
        prev: mesh.position.clone(),
      });
    },
  };

  return {
    debug,
    state,
    enter,
    exit,
    update,
    onPointer,
    onPointerUp,
    setZoom01,
    lunarShockwave,
    buyUpgrade,
    pause,
    holdsCamera,
    hidesPlanet,
    snapshot,
  };
}
