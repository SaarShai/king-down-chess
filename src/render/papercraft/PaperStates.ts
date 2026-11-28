// Lasting board states (effects/states.ts kinds) as paper on the papercraft board. Ported from the Phase 0B prototype
// (labs/.../02-marks-vfx/scene/states3d.js) with the Gate #0 fixes:
// - freeze: a frosted-vellum hexagonal prismFold round the figure folds up, paper snowflakes drift, the card turns cool;
// - ward / firewall: an embossed 3-sheet extrudedLayerStack crest on a FlapSpring hinge in front of the figure's feet,
//   with a deeper layer step so the three sheets read at board pitch;
// - holy-light / mercy: a warm pool of light through fibre-cut paper on the tile, breathing (still under reduced
//   motion), and a faint warming of the card.
// With no states the root is hidden (zero draws). step(dt) reports whether another frame is needed.
import * as THREE from 'three';
import type { BoardState, StateKind } from '../effects/states';
import { createLife } from './lib/paper-life.js';
import { FlapSpring } from './lib/paper-motion.js';
import { extrudedLayerStack, hinge, makeCard, prismFold } from './lib/paperkit-3d.js';
import { BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';

/** Prototype units: 1 square = 4. */
const K = TILE_SIZE / 4;
const COOL = '#9cc0da', WARM = '#ffcf7a';
const smooth = (u: number) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
/** Onset length (s); past it an item is settled. */
const ONSET = { freeze: 0.9, ward: 0.6, holy: 0.8 } as const;

interface Painter { fill(c: string): void; draw(fn: (g: CanvasRenderingContext2D) => void): void; box: { x0: number; y0: number; w: number; h: number } }
interface Hinge { group: THREE.Group; spring: FlapSpring & { atRest?: boolean }; set(open: number, delay?: number): void; update(dt: number): number; reset(p?: number): void }
type Life = ReturnType<typeof createLife>;

interface Item {
  key: string;
  kind: StateKind;
  square: number;
  grp: THREE.Object3D;
  /** The time (s, state clock) the onset began; -Infinity = already settled. */
  at: number;
  piece?: PaperPieceHandle;
  /** Advance; returns true while it still moves. */
  update(t: number, u: number, dt: number): boolean;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface PaperStatesOptions {
  createCanvas?: (w: number, h: number) => HTMLCanvasElement;
}

export class PaperStates {
  readonly root = new THREE.Group();
  private items = new Map<string, Item>();
  private clock = 0;
  private life?: Life;
  private flakes?: { spawn(at: number[], o?: Record<string, unknown>): void };
  private flakesUntil = -Infinity;
  private readonly keep: Set<THREE.Texture>;
  private readonly createCanvas: (w: number, h: number) => HTMLCanvasElement;
  private disposed = false;

  constructor(private readonly host: PaperSceneHost, options: PaperStatesOptions = {}) {
    this.createCanvas = options.createCanvas ?? ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
    this.root.name = 'paper-states'; this.root.visible = false;
    this.keep = new Set([host.paper.map, host.paper.normalMap].filter(Boolean));
    host.boardGroup.add(this.root);
  }

  /** Show exactly these states. New ones play their onset unless `animate` is false (resync, reload, rewind). */
  sync(states: readonly BoardState[], { animate = true } = {}): void {
    if (this.disposed) return;
    const want = new Map(states.map(s => [s.key, s]));
    for (const [key, it] of this.items) {
      const s = want.get(key);
      if (!s || s.sq !== it.square) this.remove(key);
    }
    for (const [key, s] of want) {
      if (this.items.has(key)) continue;
      const it = this.make(s);
      if (!it) continue;
      it.at = animate && !this.host.reducedMotion ? this.clock : -Infinity;
      this.items.set(key, it); this.root.add(it.grp);
      it.update(this.clock, it.at === -Infinity ? 9 : 0, 0);
    }
    this.root.visible = this.items.size > 0;
    if (this.life) this.life.group.visible = [...this.items.values()].some(i => i.kind === 'freeze') || this.clock < this.flakesUntil;
    this.host.requestRender();
  }

  /** Advance by dt seconds. Returns true while anything still moves (onsets, springs, flakes, the holy breath). */
  step(dt: number): boolean {
    if (this.disposed || (!this.items.size && this.clock >= this.flakesUntil)) return false;
    this.clock += dt;
    let more = false;
    for (const it of this.items.values()) {
      const u = it.at === -Infinity ? 9 : this.clock - it.at;
      if (it.update(this.clock, u, dt)) more = true;
    }
    if (this.life) {
      const live = this.clock < this.flakesUntil;
      this.life.group.visible = live;
      if (live) { this.life.update(dt); more = true; }
    }
    if (more) this.host.requestRender();
    return more;
  }

  get size(): number { return this.items.size; }

  private remove(key: string): void {
    const it = this.items.get(key); if (!it) return;
    this.items.delete(key);
    it.piece?.setTint(null);
    this.root.remove(it.grp);
    this.disposeTree(it.grp);
  }

  private make(s: BoardState): Item | undefined {
    const base = { key: s.key, kind: s.kind, square: s.sq, at: -Infinity, piece: this.host.getPiece(s.sq) };
    switch (s.kind) {
      case 'freeze': return { ...base, ...this.freeze(s.sq, base.piece) };
      case 'ward': case 'firewall': return { ...base, ...this.ward(s.sq) };
      case 'holy-light': case 'mercy': return { ...base, ...this.holy(s.sq, base.piece) };
      default: return undefined;
    }
  }

  private freeze(square: number, pc?: PaperPieceHandle): Pick<Item, 'grp' | 'update'> {
    const p = squareToWorld(square, this.host.flipped), R = 1.75 * K, fp: number[][] = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; fp.push([Math.cos(a) * R, Math.sin(a) * R]); }
    const wall = (P: Painter) => {
      P.fill('#dcebf2');
      P.draw(g => {
        const r = rng(9); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.03;
        for (let i = 0; i < 9; i++) { const x = P.box.x0 + r() * P.box.w, y = P.box.y0 + r() * P.box.h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 0.8, y + r() * 0.9); g.stroke(); }
        g.strokeStyle = 'rgba(63,110,150,0.55)'; g.lineWidth = 0.05; g.strokeRect(P.box.x0 + 0.06, P.box.y0 + 0.06, P.box.w - 0.12, P.box.h - 0.12);
      });
    };
    const h = Math.max(4.9 * K, (pc?.height ?? 0) * 1.08);
    const prism = prismFold(fp, { h, roof: 'pyramid', roofH: 1.3 * K, paper: this.host.paper, thickness: 0.03 * K, edgeWidth: 0.05 * K, center: true,
      paints: { wall, roof: wall }, print: { pxPerUnit: 40 / K, effects: 0 } });
    prism.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.castShadow = false; m.receiveShadow = false; m.renderOrder = 3;
      m.material = (Array.isArray(m.material) ? m.material : [m.material]).map((src, i) => {
        const c = src.clone() as THREE.MeshStandardMaterial; src.dispose();
        Object.assign(c, { transparent: true, opacity: i === 1 ? 0.85 : 0.34, depthWrite: false, side: THREE.DoubleSide });
        c.color.set(i === 1 ? '#7fb2d4' : '#e8f3f8'); return c;
      });
    });
    const grp = new THREE.Group(); grp.name = 'freeze'; grp.position.set(p.x, BOARD_Y + 0.01, p.z + 0.35 * K); grp.add(prism);
    const frost = new THREE.Mesh(new THREE.CircleGeometry(R * 0.98, 6), new THREE.MeshLambertMaterial({ color: '#cfe1ee', transparent: true, opacity: 0, depthWrite: false }));
    frost.rotation.x = -Math.PI / 2; frost.rotation.z = Math.PI / 6; frost.position.y = 0.006; frost.receiveShadow = true; grp.add(frost);
    const follow = prism.userData.follow as (p: number) => void;
    const reduced = this.host.reducedMotion, top = new THREE.Vector3();
    if (!reduced) this.ensureFlakes();
    let lastSpawn = -Infinity;
    return {
      grp,
      update: (t, u) => {
        follow(smooth(u / 0.7));
        (frost.material as THREE.MeshLambertMaterial).opacity = 0.5 * smooth(u / 0.4);
        pc?.setTint(COOL, 0.38 * smooth(u / 0.6));
        if (reduced || !this.flakes) return u < ONSET.freeze;
        // paper snowflakes (paper-life cuts.flake) drift down over the prism, about six a second
        if (u > 0.3 && t - lastSpawn > 1 / 6) {
          lastSpawn = t;
          top.set(p.x + Math.sin(t * 7) * 1.2 * K, BOARD_Y + h + 0.9 * K, p.z + 0.35 * K + Math.cos(t * 5) * 0.8 * K);
          this.host.boardGroup.localToWorld(top);
          this.flakes.spawn([top.x, top.y, top.z], { count: 2, speed: [0.05, 0.12], upBoost: 0.1, life: [1.6, 2.4] });
          this.flakesUntil = this.clock + 2.5;
        }
        return true;
      },
    };
  }

  private ensureFlakes(): void {
    if (this.life) return;
    this.life = createLife({ scene: this.host.scene, camera: this.host.camera, heroHeight: TILE_SIZE, seed: 3, groundY: () => BOARD_Y - 0.1 });
    this.flakes = this.life.bursts({ capacity: 48, cut: 'flake', colors: ['#e9f1f4', '#9cc0da', '#5f86b4', '#d6e6ef'], size: [0.07, 0.11], gravity: 0.05, drag: 2.2 });
  }

  private ward(square: number): Pick<Item, 'grp' | 'update'> {
    const p = squareToWorld(square, this.host.flipped);
    const out = [[-0.62, 0.62], [-0.62, 0.95], [-0.32, 1.05], [0, 1.12], [0.32, 1.05], [0.62, 0.95], [0.62, 0.62], [0.55, 0.3], [0.32, 0.1], [0, 0], [-0.32, 0.1], [-0.55, 0.3]];
    // Gate #0: a deeper step between the sheets (0.07 world, ~1.5x the prototype's relative step)
    const crest = extrudedLayerStack(out.map(([x, y]) => [x, y - 0.56]), { scale: 1.25 * K, paper: this.host.paper, layers: [
      { depth: 0.05, color: '#2f5f86', z: 0, scale: 1 }, { depth: 0.05, color: '#8fc3e0', z: 0.07, scale: 0.8 }, { depth: 0.05, color: '#f4ead6', z: 0.14, scale: 0.42 }] });
    crest.position.y = 0.72 * K;
    const strut = makeCard([[-0.09 * K, 0], [0.09 * K, 0], [0.09 * K, 0.4 * K], [-0.09 * K, 0.4 * K]], { paper: this.host.paper, thickness: 0.05 * K, edgeWidth: 0.02 * K,
      contact: null, folds: ['bottom'], back: false, paint: (P: Painter) => P.fill('#2f5f86') });
    const g = new THREE.Group(); g.add(crest, strut);
    g.userData.follow = (v: number) => (crest.userData.follow as (p: number) => void)(v);
    const h = hinge(g, { at: new THREE.Vector3(p.x - 1.15 * K, BOARD_Y + 0.01, p.z + 1.62 * K), rest: -0.32, open: 0, spring: new FlapSpring({ p: 0, size: 0.18 }) }) as unknown as Hinge;
    h.group.rotation.y = 0.18; h.group.name = 'ward';
    if (this.host.reducedMotion) h.reset(1);
    let started = this.host.reducedMotion;
    return {
      grp: h.group,
      update: (_t, u, dt) => {
        if (!started && u > 0) { if (u >= 9) h.reset(1); else h.set(1, 0); started = true; }
        h.update(dt);
        return !h.spring.atRest;
      },
    };
  }

  private holy(square: number, pc?: PaperPieceHandle): Pick<Item, 'grp' | 'update'> {
    const p = squareToWorld(square, this.host.flipped), R = 1.85 * K;
    const cv = this.createCanvas(256, 256), g = cv.getContext('2d');
    if (g) {
      const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, 'rgba(255,236,196,0.95)'); gr.addColorStop(0.5, 'rgba(250,214,150,0.7)'); gr.addColorStop(0.85, 'rgba(232,186,110,0.3)'); gr.addColorStop(1, 'rgba(226,170,80,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      const r = rng(5); g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 260; i++) { g.globalAlpha = 0.1 + r() * 0.2; g.fillRect(r() * 256, r() * 256, 1 + r() * 9, 1); }   // paper fibre in the light
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshLambertMaterial({ color: '#f8e6c0', map: tex, emissive: '#ffcf7a', emissiveMap: tex, emissiveIntensity: 0, opacity: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 40), mat);
    disc.rotation.x = -Math.PI / 2; disc.position.y = BOARD_Y + 0.008; disc.receiveShadow = true; disc.renderOrder = 1;
    const rimMat = new THREE.MeshLambertMaterial({ color: '#d9a441', transparent: true, opacity: 0, depthWrite: false });
    const rim = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R * 0.95, 48), rimMat);
    rim.rotation.x = -Math.PI / 2; rim.position.y = BOARD_Y + 0.01;
    const grp = new THREE.Group(); grp.name = 'holy-light'; grp.position.set(p.x, 0, p.z + 0.45 * K); grp.add(disc, rim);
    const reduced = this.host.reducedMotion;
    return {
      grp,
      update: (t, u) => {
        const on = smooth(u / 0.5), breathe = reduced ? 1 : 0.82 + 0.18 * Math.sin(t * 2.2);
        const swell = !reduced && u < 0.7 ? 1 + 0.5 * Math.sin(Math.PI * Math.min(1, u / 0.7)) : 1;
        mat.opacity = on; rimMat.opacity = 0.55 * on; mat.emissiveIntensity = 0.32 * on * breathe * swell;
        pc?.setTint(WARM, 0.06 * on * breathe);
        return !reduced || u < ONSET.holy;
      },
    };
  }

  private disposeTree(o: THREE.Object3D): void {
    o.traverse(n => {
      const m = n as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !this.keep.has(v)) v.dispose();
        mat.dispose();
      }
    });
  }

  /** Remove every state, restore tints and release GPU resources. */
  dispose(): void {
    if (this.disposed) return;
    for (const key of [...this.items.keys()]) this.remove(key);
    this.disposed = true;
    if (this.life) { this.life.group.parent?.remove(this.life.group); this.disposeTree(this.life.group); this.life = undefined; this.flakes = undefined; }
    this.root.parent?.remove(this.root);
    this.host.requestRender();
  }
}
