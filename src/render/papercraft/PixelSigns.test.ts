import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { BoardState, StateKind } from '../effects/states';
import { cueInStone, figuresNow, refuseInStone } from '../lands/stone';
import { PixelPowers, type Body, type Ground } from './PixelPowers';
import { signArt, signCells } from './PixelSigns';
import { squareToWorld } from './types';

const pieces = new Map<number, Body>(), group = new THREE.Group();
let powers: PixelPowers, asked = 0;
const scene = { canvas: { width: 1396, height: 1366 }, boardGroup: group, flipped: false, isPhone: false, profile: { tier: 'desktop' }, getPiece: (sq: number) => pieces.get(sq), registerTick: () => () => {}, requestRender() { asked++; } };
const stand = (sq: number, frame: string) => {
  const { x, z } = squareToWorld(sq, false), root = new THREE.Group(); root.position.set(x, 0, z); group.add(root);
  pieces.set(sq, { square: sq, pieceCode: 1, root, cardMesh: new THREE.Mesh(), foot: new THREE.Vector4(x * 80 + 698, 683 - z * 80, 2, 1), frame, settle: 0 } as unknown as Body);
};
/** The cells of the lasting signs in this frame, by name. */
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
const mark = (kind: StateKind, sq: number, more: Partial<BoardState> = {}): BoardState => ({ key: kind + sq, kind, sq, owner: 0, code: 1, turns: 1, ...more } as BoardState);
const show = (...list: BoardState[]) => { powers.states(list, false); powers.paint(); return seen(); };

beforeEach(() => {
  pieces.clear(); group.clear(); asked = 0; signArt.ready = true;
  powers = new PixelPowers({ scene, texture: new THREE.Texture(), transform: new THREE.Matrix4().makeScale(.09, .09, .09), scratch: new THREE.Vector3(), zoom: 2, beat: 0, project() {}, shift: () => 0, swing: vi.fn() } as unknown as Ground);
  stand(21, 'knight-white-0'); stand(30, 'queen-white-0'); stand(8, 'pawn-black-0');
});
afterEach(() => { powers.dispose(); cueInStone([]); signArt.ready = false; vi.useRealTimers(); });

it('shows the frozen drawing of the piece itself, and leaves the warm figure out', () => {
  expect(show(mark('freeze', 21))).toEqual(['frozen/knight-white']);
  expect(pieces.get(21)!.cardMesh.visible).toBe(false);
  expect(show()).toEqual([]);
  expect(pieces.get(21)!.cardMesh.visible).toBe(true);
});
it('has a frozen drawing for each piece of both armies', () => {
  for (const army of ['white', 'black']) for (const piece of ['pawn', 'guard', 'knight', 'bishop', 'rook', 'queen', 'archer', 'maester', 'ogre', 'beast', 'paladin']) expect(signCells).toHaveProperty([`frozen/${piece}-${army}`]);
});
it('sets the dome behind and before the figure, higher for a tall one', () => {
  expect(show(mark('ward', 30))).toEqual(['ice-wall-tall-behind', 'ice-wall-tall-floor', 'ice-wall-tall-front']);
  expect(show(mark('ward', 8))[0]).toBe('ice-wall-short-behind');
  expect(pieces.get(8)!.cardMesh.visible).toBe(true);
});
it('keeps Frozen and Ice Wall readable together', () => {
  expect(show(mark('ward', 30), mark('freeze', 30))).toEqual(['frozen/queen-white', 'ice-wall-tall-behind', 'ice-wall-tall-floor', 'ice-wall-tall-front']);
});
it('holds Holy Light and Mercy, and tells who can still capture: a pawn of the rival, or nobody', () => {
  expect(show(mark('holy-light', 21))).toEqual(['holy-light-back', 'holy-light-floor', 'holy-light-front']);
  expect(show(mark('mercy', 21, { exception: 'pawn' }))).toEqual(['mercy-back', 'mercy-front', 'mercy-pawn-black']);
  expect(show(mark('mercy', 21))).toEqual(['mercy-back', 'mercy-guard-front']);
});
it('leaves the ring of a king away where a dome already keeps everybody off', () => {
  expect(show(mark('ward', 21), mark('mercy', 21, { exception: 'pawn' })).filter(k => k.startsWith('mercy'))).toEqual([]);
});
it('gives neighbours in a Firewall different flames', () => {
  stand(22, 'pawn-white-0'); stand(29, 'pawn-white-0');
  const fires = show(...[21, 22, 29].map(sq => mark('firewall', sq))).filter(k => /fire-keep-[234]/.test(k));
  expect(new Set(fires).size).toBe(3);
});
it('shows where an Ice Wall can stand, and a red cross for a moment on a press that cannot be', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  expect(show()).toEqual([]);
  cueInStone([{ square: 30, kind: 'wall' }]); powers.paint();
  expect(seen()).toEqual(['ice-wall-target-back', 'ice-wall-target-front']);
  cueInStone([]); refuseInStone(8); powers.paint();
  expect(seen()).toEqual(['refused']);
  const before = asked;
  vi.advanceTimersByTime(640);
  expect(asked).toBeGreaterThan(before); // it asks for a clean picture by itself
  powers.paint();
  expect(seen()).toEqual([]);
});
it('keeps the older drawing until the sheet is here, and has no such drawing with Symbols', () => {
  signArt.ready = false;
  expect(show(mark('freeze', 21))).toEqual([]);
  expect(figuresNow()).toBe(false);
  signArt.ready = true; powers.paint();
  expect(figuresNow()).toBe(true);
  powers.hide();
  expect(figuresNow()).toBe(false);
});
