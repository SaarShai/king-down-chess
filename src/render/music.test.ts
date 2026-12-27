import { readFileSync, statSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { Band, Fader } from './music-band';
import { Library } from './music-library';
import { answerAt, landScore, scores, grid, lineAfter, loopStart, setting, type Score } from './music-score';
import { Music } from './music';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// Keep timing tests independent of the selected number of instruments, filters and answer clips.
const quartet: Score = {
  bpm: 105, beats: 4, bars: 16, rate: 24000, guard: .25,
  parts: ['a', 'b', 'c', 'd'].map((file, i) => ({
    file, lufs: -20, mix: [i === 0 ? -32 : null, i === 1 ? -30 : null, i === 2 ? -28 : null, i === 3 ? -26 : null],
  })),
};

it('keeps each simultaneous mix below the phone limits and records the source of every file', () => {
  const ledger = readFileSync('docs/sounds/LICENSES.md', 'utf8');
  let bytes = 0, decoded = 0;
  for (const score of Object.values(scores)) {
    for (const clip of score.parts) {
      expect(ledger).toContain('`' + clip.file + '.mp3`');
      bytes += statSync('public/audio/music/' + clip.file + '.mp3').size;
      decoded += (Math.ceil((grid(score).loop + score.guard * 2) * score.rate) + 2304) * 2 * 4;
    }
    if (score.answers) {
      const { file, slot, chords, events, bars } = score.answers;
      expect(ledger).toContain('`' + file + '.mp3`');
      bytes += statSync('public/audio/music/' + file + '.mp3').size;
      decoded += ((slot * chords * Object.keys(events).length + score.guard * 2) * score.rate + 2304) * 4;
      expect(bars).toHaveLength(score.bars);
      expect(Math.max(...bars)).toBeLessThan(chords);
    }
  }
  expect(bytes).toBeLessThan(3_500_000);
  expect(decoded).toBeLessThan(60_000_000);
});

it('uses the same bar across the seam and handles both trimmed and padded MPEG frames', () => {
  const s = quartet, { loop, beat, bar } = grid(s);
  expect(beat * s.beats).toBeCloseTo(bar);
  expect(lineAfter(0, bar, loop - .6)).toBeCloseTo(loop);
  expect(lineAfter(0, bar, loop + .02)).toBeCloseTo(loop + bar);
  const base = Math.round(s.rate * (loop + s.guard * 2));
  expect(loopStart(s, base + 1)).toBeCloseTo(s.guard);
  expect(loopStart(s, base + 1358)).toBeCloseTo(s.guard + 576 / s.rate);
});

function audioHarness(score = quartet) {
  const params: { value: number; cancelScheduledValues: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn> }[] = [];
  function param() {
    const p = { value: 1, cancelScheduledValues: vi.fn(), linearRampToValueAtTime: vi.fn(), setValueAtTime: vi.fn() };
    params.push(p);
    return p;
  }
  const node = () => ({ connect: (to: unknown) => to, disconnect: vi.fn() });
  const source = () => ({ ...node(), start: vi.fn(), stop: vi.fn(), loopStart: 0, loopEnd: 0, loop: false });
  const sources: ReturnType<typeof source>[] = [];
  const clock = {
    currentTime: 0, state: 'running', sampleRate: 48000, destination: node(),
    createBufferSource() { const s = source(); sources.push(s); return s; },
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: '', Q: { value: 0 }, frequency: param() }),
  };
  const ctx = clock as unknown as AudioContext;
  const audio = { length: Math.round((grid(score).loop + score.guard * 2) * score.rate) } as AudioBuffer;
  const buffers = new Map(score.parts.map(p => [p.file, audio]));
  return { ctx, clock, buffers, params, sources, score, audio, param };
}

it('keeps all parts on one clock, even when a new turn arrives during a two-bar fade', () => {
  const { ctx, clock, buffers, sources, params, score } = audioHarness();
  const b = new Band(ctx, ctx.destination, 'match', score, buffers, 1, 0, 'calm');
  expect(sources).toHaveLength(4);
  for (const s of sources) {
    expect(s.start).toHaveBeenCalledWith(1, score.guard);
    expect(s.loopEnd - s.loopStart).toBeCloseTo(grid(score).loop);
    expect(s.loop).toBe(true);
  }
  clock.currentTime = 1.3;
  b.mix('battle', 2);
  const { bar } = grid(score);
  expect(params[1].linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 1 + bar * 3);
  clock.currentTime = 1 + bar * 1.2;
  b.mix('last');
  expect(params[1].linearRampToValueAtTime.mock.calls.at(-2)![0]).toBeCloseTo(params[1].value / 2);
  expect(params[4].linearRampToValueAtTime.mock.calls.at(-1)![1]).toBeCloseTo(1 + bar * 3);
  expect(sources).toHaveLength(4);
  for (const s of sources) { expect(s.start).toHaveBeenCalledOnce(); expect(s.stop).not.toHaveBeenCalled(); }
  b.stop(.08);
  for (const s of sources) expect(s.stop).toHaveBeenCalledWith(clock.currentTime + .08);
});

it('can change one instrumental track with a filter and add a single answer on the next beat', () => {
  const { ctx, clock, buffers, sources, params, audio } = audioHarness();
  const score: Score = { bpm: 120, beats: 3, bars: 8, rate: 24000, guard: .25,
    parts: [{ file: 'strings', lufs: -20, mix: [{ level: -32, lowpass: 1200 }, -30, { level: -25, lowpass: 8500 }, -23] }],
    answers: { file: 'phrase', slot: 2, chords: 2, bars: [0, 1, 0, 1, 0, 1, 0, 1], events: {
      capture: { row: 0, lufs: -20, level: -26 }, loss: { row: 1, lufs: -20, level: -26 }, check: { row: 2, lufs: -20, level: -26 }, power: { row: 3, lufs: -20, level: -26 } } } };
  buffers.set('strings', audio);
  buffers.set('phrase', audio);
  expect(setting(score.parts[0], 'calm', 48000).cutoff).toBe(1200);
  const b = new Band(ctx, ctx.destination, 'match', score, buffers, 2, 0, 'calm');
  clock.currentTime = 2.2;
  b.mix('battle');
  expect(params[2].linearRampToValueAtTime).toHaveBeenLastCalledWith(8500, 6.5);
  b.answer('power'); b.answer('power');
  expect(sources).toHaveLength(2);
  expect(sources[1].start).toHaveBeenCalledWith(2.5, expect.closeTo(.25 + 3 * 2 * 2, 1), 2); // the fourth event, first chord
  expect(sources[1].loop).toBe(false);
});

it('replaces a change scheduled for the same bar without restarting its earlier slope', () => {
  const p = audioHarness().param();
  const f = new Fader(p as unknown as AudioParam, 1);
  f.fade(.5, 1, 4);
  f.fade(1, 3, 2);
  f.fade(0, 3, 2);
  expect(p.cancelScheduledValues).toHaveBeenLastCalledWith(3);
  expect(p.linearRampToValueAtTime.mock.calls.slice(-2)).toEqual([[.75, 3], [0, 5]]);
});

it('decodes in series, skips a cancelled download and refuses an oversized track', async () => {
  let pending!: AbortSignal;
  const load = vi.fn().mockImplementationOnce((_url, { signal }) => {
    pending = signal;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('stopped'))));
  }).mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  vi.stubGlobal('fetch', load);
  vi.stubGlobal('OfflineAudioContext', class {
    decodeAudioData = async () => ({ length: 8_000_000, sampleRate: 24000, numberOfChannels: 2, duration: 120 });
  });
  const library = new Library();
  const work = library.prepare(scores.match);
  library.cancel();
  expect(pending.aborted).toBe(true);
  await expect(work).resolves.toBe(false);
  await expect(library.prepare(scores.match)).rejects.toThrow('Invalid music buffer');
  expect(load).toHaveBeenCalledTimes(2);
  expect(library.buffers.size).toBe(0);
});

it('ends the first offline cache update quietly if the page hides between files', async () => {
  const load = vi.fn().mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
    .mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('hidden')));
    }));
  vi.stubGlobal('fetch', load);
  vi.stubGlobal('OfflineAudioContext', class {
    decodeAudioData = async () => ({ length: 2_016_000, sampleRate: 24000, numberOfChannels: 2, duration: 84 });
  });
  const library = new Library();
  await library.prepare({ ...quartet, parts: quartet.parts.slice(0, 1) });
  const update = library.keep();
  library.cancel();
  await expect(update).resolves.toBeUndefined();
  expect(load).toHaveBeenCalledTimes(2);
});

it('rests after 45 seconds, leaves all stems running, and yields to a match ending', async () => {
  vi.useFakeTimers();
  const { ctx, clock, sources, buffers, score } = audioHarness(scores.match);
  const log: { cue: string; volume: number }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  vi.spyOn(Library.prototype, 'prepare').mockImplementation(async function (this: Library) {
    for (const [name, buffer] of buffers) this.buffers.set(name, buffer);
    return true;
  });
  const music = new Music(ctx);
  const board = { rules: { pseudoMoves: () => [] }, position: { board: new Uint8Array(64).fill(1) }, check: true };
  music.open(board); music.play('match');
  await vi.advanceTimersByTimeAsync(0);
  expect(log[0].cue).toBe('match-battle');
  clock.currentTime = 42;
  await vi.advanceTimersByTimeAsync(44_900);
  expect(log).toHaveLength(1);
  clock.currentTime = 45;
  await vi.advanceTimersByTimeAsync(100);
  expect(log[1]).toMatchObject({ cue: 'mix-calm', volume: 2 });
  music.turn(board, { captures: 1, cast: false });
  expect(log[2].cue).toBe('mix-battle');
  expect(sources.filter(s => s.loop)).toHaveLength(score.parts.length);
  music.stop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(log.map(e => e.cue)).toEqual(['match-battle', 'mix-calm', 'mix-battle', 'stop']);
  for (const s of sources) expect(s.stop).toHaveBeenCalledOnce();
  music.dispose();
});

it('answers in the chord of the bar, and holds a slow answer back from the last beat', () => {
  const s = scores.match, { beat, bar, loop } = grid(s), set = s.answers!, size = Math.round((set.slot * 20 + .5) * s.rate);
  const chord = (at: ReturnType<typeof answerAt>, row: number) => (at.offset - s.guard) / set.slot - row * set.chords;
  const third = answerAt(s, 'capture', 10, 10 + 3 * bar + .1, size); // bar 4 is B flat minor
  expect(third.at).toBeCloseTo(10 + 3 * bar + beat);
  expect(chord(third, 0)).toBeCloseTo(4);
  expect(answerAt(s, 'capture', 10, 10 + 2.5 * beat, size).at).toBeCloseTo(10 + 3 * beat);
  expect(answerAt(s, 'loss', 10, 10 + 2.5 * beat, size).at).toBeCloseTo(10 + 4 * beat);
  expect(chord(answerAt(s, 'check', 10, 10 + loop + 9 * bar + .1, size), 2)).toBeCloseTo(2); // round the loop, bar 10 is D flat
});

it('answers once a bar, and a check takes the place of an answer that has not started', () => {
  const { ctx, clock, buffers, sources } = audioHarness(scores.match);
  buffers.set('answers', { length: 1_164_000, duration: 48.5 } as AudioBuffer);
  const b = new Band(ctx, ctx.destination, 'match', scores.match, buffers, 0, 0, 'calm'), { bar, beat } = b.clock;
  const phrases = () => sources.filter(s => !s.loop).map(s => (s.start.mock.calls[0] as number[])[0]);
  clock.currentTime = .1;
  b.answer('capture');
  clock.currentTime = .2;
  b.answer('check');
  expect(phrases()).toHaveLength(2);
  expect(sources.filter(s => !s.loop)[0].stop).toHaveBeenCalledOnce();
  b.answer('loss');
  expect(phrases()).toHaveLength(2);
  clock.currentTime = beat + bar - .1; // the first phrase has not reported its end yet
  b.answer('loss');
  expect(phrases()[2]).toBeCloseTo(beat + bar);
});

it('uses one short ending and cancels both playing and late audio', async () => {
  const { ctx, sources, audio } = audioHarness();
  const music = new Music(ctx);
  ctx.decodeAudioData = vi.fn(async () => audio);
  const fetchClip = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }));
  vi.stubGlobal('fetch', fetchClip);
  for (const result of ['win', 'loss', 'draw'] as const) {
    const file = 'end-' + (result === 'loss' ? 'lose' : result) + '.mp3';
    expect(statSync('public/audio/music/' + file).size).toBeLessThan(170000);
    expect(readFileSync('docs/sounds/LICENSES.md', 'utf8')).toContain(file);
    await music.finish(result);
    expect(fetchClip).toHaveBeenLastCalledWith('/audio/music/' + file, expect.anything());
    expect(sources.at(-1)!.start).toHaveBeenCalledOnce();
    music.stop();
    expect(sources.at(-1)!.stop).toHaveBeenCalledOnce();
  }
  const pending = music.finish('draw');
  music.stop();
  await pending;
  expect(sources).toHaveLength(3);
  music.dispose();
});

it('selects only a recorded land and keeps the same pressure levels and bar lengths', () => {
  const ledger = readFileSync('docs/sounds/LICENSES.md', 'utf8');
  for (const name of ['earth', 'frost', 'flame', 'sky', 'spirit', 'shadow']) {
    const score = landScore(name)!;
    expect(grid(score)).toEqual(grid(scores.match));
    expect(score.parts.map(p => p.mix)).toEqual(scores.match.parts.map(p => p.mix));
    for (const part of score.parts) {
      expect(part.file.startsWith(name + '-')).toBe(true);
      expect(statSync('public/audio/music/' + part.file + '.mp3').size).toBeLessThan(750000);
      expect(ledger).toContain(part.file + '.mp3');
    }
  }
  expect(landScore('mud')).toEqual(landScore('earth'));
  expect(landScore('stratus')).toEqual(landScore('sky'));
  for (const name of ['', 'unknown', 'constructor']) expect(landScore(name)).toBeUndefined();
});

it('keeps the original four parts playing until a committed turn and a complete replacement', async () => {
  vi.useFakeTimers();
  const { ctx, audio, sources } = audioHarness(scores.match);
  let arrive!: () => void;
  const late = new Promise<void>(resolve => { arrive = resolve; });
  const loads = vi.spyOn(Library.prototype, 'prepare').mockImplementation(async function (this: Library, score: Score) {
    if (score.parts[0].file.startsWith('earth-')) await late;
    for (const part of score.parts) this.buffers.set(part.file, audio);
    return true;
  });
  const music = new Music(ctx);
  const board = { rules: { pseudoMoves: () => [] }, position: { board: new Uint8Array(64).fill(1) }, check: true };
  music.open(board); music.play('match');
  await vi.advanceTimersByTimeAsync(0);
  expect(loads).toHaveBeenCalledOnce();
  music.turn(board, { captures: 0, cast: false }, 'earth');
  expect(loads.mock.calls[1][0].parts[0].file).toBe('earth-calm');
  expect(sources).toHaveLength(4);
  for (const old of sources) expect(old.stop).not.toHaveBeenCalled();
  arrive();
  await vi.advanceTimersByTimeAsync(0);
  expect(sources).toHaveLength(8);
  music.dispose();
});
