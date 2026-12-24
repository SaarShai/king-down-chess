import { afterEach, expect, it, vi } from 'vitest';
import type { KingChoice } from '../../rules/engine';
import { sharePayload } from '../play/result-share';
import { captionOf, pictureButton, pictureOf } from './share';
import { drawPicture } from './postcard';

const { thumbnail } = vi.hoisted(() => ({ thumbnail: vi.fn() }));
vi.mock('./preview', () => ({ thumbnail }));

const houses: KingChoice[] = [
  { king: 'Flame', power: 'Strike' }, { king: 'Frost', power: 'Freeze' },
  { king: 'Mud', power: 'March' }, { king: 'Spirit', power: 'HolyLight' },
  { king: 'Shadow', power: 'DeathTouch' }, { king: 'Stratus', power: 'Flight' },
];
const won = { outcome: 'win', ending: 'checkmate', turns: 20 } as const;
const lost = { ...won, outcome: 'loss' } as const;
afterEach(() => vi.unstubAllGlobals());

it.each(houses)('both players see the same fallen $king on either side', choice => {
  const other = choice.king === 'Flame' ? houses[1] : houses[0];
  for (const dark of [false, true]) {
    const kings = dark ? [other, choice] as const : [choice, other] as const;
    const expected = { dark, king: choice.king, plain: false };
    expect(pictureOf(won, dark ? 0 : 1, kings)).toEqual({ ...won, ...expected });
    expect(pictureOf(lost, dark ? 1 : 0, kings)).toEqual({ ...lost, ...expected });
  }
});

it('uses the two plain kings without powers and leaves both standing in a draw', () => {
  expect(pictureOf(won, 0, [null, null])).toMatchObject({ king: 'Shadow', dark: true, plain: true });
  expect(pictureOf(lost, 0, [null, null])).toMatchObject({ king: 'Spirit', dark: false, plain: true });
  const draw = { outcome: 'draw', ending: 'stalemate', turns: 42 } as const;
  expect(pictureOf(draw, 1, [houses[3], houses[5]])).toMatchObject({ king: 'Spirit', peer: 'Stratus' });
});

it('keeps the move, the player and the army out of both the picture and the file handoff', async () => {
  const summary = Object.freeze({ ...lost, turns: 1, name: 'Visitor', move: 'Ra1-a8', army: 'RNBQKBNR', signature: 6 });
  const picture = pictureOf(summary, 1, [houses[2], houses[4]]);
  expect(picture).toEqual({ ...lost, turns: 1, king: 'Shadow', dark: true, plain: false });
  const caption = captionOf(picture);
  expect(caption).toBe('My King lasted 1 move. He had such big plans. Can you end a King in one move? Chess with monsters.');
  const card = new Blob(['preview'], { type: 'image/png' });
  const share = vi.fn(async (_: ShareData) => { throw Object.assign(new Error('Closed'), { name: 'AbortError' }); });
  const download = vi.fn(() => true);
  expect(await sharePayload('loss', caption, { share, card, canShare: () => true, download })).toBe('cancelled');
  const payload = share.mock.calls[0][0];
  expect(payload.text).toBe(caption);
  expect(payload.files?.[0].name).toBe('king-down-loss.png');
  expect(await payload.files?.[0].text()).toBe('preview');
  expect(download).not.toHaveBeenCalled();
});

it('produces a 1200 by 630 JPEG with the address even when every painting is missing', async () => {
  vi.stubGlobal('Image', class { decode() { return Promise.reject(new Error('offline')); } });
  vi.stubGlobal('window', globalThis);
  const words: string[] = [];
  const g = new Proxy({
    fillText: (s: string) => words.push(s),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  const canvas = {
    getContext: () => g,
    toBlob(done: BlobCallback, type: string) { done(new Blob([], { type })); },
  } as unknown as HTMLCanvasElement;
  const picture = pictureOf(won, 0, [houses[1], houses[2]]);
  expect((await drawPicture(canvas, picture))?.type).toBe('image/jpeg');
  expect([canvas.width, canvas.height]).toEqual([1200, 630]);
  expect(words).toEqual(expect.arrayContaining(['KING', 'DOWN', 'VICTORY', 'Checkmate  ·  20 moves', 'kingdown.dev']));
  expect(words.filter(word => word === 'Chess with monsters.')).toHaveLength(1);
  words.length = 0;
  await drawPicture(canvas, picture, true);
  expect(words.filter(word => word === 'Chess with monsters.')).toHaveLength(1);
});

it('never calls a crown that the king gave up a resignation on the picture', async () => {
  const { endingOf } = await import('./postcard');
  expect(endingOf({ outcome: 'win', ending: 'resign' })).toBe('He gave up his crown');
  expect(endingOf({ outcome: 'loss', ending: 'resign' })).toBe('Resignation');
  expect(endingOf({ outcome: 'win', ending: 'checkmate' })).toBe('Checkmate');
});

it.each([true, false])('keeps the room of the picture from the first fit, and fits the card again after the film (picture: %s)', async drawn => {
  let changed = () => {}, land = () => {};
  vi.stubGlobal('MutationObserver', class { constructor(callback: () => void) { changed = callback; } observe() {} disconnect() {} });
  thumbnail.mockReturnValue(new Promise<void>(resolve => { land = resolve; }));
  const screen = { dataset: { finale: 'play' } as DOMStringMap }, placed = vi.fn();
  const body = { dataset: {} as DOMStringMap, isConnected: true, closest: () => screen.dataset.finale === 'play' ? screen : null, querySelector: () => drawn ? {} : null };
  pictureButton(won, 0, [null, null], () => {}, body as unknown as HTMLElement, placed);
  expect(body.dataset).toHaveProperty('print'); // before the picture is there
  land();
  await vi.waitFor(() => expect('print' in body.dataset).toBe(drawn));
  await new Promise(resolve => setTimeout(resolve));
  expect(placed).not.toHaveBeenCalled(); // the film still covers the card
  screen.dataset.finale = 'land'; changed();
  expect(placed).toHaveBeenCalledOnce();
});

it('leaves a solo result free of the print and keeps the menu action', () => {
  const body = { dataset: { menuShare: '' } } as unknown as HTMLElement;
  const action = pictureButton(won, 0, [null, null], () => {}, body, () => {});
  expect(body.dataset).not.toHaveProperty('print');
  expect(typeof action).toBe('function');
});
