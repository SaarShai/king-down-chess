import { afterEach, expect, it, vi } from 'vitest';
import { Greetings, warm, stop, tap } from './voices';
import { resetSharedAudioContextForTest } from './audio-context';
import { A, K, N, O, P } from '../rules/engine';

afterEach(() => { stop(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetSharedAudioContextForTest(); });

it('greets each figure once, rotates lines, spaces the army and follows a moving figure', () => {
  const book = new Greetings(), speak = vi.fn(() => true);
  vi.spyOn(Math, 'random').mockReturnValue(.8);
  expect(book.tap(8, 'pawn', 0, speak)).toBe(true);
  expect(book.tap(9, 'pawn', 1000, speak)).toBe(false);
  expect(book.tap(9, 'pawn', 4100, speak)).toBe(false); // still selected
  expect(book.tap(10, 'pawn', 4200, speak)).toBe(true);
  book.move({ from: 8, to: 16, captured: [] });
  book.change();
  expect(book.tap(16, 'pawn', 8400, speak)).toBe(false);
  expect(book.tap(8, 'pawn', 8500, speak)).toBe(true);
  vi.mocked(Math.random).mockReturnValue(.2);
  expect(book.tap(16, 'pawn', 13000, speak)).toBe(true);
  expect(speak.mock.calls.flat()).toEqual(['pawn-tap-1', 'pawn-tap-2', 'pawn-tap-3', 'pawn-tap-1']);
});

it('allows only two jokes, on a real fifth tap or the next free tap, with no delayed speech', () => {
  const book = new Greetings(), played: string[] = [];
  const press = (at: number, free = true) => book.tap(1, 'ogre', at, line => { if (free) played.push(line); return free; });
  for (let i = 0; i < 4; i++) press(i * 210);
  press(920, false);
  expect(played).toEqual(['ogre-tap-1']);
  for (let i = 0; i < 12; i++) press(1000 + i * 80);
  expect(played).toEqual(['ogre-tap-1', 'ogre-joke-1']);
  for (const start of [4100, 7100]) for (let i = 0; i < 7; i++) press(start + i * 110);
  expect(played).toEqual(['ogre-tap-1', 'ogre-joke-1', 'ogre-joke-2']);
});

it('ignores slow taps, resets at a different target and does not spend a missed greeting', () => {
  const book = new Greetings(), speak = vi.fn(() => false);
  book.tap(1, 'archer', 0, speak);
  speak.mockReturnValue(true);
  for (let i = 1; i <= 7; i++) book.tap(1, 'archer', i * 1000, speak);
  expect(speak).toHaveBeenCalledOnce();
  book.change(25);
  for (let i = 0; i < 4; i++) book.tap(1, 'archer', 7400 + i * 90, speak);
  expect(speak.mock.calls.flat()).toEqual(['archer-tap-1', 'archer-tap-1']);
});

it('loads only this side’s cast, skips a missing recording and cancels outstanding work on mute', async () => {
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  let pending!: AbortSignal;
  const fetch = vi.fn().mockResolvedValueOnce({ ok: false }).mockImplementation((_url, { signal }) => {
    pending = signal;
    return new Promise((_done, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled'))));
  });
  vi.stubGlobal('fetch', fetch);
  warm(new Uint8Array([P, P, N, O + 16, K, A]), 0, 'Flame');
  await Promise.resolve();
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/audio/voices/pawn-tap-1.mp3', '/audio/voices/archer-tap-1.mp3']);
  expect(tap(0, P, 'Flame')).toBe(false);
  expect(tap(2, N, 'Flame')).toBe(false);
  stop();
  expect(pending.aborted).toBe(true);
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(2);
});
