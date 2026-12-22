import sharp from 'sharp';
import { expect, it } from 'vitest';
import { KINGS } from '../../rules/engine';
import atlas from './atlas.json';

type Frame = [x: number, y: number, w: number, h: number, pivot: number, below?: number];
const frames = atlas.frames as unknown as Record<string, Frame>;
const attacks = atlas.attacks as unknown as Record<string, { ms: number[]; hit: number; reach: number; up: number; tip?: number[]; shot?: string }>;
const kings = Object.keys(KINGS).map(king => `king-${king.toLowerCase()}`);
const pieces = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'archer', 'paladin', 'guard', 'maester', 'beast', 'ogre', ...kings];
const armies = ['white', 'black'];

it('the sheet holds two rest frames for each figure of both armies, and each frame lies inside the sheet', async () => {
  const { width, height } = await sharp('src/render/pixel/atlas.webp').metadata();
  for (const name of pieces) for (const army of armies) for (const i of [0, 1]) expect(frames[`${name}-${army}-${i}`], `${name} ${army} ${i}`).toBeDefined();
  for (const [name, [x, y, w, h, pivot, below = 0]] of Object.entries(frames)) {
    expect([x, y, w, h, pivot, below].every(Number.isInteger), name).toBe(true);
    expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width! && y + h <= height!, name).toBe(true);
  }
});

it('each piece that can capture has a complete drawn attack in both armies', () => {
  // A Guard never captures (docs/RULES.md). The Shadow King has a second attack, for Death Touch. The Ogre pushes sideways, up and down with open hands, not with the fists of his attack.
  expect(Object.keys(attacks).sort()).toEqual([...pieces.filter(name => name !== 'guard'), 'king-shadow-cast', 'ogre-side', 'ogre-up', 'ogre-down'].sort());
  for (const [name, attack] of Object.entries(attacks)) {
    expect(attack.hit, name).toBeGreaterThan(0); expect(attack.hit, name).toBeLessThan(attack.ms.length); expect(attack.ms.every(ms => ms > 0), name).toBe(true);
    for (const army of armies) for (let i = 0; i < attack.ms.length; i++) expect(frames[`${name}-attack-${army}-${i}`], `${name} ${army} ${i}`).toBeDefined();
  }
  // Only these two strike from their own square: something flies to the victim.
  expect(Object.entries(attacks).filter(([, attack]) => attack.shot).map(([name, attack]) => [name, attack.shot])).toEqual(expect.arrayContaining([['archer', 'arrow'], ['king-shadow-cast', 'shadow']]));
  expect(Object.values(attacks).filter(attack => attack.shot)).toHaveLength(2);
});

it('the sheet holds each frame of the power effects', () => {
  const count: Record<string, number> = { 'freeze-floor': 5, 'freeze-grow': 6, 'freeze-burst': 7, 'burn-ball': 6, 'burn-column': 8, 'burn-scorch': 6, 'quake-crack': 5, 'quake-burst': 6, 'quake-dust': 6, 'quake-rock': 9 };
  for (const [name, n] of Object.entries(count)) for (let i = 0; i < n; i++) expect(frames[`fx-${name}-${i}`], `${name} ${i}`).toBeDefined();
});

it('the sheet keeps hard pixels: no half-clear pixel', async () => {
  const { data } = await sharp('src/render/pixel/atlas.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let soft = 0; for (let i = 3; i < data.length; i += 4) if (data[i] !== 0 && data[i] !== 255) soft++;
  expect(soft).toBe(0);
});
