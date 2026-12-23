import { expect, it } from 'vitest';
import { NAMES, parseSq, typeOf } from '../../../rules/engine';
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
  expect(play('Sc8xb7')).toMatchObject({ kind: 'miss', line: expect.stringContaining('step') });
  expect(game.history).toHaveLength(0);
  expect(play('Sc8-b8')).toEqual({ kind: 'reply' });
  expect(round.cursor).toBe(parseSq('b8'));
  expect(game.history.map(m => m.lan)).toEqual(['Sc8-b8', 'Ka7-a6']);
  const after = game.pos.board.slice();
  expect(play('Sb8xb7xb6xc5')).toMatchObject({ kind: 'miss', line: expect.stringContaining('too far') });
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

it('shows a legal King escape or the forced Knight rescue for every wrong turn, with no added history', () => {
  const round = new SealRound(2), { game, seal } = round;
  let escapes = 0, rescues = 0;
  for (const turn of [0, 2]) {
    if (turn) expect(game.playLan(seal.turns.slice(0, turn))).toBe(turn);
    const from = game.pos;
    for (const option of game.legal) {
      const lan = game.context.toLan(from, option);
      if (lan === seal.turns[turn]) continue;
      expect(game.playLan([lan])).toBe(1);
      const before = game.pos, replies = game.legal;
      const verdict = judgeSeal(round);
      if (verdict.kind !== 'miss' || !verdict.escape) throw new Error('No answer to ' + lan);
      const { first, answer } = verdict.escape;
      expect(first.pos).toBe(from);
      expect(answer.before).toBe(before);
      expect(replies).toContainEqual(answer.move);
      expect(answer.after.turn).toBe(from.turn);
      // The sentence stands beside this answer. It names the piece that captures, and calls only a King's step an escape.
      const actor = NAMES[typeOf(before.board[answer.move.from])], taken = answer.move.captures.map(sq => NAMES[typeOf(before.board[sq])]);
      if (taken.length) expect(verdict.line.toLowerCase()).toContain(`the ${actor} captures your ${taken[0]}.`);
      else expect(verdict.line).not.toMatch(/captures/);
      if (/escape/.test(verdict.line)) expect([actor, taken]).toEqual(['king', []]);
      // Two rows on a phone 320 pixels wide, like the longest line for an escape.
      expect(verdict.line.length).toBeLessThanOrEqual(62);
      const reply = game.context.toLan(before, answer.move);
      if (lan === 'Sc8xb7') {
        expect(replies).toHaveLength(1);
        expect(reply).toBe('Nc5xb7');
        rescues++;
      } else {
        expect(reply).toMatch(/^Ka[67]-/);
        escapes++;
      }
      expect(game.history).toHaveLength(turn);
      expect(game.pos).toBe(from);
      expect(round.solved).toBe(false);
    }
  }
  expect({ escapes, rescues }).toEqual({ escapes: 15, rescues: 1 });
});

it('checks each of the first two positions against the shared solution after commit', () => {
  for (const [index, miss] of ['Ad5*f7', 'Sd4xe5'].entries()) {
    const round = new SealRound(index);
    expect(round.game.playLan([miss])).toBe(1);
    expect(judgeSeal(round)).toMatchObject({ kind: 'miss', escape: undefined });
    expect(round.game.history).toHaveLength(0);
    expect(round.game.playLan([...round.seal.turns])).toBe(1);
    expect(judgeSeal(round).kind).toBe('solved');
  }
});
