import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HIT_RING, PLAIN as C, type PlainMarks } from '../plain-marks';
import { cueInStone } from '../lands/stone';
import { PaperMarks, TUNE, drawInkSheet, highlightsToPlainMarks, isLightSquare, lastMoveWash, planMarks } from './PaperMarks';
import { BOARD_SIZE, BOARD_Y, PAPER_BG, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';

// PaperBoardScene's pure helpers (coordinates, page colour); its kit needs Canvas2D, so the kit is a stub here
vi.mock('./lib/paperkit-3d.js', () => ({ paperMaterial: () => ({}), paperLights: () => ({}), paperTextures: () => ({}), enableSoftShadows: () => true, PaperPost: class {}, PAPER_LIGHT: {} }));
const { coordLabel, pageColorOf } = await import('./PaperBoardScene');

type Rgb = [number, number, number];
/** A hex colour as display-space (sRGB) 0..1 channels; THREE.Color would hold it linear. */
const rgb = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
/** WCAG contrast of two sRGB colours. */
function contrast(a: Rgb, b: Rgb): number {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = (c: Rgb) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** A canvas source-over blend (display space), as the ink sheet prints it. */
const over = (base: string, fill: string, alpha: number): Rgb => rgb(base).map((c, i) => c + (rgb(fill)[i] - c) * alpha) as Rgb;

const sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;

/** A 2D context that records fills (style, alpha) and ignores the rest. */
function stubContext() {
  const fills: { style: unknown; alpha: number }[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '#000' };
  const ctx = new Proxy(state, {
    get(t, k: string) {
      if (k === 'fills') return fills;
      if (k === 'fill') return () => fills.push({ style: t.fillStyle, alpha: t.globalAlpha as number });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
  return ctx as unknown as CanvasRenderingContext2D & { fills: typeof fills };
}
const createCanvas = (w: number, h: number) => {
  const ctx = stubContext();
  return { width: w, height: h, getContext: () => ctx } as unknown as HTMLCanvasElement;
};

function piece(square: number, height: number, flipped: boolean): PaperPieceHandle {
  const root = new THREE.Group(), hingeGroup = new THREE.Group(), width = TILE_SIZE * 0.62;
  const cardMesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0), new THREE.MeshBasicMaterial());
  hingeGroup.add(cardMesh); root.add(hingeGroup);
  const { x, z } = squareToWorld(square, flipped);
  root.position.set(x, BOARD_Y, z + 0.1);
  return { square, pieceCode: 1, root, hingeGroup, cardMesh, height, width,
    setFlash: vi.fn(), setTint: vi.fn(), setLift: vi.fn(), setLean: vi.fn(), setWorldPos: vi.fn(), triggerTremble: vi.fn(),
    triggerHitFallFoldSlide: async () => {}, dispose: vi.fn() };
}
function host({ flipped = false, isPhone = false, layout = [] as [string, number][] } = {}) {
  const scene = new THREE.Scene(), boardGroup = new THREE.Group(); scene.add(boardGroup);
  const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE).rotateX(-Math.PI / 2)); boardGroup.add(boardPlane);
  const camera = new THREE.PerspectiveCamera(35, 960 / 1020, 0.5, 200), p = THREE.MathUtils.degToRad(56);
  camera.position.set(0, 42 * Math.sin(p), 42 * Math.cos(p)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const pieces = new Map<number, PaperPieceHandle>();
  for (const [name, h] of layout) { const pc = piece(sq(name), h, flipped); pieces.set(pc.square, pc); boardGroup.add(pc.root); }
  scene.updateMatrixWorld(true);
  const h = {
    scene, camera, boardGroup, boardPlane, flipped, isPhone, reducedMotion: false,
    renderer: {} as THREE.WebGLRenderer, paper: {} as PaperSceneHost['paper'], profile: {} as PaperSceneHost['profile'],
    setTileLift: vi.fn(), setBoardRecoil: vi.fn(), requestRender: vi.fn(),
    getPiece: (s: number) => pieces.get(s), allPieces: () => pieces.values(),
  } satisfies PaperSceneHost;
  return { host: h, pieces };
}

/** Every mark kind at once (the 0B bench board). */
const busy = (): PlainMarks => ({
  rings: [
    { square: sq('d5'), color: C.actor, role: 'actor' },
    ...['c6', 'e6', 'd6', 'd7', 'c4', 'e4', 'b3', 'a2'].map(n => ({ square: sq(n), color: C.move, role: 'target' as const, shape: 'dot' as const })),
    { square: sq('f7'), color: C.enemy, role: 'focus', shape: 'capture' },
    { square: sq('b7'), color: C.enemy, role: 'target', shape: 'capture' },
    { square: sq('g5'), color: C.ice, role: 'target', shape: 'special', dash: [2, 2] },
    { square: sq('h4'), color: C.enemy, role: 'target', shape: 'both' },
    { square: sq('a5'), color: C.friend, role: 'target' },
  ],
  paths: [{ squares: [sq('d5'), sq('d6'), sq('d7')], color: C.move }, { squares: [sq('d5'), sq('f6')], color: C.enemy, arc: true, dash: [2, 7] }, { squares: [sq('b1'), sq('c3')], color: C.move, arc: true }],
  steps: [{ square: sq('d6'), number: 1 }, { square: sq('d7'), number: 2 }, { square: sq('c4'), number: 3 }],
  shadows: [{ square: sq('f1'), opacity: 0.24 }, { square: sq('b5'), opacity: 0.12 }],
  check: sq('e8'),
  threats: [{ sq: sq('h5'), king: sq('e8'), path: 'straight' }, { sq: sq('f6'), king: sq('e8'), path: 'arc' }],
});

describe('planMarks', () => {
  const base = { flipped: false, isPhone: false, band: () => Infinity, hasPiece: () => true };

  it('nudges a dot that a front figure hides to the back and side of its square', () => {
    const marks: PlainMarks = { rings: [{ square: sq('e6'), color: C.move, role: 'target', shape: 'dot' }], paths: [], steps: [] };
    const clear = planMarks(marks, base).dots[0], hidden = planMarks(marks, { ...base, band: () => 0 }).dots[0];
    const c = squareToWorld(sq('e6'), false);
    expect([clear.x, clear.z, clear.nudged]).toEqual([c.x, c.z, false]);
    expect(hidden.nudged).toBe(true);
    expect(hidden.z).toBeLessThan(c.z);
    expect(hidden.x).toBeGreaterThan(c.x);
  });

  it('pins an occluded capture target and trembles only a focused one', () => {
    const marks: PlainMarks = { rings: [{ square: sq('f7'), color: C.enemy, role: 'focus', shape: 'capture' }, { square: sq('b7'), color: C.enemy, role: 'target', shape: 'capture' }], paths: [], steps: [] };
    const plan = planMarks(marks, { ...base, band: s => (s === sq('f7') ? 0.2 : Infinity) });
    expect(plan.pins).toEqual([sq('f7')]);
    expect(plan.trembles).toEqual([sq('f7')]);
    expect(plan.rings.map(r => r.occluded)).toEqual([true, false]);
  });

  it('boosts dots, rings and chits on phone', () => {
    const m = busy(), desk = planMarks(m, base), phone = planMarks(m, { ...base, isPhone: true });
    expect(phone.dots[0].r / desk.dots[0].r).toBeCloseTo(TUNE.phoneDot);
    expect(phone.chits[0].size / desk.chits[0].size).toBeCloseTo(TUNE.phoneChit);
    expect(desk.lobs).toHaveLength(2);
    expect(desk.beads).toHaveLength(2);
  });

  it('keeps the sheet key when only cards or check progress change', () => {
    const m = busy(), key = planMarks(m, base).sheetKey;
    expect(planMarks({ ...m, checkProgress: 0.3, rings: m.rings.filter(r => r.shape !== 'dot'), steps: [] }, base).sheetKey).toBe(key);
    expect(planMarks({ ...m, shadows: [] }, base).sheetKey).not.toBe(key);
    expect(planMarks({ ...m, rings: [] }, base).sheetKey).not.toBe(key);
    expect(planMarks({ rings: [], paths: [], steps: [] }, base).sheetInk).toBe(false);
  });
});

describe('drawInkSheet', () => {
  it('fills the last move a little deeper on light stone than on dark, within the floor and the cap', () => {
    expect(isLightSquare(sq('f1'))).toBe(true);
    expect(isLightSquare(sq('b4'))).toBe(false);
    const fill = (square: number, opacity = 0.23) => {
      const g = stubContext();
      drawInkSheet(g, { rings: [], paths: [], steps: [], shadows: [{ square, opacity }] }, false, false);
      return g.fills[0];
    };
    expect(fill(sq('f1')).alpha).toBeCloseTo(0.23 * TUNE.washLight);
    expect(fill(sq('b4')).alpha).toBeCloseTo(0.23 * TUNE.washDark);
    expect(fill(sq('f1')).style).toBe(lastMoveWash(sq('f1'), 0.23).fill);
    expect(fill(sq('f1'), 0.05).alpha).toBe(TUNE.washFloor);                     // the from-square never fades out
    expect(fill(sq('f1'), 1).alpha).toBe(TUNE.washMax);                          // nor drowns the move dots
  });

  it('reads the last move on light and dark stone: e2-e4 and d2-d4 (Gate #1)', () => {
    // the 2D values (highlightsToPlainMarks): the to-square 0.24, the from-square 0.12; the tiles' base prints
    const LIGHT = ['#d2c9ad', '#cfc6a9', '#d5ccb1'], DARK = ['#8a8980', '#86857b', '#8e8d84'];
    for (const [square, tiles] of [[sq('e4'), LIGHT], [sq('d4'), DARK], [sq('e2'), LIGHT], [sq('d2'), DARK]] as const) {
      expect(isLightSquare(square)).toBe(tiles === LIGHT);
      for (const opacity of [0.24, 0.12]) {
        const w = lastMoveWash(square, opacity);
        for (const t of tiles) {
          const tile = rgb(t), washed = over(t, w.fill, w.alpha);
          expect(contrast(tile, washed)).toBeGreaterThan(tiles === LIGHT ? 1.35 : 1.18);
          // the glaze is warm: it reads as amber, not as a grey shadow
          expect(washed[0] - washed[2]).toBeGreaterThan(tile[0] - tile[2] + 0.1);
        }
      }
    }
    // and stronger than the Gate #1 wash it replaces (C.last darkened 12 %, alpha x2.5 on light stone)
    const old = over('#d2c9ad', '#d09b38', 0.12 * 2.5), now = lastMoveWash(sq('e2'), 0.12);
    expect(contrast(rgb('#d2c9ad'), over('#d2c9ad', now.fill, now.alpha))).toBeGreaterThan(contrast(rgb('#d2c9ad'), old) + 0.15);
  });

  /** The strokes and the arcs that the sheet draws. */
  const drawn = (marks: Partial<PlainMarks>, outline = false, pixel = false) => {
    const g = stubContext(), strokes: unknown[] = [], frames: number[][] = [], arcs: number[][] = [], bars: number[][] = [];
    const extra: Record<string, unknown> = { stroke: () => strokes.push((g as unknown as Record<string, unknown>).strokeStyle),
      strokeRect: (...box: number[]) => frames.push(box), fillRect: (...box: number[]) => bars.push(box), arc: (...ring: number[]) => arcs.push(ring) };
    const ctx = new Proxy(g, { get: (t, k: string) => extra[k] ?? (t as unknown as Record<string, unknown>)[k] });
    drawInkSheet(ctx as unknown as CanvasRenderingContext2D, { rings: [], paths: [], steps: [], ...marks }, false, false, outline, pixel);
    return { fills: g.fills, strokes, frames, arcs, bars };
  };
  const shadows = [{ square: sq('e2'), opacity: 0.12 }, { square: sq('e4'), opacity: 0.24 }];

  it('marks each last-move square with one amber fill; an outline comes only with more contrast', () => {
    const plain = drawn({ shadows });
    expect(plain.fills).toHaveLength(2);
    expect(plain.strokes).toHaveLength(2);                                     // the torn edge of each fill, and no corner ticks
    expect(plain.frames).toEqual([]);
    expect(drawn({ shadows }, true).frames).toHaveLength(2);
  });

  it('gives each last-move square of the drawn board one thin dark line, and the printed board none', () => {
    const { bars, strokes } = drawn({ shadows }, false, true), lines = bars.filter(([, , w, h]) => Math.min(w, h) * 20 < Math.max(w, h));
    expect(bars).toHaveLength(2 + 8);                                          // two fills, four sides each
    expect(lines).toHaveLength(8);
    for (const box of lines) expect(box.every(Number.isInteger)).toBe(true);
    expect(strokes).toEqual([]);                                               // no torn edge on the drawn board
    expect(drawn({ shadows }).bars).toEqual([]);
  });

  it('rings the square that a shot hit in red, in its middle, and never as a target', () => {
    const { strokes, arcs } = drawn({ shadows, hits: [sq('d6')] });
    expect(arcs).toHaveLength(1);
    expect(strokes.at(-1)).toBe(HIT_RING.color);
    const marks: PlainMarks = { rings: [], paths: [], steps: [], hits: [sq('d6')] }, base = { flipped: false, isPhone: false, band: () => Infinity, hasPiece: () => true };
    const plan = planMarks(marks, base);
    expect(plan.sheetInk).toBe(true);
    expect(plan.anchors.size).toBe(0);
    expect(planMarks({ ...marks, hits: [] }, base).sheetKey).not.toBe(plan.sheetKey);
  });
});

describe('board coordinates and page (PaperBoardScene)', () => {
  it('prints a-h along the near edge and 1-8 up the left, reversed for black', () => {
    const files = (f: boolean) => Array.from({ length: 8 }, (_, i) => coordLabel(i, f)).join('');
    const ranks = (f: boolean) => Array.from({ length: 8 }, (_, i) => coordLabel(8 + i, f)).join('');   // far edge to near
    expect([files(false), ranks(false)]).toEqual(['abcdefgh', '87654321']);
    expect([files(true), ranks(true)]).toEqual(['hgfedcba', '12345678']);
    // each label names the square its slot sits beside
    for (const flipped of [false, true]) for (let col = 0; col < 8; col++) {
      const square = [...Array(64).keys()].find(s => squareToWorld(s, flipped).col === col && squareToWorld(s, flipped).row === 7)!;
      expect(coordLabel(col, flipped)).toBe('abcdefgh'[square & 7]);
      expect(coordLabel(15, flipped)).toBe(String((([...Array(64).keys()].find(s => squareToWorld(s, flipped).row === 7)! >> 3) + 1)));
    }
  });

  it('takes the page colour from the first opaque background up the tree', () => {
    const el = (bg: string, parent: Element | null = null) => ({ parentElement: parent, bg }) as unknown as Element;
    const page = el('rgb(245, 240, 228)'), host = el('rgba(0, 0, 0, 0)', page);
    const doc = { defaultView: { getComputedStyle: (e: { bg: string }) => ({ backgroundColor: e.bg }) } };
    for (const e of [page, host]) Object.assign(e, { ownerDocument: doc });
    expect(pageColorOf(host)).toBe('#f5f0e4');
    expect(pageColorOf(null)).toBe(PAPER_BG);
  });
});

describe('highlightsToPlainMarks', () => {
  it('maps moves, captures, powers, last move, check and checkers', () => {
    const m = highlightsToPlainMarks({ selected: 12, moves: [20, 28, 36], captures: [36, 44], powers: [52], last: [4, 12], check: 60, checkers: [{ sq: 44, king: 60, path: 'straight' }] });
    expect(m.rings).toEqual([
      { square: 12, color: C.actor, role: 'actor' },
      { square: 20, color: C.move, role: 'target', shape: 'dot' },
      { square: 28, color: C.move, role: 'target', shape: 'dot' },
      { square: 36, color: C.enemy, role: 'target', shape: 'both' },
      { square: 44, color: C.enemy, role: 'target', shape: 'capture' },
      { square: 52, color: C.ice, role: 'target', shape: 'special' },
    ]);
    expect(m.shadows).toEqual([{ square: 4, opacity: 0.12 }, { square: 12, opacity: 0.24 }]);
    expect([m.check, m.threats]).toEqual([60, [{ sq: 44, king: 60, path: 'straight' }]]);
    expect(highlightsToPlainMarks(null)).toEqual({ rings: [], paths: [], steps: [] });
  });
});

describe('PaperMarks', () => {
  const layout: [string, number][] = [['d5', TILE_SIZE], ['f6', TILE_SIZE * 1.7], ['f7', TILE_SIZE], ['b7', TILE_SIZE], ['h5', TILE_SIZE], ['e8', TILE_SIZE]];

  it('moves only a quiet focused step off the ink sheet while its stone target exists', () => {
    const marks = new PaperMarks(host({ layout }).host, { createCanvas });
    const path = { squares: [sq('d5'), sq('d6')], color: C.move };
    const focus = (paths: PlainMarks['paths']) => {
      marks.setMarks({ paths, rings: [], steps: [] });
      return !!marks.root.getObjectByName('ink-sheet')?.visible;
    };
    try {
      marks.signs = true;
      expect(focus([path])).toBe(true);
      cueInStone([{ square: sq('d6'), kind: 'step' }]);
      expect(focus([path])).toBe(false);
      expect(marks.root.getObjectByName('sign-sheet')?.visible).toBe(true);
      expect(focus([{ ...path, color: C.enemy }])).toBe(true);
      expect(focus([{ ...path, squares: [...path.squares, sq('d7')] }])).toBe(true);
      expect(focus([path])).toBe(false);
      cueInStone([]);
      expect(focus([path])).toBe(true);
    } finally { marks.dispose(); cueInStone([]); }
  });

  it('transfers the quiet path and its plain focus ring together during Pixel movement', () => {
    const { host: h } = host({ layout });
    Object.assign(h, { pixels: { pitch: 72 } });
    const marks = new PaperMarks(h, { createCanvas });
    try {
      marks.signs = true;
      marks.setMarks({ paths: [{ squares: [sq('d5'), sq('d6')], color: C.move }], steps: [],
        rings: [{ square: sq('d6'), role: 'focus', color: C.move }] });
      expect(marks.root.getObjectByName('ink-sheet')?.visible).toBe(false);
      expect(marks.root.getObjectByName('sign-sheet')?.visible).toBe(true);
      marks.setMarks(null);
      expect(marks.root.getObjectByName('sign-sheet')?.visible).toBe(false);
    } finally { marks.dispose(); }
  });

  for (const flipped of [false, true]) for (const isPhone of [false, true]) {
    it(`draws every mark kind in <= 30 calls (flip=${+flipped}, phone=${+isPhone})`, () => {
      const { host: h } = host({ flipped, isPhone, layout }), marks = new PaperMarks(h, { createCanvas });
      marks.setMarks(busy());
      expect(marks.drawCalls()).toBeLessThanOrEqual(30);
      const inst = (name: string) => marks.root.getObjectByName(name) as THREE.InstancedMesh;
      expect(inst('dots').isInstancedMesh).toBe(true);
      expect(inst('dots').count).toBe(8);
      expect(inst('capture-rings').count).toBe(3);
      expect(inst('beads').count).toBe(2);
      expect(marks.root.getObjectByName('check-brackets')!.visible).toBe(true);
      expect(marks.root.getObjectByName('ink-sheet')!.visible).toBe(true);
      marks.dispose();
    });
  }

  it('always shows check, the last move and mate on a board without painted stone, also in the window of the sword (Symbols)', () => {
    vi.stubGlobal('location', { search: '?bar=sword' }); vi.stubGlobal('innerWidth', 718); vi.stubGlobal('innerHeight', 937);
    try {
      const { host: h } = host({ layout }), marks = new PaperMarks(h, { createCanvas });
      marks.signs = true;
      marks.setMarks({ check: sq('e8'), threats: [{ sq: sq('b7'), king: sq('e8'), path: 'straight' }], rings: [], paths: [], steps: [] });
      const sheet = marks.root.getObjectByName('sign-sheet')!;
      expect(sheet.visible).toBe(true);
      marks.setMarks({ rings: [], paths: [], steps: [] });
      expect(sheet.visible).toBe(false);
      marks.walled([sq('d4')]);
      expect(sheet.visible, 'Ice Wall').toBe(true);
      marks.walled([]);
      expect(sheet.visible).toBe(false);
      marks.setMarks({ walks: [{ from: sq('e2'), to: sq('e4') }], shadows: [{ square: sq('e2'), opacity: .12 }, { square: sq('e4'), opacity: .24 }], rings: [], paths: [], steps: [] });
      expect(sheet.visible).toBe(true);
      marks.dispose();
    } finally { vi.unstubAllGlobals(); }
  });

  it('prepares the first check with the capture shader without adding a draw or asking for a frame', () => {
    const { host: h } = host({ layout }), marks = new PaperMarks(h, { createCanvas });
    const frame = marks.root.getObjectByName('check-brackets') as THREE.InstancedMesh;
    expect(h.requestRender).not.toHaveBeenCalled();
    expect(marks.drawCalls()).toBe(0);
    marks.setMarks(null);
    const rings = marks.root.getObjectByName('capture-rings') as THREE.InstancedMesh;
    expect(frame.isInstancedMesh).toBe(true);
    expect(frame.material).toBe(rings.material);
    marks.setMarks({ check: sq('e8'), rings: [], paths: [], steps: [] });
    expect(frame.count).toBe(1);
    expect(frame.visible).toBe(true);
    marks.setMarks(null);
    expect(marks.drawCalls()).toBe(0);
    const released = vi.spyOn(frame, 'dispose');
    marks.dispose();
    expect(released).toHaveBeenCalledOnce();
  });

  it('lifts the selected tile, pins and trembles the focused target behind the tall Knight', () => {
    const { host: h, pieces } = host({ layout }), marks = new PaperMarks(h, { createCanvas });
    expect(marks.band(sq('f7'))).toBeLessThan(0.35 * (TILE_SIZE / 4) + TUNE.ringR * 0.75);
    expect(marks.band(sq('a3'))).toBe(Infinity);
    marks.setMarks(busy());
    expect(h.setTileLift).toHaveBeenCalledWith(sq('d5'), TUNE.lift);
    const f7 = pieces.get(sq('f7'))!;
    expect(f7.triggerTremble).toHaveBeenCalledWith(true);
    expect(marks.pins.map(p => p.userData.square)).toEqual([sq('f7')]);
    expect(marks.pins[0].parent).toBe(f7.hingeGroup);
    expect(marks.markedSquares.has(sq('f7'))).toBe(true);

    marks.setMarks(null);
    expect(h.setTileLift).toHaveBeenLastCalledWith(sq('d5'), 0);
    expect(f7.triggerTremble).toHaveBeenLastCalledWith(false);
    expect(f7.hingeGroup.children.some(c => c.name === 'target-pin')).toBe(false);
    expect(marks.drawCalls()).toBe(0);
    marks.dispose();
  });

  it('rides the gold ring on the live tile lift every frame, then stops ticking', () => {
    const { host: h } = host({ layout });
    let lift = 0;
    const ticks = new Set<(dt: number) => boolean | void>();
    const live = Object.assign(h, {
      getTileLift: vi.fn((s: number) => (s === sq('d5') ? lift : 0)),
      registerTick: (fn: (dt: number) => boolean | void) => { ticks.add(fn); return () => { ticks.delete(fn); }; },
    });
    const marks = new PaperMarks(live, { createCanvas }), ring = () => marks.root.getObjectByName('selected-ring')!;
    const frame = () => [...ticks].map(t => t(1 / 60));
    marks.setMarks(busy());
    expect(ring().position.y).toBeCloseTo(BOARD_Y + TUNE.ringGap);              // the tile has not moved yet: no float
    expect(ticks.size).toBe(1);
    for (const y of [0.08, 0.21, 0.33, 0.37, 0.35]) {                            // the spring rises, overshoots, settles
      lift = y;
      expect(frame()).toEqual([true]);
      expect(ring().position.y).toBeCloseTo(BOARD_Y + y + TUNE.ringGap, 9);
    }
    expect(frame()).toEqual([true]);                                             // one still frame: maybe the end
    expect(frame()).toEqual([false]);                                            // two: settled, the tick is gone
    expect(ticks.size).toBe(0);
    marks.setMarks(null);
    expect(ring().visible).toBe(false);
    expect(ticks.size).toBe(0);
    marks.dispose();
  });

  it('sits the gold ring at the settled lift on a host without tile springs', () => {
    const { host: h } = host({ layout }), marks = new PaperMarks(h, { createCanvas });
    marks.setMarks(busy());
    expect(marks.root.getObjectByName('selected-ring')!.position.y).toBeCloseTo(BOARD_Y + TUNE.lift + TUNE.ringGap);
    marks.dispose();
  });

  it('re-uploads the ink sheet only when its signature changes', () => {
    const { host: h } = host({ layout }), marks = new PaperMarks(h, { createCanvas }), m = busy();
    marks.setMarks(m);
    const tex = (marks.root.getObjectByName('ink-sheet') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.map!, v = tex.version;
    marks.setMarks({ ...m, checkProgress: 0.5 });
    marks.setMarks({ ...m, rings: m.rings.filter(r => r.shape !== 'dot') });
    expect(tex.version).toBe(v);
    marks.setMarks({ ...m, shadows: [] });
    expect(tex.version).toBe(v + 1);
    marks.dispose();
  });

  it('keeps chit and ribbon cards (and their textures) when only dots, focus or check progress change', () => {
    const { host: h } = host({ layout }), marks = new PaperMarks(h, { createCanvas }), m = busy();
    marks.setMarks(m);
    const maps = () => marks.root.children.filter(o => o.name === 'step-chit' || o.name === 'lob-ribbon')
      .flatMap(o => o.children.map(c => (c as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.map));
    const before = maps();
    expect(before).toHaveLength(10);
    marks.setMarks({ ...m, checkProgress: 0.4, rings: m.rings.filter(r => r.square !== sq('c6')) });
    expect(maps()).toEqual(before);
    expect(maps().every((t, i) => t === before[i])).toBe(true);
    expect((marks.root.getObjectByName('dots') as THREE.InstancedMesh).count).toBe(7);
    marks.setMarks({ ...m, steps: [] });
    expect(maps()).toHaveLength(4);
    marks.dispose();
  });

  it('dispose releases GPU resources and leaves the board clean', () => {
    const { host: h, pieces } = host({ layout }), marks = new PaperMarks(h, { createCanvas });
    marks.setMarks(busy());
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
    marks.root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { geos.add(m.geometry); (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => mats.add(x)); } });
    for (const p of marks.pins) geos.add((p as THREE.Mesh).geometry);
    let disposed = 0;
    for (const x of [...geos, ...mats]) x.addEventListener('dispose', () => { disposed++; });
    marks.dispose();
    expect(disposed).toBe(geos.size + mats.size);
    expect(h.boardGroup.children.includes(marks.root)).toBe(false);
    expect(pieces.get(sq('f7'))!.hingeGroup.children.some(c => c.name === 'target-pin')).toBe(false);
    expect(h.setTileLift).toHaveBeenLastCalledWith(sq('d5'), 0);
  });

  it('draws a desktop hover ring with zero draws when cleared or on phone', () => {
    const { host: h } = host({ layout }), marks = new PaperMarks(h, { createCanvas });
    marks.setHover(sq('e4'));
    expect(marks.drawCalls()).toBe(1);
    expect(marks.root.getObjectByName('hover-ring')!.visible).toBe(true);
    marks.setHover(null);
    expect(marks.drawCalls()).toBe(0);
    (h as { isPhone: boolean }).isPhone = true;
    marks.setHover(sq('e4'));
    expect(marks.drawCalls()).toBe(0);
    marks.dispose();
  });

  it('uses a half-resolution 1008px non-mipmapped ink sheet on phone', () => {
    const sizes: [number, number][] = [];
    const { host: h } = host({ isPhone: true, layout }), marks = new PaperMarks(h, {
      createCanvas: (w, h) => { sizes.push([w, h]); return createCanvas(w, h); },
    });
    marks.setMarks(busy());
    expect(sizes[0]).toEqual([1008, 1008]);
    const sheet = marks.root.getObjectByName('ink-sheet') as THREE.Mesh;
    const tex = (sheet.material as THREE.MeshStandardMaterial).map!;
    expect(tex.generateMipmaps).toBe(false);
    expect(tex.minFilter).toBe(THREE.LinearFilter);
    marks.dispose();
  });
});
