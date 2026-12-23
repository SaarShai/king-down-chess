import { chainPath } from './trail';
import { expect, it } from 'vitest';
import { parseSq } from '../../../rules/engine';
import { drama, onDrama } from '../drama';
import { SealRound } from '../seals';
import { chainTally } from './tally';

it('counts the actual bites, including undo and replay, without awarding a seal for staging', () => {
  const round = new SealRound(1), tally = chainTally();
  const stop = [onDrama('moveStaged', tally.stage), onDrama('undo', tally.undo)];
  try {
    drama.start(round.game, round.game.pos, 0, 'puzzle', false, false);
    round.tap(parseSq('d4'));
    function bite(from: string, to: string) {
      const old = round.turn.position, move = { from: parseSq(from), to: parseSq(to), captures: [parseSq(to)] };
      round.tap(move.to);
      drama.staged(round.game.context, old, move, round.turn.position);
      return move;
    }
    bite('d4', 'e5');
    const second = bite('e5', 'f6');
    round.undo();
    drama.undone(round.game.context, second, round.turn.position);
    expect(tally.captures.map(v => v.piece)).toEqual(['pawn']);
    bite('e5', 'f6'); bite('f6', 'g7');
    expect(tally.captures.map(v => v.piece)).toEqual(['pawn', 'knight', 'bishop']);
    expect(round.solved).toBe(false);
    expect(round.game.history).toHaveLength(0);
    expect(round.finish()).toBe('solved');
    expect(round.game.status).toBe('checkmate');
  } finally { stop.forEach(f => f()); drama.left(); }
});

it('shows every adjacent capture in order on the chain board and none on the final test', () => {
  const chain = new SealRound(1);
  expect(chainPath(chain)).toEqual(['e5', 'f6', 'g7'].map(parseSq));
  expect(chain.turn.targets(chain.cursor)).toContain(parseSq('e5'));
  expect(chain.turn.targets(chain.cursor)).not.toContain(parseSq('f6'));
  expect(chainPath(new SealRound(2))).toEqual([]);
  expect(chain.game.history).toHaveLength(0);
  expect(chain.turn.length).toBe(0);
});
