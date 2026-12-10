/**
 * v31 · Scena 3D del Sistema solare (three.js, la stessa libreria del globo). Disegna Sole, pianeti come sfere
 * illuminate dal Sole, anelli di Saturno, orbite e fascia degli asteroidi. La camera è la stessa di `project3`
 * (src/earth/solar.ts): così etichette, rombi delle missioni e zone sensibili in SVG stanno esattamente sopra.
 * Si disegna solo quando cambia qualcosa (niente ciclo continuo).
 */
import * as THREE from "three";
import { CAM_DIST, cameraBasis, type SolarView } from "@/earth/solar";

export type GlPlanet = { id: string; X: number; Z: number; rPx: number; color: string; ring: boolean; obliquityDeg: number; selected: boolean };
export type GlFrame = {
  w: number;
  h: number;
  view: SolarView;
  sun: { rPx: number };
  planets: GlPlanet[];
  /** Orbite in coordinate del mondo (unità f), chiave = id del pianeta. */
  orbits: { id: string; pts: { X: number; Z: number }[]; earth: boolean; selected: boolean }[];
  belt: { r0: number; r1: number };
  /** Chiave che cambia quando cambiano orbite e fascia (scala, giorno). */
  geoKey: string;
};

function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,226,154,0.95)");
  grd.addColorStop(0.25, "rgba(255,200,87,0.45)");
  grd.addColorStop(1, "rgba(255,200,87,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SolarGL {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private sun: THREE.Mesh;
  private glow: THREE.Sprite;
  private planets = new Map<string, { mesh: THREE.Mesh; ring?: THREE.Mesh }>();
  private orbitGroup = new THREE.Group();
  private orbitLines = new Map<string, THREE.LineLoop>();
  private belt: THREE.Points | null = null;
  private stars: THREE.Points;
  private geoKey = "";
  private raf = 0;
  private pending: GlFrame | null = null;
  private sphere = new THREE.SphereGeometry(1, 40, 24);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera.matrixAutoUpdate = false;
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.32));
    const light = new THREE.PointLight(0xfff1d6, 2.6, 0, 0);
    this.scene.add(light);
    this.sun = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({ color: 0xffc857 }));
    this.scene.add(this.sun);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.glow);
    this.scene.add(this.orbitGroup);
    // Stelle lontane su una sfera: girando la camera si vede che la scena è 3D.
    const n = 900;
    const pos = new Float32Array(n * 3);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i += 1) {
      const u = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = 40;
      const s = Math.sqrt(1 - u * u);
      pos.set([r * s * Math.cos(a), r * u, r * s * Math.sin(a)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8fa3bf, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }));
    this.scene.add(this.stars);
  }

  /** Chiede un disegno al prossimo fotogramma (più richieste nello stesso fotogramma = un solo disegno). */
  draw(frame: GlFrame) {
    this.pending = frame;
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.pending) this.render(this.pending);
    });
  }

  private rebuildGeometry(f: GlFrame) {
    for (const l of this.orbitLines.values()) {
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
      this.orbitGroup.remove(l);
    }
    this.orbitLines.clear();
    for (const o of f.orbits) {
      const g = new THREE.BufferGeometry().setFromPoints(o.pts.map((p) => new THREE.Vector3(p.X, 0, p.Z)));
      const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: o.earth ? 0x4f6f8f : 0x3a4a60, transparent: true, opacity: 0.95 }));
      this.orbitGroup.add(line);
      this.orbitLines.set(o.id, line);
    }
    if (this.belt) {
      this.belt.geometry.dispose();
      (this.belt.material as THREE.Material).dispose();
      this.scene.remove(this.belt);
    }
    const n = 1400;
    const pos = new Float32Array(n * 3);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i += 1) {
      const a = rnd() * Math.PI * 2;
      const r = f.belt.r0 + (f.belt.r1 - f.belt.r0) * rnd();
      pos.set([r * Math.cos(a), (rnd() - 0.5) * 0.012, r * Math.sin(a)], i * 3);
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.belt = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0x5a6a80, size: 1.2, sizeAttenuation: false, transparent: true, opacity: 0.6, depthWrite: false }));
    this.scene.add(this.belt);
    this.geoKey = f.geoKey;
  }

  private render(f: GlFrame) {
    const { renderer, camera } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    const cur = renderer.getSize(new THREE.Vector2());
    if (cur.x !== f.w || cur.y !== f.h) renderer.setSize(f.w, f.h, false);
    if (f.geoKey !== this.geoKey) this.rebuildGeometry(f);

    // Camera identica a project3: base (destra, alto, indietro), posizione = punto inquadrato + D · indietro.
    const v = f.view;
    const D = v.dist ?? CAM_DIST;
    const { right, up, back } = cameraBasis(v.yaw ?? 0, v.pitch ?? 90);
    const tx = v.tx ?? 0, tz = v.tz ?? 0;
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...right), new THREE.Vector3(...up), new THREE.Vector3(...back));
    m.setPosition(tx + D * back[0], D * back[1], tz + D * back[2]);
    camera.matrixWorld.copy(m);
    camera.matrixWorldInverse.copy(m).invert();
    const F = v.k * v.Rx * D;
    const px = v.cx + v.panX;
    const py = v.cy + v.panY;
    const near = 0.01;
    camera.projectionMatrix.makePerspective((-px / F) * near, ((f.w - px) / F) * near, (py / F) * near, (-(f.h - py) / F) * near, near, 200);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // Raggi in pixel → raggi nel mondo: alla profondità z un pixel vale z / F.
    const depth = (X: number, Y: number, Z: number) => {
      const dx = X - tx, dz = Z - tz;
      return D - (dx * back[0] + Y * back[1] + dz * back[2]);
    };
    const zs = depth(0, 0, 0);
    this.sun.scale.setScalar((f.sun.rPx * zs) / F);
    this.glow.scale.setScalar((f.sun.rPx * 6.4 * zs) / F);

    const seen = new Set<string>();
    for (const p of f.planets) {
      seen.add(p.id);
      let e = this.planets.get(p.id);
      if (!e) {
        const mesh = new THREE.Mesh(this.sphere, new THREE.MeshStandardMaterial({ color: new THREE.Color(p.color), roughness: 0.9, metalness: 0 }));
        this.scene.add(mesh);
        e = { mesh };
        if (p.ring) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(1.3, 2.0, 64),
            new THREE.MeshBasicMaterial({ color: 0xcdb98a, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }),
          );
          // Piano degli anelli inclinato dell'obliquità (≈ 26,7°): visto dalla camera è un'ellisse stretta, non un disco.
          ring.rotation.x = -Math.PI / 2 - (p.obliquityDeg * Math.PI) / 180;
          mesh.add(ring);
          e.ring = ring;
        }
        this.planets.set(p.id, e);
      }
      const z = depth(p.X, 0, p.Z);
      // rPx è già il raggio visto (prospettiva compresa): lo si riporta al mondo alla profondità del pianeta.
      e.mesh.scale.setScalar((p.rPx * z) / F);
      e.mesh.position.set(p.X, 0, p.Z);
      e.mesh.visible = true;
    }
    for (const [id, e] of this.planets) if (!seen.has(id)) e.mesh.visible = false;
    for (const o of f.orbits) {
      const l = this.orbitLines.get(o.id);
      if (!l) continue;
      const mat = l.material as THREE.LineBasicMaterial;
      mat.color.set(o.selected ? 0x3ddc97 : o.earth ? 0x4f6f8f : 0x3a4a60);
      mat.opacity = o.selected ? 0.8 : 0.95;
    }
    renderer.render(this.scene, camera);
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.scene.traverse((o) => {
      const any = o as THREE.Mesh;
      if (any.geometry && any.geometry !== this.sphere) any.geometry.dispose();
      const mat = any.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.sphere.dispose();
    this.renderer.dispose();
  }
}
