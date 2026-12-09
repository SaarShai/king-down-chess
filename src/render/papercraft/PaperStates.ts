// Lasting board states (effects/states.ts kinds) as paper on the papercraft board. Ported from the Phase 0B prototype
// (labs/.../02-marks-vfx/scene/states3d.js) with the Gate #0 fixes:
// - freeze: a frosted-vellum hexagonal prismFold round the figure folds up, paper snowflakes drift, the card turns cool;
// - ward / firewall: an embossed 3-sheet extrudedLayerStack crest on a FlapSpring hinge in front of the figure's feet,
//   with a deeper layer step so the three sheets read at board pitch; Frost's ward is blue-gold, the all-army
//   firewall a crimson-gold flame shield with a warm rim on its tile;
// - holy-light / mercy: a pool of light through fibre-cut paper on the tile (holy gold, mercy ivory-pearl), breathing
//   (still under reduced motion), and a faint warming of the card; mercy's pawn exception is an inked pawn pip on the
//   front arc of its disc (as states.ts shows it).
// A state that ends with `animate` lets go as paper, as states.ts releases it: the ice thaws (the prism folds down and
// eight frost flakes fall, 0.45 s), a crest folds flat on its hinge (0.35 s), a light fades (0.32 s). Reduced motion
// and quiet syncs (resync, reload, rewind) remove at once.
// With no states the root is hidden (zero draws). step(dt) reports whether another frame is needed.
import * as THREE from 'three';
import type { BoardState, StateKind } from '../effects/states';
import { createLife } from './lib/paper-life.js';
import { FlapSpring } from './lib/paper-motion.js';
import { extrudedLayerStack, hinge, makeCard, prismFold } from './lib/paperkit-3d.js';
import { BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';
import { FEEL_PORT, feelEase } from './feel-mix';

/** Prototype units: 1 square = 4. */
const K = TILE_SIZE / 4;
const COOL = '#9cc0da', WARM = '#ffcf7a';
const smooth = (u: number) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const frostFold = (u: number) => feelEase(FEEL_PORT.powers.frost.moveEase)(Math.min(1, Math.max(0, u)));
/** Onset length (s); past it an item is settled. */
const ONSET = { freeze: FEEL_PORT.powers.frost.freezeOnsetS, ward: 0.6, holy: FEEL_PORT.powers.spirit.holyOnsetS } as const;
/** Release length (s) per kind (states.ts FREEZE_RELEASE_MS / SHELTER_RELEASE_MS / the crest fold). */
export const RELEASE: Readonly<Record<StateKind, number>> = { freeze: 0.45, ward: 0.35, firewall: 0.35, 'holy-light': 0.32, mercy: 0.32 };
/** Flakes the thaw sheds. */
export const THAW_FLAKES = 8;
/** Crest sheets (back to front) per kind. */
const CREST = {
  ward: ['#2f5f86', '#8fc3e0', '#f4ead6'],
  firewall: ['#8c231b', '#e8501c', '#ffe2a8'],
} as const;
/** Shelter disc palette: gradient stops, emissive, rim. */
const SHELTER = {
  'holy-light': { stops: ['rgba(255,236,196,0.95)', 'rgba(250,214,150,0.7)', 'rgba(232,186,110,0.3)', 'rgba(226,170,80,0)'], color: '#f8e6c0', glow: '#ffcf7a', rim: '#d9a441', tint: WARM },
  mercy: { stops: ['rgba(255,250,240,0.95)', 'rgba(246,236,218,0.72)', 'rgba(228,214,190,0.32)', 'rgba(220,204,176,0)'], color: '#fbf4e6', glow: '#f3e4c8', rim: '#cdb890', tint: '#fff1d8' },
} as const;
const INK = '#3a2a1c';

interface Painter { fill(c: string): void; draw(fn: (g: CanvasRenderingContext2D) => void): void; box: { x0: number; y0: number; w: number; h: number } }
interface Hinge { group: THREE.Group; spring: FlapSpring & { atRest?: boolean }; readonly p: number; set(open: number, delay?: number): void; update(dt: number): number; reset(p?: number): void }
type Life = ReturnType<typeof createLife>;

interface Item {
  key: string;
  kind: StateKind;
  square: number;
  exception?: 'pawn';
  grp: THREE.Object3D;
  /** The time (s, state clock) the onset began; -Infinity = already settled. */
  at: number;
  piece?: PaperPieceHandle;
  /** Advance; returns true while it still moves. */
  update(t: number, u: number, dt: number): boolean;
  /** Advance the release; r runs 0..1 over RELEASE[kind]. */
  release(r: number): void;
  /** The release began (state clock); undefined while the state holds. */
  leaving?: number;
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
  /** States letting go (animated release); disposed when their release ends. */
  private leaving = new Set<Item>();
  private clock = 0;
  private life?: Life;
  private flakes?: { spawn(at: number[], o?: Record<string, unknown>): void };
  private flakesUntil = -Infinity;
  private readonly keep: Set<THREE.Texture>;
  private readonly createCanvas: (w: number, h: number) => HTMLCanvasElement;
  private lastFlipped: boolean;
  private disposed = false;

  constructor(private readonly host: PaperSceneHost, options: PaperStatesOptions = {}) {
    this.createCanvas = options.createCanvas ?? ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
    this.lastFlipped = host.flipped;
    this.root.name = 'paper-states'; this.root.visible = false;
    this.keep = new Set([host.paper.map, host.paper.normalMap].filter(Boolean));
    host.boardGroup.add(this.root);
  }

  /** Show exactly these states. New ones play their onset and ended ones their release unless `animate` is false
   * (resync, reload, rewind) or motion is reduced. */
  sync(states: readonly BoardState[], { animate = true } = {}): void {
    if (this.disposed) return;
    let motion = animate && !this.host.reducedMotion;
    // When board flip changes, rebuild active state meshes quietly on their new squares.
    if (this.host.flipped !== this.lastFlipped) {
      this.lastFlipped = this.host.flipped;
      for (const it of [...this.leaving]) this.drop(it);
      for (const key of [...this.items.keys()]) this.remove(key, false);
      motion = false;
    }
    // A quiet sync shows the position at once: releases still playing end now.
    if (!motion) for (const it of [...this.leaving]) this.drop(it);
    const want = new Map(states.map(s => [s.key, s]));
    for (const [key, it] of this.items) {
      const s = want.get(key);
      if (!s || s.sq !== it.square || s.exception !== it.exception) this.remove(key, motion && s?.sq !== it.square);
    }
    for (const [key, s] of want) {
      if (this.items.has(key)) continue;
      // The same state again while its old copy lets go: the old copy goes now.
      for (const it of this.leaving) if (it.key === key) this.drop(it);
      const it = this.make(s);
      if (!it) continue;
      it.at = motion ? this.clock : -Infinity;
      this.items.set(key, it); this.root.add(it.grp);
      it.update(this.clock, it.at === -Infinity ? 9 : 0, 0);
    }
    this.refresh();
    this.host.requestRender();
  }

  /** Advance by dt seconds. Returns true while anything still moves (onsets, releases, springs, flakes, the holy breath). */
  step(dt: number): boolean {
    if (this.disposed || (!this.items.size && !this.leaving.size && this.clock >= this.flakesUntil)) return false;
    this.clock += dt;
    let more = false;
    for (const it of this.items.values()) {
      const u = it.at === -Infinity ? 9 : this.clock - it.at;
      if (it.update(this.clock, u, dt)) more = true;
    }
    for (const it of [...this.leaving]) {
      const r = (this.clock - it.leaving!) / RELEASE[it.kind];
      if (r >= 1) { this.drop(it); continue; }
      it.release(r); more = true;
    }
    if (this.life) {
      const live = this.clock < this.flakesUntil;
      this.life.group.visible = live;
      if (live) { this.life.update(dt); more = true; }
    }
    this.root.visible = this.items.size + this.leaving.size > 0;
    if (more || !this.root.visible) this.host.requestRender();
    return more;
  }

  get size(): number { return this.items.size; }

  /** Number of states letting go. */
  get releasing(): number { return this.leaving.size; }

  private refresh(): void {
    this.root.visible = this.items.size + this.leaving.size > 0;
    if (this.life) this.life.group.visible = [...this.items.values()].some(i => i.kind === 'freeze') || this.clock < this.flakesUntil;
  }

  /** End a state: animated, it lets go over RELEASE[kind]; else it goes at once. */
  private remove(key: string, animate = false): void {
    const it = this.items.get(key); if (!it) return;
    this.items.delete(key);
    if (!animate) { this.drop(it); return; }
    it.leaving = this.clock; this.leaving.add(it);
    it.release(0);
  }

  private drop(it: Item): void {
    this.leaving.delete(it);
    this.tint(it, null);
    this.root.remove(it.grp);
    this.disposeTree(it.grp);
  }

  /** Tint the state's card, unless another live state holds the same card (a moved or a doubled state). */
  private tint(it: Item, color: string | null, amount?: number): void {
    const pc = it.piece;
    if (!pc || (color === null || this.leaving.has(it)) && [...this.items.values()].some(o => o !== it && o.piece === pc)) return;
    try { pc.setTint(color, amount); } catch { /* the card has gone */ }
  }

  private make(s: BoardState): Item | undefined {
    const base = { key: s.key, kind: s.kind, square: s.sq, exception: s.exception, at: -Infinity, piece: this.host.getPiece(s.sq) };
    const it = base as Item, tint = (c: string | null, a?: number) => this.tint(it, c, a);
    let parts: Pick<Item, 'grp' | 'update' | 'release'>;
    switch (s.kind) {
      case 'freeze': parts = this.freeze(s.sq, base.piece, tint); break;
      case 'ward': case 'firewall': parts = this.ward(s.sq, s.kind); break;
      case 'holy-light': case 'mercy': parts = this.holy(s.sq, s.kind, s.exception === 'pawn', tint); break;
      default: return undefined;
    }
    return Object.assign(it, parts);
  }

  private freeze(square: number, pc: PaperPieceHandle | undefined, tint: (c: string | null, a?: number) => void): Pick<Item, 'grp' | 'update' | 'release'> {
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
    const top = new THREE.Vector3();
    if (!this.host.reducedMotion) this.ensureFlakes();
    prism.name = 'freeze-prism';
    let lastSpawn = -Infinity, thawed = false, fold = 0, pool = 0, cool = 0;
    return {
      grp,
      update: (t, u) => {
        const reduced = this.host.reducedMotion;
        fold = frostFold(u / 0.7); pool = 0.5 * smooth(u / 0.4); cool = FEEL_PORT.cardPlay.frostTint * smooth(u / 0.6);
        follow(fold);
        (frost.material as THREE.MeshLambertMaterial).opacity = pool;
        tint(COOL, cool);
        if (reduced) return u < ONSET.freeze;
        if (!this.flakes) this.ensureFlakes();
        if (!this.flakes) return u < ONSET.freeze;
        // paper snowflakes (paper-life cuts.flake) drift down over the prism during onset, then settle at rest
        if (u > 0.3 && u <= ONSET.freeze && t - lastSpawn > 1 / 6) {
          lastSpawn = t;
          top.set(p.x + Math.sin(t * 7) * 1.2 * K, BOARD_Y + h + 0.9 * K, p.z + 0.35 * K + Math.cos(t * 5) * 0.8 * K);
          this.host.boardGroup.localToWorld(top);
          this.flakes.spawn([top.x, top.y, top.z], { count: 2, speed: [0.05, 0.12], upBoost: 0.1, life: [0.8, 1.3] });
          this.flakesUntil = this.clock + 1.35;
        }
        return u < ONSET.freeze;
      },
      // The thaw: the prism folds down into the tile, the frost pool and the cool tint go, flakes shed once.
      release: r => {
        // from wherever the onset reached (a freeze can end mid-onset)
        const k = 1 - smooth(r);
        follow(fold * k);
        prism.position.y = -0.35 * K * smooth(r);
        (frost.material as THREE.MeshLambertMaterial).opacity = pool * k;
        tint(COOL, cool * k);
        if (thawed) return;
        thawed = true;
        if (this.host.reducedMotion) return;
        this.ensureFlakes();
        top.set(p.x, BOARD_Y + h * 0.6, p.z + 0.35 * K);
        this.host.boardGroup.localToWorld(top);
        this.flakes!.spawn([top.x, top.y, top.z], { count: THAW_FLAKES, speed: [0.2, 0.45], upBoost: 0.25, life: [0.9, 1.4] });
        this.flakesUntil = Math.max(this.flakesUntil, this.clock + 1.5);
        if (this.life) this.life.group.visible = true;
      },
    };
  }

  private ensureFlakes(): void {
    if (this.life) return;
    this.life = createLife({ scene: this.host.scene, camera: this.host.camera, heroHeight: TILE_SIZE, seed: 3, groundY: () => BOARD_Y - 0.1 });
    this.flakes = this.life.bursts({ capacity: 48, cut: 'flake', colors: ['#e9f1f4', '#9cc0da', '#5f86b4', '#d6e6ef'], size: [0.07, 0.11], gravity: 0.05, drag: 2.2 });
  }

  private ward(square: number, kind: 'ward' | 'firewall'): Pick<Item, 'grp' | 'update' | 'release'> {
    const p = squareToWorld(square, this.host.flipped), [back, mid, front] = CREST[kind];
    const out = kind === 'ward'
      ? [[-0.62, 0.62], [-0.62, 0.95], [-0.32, 1.05], [0, 1.12], [0.32, 1.05], [0.62, 0.95], [0.62, 0.62], [0.55, 0.3], [0.32, 0.1], [0, 0], [-0.32, 0.1], [-0.55, 0.3]]
      // the firewall's shield has a flame crown: three tongues on its top edge
      : [[-0.62, 0.62], [-0.62, 1.0], [-0.42, 0.9], [-0.3, 1.2], [-0.14, 0.98], [0, 1.34], [0.14, 0.98], [0.3, 1.2], [0.42, 0.9], [0.62, 1.0], [0.62, 0.62], [0.55, 0.3], [0.32, 0.1], [0, 0], [-0.32, 0.1], [-0.55, 0.3]];
    // Gate #0: a deeper step between the sheets (0.07 world, ~1.5x the prototype's relative step)
    const crest = extrudedLayerStack(out.map(([x, y]) => [x, y - 0.56]), { scale: 1.25 * K, paper: this.host.paper, layers: [
      { depth: 0.05, color: back, z: 0, scale: 1 }, { depth: 0.05, color: mid, z: 0.07, scale: 0.8 }, { depth: 0.05, color: front, z: 0.14, scale: 0.42 }] });
    crest.position.y = 0.72 * K;
    const strut = makeCard([[-0.09 * K, 0], [0.09 * K, 0], [0.09 * K, 0.4 * K], [-0.09 * K, 0.4 * K]], { paper: this.host.paper, thickness: 0.05 * K, edgeWidth: 0.02 * K,
      contact: null, folds: ['bottom'], back: false, paint: (P: Painter) => P.fill(back) });
    const g = new THREE.Group(); g.add(crest, strut);
    g.userData.follow = (v: number) => (crest.userData.follow as (p: number) => void)(v);
    const h = hinge(g, { at: new THREE.Vector3(p.x - 1.15 * K, BOARD_Y + 0.01, p.z + 1.62 * K), rest: -0.32, open: 0, spring: new FlapSpring({ p: 0, size: 0.18 }) }) as unknown as Hinge;
    h.group.rotation.y = 0.18; h.group.name = kind;
    const grp = new THREE.Group(); grp.name = kind; grp.add(h.group);
    // The firewall marks every piece of the army: a warm rim on each tile reads it apart from a single ward.
    let rimMat: THREE.MeshLambertMaterial | undefined;
    if (kind === 'firewall') {
      rimMat = new THREE.MeshLambertMaterial({ color: '#e8501c', emissive: '#8c231b', emissiveIntensity: 0.25, transparent: true, opacity: 0, depthWrite: false });
      const half = TILE_SIZE * 0.47, inner = TILE_SIZE * 0.42;
      const shape = new THREE.Shape([new THREE.Vector2(-half, -half), new THREE.Vector2(half, -half), new THREE.Vector2(half, half), new THREE.Vector2(-half, half)]);
      shape.holes.push(new THREE.Path([new THREE.Vector2(-inner, -inner), new THREE.Vector2(-inner, inner), new THREE.Vector2(inner, inner), new THREE.Vector2(inner, -inner)]));
      const rim = new THREE.Mesh(new THREE.ShapeGeometry(shape), rimMat);
      rim.name = 'firewall-rim'; rim.rotation.x = -Math.PI / 2; rim.position.set(p.x, BOARD_Y + 0.007, p.z); rim.renderOrder = 1;
      grp.add(rim);
    }
    if (this.host.reducedMotion) h.reset(1);
    let started = this.host.reducedMotion, from: number | undefined, rimFrom = 0;
    return {
      grp,
      update: (_t, u, dt) => {
        if (!started && u > 0) { if (u >= 9) h.reset(1); else h.set(1, 0); started = true; }
        h.update(dt);
        if (rimMat) rimMat.opacity = rimFrom = 0.6 * smooth(u / 0.4);
        return !h.spring.atRest || (!!rimMat && u < 0.4);
      },
      // The crest folds flat on its hinge (a set curve, not the spring: FlapSpring's fall bounces past 0.35 s).
      release: r => {
        if (from === undefined) from = Math.min(1, Math.max(0, h.p));
        const k = 1 - smooth(r);
        h.reset(from * k);
        if (rimMat) rimMat.opacity = rimFrom * k;
      },
    };
  }

  private holy(square: number, kind: 'holy-light' | 'mercy', pawn: boolean, tint: (c: string | null, a?: number) => void): Pick<Item, 'grp' | 'update' | 'release'> {
    const p = squareToWorld(square, this.host.flipped), R = 1.85 * K, look = SHELTER[kind];
    const cv = this.createCanvas(256, 256), g = cv.getContext('2d');
    if (g) {
      const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      look.stops.forEach((c, i) => gr.addColorStop([0, 0.5, 0.85, 1][i], c));
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      const r = rng(kind === 'mercy' ? 7 : 5); g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 260; i++) { g.globalAlpha = 0.1 + r() * 0.2; g.fillRect(r() * 256, r() * 256, 1 + r() * 9, 1); }   // paper fibre in the light
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    // The light sits above the tile and below the printed base. A slope bias pulls it through the base on small canvases.
    const mat = new THREE.MeshLambertMaterial({ color: look.color, map: tex, emissive: look.glow, emissiveMap: tex, emissiveIntensity: 0, opacity: 0, transparent: true, depthWrite: false });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 40), mat);
    disc.rotation.x = -Math.PI / 2; disc.position.y = BOARD_Y + 0.008; disc.receiveShadow = true; disc.renderOrder = 1;
    const rimMat = new THREE.MeshLambertMaterial({ color: look.rim, transparent: true, opacity: 0, depthWrite: false });
    const rim = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R * 0.95, 48), rimMat);
    rim.rotation.x = -Math.PI / 2; rim.position.y = BOARD_Y + 0.01;
    const grp = new THREE.Group(); grp.name = kind; grp.position.set(p.x, 0, p.z + 0.45 * K); grp.add(disc, rim);
    // Mercy's pawn exception (states.ts): a small inked pawn on a parchment notch at the front arc of the disc.
    let pipMats: THREE.MeshBasicMaterial[] = [];
    if (pawn) {
      const pip = new THREE.Group(); pip.name = 'mercy-pawn-pip';
      const notchMat = new THREE.MeshBasicMaterial({ color: '#f6ecd6', transparent: true, opacity: 0, depthWrite: false });
      const inkMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0, depthWrite: false });
      const s = 0.24 * K, pawnShape = new THREE.Shape();
      pawnShape.moveTo(-0.62 * s, 0); pawnShape.lineTo(0.62 * s, 0); pawnShape.lineTo(0.42 * s, 0.22 * s); pawnShape.lineTo(0.2 * s, 0.3 * s);
      pawnShape.lineTo(0.24 * s, 0.78 * s); pawnShape.lineTo(-0.24 * s, 0.78 * s); pawnShape.lineTo(-0.2 * s, 0.3 * s); pawnShape.lineTo(-0.42 * s, 0.22 * s); pawnShape.lineTo(-0.62 * s, 0);
      const notch = new THREE.Mesh(new THREE.CircleGeometry(0.95 * s * 1.25, 24), notchMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.95 * s * 1.12, 0.95 * s * 1.25, 24), inkMat);
      const body = new THREE.Mesh(new THREE.ShapeGeometry(pawnShape), inkMat);
      const head = new THREE.Mesh(new THREE.CircleGeometry(0.26 * s, 16), inkMat);
      body.position.y = -0.55 * s; head.position.y = 0.42 * s;
      notch.position.z = ring.position.z = 0; body.position.z = head.position.z = 0.001;
      pip.add(notch, ring, body, head);
      // flat on the tile, at the front (toward the camera) of the disc
      pip.rotation.x = -Math.PI / 2; pip.position.set(0, BOARD_Y + 0.012, R * 0.92); pip.renderOrder = 2;
      grp.add(pip); pipMats = [notchMat, inkMat];
    }
    let on = 0;
    const show = (k: number, breathe: number, swell: number) => {
      mat.opacity = k; rimMat.opacity = 0.55 * k; mat.emissiveIntensity = (kind === 'mercy' ? 0.22 : 0.32) * k * breathe * swell;
      for (const m of pipMats) m.opacity = 0.92 * k;
      tint(look.tint, (kind === 'mercy' ? 0.05 : 0.06) * k * breathe);
    };
    return {
      grp,
      update: (_t, u) => {
        const reduced = this.host.reducedMotion;
        on = smooth(u / 0.5);
        const settled = reduced || u >= ONSET.holy;
        const breathe = settled ? 1 : 1 + 0.18 * Math.sin((u / ONSET.holy) * Math.PI * 2) * (1 - u / ONSET.holy);
        const swell = !reduced && u < 0.7 ? 1 + 0.5 * Math.sin(Math.PI * Math.min(1, u / 0.7)) : 1;
        show(on, breathe, swell);
        return u < ONSET.holy && !reduced;
      },
      release: r => show(on * (1 - smooth(r)), 1, 1),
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
    for (const it of [...this.leaving]) this.drop(it);
    this.disposed = true;
    if (this.life) { this.life.group.parent?.remove(this.life.group); this.disposeTree(this.life.group); this.life = undefined; this.flakes = undefined; }
    this.root.parent?.remove(this.root);
    this.host.requestRender();
  }
}
