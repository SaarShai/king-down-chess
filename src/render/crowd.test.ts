import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import type { DramaEvents, PieceName } from '../interface/play/drama';
import { getSharedAudioContext, resetSharedAudioContextForTest } from './audio-context';
import { reaction, reset, turn, end, stop } from './crowd';
import { playEndingCue } from './sfx';

vi.mock('./sfx-endings', async original => ({
  ...await original<typeof import('./sfx-endings')>(), renderWarmEnding: vi.fn(),
}));

const move = (yours: boolean, ...pieces: PieceName[]) => ({
  yours, captured: pieces.map((piece, square) => ({ piece, square, side: (yours ? 1 : 0) as 0 | 1 })),
  cast: null as DramaEvents['moveCommitted']['cast'], mate: false,
});

it('hears what happened from either seat without anticipating the next move', () => {
  expect(reaction([], true, 3)).toBeNull();
  expect(reaction([move(true)], false, 6)).toBeNull();
  expect(reaction([move(true, 'pawn')], false, 3)).toEqual({ voice: 'murmur', strong: false });
  expect(reaction([move(false, 'bishop')], false, 3)).toEqual({ voice: 'ooh', strong: false });
  expect(reaction([move(true, 'pawn')], true, 3)).toEqual({ voice: 'breath', strong: false });
  expect(reaction([{ ...move(false, 'rook'), mate: true }], true, 8)).toBeNull();
});

it('spaces ordinary moments by three turns but keeps high-value losses, powers and double captures', () => {
  expect(reaction([move(false, 'pawn')], false, 2)).toBeNull();
  expect(reaction([move(true)], true, 1)).toBeNull();
  for (const piece of ['rook', 'queen', 'beast', 'guard', 'archer', 'paladin', 'ogre', 'maester'] as const) {
    expect(reaction([move(false, piece)], true, 1)).toEqual({ voice: 'ooh', strong: true });
  }
  expect(reaction([move(true, 'pawn', 'pawn')], false, 1)?.voice).toBe('whoa');
  expect(reaction([move(false, 'pawn'), move(false, 'knight')], false, 1)?.voice).toBe('whoa');
  for (const kind of ['power', 'card'] as const)
    expect(reaction([{ ...move(false), cast: { kind, name: 'Freeze', via: null } }], false, 1)?.voice).toBe('whoa');
});

it('has three licensed takes of every voice and keeps the sounds small', () => {
  const names = readdirSync('public/audio/crowd').filter(name => name.endsWith('.mp3')).sort();
  const sources = readFileSync('docs/sounds/LICENSES.md', 'utf8');
  expect(names).toEqual(['breath', 'cheer', 'claps', 'hush', 'murmur', 'ooh', 'sigh', 'whoa'].flatMap(voice =>
    [...'abc'].map(size => `${voice}-${size}.mp3`)));
  for (const name of names) expect(sources).toContain('`' + name + '`');
  expect(names.reduce((bytes, name) => bytes + readFileSync('public/audio/crowd/' + name).length, 0)).toBeLessThan(300_000);
});

afterEach(() => { reset(); resetSharedAudioContextForTest(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function listen() {
  const log: { cue: string; file: string; volume: number }[] = [];
  vi.useFakeTimers();
  vi.stubGlobal('__kdAudioLog', log);
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  const start = vi.fn(), cut = vi.fn();
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    destination = {};
    decodeAudioData = async () => ({});
    createBufferSource = () => ({ playbackRate: {}, connect: (to: unknown) => to, start, stop: cut });
    createGain = () => ({ gain: {}, connect() {}, disconnect() {} });
  });
  getSharedAudioContext();
  return { log, cut };
}

it('delays the crowd, avoids repeats and cancels queued and playing audio on mute or leave', async () => {
  const { log, cut } = listen();
  turn([move(false, 'queen')], false);
  await vi.advanceTimersByTimeAsync(115);
  expect(log).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(80);
  turn([move(false, 'rook')], false);
  await vi.advanceTimersByTimeAsync(180);
  expect(log.map(x => x.cue)).toEqual(['ooh', 'ooh']);
  expect(log[0].file).not.toBe(log[1].file);
  turn([move(false, 'rook')], false);
  stop();
  await vi.advanceTimersByTimeAsync(800);
  expect(cut).toHaveBeenCalledTimes(2);
  expect(log).toHaveLength(2);
});

it('hushes only after mate, then greets the result once', async () => {
  const { log } = listen();
  end('win', true);
  await vi.advanceTimersByTimeAsync(400);
  expect(log.map(x => x.cue)).toEqual(['hush']);
  await vi.advanceTimersByTimeAsync(750);
  expect(log.map(x => x.cue)).toEqual(['hush']);
  playEndingCue('mateImpact');
  await vi.advanceTimersByTimeAsync(250);
  end('loss', false);
  await vi.advanceTimersByTimeAsync(300);
  end('draw', false);
  await vi.advanceTimersByTimeAsync(300);
  expect(log.map(x => x.cue)).toEqual(['hush', 'mateImpact', 'cheer', 'sigh', 'claps']);
});

it('still reacts once if the final blow was skipped, and never after leaving a match', async () => {
  const { log } = listen();
  end('loss', true);
  await vi.advanceTimersByTimeAsync(3200);
  expect(log.map(x => x.cue)).toEqual(['hush', 'sigh']);
  end('win', true);
  reset();
  await vi.advanceTimersByTimeAsync(3600);
  expect(log.map(x => x.cue)).toEqual(['hush', 'sigh']);
});
