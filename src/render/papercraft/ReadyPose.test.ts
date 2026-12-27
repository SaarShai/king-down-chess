import { describe, expect, it } from 'vitest';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { readyLibrary, readyTrack } from './ReadyPose';

function clip(character: string, id: string, army = 'white'): RuntimeBank {
  return {
    character, army, id, kind: id.includes('attack') ? 'attack' : 'idle',
    durationMs: 1600, contactMs: 430, facing: 'S', from: 'S', to: 'S',
    canvasSize: [400, 400], pivot: [200, 360], registrationHeightPx: 280, bodyHeightPx: 280,
    frames: Array.from({ length: 161 }, (_, i) => ({ url: id + '/' + i, timeMs: i * 10 })),
  };
}

describe('a single selection gesture', () => {
  it.each(['white', 'black'])('draws, lifts and holds the %s bow at a constant foot position', army => {
    const track = readyTrack([clip('archer', army + '-attack-W', army)]);
    const draw = track.slice(-4).map(step => step.bank);
    expect(draw.map(b => b.frames[0].url)).toEqual(['nock', 'taut', 'crest', 'taut'].map(
      name => '/ui/papercraft/' + name + '-' + army[0] + '.webp'));
    for (const frame of draw) {
      expect(frame.pivot).toEqual([156, 217]);
      expect(frame.registrationHeightPx).toBe(190);
      expect(frame.planted).toHaveLength(2);
    }
    expect(track.every(step => !step.loop && step.bank.kind === 'still')).toBe(true);
    expect(track.reduce((ms, step) => ms + step.durationMs, 0)).toBeLessThan(450);
  });

  it('stops before the first hit and never holds an attack or a missing frame', () => {
    const sword = clip('king-frost', 'attack-SE');
    sword.contactMs = 80;
    const steps = readyTrack([sword]);
    expect(steps.map(s => s.bank.frames[0].url)).toEqual(['attack-SE/3', 'attack-SE/5']);
    expect(steps.every(s => s.bank.kind === 'still')).toBe(true);
    expect(readyTrack([{ ...sword, frames: [] }])).toEqual([]);
    expect(readyTrack([])).toEqual([]);
  });

  it('keeps separate poses by character and army and drops an interrupted selection', async () => {
    const select = readyLibrary(), control = new AbortController();
    for (const [name, clipId] of [['queen', 'idle-rose-spin'], ['bishop', 'book'], ['rook', 'idle-slam']]) {
      const steps = await select(name, 'white', [clip(name, clipId)], control.signal);
      expect(steps.at(-1)?.bank.id).toBe('ready-' + clipId);
      expect(await select(name, 'white', [], control.signal)).toBe(steps);
      const black = await select(name, 'black', [clip(name, clipId, 'black')], control.signal);
      expect(black.at(-1)?.bank.army).toBe('black');
    }
    control.abort();
    expect(await select('queen', 'white', [], control.signal)).toEqual([]);
  });
});
