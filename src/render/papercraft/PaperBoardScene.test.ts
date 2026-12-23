// The papercraft board scene's loop and juice: pause, hit-stop, the camera thump and the tile dip. The real scene runs
// here; only the WebGL renderer, the paper printers and a small Canvas2D document are stand-ins. A
// manual requestAnimationFrame clock drives the loop, so each test counts the draws exactly.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLACK, NAMES, O, P, R, WHITE, piece } from '../../rules/engine';
import type { PaperBoardSceneOptions } from './PaperBoardScene';
import { PaperPicker } from './PaperPicker';
import { BOARD_HALF, TILE_SIZE, squareToWorld, type DeviceProfile } from './types';

vi.mock('three', async (importOriginal) => {
  const real = await importOriginal<typeof import('three')>();
  class FakeRenderer {
    shadowMap = { enabled: false, type: 0, autoUpdate: true };
    capabilities = { getMaxAnisotropy: () => 1 };
    renderLists = { dispose() {} };
    outputColorSpace = '';
    renders = 0;
    setPixelRatio() {}
    setSize() {}
    setClearColor() {}
    render() { this.renders++; }
    initTexture() {}
    forceContextLoss() {}
    dispose() {}
  }
  return { ...real, WebGLRenderer: FakeRenderer };
});

vi.mock('./lib/paperkit-3d.js', async (importOriginal) => {
  const T = await import('three');
  const { paperLights } = await importOriginal<typeof import('./lib/paperkit-3d.js')>();
  return {
    paperMaterial: (o: { color?: string; map?: THREE.Texture; normalMap?: THREE.Texture } = {}) => new T.MeshLambertMaterial({ color: o.color, map: o.map }),
    paperLights,
    paperTextures: () => ({ map: new T.Texture(), normalMap: new T.Texture(), sheet: {} }),
    enableSoftShadows: () => {},
    PaperPost: class {},
    PAPER_LIGHT: { leak: { value: new T.Color() } },
  };
});

// ----- a small document: Canvas2D stand-ins so the coordinate atlases build ---------------------------------------
function stubContext() {
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '#000' };
  return new Proxy(state, {
    get(t, k: string) {
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 10, actualBoundingBoxAscent: 60, actualBoundingBoxDescent: 0 });
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
}
function stubCanvas() {
  return {
    width: 128, height: 128, style: {} as Record<string, string>, clientWidth: 960, clientHeight: 1020,
    getContext: (kind: string) => (kind === '2d' ? stubContext() : null),
    addEventListener() {}, removeEventListener() {}, remove() {},
  } as unknown as HTMLCanvasElement;
}

// ----- the manual frame clock ----------------------------------------------------------------------------------
let now = 0, nextId = 1;
const queue = new Map<number, FrameRequestCallback>();
/** Run the loop for ms of wall time in 1/60 s frames. */
function advance(ms: number): void {
  const end = now + ms;
  while (now < end) {
    now = Math.min(end, now + 1000 / 60);
    const due = [...queue.entries()]; queue.clear();
    for (const [, cb] of due) cb(now);
  }
}

const PROFILE: DeviceProfile = { tier: 'low', shadows: 'contact', shadowMapSize: 0, lensPost: false, maxDpr: 1, pcssBlockerSamples: 0, pcssFilterSamples: 0 };

beforeEach(() => {
  now = 0; queue.clear();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  vi.stubGlobal('document', { createElement: () => stubCanvas() });
});
afterEach(() => { vi.unstubAllGlobals(); });

const { PaperBoardScene, TILE_THICKNESS, HIT_STOP_MAX_MS, TILE_DIP } = await import('./PaperBoardScene');
const { AnimatedPaperPiece, pieceScaleOf } = await import('./AnimatedPaperPiece');
const { yScaleOf } = await import('./CardPose');
const { stillBankOf } = await import('./PapercraftView');
type Scene = InstanceType<typeof PaperBoardScene>;

function makeScene(o: PaperBoardSceneOptions = {}, viewport = o.fit === 2 ? 390 : undefined): Scene {
  if (viewport !== undefined) vi.stubGlobal('innerWidth', viewport);
  const s = new PaperBoardScene({ canvas: stubCanvas(), profile: PROFILE, ...o });
  advance(100);   // the first draw
  return s;
}
/** A tick that moves for `seconds` of piece time, and reports the time it saw. */
function mover(scene: Scene, seconds: number) {
  const seen = { t: 0, calls: 0, dts: [] as number[] };
  scene.registerTick((dt) => { seen.t += dt; seen.calls++; seen.dts.push(dt); if (seen.t < seconds) { scene.requestRender(); return true; } return false; });
  return seen;
}
const pose = (s: Scene) => ({ p: s.camera.position.clone(), q: s.camera.quaternion.clone() });

describe('PaperBoardScene: render on demand', () => {
  it('draws once, then 0 draws at rest over 2 s', () => {
    const s = makeScene();
    expect(s.stats.draws).toBeGreaterThan(0);
    const d = s.stats.draws;
    advance(2000);
    expect(s.stats.draws - d).toBe(0);
    s.dispose();
  });
});

describe('PaperBoardScene.setCoordinates', () => {
  it('hides and shows the frame labels with one draw each, and a repeated value draws nothing', () => {
    const s = makeScene();
    const labels = s.boardGroup.getObjectByName('kd-board-coords') as THREE.Mesh;
    expect(labels.visible).toBe(true);
    let d = s.stats.draws;
    s.setCoordinates(false); advance(100);
    expect(labels.visible).toBe(false);
    expect(s.stats.draws - d).toBe(1);
    d = s.stats.draws;
    s.setCoordinates(false); advance(100);
    expect(s.stats.draws - d).toBe(0);
    s.setCoordinates(true); advance(100);
    expect(labels.visible).toBe(true);
    s.dispose();
  });

  it('keeps the corner labels of the phone board hidden through the tiles\' arrival and a flip', async () => {
    const s = makeScene({ fit: 2 }, 451);
    const corners = s.boardGroup.getObjectByName('kd-board-corner-coords') as THREE.Mesh;
    s.setCoordinates(false);
    const landed = s.arrive(null, 300);
    expect(corners.visible).toBe(false);
    advance(2000); await landed;
    expect(corners.visible).toBe(false);
    s.flip(true, false); advance(100);
    expect(corners.visible).toBe(false);
    // With the setting on, the labels still wait for the tiles to land.
    s.setCoordinates(true);
    const again = s.arrive(null, 300);
    expect(corners.visible).toBe(false);
    advance(2000); await again;
    expect(corners.visible).toBe(true);
    s.dispose();
  });
});

describe('board geometry', () => {
  it.each([[390, 386, .957], [480, 422, .9445], [844, 374, .952], [1280, 728, .952]])(
    'joins the slab to the painted stair at %i px', (viewport, width, lip) => {
      const s = makeScene({ canvas: undefined, fit: 2 }, viewport);
      s.resize(width, Math.round(width * 960 / 896));
      const landing = s.scene.getObjectByName('kd-stone-landing') as THREE.Mesh;
      const v = landing.geometry.getAttribute('position');
      // Landscape.css places a 116% painting behind the host. Its inside plinth edges
      // are 23.6% and 76.4% across the image. Measure the corresponding 3D tread.
      const corners = Array.from({ length: v.count }, (_, i) =>
        landing.localToWorld(new THREE.Vector3().fromBufferAttribute(v, i)).project(s.camera));
      // Exclude the two projecting corner piers. Use the camera aspect to include the
      // horizontal overscan of the canvas on desktop, independent of its pixel ratio.
      const ratio = s.camera.aspect * s.size.height / width;
      const tread = corners.filter(p => Math.abs(p.x * ratio) < .8);
      const bottom = Math.min(...tread.map(p => p.y));
      expect(Math.abs((1 - bottom) / 2 - lip)).toBeLessThan(.002);
      const reach = tread.filter(p => Math.abs(p.y - bottom) < .0001).map(p => p.x * ratio);
      expect(Math.abs(Math.max(...reach) - .528 * 1.16)).toBeLessThan(.025);
      expect(Math.abs(Math.min(...reach) + .528 * 1.16)).toBeLessThan(.025);
      s.dispose();
    });

  it.each([390, 465, 1280])('keeps the landing under the plinth and out of picking during a turn at %i px', width => {
    const s = makeScene({ fit: 2 }, width);
    const floor = s.scene.getObjectByName('kd-stone-landing') as THREE.Mesh;
    const base = s.boardGroup.getObjectByName('kd-board-mat') as THREE.Mesh;
    const top = new THREE.Box3().setFromObject(floor), support = new THREE.Box3().setFromObject(base);
    expect(top.max.y).toBeLessThan(0);
    expect(top.min.x).toBeLessThan(support.min.x);
    expect(top.max.x).toBeGreaterThan(support.max.x);
    expect(top.max.z).toBeGreaterThan(support.max.z);
    expect(top.max.z - support.max.z).toBeGreaterThan(.4); // exposed stone in front of the rail
    expect(new THREE.Raycaster(new THREE.Vector3(0, 3, support.max.z + .3), new THREE.Vector3(0, -1, 0)).intersectObject(floor)).toHaveLength(0);
    s.flip(true, true); advance(125);
    expect(new THREE.Box3().setFromObject(floor).equals(top)).toBe(true);
    s.dispose();
  });

  it('shows the side landings without moving a square or its tap target on resize', () => {
    const full = makeScene({ canvas: undefined, fit: 2 }, 1280);
    const inset = makeScene({ fit: 2 }, 1280);
    const picker = new PaperPicker(full);
    for (const [w, h] of [[728, 780], [386, 414], [867, 929]]) {
      full.resize(w, h); inset.resize(w, h);
      const left = parseFloat(full.canvas.style.marginLeft);
      expect(w > 500 ? left < -20 : left === 0).toBe(true);
      const rect = { left, top: 0, width: w - 2 * left, height: h };
      for (let sq = 0; sq < 64; sq++) {
        const { x, z } = squareToWorld(sq, false);
        const v = new THREE.Vector3(x, 0, z);
        const a = v.clone().project(inset.camera), b = v.project(full.camera);
        const cx = w * (1 + a.x) / 2, cy = h * (1 - a.y) / 2;
        expect(left + rect.width * (1 + b.x) / 2).toBeCloseTo(cx, 5);
        expect(b.y).toBeCloseTo(a.y, 6);
        expect(picker.pickClient(cx, cy, undefined, rect).square).toBe(sq);
      }
    }
    inset.dispose(); full.dispose();
  });

  function standee(s: Scene, square: number, type: typeof P | typeof R | typeof O, black = false) {
    const bank = stillBankOf(NAMES[type], black ? 'black' : 'white');
    const p = new AnimatedPaperPiece({ ...s.pieceOptions(), square, pieceCode: piece(type, black ? BLACK : WHITE), bank });
    s.addPiece(p);
    return p;
  }

  function cardCorners(p: ReturnType<typeof standee>, s: Scene) {
    const vertices = p.cardMesh.geometry.getAttribute('position');
    return Array.from({ length: vertices.count }, (_, i) =>
      p.cardMesh.localToWorld(new THREE.Vector3().fromBufferAttribute(vertices, i)).project(s.camera));
  }

  it.each([390, 1280])('recedes from the player through a turn without moving a foot or a square at %i px', viewport => {
    const s = makeScene({ fit: 2 }, viewport);
    const near = standee(s, 0, R), far = standee(s, 63, R, true);
    const picker = new PaperPicker(s);
    const feet = [near, far].map(p => p.root.position.clone());
    advance(200);
    const k = far.root.scale.x;
    expect(k).toBeGreaterThan(.93);
    expect(k).toBeLessThan(.98);
    expect(far.root.scale.y).toBeCloseTo(k);
    expect(near.root.scale.x).toBe(1);
    expect([near, far].map(p => p.root.position)).toEqual(feet);
    for (const flipped of [true, false]) {
      s.flip(flipped, false);
      advance(200);
      expect(near.root.scale.x).toBeCloseTo(flipped ? k : 1);
      expect(far.root.scale.x).toBeCloseTo(flipped ? 1 : k);
      for (let sq = 0; sq < 64; sq++) {
        const { x, z } = squareToWorld(sq, flipped);
        const pt = new THREE.Vector3(x, 0, z).project(s.camera);
        expect(picker.pickNdc(pt.x, pt.y).square).toBe(sq);
      }
    }
    const draws = s.stats.draws;
    advance(500);
    expect(s.stats.draws).toBe(draws);
    s.removePiece(far);
    expect(far.root.scale.toArray()).toEqual([1, 1, 1]);
    far.dispose();
    s.dispose();
  });

  it.each([[320, 304, 326], [390, 386, 414], [768, 614, 658], [1440, 960, 900]])('leaves a gap between adjacent rooks and ogres at %i px', (viewport, w, h) => {
    const s = makeScene(viewport > 1024 ? {} : { fit: 2 }, viewport);
    s.resize(w, h);
    const types = [O, R, R, O, O, R, O, R] as const;
    const ranks = [0, 56].map(rank => types.map((type, file) => standee(s, rank + file, type, rank === 56)));
    for (const p of ranks.flat()) {
      // Neither side of the resting art reaches past half a square, in either army.
      const box = new THREE.Box3().setFromBufferAttribute(p.cardMesh.geometry.getAttribute('position') as THREE.BufferAttribute);
      expect(Math.max(-box.min.x, box.max.x) * p.hingeGroup.scale.x).toBeLessThanOrEqual(TILE_SIZE * 0.47 + 1e-9);
      // A full-size figure narrows with little squash: its width keeps at least 85% of its height scale.
      if (viewport > 390) expect(p.hingeGroup.scale.x / p.hingeGroup.scale.y).toBeGreaterThanOrEqual(0.85 - 1e-9);
    }
    for (const flipped of [false, true]) {
      s.flip(flipped, false);
      for (const rank of ranks) {
        const bounds = rank.map(p => {
          const x = cardCorners(p, s).map(v => v.x * w / 2);
          return { left: Math.min(...x), right: Math.max(...x) };
        }).sort((a, b) => a.left - b.left);
        for (let i = 1; i < bounds.length; i++) expect(bounds[i].left - bounds[i - 1].right).toBeGreaterThan(1);
      }
    }
    s.dispose();
  });

  it.each([[320, 304, 326], [390, 386, 414], [768, 614, 658], [1280, 728, 780]])('centres every rank and keeps the end digits clear of both rooks at %i px', (viewport, w, h) => {
    const s = makeScene({ fit: 2 }, viewport);
    s.resize(w, h);
    const labels = s.boardGroup.getObjectByName('kd-board-coords') as THREE.Mesh;
    const points = labels.geometry.getAttribute('position');
    for (const flipped of [false, true]) {
      s.flip(flipped, false);
      for (let row = 0; row < 8; row++) {
        const square = flipped ? row * 8 + 7 : (7 - row) * 8, start = (row + 8) * 4;
        expect((points.getZ(start) + points.getZ(start + 2)) / 2).toBeCloseTo(squareToWorld(square, flipped).z, 5);
        if (row !== 0 && row !== 7) continue;
        const rook = standee(s, square, R, square >= 56);
        const left = Math.min(...cardCorners(rook, s).map(v => v.x));
        const right = Math.max(...[0, 1, 2, 3].map(i =>
          new THREE.Vector3().fromBufferAttribute(points, start + i).project(s.camera).x));
        expect((left - right) * w / 2).toBeGreaterThan(1);
        s.removePiece(rook); rook.dispose();
      }
    }
    s.dispose();
  });

  it('keeps a narrow rook symbol at the usual compact width', () => {
    const s = makeScene({ fit: 2 }, 320);
    const bank = { ...stillBankOf('rook', 'white'), character: 'symbol', boardScale: 0.1 };
    const symbol = new AnimatedPaperPiece({ ...s.pieceOptions(), square: 2, pieceCode: R, bank });
    s.addPiece(symbol);
    expect(symbol.hingeGroup.scale.x).toBe(0.92);
    s.dispose();
  });

  it.each([[320, 304, 326], [390, 386, 414], [391, 387, 414], [402, 398, 426], [440, 436, 465], [450, 446, 478]])('keeps the rim and the pawn behind a rook legible at %i px', (viewport, w, h) => {
    const s = makeScene({ fit: 2 }, viewport);
    s.resize(w, h);
    const picker = new PaperPicker(s);
    const labels = s.boardGroup.getObjectByName('kd-board-coords') as THREE.Mesh;
    const frame = s.boardGroup.getObjectByName('kd-board-frame') as THREE.Mesh;
    const points = labels.geometry.getAttribute('position'), uv = labels.geometry.getAttribute('uv');
    const down = new THREE.Vector3(0, -1, 0);
    for (const flipped of [false, true]) {
      s.flip(flipped, false);
      s.scene.updateMatrixWorld(true);
      for (let sq = 0; sq < 64; sq++) {
        const { x, z } = squareToWorld(sq, flipped);
        const ndc = new THREE.Vector3(x, 0, z).project(s.camera);
        expect(picker.pickNdc(ndc.x, ndc.y)).toEqual({ square: sq, via: 'ground' });
      }
      const projected = (square: number) => {
        const { x, z } = squareToWorld(square, flipped);
        return new THREE.Vector3(x, 0, z).project(s.camera);
      };
      const far = flipped ? 0 : 56, a = projected(far);
      expect(Math.abs(projected(far + 1).x - a.x) * w / 2).toBeGreaterThanOrEqual(31);
      expect(Math.abs(projected(far ^ 8).y - a.y) * h / 2).toBeGreaterThanOrEqual(25);
      const order = flipped ? 'hgfedcba12345678' : 'abcdefgh87654321';
      for (let slot = 0; slot < 16; slot++) {
        const row = slot < 8 ? 'abcdefgh' : '12345678';
        expect(row[uv.getX(slot * 4) * 8]).toBe(order[slot]);
        expect(uv.getY(slot * 4)).toBe(slot < 8 ? 0.5 : 0);
        const center = slot < 8
          ? (points.getX(slot * 4) + points.getX(slot * 4 + 2)) / 2
          : (points.getZ(slot * 4) + points.getZ(slot * 4 + 2)) / 2;
        const squareCentre = ((slot % 8) - 3.5) * TILE_SIZE;
        expect(center).toBeCloseTo(squareCentre, 5);
        const left = new THREE.Vector3().fromBufferAttribute(points, slot * 4).project(s.camera);
        const right = new THREE.Vector3().fromBufferAttribute(points, slot * 4 + 1).project(s.camera);
        expect((right.x - left.x) * w / 2).toBeGreaterThan(7);
        for (let j = 0; j < 4; j++) {
          const p = new THREE.Vector3().fromBufferAttribute(points, slot * 4 + j);
          expect(slot < 8 ? p.z : -p.x).toBeGreaterThan(BOARD_HALF);
          const hit = new THREE.Raycaster(new THREE.Vector3(p.x, 1, p.z), down).intersectObject(frame)[0];
          expect(p.y - hit.point.y).toBeCloseTo(0.003, 2);
          const ndc = p.project(s.camera);
          expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y))).toBeLessThan(1);
        }
      }
      for (const black of [false, true]) {
        const rook = standee(s, black ? 60 : 3, R, black), pawn = standee(s, rook.square ^ 8, P, black);
        const [near, far] = black === flipped ? [rook, pawn] : [pawn, rook];
        expect((Math.min(...cardCorners(far, s).map(v => v.y)) - Math.max(...cardCorners(near, s).map(v => v.y))) * h / 2).toBeGreaterThan(1);
        const head = pawn.crownWorldPosition().project(s.camera);
        expect(picker.pickNdc(head.x, head.y)).toEqual({ square: pawn.square, via: 'piece' });
        for (const p of [rook, pawn]) {
          const foot = p.root.getWorldPosition(new THREE.Vector3()).project(s.camera);
          expect(picker.pickNdc(foot.x, foot.y)).toEqual({ square: p.square, via: 'piece' });
          expect(picker.pickNdc(foot.x, foot.y, { selected: p.square }).via).toBe('selected');
          const target = { selected: 24, marked: new Set([p.square]), anchors: new Map([[p.square, [20, 20] as const]]) };
          expect(picker.pickNdc(foot.x, foot.y, target)).toEqual({ square: p.square, via: 'target' });
        }
        for (const p of [rook, pawn]) { s.removePiece(p); p.dispose(); }
      }
    }
    s.dispose();
  });

  it.each([[451, 447, 479], [580, 478, 512], [768, 640, 686], [1032, 829, 888], [1366, 868, 930]])(
    'protects the touch area of the pawn in front of every back file at %i px', (viewport, w, h) => {
      for (const flipped of [false, true]) {
        const s = makeScene({ fit: 2 }, viewport);
        s.resize(w, h); s.flip(flipped, false);
        const picker = new PaperPicker(s);
        const back = flipped ? 56 : 0, rank = back ^ 8;
        for (let file = 0; file < 8; file++) {
          standee(s, back + file, file % 2 ? R : O, flipped);
          standee(s, rank + file, P, flipped);
        }
        for (let square = rank; square < rank + 8; square++) {
          const { x, z } = squareToWorld(square, flipped);
          const pt = new THREE.Vector3(x, 0, z).project(s.camera);
          for (const dy of [-8, -4, 0, 4, 8]) {
            const hit = picker.pickNdc(pt.x, pt.y - 2 * dy / h);
            expect(hit.square, 'pawn on ' + square + ', offset ' + dy).toBe(square);
          }
        }
        s.dispose();
      }
    });

  it('updates existing pieces, labels and cast shadows when only the page crosses the breakpoint', () => {
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    const s = makeScene({ fit: 2, profile: { ...PROFILE, tier: 'mobile', shadows: 'pcf', shadowMapSize: 2048 } }, 1440);
    s.resize(370, 396);   // a narrow canvas inside a wide page
    const desktop = pose(s);
    const rook = standee(s, 0, R), pawn = standee(s, 8, P);
    const key = s.scene.children.find(o => o instanceof THREE.DirectionalLight && o.castShadow) as THREE.DirectionalLight;
    const sun = key.position.clone();
    const reach = () => Math.hypot(key.position.x, key.position.z) / key.position.y;
    const wideReach = reach();
    const cross = (viewport: number) => { vi.stubGlobal('innerWidth', viewport); win.dispatchEvent(new Event('resize')); };
    // The wide rook narrows to its square on the full-size board too, and keeps its shape.
    const full = rook.hingeGroup.scale.clone(), depth = rook.root.scale.z;
    expect(depth).toBe(0.65);
    expect(full.x).toBeLessThan(1);
    expect(full.y).toBeCloseTo(full.x / 0.85, 10);
    expect(wideReach).toBeCloseTo(Math.hypot(1.2, 0.65) / 0.76, 8);
    cross(451);
    const tile = s.boardGroup.getObjectByName('kd-tile-0') as THREE.Mesh;
    const slimGeo = tile.geometry, phone = pose(s);
    s.setCoordinates(false);
    cross(450);
    expect(rook.hingeGroup.scale.x).toBeLessThan(0.92);
    expect(rook.hingeGroup.scale.y).toBe(0.736);
    expect(pawn.hingeGroup.scale.y).toBe(1);
    expect(reach() / wideReach).toBeCloseTo(0.76 / 3.2, 8);
    expect(s.boardGroup.getObjectByName('kd-board-coords')?.visible).toBe(false);
    expect(tile.geometry).toBe(slimGeo);
    expect(s.camera.position.x).toBeLessThan(phone.p.x);
    cross(390);
    expect(rook.hingeGroup.scale.y).toBe(0.736);
    cross(320);
    expect(rook.hingeGroup.scale.y).toBe(0.736);
    // A piece taken off the board returns to its plain size, and the compact pose returns with it.
    const phoneScale = rook.hingeGroup.scale.clone();
    s.removePiece(rook);
    expect([rook.hingeGroup.scale.x, rook.hingeGroup.scale.y, rook.root.scale.z]).toEqual([1, 1, 1]);
    s.addPiece(rook);
    expect(rook.hingeGroup.scale.equals(phoneScale)).toBe(true);
    cross(451);
    expect(rook.hingeGroup.scale.equals(full)).toBe(true);
    expect(rook.root.scale.z).toBe(depth);
    expect(s.camera.position.equals(phone.p)).toBe(true);
    expect(s.boardGroup.getObjectByName('kd-board-corner-coords')?.visible).toBe(false);
    cross(1440);
    expect(s.fit).toBe(1);
    expect(key.position.distanceTo(sun)).toBeLessThan(1e-10);
    expect(s.camera.position.equals(desktop.p)).toBe(true);
    s.dispose();
  });
});

describe('PaperBoardScene.setPaused', () => {
  it('freezes the ticks and makes 0 draws while paused; resumes with a normal dt', () => {
    const s = makeScene();
    const seen = mover(s, 1.0);
    advance(200);
    s.setPaused(true);
    expect(s.paused).toBe(true);
    const t = seen.t, d = s.stats.draws;
    advance(2000);
    expect(seen.t).toBe(t);
    expect(s.stats.draws - d).toBe(0);
    s.setPaused(false);
    advance(50);
    expect(seen.t).toBeGreaterThan(t);
    expect(Math.max(...seen.dts)).toBeLessThanOrEqual(0.05);
    advance(2000);
    expect(seen.t).toBeGreaterThanOrEqual(1.0);
    const rest = s.stats.draws;
    advance(2000);
    expect(s.stats.draws).toBe(rest);
    s.dispose();
  });

  it('still draws one real change while paused (a resize), then stops', () => {
    const s = makeScene();
    s.setPaused(true);
    const d = s.stats.draws;
    s.resize(800, 900);
    advance(500);
    expect(s.stats.draws - d).toBe(1);
    s.dispose();
  });
});

describe('PaperBoardScene.triggerHitStop', () => {
  it('holds the peak frame for the asked ms with no draws, then resumes with a normal dt', () => {
    const s = makeScene();
    const seen = mover(s, 2.0);
    advance(200);
    s.triggerHitStop(70);
    expect(s.hitStopActive).toBe(true);
    const t = seen.t, d = s.stats.draws;
    advance(50);
    expect(seen.t).toBe(t);
    expect(s.stats.draws - d).toBe(0);
    advance(100);
    expect(s.hitStopActive).toBe(false);
    expect(seen.t).toBeGreaterThan(t);
    expect(Math.max(...seen.dts)).toBeLessThanOrEqual(0.05);
    s.dispose();
  });

  it(`clamps to ${100} ms`, () => {
    expect(HIT_STOP_MAX_MS).toBe(100);
    const s = makeScene();
    const seen = mover(s, 2.0);
    advance(100);
    s.triggerHitStop(5000);
    const t = seen.t;
    advance(90);
    expect(seen.t).toBe(t);
    advance(40);
    expect(seen.t).toBeGreaterThan(t);
    s.triggerHitStop(-20);
    expect(s.hitStopActive).toBe(false);
    s.triggerHitStop(Number.NaN);
    expect(s.hitStopActive).toBe(false);
    s.dispose();
  });

  it('is a no-op under reduced motion, and setReducedMotion(true) clears one in progress', () => {
    const calm = makeScene({ reducedMotion: true });
    calm.triggerHitStop(80);
    expect(calm.hitStopActive).toBe(false);
    calm.dispose();

    const s = makeScene();
    const seen = mover(s, 2.0);
    advance(100);
    s.triggerHitStop(100);
    s.setReducedMotion(true);
    expect(s.hitStopActive).toBe(false);
    const t = seen.t;
    advance(20);
    expect(seen.t).toBeGreaterThan(t);
    s.dispose();
  });

  it('clearHitStop() resumes at once, and dispose() clears it', () => {
    const s = makeScene();
    const seen = mover(s, 2.0);
    advance(100);
    s.triggerHitStop(100);
    s.clearHitStop();
    const t = seen.t;
    advance(20);
    expect(seen.t).toBeGreaterThan(t);
    s.triggerHitStop(100);
    s.dispose();
    expect(s.hitStopActive).toBe(false);
  });

  it('makes 0 draws at rest after a hit-stop at rest', () => {
    const s = makeScene();
    const d = s.stats.draws;
    s.triggerHitStop(90);
    advance(2000);
    expect(s.stats.draws - d).toBe(0);
    expect(queue.size).toBe(0);
    s.dispose();
  });
});

describe('PaperBoardScene.kickCamera', () => {
  it('dips the camera down at most 0.24 * S * strength, and settles to the exact base pose', () => {
    const s = makeScene();
    const base = pose(s), S = TILE_SIZE / 4;
    s.kickCamera(1, 1, 0);
    let minY = Infinity, maxNudge = 0;
    for (let i = 0; i < 120; i++) {
      advance(1000 / 60);
      minY = Math.min(minY, s.camera.position.y - base.p.y);
      maxNudge = Math.max(maxNudge, Math.abs(s.camera.position.x - base.p.x));
    }
    expect(minY).toBeLessThan(-0.05 * S);
    expect(minY).toBeGreaterThanOrEqual(-0.24 * S - 1e-9);
    expect(maxNudge).toBeGreaterThan(0);
    expect(maxNudge).toBeLessThanOrEqual(0.08 * S + 1e-9);
    advance(2000);
    expect(s.cameraKickActive).toBe(false);
    expect(s.camera.position.equals(base.p)).toBe(true);
    expect(s.camera.quaternion.equals(base.q)).toBe(true);
    const d = s.stats.draws;
    advance(2000);
    expect(s.stats.draws - d).toBe(0);
    s.dispose();
  });

  it('clamps the strength to 1.5 and stays bounded on repeated kicks', () => {
    const s = makeScene();
    const base = pose(s), S = TILE_SIZE / 4;
    let minY = Infinity;
    for (let k = 0; k < 6; k++) {
      s.kickCamera(99, 0, 1);
      for (let i = 0; i < 4; i++) { advance(1000 / 60); minY = Math.min(minY, s.camera.position.y - base.p.y); }
    }
    expect(minY).toBeGreaterThanOrEqual(-0.24 * S * 1.5 - 1e-9);
    advance(3000);
    expect(s.camera.position.equals(base.p)).toBe(true);
    s.dispose();
  });

  it('is a no-op under reduced motion and snaps back when reduced motion turns on', () => {
    const calm = makeScene({ reducedMotion: true });
    const b0 = pose(calm);
    calm.kickCamera(1);
    advance(100);
    expect(calm.camera.position.equals(b0.p)).toBe(true);
    calm.dispose();

    const s = makeScene();
    const base = pose(s);
    s.kickCamera(1.2, 0.5, 0.5);
    advance(30);
    expect(s.camera.position.equals(base.p)).toBe(false);
    s.setReducedMotion(true);
    expect(s.cameraKickActive).toBe(false);
    expect(s.camera.position.equals(base.p)).toBe(true);
    expect(s.camera.quaternion.equals(base.q)).toBe(true);
    s.dispose();
  });

  it('keeps the base pose of the latest resize', () => {
    const s = makeScene();
    s.kickCamera(1);
    advance(30);
    s.resize(500, 700);
    const fresh = new PaperBoardScene({ canvas: stubCanvas(), profile: PROFILE });
    fresh.resize(500, 700);
    advance(3000);
    expect(s.camera.position.distanceTo(fresh.camera.position)).toBeLessThan(1e-9);
    expect(s.camera.quaternion.angleTo(fresh.camera.quaternion)).toBeLessThan(1e-9);
    s.dispose(); fresh.dispose();
  });

  it('holds still in a hit-stop: the thump plays after the freeze', () => {
    const s = makeScene();
    const base = pose(s);
    s.triggerHitStop(80);
    s.kickCamera(1);
    advance(60);
    expect(s.camera.position.equals(base.p)).toBe(true);
    let minY = Infinity;
    for (let i = 0; i < 6; i++) { advance(1000 / 60); minY = Math.min(minY, s.camera.position.y); }
    expect(minY).toBeLessThan(base.p.y);
    s.dispose();
  });
});

describe('PaperBoardScene.pulseTileDip', () => {
  const tileY = (s: Scene, sq: number) => (s.boardGroup.getObjectByName(`kd-tile-${sq}`) as THREE.Mesh).position.y;

  it('dips the tile at most the clamped depth (never past 38 % of its thickness) and restores it exactly', () => {
    expect(TILE_DIP.max).toBe(0.04);
    expect(TILE_DIP.max / TILE_THICKNESS).toBeLessThanOrEqual(0.39);
    const s = makeScene();
    const rest = tileY(s, 27);
    s.pulseTileDip(27, 1);   // clamped to 0.04
    let min = Infinity;
    for (let i = 0; i < 60; i++) { advance(1000 / 60); min = Math.min(min, s.getTileLift(27)); }
    expect(min).toBeLessThan(-0.02);
    expect(min).toBeGreaterThanOrEqual(-0.04 - 1e-9);
    advance(2000);
    expect(s.getTileLift(27)).toBe(0);
    expect(tileY(s, 27)).toBe(rest);
    const d = s.stats.draws;
    advance(2000);
    expect(s.stats.draws - d).toBe(0);
    s.dispose();
  });

  it('defaults to FEEL_PORT.tileDip and clamps a shallow ask up to 0.01', () => {
    expect(TILE_DIP.depth).toBeCloseTo(0.026, 6);
    const s = makeScene();
    s.pulseTileDip(10, 0);
    let min = 0;
    for (let i = 0; i < 30; i++) { advance(1000 / 60); min = Math.min(min, s.getTileLift(10)); }
    expect(min).toBeLessThan(-0.005);
    expect(min).toBeGreaterThanOrEqual(-0.01 - 1e-9);
    s.dispose();
  });

  it('is a no-op under reduced motion', () => {
    const s = makeScene({ reducedMotion: true });
    s.pulseTileDip(27);
    advance(100);
    expect(s.getTileLift(27)).toBe(0);
    s.dispose();
  });

  it('rides the hover lift and restores it, and the corner glyph returns to rest height after a dip on a1', () => {
    const s = makeScene({ fit: 2 }, 451);
    const corners = s.boardGroup.getObjectByName('kd-board-corner-coords') as THREE.Mesh;
    expect(corners).toBeTruthy();
    const ys = () => Array.from({ length: 64 }, (_, i) => (corners.geometry.getAttribute('position') as THREE.BufferAttribute).getY(i));
    const rest = ys();
    expect(new Set(rest).size).toBe(1);
    s.pulseTileDip(0);   // a1: a file and a rank label sit on it
    advance(40);
    expect(Math.min(...ys())).toBeLessThan(rest[0]);
    advance(2000);
    expect(ys()).toEqual(rest);
    s.setTileLift(0, 0.2);
    advance(100);
    s.pulseTileDip(0);
    advance(60);
    s.setTileLift(null);
    advance(3000);
    expect(ys()).toEqual(rest);
    expect(s.getTileLift(0)).toBe(0);
    s.dispose();
  });

  it('defaults to frameless=true and pieceScale=1.25 and scales fitCamera top allowance to prevent rank-8 clipping', () => {
    const def = makeScene();
    expect(def.frameless).toBe(true);
    expect(def.pieceScale).toBe(1.25);
    const opts = def.pieceOptions();
    expect(opts.frameless).toBe(true);
    const base = makeScene({ frameless: false, pieceScale: 1 });
    expect(base.frameless).toBe(false);
    expect(base.pieceScale).toBe(1);
    expect(opts.unitsPerBoardPx).toBeCloseTo(base.pieceOptions().unitsPerBoardPx * 1.25, 9);
    // 1.25x piece scale pulls the camera back to keep rank-8 pieces inside the top margin on both desktop and phone
    def.resize(1280, 720);
    base.resize(1280, 720);
    expect(def.camera.position.length()).toBeGreaterThan(base.camera.position.length());
    def.resize(390, 844);
    base.resize(390, 844);
    expect(def.camera.position.length()).toBeGreaterThanOrEqual(base.camera.position.length());
    def.dispose();
    base.dispose();
  });

  it('hands its lean and height stretch to the pieces (56° and 1 by default, clamped) and fits the far rank for them', () => {
    const rad = (d: number) => (d * Math.PI) / 180;
    const def = makeScene();
    expect(def.cardLean).toBeCloseTo(rad(56), 12);
    expect(def.yScale).toBe(1);
    expect(def.pieceOptions()).toMatchObject({ cardLean: def.cardLean, yScale: 1 });
    const wild = makeScene({ cardLean: rad(80), yScale: 9 });
    expect(wild.cardLean).toBeCloseTo(rad(56), 12);
    expect(wild.yScale).toBe(1.35);
    wild.dispose();
    // the far rank's tops stay inside the frame: a taller card (yscale) or one square on to the camera (56°) pulls it back
    const flat = makeScene({ cardLean: rad(22), yScale: 1 }), tall = makeScene({ cardLean: rad(22), yScale: 1.18 }), square = makeScene({ cardLean: rad(56), yScale: 1 });
    for (const sc of [flat, tall, square]) sc.resize(1280, 720);
    expect(tall.camera.position.length()).toBeGreaterThan(flat.camera.position.length());
    expect(square.camera.position.length()).toBeGreaterThan(flat.camera.position.length());
    // on a phone the board's width sets the distance: the taller cards still fit, and never pull the camera in
    for (const sc of [flat, tall, square]) sc.resize(390, 844);
    expect(tall.camera.position.length()).toBeGreaterThanOrEqual(flat.camera.position.length());
    expect(square.camera.position.length()).toBeGreaterThanOrEqual(flat.camera.position.length());
    for (const sc of [flat, tall, square, def]) sc.dispose();
  });

  it.each(['', '?piecescale=2&yscale=1.35'])('fits both far-rank white rooks on a flipped 390 × 844 board (%s)', (search) => {
    const s = makeScene({ fit: 2, pieceScale: pieceScaleOf(search), yScale: yScaleOf(search) });
    s.resize(390, 844);
    s.flip(true, false);

    for (const square of [0, 7]) {
      const p = new AnimatedPaperPiece({ ...s.pieceOptions(), square, pieceCode: R, bank: stillBankOf('rook', 'white') });
      s.addPiece(p);
      const corners = p.cardMesh.geometry.getAttribute('position');
      for (let i = 0; i < corners.count; i++) {
        const ndc = p.cardMesh.localToWorld(new THREE.Vector3().fromBufferAttribute(corners, i)).project(s.camera);
        expect(Math.abs(ndc.x)).toBeLessThan(1);
        expect(Math.abs(ndc.y)).toBeLessThan(1);
      }
    }
    if (!search) {
      const edge = BOARD_HALF + 0.25 * (TILE_SIZE / 4);
      const screenEdge = new THREE.Vector3(edge, 0, edge).project(s.camera).x;
      expect(screenEdge).toBeCloseTo(0.985, 2);
    }
    s.dispose();
  });
});
