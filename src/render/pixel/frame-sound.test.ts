import { CardSounds, ClockSounds } from './gesture-sound';
import { A, B, G, K, L, M, N, O, P, Q, R, S, piece } from '../../rules/engine';
import { walkPlan, takes, walkOf } from './walk-takes';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../audio-context';
import { setSound, tellSpeech } from '../sfx';
import { FrameSounds, kingSounds, prepareCue, pressPlay, pressSwitch } from './frame-sound';

const calls: { name: string; when: number; offset: number; duration?: number }[] = [];
const gain = vi.fn(), stop = vi.fn();
const fetchAudio = vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer }));
class Context {
  currentTime = 2;
  state = 'running';
  async decodeAudioData(bytes: ArrayBuffer) { return { name: new TextDecoder().decode(bytes).split('/').at(-1)!.split('.')[0] }; }
  createBufferSource() {
    return { context: this, buffer: { name: '' }, connect() {}, disconnect() {}, stop,
      start(when: number, offset: number, duration?: number) { calls.push({ name: this.buffer.name, when, offset, duration }); } };
  }
  createChannelSplitter() { return { connect() {}, disconnect() {} }; }
  createChannelMerger() { return this.createChannelSplitter(); }
  createGain() { return { gain: { cancelScheduledValues() {}, setValueAtTime: gain, linearRampToValueAtTime() {} }, connect() {} }; }
}
const page = Object.assign(new EventTarget(), { hidden: false });
beforeAll(() => {
  vi.stubGlobal('document', page);
  vi.stubGlobal('AudioContext', Context);
  vi.stubGlobal('navigator', {});
  getSharedAudioContext();
});
beforeEach(() => {
  vi.stubGlobal('fetch', fetchAudio);
  setSound(false); setSound(true);
  fetchAudio.mockClear(); calls.length = 0; stop.mockClear();
});
afterAll(() => { setSound(false); resetSharedAudioContextForTest(); vi.unstubAllGlobals(); });

it('ships every selected recording and leaves unselected reactions silent', () => {
  const files = Object.values(kingSounds).flatMap(acts => Object.values(acts).flat());
  for (const id of [...files, 'button-c', 'gift-ring', 'freeze-b', 'crash-b', 'capture-frost', 'capture-flame', 'capture-shadow',
    'run-step-1', 'run-step-2', 'run-step-3', 'run-step-4']) {
    expect(readFileSync('public/audio/board/' + id + '.wav').toString('ascii', 0, 4), id).toBe('RIFF');
  }
  for (const act of ['alarm', 'win', 'lose']) new FrameSounds('frost').king(act);
  expect(kingSounds.spirit.alarm).toEqual(['spirit-check']);
  expect(kingSounds.stratus.lose).toEqual(['sky-loses-c']);
  expect(fetchAudio).not.toHaveBeenCalled();
  expect(calls).toEqual([]);
});

it('alternates the Shadow breaths, yields to speech and stops when the page disappears', async () => {
  const sounds = new FrameSounds('shadow');
  await prepareCue('shadow-wakes-d'); await prepareCue('shadow-wakes-e');
  sounds.king('breath'); sounds.king('breath'); tellSpeech(.8);
  expect(calls.map(c => c.name)).toEqual(['shadow-wakes-d', 'shadow-wakes-e']);
  expect(gain).toHaveBeenCalledWith(10 ** (-7 / 20), 2);
  expect(stop).toHaveBeenCalledTimes(1);
  page.hidden = true; page.dispatchEvent(new Event('visibilitychange'));
  expect(stop).toHaveBeenCalledTimes(2);
  sounds.king('breath'); page.hidden = false;
  expect(calls).toHaveLength(2);
});

it('fits the chosen ice to the ribbon, then cancels both on skip', async () => {
  await prepareCue('gift-ring'); await prepareCue('freeze-b');
  const sounds = new FrameSounds();
  sounds.gift(280);
  expect(calls[0].name).toBe('gift-ring');
  expect(calls[0].duration! + calls[0].offset).toBeCloseTo(.87);
  expect(calls[1].name).toBe('freeze-b');
  expect(calls[1].when).toBeCloseTo(2.28, 6);
  sounds.stop();
  expect(stop).toHaveBeenCalledTimes(2);
});

it('follows the four running plants, contact frames and the two separate Play presses', async () => {
  for (const file of ['run-step-1', 'run-step-2', 'run-step-3', 'run-step-4', 'capture-flame', 'crash-b', 'button-c'] as const) await prepareCue(file);
  const sounds = new FrameSounds();
  for (let i = 0; i < 4; i++) sounds.footfall();
  expect(calls.map(c => c.name)).toEqual(['run-step-1', 'run-step-2', 'run-step-3', 'run-step-4']);
  expect(sounds.capture('flame', 190)).toBe(true);
  expect(calls[4].offset).toBeCloseTo(.155);
  sounds.crash(1010);
  expect(calls[5].offset).toBeCloseTo(61 / 60 - 1.01);
  pressPlay(performance.now()); pressPlay(performance.now()); pressPlay(performance.now() - 500);
  expect(calls.slice(6).map(c => c.duration)).toEqual([.35, .35]);
  expect(calls[7].offset - calls[6].offset).toBeCloseTo(1.5);
});

it('aborts a cold cue on mute and cannot play its late response after unmute', async () => {
  let signal!: AbortSignal, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    signal = options.signal!; await gate;
    return fetchAudio(url);
  });
  const pending = prepareCue('frost-captures-b');
  setSound(false); setSound(true);
  expect(signal.aborted).toBe(true);
  release(); await pending;
  expect(calls).toEqual([]);
});

it('plays the selected four takes at their original pitch, including the last two guard contacts', async () => {
  for (const code of [P, O, G, B, A]) {
    for (const cue of takes(walkOf(code)!)) {
      expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
      await prepareCue(cue);
    }
  }
  const sounds = new FrameSounds(), move = { from: 12, to: 20, captures: [] };
  expect(sounds.beginWalk(G, move, true)).toBe(true);
  expect(sounds.tread('pawn')).toBe(false);
  sounds.tread('guard', 4);
  sounds.tread('guard', 2);
  expect(calls.map(c => c.name)).toEqual([1, 2, 3, 4, 1, 2].map(i => 'walk-guard-a-' + i));
  expect(calls[5].when - calls[4].when).toBeCloseTo(.016);
  expect(sounds.beginWalk(P, move, false)).toBe(false);
  expect(sounds.tread('pawn')).toBe(false);
  expect(sounds.beginWalk(P, { ...move, captures: [20] }, true)).toBe(false);
  expect(sounds.beginWalk(R, { ...move, captures: [20] }, true)).toBe(false);
  expect(sounds.beginWalk(piece(P, 1), { from: 48, to: 32, captures: [] }, true)).toBe(true);
  sounds.tread('pawn', 4);
  expect(calls.slice(6).map(c => c.name)).toEqual([3, 4, 1, 2].map(i => 'walk-pawn-a-' + i));
  sounds.stop();
  expect(sounds.tread('pawn')).toBe(false);
});

it('follows the selected gains and mirrors the stereo position for Black', () => {
  const move = { from: 10, to: 28, captures: [] };
  const white = walkPlan(B, move)!, black = walkPlan(piece(B, 1), move)!;
  expect(white.count).toBe(5);
  expect(white.next(0).cue).toBe('walk-bishop-a-4');
  expect(black.next(0).cue).toBe('walk-bishop-a-2');
  expect(white.next(1).gain).toBeCloseTo(10 ** ((.337162 - 3.4) / 20));
  expect(black.next(1).pan).toBeCloseTo(-white.next(1).pan);
  expect(walkPlan(A, move)!.count).toBe(6);
  expect(walkPlan(O, move)!.next(4).gain).toBeCloseTo(10 ** (3.044119 / 20));
});

it('matches both Knight landings and leaves a Maester swap to its own cue', () => {
  const move = { from: 1, to: 18, captures: [] };
  for (const code of [N, M]) {
    for (const cue of takes(walkOf(code)!)) {
      expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
    }
  }
  const white = walkPlan(N, move)!, black = walkPlan(piece(N, 1), move)!;
  expect([0, 1, 2].map(i => white.next(i).cue)).toEqual([4, 3, 4].map(i => 'walk-knight-a-' + i));
  expect([0, 1, 2].map(i => black.next(i).cue)).toEqual([2, 1, 2].map(i => 'walk-knight-a-' + i));
  expect(black.next(1).gain).toBeCloseTo(10 ** ((4.45285 - 3.8) / 20));
  expect(walkPlan(N, { ...move, to: 9 })!.next(2).cue).toBe('walk-knight-a-2');
  expect(walkPlan(M, { ...move, to: 10 })!.count).toBe(3);
  expect(walkPlan(M, { ...move, swap: true })).toBeUndefined();
});

it('alternates the quiet Settings recordings without playing stale or muted clicks', async () => {
  for (const take of [1, 2, 3, 4] as const) {
    for (const side of ['on', 'off'] as const) {
      const cue = `switch-g-${side}-${take}` as const;
      expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
      await prepareCue(cue);
      await pressSwitch(side === 'on', performance.now());
    }
  }
  await pressSwitch(true, performance.now() - 500);
  setSound(false);
  await pressSwitch(true, performance.now());
  expect(calls.map(c => c.name)).toEqual([1, 2, 3, 4].flatMap(n => ['switch-g-on-' + n, 'switch-g-off-' + n]));
});

it('times each King to the walking film, including the glides and Shadow’s last step', async () => {
  const sounds = new FrameSounds(), move = { from: 4, to: 12, captures: [] };
  for (const king of ['flame', 'frost', 'mud', 'shadow', 'stratus', 'spirit']) {
    for (const cue of walkPlan(K, move, king)!.clips) {
      expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
      await prepareCue(cue);
    }
    expect(sounds.beginWalk(K, move, true, king)).toBe(true);
    sounds.kingStride(0, 225);
    const count = calls.length;
    sounds.kingStride(1 / 13.5, 225);
    expect(calls.length).toBe(count);
    for (let frame = 2; frame <= 14; ++frame) sounds.kingStride(Math.min(1, frame / 13.5), 225);
    expect(sounds.tread('king-' + king)).toBe(true);
  }
  expect(calls.map(c => c.name)).toEqual([1, 2, 3, 4, 1, 4, 5, 8, 2, 6, 7].map(i => 'walk-king-a-' + i));
  expect(calls[8].when - calls[7].when).toBeCloseTo(2.5 / 60);
  expect(sounds.beginWalk(K, { ...move, captures: [12] }, true, 'frost')).toBe(false);
  expect(sounds.beginWalk(K, move, false, 'mud')).toBe(false);
  sounds.stop();
});

it('keeps the Beast’s two landings distinct from the Paladin’s five steps', async () => {
  const sounds = new FrameSounds(), move = { from: 10, to: 28, captures: [] };
  for (const code of [L, S]) {
    for (const cue of takes(walkOf(code)!)) {
      expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
      await prepareCue(cue);
    }
  }
  expect(sounds.beginWalk(S, move, true)).toBe(true);
  sounds.tread('beast', 3);
  expect(calls.map(c => c.name)).toEqual(['walk-beast-a-3', 'walk-beast-a-4']);
  expect(walkPlan(S, move)!.next(0).gain).toBeCloseTo(10 ** ((6.629048 - 4.2) / 20));
  expect(sounds.beginWalk(piece(L, 1), move, true)).toBe(true);
  sounds.tread('paladin', 5);
  expect(calls.slice(2).map(c => c.name)).toEqual([2, 3, 4, 1, 2].map(i => 'walk-paladin-a-' + i));
  sounds.stop();
});

it('uses C for a walking Rook and replaces it with the separate run when that gait starts', async () => {
  const sounds = new FrameSounds(), move = { from: 0, to: 16, captures: [] };
  for (const cue of [...takes(walkOf(R)!), 'run-step-1', 'run-step-2', 'run-step-3', 'run-step-4'] as const) {
    expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
    await prepareCue(cue);
  }
  expect(sounds.beginWalk(R, move, true)).toBe(true);
  sounds.beginRun();
  expect(sounds.tread('rook')).toBe(false);
  expect(sounds.footfall()).toBe(true);
  expect(sounds.beginWalk(R, move, true)).toBe(true);
  sounds.tread('rook', 5);
  expect(calls.map(c => c.name)).toEqual(['run-step-1', ...[4, 1, 2, 3, 4].map(i => 'walk-rook-c-' + i)]);
  expect(walkPlan(R, move)!.next(4).gain).toBeCloseTo(10 ** (8.647578 / 20));
  sounds.stop();
});

it('plays Queen B on each heel contact, reversing the pan for Black', async () => {
  const sounds = new FrameSounds();
  for (const cue of takes(walkOf(Q)!)) {
    expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
    await prepareCue(cue);
  }
  for (const side of [0, 1] as const) {
    const move = { from: 0, to: side ? 18 : 9, captures: [] };
    expect(sounds.beginWalk(piece(Q, side), move, true)).toBe(true);
    const walk = walkPlan(piece(Q, side), move)!;
    expect(walk.next(0).pan).toBeCloseTo(side ? .23 : -.13);
    expect(walk.next(walk.count - 1).gain).toBeCloseTo(10 ** (3.249273 / 20));
    sounds.tread('queen', 8);
  }
  expect(calls.map(c => c.name)).toEqual([4, 1, 2, 2, 3, 4, 1, 2].map(i => 'walk-queen-b-' + i));
  sounds.stop();
});

it('keeps each card pickup with its own swoosh and edge, one edge only and none after skipping', async () => {
  const cards = new CardSounds();
  for (const take of [1, 2, 3] as const) {
    for (const phase of ['take', 'flight', 'edge'] as const) {
      const cue = `card-d-${phase}-${take}` as const;
      expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
      await prepareCue(cue);
    }
  }
  cards.lift();
  const first = cards.flight(false);
  expect(calls.map(c => c.name)).toEqual(['card-d-take-1', 'card-d-flight-1']);
  first.fold(); first.fold();
  cards.lift();
  const skipped = cards.flight(false);
  skipped.cancel(); skipped.fold();
  cards.flight(true).fold();
  expect(calls.slice(2).map(c => c.name)).toEqual(['card-d-edge-1', 'card-d-take-2', 'card-d-flight-2', 'card-d-flight-3', 'card-d-edge-3']);
  setSound(false);
  cards.lift(); cards.flight(false).fold();
  expect(calls).toHaveLength(7);
  expect(stop).toHaveBeenCalled();
});

it('rolls the clock pawn once, fades on an early release, and seats only a changed value', async () => {
  const sound = new ClockSounds();
  for (const cue of ['clock-c-lift-1', 'clock-c-lift-2', 'clock-c-lift-3', 'clock-c-cross-2', 'clock-c-seat-1', 'clock-c-seat-2', 'clock-c-seat-3'] as const) {
    expect(readFileSync('public/audio/board/' + cue + '.wav').toString('ascii', 0, 4)).toBe('RIFF');
    await prepareCue(cue);
  }
  sound.slide(.01); sound.release(false);
  expect(calls).toHaveLength(0);
  sound.slide(.3); sound.slide(.5); sound.release(true);
  expect(stop).toHaveBeenCalledWith(2.012);
  sound.slide(1.2); sound.slide(1.7); sound.release(true);
  sound.slide(.5); sound.release(false);
  expect(calls.map(c => c.name)).toEqual(['clock-c-lift-1', 'clock-c-seat-1', 'clock-c-lift-2', 'clock-c-cross-2', 'clock-c-seat-2', 'clock-c-lift-3']);
  sound.release(true);
  expect(calls.at(-1)?.name).toBe('clock-c-seat-3');
});
