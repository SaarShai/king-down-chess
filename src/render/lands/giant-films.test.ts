import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { drawingAt, wakeFrame, FILMS, filmsOf, readFilms } from './giant-films';

const packed = (file: string) => { const bytes = readFileSync(`public/ui/lands/kings/${file}.pack`); return readFilms(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer); };

test('a film without a verdict stays out of the match, and its name in the address shows it', () => {
  expect([...filmsOf('frost').keys()].sort()).toEqual(['alarm', 'breath', 'capture', 'hurt', 'lose', 'win']);
  expect([...filmsOf('mud').keys()].sort()).toEqual(['alarm', 'capture', 'hurt', 'lose', 'win']);
  expect(filmsOf('mud').get('win')).toBe('waiting/earth-win-blades');
  expect(filmsOf('mud', ['earth-win-29']).get('win')).toBe('waiting/earth-win-29');
  expect(filmsOf('mud').get('lose')).toBe('waiting/earth-lose-29');
  expect([...filmsOf('stratus').keys()].sort()).toEqual(['alarm', 'capture', 'hurt', 'lose', 'win']);
  expect(filmsOf('stratus').get('win')).toBe('waiting/sky-win-3');
  expect([...filmsOf('spirit').keys()].sort()).toEqual(['alarm', 'breath', 'capture', 'hurt', 'lose', 'win']);
  expect(filmsOf('spirit').get('win')).toBe('waiting/spirit-win-3');
  expect(filmsOf('spirit').get('lose')).toBe('waiting/spirit-lose');
  expect(filmsOf('frost').get('win')).toBe('waiting/frost-win-2');
  expect(filmsOf('frost', ['frost-lose']).get('lose')).toBe('waiting/frost-lose');
  expect(filmsOf('flame').get('hurt')).toBe('waiting/flame-hurt-30');
  expect(filmsOf('flame').get('win')).toBe('waiting/flame-win-30');
  expect(filmsOf('flame').get('capture')).toBe('waiting/flame-captures-30');
  expect(filmsOf('frost').get('lose')).toBe('waiting/frost-lose-30');
  expect(filmsOf('stratus').get('lose')).toBe('waiting/sky-lose-30');
  for (const king of ['flame', 'mud', 'stratus', 'spirit']) {
    const film = packed(filmsOf(king).get('capture')!).get('capture')!;
    expect(film.whole).toBe(true);
    expect(film.end).toBe(film.frames.length);
  }
  expect(filmsOf('shadow').get('win')).toBe('waiting/shadow-win-2');
  expect(filmsOf('frost', ['shadow-lose']).get('lose')).toBe('waiting/frost-lose-30');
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

test('the Earth King lifts his fist and strikes the rail on the stone accent', () => {
  const film = packed(filmsOf('mud').get('win')!).get('win')!;
  // Extra drawings divide the lift and the strike. The sound starts with the first drawing.
  const at = (ms: number) => drawingAt(film, 0, film.end, ms);
  expect([500, 517, 1067, 1732, 1733, 2750, 2883].map(at)).toEqual([15, 16, 45, 79, 80, 111, undefined]);
});

test('Earth closes his resting hand before the win and opens it after the last drawing', async () => {
  const film = packed(filmsOf('mud').get('win')!).get('win')!;
  const hand = film.gather!;
  const cells = sharp(Buffer.from(await film.sheet.arrayBuffer())).ensureAlpha();
  const still = await sharp('public/ui/lands/kings/mud/loom-rest.webp').ensureAlpha().raw().toBuffer();
  const read = (cell: number) => cells.clone().extract({
    left: cell % film.across * 200, top: Math.floor(cell / film.across) * 210, width: 200, height: 210,
  }).raw().toBuffer();
  expect((await read(hand[0][0])).equals(still)).toBe(true);
  expect(hand.reduce((ms, [, duration]) => ms + duration, 0)).toBeLessThan(250);
  const grip = await read(hand.at(-1)![0]);
  expect(grip.equals(await read(film.frames[0][0]))).toBe(true);
  expect(grip.equals(await read(film.frames[film.end - 1][0]))).toBe(true);
});

test('the Sky cloud rolls over the post without a flat cut at the rail', async () => {
  const film = packed(filmsOf('stratus').get('lose')!).get('lose')!;
  expect(film.frames.map(([, ms]) => ms)).toEqual(Array(88).fill(34));
  const { data, info } = await sharp(Buffer.from(await film.sheet.arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (const [cell] of film.frames.slice(-12)) {
    const left = cell % film.across * 200, top = Math.floor(cell / film.across) * 210;
    const edge = Array.from({ length: 80 }, (_, x) => {
      for (let y = 209; y >= 164; y--) if (data[((top + y) * info.width + left + x) * 4 + 3]) return y;
      return 163;
    });
    expect(Math.max(...edge)).toBeGreaterThan(171);
    expect(new Set(edge.slice(29)).size).toBeGreaterThan(5);
    expect(edge[0]).toBeLessThan(Math.max(...edge.slice(1, 22)));
  }
});

test('the Spirit wake changes every other screen frame and breathes continuously after the crest', () => {
  const film = packed(filmsOf('spirit').get('breath')!).get('breath')!;
  expect(film.whole).toBe(true);
  expect(film.end).toBe(78);
  expect(film.frames.length).toBe(110);
  const rise = film.frames.slice(0, film.end).reduce((sum, [, ms]) => sum + ms, 0);
  expect(rise).toBe(2600);
  expect(film.loop).toBe(2000);
  expect(film.frames.slice(film.end).reduce((sum, [, ms]) => sum + ms, 0)).toBe(film.loop);
  for (let i = 0; i < 174; i++) {
    const index = wakeFrame(film, i * 1000 / 60, rise);
    const expected = i < 156 ? Math.floor(i / 2) : 78 + Math.floor((i - 156) * 16 / 60);
    expect(film.frames[index][0], 'frame ' + i).toBe(expected);
  }
  expect([2599, 2600, 4599, 4600, 8650].map(ms => wakeFrame(film, ms, rise))).toEqual([77, 78, 109, 78, 78]);
  expect(readFileSync('public/ui/lands/kings/spirit/loom.pack').length).toBeLessThan(600_000);
});
