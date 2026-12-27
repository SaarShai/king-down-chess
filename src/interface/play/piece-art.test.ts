import { existsSync, readdirSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { KINGS, type KingName, type PowerName } from '../../rules/engine';
import { powerMark } from './power-mark';
import { pieceArt as gauntletArt } from '../gauntlet/view-types';
import { guideEntries, kingBlocks } from './guide';
import { portraitSrc } from './king-portrait';
import { RELEASED_CARDS as cards } from '../../content/cards';
import { computerPortrait } from '../people/host/portrait';
import { cardPicture } from './card-picture';
import { botArt, cardArt, crownArt, kneelArt, pieceArt, pixelArt, poseArt, setPixelArt } from './piece-art';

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

it('has a pixel picture for every released card, every king of both armies and every Bot', () => {
  const kings = Object.keys(KINGS).flatMap(king => ['w', 'b'].map(side => `king-${king.toLowerCase()}-${side}`));
  const cardFiles = readdirSync('public/ui/cards').map(file => '/ui/cards/' + file), bots = (['casual', 'clever', 'club'] as const).map(level => computerPortrait(level));
  for (const card of cards) if (card.art) expect(cardFiles).toContain('/' + card.art);
  const painted = [...cardFiles.map(cardArt), cardPicture('ui/cards/burn.webp'), ...bots.map(botArt)];
  expect(painted.slice(0, cardFiles.length)).toEqual(cardFiles);
  setPixelArt(true);
  const smallTrials = ['giftring', 'crashlanding'].map(name => '/ui/pixel-art/card-' + name + '-small.webp');
  const files = [...smallTrials, ...cardFiles.map(cardArt), cardPicture('ui/cards/burn.webp'), ...bots.map(botArt),
    ...kings.flatMap(king => [`/ui/pixel-art/${king}.webp`, `/ui/pixel-art/${king}-bare.webp`, kneelArt(pieceArt(king)), poseArt('cheer', pieceArt(king)), poseArt('greet', pieceArt(king)), crownArt('bare', pieceArt(king)), crownArt('crown', pieceArt(king))]),
    ...['scene-wide', 'scene-tall', 'home-tall', 'home-wide', 'crest-triumph'].map(name => `/ui/pixel-art/${name}.webp`), ...(Object.values(KINGS).flat() as PowerName[]).map(power => powerMark(power))];
  for (const src of files) { expect(src).toMatch(/^\/ui\/pixel-art\//); expect(existsSync(`public${src}`), src).toBe(true); }
  expect(readdirSync('public/ui/pixel-art').length).toBe(new Set(files).size);
  // Paper gets its own files back from a pixel path.
  expect(cardArt('/ui/hand/burn.webp')).toBe('/ui/pixel-art/card-burn.webp');
  const pixelCards = cardFiles.map(cardArt), pixelBots = bots.map(botArt);
  setPixelArt(false);
  expect(pixelCards.map(cardArt)).toEqual(cardFiles.map(file => file.replace('/cards/', '/card-faces/'))); expect(pixelBots.map(botArt)).toEqual(bots);
});
