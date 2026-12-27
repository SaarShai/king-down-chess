import { expect, it } from 'vitest';
import { Game } from '../../game';
import { B, N, Q, R, parseSq as sq, type Move } from '../../rules/engine';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { DraftTurn } from './turn';
import { atZero, kindest } from './time-up';

function setup(fen: string, rules: Partial<Rules> = {}) {
  const game = new Game('RNBQKBNR', rules); game.load(game.context.fromFen(fen)); return { game, draft: new DraftTurn(game) };
}

it('zero with a move on the board ends the turn; with none the match is lost on time', () => {
  const { game, draft } = setup('7k/8/8/8/8/8/P7/K7 w - - 0 1');
  expect(atZero(draft, [])).toBeNull();
  draft.stage(draft.at(sq('a2'), sq('a3'))[0]);
  expect(atZero(draft, [])).toEqual({ do: 'end' });
  draft.undo(); expect(atZero(draft, [])).toBeNull();
  draft.stage(draft.at(sq('a2'), sq('a4'))[0]); draft.commit();
  expect(game.history).toHaveLength(1); expect(game.pos.turn).toBe(1);
});
it('a Beast chain that can stop counts as a move and stops there', () => {
  const { game, draft } = setup('7k/8/5p2/4p3/3S4/8/8/K7 w - - 0 1');
  draft.bite(sq('d4'), sq('e5'));
  expect(draft.targets(sq('d4'))).toContain(sq('f6'));
  expect(atZero(draft, [])).toEqual({ do: 'end' });
  draft.commit(); expect(game.history[0].move.captures).toEqual([sq('e5')]);
});
it('a Beast chain that cannot stop yet goes on to its shortest legal end', () => {
  const { game, draft } = setup('7k/8/8/r7/1p6/S7/8/K7 w - - 0 1');
  draft.bite(sq('a3'), sq('b4')); expect(draft.canFinish).toBe(false);
  expect(atZero(draft, [])).toEqual({ do: 'bite', source: sq('a3'), square: sq('a5') });
  draft.bite(sq('a3'), sq('a5')); expect(atZero(draft, [])).toEqual({ do: 'end' });
  draft.commit(); expect(game.pos.turn).toBe(1); expect(game.history).toHaveLength(1);
});
it('an open promotion becomes a Queen, and then the turn ends', () => {
  const { game, draft } = setup('7k/P7/8/8/8/8/8/K7 w - - 0 1');
  const open = draft.at(sq('a7'), sq('a8')); expect(open.length).toBeGreaterThan(3);
  const step = atZero(draft, [...open].reverse());
  expect(step).toMatchObject({ do: 'stage', move: { promo: Q } });
  draft.stage((step as { move: Move }).move); expect(atZero(draft, [])).toEqual({ do: 'end' });
  draft.commit(); expect(game.pos.board[sq('a8')]).toBe(game.context.fromFen('Q6k/8/8/8/8/8/8/K7 w - - 0 1').board[sq('a8')]);
});
it('an open choice takes the strongest piece, and a capture goes before a push', () => {
  const back = [N, R, B].map(drop => ({ from: 1, to: 1, captures: [], power: 'salvation', drop })) as unknown as Move[];
  expect(kindest(back)!.drop).toBe(R);
  const { draft } = setup('7k/8/8/4p3/3O4/8/8/K7 w - - 0 1');
  const open = draft.at(sq('d4'), sq('e5')); expect(open.some(m => m.shove)).toBe(true);
  for (const order of [open, [...open].reverse()]) expect(kindest(order)!.captures).toEqual([sq('e5')]);
  expect(kindest([])).toBeUndefined();
});
it('the first move of a Haste stands: the turn ends with it, and an open choice for the second move is made first', () => {
  const { game, draft } = setup('7k/7p/8/8/8/8/7P/KN6 w - - 0 1', { ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Haste' }, null] });
  draft.stage(draft.legal.find(m => m.power === 'haste' && m.from === sq('b1'))!);
  expect(draft.open).toBe(true);
  const second = draft.options(draft.now.haste!); expect(second.length).toBeGreaterThan(0);
  expect(atZero(draft, [])).toEqual({ do: 'end' });
  expect(atZero(draft, [second[0]])).toEqual({ do: 'stage', move: second[0] });
  draft.commit(); expect(game.pos.turn).toBe(1); expect(game.history.at(-1)!.move.pass).toBe(true);
});
it('an open promotion becomes a Queen also after the first move of a Haste', () => {
  const { game, draft } = setup('8/7k/P7/8/8/8/8/KN6 w - - 0 1', { ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Haste' }, null] });
  draft.stage(draft.legal.find(m => m.power === 'haste' && m.from === sq('a6') && m.to === sq('a7'))!);
  const step = atZero(draft, draft.at(sq('a7'), sq('a8'))); expect(step).toMatchObject({ do: 'stage', move: { promo: Q } });
  draft.stage((step as { move: Move }).move); expect(atZero(draft, [])).toEqual({ do: 'end' });
  draft.commit(); expect(game.pos.turn).toBe(1);
});

it('uses the most valuable legal lineup member when a Queen is absent', () => {
  const { draft } = setup('7k/P7/8/8/8/8/8/K7 w - - 0 1', { promotionSet: 'lineup:ALOGKMSR:ALOGKMSR' });
  expect(atZero(draft, draft.at(sq('a7'), sq('a8')))).toMatchObject({ do: 'stage', move: { promo: R } });
});

it('a clock expiring after Gift Ring sends the gift and ends the turn without moving another piece', () => {
  const { game, draft } = setup('7k/8/8/3p4/4P3/8/8/4R2K w - - 0 1', { hands: [['GiftRing'], []] });
  draft.arm('giftring');
  draft.stage(draft.at(sq('e4'), sq('e4'))[0]);
  expect(atZero(draft, [])).toEqual({ do: 'end' });
  draft.commit();
  expect(game.history.map(h => h.lan)).toEqual(['!GR:e4', '--']);
  expect(game.pos.turn).toBe(1);
  expect(game.pos.marks?.[0]?.ring).toEqual([sq('d5')]);
});
