import { describe, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import type { PaperSceneHost } from '../types';
import { TILE_SIZE } from '../types';
import { emptyMarks } from '../../plain-marks';
import { captureTiming, warmCaptureMasks } from '../PaperCombat';
import { fallSpace, recoilFrame, type Blow } from '../PaperDefeat';
import { followCut, sabrePoint } from './Sabre';
import { recoilAt } from './Backwash';
import { closeIn, DuelLens, fightingMarks, Stance } from './Duel';
import { knightArc } from './Dive';
import { clearBehind, flightMs } from './Arrow';
import { pressure } from './Strike';
import { reach } from './Weapons';
import { StrikeInk } from './StrikeInk';
import { decodeCollapse } from './CollapseSheet';
import { CLATTER_MS, SHATTER_MS, paperHeight } from './Fragments';
import { COOL_MS, emberHeight, flare } from './Embers';
import { glance, plates, RIM, scraps } from './PlateFlight';

describe('capture contact', () => {
  it('loses speed against either rim and leaves the centre unchanged', () => {
    for (const s of [-1,1]) {
      expect(glance(s*3)).toBe(s*3);
      expect(glance(s*RIM)).toBe(s*RIM);
      const returned = Math.abs(glance(s*(RIM+1)));
      expect(returned).toBeLessThan(RIM);
      expect(returned).toBeGreaterThan(RIM-1);
    }
  });

  it('catches the split in a second flash, then skips once and cools on the stone', () => {
    expect(flare(0)).toBe(0);
    expect(flare(SHATTER_MS+50)).toBe(1);
    expect(flare(COOL_MS)).toBe(0);
    expect(emberHeight(-80,230,.5)).toBeGreaterThan(0);
    expect(emberHeight(0,230,.5)).toBe(0);
    expect(emberHeight(30,230,.5)).toBeGreaterThan(0);
    expect(emberHeight(90,230,.5)).toBe(0);
    const heights = (ms: number) => scraps.filter(p=>p.broad).map(p=>paperHeight((ms-SHATTER_MS-p.lag)/p.life,p.height));
    expect(heights(CLATTER_MS)).toHaveLength(plates.length);
    expect(Math.min(...heights(CLATTER_MS-1))).toBeGreaterThan(0);
    expect(Math.min(...heights(CLATTER_MS))).toBeCloseTo(0,8);
  });
  it('releases armour from the figure, bounces at the tile and settles before the fade', () => {
    for (const height of [.17,.5,.96]) {
      expect(paperHeight(0,height)).toBe(height);
      expect(paperHeight(.13,height)).toBeGreaterThan(height);
      expect(paperHeight(.67,height)).toBe(0);
      expect(paperHeight(.74,height)).toBeGreaterThan(0);
      expect(paperHeight(.74,height)).toBeLessThan(.08);
      expect(paperHeight(.89,height)).toBe(0);
      expect(paperHeight(1,height)).toBe(0);
    }
  });

  it('accelerates into contact and only lets the spear carry through the target', () => {
    for (const thrust of [true,false]) {
      expect(reach(-240,thrust)).toBe(0);
      expect(reach(-75,thrust)).toBeLessThan(.3);
      expect(reach(0,thrust)).toBe(1);
    }
    expect(reach(68,false)).toBe(1);
    expect(reach(68,true)).toBeGreaterThan(1);
  });
  it('reserves the push for the swing and keeps taps in register through contact and cancellation', () => {
    const camera = new PerspectiveCamera(52,1,.1,200);
    camera.position.set(0,33,26);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    const normal = camera.projectionMatrix.clone();
    const lens = new DuelLens({ camera, allPieces: () => [], isPhone: true } as unknown as PaperSceneHost);
    const a = new Vector3(-1,2,6), b = new Vector3(-1,2,1);
    expect(closeIn(-320,320)).toBe(0);
    expect(closeIn(-100,320)).toBeLessThan(.47);
    expect(closeIn(0,320)).toBe(1);
    for (const t of [-110,0,110]) {
      lens.start();
      lens.lean(closeIn(t,320),a,b);
      lens.finish();
      expect(camera.projectionMatrix.elements[0]).toBeGreaterThan(normal.elements[0]);
      for (const p of [a,b,new Vector3(9,0,9)]) {
        expect(p.clone().project(camera).unproject(camera).distanceTo(p)).toBeLessThan(1e-8);
      }
    }
    lens.reset();
    expect(camera.projectionMatrix.equals(normal)).toBe(true);
  });

  it('clears only the playback route through the capture, leaving legal targets, check and landing visible', () => {
    const marks = emptyMarks();
    const color = '#ffff00';
    marks.check = 27;
    marks.rings.push({square:27,color,role:'target'}, {square:27,color,role:'state'},
      {square:27,color,role:'focus',shape:'capture'}, {square:11,color,role:'actor'}, {square:35,color,role:'landing'});
    marks.paths.push({squares:[11,27],color},{squares:[35,43],color});
    const next = fightingMarks(marks,[27]);
    expect(next.rings).toEqual([marks.rings[1],marks.rings[2],marks.rings[4]]);
    expect(next.paths).toEqual(marks.paths.slice(1));
    expect(next.check).toBe(27);
    expect(fightingMarks(marks,[])).toBe(marks);
  });

  it('prepares capture masks one at a time and abandons a stale selection', () => {
    const idle: (() => void)[] = [], warmed: number[] = [], bends: number[] = [];
    vi.stubGlobal('requestIdleCallback',(f: () => void) => idle.push(f));
    let active = true;
    try {
      warmCaptureMasks([36,45],square => ({ prepareMask: () => warmed.push(square), prepareRecoil: () => bends.push(square) }),() => active);
      expect(warmed).toEqual([]);
      idle.shift()!();
      expect(warmed).toEqual([36]);
      active = false;
      idle.shift()!();
      expect(warmed).toEqual([36]);
      expect(bends).toEqual([36]);
      expect(idle).toHaveLength(0);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps the blade up through the split and rocks the next rank after contact', () => {
    expect(followCut(-89)).toBe(0);
    expect(followCut(95)).toBe(1);
    expect(followCut(210)).toBeGreaterThan(.99);
    expect(followCut(430)).toBe(0);
    expect(recoilAt(0,1)).toBe(0);
    expect(recoilAt(40,Math.SQRT2)).toBe(0);
    expect(recoilAt(84,1)).toBeGreaterThan(.85);
    expect(recoilAt(220,1)).toBeLessThan(0);
    expect(recoilAt(330,Math.SQRT2)).toBe(0);
  });

  it('winds up, holds the striking pose, and relaxes before the next step', () => {
    expect(pressure(-340, 340)).toEqual({ load: 0, hit: 0 });
    expect(pressure(-140, 340).load).toBeGreaterThan(0.9);
    expect(pressure(0, 340).hit).toBeCloseTo(1);
    expect(pressure(25, 340).hit).toBeCloseTo(1);
    expect(pressure(captureTiming('queen', 2).follow, 340)).toEqual({ load: 0, hit: 0 });
    expect(captureTiming('rook', 7).approach).toBeGreaterThan(captureTiming('rook', 2).approach);
  });

  it('keeps the feet planted through recoil and carries the fall away on either orientation', () => {
    for (const z of [-1, 1]) {
      const blow: Blow = { mode: 'cut', x: 0, z, force: 1 };
      const brace = recoilFrame(blow, 0);
      expect(brace.sy).toBeLessThan(.9);
      expect(brace.split!.tilt * brace.split!.lowTilt).toBeLessThan(0);
      expect(Math.abs(brace.rock)).toBeLessThan(.2);
      expect(recoilFrame(blow,.27).split!.tilt).toBeLessThan(0);
      const recoil = recoilFrame(blow, 0.1);
      expect(Math.hypot(recoil.x, recoil.y, recoil.z)).toBe(0);
      expect(Math.abs(recoil.rock)).toBeGreaterThan(0.3);
      expect(recoilFrame(blow, 0.6).z * z).toBeGreaterThan(0);
      expect(recoilFrame(blow, 1).sy).toBe(1);
    }
  });

  it('drives opposing and escalating body reactions for a smash, bite and throw', () => {
    const blow: Blow = { mode: 'crush', x: 1, z: 0, force: 1 };
    expect(recoilFrame(blow, 0.16).sy).toBeLessThan(0.7);
    expect(recoilFrame({ ...blow, mode: 'bite' }, 0.8).x).toBeLessThan(0);
    expect(recoilFrame({ ...blow, mode: 'thrown' }, 0.35).y).toBeGreaterThan(0.5);
    expect(recoilFrame({ ...blow, mode: 'bite', force: 1.65 }, 0.12).rock).toBeLessThan(recoilFrame(blow, 0.12).rock);
  });

  it('folds a card on the last file without throwing it onto the letters', () => {
    for (const flipped of [false, true]) {
      const dir = { x: flipped ? 1 : -1, z: 0 };
      const flank = fallSpace(new Uint8Array(64), 24, flipped, dir);
      const pose = recoilFrame({ ...dir, flank, mode: 'thrown', force: 1 }, 0.55);
      expect(pose.x * dir.x).toBeGreaterThan(0);
      expect(Math.abs(pose.x)).toBeLessThan(0.72);
      expect(Math.abs(pose.rock)).toBeLessThan(0.5);
    }
  });

  it('keeps a recoil on the back rank inside the frame while leaving the free flank open', () => {
    for (const z of [-1,1]) for (const mode of ['cut','thrown','impale'] as const) {
      const hit: Blow = { mode,x:0,z,force:1,flank:.55,endRank:true };
      const landing=recoilFrame(hit,.58);
      expect(landing.z*z).toBeGreaterThan(0);
      expect(Math.abs(landing.z)).toBeLessThan(TILE_SIZE*.1);
      expect(landing.x).toBeGreaterThan(0);
    }
  });

  it('carries an open swing clear of the shoulder without throwing the card onto a neighbour', () => {
    const board = new Uint8Array(64);
    for (const side of [-1,1]) for (const x of [0,side/Math.sqrt(5),side*2/Math.sqrt(5)]) {
      const dir = {x,z:-Math.sqrt(1-x*x)};
      const blow: Blow = { ...dir, mode:x ? 'impale' : 'crush', force:1, swing:true };
      board.fill(0);
      const distance = () => {
        const flank = fallSpace(board,35,false,dir,true);
        return Math.abs(recoilFrame({...blow,flank},.52).x)/TILE_SIZE;
      };
      expect(distance()).toBeGreaterThan(.83);
      board[34]=board[36]=1;
      expect(distance()).toBeLessThan(.61);
      board.fill(0);
      board[42]=board[44]=1;
      expect(distance()).toBeLessThan(.61);
    }
  });

  it('folds away from a hammer or a dive when the border is the only space behind the defender', () => {
    for (const flipped of [true,false]) for (const side of [-1,1]) {
      const file = (side<0)!==flipped ? 0 : 7;
      for (const x of [0,.447*side]) {
        const dir = {x,z:-Math.sqrt(1-x*x)};
        const flank = fallSpace(new Uint8Array(64),40+file,flipped,dir,true);
        const pose = recoilFrame({...dir,flank,swing:true,mode:'crush',force:1},.4);
        expect(pose.x*side).toBeGreaterThan(0);
        expect(Math.abs(pose.x)).toBeLessThan(.65);
      }
    }
  });

  it('keeps the stage scale across repeated poses and an intervening resize', () => {
    const group = new Group();
    group.scale.set(0.83, 0.87, 0.5);
    const stance = new Stance(group);
    stance.set(1.3, 0.8); stance.set(1.2, 1.1);
    expect(group.scale.x).toBeCloseTo(0.83*1.2);
    group.scale.set(0.93, 0.95, 0.6);
    stance.set(1.2, 0.7); stance.reset();
    expect(group.scale.toArray()).toEqual([0.93, 0.95, 0.6]);
  });

  it('keeps a Knight inside the far edge and mirrors his approach on a turned board', () => {
    const forward = knightArc(18,35,false), corner = knightArc(41,56,false);
    expect(forward.height).toBeGreaterThan(3);
    expect(corner.height).toBeLessThan(2);
    expect(corner.bow).toBeGreaterThan(0);
    expect(knightArc(63-41,63-56,true)).toEqual(corner);
    expect(knightArc(35,18,false).height).toBeLessThan(forward.height);
  });

  it('gives a long shot more airtime without using up the draw', () => {
    expect(flightMs(19,35)).toBe(184);
    expect(flightMs(19,35)).toBe(flightMs(19,21));
    expect(flightMs(0,63)).toBeGreaterThan(flightMs(19,21));
    expect(flightMs(0,63)).toBeLessThan(240);
  });

  it('carries a shot through clear space but stops at another piece or the rim', () => {
    const board = new Uint8Array(64);
    expect(clearBehind(board,19,35)).toBe(true);
    board[43] = 1;
    expect(clearBehind(board,19,35)).toBe(false);
    expect(clearBehind(board,27,43)).toBe(true);
    expect(clearBehind(board,5,7)).toBe(false);
    expect(clearBehind(board,21,5)).toBe(false);
    const jab: Blow = { mode:'impale', force:1, x:0, z:-1 };
    expect(recoilFrame({ ...jab, arrow:true },.54).z).toBeLessThan(recoilFrame(jab,.54).z);
  });

  it('finds room for the fall without crossing the blade on either side of a flipped board', () => {
    const board = new Uint8Array(64);
    const d4 = 27;
    board[d4+1] = board[d4+9] = 1;
    for (const flipped of [false, true]) {
      const dir = { x: 0, z: flipped ? 1 : -1 };
      const flank = fallSpace(board, d4, flipped, dir);
      expect(flank).toBe(flipped ? 1 : -1);
      const pose = recoilFrame({ ...dir, flank, mode: 'cut', force: 1 }, 0.48);
      expect(pose.x * flank).toBeGreaterThan(1);
      expect(sabrePoint(0.7, dir.x, -dir.z, flank).x * pose.x).toBeLessThan(0);
      expect(Math.hypot(...Object.values(sabrePoint(0, dir.x, -dir.z, flank)))).toBe(0);
      expect(fallSpace(board, 7, flipped, dir)).toBe(flipped ? 1 : -1);
    }
    board[d4-1] = board[d4+7] = 1;
    expect(Math.abs(fallSpace(board, d4, false, { x: 0, z: -1 }))).toBeLessThan(0.3);
  });

  it('uses the open shoulder for a hammer swing on either orientation', () => {
    for (const flipped of [true,false]) {
      const dir = {x:0,z:flipped ? 1 : -1};
      const board = new Uint8Array(64);
      const side = flipped ? -1 : 1;
      expect(fallSpace(board,33,flipped,dir,true)).toBe(-side);
      expect(fallSpace(board,38,flipped,dir,true)).toBe(side);
      board[27]=1;
      expect(fallSpace(board,36,flipped,dir,true)).toBe(-side);
      board[27]=0; board[29]=1;
      expect(fallSpace(board,36,flipped,dir,true)).toBe(side);
    }
  });

  it('braces, flies and sheds the whole painting before the next beat', () => {
    const hit: Blow = { x:0, z:-1, mode:'impale', force:1 };
    for (const blow of [{ ...hit, arrow:true }, { ...hit, arrow:false }, { ...hit, swing:true }, { ...hit, swing:true, mode:'crush' as const }]) {
      const brace = recoilFrame(blow,0);
      expect(brace.sy).toBeLessThan(.9);
      expect(brace.y).toBe(0);
      const flight = recoilFrame(blow,.41);
      expect(flight.y).toBeGreaterThan(0);
      expect(flight.opacity).toBe(1);
      expect(recoilFrame(blow,.7).opacity).toBeLessThan(.55);
      expect(recoilFrame(blow,.9).opacity).toBe(0);
    }
    expect(recoilFrame(hit,.9).opacity).toBe(1);
  });

  it('reuses both draws, clears the last stroke, and releases the buffers', () => {
    const layer = new Group(), ink = new StrikeInk(layer, new PerspectiveCamera());
    expect(layer.children).toHaveLength(2);
    ink.start();
    ink.air.streak(0, 0, 1, 1, 0.05, 0xffc842, 0.9);
    ink.floor.spot(0, 0, 1, 1, 0xffc842, 0.65);
    ink.finish();
    const meshes = [...layer.children];
    expect(meshes.every(m => m.visible)).toBe(true);
    for (const m of meshes) (m.onAfterRender as () => void)();
    ink.start(); ink.finish();
    expect(meshes.every(m => !m.visible)).toBe(true);
    ink.start();
    ink.air.spot(0,0,1,1,0xffc842,.9);
    ink.finish();
    expect(meshes.some(m => m.visible)).toBe(true);
    const transform = vi.spyOn(layer,'getWorldQuaternion');
    ink.clear();
    expect(transform).not.toHaveBeenCalled();
    transform.mockRestore();
    expect(meshes.every(m => !m.visible)).toBe(true);
    ink.dispose(); expect(layer.children).toHaveLength(0);
  });

  it('transfers one collapse bitmap, then releases the decoder without closing the cache entry', async () => {
    const bitmap = { close: vi.fn() }, end = vi.fn();
    class FakeWorker {
      onmessage!: (event: unknown) => void;
      postMessage() { this.onmessage({ data: bitmap }); }
      terminate = end;
    }
    vi.stubGlobal('Worker', FakeWorker);
    try {
      expect(await decodeCollapse(new Blob(), {})).toBe(bitmap);
      expect(end).toHaveBeenCalledOnce();
      expect(bitmap.close).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
});
