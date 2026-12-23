import { existsSync, readdirSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { KINGS, type KingName } from '../../rules/engine';
import { pieceArt as gauntletArt } from '../gauntlet/view-types';
import { guideEntries, kingBlocks } from './guide';
import { portraitSrc } from './king-portrait';
import { pieceArt, pixelArt, setPixelArt } from './piece-art';
import { vignetteSource } from './journey';
import { CAMPAIGN } from '../../puzzles/campaign';

afterEach(() => setPixelArt(false));
const pixel = () => readdirSync('public/ui/pixel').sort();

it('shows the painted pictures until the Pixel board style is on', () => {
  expect(pixelArt()).toBe(false);
  expect(pieceArt('knight-w')).toBe('/ui/pieces/knight-w.webp');
  expect(portraitSrc('Frost', 1)).toBe('/ui/kings/frost-b.webp');
  setPixelArt(true);
  expect(pieceArt('knight-w')).toBe('/ui/pixel/knight-w.webp');
  expect(portraitSrc('Frost', 1)).toBe('/ui/pixel/king-frost-b.webp');
  expect(portraitSrc(null, 0)).toBe('/ui/pixel/king-spirit-w.webp');
});

it('has a pixel picture for each painted piece and king of both armies, under the same name', () => {
  const names = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'archer', 'paladin', 'guard', 'maester', 'beast', 'ogre', ...Object.keys(KINGS).map(king => `king-${king.toLowerCase()}`)];
  expect(pixel()).toEqual(names.flatMap(name => [`${name}-b.webp`, `${name}-w.webp`]).sort());
  for (const file of pixel()) expect(existsSync(`public/ui/pieces/${file}`), file).toBe(true);
});

it('the Guide, the king picker and the Gauntlet follow the board style', () => {
  setPixelArt(true);
  const art = [...guideEntries('Pieces'), ...guideEntries('Kings and powers')].map(entry => entry.art!).concat(kingBlocks().map(block => block.art),
    (Object.keys(KINGS) as KingName[]).flatMap(king => [portraitSrc(king, 0), portraitSrc(king, 1)]), ['P', 'N', 'K'].map(letter => gauntletArt(letter, 'b')!));
  for (const src of art) { expect(src).toMatch(/^\/ui\/pixel\//); expect(existsSync(`public${src}`), src).toBe(true); }
});

it('the pictures on the Learn road and in Daily follow the board style, and a card keeps its own picture', () => {
  setPixelArt(true);
  for (const { puzzle } of CAMPAIGN) for (const daily of [false, true]) {
    const src = vignetteSource(puzzle, daily);
    if (puzzle.category === 'card') expect(src).not.toMatch(/pixel/);
    else { expect(src).toMatch(/^\/ui\/pixel\//); expect(existsSync(`public${src}`), src).toBe(true); }
  }
});
