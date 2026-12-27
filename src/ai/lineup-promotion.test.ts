import { afterEach, expect, it } from 'vitest';
import { Game } from '../game';
import { A, LETTERS, Q, S, setRules } from '../rules/engine';
import { matchPromotions } from '../rules/readings';
import { gameBotOptions } from './bot-policy';
import { probeApply, probeLegalAfter, searchLegal, searchOwned } from './search';

afterEach(() => setRules());

it.each([
  ['1nkn4/Pppp4/8/8/8/8/8/7K w - - 0 1', 'MKGOLQAS', A],
  ['8/Pkp5/1N6/1K6/8/8/8/8 w - - 0 1', 'NGKRRALS', S],
  ['7k/P7/8/8/8/8/8/K7 w - - 0 1', 'MKGOLQAS', Q],
] as const)('search sees every promotion and picks the tactical win or the Queen on %s', (fen, backRank, best) => {
  const game = new Game(backRank, matchPromotions({ backRank }, 'lineup'));
  const { context } = game;
  game.load(context.fromFen(fen));
  setRules(game.rules);
  const moves = searchLegal(game.pos).filter(m => m.promo && m.to === 56);
  expect(moves.map(m => LETTERS[m.promo!]).join('')).toBe([...new Set(backRank.replace('K', ''))].join(''));
  for (const move of moves) {
    const next = context.makeMove(game.pos, move);
    expect(probeApply(game.pos, move)).toEqual({ after: context.positionKey(next), back: context.positionKey(game.pos) });
    const lans = (list: typeof moves) => list.map(m => context.toLan(next, m)).sort();
    expect(lans(probeLegalAfter(game.pos, move))).toEqual(lans(context.legalMoves(next)));
    if (best !== Q && move.promo === best) expect(context.status(next)).toBe('checkmate');
  }
  const plan = gameBotOptions(game, 'casual');
  const result = searchOwned(game.identity, game.rules, game.pos, { ...plan, timeMs: undefined, maxDepth: 2 });
  expect(result.move?.promo).toBe(best);
});
