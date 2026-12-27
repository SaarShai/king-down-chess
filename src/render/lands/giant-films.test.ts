import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { drawingAt, FILMS, filmsOf, readFilms } from './giant-films';

const packed = (file: string) => { const bytes = readFileSync(`public/ui/lands/kings/${file}.pack`); return readFilms(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer); };

test('a film without a verdict stays out of the match, and its name in the address shows it', () => {
  expect([...filmsOf('frost').keys()].sort()).toEqual(['alarm', 'breath', 'capture', 'hurt', 'win']);
  expect([...filmsOf('mud')]).toEqual([]);
  expect([...filmsOf('stratus')]).toEqual([['win', 'waiting/sky-win-3']]);
  expect([...filmsOf('spirit')]).toEqual([['lose', 'waiting/spirit-lose'], ['win', 'waiting/spirit-win-3']]);
  expect(filmsOf('frost').get('win')).toBe('waiting/frost-win-2');
  expect(filmsOf('frost', ['frost-lose']).get('lose')).toBe('waiting/frost-lose');
  expect([...filmsOf('flame').values()].every(file => file === 'flame/loom')).toBe(true);
  expect(filmsOf('shadow').get('win')).toBe('waiting/shadow-win-2');
  expect(filmsOf('frost', ['shadow-lose']).has('lose')).toBe(false);
});

test('only the two new Shadow defeats can play, with equal chances and a stable preview of each', () => {
  for (const [roll, choice] of [[0, 'shadow-lose'], [.499, 'shadow-lose'], [.5, 'shadow-lose-b'], [.999, 'shadow-lose-b']] as const) {
    expect(filmsOf('shadow', [], () => roll).get('lose')).toBe(`waiting/${choice}`);
    expect(filmsOf('shadow', [choice], () => 1 - roll).get('lose')).toBe(`waiting/${choice}`);
  }
});

test('every film of the list lies in its file, whole and under 700 KB for each King', () => {
  for (const [king, act, , name] of FILMS) {
    const file = name ? `waiting/${name}` : `${king}/loom`, film = packed(file).get(act); expect(film, `${file} ${act}`).toBeDefined();
    const [x, y, wide, tall] = film!.cell; expect(x + wide <= 200 && y + tall <= 210, file).toBe(true);
    expect(film!.end, file).toBeGreaterThan(0); expect(film!.end).toBeLessThanOrEqual(film!.frames.length); expect(film!.frames.every(([cell, ms]) => cell >= 0 && ms > 0)).toBe(true); expect(film!.sheet.size, file).toBeGreaterThan(10_000);
    expect(readFileSync(`public/ui/lands/kings/${file}.pack`).length).toBeLessThan(700_000);
  }
  for (const king of ['flame', 'shadow', 'frost', 'stratus', 'mud', 'spirit']) for (const pose of ['rest', 'awake']) expect(existsSync(`public/ui/lands/kings/${king}/loom-${pose}.webp`)).toBe(true);
});

test('the time chooses the drawing, not the number of pictures on the screen', () => {
  const film = { frames: [[0, 100], [1, 50], [2, 200], [1, 40]] as const };
  expect([0, 99, 100, 149, 150, 349, 350].map(ms => drawingAt(film, 0, 3, ms))).toEqual([0, 0, 1, 1, 2, 2, undefined]);
  expect(drawingAt(film, 3, 4, 39)).toBe(3); expect(drawingAt(film, 3, 4, 40)).toBeUndefined();
});
