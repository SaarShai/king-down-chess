import { readdirSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { Greetings, reset, say, warm, stop, tap } from './voices';
import { resetSharedAudioContextForTest } from './audio-context';
import { playEndingCue, setSound, signature } from './sfx';
import { A, K, N, NAMES, O, P } from '../rules/engine';
import { VOICE_LINES } from './voice-lines';

afterEach(() => { stop(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetSharedAudioContextForTest(); });

it('greets each figure once, rotates lines, spaces the army and follows a moving figure', () => {
  const book = new Greetings(), speak = vi.fn((_line: string) => true);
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
  expect(speak.mock.calls.map(call => call[0])).toEqual(['pawn-tap-1', 'pawn-tap-2', 'pawn-tap-3', 'pawn-tap-4']);
});

it('tells each joke of a figure once, on a real fifth tap or the next free tap, with no delayed speech', () => {
  const book = new Greetings(), played: string[] = [];
  const press = (at: number, free = true) => book.tap(1, 'ogre', at, line => { if (free) played.push(line); return free; });
  for (let i = 0; i < 4; i++) press(i * 210);
  press(920, false);
  expect(played).toEqual(['ogre-tap-1']);
  for (let i = 0; i < 12; i++) press(1000 + i * 80);
  expect(played).toEqual(['ogre-tap-1', 'ogre-poke-1']);
  for (const start of [4100, 7100]) for (let i = 0; i < 7; i++) press(start + i * 110);
  expect(played).toEqual(['ogre-tap-1', 'ogre-poke-1', 'ogre-poke-2']);
});

it('ignores slow taps, resets at a different target and does not spend a missed greeting', () => {
  const book = new Greetings(), speak = vi.fn((_line: string) => false);
  book.tap(1, 'archer', 0, speak);
  speak.mockReturnValue(true);
  for (let i = 1; i <= 7; i++) book.tap(1, 'archer', i * 1000, speak);
  expect(speak).toHaveBeenCalledOnce();
  book.change(25);
  for (let i = 0; i < 4; i++) book.tap(1, 'archer', 7400 + i * 90, speak);
  expect(speak.mock.calls.map(call => call[0])).toEqual(['archer-tap-1', 'archer-tap-1']);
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
  warm(new Uint8Array([P, P, O + 16, K, A]), 0, 'Stratus');
  await Promise.resolve();
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/audio/cast/pawn-tap-1.mp3', '/audio/cast/king-sky-tap-1.mp3']);
  expect(tap(0, P, 'Stratus')).toBe(false);
  expect(tap(2, N, 'Stratus')).toBe(false);
  stop();
  expect(pending.aborted).toBe(true);
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('lets the clip that loads arrive when a new match starts, then loads the next cast without fetching it again', async () => {
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('AudioContext', class { state = 'running'; decodeAudioData = async () => ({ duration: 1 }); });
  setSound(true);
  const signals: AbortSignal[] = [], answers: (() => void)[] = [];
  const fetch = vi.fn((_url: string, { signal }: { signal: AbortSignal }) => {
    signals.push(signal);
    return new Promise(done => answers.push(() => done({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
  });
  vi.stubGlobal('fetch', fetch);
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  warm(new Uint8Array([P, K]), 0, 'Stratus');
  await settle();
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/audio/cast/pawn-tap-1.mp3']);
  // The exercise gives way to the battle, then to the full match: each start resets the voices and warms them again.
  for (let i = 0; i < 2; i++) { reset(); warm(new Uint8Array([P, K, A]), 0, 'Stratus'); }
  await settle();
  expect(signals[0].aborted).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  answers[0]();
  await settle();
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/audio/cast/pawn-tap-1.mp3', '/audio/cast/king-sky-tap-1.mp3']);
  // The end of a match lets its clip arrive too; sound off still cancels the clip that loads.
  stop(false);
  expect(signals[1].aborted).toBe(false);
  answers[1]();
  await settle();
  expect(fetch).toHaveBeenCalledTimes(2);
  warm(new Uint8Array([P, K, A]), 0, 'Stratus');
  await settle();
  expect(fetch).toHaveBeenCalledTimes(3);
  stop();
  expect(signals[2].aborted).toBe(true);
});

it('has a recording for every line, a line for every recording, and a voice for every figure', () => {
  const lines = Object.entries(VOICE_LINES).flatMap(([name, moments]) => Object.entries(moments).flatMap(([moment, n]) => Array.from({ length: n }, (_, i) => `${name}-${moment}-${i + 1}.mp3`)));
  expect(readdirSync('public/audio/cast').sort()).toEqual(lines.sort());
  expect(Object.keys(VOICE_LINES).filter(name => !name.startsWith('king-')).sort()).toEqual(NAMES.filter(name => name && !['king', 'catapult', 'reaver', 'templar'].includes(name)).sort());
  expect(Object.keys(VOICE_LINES).filter(name => name.startsWith('king-'))).toHaveLength(6);
});

/** A page with sound where every clip is there: what is said, in order. */
async function speaking() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const ended: (() => void)[] = [], param = () => ({ value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const node = (): any => new Proxy({ connect: (to: unknown) => to, disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() } as any, { get: (own, key) => own[key] ??= param(), set: (own, key, value) => { own[key] = value; if (key === 'onended') ended.push(value); return true; } });
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('AudioContext', class {
    state = 'running'; currentTime = 0; sampleRate = 48000; destination = {};
    decodeAudioData = async () => ({ duration: 1 });
    createBuffer = () => ({ getChannelData: () => new Float32Array(8), duration: 1 });
    constructor() { return new Proxy(this, { get: (own: any, key) => key in own ? own[key] : typeof key === 'string' && key.startsWith('create') ? node : undefined }); }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
  const log: { kind: string; cue: string }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  setSound(true);
  reset();
  warm(new Uint8Array([P, O, K]), 0, 'Shadow');
  for (let i = 0; i < 400; i++) await Promise.resolve();
  return { said: () => log.filter(cue => cue.kind === 'voice').map(cue => cue.cue), finish: () => ended.splice(0).forEach(run => run()) };
}
afterEach(() => { reset(); vi.useRealTimers(); });

it('speaks after the blow, one line at a time, and the king before a pawn', async () => {
  const { said, finish } = await speaking();
  expect(say('pawn', 'Shadow', 'take')).toBe(true);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(300);
  expect(said()).toEqual(['pawn-take-1']);
  say('pawn', 'Shadow', 'fall');
  vi.advanceTimersByTime(400);
  expect(said()).toHaveLength(1); // the first line still sounds
  expect(say('king', 'Shadow', 'check')).toBe(true);
  expect(say('pawn', 'Shadow', 'fall')).toBe(false);
  finish();
  vi.advanceTimersByTime(1400);
  expect(said()).toEqual(['pawn-take-1', 'king-shadow-check-1']);
});

it('never cuts a line for a blow, and drops the next line when it would come too late', async () => {
  const { said } = await speaking();
  say('king', 'Shadow', 'win');
  vi.advanceTimersByTime(1700);
  playEndingCue('mateImpact');
  vi.advanceTimersByTime(1700);
  expect(said()).toEqual(['king-shadow-win-1']);
  say('pawn', 'Shadow', 'fall'); // the king's line never ends in this test
  vi.advanceTimersByTime(9000);
  expect(said()).toHaveLength(1);
});

it('lets the flourish of a win end before the winner speaks', async () => {
  const { said } = await speaking();
  playEndingCue('mateImpact');
  say('king', 'Shadow', 'win');
  vi.advanceTimersByTime(1200);
  playEndingCue('kingDown'); // 1.6 s
  vi.advanceTimersByTime(1650);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(200);
  expect(said()).toEqual(['king-shadow-win-1']);
});

it('waits for the mate and the flourish of the paper board, and still lets the winner speak', async () => {
  const { said } = await speaking();
  say('king', 'Shadow', 'win');
  vi.advanceTimersByTime(1300);
  signature.cutSteel();
  vi.advanceTimersByTime(950);
  playEndingCue('mateImpact');
  vi.advanceTimersByTime(1120);
  playEndingCue('kingDown', { dur: 1.95 });
  vi.advanceTimersByTime(1950);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(300);
  expect(said()).toEqual(['king-shadow-win-1']);
});

it('starts no line on top of the check horn', async () => {
  const { said } = await speaking();
  say('pawn', 'Shadow', 'take', { horn: true });
  vi.advanceTimersByTime(700);
  signature.kingTopple(); // any accent stands in for the horn here
  vi.advanceTimersByTime(450);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(150);
  expect(said()).toEqual(['pawn-take-1']);
});

it('has no line for a figure without one', async () => {
  await speaking();
  expect(say('queen', 'Shadow', 'move')).toBe(false);
  expect(say('king', 'Stratus', 'swapped')).toBe(false);
  expect(say(null, 'Shadow', 'move')).toBe(false);
});

it('says a special line once in a match, and leaves out one later line for it', async () => {
  const { said, finish } = await speaking();
  vi.spyOn(Math, 'random').mockReturnValue(0); // every chance says yes
  const next = (moment: 'take' | 'pushed') => { say('pawn', 'Shadow', moment); vi.advanceTimersByTime(1000); finish(); vi.advanceTimersByTime(20_000); return said().length; };
  expect([next('take'), next('pushed'), next('pushed')]).toEqual([1, 2, 2]);
  expect([next('take'), next('take')]).toEqual([2, 3]); // the first of them pays for the special line
  expect(said()[1]).toBe('pawn-pushed-1');
  vi.restoreAllMocks();
});
