import { describe, expect, it } from 'vitest';
import { S, typeOf } from '../../rules/engine';
import { Game } from '../../game';
import { DraftTurn } from '../play/turn';
import { CLIPS } from './clips';
import { compile, tagOf, type Clip } from './script';

const byId = (id: string) => CLIPS.find(c => c.id === id)!;

describe.each(CLIPS.map(c => [c.id, c] as const))('lesson clip %s', (_id, clip) => {
  it('takes 5 to 10 seconds, and its data is small', () => {
    expect(clip.ms).toBeGreaterThanOrEqual(5000);
    expect(clip.ms).toBeLessThanOrEqual(10_000);
    expect(JSON.stringify(clip).length).toBeLessThan(6 * 1024);
  });

  // The same taps, given to the turn code of the match, must stage the same moves.
  it('plays in the match with the same taps', () => {
    const script = compile(clip), game = new Game('RNBQKBNR', script.rules.rules); game.load(script.start);
    let turn = new DraftTurn(game), selected: number | null = null, beast = -1;
    const played: string[] = [], key = (m: { from: number; to: number; power?: string; captures: readonly number[] }) => `${m.from}-${m.to}-${m.power ?? ''}-${m.captures.join('.')}`;
    for (const beat of clip.beats) {
      if (beat[1] === 'foe') {
        if (game.pos.turn === script.start.turn) turn.commit().forEach(m => m.pass || played.push(key(m)));
        const move = game.legal.find(m => game.context.toLan(game.pos, m) === beat[2]); expect(move, beat[2]).toBeDefined();
        game.play(move!); played.push(key(move!)); turn = new DraftTurn(game); selected = null; continue;
      }
      const tap = script.taps.find(t => t.at === beat[0])!, square = tap.square;
      if (tap.spot === 'end') { expect(turn.canFinish).toBe(true); continue; }
      if (square === undefined) { turn.arm(tagOf(tap.spot === 'power' ? clip.kings![0]!.power : tap.spot as never)); selected = null; continue; }
      const direct = turn.armed ? turn.options(square).filter(m => m.from === m.to && !m.captures.length) : [];
      if (direct.length) { expect(direct).toHaveLength(1); turn.stage(direct[0]); continue; }
      if (turn.chain) { turn.bite(beast, square); continue; }
      const there = selected === null ? [] : turn.at(selected, square);
      if (!there.length) { expect(turn.options(square).length, `nothing to do on ${tap.spot}`).toBeGreaterThan(0); selected = square; continue; }
      if (typeOf(turn.now.board[selected!]) === S && there[0].captures.length) turn.bite(beast = selected!, square);
      else { expect(there, `the game asks which move on ${tap.spot}`).toHaveLength(1); turn.stage(there[0]); }
      selected = null;
    }
    if (turn.length) { expect(turn.canFinish).toBe(true); turn.commit().forEach(m => m.pass || played.push(key(m))); }
    const shown = script.plays.filter((p, i) => !(p.bite && script.plays[i + 1]?.bite)).map(p => key(p.move)); // a chain is one move
    expect(played).toEqual(shown);
  });
});

describe('a clip cannot teach a false move', () => {
  const broken = (id: string, change: Partial<Clip>) => () => compile({ ...byId(id), ...change });
  it('stops at a capture that the rules do not allow', () => {
    expect(broken('archer', { beats: [[1000, 'd2'], [2300, 'd3']] })).toThrow('does nothing');
  });
  it('stops when the shield is not what saves the figure', () => {
    expect(broken('icewall', { beats: [[1200, 'power'], [2200, 'e3'], [3500, 'end'], [4300, 'foe', 'Qb3-d3', 'f2']] })).toThrow('without the shield either');
    expect(broken('icewall', { beats: [[1200, 'f2'], [2200, 'f4'], [3500, 'end'], [4300, 'foe', 'Qb3-d3', 'e3']] })).toThrow('nothing stops it');
  });
  it('stops at a square where the game asks: capture or push', () => {
    expect(broken('ogre', { fen: '7k/8/8/8/8/2P5/2Or4/7K w - - 0 1' })).toThrow('the game asks which');
  });
});
