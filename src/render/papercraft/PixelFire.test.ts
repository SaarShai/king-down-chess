import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { BoardState } from '../effects/states';
import { GameRules } from '../../game-rules';
import { parseKings, POWERS_BALANCED } from '../../rules/rules';
import { K, typeOf } from '../../rules/engine';
import { PixelInk } from './PixelInk';
import { chooseInStone, layInStone } from '../lands/stone';
import { FIRE_MS, FLAME_MS } from './PixelFire';
import { PixelPowers, type Body, type Ground } from './PixelPowers';
import { signArt, signCells } from './PixelSigns';
import { squareToWorld } from './types';

type Lit = Body & { light: readonly number[] };
const pieces = new Map<number, Lit>(), group = new THREE.Group(), ticks = new Set<(s: number) => unknown>();
let powers: PixelPowers;
const scene = { canvas: { width: 1396, height: 1366 }, boardGroup: group, flipped: false, reducedMotion: false, isPhone: false, profile: { tier: 'desktop' }, getPiece: (sq: number) => pieces.get(sq), registerTick: (run: (s: number) => unknown) => { ticks.add(run); return () => ticks.delete(run); }, requestRender() {} };
const stand = (sq: number, frame: string) => {
  const { x, z } = squareToWorld(sq, false), root = new THREE.Group(); root.position.set(x, 0, z); group.add(root);
  const body = { square: sq, pieceCode: 1, root, cardMesh: new THREE.Mesh(), foot: new THREE.Vector4(x * 80 + 698, 683 - z * 80, 2, 1), frame, settle: 0, light: [0, 1, 0], warm(...to: number[]) { body.light = to; } } as unknown as Lit;
  pieces.set(sq, body);
};
/** The cells of the lasting signs in this frame, by name, with how many of their rows show. */
const seen = () => {
  const out: string[] = [];
  group.traverse(o => {
    const mesh = o as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
    if (mesh.name !== 'kd-pixel-ink' || !mesh.visible || !('THIN' in mesh.material.defines)) return;
    const from = mesh.geometry.attributes.source;
    for (let i = 0; i < mesh.geometry.instanceCount; i++) out.push(Object.keys(signCells).find(k => signCells[k][0] === from.getX(i) && signCells[k][1] === from.getY(i)) ?? '?');
  });
  return out.sort();
};
const fire = (sq: number): BoardState => ({ key: 'firewall' + sq, kind: 'firewall', sq, owner: 0, code: 1, turns: 1 } as BoardState);
const run = (ms: number) => { for (const t of [...ticks]) t(ms / 1000); powers.paint(); return seen(); };
const start = (...at: number[]) => { powers.states(at.map(fire), true); return run(200); }; // over the longest wait
const some = (list: readonly string[], what: RegExp) => list.filter(k => what.test(k));

beforeEach(() => {
  vi.stubGlobal('location', { search: '?bar=sword' });
  pieces.clear(); group.clear(); ticks.clear(); signArt.ready = true; scene.reducedMotion = scene.flipped = false;
  powers = new PixelPowers({ scene, texture: new THREE.Texture(), transform: new THREE.Matrix4().makeScale(.09, .09, .09), scratch: new THREE.Vector3(), zoom: 2, beat: 0, project() {}, shift: () => 0, swing: vi.fn() } as unknown as Ground);
  for (const sq of [27, 28, 26, 19, 35]) stand(sq, 'pawn-white-0');
});
afterEach(() => { powers.dispose(); signArt.ready = false; vi.unstubAllGlobals(); vi.useRealTimers(); chooseInStone(); layInStone(undefined); });

it('closes an arch first, and lets it fall into the low flames of the state without an empty moment', () => {
  expect(some(start(27), /^fire-(up|arch)-/)).toHaveLength(1);
  let low = 0;
  for (let ms = 200; ms < FIRE_MS + 200; ms += 16) {
    const now = run(16);
    expect(some(now, /^fire-(up|arch|down)-|^fire-keep-[234]/).length, `${ms} ms`).toBeGreaterThan(0);
    expect(some(now, /^fire-light-/), `${ms} ms`).toHaveLength(1);
    low ||= some(now, /^fire-keep-[234]/).length ? ms : 0;
  }
  expect(low).toBeGreaterThan(900);
  expect(some(run(16), /^fire/)).toEqual(['fire-corners', expect.stringMatching(/^fire-keep-[234]$/), expect.stringMatching(/^fire-light-\d$/)]);
  expect(ticks.size).toBe(0); // no frame-by-frame tick
});
it('lights the piece in the fire on both sides, the pieces beside it on the near side, and who stands before it from above', () => {
  powers.states([fire(27)], false); powers.paint();
  expect([27, 26, 28, 19, 35].map(sq => pieces.get(sq)!.light[0])).toEqual([3, 2, 1, 4, 0]);
  expect(pieces.get(28)!.light[1]).toBeLessThan(pieces.get(27)!.light[1]);
  scene.flipped = true; powers.paint();
  expect([27, 26, 28, 19, 35].map(sq => pieces.get(sq)!.light[0])).toEqual([3, 1, 2, 0, 4]);
});
it('takes the light away with the fire', () => {
  powers.states([fire(27)], false); powers.paint();
  powers.states([], true); run(16); run(400);
  expect([...pieces.values()].map(b => b.light[2])).toEqual([0, 0, 0, 0, 0]);
  expect(some(seen(), /./)).toEqual([]);
});
it('stands still with reduced motion, and moves in few slow steps without it', () => {
  powers.states([fire(27)], false);
  const looks = () => { let turns = 0, all = new Set<string>(); for (let i = 0; i < 6; i++) { if (powers.burn()) turns++; powers.paint(); all.add(JSON.stringify([seen(), pieces.get(27)!.light])); } return [turns, all.size]; };
  expect(looks()[0]).toBe(6);
  scene.reducedMotion = true;
  expect(looks()).toEqual([0, 1]);
  scene.reducedMotion = false; powers.states([], false);
  expect(powers.burn()).toBe(false); // no fire, no beat
});
it('lets the arches fall on a skip', () => {
  start(27); powers.skip(); powers.paint();
  expect(some(seen(), /^fire-down-/)).toHaveLength(1);
  expect(some(run(FIRE_MS), /^fire-(up|arch|down)/)).toEqual([]);
});
it('shares the lasting flames without adding the wave to a board without the sword', () => {
  vi.stubGlobal('location', { search: '?bar=c' });
  expect(some(start(27), /^fire/)).toEqual(['fire-corners', expect.stringMatching(/^fire-keep-[234]$/)]);
  expect(pieces.get(27)!.light[2]).toBe(0);
});

it.each([1, -1])('lights the striking heel at contact before the arches spread (look %i)', look => {
  const rules = new GameRules({ ...POWERS_BALANCED, kings: parseKings('Mud:March,Mud:March'), hands: [['Firewall'], ['Firewall']] });
  const before = rules.fromFen('4k3/8/8/3r4/8/1n6/R1P5/N3K3 w - - 0 1'), move = rules.legalMoves(before).find(m => m.power === 'firewall')!;
  before.board.forEach((v, sq) => {
    if (v) { stand(sq, 'pawn-white-0'); if (typeOf(v) === K) {
      const body = pieces.get(sq)!;
      Object.assign(body, { firewallContact: 552, stampFoot: 12 }); body.foot.w = look;
    } }
  });
  const draw = vi.spyOn(PixelInk.prototype, 'stamp');
  try {
    powers.position(rules);
    expect(powers.begin(before, move, 1)).toBeDefined();
    expect(some(run(551), /^fire-/)).toEqual([]);
    expect(run(1)).toContain('fire-sole-0');
    expect(draw).toHaveBeenCalledWith('fire-sole-0', 12 * look, 0, look < 0);
    expect(run(17)).toContain('fire-sole-1');
    expect(run(17)).toContain('fire-sole-2');
    expect(run(18)).toContain('fire-sole-3');
    expect(some(run(37), /^fire-(sole|up)/)).toEqual([]);
    expect(some(run(1), /^fire-up/)).toEqual(['fire-up-0']);
    powers.skip();
    expect(some(run(16), /^fire-sole/)).toEqual([]);
  } finally { draw.mockRestore(); }
});

it('uses the three trailer cells on their original foot line, then stops when the wall ends', () => {
  vi.useFakeTimers();
  powers.states([fire(27)], false);
  const frames = new Set<string>();
  for (let i = 0; i < 3; i++) {
    powers.paint();
    const [key] = some(seen(), /^fire-keep-/);
    frames.add(key);
    expect(signCells[key].slice(2)).toEqual([66, key === 'fire-keep-4' ? 28 : 27, 33, 3]);
    vi.advanceTimersByTime(Math.ceil(FLAME_MS));
  }
  expect(frames.size).toBe(3);
  powers.states([], true);
  expect(some(run(1), /^fire-corners/)).toEqual([]);
  expect(some(run(300), /^fire/)).toEqual([]);
  expect(powers.burn()).toBe(false);
});

it('keeps the flame at a moving foot and yields the corners to selection, last move and check', () => {
  const b = pieces.get(27)!;
  b.foot.w = -1;
  b.root.userData.walks = true;
  scene.flipped = true;
  powers.states([fire(27)], false);
  const x = () => {
    powers.paint();
    let left: number | undefined;
    group.traverse(o => {
      const mesh = o as THREE.Mesh<THREE.InstancedBufferGeometry>;
      if (mesh.name !== 'kd-pixel-ink' || !mesh.visible) return;
      const { source, place } = mesh.geometry.attributes;
      for (let i = 0; i < mesh.geometry.instanceCount; i++) if (source.getZ(i) === 66 && source.getW(i) >= 27) left = place.getX(i);
    });
    return left!;
  };
  const first = x();
  b.foot.x += 40;
  expect(x() - first).toBe(40);
  expect(seen()).toContain('fire-corners');
  chooseInStone(27);
  expect(run(0)).not.toContain('fire-corners');
  chooseInStone();
  layInStone({ last: [27], lines: [] });
  expect(run(0)).not.toContain('fire-corners');
  layInStone({ last: [], check: 27, lines: [] });
  expect(run(0)).not.toContain('fire-corners');
  expect(some(seen(), /^fire-keep-/)).toHaveLength(1);
});

it('shows a single still straight away with reduced motion and removes it on release', () => {
  scene.reducedMotion = true;
  powers.states([fire(27)], true);
  const still = run(0);
  expect(still).toContain('fire-corners');
  expect(some(still, /^fire-keep-/)).toHaveLength(1);
  expect(run(800)).toEqual(still);
  expect(ticks.size).toBe(0);
  powers.states([], true);
  expect(run(0)).toEqual([]);
});
