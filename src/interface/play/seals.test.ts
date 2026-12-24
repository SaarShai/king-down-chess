import { describe, expect, it } from 'vitest';
import { parseSq, sqName } from '../../rules/engine';
import { SealRound } from './seals';

const play = (s: SealRound, line: string) => line.split(' ').map(sq => s.tap(parseSq(sq)));

describe('Three Seals at home', () => {
  it('contains every legal Archer destination and no invented shots', () => {
    const s = new SealRound(0);
    expect(s.squares.length).toBe(20);
    expect(play(s, 'd5 d6')).toEqual(['select', 'refuse']);
    expect(s.targets.map(sqName)).toContain('d7');
    expect(s.targets.every(sq => s.squares.includes(sq))).toBe(true);
    expect(s.finish()).toBe('blocked');
    expect(play(s, 'f7')).toEqual(['shot']);
    expect(s.finish()).toBe('miss');
    expect(s.game.history).toHaveLength(0);
    play(s, 'd5 d7');
    s.undo();
    expect(s.turn.length).toBe(0);
    expect(s.finish()).toBe('blocked');
    play(s, 'd7');
    expect(s.finish()).toBe('solved');
    expect(s.game.history[0].lan).toBe('Ad5*d7');
    expect(s.finish()).toBe('blocked');
  });
  it('says truly how the Beast gives checkmate: the Bishop only protects it', () => {
    const round = new SealRound(1);
    play(round, 'd4 e5 f6 g7');
    expect(round.finish()).toBe('solved');
    expect(round.seal.reward).toBe('Three captures in one turn. Checkmate: your Bishop protects the Beast.');
    const { context, pos } = round.game, alone = { ...pos, board: pos.board.slice() };
    expect(context.status(pos)).toBe('checkmate');
    alone.board[parseSq('a1')] = 0;
    expect(context.inCheck(alone)).toBe(true);
    expect(context.status(alone)).toBe('playing');
  });
  it('counts progress against the stated goal without advising a stop during checkmate', () => {
    const round = new SealRound(1);
    play(round, 'd4 e5 f6');
    expect(round.moreToCapture).toBe(true);
    expect(round.instruction).toContain('2 of 3 captured');
    expect(round.turn.canFinish).toBe(true);
    play(round, 'g7');
    expect(round.moreToCapture).toBe(false);
    expect(round.instruction).toContain('End your turn');
    round.undo();
    expect(round.moreToCapture).toBe(true);
    expect(round.finish()).toBe('miss');
    const mate = new SealRound(2);
    play(mate, 'c8 b8');
    mate.finish();
    play(mate, 'b8 b7 b6');
    expect(mate.turn.canFinish).toBe(true);
    expect(mate.targets.length).toBeGreaterThan(0);
    expect(mate.moreToCapture).toBe(false);
    expect(mate.instruction).not.toContain('of 3');
  });
  it('accepts sequential captures, one step of undo and a direct end square', () => {
    for (const line of ['d4 e5 f6 g7', 'd4 g7']) {
      const s = new SealRound(1);
      play(s, 'd4 e5');
      expect(s.finish()).toBe('miss');
      play(s, line);
      expect(s.turn.length).toBe(3);
      s.undo();
      expect(s.turn.length).toBe(2);
      play(s, 'g7');
      expect(s.finish()).toBe('solved');
      expect(s.game.status).toBe('checkmate');
    }
  });
  it('plays Black from below, keeps the reply on retry and rewards stopping after two', () => {
    const s = new SealRound(2);
    expect(s.instruction).toBe('You play Black here. Checkmate in two turns.');
    expect(sqName(s.squares[0])).toBe('h1');
    play(s, 'c8 b8');
    expect(s.finish()).toBe('reply');
    expect(s.game.history[1].lan).toBe('Ka7-a6');
    play(s, 'b8 b7 b6 c5');
    expect(s.finish()).toBe('miss');
    expect(s.game.history).toHaveLength(2);
    play(s, 'b8 b7 b6');
    expect(s.finish()).toBe('solved');
    expect(s.game.status).toBe('checkmate');
  });
});
