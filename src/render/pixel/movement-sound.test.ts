import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { setSound, tellSpeech } from '../sfx';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../audio-context';
import { decodeMovements, movementTrack, shortCardSound, warmMovements } from './movement-sound';
import { MovementScore, scoreMove } from './movement-score';
import type { Meeting } from '../papercraft/PixelMeet';
import { GameRules } from '../../game-rules';

const data = readFileSync(new URL('../../../public/audio/pixel-v1.bin', import.meta.url));
const bytes = () => new Uint8Array(data).buffer;
const log: { cue: string; take: number; ms: number; frame: number; mark: number; offset: number; left: number }[] = [];
const gain = vi.fn(), stop = vi.fn(), start = vi.fn();
const fetchPack = vi.fn(async () => ({ ok: true, arrayBuffer: async () => bytes() }));
class Context {
  currentTime = 0;
  state = 'running';
  async decodeAudioData(part: ArrayBuffer) {
    expect(part.byteLength).toBeGreaterThan(100);
    return { duration: 2 };
  }
  createBufferSource() { return { start, stop, connect: (node: GainNode) => node }; }
  createGain() { return { gain: { cancelScheduledValues() {}, setValueAtTime: gain, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
}

beforeAll(async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('AudioContext', Context);
  vi.stubGlobal('fetch', fetchPack);
  vi.stubGlobal('__kdAudioLog', log);
  getSharedAudioContext();
  setSound(false);
  await warmMovements();
  expect(fetchPack).not.toHaveBeenCalled();
  setSound(true);
  vi.stubGlobal('navigator', { connection: { effectiveType: '3g' } });
  await warmMovements();
  expect(fetchPack).not.toHaveBeenCalled();
  vi.stubGlobal('navigator', {});

  let signal: AbortSignal | undefined, release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    signal = options.signal!;
    return { ok: true, arrayBuffer: async () => { await slow; return bytes(); } };
  });
  const decode = vi.spyOn(Context.prototype, 'decodeAudioData');
  const pending = warmMovements();
  await Promise.resolve(); setSound(false);
  expect(signal?.aborted).toBe(true);
  release(); await pending;
  expect(decode).not.toHaveBeenCalled(); decode.mockRestore();

  setSound(true);
  vi.stubGlobal('fetch', fetchPack);
  await Promise.all([warmMovements(), warmMovements()]);
  expect(fetchPack).toHaveBeenCalledTimes(1);
});
beforeEach(() => { log.length = 0; start.mockClear(); });
afterAll(() => { setSound(true); resetSharedAudioContextForTest(); vi.unstubAllGlobals(); });

it('contains exactly the six families, all three takes and no placeholder impact or king film', async () => {
  const { tracks, samples } = await decodeMovements(getSharedAudioContext()!, bytes());
  expect(samples.size).toBe(71);
  expect(samples.has('blow-far')).toBe(false);
  expect([...samples.values()].every(s => s.takes.length === 3)).toBe(true);
  expect(Object.keys(tracks)).toHaveLength(38);
  expect(Object.keys(tracks).filter(k => k.startsWith('fall-'))).toHaveLength(10);
  expect(Object.keys(tracks).filter(k => /giant|captures|loses|wins/.test(k))).toEqual([]);
  for (const [key, track] of Object.entries(tracks)) {
    log.length = 0;
    const sound = movementTrack(key)!;
    for (let t = 0; t < track.end + 6; t += 5) sound.frame(t, .55);
    expect(log.map(e => e.cue).sort(), key).toEqual(track.events.map(e => e[1]).filter(cue => cue !== 'card-show').sort());
    for (const e of log) expect(e.mark - e.offset, e.cue).toBeCloseTo(Math.max(0, e.left), 4);
  }
});

it('uses the hit for motion off, never repeats a take and gives the card flight its own four marks', () => {
  const rules = new GameRules(), before = rules.fromFen('7k/8/8/3p4/8/2N5/8/K7 w - - 0 1');
  const capture = rules.legalMoves(before).find(m => m.captures.length)!;
  for (let i = 0; i < 15; i++) scoreMove(rules, before, capture, 1)!.result(0);
  expect(log).toHaveLength(15);
  expect(log.every((e, i) => e.cue === 'blow-knight' && e.offset === e.mark && e.take !== log[i - 1]?.take)).toBe(true);
  const flight = movementTrack('card-march', cue => cue.startsWith('card-'))!;
  flight.frame(1100, 1);
  flight.frame(1100, 1);
  expect(log.slice(15).map(e => e.cue).sort()).toEqual(['card-fly', 'card-lift', 'card-peel']);
});

it('replaces a film victim with the actual fall, even when the player rushes through the blow', () => {
  const score = new MovementScore('knight', undefined, true, 1);
  score.swing('rook', 961, 0, 'knight');
  score.tick(501);
  for (let i = 0; i < 46; i++) score.tick(10, 2);
  score.strike();
  score.strike();
  for (let i = 0; i < 100; i++) score.tick(10, 2);
  expect(log.filter(e => e.cue === 'blow-knight')).toHaveLength(1);
  expect(log.filter(e => e.cue === 'dissolve')).toHaveLength(1);
  expect(log.find(e => e.cue === 'fall-stone')?.frame).toBe(430);
  expect(log.some(e => e.cue === 'fall-pawn-soft')).toBe(false);
});

it('keeps speech above effects and stops both playing and pending sounds when muted', () => {
  const sound = movementTrack('freeze')!;
  sound.frame(125, 1);
  tellSpeech(1);
  expect(gain).toHaveBeenCalledWith(10 ** (-7 / 20), 0);
  expect(start).toHaveBeenCalled();
  setSound(false);
  expect(stop).toHaveBeenCalled();
  start.mockClear();
  expect(movementTrack('knight')).toBeUndefined();
  setSound(true);
  sound.frame(700, 1);
  expect(start).not.toHaveBeenCalled();
});

it('fits the three sand steps to the two strides and pause of March and lands once', () => {
  const score = new MovementScore('pawn', 'card-march', false, .55);
  score.cast();
  for (let i = 0; i < 54; i++) score.tick(5.5);
  expect(log.map(e => e.cue)).toEqual(['sand-light', 'step-sand', 'step-sand', 'step-sand']);
  const steps = log.filter(e => e.cue === 'step-sand');
  expect(new Set(steps.map(e => e.frame)).size).toBe(3);
  expect(steps.every((e, i) => e.take !== steps[i - 1]?.take)).toBe(true);
  score.land();
  score.land();
  expect(log.slice(4).map(e => e.cue)).toEqual(['step-pawn']);
});

it('holds a short impact on the last wind-up frame and leaves the card arrival silent', () => {
  const score = new MovementScore('knight', undefined, true, 1);
  score.swing('pawn', 961, 0);
  score.tick(960.5);
  expect(log.some(e => e.cue === 'blow-knight')).toBe(false);
  score.strike();
  expect(log.at(-1)?.cue).toBe('blow-knight');
  new MovementScore('pawn', undefined, false, 1, true).result(0);
  expect(log.at(-1)?.cue).toBe('blow-knight');
});

it('matches the compact card poses and cancels an interrupted reveal', () => {
  const peel = shortCardSound()!;
  expect(log.map(e => e.cue)).toEqual(['card-lift']);
  peel();
  peel();
  const show = shortCardSound(true)!;
  show();
  expect(log.map(e => e.cue)).toEqual(['card-lift', 'card-peel', 'card-lift']);
  const interrupted = shortCardSound(true)!;
  setSound(false);
  setSound(true);
  interrupted();
  expect(log.at(-1)?.cue).toBe('card-lift');
});

it('fits the Guard departure to its delayed clip without adding a King impact', () => {
  const score = new MovementScore('king', undefined, false, 1);
  const meet = { t: 0, bout: {}, script: { v: [{ do: 'clip', clip: 'leave', at: 330, from: 170, rate: 1.6 }] } } as Meeting;
  score.swing('guard', 340, 0, undefined, meet);
  score.strike();
  for (let t = 0; t < 720; t += 5) {
    meet.t = t;
    score.tick(5);
  }
  expect(log.map(e => e.cue)).toEqual(['fall-plate', 'step-guard', 'dissolve']);
  expect(log[0].frame).toBe(242);
});

it('keeps Burn on the 530 ms cast and plays only the actual victim disappearing', () => {
  for (const victim of ['rook', 'pawn']) {
    log.length = 0;
    const score = new MovementScore('knight', 'burn', false, 1);
    score.cast();
    score.swing(victim, 300, 0);
    for (let i = 0; i < 53; i++) score.tick(10);
    expect(log.find(e => e.cue === 'fire-puff')?.frame).toBe(150);
    expect(log.some(e => e.cue === 'blow-knight')).toBe(false);
    score.strike();
    for (let i = 0; i < 100; i++) score.tick(10);
    expect(log.filter(e => e.cue === 'blow-knight')).toHaveLength(1);
    expect(log.filter(e => e.cue === 'dissolve').map(e => e.ms)).toEqual([victim === 'rook' ? 714 : 905]);
  }
});

it('Undo stops just the started sources of that move and drops its pending hits', () => {
  const other = movementTrack('freeze')!;
  other.frame(125, 1);
  const score = new MovementScore('knight', undefined, true, 1);
  score.swing('rook', 961, 0, 'knight');
  start.mockClear(); stop.mockClear();
  for (let i = 0; i < 90; i++) score.tick(10);
  const active = start.mock.calls.length;
  expect(active).toBeGreaterThan(0);
  score.cancel(); score.cancel();
  expect(stop).toHaveBeenCalledTimes(active);
  score.strike(); score.tick(500);
  expect(start).toHaveBeenCalledTimes(active);
  other.cancel();
  expect(stop.mock.calls.length).toBeGreaterThan(active);
});

it('a suspended frame does not consume a future effect', () => {
  const ctx = getSharedAudioContext()! as unknown as { state: string };
  const sound = movementTrack('freeze')!;
  try {
    ctx.state = 'suspended';
    sound.frame(0, 1);
    expect(start).not.toHaveBeenCalled();
  } finally { ctx.state = 'running'; }
  sound.frame(125, 1);
  expect(start).toHaveBeenCalled();
  sound.cancel();
});
it.each([['queen', 'hop', 480, 'leap-light'], ['king-spirit', 'mercy', 460, 'spirit']])('lets the %s leave the floor with the sound of %s', (by, power, jump, cue) => {
  log.length = 0;
  const score = new MovementScore(by, power, false, 1); score.cast(false, 0, true); score.stride?.(jump);
  let heard = NaN;
  for (let at = 0; at < jump && !(heard >= 0); at += 10) { score.tick(10); if (log.some(e => e.cue === cue)) heard = at + 10; }
  expect(heard).toBeLessThanOrEqual(100); // the board has no wind-up before the jump
});
it('lands the pieces of an Earthquake when the last of them stops', () => {
  const landing = (pushed: number) => {
    log.length = 0;
    const score = new MovementScore('pawn', 'quake', false, 1);
    score.pushed = pushed; score.cast();
    for (let at = 0; at < 1200; at += 10) { score.tick(10); const land = log.find(e => e.cue === 'fall-pawn-soft'); if (land) return at + 10; }
    return NaN;
  };
  // A piece slides for 360 ms, and each next one starts 70 ms later.
  for (const [pushed, stops] of [[1, 360], [2, 430], [3, 500], [4, 570], [8, 570]]) expect(Math.abs(landing(pushed) - stops)).toBeLessThanOrEqual(40);
});
