// Lifecycle, disposal and leak checks for the papercraft board. The real PapercraftView, AnimatedPaperPiece,
// PaperMarks, PaperStates, PaperPicker and PaperVfx run here; only the WebGL parts are stand-ins: PaperBoardScene
// (a renderer-free host with the same piece / tick / flip / reduced-motion contract), the kit's paperkit-3d printers
// (Canvas2D) and the character-runtime loader (network). Node has no DOM, so a small document and Image stand in too.
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlainMarks } from '../plain-marks';
import type { BoardState } from '../effects/states';
import type { RuntimeBank } from '../painted/character-runtime.mjs';

// ----- the 2D context and canvas the papercraft modules draw on --------------------------------------------------
function stubContext() {
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '#000' };
  return new Proxy(state, {
    get(t, k: string) {
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      if (k === 'measureText') return () => ({ width: 10 });
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}
/** An element that counts its listeners. */
function listenerTarget<T extends object>(extra: T) {
  const map = new Map<string, Set<EventListener>>();
  return Object.assign(extra, {
    addEventListener: (t: string, f: EventListener) => { if (!map.has(t)) map.set(t, new Set()); map.get(t)!.add(f); },
    removeEventListener: (t: string, f: EventListener) => { map.get(t)?.delete(f); },
    fire: (t: string, e: unknown = {}) => { for (const f of [...(map.get(t) ?? [])]) f(e as Event); },
    get listenerCount() { return [...map.values()].reduce((n, s) => n + s.size, 0); },
  });
}
function stubCanvas(w = 128, h = 128) {
  return listenerTarget({
    width: w, height: h, style: {} as Record<string, string>, classList: { add() {}, remove() {} },
    getContext: (kind: string) => (kind === '2d' ? stubContext() : kind === 'webgl2' ? { getExtension: () => ({ loseContext() {} }) } : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 1020 }),
    remove() {},
  });
}
const page = listenerTarget({ hidden: false, createElement: (_tag: string) => stubCanvas() });

// ----- module stand-ins -----------------------------------------------------------------------------------------
const hoisted = vi.hoisted(() => ({ scenes: [] as unknown[], runtimes: [] as { dispose: () => void }[], bankSet: null as null | ((character: string, army: string) => RuntimeBank[]) }));

vi.mock('./lib/paperkit-3d.js', async () => {
  const T = await import('three');
  const followed = () => { const g = new T.Group(); g.add(new T.Mesh(new T.BufferGeometry(), new T.MeshLambertMaterial())); g.userData.follow = () => {}; return g; };
  return {
    paperMaterial: (o: { color?: string; map?: THREE.Texture; normalMap?: THREE.Texture; side?: THREE.Side; alphaTest?: number } = {}) => {
      const m = new T.MeshLambertMaterial({ color: o.color, map: o.map, normalMap: o.normalMap, side: o.side, alphaTest: o.alphaTest });
      m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'papercraft-paper-cutout';
      return m;
    },
    makeCard: () => new T.Group(), extrudedLayerStack: followed, prismFold: followed,
    hinge: (g: THREE.Object3D) => { const group = new T.Group(); group.add(g); return { group, p: 1, spring: { atRest: true }, set() {}, update: () => 0, reset() {} }; },
    paperLights: () => ({}), paperTextures: () => ({}), enableSoftShadows: () => {}, PaperPost: class {}, PAPER_LIGHT: { leak: { value: new T.Color() } },
  };
});

vi.mock('../painted/character-runtime.mjs', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return {
    ...real,
    createCharacterRuntime: () => {
      const r = { warm: async () => {}, banks: (character: string, army: string) => hoisted.bankSet?.(character, army) ?? [], dispose: vi.fn() };
      hoisted.runtimes.push(r);
      return r;
    },
  };
});

vi.mock('./PaperBoardScene', async () => {
  const T = await import('three');
  const { BOARD_SIZE, BOARD_Y, squareToWorld } = await import('./types');
  const { sharedSpriteCache } = await import('./AnimatedPaperPiece');
  type Piece = import('./types').PaperPieceHandle & { update?: (dt: number) => boolean; setReducedMotion?: (on: boolean) => void; rise?: (d: number) => void };
  class FakeBoardScene {
    readonly scene = new T.Scene();
    readonly camera = new T.PerspectiveCamera(35, 960 / 1020, 0.5, 200);
    readonly boardGroup = new T.Group();
    readonly boardPlane = new T.Mesh(new T.PlaneGeometry(BOARD_SIZE, BOARD_SIZE).rotateX(-Math.PI / 2), new T.MeshBasicMaterial());
    readonly canvas = stubCanvas(960, 1020);
    readonly renderer = { domElement: this.canvas, initTexture() {}, shadowMap: { enabled: false }, capabilities: { getMaxAnisotropy: () => 8 } } as unknown as THREE.WebGLRenderer;
    readonly paper = { map: new T.Texture(), normalMap: new T.Texture(), sheet: {} as HTMLCanvasElement };
    readonly profile = { tier: 'desktop', shadows: 'contact', shadowMapSize: 0, lensPost: false, maxDpr: 1, pcssBlockerSamples: 0, pcssFilterSamples: 0 } as const;
    readonly stats = { draws: 0, frames: 0 };
    readonly pieces = new Set<Piece>();
    readonly ticks = new Set<(dt: number) => boolean | void>();
    readonly pieceTicks = new Map<Piece, () => void>();
    isPhone = false; renders = 0; disposed = false; tileLift: number | null = null;
    private _flipped = false; private _reduced: boolean;
    constructor(readonly opts: { reducedMotion?: boolean; onContextLost?: () => void; onContextRestored?: () => void }) {
      this._reduced = !!opts.reducedMotion;
      this.scene.add(this.boardGroup); this.boardGroup.add(this.boardPlane);
      const p = T.MathUtils.degToRad(56);
      this.camera.position.set(0, 42 * Math.sin(p), 42 * Math.cos(p)); this.camera.lookAt(0, 0, 0); this.camera.updateMatrixWorld();
      hoisted.scenes.push(this);
    }
    get flipped() { return this._flipped; }
    get reducedMotion() { return this._reduced; }
    setTileLift(square: number | null) { this.tileLift = square; this.requestRender(); }
    focusTile(square: number | null) { this.focusedTile = square; this.requestRender(); }
    focusedTile: number | null = null;
    setBoardRecoil() {}
    // The juice calls, as the real scene takes them (no-ops under reduced motion), kept for the tests to read.
    paused = false; hitStops: number[] = []; kicks: number[] = []; dips: number[] = []; hitStopCleared = 0;
    setPaused(on: boolean) { this.paused = on; }
    triggerHitStop(ms: number) { if (!this._reduced) this.hitStops.push(ms); }
    clearHitStop() { this.hitStopCleared++; }
    kickCamera(strength: number) { if (!this._reduced) this.kicks.push(strength); }
    pulseTileDip(square: number) { if (!this._reduced) this.dips.push(square); }
    requestRender() { this.renders++; }
    getPiece(square: number) { for (const p of this.pieces) if (p.square === square) return p; return undefined; }
    allPieces() { return this.pieces.values(); }
    pieceOptions() { return { paper: this.paper, cache: sharedSpriteCache(this.renderer), requestRender: () => this.requestRender(), reducedMotion: this._reduced, contactShadow: true }; }
    addPiece(p: Piece, place = true) {
      if (this.pieces.has(p)) return;
      this.pieces.add(p); this.boardGroup.add(p.root); p.setReducedMotion?.(this._reduced);
      if (place) { const { x, z } = squareToWorld(p.square, this._flipped); p.setWorldPos(x, BOARD_Y, z); }
      if (p.update) this.pieceTicks.set(p, this.registerTick(dt => p.update!(dt)));
    }
    removePiece(p: Piece) { if (!this.pieces.delete(p)) return; this.pieceTicks.get(p)?.(); this.pieceTicks.delete(p); p.root.removeFromParent(); }
    registerTick(fn: (dt: number) => boolean | void) { this.ticks.add(fn); return () => { this.ticks.delete(fn); }; }
    flip(black: boolean) {
      if (black === this._flipped) return;
      this._flipped = black;
      for (const p of this.pieces) { const { x, z } = squareToWorld(p.square, black); p.setWorldPos(x, BOARD_Y, z); }
    }
    setSkin() { return Promise.resolve(); }
    setReducedMotion(on: boolean) { this._reduced = on; for (const p of this.pieces) p.setReducedMotion?.(on); }
    arrive() { for (const p of this.pieces) p.rise?.(0); return Promise.resolve(); }
    /** One loop frame: every tick; true while any asks for another frame (the real scene then draws). */
    tick(dt = 1 / 60) { let more = false; for (const fn of [...this.ticks]) if (fn(dt) === true) more = true; if (more) this.stats.draws++; return more; }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      for (const p of [...this.pieces]) { this.removePiece(p); p.dispose(); }
      this.ticks.clear();
    }
  }
  return { PaperBoardScene: FakeBoardScene, HIT_STOP_MAX_MS: 100 };
});

class StubImage {
  width = 384; height = 384; naturalWidth = 384; naturalHeight = 384; crossOrigin = ''; src = ''; complete = true;
  decode() { return Promise.resolve(); }
}
vi.stubGlobal('document', page);
vi.stubGlobal('Image', StubImage);
vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(0), 16));

const { mountPapercraftBoard } = await import('./PapercraftView');
const { AnimatedPaperPiece, SpriteTextureCache, sharedSpriteCache, mipBytes, DEFAULT_SPRITE_BUDGET } = await import('./AnimatedPaperPiece');
const { PaperMarks } = await import('./PaperMarks');
const { PaperStates } = await import('./PaperStates');
const { PaperPicker } = await import('./PaperPicker');
const { PaperVfx } = await import('./vfx/PaperVfx');
const { BOARD_SIZE, BOARD_Y, TILE_SIZE, squareToWorld, worldToSquare } = await import('./types');
const { FLAT_LEAN, pieceNameOf } = await import('./PaperCombat');
const { createMomentIndex, collapseKey } = await import('./MomentSheets');
const { readFileSync } = await import('node:fs');
const { join } = await import('node:path');
const { GameRules } = await import('../../game-rules');
const { PLAIN } = await import('../plain-marks');
const { colorOf, KINGS } = await import('../../rules/engine');
type Card = InstanceType<typeof AnimatedPaperPiece>;
/** The stand-in scene's surface the tests read (see the PaperBoardScene mock). */
interface Fake {
  readonly tileLift: number | null;
  readonly focusedTile: number | null;
  readonly boardGroup: THREE.Group; readonly flipped: boolean; readonly reducedMotion: boolean; readonly disposed: boolean;
  readonly pieces: Set<Card>; readonly ticks: Set<unknown>; readonly canvas: ReturnType<typeof stubCanvas>; readonly renderer: THREE.WebGLRenderer;
  readonly opts: { onContextLost?: () => void; onContextRestored?: () => void };
  readonly paused: boolean; readonly hitStops: number[]; readonly kicks: number[]; readonly dips: number[];
  tick(dt?: number): boolean;
}
type Position = ReturnType<InstanceType<typeof GameRules>['startPosition']>;

const MiB = 1024 * 1024;
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const occupied = (p: Position) => [...p.board].filter(Boolean).length;
const squaresOf = (p: Position, side: 0 | 1) => [...p.board].flatMap((v, sq) => (v && colorOf(v) === side ? [sq] : []));
// White wards (Ice Wall), Black freezes: showEffect then draws a ward and a freeze on White's pieces.
const rules = new GameRules({ kings: [{ king: 'Frost', power: 'IceWall' }, { king: 'Frost', power: 'Freeze' }] });

/** A game n plies in (plain moves, no powers: the board then has no states of its own), so each cycle differs. */
function positionAfter(n: number): Position {
  let p = rules.startPosition('RNBQKBNR');
  for (let i = 0; i < n; i++) { const moves = rules.legalMoves(p).filter(m => !m.power && m.drop === undefined); if (!moves.length) break; p = rules.makeMove(p, moves[(i * 7) % moves.length]); }
  return p;
}
const ring = (square: number): PlainMarks => ({ rings: [{ square, color: PLAIN.actor, role: 'actor' }, { square: square + 8, color: PLAIN.move, role: 'target', shape: 'dot' }], paths: [], steps: [] });

function mount(onArtError = vi.fn(), extra: { armourSounds?: boolean; liveInput?: boolean; sceneHooks?: import('../painted/scene.mjs').DaylightSceneHooks; moments?: import('./MomentSheets').MomentIndex; intro?: 'a'; figures?: import('./PapercraftView').PapercraftBoardOptions['figures'] } = {}) {
  const element = { ownerDocument: page, dataset: {} as Record<string, string>, append: vi.fn(), replaceChildren: vi.fn() } as unknown as HTMLElement;
  const board = mountPapercraftBoard(element, () => {}, { plainMarks: true, onArtError, ...extra });
  const scene = hoisted.scenes.at(-1) as Fake;
  const states = scene.boardGroup.getObjectByName('paper-states')!;
  return { board, scene, element, states, onArtError, runtime: hoisted.runtimes.at(-1)! };
}
/** Run loop frames until nothing asks for another (or a ceiling). Returns the frames run. */
async function settle(scene: Fake, max = 600) {
  for (let i = 0; i < max; i++) { if (!scene.tick()) return i; if (i % 20 === 0) await flush(); }
  return max;
}

// The small figures have a file of their own, and ready() holds a board of the game until it is here (StandIn.test.ts has
// the lost and the late file). These tests look at boards that do not wait for ready().
beforeAll(async () => { await (await import('./StandIn')).smallFigures(); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }); });
afterEach(() => { vi.useRealTimers(); hoisted.bankSet = null; vi.restoreAllMocks(); });

// ---------------------------------------------------------------------------------------------------------------
describe('papercraft board lifecycle (mounted, 10 match cycles)', () => {
  it('gives every King a distinct light and dark figure even if neither picture is available', async () => {
    const { board, scene } = mount(), cache = sharedSpriteCache(scene.renderer);
    cache.clear();
    const load = cache.load.bind(cache);
    vi.spyOn(cache, 'load').mockImplementation((url, options) =>
      url.includes('/ui/pieces/king-') ? Promise.reject(new Error('offline')) : load(url, options));
    const pos = positionAfter(0);
    for (const king of Object.keys(KINGS) as (keyof typeof KINGS)[]) {
      const [a, b] = KINGS[king];
      board.setPosition(pos, new GameRules({ kings: [{ king, power: a }, { king, power: b }] }));
      await flush(); scene.tick();
      const at = (square: number) => [...scene.pieces].find(p => p.square === square)!;
      const design = 'small:king-' + king.toLowerCase();
      expect([at(4).currentFrameUrl, at(60).currentFrameUrl], king).toEqual([design + '-w', design + '-b']);
      expect(at(4).currentBank?.character).toBe('king-' + king.toLowerCase());
      expect(at(60).currentBank?.character).toBe(at(4).currentBank?.character);
    }
    board.dispose();
  });

  it('keeps both rematch Kings on their cards during a stall, a failed decode and a late recovery', async () => {
    const { board, scene } = mount(), cache = sharedSpriteCache(scene.renderer);
    const pending = new Map<string, { resolve: () => void; reject: () => void }>();
    cache.clear();
    const load = cache.load.bind(cache);
    vi.spyOn(cache, 'load').mockImplementation((url, options) => {
      if (!url.includes('/ui/pieces/king-frost-')) return load(url, options);
      return new Promise((resolve, reject) => pending.set(url, { resolve: () => resolve(cache.add(url, new StubImage())), reject }));
    });
    const kings = () => [...scene.pieces].filter(p => p.square === 4 || p.square === 60);
    const figures = () => kings().map(p => {
      const front = p.root.getObjectsByProperty('isMesh', true).find(o => o.userData.half === 'lo' && !o.userData.back) as THREE.Mesh;
      const entry = cache.get(p.currentFrameUrl!);
      expect(entry?.pins).toBe(1);
      expect((front.material as THREE.MeshLambertMaterial).map).toBe(entry!.texture);
      expect((front.customDepthMaterial as THREE.MeshDepthMaterial).map).toBe(entry!.texture);
      expect(p.prepareMask()).not.toBeNull();
      return entry!.url;
    });
    board.setPosition(positionAfter(0), new GameRules());
    await flush(); scene.tick();
    board.setPosition(positionAfter(0), rules);
    await flush(); scene.tick();
    const tokens = figures();
    expect(new Set(tokens).size).toBe(2);
    expect(pending.size).toBe(2);
    expect(await settle(scene)).toBeLessThan(10);
    const white = '/ui/pieces/king-frost-w.webp', black = '/ui/pieces/king-frost-b.webp';
    pending.get(black)!.reject();
    await vi.advanceTimersByTimeAsync(500); scene.tick();
    expect(figures()).toEqual(tokens);
    pending.get(white)!.resolve();
    await flush(); scene.tick();
    expect(figures()).toEqual([white, tokens[1]]);
    board.setPosition(positionAfter(0), rules); scene.tick();
    expect(figures()).toEqual([white, tokens[1]]);
    board.dispose();
    for (const url of [...tokens, white]) expect(cache.get(url)?.pins).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  // The stills of public/ui/pieces answer only when the test says so.
  function holdStills(cache: ReturnType<typeof sharedSpriteCache>) {
    const asked: string[] = [], again: boolean[] = [], held = new Map<string, { come: () => void; fail: () => void }>();
    const waiting = new Map<string, Promise<import('./AnimatedPaperPiece').SpriteEntry>>();
    cache.clear();
    const load = cache.load.bind(cache);
    vi.spyOn(cache, 'load').mockImplementation((url, options) => {
      if (cache.has(url) || !url.startsWith('/ui/pieces/')) return load(url, options);
      if (waiting.has(url)) return waiting.get(url)!;   // One request for all who wait, as in the real cache.
      asked.push(url); again.push(!!(options as { again?: boolean } | undefined)?.again);
      const answer = new Promise<import('./AnimatedPaperPiece').SpriteEntry>((resolve, reject) => held.set(url, {
        come: () => { waiting.delete(url); resolve(cache.add(url, new StubImage())); }, fail: () => { waiting.delete(url); reject(new Error('lost')); },
      }));
      waiting.set(url, answer);
      return answer;
    });
    return { asked, again, held };
  }
  /** Draw while the board gets ready, as the real scene does. Gives the ms until ready(), or Infinity. */
  async function msToReady(board: { ready(): Promise<void> }, scene: Fake, limit = 4900) {
    let done = false; void board.ready().then(() => { done = true; });
    for (let ms = 0; ms <= limit; ms += 20) {
      await flush(); if (done) return ms;
      scene.tick(); (scene as unknown as { stats: { draws: number } }).stats.draws++;
      await vi.advanceTimersByTimeAsync(20);
    }
    return Infinity;
  }
  const shown = (scene: Fake) => [...scene.pieces].sort((a, b) => a.square - b.square).map(p => p.currentFrameUrl);
  const STILL = /^\/ui\/pieces\//, SMALL = /^small:/;

  it('opens within half a second with every figure on its square while no still has come, and swaps each one in place', async () => {
    const { board, scene } = mount(undefined, { intro: 'a' }), { held } = holdStills(sharedSpriteCache(scene.renderer));
    board.setPosition(positionAfter(0), rules);
    expect(await msToReady(board, scene)).toBeLessThan(500);
    expect(shown(scene)).toHaveLength(32);
    expect(shown(scene).filter(url => !url || !SMALL.test(url))).toEqual([]);
    expect(await settle(scene), 'a waiting figure asks for no frames').toBeLessThan(120);
    const rook = [...scene.pieces].find(p => p.square === 0)!, card = () => (rook.cardMesh.geometry.computeBoundingBox(), rook.cardMesh.geometry.boundingBox!.clone());
    const before = card();
    for (const still of held.values()) still.come();
    await flush(); scene.tick();
    expect(shown(scene).filter(url => !STILL.test(url!))).toEqual([]);
    expect(card(), 'the same foot and size').toEqual(before);
    board.dispose();
  });

  it.each([['Paper', 1], ['Pixel', 2]] as const)('shows the page after the first draw of %s that a slow phone has on its screen: draw %i', async (look, draws) => {
    const none = () => {}, stage = { prepare: none, cancel: none, dispose: none, powers: { position: none, states: none, skip: none } };
    const figures = look === 'Pixel' ? Object.assign(() => stage as never, { size: 0 }) : undefined, { board, scene } = mount(undefined, { figures });
    let done = false; void board.ready().then(() => { done = true; });
    const pass = async () => { for (let i = 0; i < 5; i++) { await flush(); await vi.advanceTimersByTimeAsync(20); } };
    await pass(); expect(done).toBe(false);
    for (let i = 1; i <= draws; i++) { (scene as unknown as { stats: { draws: number } }).stats.draws++; await pass(); expect(done).toBe(i === draws); }
    board.dispose();
  });

  it('asks for all stills at once, one of each army in turn', async () => {
    const { board, scene } = mount(undefined, { intro: 'a' }), { asked } = holdStills(sharedSpriteCache(scene.renderer));
    board.setPosition(positionAfter(0), rules);
    const kinds = new Set([...scene.pieces].map(p => p.pieceCode)).size;
    expect(asked).toHaveLength(kinds);
    expect(asked.map(url => url.at(-6))).toEqual(asked.map((_, i) => 'wb'[i % 2]));
    board.dispose();
  });

  it('asks again for a still that failed once, and puts it on the board', async () => {
    const { board, scene } = mount(undefined, { intro: 'a' }), cache = sharedSpriteCache(scene.renderer), { asked, again, held } = holdStills(cache);
    const url = '/ui/pieces/queen-b.webp', queen = () => [...scene.pieces].find(p => p.square === 59)!;
    board.setPosition(positionAfter(0), rules);
    await msToReady(board, scene);
    held.get(url)!.fail(); await flush();
    expect(queen().currentFrameUrl).toBe('small:queen-b');
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked.filter(u => u === url)).toHaveLength(2);
    expect(again.at(-1), 'the second try needs a new request').toBe(true);
    held.get(url)!.come(); await flush(); scene.tick();
    expect(queen().currentFrameUrl).toBe(url);
    expect(cache.get('small:queen-b')?.pins).toBe(0);
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a figure readable when its still fails for good, and asks again only for a new position', async () => {
    const { board, scene } = mount(undefined, { intro: 'a' }), { asked, held } = holdStills(sharedSpriteCache(scene.renderer));
    const url = '/ui/pieces/knight-w.webp', tries = () => asked.filter(u => u === url).length;
    board.setPosition(positionAfter(0), rules);
    await msToReady(board, scene);
    for (let i = 0; i < 40; i++) { held.get(url)!.fail(); await flush(); scene.tick(); await vi.advanceTimersByTimeAsync(1000); }
    expect(tries()).toBe(4);
    expect([...scene.pieces].find(p => p.square === 1)!.currentFrameUrl).toBe('small:knight-w');
    board.setPosition(positionAfter(0), rules);
    expect(tries()).toBe(5);
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows a new kind of piece at once on a board that is already open', async () => {
    const { board, scene } = mount(undefined, { intro: 'a' }), { held } = holdStills(sharedSpriteCache(scene.renderer));
    board.setPosition(positionAfter(0), rules);
    await msToReady(board, scene);
    for (const still of held.values()) still.come();
    await flush(); scene.tick();
    const next = structuredClone(positionAfter(0));
    next.board[0] = 7; // An Archer in place of the Rook: a puzzle that keeps its board.
    board.setPosition(next, rules); scene.tick();
    expect(shown(scene)[0]).toBe('small:archer-w');
    expect(shown(scene).slice(1).filter(url => !STILL.test(url!))).toEqual([]);
    board.dispose();
  });

  it('replaces letter discs when their icons arrive and ignores a stale decode after switching back', async () => {
    const { board, scene } = mount();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    let src = 'letter';
    const icon = () => Object.assign(new StubImage(), { src, complete: src !== 'slow', decode: () => pending }) as unknown as HTMLImageElement;
    const showing = () => [...scene.pieces].map(p => p.currentBank!.frames[0].url);
    board.setSymbols(icon);
    board.setPosition(positionAfter(0), rules);
    await flush();
    expect(showing()).toHaveLength(32);
    expect(showing().every(u => u.endsWith('letter'))).toBe(true);
    src = 'glyph';
    board.setSymbols(icon);
    await flush();
    expect(showing().every(u => u.endsWith('glyph'))).toBe(true);
    src = 'slow';
    board.setSymbols(icon);
    board.setSymbols(undefined);
    finish();
    await flush();
    expect(showing().some(u => u.startsWith('symbol:'))).toBe(false);
    board.dispose();
  });

  it('stops the two brazier lights when hidden, still or unmounted', () => {
    const { board, element } = mount();
    expect(element.append).toHaveBeenCalledWith(expect.objectContaining({ className: 'kd-cliff' }));
    board.setMotion('normal', false);
    expect(element.dataset.calm).toBe('false');
    page.hidden = true; page.fire('visibilitychange');
    expect(element.dataset.calm).toBe('true');
    page.hidden = false; page.fire('visibilitychange');
    expect(element.dataset.calm).toBe('false');
    board.setMotion('normal', true);
    expect(element.dataset.calm).toBe('true');
    board.setMotion('off', false);
    expect(element.dataset.calm).toBe('true');
    board.dispose();
    expect(element.dataset.calm).toBeUndefined();
  });

  it('keeps pieces, states, timers, listeners and sprite bytes clean across 10 mounts', async () => {
    const cache = sharedSpriteCache();
    for (let cycle = 0; cycle < 10; cycle++) {
      const { board, scene, element, states, runtime } = mount();
      const pos = positionAfter(cycle * 3);
      board.setPosition(pos, rules);
      expect(scene.pieces.size).toBe(occupied(pos));

      const white = squaresOf(pos, 0);
      board.select(white[0], [white[0] + 8], []);
      board.mark(ring(white[0]));
      board.highlight({ selected: white[0], moves: [white[0] + 8] });
      expect(board.showEffect('frozen', white[1], 2)).toBe(true);
      expect(board.showEffect('protected', white[2], 1)).toBe(true);
      expect(states.children.length).toBe(2);
      expect(states.visible).toBe(true);
      if (cycle % 3 === 1) board.setMotion('normal', true);
      board.flip(cycle % 2 === 0);
      expect(scene.flipped).toBe(cycle % 2 === 0);
      await board.setSkin('/ui/boards/next.webp');                 // a skin swap: tiles keep their print
      if (cycle % 4 === 2) {                                          // a symbol swap and back
        board.setSymbols(() => Object.assign(new StubImage(), { width: 128, height: 128, naturalWidth: 128, naturalHeight: 128 }) as unknown as HTMLImageElement);
        await flush();
        expect(scene.pieces.size).toBe(occupied(pos));
        board.setSymbols(undefined);
        expect(scene.pieces.size).toBe(occupied(pos));
      }
      await settle(scene, 120);

      // every card stands on a square of the shown position; no card is left over
      for (const p of scene.pieces) expect(pos.board[p.square]).toBe(p.pieceCode);
      board.clearEffect();
      expect([states.children.length, states.visible]).toEqual([0, false]);

      // reset to a new match
      const reset = positionAfter(0);
      board.setPosition(reset, rules);
      expect(scene.pieces.size).toBe(occupied(reset));
      expect(new Set([...scene.pieces].map(p => p.square)).size).toBe(scene.pieces.size);
      expect(scene.boardGroup.children.filter(o => o.name.startsWith('kd-piece-')).length).toBe(occupied(reset));
      expect(cache.bytes).toBeLessThan(DEFAULT_SPRITE_BUDGET);

      board.dispose();
      expect(scene.disposed).toBe(true);
      expect(scene.pieces.size).toBe(0);
      expect(scene.ticks.size).toBe(0);
      expect(scene.canvas.listenerCount).toBe(0);                    // the picker's pointer listeners
      expect(page.listenerCount).toBe(0);                            // visibilitychange
      expect(vi.getTimerCount()).toBe(0);
      expect(runtime.dispose).toHaveBeenCalledOnce();
      expect(element.dataset.engine).toBeUndefined();
      expect((globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard).toBeUndefined();
    }
    expect(cache.bytes).toBeGreaterThan(0);                          // the cards did decode and upload their stills
    expect(cache.bytes).toBeLessThan(DEFAULT_SPRITE_BUDGET);
    expect(cache.stats.failures).toBe(0);
  });

  it('a reset while a captured card falls frees it once and leaves no stale dying card', async () => {
    let pos = positionAfter(0), capture;
    for (let n = 1; n < 60 && !capture; n++) {
      pos = positionAfter(n);
      capture = rules.legalMoves(pos).find(m => m.captures.length === 1 && !m.power && m.drop === undefined && m.from !== m.to);
    }
    expect(capture).toBeDefined();
    const { board, scene } = mount(vi.fn(), { armourSounds: false });
    board.setPosition(pos, rules);
    const victim = [...scene.pieces].find(p => p.square === capture!.captures[0])!;
    const freed = vi.spyOn(victim, 'dispose');
    const played = board.play(capture!);
    // turn, walk and strike on their timer ceilings, no frames: at contact the victim falls but never lands
    for (let ms = 0; ms < 5000 && victim.square !== -1; ms += 50) await vi.advanceTimersByTimeAsync(50);
    expect(victim.square).toBe(-1);                                  // it falls (the board's dying set)
    expect(scene.pieces.has(victim)).toBe(true);

    const reset = positionAfter(0);
    board.setPosition(reset, rules);
    expect([...scene.pieces].some(p => p.square === -1)).toBe(false);
    expect(scene.pieces.has(victim)).toBe(false);
    expect(scene.pieces.size).toBe(occupied(reset));
    expect(new Set([...scene.pieces].map(p => p.square)).size).toBe(scene.pieces.size);
    await vi.advanceTimersByTimeAsync(2000);                         // the play's waits run out, its last frame comes
    const result = await played;
    expect(result.skipped).toBe(true);
    expect(freed).toHaveBeenCalledTimes(1);                          // the reset freed it; the late fall did not again
    expect(scene.pieces.size).toBe(occupied(reset));
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a promotion swaps the card at its fold and a paladin folds away after its strike; both settle clean', async () => {
    const { K: KING, P: PAWN, L: PALADIN, N: KNIGHT } = await import('../../rules/engine');
    const blank = () => { const p = structuredClone(rules.startPosition('RNBQKBNR')); p.board.fill(0); p.board[4] = KING; p.board[60] = KING | 16; return p; };
    const onCaptureContact = vi.fn(() => true);
    const run = async (pos: Position, pick: (m: ReturnType<typeof rules.legalMoves>[number]) => boolean, context = rules) => {
      const move = context.legalMoves(pos).find(pick);
      expect(move).toBeDefined();
      const after = context.makeMove(pos, move!);
      const { board, scene } = mount(vi.fn(), { armourSounds: false, sceneHooks: { onCaptureContact } });
      board.setPosition(pos, context);
      let done = false;
      const played = board.play(move!, after).then(r => { done = true; return r; });
      for (let i = 0; i < 600 && !done; i++) { scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(33); }
      const result = await played;
      await settle(scene);
      return { board, scene, after, result };
    };
    // A white pawn on a7 promotes on a8 (the accordion makes the new card before the final sync keeps it).
    const promo = blank(); promo.board[48] = PAWN;
    const a = await run(promo, m => m.from === 48 && m.to === 56 && !!m.promo);
    expect(a.result.skipped).toBe(false);
    expect(a.scene.pieces.size).toBe(occupied(a.after));
    expect([...a.scene.pieces].find(p => p.square === 56)?.pieceCode).toBe(a.after.board[56]);
    expect([...a.scene.pieces].some(p => p.square === -1)).toBe(false);
    a.board.dispose();
    // A paladin's capture with selfRemove: it strikes, then folds off the board (nothing on its landing square).
    const kamikaze = new GameRules({ ...rules.rules, paladinKamikaze: 'always', paladinReturn: false });
    const pal = blank(); pal.board[27] = PALADIN; pal.board[43] = KNIGHT | 16;
    const b = await run(pal, m => m.from === 27 && !!m.selfRemove, kamikaze);
    expect(b.after.board[43]).toBe(0);
    expect(b.scene.pieces.size).toBe(occupied(b.after));
    expect([...b.scene.pieces].some(p => p.square === -1)).toBe(false);
    // the strike holds its frame (paladin 65 ms, thump 0.85), then the sacrifice (40 ms, 0.3); the screen hears the hit once
    expect([b.scene.hitStops, b.scene.kicks]).toEqual([[65, 40], [0.85, 0.3]]);
    expect(onCaptureContact.mock.calls).toEqual([[43, true, false]]);
    b.board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a king that falls on a mate stays down after its fall, a skip and each sync of the same position', async () => {
    const plain = new GameRules();
    let mate = plain.startPosition('RNBQKBNR'), undone = mate;
    for (const [from, to] of [[13, 21], [52, 36], [14, 30], [59, 31]]) {   // f3 e5 g4 Qh4#: the White king on e1 is mated
      undone = mate; mate = plain.makeMove(mate, plain.legalMoves(mate).find(m => m.from === from && m.to === to && !m.power)!);
    }
    expect(plain.legalMoves(mate)).toHaveLength(0);
    const lean = (scene: Fake) => (([...scene.pieces].find(p => p.square === 4) as unknown as { lean: { x: number; target: number } }).lean);
    const near = (x: number) => expect(Math.abs(x - FLAT_LEAN)).toBeLessThan(1e-6);
    for (const liveInput of [false, true]) {
      // The whole fall, then the sync and the skip that a result card and its deadline send.
      const { board, scene } = mount(vi.fn(), { liveInput });
      board.setPosition(mate, plain);
      expect(lean(scene).target).toBe(0);
      const played = board.play({ kind: 'fall', square: 4 });
      for (let i = 0; i < 120; i++) { scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(33); }
      await played; await settle(scene);
      near(lean(scene).x);
      board.skip(); board.setPosition(mate, plain); await settle(scene);
      near(lean(scene).target); near(lean(scene).x);
      board.setSymbols(undefined); await settle(scene);
      near(lean(scene).x);
      // An undo (the king is still on e1, the position is not a mate) stands the king up.
      board.setPosition(undone, plain);
      expect(lean(scene).target).toBe(0);
      board.setPosition(mate, plain);
      expect(lean(scene).target).toBe(0);                                   // a mate that has not fallen yet stands
      // A deadline that cuts the bow: the king ends flat at once, with no motion.
      const cut = board.play({ kind: 'fall', square: 4 });
      scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(100);
      board.skip(); await vi.advanceTimersByTimeAsync(200); await cut;
      near(lean(scene).x); near(lean(scene).target);
      board.setPosition(mate, plain); await settle(scene);
      near(lean(scene).x);
      board.setPosition(plain.startPosition('RNBQKBNR'), plain);             // a new game
      expect(lean(scene).target).toBe(0);
      board.dispose();
    }
  });

  it.each(['no skip', 'End turn', 'Undo'])('a blow that lands late is told once, also after a quick End turn, but not after Undo (%s)', async press => {
    const plain = new GameRules(), pos = plain.fromFen('7k/8/8/3p4/4P3/8/8/K7 w - - 0 1'), told: number[] = [], meeting = { script: { hit: 90 }, bout: {}, contact: vi.fn(), medal: () => undefined };
    // Two living figures whose blow lands 90 ms after the contact; nothing else of them matters here.
    const rest: any = new Proxy(() => rest, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : rest });
    const own: any = { make: (settings: ConstructorParameters<typeof AnimatedPaperPiece>[0]) => new AnimatedPaperPiece(settings), still: () => undefined, meet: () => meeting, swing: () => undefined, linger: () => false,
      powers: new Proxy({ begin: () => undefined, moment: () => undefined } as any, { get: (it, key) => it[key] ?? rest }) };
    const { board } = mount(vi.fn(), { armourSounds: false, liveInput: true, sceneHooks: { onCaptureContact: (square: number) => { told.push(square); return true; } }, figures: () => new Proxy(own, { get: (_, key) => own[key] ?? rest }) } as never);
    board.setMotion('normal', false); board.setPosition(pos, plain); await flush();
    const move = plain.legalMoves(pos).find(m => m.captures.length === 1)!;
    void board.play(move, plain.makeMove(pos, move)); await flush();
    for (let ms = 0; ms < 5000 && !meeting.contact.mock.calls.length; ms += 10) await vi.advanceTimersByTimeAsync(10); // the contact
    expect([meeting.contact.mock.calls.length, told]).toEqual([1, []]);
    if (press !== 'no skip') board.skip!(press === 'End turn');
    if (press === 'Undo') board.skip!(); // the play screen may end the picture twice in one press
    await vi.advanceTimersByTimeAsync(400);
    expect(told).toEqual(press === 'Undo' ? [] : [35]);
    board.dispose();
  });

  it('a press while a figure is on its way counts on the board that the move leaves behind', async () => {
    const listen = vi.spyOn(PaperPicker.prototype, 'listen');
    vi.spyOn(PaperPicker.prototype, 'pickClient').mockReturnValue({ square: 27, via: 'piece' }); // what stands there after the move
    const taps: number[] = [], element = { ownerDocument: page, dataset: {}, append: vi.fn(), replaceChildren: vi.fn() } as unknown as HTMLElement;
    const board = mountPapercraftBoard(element, square => taps.push(square), { plainMarks: true, liveInput: true });
    const plain = new GameRules(), start = plain.startPosition('RNBQKBNR'), move = plain.legalMoves(start).find(m => m.from === 12 && m.to === 28)!;
    const press = (square: number) => listen.mock.calls.at(-1)![0]({ square, via: 'piece' }, { clientX: 5, clientY: 5 } as PointerEvent);
    board.setPosition(start, plain); await flush();
    press(12);
    void board.play(move, plain.makeMove(start, move)); await flush();
    press(20); // the pawn on its way from e2 covers the pressed square
    press(20); // the board rests again: the first answer of the picker is right
    expect(taps).toEqual([12, 27, 20]);
    board.dispose();
  });

  it('a king who gave up his crown kneels through each redraw of the position, and stands again when he plays on', () => {
    const plain = new GameRules(), start = plain.startPosition('RNBQKBNR'), down = new Set<unknown>();
    // The Pixel figures: they keep a pose until `cancel`, as PixelFigures does. Nothing else of them matters here.
    const rest: any = new Proxy(() => rest, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : rest });
    const own: any = { make: (settings: ConstructorParameters<typeof AnimatedPaperPiece>[0]) => new AnimatedPaperPiece(settings), still: () => undefined, fallen: (piece: unknown) => down.add(piece), cancel: () => down.clear() };
    const { board } = mount(vi.fn(), { figures: () => new Proxy(own, { get: (_, key) => own[key] ?? rest }) } as never);
    board.setPosition(start, plain);
    board.crown!(60, 'yield', true);
    expect(down.size).toBe(1);
    board.setPosition(start, plain);
    expect(down.size).toBe(1);
    board.crown!(60, 'rise');
    board.setPosition(start, plain);
    expect(down.size).toBe(0);
    board.dispose();
  });

  it('a painted walk brings its own time to the square: shorter at the fast pace, none without movement, and a press ends it at once', async () => {
    const plain = new GameRules(), start = plain.startPosition('RNBQKBNR'), move = plain.legalMoves(start).find(m => m.from === 12 && m.to === 28)!, rest: any = new Proxy(() => rest, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : rest });
    const way = async (speed: 'normal' | 'fast' | 'off', painted: number | undefined, reduced = false, cut = Infinity) => {
      const seen: { u: number; goes: number; at: number }[] = [], paces = vi.fn(() => painted); let at = 0;
      const own: Record<string, unknown> = { make: (settings: ConstructorParameters<typeof AnimatedPaperPiece>[0]) => new AnimatedPaperPiece(settings), paces, powers: new Proxy({ walkPace: undefined, states: () => [], update: () => false } as Record<string, unknown>, { get: (own, key) => key in own ? own[key as string] : () => undefined }), linger: () => false, lit: () => false, kneels: () => undefined, story: () => undefined, whole: true,
        stride: (_p: unknown, _dx: number, _steps: number, u: number, gait?: { goes: number }) => { seen.push({ u, goes: gait?.goes ?? 0, at }); return undefined; } };
      const { board, scene } = mount(vi.fn(), { armourSounds: false, figures: () => new Proxy(own, { get: (_, key) => key in own ? own[key as string] : rest }) } as never);
      board.setMotion(speed, reduced); board.setPosition(start, plain); let done = false; const played = board.play(move, plain.makeMove(start, move)).then(() => { done = true; });
      for (let i = 0; i < 400 && !done; i++) { if (at >= cut) { cut = Infinity; board.skip(); } scene.tick(1 / 60); await vi.advanceTimersByTimeAsync(17); at += 1000 / 60; } await played;
      const pawn = [...scene.pieces].find(p => p.square === 28); expect(pawn).toBeDefined(); board.dispose(); const first = seen.find(s => s.u > 0), last = seen.find(s => s.u >= 1);
      return { ms: first && last ? last.at - first.at : 0, goes: first?.goes, all: at, asked: paces.mock.calls.length };
    };
    const own = await way('normal', 383), fast = await way('fast', 383), today = await way('normal', undefined), off = await way('off', 383), less = await way('normal', 383, true), cut = await way('normal', 3000, false, 200);
    expect(own.goes).toBe(2); expect(Math.abs(own.ms - 383)).toBeLessThan(40); expect(Math.abs(fast.ms - 383 * .55)).toBeLessThan(40); expect(today.ms).not.toBeCloseTo(own.ms, -1);
    expect(off.ms).toBe(0); expect(cut.all).toBeLessThan(600); expect(less.all).toBeLessThan(2000);
  });

  it('a capture: the held frame, the hit sound and the victim death start in one scene tick, on the contact beat', async () => {
    const { defeatModeOf } = await import('./PaperDefeat');
    const { pieceNameOf } = await import('./PaperCombat');
    let pos = positionAfter(0), capture;
    for (let n = 1; n < 60 && !capture; n++) {
      pos = positionAfter(n);
      capture = rules.legalMoves(pos).find(m => m.captures.length === 1 && !m.power && m.drop === undefined && m.from !== m.to && !m.selfRemove && !m.shove);
    }
    expect(capture).toBeDefined();
    let tick = 0, inTick = false;
    const seen: Record<string, [number, boolean][]> = { stop: [], hook: [], defeat: [] };
    const onCaptureContact = vi.fn(() => { seen.hook.push([tick, inTick]); return true; });
    const { board, scene } = mount(vi.fn(), { armourSounds: false, sceneHooks: { onCaptureContact } });
    const realTick = scene.tick.bind(scene);
    scene.tick = (dt?: number) => { tick++; inTick = true; try { return realTick(dt); } finally { inTick = false; } };
    const realStop = (scene as unknown as { triggerHitStop: (ms: number) => void }).triggerHitStop.bind(scene);
    (scene as unknown as { triggerHitStop: (ms: number) => void }).triggerHitStop = (ms: number) => { seen.stop.push([tick, inTick]); realStop(ms); };
    const real = AnimatedPaperPiece.prototype.triggerDefeat, modes: string[] = [];
    const spy = vi.spyOn(AnimatedPaperPiece.prototype, 'triggerDefeat').mockImplementation(function (this: Card, ...a: Parameters<Card['triggerDefeat']>) {
      seen.defeat.push([tick, inTick]); modes.push(a[0]); return real.apply(this, a);
    });
    board.setPosition(pos, rules);
    let done = false;
    const played = board.play(capture!).then(r => { done = true; return r; });
    for (let i = 0; i < 600 && !done; i++) { scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(33); }
    await played; await settle(scene);
    expect(seen.defeat).toHaveLength(1);
    expect(seen.hook).toEqual(seen.defeat);
    expect(seen.stop).toEqual(seen.defeat);
    expect(seen.defeat[0][1]).toBe(true);                             // in a scene tick: the timeline's contact beat, not a timer
    expect(modes).toEqual([defeatModeOf(pieceNameOf(pos.board[capture!.from]))]);
    expect([...scene.pieces].some(p => p.square === -1)).toBe(false);
    expect(scene.tick()).toBe(false);
    spy.mockRestore();
    board.dispose();
  });

  it('the mated King slams on the painted curve, becomes his painted lying figure behind the dust and stays down', async () => {
    const plain = new GameRules();
    let mate = plain.startPosition('RNBQKBNR'), undone = mate;
    for (const [from, to] of [[13, 21], [52, 36], [14, 30], [59, 31]]) {   // f3 e5 g4 Qh4#: the White king on e1 is mated
      undone = mate; mate = plain.makeMove(mate, plain.legalMoves(mate).find(m => m.from === from && m.to === to && !m.power)!);
    }
    // The lying figure's cell: painted rows 60 to 180, columns 20 to 340 (the stand-in canvas reads them back).
    const make = page.createElement;
    (page as { createElement: (tag: string) => unknown }).createElement = (tag: string) => {
      const c = make(tag) as ReturnType<typeof stubCanvas>, get = c.getContext;
      return Object.assign(c, { getContext: (kind: string) => {
        const g = get(kind);
        if (kind !== '2d' || !g) return g;
        return new Proxy(g as object, { get: (t, k) => k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 60; y <= 180; y++) for (let x = 20; x <= 340; x++) data[(y * w + x) * 4 + 3] = 255;
          return { data, width: w, height: h };
        } : Reflect.get(t, k) });
      } });
    };
    try {
      const onKingImpact = vi.fn();
      const { board, scene } = mount(vi.fn(), { armourSounds: false, sceneHooks: { onKingImpact } });
      board.setPosition(mate, plain);
      const king = [...scene.pieces].find(p => p.square === 4)!;
      const standing = king.currentBank!.id;
      let tick = 0, impactTick = -1, swapTick = -1, minLean = 0;
      const played = board.play({ kind: 'fall', square: 4 });
      for (let i = 0; i < 90; i++) {
        scene.tick(1 / 60); tick++; await vi.advanceTimersByTimeAsync(17);
        minLean = Math.min(minLean, king.leanAngle);
        if (impactTick < 0 && onKingImpact.mock.calls.length) impactTick = tick;
        if (swapTick < 0 && king.currentBank?.id.startsWith('fallen-')) swapTick = tick;
      }
      await played; await settle(scene);
      expect(minLean).toBeLessThan(-0.005);                           // he rocks back from the blow first
      expect(impactTick).toBeGreaterThan(20);                          // the slam: IMPACT 440 ms, not at once
      expect(impactTick).toBeLessThan(32);
      expect(swapTick).toBeGreaterThan(impactTick);                    // the swap waits for the veil (SWAP = IMPACT + 90 ms)
      expect(king.currentBank!.id).toBe('fallen-spirit-0');
      expect(king.currentBank!.canvasSize).toEqual([360, 240]);
      expect(king.currentBank!.pivot).toEqual([180, 180]);
      expect(Math.abs(king.leanAngle - FLAT_LEAN)).toBeLessThan(1e-6);
      expect(onKingImpact.mock.calls).toEqual([[4, true]]);
      expect(scene.tick()).toBe(false);                                // at rest: no frames
      // It stays down, as his lying figure, through a skip and a sync of the same position.
      board.skip(); board.setPosition(mate, plain); await settle(scene);
      expect(king.currentBank!.id).toBe('fallen-spirit-0');
      expect(Math.abs(king.leanAngle - FLAT_LEAN)).toBeLessThan(1e-6);
      // An undo stands him up as himself again.
      board.setPosition(undone, plain); await settle(scene);
      expect(king.currentBank!.id).toBe(standing);
      expect(king.leanAngle).toBe(0);
      // Still motion: he lies down at once as his lying figure, with no motion.
      board.setPosition(mate, plain);
      board.setMotion('normal', true);
      const still = board.play({ kind: 'fall', square: 4 });
      await vi.advanceTimersByTimeAsync(300); await still; await flush(); scene.tick();
      expect(king.currentBank!.id).toBe('fallen-spirit-0');
      expect(Math.abs(king.leanAngle - FLAT_LEAN)).toBeLessThan(1e-6);
      // Rematches later the shared cache has let his cut-out go. The next fall cuts it again: it is no file to download.
      board.setPosition(undone, plain); await flush(); scene.tick();
      const cache = sharedSpriteCache(scene.renderer), url = 'fallen:spirit:0', budget = cache.budgetBytes;
      cache.budgetBytes = 0; cache.add('filler', { width: 1, height: 1 }); cache.budgetBytes = budget;
      expect(cache.has(url)).toBe(false);
      const load = vi.spyOn(cache, 'load');
      board.setPosition(mate, plain);
      const again = board.play({ kind: 'fall', square: 4 });
      await vi.advanceTimersByTimeAsync(300); await again; await flush(); scene.tick();
      expect(load.mock.calls.map(([asked]) => asked)).not.toContain(url);
      expect(cache.has(url)).toBe(true);
      expect(king.currentBank!.id).toBe('fallen-spirit-0');
      board.dispose();
    } finally {
      (page as { createElement: unknown }).createElement = make;
    }
  });

  it('the shared sprite cache evicts least-recent unpinned frames to its budget', () => {
    const cache = new SpriteTextureCache({ budgetBytes: 48 * MiB }), each = mipBytes(1024, 1024);
    for (let i = 0; i < 40; i++) cache.add(`f${i}`, { width: 1024, height: 1024 });
    expect(cache.bytes).toBeLessThanOrEqual(48 * MiB);
    expect(cache.stats.evictions).toBe(40 - Math.floor((48 * MiB) / each));
    expect(cache.keys()[0]).toBe(`f${40 - cache.size}`);           // the oldest went first
    cache.pin('f39'); cache.budgetBytes = 0; cache.evict();
    expect(cache.keys()).toEqual(['f39']);                          // a frame a card shows stays
    cache.unpin('f39');
    expect(cache.size).toBe(0);
  });

  it('a cleared cache refuses a load that was in flight (the restore path)', async () => {
    let release!: () => void;
    const cache = new SpriteTextureCache({ load: () => new Promise(r => { release = () => r({ width: 8, height: 8 }); }) });
    const p = cache.load('late');
    cache.clear(); release();
    await expect(p).rejects.toThrow('sprite cache cleared during load');
    expect(cache.size).toBe(0);
  });

  it('keeps the tile below both boots on selection and when reduced motion changes', async () => {
    const { board, scene } = mount();
    board.setPosition(positionAfter(0), rules);
    const pawn = [...scene.pieces].find(p => p.square === 12)!;
    board.select(12, [20], []);
    expect(scene.focusedTile).toBe(12);
    await settle(scene);
    expect(scene.tileLift).toBe(12);
    expect(pawn.root.position.y).toBeGreaterThan(0);
    board.setMotion('normal', true);
    expect(scene.focusedTile).toBe(12);
    expect(scene.tileLift).toBeNull();
    expect(pawn.root.position.y).toBe(0);
    board.select(11, [19], []);
    expect(scene.tileLift).toBeNull();
    expect(scene.focusedTile).toBe(11);
    board.select(null);
    expect(scene.focusedTile).toBeNull();
    board.dispose();
  });

  it('reduced motion propagates to scene, pieces and states, and back', async () => {
    const { board, scene, states } = mount();
    const pos = positionAfter(4);
    board.setPosition(pos, rules);
    board.setMotion('normal', true);
    expect(scene.reducedMotion).toBe(true);
    for (const p of scene.pieces) expect(p.reducedMotion).toBe(true);
    const white = squaresOf(pos, 0);
    board.showEffect('frozen', white[1], 2); board.showEffect('protected', white[3], 2);
    expect(states.children.length).toBe(2);
    expect(await settle(scene)).toBeLessThan(600);                 // reduced: freeze and ward come to rest at once
    board.setMotion('normal', false);
    expect(scene.reducedMotion).toBe(false);
    for (const p of scene.pieces) expect(p.reducedMotion).toBe(false);
    board.setMotion('fast', null);                                  // null: read the media query (absent in node: off)
    expect(scene.reducedMotion).toBe(false);
    board.clearEffect();
    expect(await settle(scene)).toBeLessThan(600);
    expect(scene.tick()).toBe(false);
    board.dispose();
  });

  it('a lost context rebuilds on restore and reports art error only if it stays lost', async () => {
    const onArtError = vi.fn();
    const { board, scene, onArtError: err } = mount(onArtError);
    const pos = positionAfter(2);
    board.setPosition(pos, rules);
    board.showEffect('frozen', squaresOf(pos, 0)[1], 2);
    const before = new Set(scene.pieces);
    scene.opts.onContextLost!();
    expect(vi.getTimerCount()).toBe(1);
    scene.opts.onContextRestored!();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(err).not.toHaveBeenCalled();
    expect(scene.pieces.size).toBe(occupied(pos));
    for (const p of scene.pieces) expect(before.has(p)).toBe(false);   // every card is new (fresh GPU state)
    expect(scene.boardGroup.getObjectByName('paper-states')!.children.length).toBe(1);

    scene.opts.onContextLost!();
    vi.advanceTimersByTime(3000);
    expect(err).toHaveBeenCalledWith('webgl-context-lost');
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a hidden page holds the lost-context report until the page shows again', () => {
    const { board, scene, onArtError: err } = mount(vi.fn());
    try {
      page.hidden = true; page.fire('visibilitychange');
      scene.opts.onContextLost!();
      vi.advanceTimersByTime(10000);
      expect(err).not.toHaveBeenCalled();                          // a phone restores the context when the page comes back
      page.hidden = false; page.fire('visibilitychange');
      vi.advanceTimersByTime(2999);
      expect(err).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(err).toHaveBeenCalledExactlyOnceWith('webgl-context-lost');
    } finally { page.hidden = false; board.dispose(); }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dispose frees the shared frames on its own renderer once and keeps them decoded; an older board leaves a newer board alone', async () => {
    const cache = sharedSpriteCache();
    const older = mount(), newer = mount();
    newer.board.setPosition(positionAfter(0), rules);
    await settle(newer.scene, 120);
    const textures = cache.keys().map(k => cache.get(k)!.texture);
    expect(textures.length).toBeGreaterThan(0);
    let freed = 0;
    for (const t of textures) t.addEventListener('dispose', () => freed++);
    older.board.dispose();
    expect([freed, cache.renderer]).toEqual([0, newer.scene.renderer]);
    newer.board.dispose();
    expect([freed, cache.renderer, cache.size]).toEqual([textures.length, null, textures.length]);
  });

  it('dispose is idempotent and every later call is a safe no-op', async () => {
    const { board, scene, runtime } = mount();
    const pos = positionAfter(1);
    board.setPosition(pos, rules);
    board.dispose(); board.dispose();
    expect(runtime.dispose).toHaveBeenCalledOnce();
    expect(() => {
      board.select(squaresOf(pos, 0)[0], [], []); board.mark(null as unknown as PlainMarks); board.highlight({}); board.flip(true); board.setMotion('off', true);
      board.skip(); board.pause(); board.resume(); board.clearEffect();
    }).not.toThrow();
    expect(scene.tick()).toBe(false);
    expect([scene.pieces.size, vi.getTimerCount(), page.listenerCount]).toEqual([0, 0, 0]);
  });

  it('plays refusal shudder on immovable piece selection and checkmate crown-flutter on king fall, then settles to zero ticks', async () => {
    const onKingImpact = vi.fn();
    const { board, scene } = mount(vi.fn(), { armourSounds: false, sceneHooks: { onKingImpact } });
    const pos = positionAfter(0);
    board.setPosition(pos, rules);
    // a1 rook (square 0) has no legal moves at start: selecting it triggers the 180 ms horizontal shudder
    const rook = [...scene.pieces].find(p => p.square === 0)!;
    const x0 = rook.root.position.x;
    board.select(0, [], []);
    scene.tick(0.03);
    expect(Math.abs(rook.root.position.x - x0)).toBeGreaterThan(1e-3);
    await settle(scene);
    expect(rook.root.position.x).toBeCloseTo(x0, 6);
    expect(scene.tick()).toBe(false);

    // checkmate king fall plays bow + crown-flutter VFX and settles cleanly
    const kingSq = squaresOf(pos, 1).find(s => (pos.board[s] & 15) === 6)!;
    const fall = board.play({ kind: 'fall', square: kingSq });
    for (let i = 0; i < 90; i++) { scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(33); }
    await fall;
    await settle(scene);
    expect(scene.tick()).toBe(false);
    // the land beat: the play screen's impact once, a 0.75 thump and a dip on the king's tile
    expect(onKingImpact.mock.calls).toEqual([[kingSq, true]]);
    expect([scene.kicks, scene.dips]).toEqual([[0.75], [kingSq]]);
    // the play screen's hold stops the scene's ticks, then lets them go on
    board.pause(); expect(scene.paused).toBe(true);
    board.resume(); expect(scene.paused).toBe(false);
    board.dispose();
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('painted collapses and bows (mounted, the real painted.json)', () => {
  const index = JSON.parse(readFileSync(join(__dirname, '../../../public/moments/painted.json'), 'utf8'));
  const moments = () => createMomentIndex({ base: '/moments/', fetchIndex: async () => index });
  const idOf = (key: string) => `moment-${key.replaceAll('/', '-')}`;
  async function playOut(board: ReturnType<typeof mount>['board'], scene: Fake, action: Parameters<ReturnType<typeof mount>['board']['play']>[0], after?: Position, dt = 1 / 30) {
    let done = false;
    const played = board.play(action, after).then(r => { done = true; return r; });
    for (let i = 0; i < 600 && !done; i++) { scene.tick(dt); await vi.advanceTimersByTimeAsync(Math.round(dt * 1000)); }
    const result = await played;
    await settle(scene);
    return result;
  }

  it('a capture plays the victim\'s collapse sheet at the contact, at its own height, with no geometric death; the board then rests', async () => {
    let pos = positionAfter(0), capture;
    for (let n = 1; n < 60 && !capture; n++) {
      pos = positionAfter(n);
      capture = rules.legalMoves(pos).find(m => m.captures.length === 1 && !m.power && m.drop === undefined && m.from !== m.to && !m.selfRemove && !m.shove);
    }
    expect(capture).toBeDefined();
    const onCaptureContact = vi.fn(() => true);
    const { board, scene } = mount(vi.fn(), { armourSounds: false, sceneHooks: { onCaptureContact }, moments: moments() });
    board.setPosition(pos, rules);
    const victim = [...scene.pieces].find(p => p.square === capture!.captures[0])!;
    const height = victim.height, key = collapseKey(pieceNameOf(victim.pieceCode), colorOf(victim.pieceCode) ? 'black' : 'white');
    const banks: string[] = [], cells: number[] = [], heights: number[] = [];
    const real = AnimatedPaperPiece.prototype.triggerCollapse;
    vi.spyOn(AnimatedPaperPiece.prototype, 'triggerCollapse').mockImplementation(function (this: Card, ...a: Parameters<Card['triggerCollapse']>) {
      banks.push(a[0].id); expect(onCaptureContact).toHaveBeenCalledTimes(1); return real.apply(this, a);
    });
    const geometric = vi.spyOn(AnimatedPaperPiece.prototype, 'triggerDefeat');
    const realUpdate = victim.update.bind(victim);
    victim.update = (dt: number) => { const r = realUpdate(dt); if (victim.currentCell >= 0) { if (cells.at(-1) !== victim.currentCell) cells.push(victim.currentCell); heights.push(victim.height); } return r; };
    await playOut(board, scene, capture!);
    expect(banks).toEqual([idOf(key)]);
    expect(geometric).not.toHaveBeenCalled();
    expect(cells.length).toBeGreaterThan(8);                              // the painted frames play, in order
    expect(cells).toEqual([...cells].sort((x, y) => x - y));
    expect(cells.at(-1)).toBe(index[key].frames.at(-1)[1]);
    for (const h of heights) expect(h).toBeCloseTo(height, 9);            // never a size jump
    expect([...scene.pieces].some(p => p.square === -1)).toBe(false);
    expect(scene.tick()).toBe(false);                                     // 0 draws at rest
    board.dispose();
  });

  it('a Paladin that gives itself up plays its own collapse, and its victim plays one too', async () => {
    const { K: KING, L: PALADIN, N: KNIGHT } = await import('../../rules/engine');
    const kamikaze = new GameRules({ ...rules.rules, paladinKamikaze: 'always', paladinReturn: false });
    const pal = structuredClone(rules.startPosition('RNBQKBNR')); pal.board.fill(0); pal.board[4] = KING; pal.board[60] = KING | 16; pal.board[27] = PALADIN; pal.board[43] = KNIGHT | 16;
    const move = kamikaze.legalMoves(pal).find(m => m.from === 27 && !!m.selfRemove)!;
    const { board, scene } = mount(vi.fn(), { armourSounds: false, moments: moments() });
    board.setPosition(pal, kamikaze);
    const banks: string[] = [];
    const real = AnimatedPaperPiece.prototype.triggerCollapse;
    vi.spyOn(AnimatedPaperPiece.prototype, 'triggerCollapse').mockImplementation(function (this: Card, ...a: Parameters<Card['triggerCollapse']>) { banks.push(a[0].id); return real.apply(this, a); });
    const self = vi.spyOn(AnimatedPaperPiece.prototype, 'triggerSelfRemoval');
    const after = kamikaze.makeMove(pal, move);
    await playOut(board, scene, move, after);
    expect(banks).toEqual([idOf('collapse/knight/black'), idOf('collapse/paladin/white')]);
    expect(self).not.toHaveBeenCalled();
    expect(scene.pieces.size).toBe(occupied(after));
    expect(scene.tick()).toBe(false);
    board.dispose();
  });

  it('the mated King bows on his painted sheet, kneels at the impact beat and stays on his knee until an undo or a new game', async () => {
    const plain = new GameRules();
    let mate = plain.startPosition('RNBQKBNR'), undone = mate, last;
    for (const [from, to] of [[13, 21], [52, 36], [14, 30], [59, 31]]) {   // f3 e5 g4 Qh4#: the White king on e1 is mated
      undone = mate; last = plain.legalMoves(mate).find(m => m.from === from && m.to === to && !m.power)!; mate = plain.makeMove(mate, last);
    }
    const key = 'bow/spirit/white', last_cell = index[key].frames.at(-1)[1], url = '/moments/' + index[key].image;
    sharedSpriteCache().clear();
    const onKingImpact = vi.fn();
    const { board, scene } = mount(vi.fn(), { armourSounds: false, sceneHooks: { onKingImpact }, moments: moments() });
    // the mating move loads his bow's sheet while it plays
    board.setPosition(undone, plain);
    await playOut(board, scene, last!, mate);
    expect(sharedSpriteCache().has(url)).toBe(true);
    const king = [...scene.pieces].find(p => p.square === 4)!;
    const standing = king.currentBank!.id, height = king.height;
    const fall = vi.spyOn(AnimatedPaperPiece.prototype, 'driveFall');
    let tick = 0, impactTick = -1, maxLean = 0;
    const played = board.play({ kind: 'fall', square: 4 });
    for (let i = 0; i < 160; i++) {
      scene.tick(1 / 60); tick++; await vi.advanceTimersByTimeAsync(17);
      maxLean = Math.max(maxLean, Math.abs(king.leanAngle));
      if (king.currentBank?.id.startsWith(idOf(key))) expect(king.height).toBeCloseTo(height, 9);
      if (impactTick < 0 && onKingImpact.mock.calls.length) impactTick = tick;
    }
    await played; await settle(scene);
    expect(fall).not.toHaveBeenCalled();                                    // no fall on the lean curve
    expect(maxLean).toBe(0);                                                // the painting kneels, the card stands
    expect(impactTick).toBeGreaterThan(45);                                 // the knee: BOW_KNEEL of 1400 * 1.5 ms
    expect(impactTick).toBeLessThan(65);
    expect(onKingImpact.mock.calls).toEqual([[4, true]]);
    const kneels = () => { expect(king.currentBank!.id).toBe(`${idOf(key)}:end`); expect(king.currentCell).toBe(last_cell); expect(king.leanAngle).toBe(0); };
    kneels();
    expect(scene.tick()).toBe(false);                                       // at rest: no frames
    board.skip(); board.setPosition(mate, plain); await settle(scene); kneels();
    board.setSymbols(undefined); await settle(scene); kneels();
    expect(scene.tick()).toBe(false);
    // An undo stands him up as himself; a mate that has not been played yet stands too.
    board.setPosition(undone, plain); await settle(scene);
    expect(king.currentBank!.id).toBe(standing);
    expect(king.currentCell).toBe(-1);
    // Returning from Review restores the last cell without another blow or sound.
    board.setPosition(mate, plain);
    const restored = board.play({ kind: 'fall', square: 4, still: true });
    await vi.advanceTimersByTimeAsync(50); await restored; await flush(); scene.tick();
    kneels();
    expect(onKingImpact).toHaveBeenCalledOnce();
    expect(scene.tick()).toBe(false);
    board.setPosition(undone, plain); await settle(scene);
    // Reduced motion: the last bowed frame at once, with no motion.
    board.setPosition(mate, plain);
    expect(king.currentBank!.id).toBe(standing);
    board.setMotion('normal', true);
    const still = board.play({ kind: 'fall', square: 4 });
    await vi.advanceTimersByTimeAsync(50); await still; await flush(); scene.tick();
    kneels();
    expect(onKingImpact.mock.calls.at(-1)).toEqual([4, false]);
    expect(scene.tick()).toBe(false);
    board.setPosition(plain.startPosition('RNBQKBNR'), plain); await settle(scene);   // a new game
    expect([...scene.pieces].some(p => p.currentBank?.id.startsWith('moment-'))).toBe(false);
    board.dispose();
  });

  it('a pack whose sheet does not load keeps the old deaths: the King falls flat and lies as his painted figure', async () => {
    const { board, scene } = mount(vi.fn(), { moments: createMomentIndex({ base: '/moments/', fetchIndex: async () => { throw new Error('offline'); } }) });
    const plain = new GameRules();
    let mate = plain.startPosition('RNBQKBNR');
    for (const [from, to] of [[13, 21], [52, 36], [14, 30], [59, 31]]) mate = plain.makeMove(mate, plain.legalMoves(mate).find(m => m.from === from && m.to === to && !m.power)!);
    board.setPosition(mate, plain);
    const king = [...scene.pieces].find(p => p.square === 4)!;
    const played = board.play({ kind: 'fall', square: 4 });
    for (let i = 0; i < 120; i++) { scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(33); }
    await played; await settle(scene);
    expect(Math.abs(king.leanAngle - FLAT_LEAN)).toBeLessThan(1e-6);
    expect(king.currentCell).toBe(-1);
    board.dispose();
  });
});

describe('painted turns on every movement path (mounted)', () => {
  const FACING8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  /** A full painted set for any character: 8 turn banks round the compass, an idle facing SE, a walk, a leap and an attack per facing. */
  function paintedSet(character: string, army: string): RuntimeBank[] {
    const b = (id: string, kind: string, from: string, to: string, durationMs: number, n: number, extra: Partial<RuntimeBank> = {}): RuntimeBank => ({
      id: `${army}-${character}-${id}`, character, army, kind, from, to, facing: to, durationMs,
      frames: Array.from({ length: n }, (_, i) => ({ url: `assets/${army}-${character}-${id}-${i}.webp`, timeMs: Math.round((i * durationMs) / Math.max(1, n - 1)) })),
      pivot: [192, 382], canvasSize: [384, 384], bodyHeightPx: 300, registrationHeightPx: 300, ...extra,
    });
    return [
      ...FACING8.map((f, i) => b(`turn-${f}`, 'turn', f, FACING8[(i + 1) % 8], 120, 3)),
      b('idle-SE', 'idle', 'SE', 'SE', 400, 4),
      ...FACING8.flatMap(f => [b(`move-${f}`, 'move', f, f, 400, 4, { strideSquares: 1 }), b(`movement-${f}`, 'movement', f, f, 400, 4), b(`attack-${f}`, 'attack', f, f, 400, 4, { contactMs: 200 })]),
    ];
  }
  it('holds a ready pose without looping, discards a stale tap and snaps under reduced motion', async () => {
    hoisted.bankSet = (character, army) => [{ ...paintedSet(character, army).find(b => b.kind === 'idle')!, id: army + '-idle-crouch-shield' }];
    const { board, scene, element } = mount();
    board.setPosition(positionAfter(0), rules);
    await flush();
    const at = (sq: number) => [...scene.pieces].find(p => p.square === sq)!;
    const before = at(12).root.position.z;
    board.select(11, [19], []);
    board.select(12, [20], []);
    await flush();
    expect(await settle(scene)).toBeLessThan(100);
    expect(scene.tick()).toBe(false);
    expect(at(11).currentBank!.id).toBe('white-still');
    expect(at(12).currentBank!.id).toBe('ready-white-idle-crouch-shield');
    expect(at(12).root.position.z).toBeGreaterThan(before);
    const final = at(12).currentBank!.frames[0].url;
    board.select(null);
    await settle(scene);
    expect(at(12).root.position.z).toBeCloseTo(before, 3);
    expect(at(12).currentBank!.id).toBe('white-still');
    board.setMotion('normal', true);
    board.select(12, [20], []);
    await flush();
    scene.tick();
    expect(at(12).currentBank!.frames[0].url).toBe(final);
    expect(scene.tick()).toBe(false);
    board.dispose();
    expect(element.dataset.readyPiece).toBeUndefined();
  });

  /** Each turn() call: the card, its route length and the bank it hands off to. */
  function recordTurns() {
    const spy = vi.spyOn(AnimatedPaperPiece.prototype, 'turn');
    return (card: Card) => spy.mock.calls.flatMap((args, i) => (spy.mock.contexts[i] === card ? [{ routeLen: args[0]?.length ?? 0, rest: args[1] }] : []));
  }
  /** A painted turn toward a facing: a real route that hands off to a walk, a leap, or the held last pose. */
  const towards = (calls: ReturnType<ReturnType<typeof recordTurns>>) => calls.filter(c => c.routeLen > 0 && c.rest?.kind !== 'still');
  /** A painted turn back to rest: a real route that ends on the card's still. */
  const backs = (calls: ReturnType<ReturnType<typeof recordTurns>>) => calls.filter(c => c.routeLen > 0 && c.rest?.kind === 'still');
  const blank = () => { const p = structuredClone(rules.startPosition('RNBQKBNR')); p.board.fill(0); return p; };

  async function playOut(pos: Position, move: ReturnType<typeof rules.legalMoves>[number], context: InstanceType<typeof GameRules>) {
    const after = context.makeMove(pos, move);
    const { board, scene } = mount(vi.fn(), { armourSounds: false });
    board.setPosition(pos, context);
    await flush();                                                    // the painted sets load
    const cards = new Map([...scene.pieces].map(p => [p.square, p] as const));
    const highest = new Map<Card, number>();
    let done = false;
    const played = board.play(move, after).then(r => { done = true; return r; });
    for (let i = 0; i < 600 && !done; i++) {
      scene.tick(1 / 30); await vi.advanceTimersByTimeAsync(33);
      for (const p of scene.pieces) highest.set(p, Math.max(highest.get(p) ?? -Infinity, p.root.position.y));
    }
    const result = await played;
    await settle(scene);
    return { board, scene, after, result, cards, highest };
  }

  it('castling: the rook turns, walks and turns back beside the king', async () => {
    const { K: KING, R: ROOK } = await import('../../rules/engine');
    hoisted.bankSet = paintedSet;
    const turns = recordTurns(), plays = vi.spyOn(AnimatedPaperPiece.prototype, 'play');
    const classic = new GameRules({ ...rules.rules, classicChess: true });
    const pos = blank(); pos.board[4] = KING; pos.board[7] = ROOK; pos.board[60] = KING | 16; pos.castle = 1;
    const move = classic.legalMoves(pos).find(m => m.castle?.from === 7);
    expect(move).toBeDefined();
    const { board, scene, result, cards } = await playOut(pos, move!, classic);
    const rook = cards.get(7)!, king = cards.get(4)!;
    expect(result.skipped).toBe(false);
    for (const card of [rook, king]) {
      const calls = turns(card);
      expect(towards(calls).length).toBeGreaterThan(0);
      expect(backs(calls).length).toBeGreaterThan(0);
      expect(calls.indexOf(towards(calls)[0])).toBeLessThan(calls.indexOf(backs(calls).at(-1)!));
    }
    expect(towards(turns(rook))[0].rest?.kind).toBe('move');                     // it turns into its walk
    expect(plays.mock.calls.some((args, i) => plays.mock.contexts[i] === rook && args[0].kind === 'move')).toBe(true);
    expect([rook.square, king.square]).toEqual([move!.castle!.to, move!.to]);
    expect(scene.tick()).toBe(false);
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('maester swap: both cards turn, fly on separate arcs and turn back', async () => {
    const { K: KING, M: MAESTER, N: KNIGHT } = await import('../../rules/engine');
    hoisted.bankSet = paintedSet;
    const turns = recordTurns();
    const pos = blank(); pos.board[4] = KING; pos.board[60] = KING | 16; pos.board[27] = MAESTER; pos.board[28] = KNIGHT;
    const move = rules.legalMoves(pos).find(m => m.from === 27 && m.to === 28 && m.swap);
    expect(move).toBeDefined();
    const { board, scene, result, cards, highest } = await playOut(pos, move!, rules);
    const maester = cards.get(27)!, knight = cards.get(28)!;
    expect(result.skipped).toBe(false);
    for (const card of [maester, knight]) {
      expect(towards(turns(card)).length).toBeGreaterThan(0);
      expect(backs(turns(card)).length).toBeGreaterThan(0);
    }
    expect(highest.get(maester)!).toBeGreaterThan(highest.get(knight)! + TILE_SIZE * 0.2);   // the high arc and the low arc
    expect(highest.get(knight)!).toBeGreaterThan(BOARD_Y + TILE_SIZE * 0.1);
    expect([maester.square, knight.square]).toEqual([28, 27]);
    expect(scene.tick()).toBe(false);
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('paladin sacrifice: it turns to strike and folds away without turning back', async () => {
    const { K: KING, L: PALADIN, N: KNIGHT } = await import('../../rules/engine');
    hoisted.bankSet = paintedSet;
    const turns = recordTurns();
    const kamikaze = new GameRules({ ...rules.rules, paladinKamikaze: 'always', paladinReturn: false });
    const pos = blank(); pos.board[4] = KING; pos.board[60] = KING | 16; pos.board[27] = PALADIN; pos.board[43] = KNIGHT | 16;
    const move = kamikaze.legalMoves(pos).find(m => m.from === 27 && !!m.selfRemove);
    expect(move).toBeDefined();
    const { board, scene, after, cards } = await playOut(pos, move!, kamikaze);
    const paladin = cards.get(27)!;
    expect(towards(turns(paladin)).length).toBeGreaterThan(0);
    expect(backs(turns(paladin))).toEqual([]);
    expect(after.board[43]).toBe(0);
    expect(scene.pieces.has(paladin)).toBe(false);                    // it folded off the board
    expect([...scene.pieces].some(p => p.square === -1)).toBe(false);
    board.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The subsystems on their own: a scene host with plain cards (as PaperMarks.test.ts and PaperPicker.test.ts build it)
// ---------------------------------------------------------------------------------------------------------------
const sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
const createCanvas = (w: number, h: number) => stubCanvas(w, h) as unknown as HTMLCanvasElement;
function card(square: number, flipped: boolean) {
  const root = new THREE.Group(), hingeGroup = new THREE.Group(), width = TILE_SIZE * 0.62, height = TILE_SIZE;
  const cardMesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0), new THREE.MeshBasicMaterial());
  hingeGroup.add(cardMesh); root.add(hingeGroup);
  const handle = { square, pieceCode: 1, root, hingeGroup, cardMesh, height, width,
    setFlash: vi.fn(), setTint: vi.fn(), setLift: vi.fn(), setLean: vi.fn(), triggerTremble: vi.fn(),
    setWorldPos: (x: number, y: number, z: number) => root.position.set(x, y, z + 0.1),
    triggerHitFallFoldSlide: async () => {}, dispose: vi.fn() };
  const { x, z } = squareToWorld(square, flipped); handle.setWorldPos(x, BOARD_Y, z);
  return handle;
}
function host(squares: number[] = []) {
  const scene = new THREE.Scene(), boardGroup = new THREE.Group(); scene.add(boardGroup);
  const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial()); boardGroup.add(boardPlane);
  const camera = new THREE.PerspectiveCamera(35, 960 / 1020, 0.5, 200), p = THREE.MathUtils.degToRad(56);
  camera.position.set(0, 42 * Math.sin(p), 42 * Math.cos(p)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const pieces = new Map<number, ReturnType<typeof card>>();
  const h = {
    scene, camera, boardGroup, boardPlane, flipped: false, isPhone: false, reducedMotion: false,
    renderer: {} as THREE.WebGLRenderer, paper: { map: new THREE.Texture(), normalMap: new THREE.Texture(), sheet: {} as HTMLCanvasElement },
    profile: {} as import('./types').DeviceProfile,
    setTileLift: vi.fn(), setBoardRecoil: vi.fn(), requestRender: vi.fn(),
    getPiece: (s: number) => pieces.get(s), allPieces: () => pieces.values(),
    /** Flip as PaperBoardScene does: every card to its square's new place. */
    flip(on: boolean) { h.flipped = on; for (const c of pieces.values()) { const w = squareToWorld(c.square, on); c.setWorldPos(w.x, BOARD_Y, w.z); } scene.updateMatrixWorld(true); },
  };
  for (const s of squares) { const c = card(s, false); pieces.set(s, c); boardGroup.add(c.root); }
  scene.updateMatrixWorld(true);
  return { host: h, pieces, camera };
}
const ndc = (camera: THREE.Camera, x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z).project(camera); return [v.x, v.y] as const; };
const state = (kind: BoardState['kind'], square: number): BoardState => ({ key: `${kind}:0:${square}:1:`, kind, owner: 0, sq: square, code: 1, turns: 1 });

describe('64-square coordinate and flip symmetry', () => {
  it('squareToWorld and worldToSquare round-trip every square, both ways up, and flip mirrors through the centre', () => {
    for (const flipped of [false, true]) for (let s = 0; s < 64; s++) {
      const w = squareToWorld(s, flipped);
      expect(worldToSquare(w.x, w.z, flipped)).toBe(s);
      for (const [dx, dz] of [[-0.49, -0.49], [0.49, 0.49], [-0.49, 0.49], [0.49, -0.49]]) expect(worldToSquare(w.x + dx * TILE_SIZE, w.z + dz * TILE_SIZE, flipped)).toBe(s);
      const m = squareToWorld(s, !flipped);
      expect([m.x, m.z]).toEqual([-w.x, -w.z]);
    }
    expect(worldToSquare(BOARD_SIZE, 0, false)).toBeNull();
  });

  it('the picker hits every empty square and every card after repeated flips', () => {
    const all = Array.from({ length: 64 }, (_, s) => s);
    const empty = host(), full = host(all);
    const pick = new PaperPicker(empty.host), pickFull = new PaperPicker(full.host);
    for (let k = 0; k < 6; k++) {
      const flipped = k % 2 === 1;
      empty.host.flip(flipped); full.host.flip(flipped);
      for (let s = 0; s < 64; s++) {
        const w = squareToWorld(s, flipped);
        expect(pick.pickNdc(...ndc(empty.camera, w.x, BOARD_Y, w.z))).toEqual({ square: s, via: 'ground' });
        const c = full.pieces.get(s)!;
        expect(pickFull.pickNdc(...ndc(full.camera, c.root.position.x, c.height * 0.9, c.root.position.z))).toEqual({ square: s, via: 'piece' });
      }
    }
  });
});

describe('zero draws at rest', () => {
  it('PaperMarks, PaperStates and PaperVfx settle to false and stay false', () => {
    const { host: h } = host([sq('d5'), sq('e4'), sq('c3')]);
    const marks = new PaperMarks(h, { createCanvas }), states = new PaperStates(h, { createCanvas });
    const log = { built: 0 };
    const stub = () => { log.built++; return { update() {}, release() {}, dispose() {} }; };
    const vfx = new PaperVfx(h, { primitives: Object.fromEntries(['star', 'bolt', 'ribbon', 'stack', 'bits', 'puffs', 'slash', 'shock'].map(k => [k, stub])) });
    expect([states.step(1 / 60), vfx.update(1 / 60)]).toEqual([false, false]);   // nothing shown: no frames

    marks.setMarks(ring(sq('d5')));
    states.sync([state('ward', sq('e4'))]);
    vfx.play('paper-lunge', { fromSquare: sq('d5'), toSquare: sq('e4'), victim: h.getPiece(sq('e4')) });
    let frames = 0;
    while ((states.step(1 / 60) || vfx.update(1 / 60)) && frames < 1200) frames++;
    expect(frames).toBeLessThan(1200);
    for (let i = 0; i < 30; i++) expect([states.step(1 / 60), vfx.update(1 / 60)]).toEqual([false, false]);
    expect(log.built).toBeGreaterThan(0);

    // holy light breathes and freeze drifts flakes by design (normal motion); taking them off returns to rest
    states.sync([state('holy-light', sq('c3'))]);
    expect(states.step(1 / 60)).toBe(true);
    states.sync([]);                                                // an animated sync: the light fades (a short release)
    expect(states.size).toBe(0);
    frames = 0;
    while (states.step(1 / 60) && frames < 600) frames++;
    expect(frames).toBeLessThan(600);
    for (let i = 0; i < 30; i++) expect(states.step(1 / 60)).toBe(false);
    expect(states.root.visible).toBe(false);
    marks.setMarks(null);
    expect(marks.drawCalls()).toBe(0);
    marks.dispose(); states.dispose(); vfx.dispose();
  });

  it('under reduced motion every state settles at once', () => {
    const { host: h } = host([sq('e4'), sq('c3'), sq('f6')]);
    h.reducedMotion = true;
    const states = new PaperStates(h, { createCanvas });
    states.sync([state('freeze', sq('e4')), state('holy-light', sq('c3')), state('ward', sq('f6'))]);
    expect(states.size).toBe(3);
    expect(states.step(1 / 60)).toBe(false);
    states.dispose();
  });
});

describe('dispose safety', () => {
  it('disposing twice is idempotent; sync / step / setMarks / update are no-ops after', () => {
    const { host: h, pieces } = host([sq('d5'), sq('e4')]);
    const marks = new PaperMarks(h, { createCanvas }), states = new PaperStates(h, { createCanvas }), vfx = new PaperVfx(h, { primitives: {} });
    const picker = new PaperPicker(h), el = stubCanvas();
    picker.listen(() => {}, () => ({ selected: null }), el as unknown as HTMLElement);
    marks.setMarks(ring(sq('d5'))); states.sync([state('ward', sq('e4')), state('holy-light', sq('d5'))]);
    const disposed = { geo: 0, mat: 0 };
    h.boardGroup.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || o === h.boardPlane || [...pieces.values()].some(p => p.cardMesh === o)) return;
      m.geometry.addEventListener('dispose', () => { disposed.geo++; });
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.addEventListener('dispose', () => { disposed.mat++; }); });

    for (let i = 0; i < 2; i++) { marks.dispose(); states.dispose(); vfx.dispose(); picker.dispose(); }
    expect(disposed.geo).toBeGreaterThan(0);
    expect(disposed.mat).toBeGreaterThan(0);
    expect(el.listenerCount).toBe(0);
    expect(h.boardGroup.children.filter(o => o.name === 'paper-states' || o.name === 'paper-vfx' || o === marks.root)).toEqual([]);
    for (const p of pieces.values()) expect(p.setTint.mock.calls.at(-1)?.[0]).toBeNull();   // tints restored

    const renders = h.requestRender.mock.calls.length;
    marks.setMarks(ring(sq('e4'))); states.sync([state('freeze', sq('d5'))]);
    expect([states.step(1 / 60), vfx.update(1 / 60), states.size, marks.drawCalls()]).toEqual([false, false, 0, 0]);
    expect(h.requestRender.mock.calls.length).toBe(renders);
    expect(() => vfx.play('paper-lunge', { fromSquare: sq('d5'), toSquare: sq('e4') })).toThrow('PaperVfx is disposed');
    expect(() => vfx.clear()).not.toThrow();
  });

  it('a card disposed twice frees its GPU state once and no longer asks for frames', async () => {
    const cache = new SpriteTextureCache({ load: async () => ({ width: 384, height: 384 }) });
    const bank: RuntimeBank = { id: 'w-still', character: 'pawn', army: 'white', kind: 'still', from: 'SE', to: 'SE', facing: 'SE', durationMs: 1,
      frames: [{ url: '/ui/pieces/pawn-w.webp', timeMs: 0 }], pivot: [192, 380], canvasSize: [384, 384], bodyHeightPx: 300, registrationHeightPx: 300 };
    const piece = new AnimatedPaperPiece({ square: 12, pieceCode: 1, bank, cache, paper: { map: new THREE.Texture(), normalMap: new THREE.Texture(), sheet: {} as HTMLCanvasElement } });
    for (let i = 0; i < 10; i++) { piece.update(1 / 60); await flush(); }
    expect(cache.keys()).toEqual(['/ui/pieces/pawn-w.webp']);
    cache.budgetBytes = 0; cache.evict();
    expect(cache.size).toBe(1);                                     // pinned while the card shows it
    piece.dispose(); piece.dispose();
    expect(cache.size).toBe(0);                                     // unpinned once, then evicted
    expect(piece.update(1 / 60)).toBe(false);
  });
});
