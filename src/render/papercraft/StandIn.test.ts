import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PIECE_STILLS } from '../painted/piece-stills.mjs';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { SMALL_CELLS, SMALL_SHEET, SMALL_SOURCE } from './small-figures';
// @ts-expect-error a build tool with no types
import { sourceOf } from '../../../tools/build-small-figures.mjs';

const still: RuntimeBank = {
  id: 'black-still', character: 'rook', army: 'black', kind: 'still', from: 'SE', to: 'SE', facing: 'SE', durationMs: 1,
  frames: [{ url: '/ui/pieces/rook-b.webp', timeMs: 0 }], pivot: [130, 280], canvasSize: [266, 285], bodyHeightPx: 280, registrationHeightPx: 280,
};
const words: string[] = [];
const context = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => k === 'fillText' ? (word: string) => words.push(word) : t[k] ?? (() => {}), set: (t, k: string, v) => { t[k] = v; return true; } });

/** A new module each time: the sheet is decoded once for each page. */
async function setup(decode: () => Promise<void>) {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context, toDataURL: () => 'data:small' }) });
  vi.stubGlobal('Image', class { src = ''; decode = decode; });
  vi.resetModules();
  const { figureStills, smallFigures } = await import('./StandIn');
  const entries = new Map<string, unknown>(), wake = vi.fn();
  const cache = { has: (url: string) => entries.has(url), add: (url: string, image: unknown) => entries.set(url, image), load: vi.fn(() => new Promise(() => {})) };
  return { stills: figureStills(cache as never, wake), smallFigures, entries, wake };
}
beforeEach(() => { words.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('has one small picture for each still, cut from the pictures of today', async () => {
  expect(SMALL_SOURCE, 'run node tools/build-small-figures.mjs').toBe(await sourceOf());
  for (const [character, armies] of Object.entries(PIECE_STILLS as unknown as Record<string, Record<string, { size: number[] }>>)) for (const [army, { size }] of Object.entries(armies)) {
    const [, , w, h] = SMALL_CELLS[`${character}-${army[0]}`];
    expect([w, h], character).toEqual(size.map(px => Math.round(px / 5)));
  }
});

it('stays small, because it is part of the offline install', () => { expect(SMALL_SHEET.length).toBeLessThan(32_000); });

it('draws the figure on the foot and size of its still', async () => {
  const { stills, smallFigures, entries } = await setup(() => Promise.resolve());
  await smallFigures();
  const bank = stills.standIn(still, 'R').frame(false)!;
  expect(bank).toEqual({ ...still, frames: [{ url: 'small:rook-b', timeMs: 0 }] });
  expect(entries.get('small:rook-b')).toMatchObject({ width: SMALL_CELLS['rook-b'][2], height: SMALL_CELLS['rook-b'][3] });
});

it('wakes the board when the sheet is decoded later than the first frame', async () => {
  let done!: () => void;
  const { stills, smallFigures, wake } = await setup(() => new Promise<void>(resolve => { done = resolve; }));
  const rook = stills.standIn(still, 'R');
  expect(rook.frame(false)).toBeNull();
  await vi.waitFor(() => expect(done).toBeDefined()); // the sheet has its own file
  done(); await smallFigures(); await Promise.resolve();
  expect(wake).toHaveBeenCalled();
  expect(rook.frame(false)!.frames[0].url).toBe('small:rook-b');
});

it('writes the letter of the piece when even the small sheet cannot be decoded', async () => {
  const { stills, smallFigures } = await setup(() => Promise.reject(new Error('no WebP')));
  await smallFigures();
  expect(stills.standIn(still, 'R').frame(false)!.frames[0].url).toBe('letter:R:black');
  expect(words).toEqual(['R']);
});

it('writes the letters after a second when the line holds the file of the small sheet, and the figure takes their place', async () => {
  vi.useFakeTimers();
  try {
    let come!: () => void; const file = new Promise<void>(resolve => { come = resolve; });
    vi.doMock('./small-figures', async original => { await file; return original(); });
    const { stills, smallFigures, wake } = await setup(() => Promise.resolve());
    const rook = stills.standIn(still, 'R');
    expect(rook.frame(false)).toBeNull();
    const soon = smallFigures();
    await vi.advanceTimersByTimeAsync(1000); await soon;
    expect(wake).toHaveBeenCalled(); wake.mockClear();
    expect(rook.frame(false)!.frames[0].url).toBe('letter:R:black');
    come(); vi.useRealTimers();
    await vi.waitFor(() => expect(wake).toHaveBeenCalled());
    expect(rook.frame(false)!.frames[0].url).toBe('small:rook-b');
  } finally { vi.useRealTimers(); vi.doUnmock('./small-figures'); }
});

it('asks again for a lost small sheet when the next card comes', async () => {
  let tries = 0;
  const { stills, smallFigures, wake } = await setup(() => tries++ ? Promise.resolve() : Promise.reject(new Error('lost')));
  await smallFigures();
  expect(stills.standIn(still, 'R').frame(false)!.frames[0].url).toBe('letter:R:black');
  await vi.waitFor(() => expect(wake).toHaveBeenCalled());
  expect(stills.standIn(still, 'R').frame(false)!.frames[0].url).toBe('small:rook-b');
});

it('never blurs a card that already holds a pose of its own', async () => {
  const { stills, smallFigures } = await setup(() => Promise.resolve());
  await smallFigures();
  expect(stills.standIn(still, 'R').frame(true)).toBeNull();
});

it('stands behind a page picture of the same figure until that picture has loaded', async () => {
  await setup(() => Promise.resolve());
  const { standBehind } = await import('./StandIn');
  const picture = (width = 0) => { const on: Record<string, () => void> = {}; return { complete: !!width, naturalWidth: width, style: { backgroundImage: '' }, on, addEventListener: (name: string, run: () => void) => { on[name] = run; } }; };
  const late = picture(), ready = picture(266), other = picture();
  await Promise.all([standBehind(late as never, 'rook-w'), standBehind(ready as never, 'rook-w'), standBehind(other as never, 'no-figure')]);
  expect([late, ready, other].map(p => p.style.backgroundImage)).toEqual(['url(data:small)', '', '']);
  late.on.load();
  expect(late.style.backgroundImage).toBe('');
});
