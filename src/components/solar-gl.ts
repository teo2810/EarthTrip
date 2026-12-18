/**
 * v32 · Scena 3D del Sistema solare (three.js, la stessa libreria del globo).
 *
 * Dimensioni in scala: Sole, pianeti, lune e anelli hanno i raggi reali moltiplicati per lo stesso fattore
 * (src/earth/bodies.ts); le distanze usano la scala della barra Astro (compressa o reale). I corpi più piccoli di un
 * paio di pixel diventano puntini. Sfere illuminate dal Sole (lato notte scuro), rotazione propria accelerata
 * (×3600, un'ora al secondo), poli reali (IAU), atmosfere, anelli con l'ombra del pianeta e lune in orbita.
 * Texture: Solar System Scope (CC BY 4.0) servite in locale da ./textures, caricate solo quando servono;
 * la Terra usa le stesse texture del globo (così la transizione dal globo non si nota).
 *
 * La camera è quella di project3 (src/earth/solar.ts) con origine mobile: la scena è spostata in modo che il punto
 * inquadrato stia nell'origine, così anche in scala reale (Terra = 1,4 milionesimi di f) non ci sono tremolii.
 */
import * as THREE from "three";
import { SiderealTime } from "astronomy-engine";
import { CAM_DIST, viewBasis, type SolarScale, type SolarView } from "@/earth/solar";
import {
  BODIES,
  ECLIPTIC_OBLIQUITY,
  MOONS,
  SUN,
  bodyRadiusF,
  moonOffset,
  moonOrbitF,
  moonPole,
  poleWorld,
  equatorBasis,
  type BodyPhys,
  type MoonId,
} from "@/earth/bodies";
import { globeToWorld } from "@/earth/solar-cam";
import type { PlanetId } from "@/earth/solar";

const EARTH_TEX = {
  day: "https://cdn.jsdelivr.net/npm/three-globe@2.41.12/example/img/earth-blue-marble.jpg",
  night: "https://cdn.jsdelivr.net/npm/three-globe@2.41.12/example/img/earth-night.jpg",
  clouds: "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_clouds_1024.png",
};
/** Rotazioni e lune accelerate: un'ora simulata al secondo. */
export const SPIN_ACCEL = 3600;

export type GlPlanet = { id: PlanetId; X: number; Y: number; Z: number; selected: boolean };
export type GlFrame = {
  w: number;
  h: number;
  view: SolarView;
  mode: SolarScale;
  /** Data simulata (ms): posizioni, rotazione della Terra e lune. */
  dateMs: number;
  planets: GlPlanet[];
  /** Orbite 3D in coordinate del mondo (unità f), chiave = id del pianeta. */
  orbits: { id: string; pts: { X: number; Y: number; Z: number }[]; earth: boolean; selected: boolean }[];
  /** v37 · true = orbite appiattite sul piano eclittico (Y = 0), false = inclinazioni reali 3D. */
  flat: boolean;
  belt: { r0: number; r1: number };
  /** Chiave che cambia quando cambiano orbite e fascia (scala, giorno). */
  geoKey: string;
  /** Rotazioni ferme (dissolvenza dal globo: la Terra deve restare identica alla vista del globo). */
  freeze: boolean;
  /** Telefono o schermo piccolo: texture da 1024 px e pixel ratio ≤ 1,5. */
  light: boolean;
};

export type MoonScreen = { id: MoonId; parent: PlanetId; x: number; y: number; rPx: number; show: boolean };
export type GlStats = { textures: string[]; spheres: Record<string, number>; frames: number; continuous: boolean; prepMs: number; programs: number[] };

/* ---------------------------------------------------------------- shader */

const PLANET_VS = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const PLANET_FS = /* glsl */ `
uniform sampler2D map;
uniform sampler2D night;
uniform float hasMap;
uniform float hasNight;
uniform vec3 color;
uniform vec3 sunPos;
uniform float ambient;
uniform float emissive;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
void main() {
  vec3 base = hasMap > 0.5 ? texture2D(map, vUv).rgb : color;
  vec3 col;
  if (emissive > 0.5) {
    col = base * 1.25;
  } else {
    vec3 n = normalize(vN);
    vec3 s = normalize(sunPos - vP);
    float ndl = dot(n, s);
    float day = smoothstep(-0.06, 0.18, ndl) * max(ndl, 0.0);
    col = base * (ambient + day * 1.12);
    if (hasNight > 0.5) {
      vec3 lights = texture2D(night, vUv).rgb;
      col += lights * vec3(1.0, 0.82, 0.55) * 0.9 * smoothstep(0.08, -0.12, ndl);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const ATMO_FS = /* glsl */ `
uniform vec3 color;
uniform vec3 sunPos;
uniform float strength;
varying vec3 vN;
varying vec3 vP;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vP);
  float rim = 1.0 - max(dot(n, v), 0.0);
  float lit = smoothstep(-0.35, 0.4, dot(n, normalize(sunPos - vP)));
  float a = pow(rim, 2.6) * strength * lit;
  gl_FragColor = vec4(color * a, a);
  #include <colorspace_fragment>
}`;

const RING_VS = /* glsl */ `
varying vec2 vUv;
varying vec3 vP;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const RING_FS = /* glsl */ `
uniform sampler2D map;
uniform float hasMap;
uniform vec3 color;
uniform float opacity;
uniform vec3 sunPos;
uniform vec3 centre;
uniform float planetR;
varying vec2 vUv;
varying vec3 vP;
void main() {
  // vUv.x = posizione radiale da 0 (bordo interno) a 1 (bordo esterno)
  vec4 t = hasMap > 0.5 ? texture2D(map, vec2(vUv.x, 0.5)) : vec4(color, 1.0);
  float a = t.a * opacity;
  if (hasMap < 0.5) {
    float r = vUv.x;
    a *= (0.6 + 0.4 * sin(r * 41.0) * sin(r * 13.0 + 1.3)) * smoothstep(0.0, 0.08, r) * smoothstep(1.0, 0.85, r);
  }
  // ombra del pianeta sugli anelli: punto dietro al pianeta rispetto al Sole e dentro il suo cilindro d'ombra
  vec3 s = normalize(sunPos - centre);
  vec3 p = vP - centre;
  float along = dot(p, s);
  float perp = length(p - along * s);
  float shade = along < 0.0 ? smoothstep(planetR * 0.97, planetR * 1.03, perp) : 1.0;
  vec3 col = t.rgb * (0.18 + 0.82 * shade);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

const DOT_VS = /* glsl */ `
attribute float size;
attribute vec4 tint;
varying vec4 vTint;
void main() {
  vTint = tint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size;
}`;

const DOT_FS = /* glsl */ `
varying vec4 vTint;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.32, d) * vTint.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vTint.rgb, a);
  #include <colorspace_fragment>
}`;

/* ---------------------------------------------------------------- texture */

function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,226,154,0.95)");
  grd.addColorStop(0.22, "rgba(255,200,87,0.42)");
  grd.addColorStop(1, "rgba(255,200,87,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Materiale procedurale per le lune senza texture libera: crateri e chiazze sulla tinta reale (256×128). */
function proceduralTexture(seedStr: string, color: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 128);
  let seed = [...seedStr].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 2147483647, 7) || 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i += 1) {
    const x = rnd() * 256, y = 10 + rnd() * 108, r = 1 + rnd() * rnd() * 14;
    const dark = rnd() < 0.6;
    g.fillStyle = dark ? "rgba(0,0,0," + (0.08 + rnd() * 0.18).toFixed(2) + ")" : "rgba(255,255,255," + (0.05 + rnd() * 0.12).toFixed(2) + ")";
    g.beginPath();
    g.ellipse(x, y, r, r * (0.8 + rnd() * 0.3), 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type BodyEntry = {
  id: string;
  phys: BodyPhys | null;
  group: THREE.Group;
  tilt: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  atmo?: THREE.Mesh;
  clouds?: THREE.Mesh;
  rings: THREE.Mesh[];
  rF: number;
  tex: "none" | "loading" | "1k" | "2k";
  color: THREE.Color;
};

type MoonEntry = { id: MoonId; parent: PlanetId; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; orbit: THREE.LineLoop; rF: number; color: THREE.Color; tex: boolean };

export class SolarGL {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private world = new THREE.Group();
  private sun: BodyEntry;
  private glow: THREE.Sprite;
  private sunLight: THREE.PointLight;
  private bodies = new Map<string, BodyEntry>();
  private moons: MoonEntry[] = [];
  private orbitGroup = new THREE.Group();
  private orbitLines = new Map<string, THREE.LineLoop>();
  private belt: THREE.Points | null = null;
  private stars: THREE.Points;
  private dots: THREE.Points;
  private dotCount: number;
  private geoKey = "";
  private raf = 0;
  private pending: GlFrame | null = null;
  private last: GlFrame | null = null;
  private continuous = false;
  private sphereLo = new THREE.SphereGeometry(1, 32, 16);
  private sphereHi = new THREE.SphereGeometry(1, 96, 48);
  private loader = new THREE.TextureLoader();
  /** v32b · decodifica delle immagini fuori dal thread principale (createImageBitmap), dove c'è. */
  private bitmapLoader: THREE.ImageBitmapLoader | null =
    typeof createImageBitmap === "function" ? new THREE.ImageBitmapLoader().setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none" }) : null;
  /** Durata della preparazione (shader compilati, texture della Terra caricate), per i test e2e. */
  prepMs = -1;
  prepPrograms = -1;
  private textureCache = new Map<string, Promise<THREE.Texture | null>>();
  private loaded: string[] = [];
  private spinT = 0;
  private spinDate = 0;
  private lastTick = 0;
  private sync: { from: number; to: number; start: number; ms: number } | null = null;
  private frames = 0;
  private sunPos = new THREE.Vector3();
  onMoons: ((list: MoonScreen[]) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, opts: { light?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setClearColor(0x000000, 0);
    // v32b · buffer di disegno della dimensione giusta subito (allocarlo è costoso): non durante il primo volo.
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (cw > 1 && ch > 1) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.light ? 1.5 : 2));
      this.renderer.setSize(cw, ch, false);
    }
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera.matrixAutoUpdate = false;
    this.scene.add(this.world);
    this.world.add(this.orbitGroup);
    // Luce del Sole (serve solo alle nubi della Terra: i pianeti hanno uno shader che usa sunPos).
    this.sunLight = new THREE.PointLight(0xffffff, 2.4, 0, 0);
    this.world.add(this.sunLight);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.04));

    // Stelle lontane: sempre dietro a tutto (niente profondità), attaccate alla camera.
    const n = 1100;
    const pos = new Float32Array(n * 3);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i += 1) {
      const u = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos.set([s * Math.cos(a), u, s * Math.sin(a)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8fa3bf, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false }));
    this.stars.renderOrder = -10;
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    this.sun = this.makeBody("sole", SUN);
    this.sun.mat.uniforms.emissive.value = 1;
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glow.renderOrder = 2;
    this.world.add(this.glow);
    for (const id of Object.keys(BODIES) as PlanetId[]) this.makeBody(id, BODIES[id]);
    for (const m of MOONS) {
      const mat = this.planetMaterial(new THREE.Color(m.color));
      const mesh = new THREE.Mesh(this.sphereLo, mat);
      const orbit = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(Array.from({ length: 128 }, (_, i) => new THREE.Vector3(Math.cos((i / 128) * Math.PI * 2), 0, Math.sin((i / 128) * Math.PI * 2)))),
        new THREE.LineBasicMaterial({ color: 0x5b6f8a, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      const parent = this.bodies.get(m.parent)!;
      parent.group.add(mesh);
      parent.group.add(orbit);
      // Piano dell'orbita: 3D reale (Luna inclinata 5,145° sull'eclittica, altre sull'equatore del pianeta) e variante appiattita.
      const mkBasis = (flatMode: boolean) => {
        const { e1, e2, pole: p } = equatorBasis(moonPole(m, flatMode));
        return new THREE.Matrix4().makeBasis(new THREE.Vector3(...e1), new THREE.Vector3(...p), new THREE.Vector3(...e2));
      };
      orbit.matrixAutoUpdate = false;
      orbit.userData.basis3d = mkBasis(false);
      orbit.userData.basisFlat = mkBasis(true);
      this.moons.push({ id: m.id, parent: m.parent, mesh, mat, orbit, rF: 0, color: new THREE.Color(m.color), tex: false });
    }

    // Puntini: i corpi più piccoli di un paio di pixel restano visibili (scala reale, vista d'insieme).
    this.dotCount = 1 + Object.keys(BODIES).length + MOONS.length;
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.dotCount * 3), 3));
    dg.setAttribute("size", new THREE.BufferAttribute(new Float32Array(this.dotCount), 1));
    dg.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(this.dotCount * 4), 4));
    this.dots = new THREE.Points(dg, new THREE.ShaderMaterial({ vertexShader: DOT_VS, fragmentShader: DOT_FS, transparent: true, depthWrite: false }));
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 5;
    this.world.add(this.dots);
  }

  private planetMaterial(color: THREE.Color) {
    return new THREE.ShaderMaterial({
      vertexShader: PLANET_VS,
      fragmentShader: PLANET_FS,
      uniforms: {
        map: { value: null },
        night: { value: null },
        hasMap: { value: 0 },
        hasNight: { value: 0 },
        color: { value: color.clone().convertSRGBToLinear() },
        sunPos: { value: this.sunPos },
        ambient: { value: 0.035 },
        emissive: { value: 0 },
      },
    });
  }

  private makeBody(id: string, phys: BodyPhys): BodyEntry {
    const group = new THREE.Group();
    const tilt = new THREE.Group();
    group.add(tilt);
    const color = new THREE.Color(phys.color);
    const mat = this.planetMaterial(color);
    const mesh = new THREE.Mesh(this.sphereLo, mat);
    tilt.add(mesh);
    // Polo reale: l'asse Y locale va sul polo di rotazione (la Terra ha la sua matrice, vedi render).
    const pole = new THREE.Vector3(...poleWorld(phys));
    tilt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pole);
    const e: BodyEntry = { id, phys, group, tilt, mesh, mat, rings: [], rF: 0, tex: "none", color };
    if (phys.atmosphere) {
      const am = new THREE.ShaderMaterial({
        vertexShader: PLANET_VS,
        fragmentShader: ATMO_FS,
        uniforms: { color: { value: new THREE.Color(phys.atmosphere.color) }, sunPos: { value: this.sunPos }, strength: { value: phys.atmosphere.strength } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
      });
      e.atmo = new THREE.Mesh(this.sphereLo, am);
      e.atmo.renderOrder = 3;
      tilt.add(e.atmo);
    }
    for (const band of phys.rings) {
      const inner = band.innerKm / phys.radiusKm, outer = band.outerKm / phys.radiusKm;
      const g = new THREE.RingGeometry(inner, outer, 160, 1);
      // UV radiali: u = 0 al bordo interno, 1 all'esterno (la texture di Saturno è una striscia radiale).
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i += 1) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - inner) / (outer - inner), 0.5);
      const rm = new THREE.ShaderMaterial({
        vertexShader: RING_VS,
        fragmentShader: RING_FS,
        uniforms: {
          map: { value: null },
          hasMap: { value: 0 },
          color: { value: new THREE.Color(id === "saturno" ? "#d8c49a" : id === "giove" ? "#a08870" : "#9fb0c0") },
          opacity: { value: band.opacity },
          sunPos: { value: this.sunPos },
          centre: { value: new THREE.Vector3() },
          planetR: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(g, rm);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 4;
      tilt.add(ring);
      e.rings.push(ring);
    }
    if (id === "terra") {
      const cm = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.85, depthWrite: false });
      e.clouds = new THREE.Mesh(this.sphereLo, cm);
      e.clouds.scale.setScalar(1.006);
      e.clouds.visible = false;
      e.clouds.renderOrder = 2;
      mesh.add(e.clouds);
    }
    this.world.add(group);
    this.bodies.set(id, e);
    return e;
  }

  /** Statistiche per i test e2e (window.__etSolar). */
  stats(): GlStats {
    const spheres: Record<string, number> = {};
    for (const [id, e] of this.bodies) spheres[id] = e.mesh.geometry === this.sphereHi ? 96 : 32;
    return { textures: [...this.loaded], spheres, frames: this.frames, continuous: this.continuous, prepMs: this.prepMs, programs: [this.prepPrograms, this.renderer.info.programs?.length ?? -1] };
  }

  /** Tempo simulato delle rotazioni (ms). */
  spinTime(): number {
    return this.spinT;
  }

  /** Riporta la rotazione della Terra all'ora vera (realMs) in «ms» millisecondi, per la via più corta. */
  syncSpin(realMs: number, ms: number) {
    const day = 86_164_090.5; // giorno siderale
    let d = (realMs - this.spinT) % day;
    if (d > day / 2) d -= day;
    if (d < -day / 2) d += day;
    this.sync = { from: this.spinT, to: this.spinT + d, start: performance.now(), ms };
    this.kick();
  }

  private texture(url: string): Promise<THREE.Texture | null> {
    let p = this.textureCache.get(url);
    if (!p && this.bitmapLoader) {
      const bl = this.bitmapLoader;
      p = new Promise((resolve) => {
        bl.setCrossOrigin("anonymous");
        bl.load(
          url,
          (bmp) => {
            const t = new THREE.Texture(bmp as ImageBitmap);
            // l'ImageBitmap è già capovolta (imageOrientation: flipY): WebGL ignora UNPACK_FLIP_Y per le bitmap
            t.flipY = false;
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = 4;
            t.needsUpdate = true;
            this.loaded.push(url.split("/").pop() || url);
            resolve(t);
          },
          undefined,
          () => resolve(null),
        );
      });
      this.textureCache.set(url, p);
    }
    if (!p) {
      p = new Promise((resolve) => {
        this.loader.load(
          url,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = 4;
            this.loaded.push(url.split("/").pop() || url);
            resolve(t);
          },
          undefined,
          () => resolve(null),
        );
      });
      this.textureCache.set(url, p);
    }
    return p;
  }

  private loadBodyTexture(e: BodyEntry, hi: boolean) {
    const phys = e.phys;
    if (!phys?.texture) return;
    const want: "1k" | "2k" = hi || !phys.texture1k ? "2k" : "1k";
    if (e.tex === "loading" || e.tex === "2k" || e.tex === want) return;
    const prev = e.tex;
    e.tex = "loading";
    if (phys.id === "terra") {
      Promise.all([this.texture(EARTH_TEX.day), this.texture(EARTH_TEX.night), this.texture(EARTH_TEX.clouds)]).then(([d, n, c]) => {
        if (d) {
          e.mat.uniforms.map.value = d;
          e.mat.uniforms.hasMap.value = 1;
        }
        if (n) {
          e.mat.uniforms.night.value = n;
          e.mat.uniforms.hasNight.value = 1;
        }
        if (c && e.clouds) {
          const cm = e.clouds.material as THREE.MeshLambertMaterial;
          cm.map = c;
          cm.needsUpdate = true;
          e.clouds.visible = true;
        }
        e.tex = "2k";
        this.kick();
      });
      return;
    }
    const name = want === "1k" ? phys.texture + "-1k" : phys.texture;
    this.texture("./textures/" + name + ".webp").then((t) => {
      if (t) {
        e.mat.uniforms.map.value = t;
        e.mat.uniforms.hasMap.value = 1;
        e.tex = want;
      } else e.tex = prev;
      if (phys.id === "saturno" && !e.rings[0].userData.tex) {
        e.rings[0].userData.tex = true;
        this.texture("./textures/saturn-ring.webp").then((rt) => {
          if (!rt) return;
          const u = (e.rings[0].material as THREE.ShaderMaterial).uniforms;
          u.map.value = rt;
          u.hasMap.value = 1;
          this.kick();
        });
      }
      this.kick();
    });
  }

  private loadMoonTexture(m: MoonEntry, light: boolean) {
    if (m.tex) return;
    m.tex = true;
    if (m.id === "luna") {
      this.texture("./textures/" + (light ? "moon-1k" : "moon") + ".webp").then((t) => {
        if (!t) return;
        m.mat.uniforms.map.value = t;
        m.mat.uniforms.hasMap.value = 1;
        this.kick();
      });
      return;
    }
    // Lune senza texture libera: crateri procedurali sulla tinta reale (dichiarato nel README).
    m.mat.uniforms.map.value = proceduralTexture(m.id, "#" + m.color.getHexString());
    m.mat.uniforms.hasMap.value = 1;
  }

  /**
   * v32b · Preparazione prima della transizione: compila gli shader di tutti i materiali (in parallelo dove il driver
   * lo permette) e carica e invia alla GPU le texture della Terra, una per fotogramma. Così il primo volo non si
   * blocca a metà per compilare o decodificare.
   */
  prepare(): Promise<void> {
    const t0 = performance.now();
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    const earth = this.bodies.get("terra");
    if (earth) this.loadBodyTexture(earth, true);
    const texs = [EARTH_TEX.day, EARTH_TEX.night, EARTH_TEX.clouds].map((u) => this.texture(u));
    // Compilazione un programma per fotogramma: compile() avvia la compilazione di tutti i materiali; il primo uso
    // (uniform e attributi) è il punto in cui il driver aspetta il link. Fatto qui, a pezzi, non nel primo disegno.
    const compile = (async () => {
      await frame();
      // le nubi della Terra cambiano programma quando ricevono la texture: si compila già con la texture
      const clouds = await texs[2];
      if (clouds && earth?.clouds) {
        const cm = earth.clouds.material as THREE.MeshLambertMaterial;
        if (!cm.map) {
          cm.map = clouds;
          cm.needsUpdate = true;
        }
      }
      let mats: Iterable<THREE.Material> = [];
      try {
        mats = this.renderer.compile(this.scene, this.camera) as unknown as Iterable<THREE.Material>;
      } catch {
        return; // si compila al primo disegno
      }
      const seen = new Set<unknown>();
      let slice = performance.now();
      for (const m of mats) {
        const prog = (this.renderer.properties.get(m) as { currentProgram?: { getUniforms?: () => unknown; getAttributes?: () => unknown } }).currentProgram;
        // molti materiali condividono lo stesso programma: si aspetta un fotogramma solo per i programmi nuovi
        if (!prog || seen.has(prog)) continue;
        seen.add(prog);
        // budget di ~40 ms per fotogramma: i programmi piccoli si fanno insieme, quelli grandi da soli
        if (performance.now() - slice > 40) {
          await frame();
          slice = performance.now();
        }
        try {
          prog?.getUniforms?.();
          prog?.getAttributes?.();
        } catch {
          // un errore di shader si vede comunque al primo disegno
        }
      }
    })();
    const upload = (async () => {
      for (const p of texs) {
        const t = await p;
        if (!t) continue;
        await frame();
        this.renderer.initTexture(t);
      }
    })();
    return Promise.all([compile, upload]).then(() => {
      this.prepMs = Math.round(performance.now() - t0);
      this.prepPrograms = this.renderer.info.programs?.length ?? -1;
    });
  }

  /** Chiede un disegno al prossimo fotogramma (più richieste nello stesso fotogramma = un solo disegno). */
  draw(frame: GlFrame) {
    this.pending = frame;
    this.kick();
  }

  private kick() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    this.raf = 0;
    const f = this.pending ?? this.last;
    if (!f) return;
    const now = performance.now();
    const dt = this.lastTick ? Math.min(0.1, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    // nuova data (ora simulata cambiata dal Pannello): le rotazioni ripartono da lì
    if (!this.spinT || Math.abs(f.dateMs - this.spinDate) > 6 * 3_600_000) this.spinT = f.dateMs;
    this.spinDate = f.dateMs;
    if (this.sync) {
      const k = Math.min(1, (now - this.sync.start) / Math.max(1, this.sync.ms));
      const e = k * k * (3 - 2 * k);
      this.spinT = this.sync.from + (this.sync.to - this.sync.from) * e;
      if (k >= 1) this.sync = null;
    } else if (!f.freeze) this.spinT += dt * 1000 * SPIN_ACCEL;
    this.pending = null;
    this.last = f;
    this.render(f);
    if (this.continuous || this.sync) this.raf = requestAnimationFrame(this.tick);
    else this.lastTick = 0;
  };

  private rebuildGeometry(f: GlFrame) {
    for (const l of this.orbitLines.values()) {
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
      this.orbitGroup.remove(l);
    }
    this.orbitLines.clear();
    for (const o of f.orbits) {
      const g = new THREE.BufferGeometry().setFromPoints(o.pts.map((p) => new THREE.Vector3(p.X, p.Y, p.Z)));
      const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: o.earth ? 0x4f6f8f : 0x3a4a60, transparent: true, opacity: 0.95, depthWrite: false }));
      this.orbitGroup.add(line);
      this.orbitLines.set(o.id, line);
    }
    if (this.belt) {
      this.belt.geometry.dispose();
      (this.belt.material as THREE.Material).dispose();
      this.orbitGroup.remove(this.belt);
    }
    const n = 1400;
    const pos = new Float32Array(n * 3);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i += 1) {
      const a = rnd() * Math.PI * 2;
      const r = f.belt.r0 + (f.belt.r1 - f.belt.r0) * rnd();
      const spreadY = f.flat ? 0 : (rnd() - 0.5) * (f.mode === "log" ? 0.015 : 0.004);
      pos.set([r * Math.cos(a), spreadY, r * Math.sin(a)], i * 3);
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.belt = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0x5a6a80, size: 1.2, sizeAttenuation: false, transparent: true, opacity: 0.6, depthWrite: false }));
    this.orbitGroup.add(this.belt);
    this.geoKey = f.geoKey;
  }

  private render(f: GlFrame) {
    const { renderer, camera } = this;
    this.frames += 1;
    const dpr = Math.min(window.devicePixelRatio || 1, f.light ? 1.5 : 2);
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    const cur = renderer.getSize(new THREE.Vector2());
    if (cur.x !== f.w || cur.y !== f.h) renderer.setSize(f.w, f.h, false);
    if (f.geoKey !== this.geoKey) this.rebuildGeometry(f);

    // Camera identica a project3, con origine mobile in float64: sottraiamo (tx, ty, tz) in double prima di passare a WebGL,
    // evitando tremolii float32 e z-fighting anche in Scala reale 1:1 fino a Nettuno e alla Luna.
    const v = f.view;
    const D = v.dist ?? CAM_DIST;
    const { right, up, back } = viewBasis(v);
    const tx = v.tx ?? 0, ty = v.ty ?? 0, tz = v.tz ?? 0;
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...right), new THREE.Vector3(...up), new THREE.Vector3(...back));
    m.setPosition(D * back[0], D * back[1], D * back[2]);
    camera.matrixWorld.copy(m);
    camera.matrixWorldInverse.copy(m).invert();
    camera.position.set(D * back[0], D * back[1], D * back[2]);
    const F = v.k * v.Rx * D;
    const px = v.cx + v.panX;
    const py = v.cy + v.panY;
    const near = Math.max(D * 0.015, 1e-9);
    const far = D > 0.05 ? Math.max(60, D * 2000) : Math.min(Math.max(D * 8000, 0.05), near * 8e5);
    camera.projectionMatrix.makePerspective((-px / F) * near, ((f.w - px) / F) * near, (py / F) * near, (-(f.h - py) / F) * near, near, far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.world.position.set(0, 0, 0);
    this.orbitGroup.position.set(-tx, -ty, -tz);
    this.sun.group.position.set(-tx, -ty, -tz);
    this.glow.position.set(-tx, -ty, -tz);
    this.sunLight.position.set(-tx, -ty, -tz);
    this.sunPos.set(-tx, -ty, -tz);
    this.stars.position.copy(camera.position);
    this.stars.scale.setScalar(far * 0.45);

    /** Profondità e raggio in pixel di una sfera del mondo (coordinate assolute). */
    const depth = (X: number, Y: number, Z: number) => D - ((X - tx) * back[0] + (Y - ty) * back[1] + (Z - tz) * back[2]);
    const pxR = (X: number, Y: number, Z: number, r: number) => {
      const z = depth(X, Y, Z);
      return z <= 0 ? 0 : (r * F) / Math.max(z, r * 0.2);
    };

    const onScreen = (X: number, Y: number, Z: number, rp: number) => {
      const dx = X - tx, dy = Y - ty, dz = Z - tz;
      const zc = D - (dx * back[0] + dy * back[1] + dz * back[2]);
      if (zc <= 0) return false;
      const sx = px + (F * (dx * right[0] + dy * right[1] + dz * right[2])) / zc;
      const sy = py - (F * (dx * up[0] + dy * up[1] + dz * up[2])) / zc;
      return sx > -rp && sx < f.w + rp && sy > -rp && sy < f.h + rp;
    };
    const dotPos = this.dots.geometry.attributes.position as THREE.BufferAttribute;
    const dotSize = this.dots.geometry.attributes.size as THREE.BufferAttribute;
    const dotTint = this.dots.geometry.attributes.tint as THREE.BufferAttribute;
    let di = 0;
    const setDot = (X: number, Y: number, Z: number, size: number, c: THREE.Color, a: number) => {
      if (di >= this.dotCount) return;
      dotPos.setXYZ(di, X, Y, Z);
      dotSize.setX(di, size * dpr);
      dotTint.setXYZW(di, c.r, c.g, c.b, a);
      di += 1;
    };
    let anim = false;

    // Sole
    const rSun = bodyRadiusF(SUN.radiusKm, f.mode);
    this.sun.mesh.scale.setScalar(rSun);
    const sunPx = pxR(0, 0, 0, rSun);
    this.sun.mesh.geometry = sunPx > 140 ? this.sphereHi : this.sphereLo;
    this.sun.mesh.visible = sunPx > 0.6;
    if (sunPx > 2 && onScreen(0, 0, 0, sunPx)) this.loadBodyTexture(this.sun, !f.light && sunPx > 260);
    this.sun.mesh.rotation.y = ((this.spinT / 3_600_000 / SUN.rotationH) % 1) * Math.PI * 2;
    // bagliore: almeno 22 px, così il Sole si trova anche in scala reale
    const zs = Math.max(depth(0, 0, 0), D * 0.01);
    this.glow.scale.setScalar(Math.max(rSun * 6.4, (22 * zs) / F));
    setDot(-tx, -ty, -tz, 8, new THREE.Color(0xffd27a), sunPx < 2.8 ? 1 : 0);

    const moonList: MoonScreen[] = [];
    for (const p of f.planets) {
      const e = this.bodies.get(p.id)!;
      const phys = e.phys!;
      const r = bodyRadiusF(phys.radiusKm, f.mode);
      e.rF = r;
      const rx = p.X - tx, ry = p.Y - ty, rz = p.Z - tz;
      e.group.position.set(rx, ry, rz);
      e.mesh.scale.set(r, r * (1 - phys.flattening), r);
      if (e.atmo) e.atmo.scale.set(r * phys.atmosphere!.scale, r * (1 - phys.flattening) * phys.atmosphere!.scale, r * phys.atmosphere!.scale);
      for (const ring of e.rings) {
        ring.scale.setScalar(r);
        const u = (ring.material as THREE.ShaderMaterial).uniforms;
        (u.centre.value as THREE.Vector3).set(rx, ry, rz);
        u.planetR.value = r;
      }
      const rp = pxR(p.X, p.Y, p.Z, r);
      e.mesh.visible = rp > 0.7;
      if (e.atmo) e.atmo.visible = rp > 5;
      for (const ring of e.rings) ring.visible = rp > 0.5;
      const geo = rp > 110 ? this.sphereHi : this.sphereLo;
      e.mesh.geometry = geo;
      if (e.atmo) e.atmo.geometry = geo;
      if (e.clouds) e.clouds.geometry = geo;
      // texture solo per i corpi abbastanza grandi e dentro lo schermo (caricamento pigro)
      if ((rp > 3 && onScreen(p.X, p.Y, p.Z, rp)) || p.selected) this.loadBodyTexture(e, !f.light && rp > 200);
      if (rp > 6) anim = true;

      // Rotazione propria (accelerata). Terra: orientamento reale dal tempo siderale (come il globo).
      if (p.id === "terra") {
        const toW = globeToWorld(SiderealTime(new Date(this.spinT)), ECLIPTIC_OBLIQUITY);
        const ex = toW([1, 0, 0]), ey = toW([0, 1, 0]), ez = toW([0, 0, 1]);
        e.tilt.quaternion.identity();
        const mm = new THREE.Matrix4().makeBasis(new THREE.Vector3(...ex), new THREE.Vector3(...ey), new THREE.Vector3(...ez));
        e.mesh.quaternion.setFromRotationMatrix(mm);
        if (e.atmo) e.atmo.quaternion.copy(e.mesh.quaternion);
      } else {
        e.mesh.rotation.set(0, ((this.spinT / 3_600_000 / phys.rotationH) % 1) * Math.PI * 2, 0);
      }
      const col = p.selected ? new THREE.Color(0x3ddc97) : e.color;
      const dotSz = p.selected ? 7.5 : f.mode === "real" ? 5.5 : 4.2;
      setDot(rx, ry, rz, dotSz, col, rp < 1.8 ? 1 : rp < 3.4 ? (3.4 - rp) / 1.6 : 0);

      // Lune del pianeta (centro del pianeta sullo schermo: una luna dietro il disco non ha etichetta)
      const pz = D - (rx * back[0] + ry * back[1] + rz * back[2]);
      const psx = px + (F * (rx * right[0] + ry * right[1] + rz * right[2])) / Math.max(pz, 1e-12);
      const psy = py - (F * (rx * up[0] + ry * up[1] + rz * up[2])) / Math.max(pz, 1e-12);
      for (const mo of this.moons) {
        if (mo.parent !== p.id) continue;
        const def = MOONS.find((q) => q.id === mo.id)!;
        const mr = bodyRadiusF(def.radiusKm, f.mode);
        mo.rF = mr;
        const off = moonOffset(def, this.spinT, f.mode, f.flat);
        mo.mesh.position.set(off[0], off[1], off[2]);
        mo.mesh.scale.setScalar(mr);
        const orbitR = moonOrbitF(def, f.mode);
        const orbitPx = pxR(p.X, p.Y, p.Z, orbitR);
        const sys = orbitPx > 26;
        const mpx = pxR(p.X + off[0], p.Y + off[1], p.Z + off[2], mr);
        mo.mesh.visible = sys && mpx > 0.5;
        mo.mesh.geometry = mpx > 90 ? this.sphereHi : this.sphereLo;
        if (sys && mpx > 2 && onScreen(p.X + off[0], p.Y + off[1], p.Z + off[2], mpx)) this.loadMoonTexture(mo, f.light);
        const bMat = (f.flat ? mo.orbit.userData.basisFlat : mo.orbit.userData.basis3d) as THREE.Matrix4;
        mo.orbit.matrix.copy(bMat.clone().multiply(new THREE.Matrix4().makeScale(orbitR, orbitR, orbitR)));
        mo.orbit.visible = sys;
        (mo.orbit.material as THREE.LineBasicMaterial).opacity = Math.max(0, Math.min(0.45, (orbitPx - 26) / 60));
        if (sys) anim = true;
        setDot(rx + off[0], ry + off[1], rz + off[2], 3.4, mo.color, sys && mpx < 1.8 ? Math.min(1, (orbitPx - 26) / 30) : 0);
        // posizione sullo schermo per le etichette delle lune
        const X = rx + off[0], Y = ry + off[1], Z = rz + off[2];
        const xc = X * right[0] + Y * right[1] + Z * right[2];
        const yc = X * up[0] + Y * up[1] + Z * up[2];
        const zc = D - (X * back[0] + Y * back[1] + Z * back[2]);
        const mx = px + (F * xc) / zc, my = py - (F * yc) / zc;
        const hidden = zc > pz && Math.hypot(mx - psx, my - psy) < rp * 1.02;
        mo.mesh.visible = mo.mesh.visible && !(hidden && zc > pz);
        moonList.push({ id: mo.id, parent: p.id, x: mx, y: my, rPx: mpx, show: sys && zc > 0 && orbitPx > 60 && !hidden });
      }
    }
    for (let i = di; i < this.dotCount; i += 1) dotTint.setW(i, 0);
    dotPos.needsUpdate = true;
    dotSize.needsUpdate = true;
    dotTint.needsUpdate = true;

    // Orbite e fascia sfumano quando la camera è vicina a un pianeta (non tagliano la sfera in primo piano).
    const s = D / bodyRadiusF(60_000, f.mode);
    const fade = Math.min(1, Math.max(0, (s - 10) / 50));
    const fadeE = fade * fade * (3 - 2 * fade);
    for (const o of f.orbits) {
      const l = this.orbitLines.get(o.id);
      if (!l) continue;
      const mat = l.material as THREE.LineBasicMaterial;
      mat.color.set(o.selected ? 0x3ddc97 : o.earth ? 0x4f6f8f : 0x3a4a60);
      mat.opacity = (o.selected ? 0.8 : 0.95) * fadeE;
      l.visible = fadeE > 0.01;
    }
    if (this.belt) {
      (this.belt.material as THREE.PointsMaterial).opacity = 0.6 * fadeE;
      this.belt.visible = fadeE > 0.01;
    }
    this.continuous = anim;
    renderer.render(this.scene, camera);
    this.onMoons?.(moonList);
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.onMoons = null;
    this.scene.traverse((o) => {
      const any = o as THREE.Mesh;
      if (any.geometry && any.geometry !== this.sphereLo && any.geometry !== this.sphereHi) any.geometry.dispose();
      const mat = any.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    for (const p of this.textureCache.values()) p.then((t) => t?.dispose());
    this.sphereLo.dispose();
    this.sphereHi.dispose();
    this.renderer.dispose();
  }
}
