import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { PLAIN as C, type PlainMarks } from '../plain-marks';
import { PaperMarks, TUNE, drawInkSheet, highlightsToPlainMarks, isLightSquare, planMarks } from './PaperMarks';
import { BOARD_SIZE, BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';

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
  it('washes last move ~2.5x on light stone and 1.7x on dark', () => {
    expect(isLightSquare(sq('f1'))).toBe(true);
    expect(isLightSquare(sq('b4'))).toBe(false);
    const alpha = (square: number) => {
      const g = stubContext();
      drawInkSheet(g, { rings: [], paths: [], steps: [], shadows: [{ square, opacity: 0.2 }] }, false, false);
      return g.fills[0].alpha;
    };
    expect(alpha(sq('f1'))).toBeCloseTo(0.2 * TUNE.washLight);
    expect(alpha(sq('b4'))).toBeCloseTo(0.2 * TUNE.washDark);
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
});
