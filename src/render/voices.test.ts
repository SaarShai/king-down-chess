import { readdirSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { drop, end, Greetings, reset, say, skipped, stop, tap, warm, open } from './voices';
import { resetSharedAudioContextForTest } from './audio-context';
import { clearAfter, onSpeech, playChainHit, playEndingCue, setSound, signature, snd } from './sfx';
import { A, K, N, NAMES, O, P, S } from '../rules/engine';
import { TRIM, VOICE_LINES } from './voice-lines';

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
  expect(speak.mock.calls.map(call => call[0])).toEqual(['pawn-tap-1', 'pawn-tap-2', 'pawn-tap-3', 'pawn-tap-1']);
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
  end();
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

/** Every voice clip of these tests. The module keeps clips between tests, so each test changes this one. */
const clip = { duration: 1, sampleRate: 1000, words: new Float32Array(1000), getChannelData: () => clip.words };
/** A page with sound where every clip is there: what is said, in order. */
async function speaking(seconds = 1, cast = [P, O, K], restAt = seconds) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const ended: (() => void)[] = [], stops: number[] = [], param = () => ({ value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const node = function (this: unknown): any { const made: any = { context: this, connect: (to: unknown) => to, disconnect: vi.fn(), start: vi.fn(), stop: (at: number) => { if (made.buffer === clip) stops.push(at); } }; return new Proxy(made, { get: (own, key) => own[key] ??= param(), set: (own, key, value) => { own[key] = value; if (key === 'onended') ended.push(value); return true; } }); };
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('AudioContext', class {
    state = 'running'; currentTime = 0; sampleRate = 48000; destination = {};
    decodeAudioData = async (file: ArrayBuffer) => file === voice ? clip : { duration: .3 };
    createBuffer = () => ({ getChannelData: () => new Float32Array(8), duration: 1 });
    constructor() { return new Proxy(this, { get: (own: any, key) => key in own ? own[key] : typeof key === 'string' && key.startsWith('create') ? node : undefined }); }
  });
  const voice = new ArrayBuffer(8);
  Object.assign(clip, { duration: seconds, words: new Float32Array(seconds * 1000).fill(.2).fill(0, restAt * 1000, restAt * 1000 + 200) });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => url.includes('/cast/') ? voice : new ArrayBuffer(8) })));
  const log: { kind: string; cue: string }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  setSound(true);
  reset();
  warm(new Uint8Array(cast), 0, 'Shadow');
  for (let i = 0; i < 400; i++) await Promise.resolve();
  return { said: () => log.filter(cue => cue.kind === 'voice').map(cue => cue.cue), finish: () => ended.splice(0).forEach(run => run()), stops, voice };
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
  snd.check();
  finish();
  vi.advanceTimersByTime(1400);
  expect(said()).toEqual(['pawn-take-1', 'king-shadow-check-1']);
});

it('never cuts a line for a blow, and drops the next line when it would come too late', async () => {
  const { said, stops } = await speaking(12);
  say('king', 'Shadow', 'win');
  vi.advanceTimersByTime(1700);
  playEndingCue('mateImpact');
  vi.advanceTimersByTime(1700);
  expect(said()).toEqual(['king-shadow-win-1']);
  say('pawn', 'Shadow', 'fall'); // the king speaks for 12 seconds
  vi.advanceTimersByTime(13_000);
  expect(said()).toHaveLength(1);
  expect(stops).toEqual([]);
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
  snd.check();
  vi.advanceTimersByTime(250);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(250);
  expect(said()).toEqual(['pawn-take-1']);
});

it('lets the king answer the horn, also when his enemy walks for a long time, and speaks without a horn at last', async () => {
  const { said, finish } = await speaking();
  say('king', 'Shadow', 'check');
  vi.advanceTimersByTime(3000); // a card flies, then the enemy walks
  expect(said()).toEqual([]);
  snd.check();
  vi.advanceTimersByTime(600);
  expect(said()).toEqual(['king-shadow-check-1']);
  finish();
  reset();
  say('king', 'Shadow', 'check', { live: true }); // a friend's move that the board has shown already
  vi.advanceTimersByTime(400);
  expect(said()).toHaveLength(2);
  finish();
  reset();
  say('king', 'Shadow', 'check');
  vi.advanceTimersByTime(4700);
  expect(said()).toHaveLength(3);
});

it('speaks soon when a tap makes the board jump to its end, so that no horn comes', async () => {
  const { said, finish } = await speaking();
  say('king', 'Shadow', 'check');
  vi.advanceTimersByTime(700);
  expect(said()).toEqual([]);
  skipped();
  vi.advanceTimersByTime(100);
  expect(said()).toEqual(['king-shadow-check-1']);
  finish();
  reset();
  say('ogre', 'Shadow', 'take', { horn: true }); // a bite or a capture that keeps the check, with no horn of its own
  vi.advanceTimersByTime(1100);
  expect(said()).toHaveLength(2);
});

it('speaks at once when a quick press ends the picture between the raised weapon and its blow', async () => {
  const { said } = await speaking();
  signature.beastSnarl();
  vi.advanceTimersByTime(120);
  say('ogre', 'Shadow', 'take');
  skipped();
  drop(); // the reply comes at once
  expect(said()).toEqual(['ogre-take-1']);
});

it('waits for the push and for the bell that a line answers, not for a fixed time', async () => {
  const { said, finish } = await speaking();
  say('pawn', 'Shadow', 'pushed');
  vi.advanceTimersByTime(700);
  expect(said()).toEqual([]);
  signature.ogreShove();
  vi.advanceTimersByTime(500);
  expect(said()).toEqual(['pawn-pushed-1']);
  finish();
  vi.advanceTimersByTime(3000);
  say('ogre', 'Shadow', 'shove');
  vi.advanceTimersByTime(1300); // no motion: no push sounds
  expect(said()).toEqual(['pawn-pushed-1', 'ogre-shove-1']);
});

it('starts no line between a raised weapon and its blow', async () => {
  const { said } = await speaking();
  say('ogre', 'Shadow', 'take');
  vi.advanceTimersByTime(200);
  signature.beastSnarl(); // the next bite of a chain
  vi.advanceTimersByTime(300);
  expect(said()).toEqual([]);
  signature.archerHit();
  vi.advanceTimersByTime(250);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(250);
  expect(said()).toEqual(['ogre-take-1']);
});

it('lets the Beast speak after the last of its quick bites', async () => {
  const { said } = await speaking(1, [P, O, K, S]);
  playChainHit(0, true);
  say('beast', 'Shadow', 'take');
  vi.advanceTimersByTime(520);
  signature.beastSnarl();
  vi.advanceTimersByTime(290);
  playChainHit(1, true);
  say('beast', 'Shadow', 'again', { nth: 0 });
  vi.advanceTimersByTime(550);
  expect(said()).toEqual([]);
  vi.advanceTimersByTime(150);
  expect(said()).toEqual(['beast-again-1']);
});

it('ends a line at its rest when another board opens, and the next voice waits for that', async () => {
  const { said, stops } = await speaking(3, [P, O, K], .6); // a rest after .6 seconds
  const told: number[] = [], off = onSpeech(seconds => { told.push(seconds); });
  say('pawn', 'Shadow', 'take');
  vi.advanceTimersByTime(300);
  reset();
  off();
  expect(stops).toEqual([expect.closeTo(.68, 1)]);
  expect(told).toEqual([3, expect.closeTo(.63, 1)]); // the music comes back then
  expect(tap(9, O, 'Shadow')).toBe(false);
  vi.advanceTimersByTime(1100);
  expect(tap(10, O, 'Shadow')).toBe(true);
  expect(said()).toEqual(['pawn-take-1', 'ogre-tap-1']);
  stop(); // sound off stops all at once
  expect(stops.length).toBeGreaterThan(1);
});

it('takes a breath between two voices', async () => {
  const { said } = await speaking(1);
  say('pawn', 'Shadow', 'take');
  vi.advanceTimersByTime(330);
  say('ogre', 'Shadow', 'fall');
  vi.advanceTimersByTime(1150);
  expect(said()).toEqual(['pawn-take-1']);
  vi.advanceTimersByTime(300);
  expect(said()).toEqual(['pawn-take-1', 'ogre-fall-1']);
});

it('says nothing about a move that Undo takes back, and cuts no word for it', async () => {
  const { said, stops } = await speaking();
  say('pawn', 'Shadow', 'take');
  vi.advanceTimersByTime(100);
  drop();
  vi.advanceTimersByTime(3000);
  expect(said()).toEqual([]);
  say('ogre', 'Shadow', 'take');
  vi.advanceTimersByTime(400);
  drop();
  expect(said()).toEqual(['ogre-take-1']);
  expect(stops).toEqual([]);
});

it('hears a word to its end when the match ends or the next figure is picked, and then the king speaks', async () => {
  const { said, stops } = await speaking(3);
  say('pawn', 'Shadow', 'take');
  vi.advanceTimersByTime(400);
  expect(tap(9, O, 'Shadow')).toBe(false);
  end();
  say('king', 'Shadow', 'lose');
  vi.advanceTimersByTime(2700);
  expect(stops).toEqual([]);
  expect(said()).toEqual(['pawn-take-1']);
  vi.advanceTimersByTime(600);
  expect(said()).toEqual(['pawn-take-1', 'king-shadow-lose-1']);
});

it('tells the music how long the words last, and not the echo after them', async () => {
  const told: number[] = [], off = onSpeech(seconds => { told.push(seconds); });
  await speaking(2);
  say('pawn', 'Shadow', 'take');
  vi.advanceTimersByTime(400);
  off();
  expect(told).toEqual([2]);
  // One second of speech, then an echo 25 dB under it.
  const data = Float32Array.from({ length: 32_000 }, (_, i) => Math.sin(i / 3) * (i < 16_000 ? .2 : .011));
  const buffer = { duration: 2, sampleRate: 16_000, getChannelData: () => data } as unknown as AudioBuffer;
  expect(clearAfter(buffer)).toBeCloseTo(1, 1);
  expect(clearAfter(buffer, 5)).toBeCloseTo(2, 1); // the same echo five times as loud covers a voice
});

it('evens out the loudness of clips that exist', () => {
  for (const [id, db] of Object.entries(TRIM)) {
    const [, name, moment, n] = /^(.+?)-((?:swap-)?[a-z]+)-(\d)$/.exec(id.replace(/^king-/, 'king_'))!;
    expect(VOICE_LINES[name.replace('_', '-')][moment as 'tap'], id).toBeGreaterThanOrEqual(+n);
    expect(Math.abs(db)).toBeLessThanOrEqual(3.5);
  }
});

it('lets the greeting finish when the joke of the fifth press has not arrived yet', async () => {
  const { said, stops, voice } = await speaking(2);
  reset(); // the clips of this match are there; take the joke of another figure, which nobody loaded
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: !url.includes('poke'), arrayBuffer: async () => voice })));
  warm(new Uint8Array([A]), 0, 'Shadow');
  for (let i = 0; i < 400; i++) await Promise.resolve();
  for (let i = 0; i < 5; i++) { tap(3, A, 'Shadow'); vi.advanceTimersByTime(200); }
  expect(said()).toEqual(['archer-tap-1']);
  expect(stops).toEqual([]);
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

it('loads the opening line first, waits a moment for it, and takes the next one in each match', async () => {
  const { said, finish, voice } = await speaking();
  const asked: string[] = [];
  let arrive = () => {};
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(url);
    if (/-start-/.test(url)) await new Promise<void>(done => { arrive = done; });
    return { ok: true, arrayBuffer: async () => voice };
  }));
  const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const match = async (wait: number) => {
    reset(); asked.length = 0;
    warm(new Uint8Array([K]), 0, 'Stratus', true);
    open('Stratus');
    vi.advanceTimersByTime(wait); arrive(); await settle(); vi.advanceTimersByTime(200); await settle();
    const [first] = asked, line = said().at(-1);
    finish(); vi.advanceTimersByTime(20_000);
    return { first, line, lines: said().length };
  };
  const one = await match(900);
  expect(one.first).toContain(`${one.line}.mp3`);
  expect(one.line).toMatch(/^king-sky-start-[1-4]$/);
  const next = (id: string) => `king-sky-start-${+id.at(-1)! % 4 + 1}`;
  const two = await match(900);
  expect(two.line).toBe(next(one.line!));
  // Too late: he keeps quiet, and the match goes on.
  expect((await match(3500)).lines).toBe(two.lines);
  // The Flame King has no opening line.
  expect(open('Flame')).toBe(false);
});
