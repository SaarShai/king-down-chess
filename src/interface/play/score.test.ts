import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../../render/audio-context';
import { soundtrack } from './score';

const calls = vi.hoisted(() => ({
  open: vi.fn(), finish: vi.fn(), play: vi.fn(), stop: vi.fn(), turn: vi.fn(), answer: vi.fn(), dispose: vi.fn(), keep: vi.fn(),
}));
vi.mock('../../render/music', () => ({
  Music: class { constructor(public ctx: AudioContext) { Object.assign(this, calls); } },
}));

function screen(search = '') {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const storage = new Map<string, string>();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { search });
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  getSharedAudioContext();
  return { doc, storage };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); resetSharedAudioContextForTest(); });

it('waits for a gesture, remembers Music independently and follows the master mute', async () => {
  const { storage } = screen();
  const score = soundtrack(true);
  expect(score.enabled).toBe(true); // Music starts on for a new player
  score.set(true);
  expect(storage.get('kingdown.music')).toBe('on');
  expect(calls.play).not.toHaveBeenCalled();
  score.gesture();
  await vi.dynamicImportSettled();
  expect(calls.play).toHaveBeenLastCalledWith('menu');
  score.sound(false);
  expect(calls.stop).toHaveBeenCalledOnce();
  expect(score.enabled).toBe(true);
  score.set(false);
  score.sound(true);
  expect(calls.play).toHaveBeenCalledOnce();
  expect(storage.get('kingdown.music')).toBe('off');
});

it('reads only the committed board, defers a remote reveal and stops on hide or result', async () => {
  const { doc } = screen('?music=1');
  const game = new Game(), score = soundtrack(true, () => game);
  expect(score.enabled).toBe(true);
  score.enter(false);
  score.gesture();
  await vi.dynamicImportSettled();
  expect(calls.play).not.toHaveBeenCalled();
  score.ready();
  await vi.dynamicImportSettled();
  expect(calls.play).toHaveBeenLastCalledWith('match');
  expect(calls.open.mock.calls[0][0].position).toEqual({ board: game.pos.board, marks: game.pos.marks });
  const reveal = score.handover([], false);
  expect(calls.turn).not.toHaveBeenCalled();
  reveal!();
  expect(calls.turn).toHaveBeenCalledOnce();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(calls.stop).toHaveBeenCalledOnce();
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(calls.play).toHaveBeenCalledTimes(2);
  expect(calls.open).toHaveBeenCalledOnce();
  score.overlay(true);
  expect(calls.play).toHaveBeenLastCalledWith('menu');
  score.end();
  expect(calls.stop).toHaveBeenCalledTimes(2);
  score.home();
  expect(calls.play).toHaveBeenLastCalledWith('menu');
});

it('keeps Learn on the menu score and switches to match music on a Practice or Daily board', async () => {
  screen('?music=1');
  const game = new Game(), score = soundtrack(true, () => game);
  score.gesture();
  await vi.dynamicImportSettled();
  score.enter(false);
  score.ready(true);
  expect(calls.play).toHaveBeenLastCalledWith('menu');
  expect(score.handover([], true)).toBeUndefined();
  expect(calls.open).not.toHaveBeenCalled();
  score.enter(false);
  score.ready(false);
  expect(calls.play).toHaveBeenLastCalledWith('match');
  expect(calls.open).toHaveBeenCalledOnce();
});

it('plays a menu opened from a result and leaves the result quiet when the menu closes', async () => {
  screen('?music=1');
  const score = soundtrack(true);
  score.gesture();
  await vi.dynamicImportSettled();
  vi.useFakeTimers();
  score.end();
  expect(calls.stop).toHaveBeenCalledOnce();
  calls.play.mockClear();
  score.overlay(true);
  expect(calls.play).toHaveBeenCalledWith('menu');
  score.overlay(false);
  vi.advanceTimersByTime(125);
  expect(calls.stop).toHaveBeenCalledTimes(2);
});

it('answers a moment only in a match that can be heard', async () => {
  screen();
  const game = new Game(), score = soundtrack(true, () => game);
  score.gesture();
  await vi.dynamicImportSettled();
  score.answer('capture');
  expect(calls.answer).not.toHaveBeenCalled();
  score.enter(false);
  score.ready();
  score.answer('capture');
  expect(calls.answer.mock.calls).toEqual([['capture']]);
  score.end();
  score.answer('loss');
  score.set(false);
  score.answer('power');
  expect(calls.answer).toHaveBeenCalledOnce();
});

it('keeps music off a slow link until the player asks for it', async () => {
  screen();
  vi.stubGlobal('navigator', { connection: { effectiveType: '3g' } });
  const score = soundtrack(true);
  score.gesture();
  await vi.dynamicImportSettled();
  expect(calls.play).not.toHaveBeenCalled();
  expect(score.enabled).toBe(false);
  score.set(!score.enabled);
  expect(score.enabled).toBe(true);
  await vi.dynamicImportSettled();
  expect(calls.play).toHaveBeenLastCalledWith('menu');
});

it('plays a live result once and drops it on hide without replay on a press or resume', async () => {
  const { doc } = screen();
  const score = soundtrack(true);
  score.gesture();
  await vi.dynamicImportSettled();
  score.enter(false); score.ready();
  score.end('loss'); score.end('loss'); score.gesture();
  expect(calls.finish).toHaveBeenCalledExactlyOnceWith('loss');
  doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'));
  expect(calls.stop).toHaveBeenCalled();
  doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
  score.enter(true); score.end('loss');
  expect(calls.finish).toHaveBeenCalledOnce();
});
