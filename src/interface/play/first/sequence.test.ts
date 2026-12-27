import { expect, it } from 'vitest';
import { parseSq } from '../../../rules/engine';
import { SealRound } from '../seals';
import { DraftTurn } from '../turn';
import { afterWin, judgeSeal } from './sequence';
import { sealLine } from './reading';

it('allows two seconds to read the first shot and never takes a checkmate away on a timer', () => {
  expect(afterWin(0, false, false)).toBeGreaterThanOrEqual(2000);
  expect(afterWin(0, false, true)).toBeLessThan(1000);
  expect(afterWin(0, true, true)).toBeUndefined();
  for (const practice of [true, false]) {
    expect(afterWin(1, false, practice)).toBeUndefined();
    expect(afterWin(2, false, practice)).toBeUndefined();
  }
});

it('keeps Black on the solver side and retries the correct turn after an extra capture', () => {
  const round = new SealRound(2), { game } = round;
  const play = (lan: string) => {
    expect(game.playLan([lan])).toBe(1);
    return judgeSeal(round);
  };
  expect(judgeSeal(round)).toEqual({ kind: 'idle' });
  expect(round.cursor).toBe(parseSq('c8'));
  expect(play('Sc8xb7')).toEqual({ kind: 'miss' });
  expect(game.history).toHaveLength(0);
  expect(play('Sc8-b8')).toEqual({ kind: 'reply' });
  expect(round.cursor).toBe(parseSq('b8'));
  expect(game.history.map(m => m.lan)).toEqual(['Sc8-b8', 'Ka7-a6']);
  const after = game.pos.board.slice();
  expect(play('Sb8xb7xb6xc5')).toEqual({ kind: 'miss' });
  expect(game.pos.board).toEqual(after);
  expect(round.cursor).toBe(parseSq('b8'));
  expect(game.pos.turn).toBe(1);
  const turn = new DraftTurn(game);
  turn.bite(round.cursor, parseSq('b7'));
  const prompt = sealLine(round, turn, round.cursor);
  turn.bite(round.cursor, parseSq('b6'));
  expect(sealLine(round, turn, round.cursor)?.[1]).toBe(prompt?.[1]);
  expect(prompt?.[1]).toMatch(/again/i);
  expect(round.solved).toBe(false);
  expect(game.history).toHaveLength(2);
  turn.commit();
  expect(judgeSeal(round)).toEqual({ kind: 'solved' });
  expect(game.status).toBe('checkmate');
  expect(round.solved).toBe(true);
  expect(judgeSeal(round)).toEqual({ kind: 'idle' });
});

it('takes back every wrong turn alone, and gives no reason and no answer of the rival', () => {
  const round = new SealRound(2), { game, seal } = round;
  for (const turn of [0, 2]) {
    if (turn) expect(game.playLan(seal.turns.slice(0, turn))).toBe(turn);
    const from = game.pos;
    for (const option of game.legal) {
      const lan = game.context.toLan(from, option);
      if (lan === seal.turns[turn]) continue;
      expect(game.playLan([lan])).toBe(1);
      expect(judgeSeal(round), lan).toEqual({ kind: 'miss' });
      expect(game.history).toHaveLength(turn);
      expect(game.pos).toBe(from);
      expect(round.solved).toBe(false);
    }
  }
});

it('checks each of the first two positions against the shared solution after commit', () => {
  for (const [index, miss] of ['Ad5*f7', 'Sd4xe5'].entries()) {
    const round = new SealRound(index);
    expect(round.game.playLan([miss])).toBe(1);
    expect(judgeSeal(round)).toEqual({ kind: 'miss' });
    expect(round.game.history).toHaveLength(0);
    expect(round.game.playLan([...round.seal.turns])).toBe(1);
    expect(judgeSeal(round).kind).toBe('solved');
  }
});
