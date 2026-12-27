import { expect, it, vi } from 'vitest';
vi.mock('../motion', () => ({ calm: () => true, ms: () => 0, token: () => '' }));
import { MATE_BOUND } from '../../../ai/feel';
import { searchOwned } from '../../../ai/search';
import { TEXEL_K_SIG } from '../../../ai/what-if-coach';
import { Game } from '../../../game';
import { parseSq, type Color } from '../../../rules/engine';
import { DEFAULT_RULES, type Rules } from '../../../rules/rules';
import { costlyTurn } from './index';
import { choose, describe as say, findMoment, LOSS, matchUntil, ruleFor, SLOPE, WIN, winChance, type Grade, type Think } from './moment';

const PLAIN: Partial<Rules> = { ...DEFAULT_RULES, kings: [null, null], hands: [[], []] };
function match(fen: string, lans: string) {
  const game = new Game('RNBQKBNR', PLAIN);
  game.load(game.context.fromFen(fen));
  for (const lan of lans.split(' ').filter(Boolean)) if (!game.playLan([lan])) throw new Error(`${lan} is not legal`);
  return game;
}
const real = (game: Game): Think => { const owner = {}; return async (pos, opts) => searchOwned(owner, game.rules, pos, opts); };
const row = (step: number, best: number, played: number): Grade => ({ step, start: step, best, played, move: null, drop: Math.max(0, winChance(best) - winChance(played)) });
/** The Queen walks into the Archer's shot on move 3. */
const QUEEN = () => match('5rk1/5ppp/3a4/8/8/8/5PPP/R2Q2K1 w - - 0 1', 'h2-h3 h7-h6 g2-g3 g7-g6 Qd1-d4 Ad6*d4 g3-g4 Kg8-g7');

it('uses the win chance of the coach', () => {
  expect(SLOPE).toBe(TEXEL_K_SIG);
  expect([winChance(0), winChance(MATE_BOUND), winChance(-MATE_BOUND)]).toEqual([.5, 1, 0]);
});

it('finds the turn that lost the Queen, with a true sentence and a picture mark on her square', async () => {
  const game = QUEEN(), found = await findMoment(game, 0, 'loss', real(game));
  expect(found).toMatchObject({ step: 4, start: 4, text: 'Your move here cost you the Queen.', square: parseSq('d1') });
  expect(found!.text).not.toContain('d4'); // the better step stays unnamed
}, 20_000);

it('looks only at the turns of the player, and gives the search the match before each turn', async () => {
  const game = QUEEN(), asked: number[] = [];
  await findMoment(game, 0, 'loss', async (pos, opts) => {
    const at = opts.history!.length; asked.push(at);
    // The last question is about the stronger step: does the rival still win the Queen after it?
    if (pos !== game.positionAfter(at)) expect([at, pos.turn]).toEqual([5, 1]);
    expect(opts.historyIds).toHaveLength(at);
    return searchOwned({}, game.rules, pos, opts);
  });
  expect(asked[0]).toBe(0);
  expect(asked.slice(0, -1).filter((at, i) => at % 2 && asked[i - 1] !== at - 1)).toEqual([]); // the rival's position only right after the player's step
}, 20_000);

it('is silent with no sure turn: a small cost, a lost position, two turns that cost about the same, a cut search', async () => {
  expect(choose([row(4, 60, -20)], [], LOSS)).toBeNull();
  expect(choose([row(4, -400, -900)], [], LOSS)).toBeNull();
  expect(choose([row(4, 100, -400), row(10, 90, -390)], [], LOSS)).toBeNull();
  expect(choose([row(4, 100, -400)], [row(10, 100, -390)], LOSS)).toBeNull();
  expect(choose([row(4, 100, -400), row(10, 0, -80)], [], LOSS)?.step).toBe(4);
  const game = QUEEN(), think = real(game);
  expect(await findMoment(game, 0, 'loss', async (pos, opts) => ({ ...await think(pos, opts), incomplete: true }))).toBeNull();
});

it('stops when the card has gone, and never looks at a draw', async () => {
  const game = QUEEN(), think = vi.fn(real(game));
  expect(await findMoment(game, 0, 'loss', think, () => false)).toBeNull();
  expect(await findMoment(game, 0, 'draw', think)).toBeNull();
  expect(think).not.toHaveBeenCalled();
});

it('calls a won match nearly lost only when little was left, and has no rule for powers and cards yet', () => {
  expect(choose([row(4, 600, 0)], [], WIN)).toBeNull();
  expect(choose([row(4, 200, -400)], [], WIN)?.step).toBe(4);
  const powers = { rules: { kings: [{}, null], hands: [[], []] } } as unknown as Game;
  expect([ruleFor(powers, 'loss'), ruleFor(QUEEN(), 'draw'), ruleFor(QUEEN(), 'loss')]).toEqual([null, null, LOSS]);
});

it('says each kind of turn as a fact, and names no better step', () => {
  const game = QUEEN(), at = { step: 4, start: 4 };
  expect(say(game, 0, 'win', { ...at, best: 300, played: -400 }).text).toBe('You nearly lost it here.');
  expect(say(game, 0, 'loss', { ...at, best: MATE_BOUND + 900, played: 0 })).toEqual({ text: 'You had a sure checkmate here.', square: parseSq('g8') });
  expect(say(game, 0, 'loss', { ...at, best: 0, played: -MATE_BOUND - 900 })).toEqual({ text: 'You could still stop checkmate here.', square: parseSq('g1') });
  expect(say(game, 0, 'loss', { step: 2, start: 2, best: 0, played: -300 })).toMatchObject({ text: 'After this move you lost the Queen.', square: parseSq('d1') });
  expect(say(game, 0, 'loss', { step: 0, start: 0, best: 0, played: -300 }).text).toBe('The match turned here.');
});

it('does not blame a step for a piece that the stronger step loses too', async () => {
  // The Knight forks King and Queen: each King step loses the Queen, but only one of them captures the Rook.
  const game = match('7k/6pp/8/8/3n3R/4r3/3K2PP/Q7 b - - 0 1', 'Nd4-b3 Kd2-c2 Nb3xa1 Kc2-b2 Na1-b3');
  expect(say(game, 0, 'loss', { step: 1, start: 1, best: 0, played: -300 }).text).toBe('Your move here cost you the Queen.');
  const found = await findMoment(game, 0, 'loss', real(game), () => true, { ...LOSS, drop: 0, best: 0, lead: 0 });
  expect(found?.step).toBe(1);
  expect(found?.text).toBe('The match turned here.');
});

it('does not call a traded Queen a loss', () => {
  const game = match('3qk3/8/8/8/8/8/3R4/3QK3 w - - 0 1', 'Ke1-f1 Qd8xd2 Qd1xd2 Ke8-e7');
  expect(say(game, 0 as Color, 'loss', { step: 0, start: 0, best: 0, played: -300 }).text).toBe('The match turned here.');
});

it('starts again from the exact turn, with its record, and leaves the finished match as it was', () => {
  const game = QUEEN(), before = JSON.stringify([game.history.map(h => h.lan), game.pos.board]), again = matchUntil(game, 4)!;
  expect(again.history.map(h => h.lan)).toEqual(['h2-h3', 'h7-h6', 'g2-g3', 'g7-g6']);
  expect(again.pos.board).toEqual(game.positionAfter(4).board);
  again.playLan(['Qd1-d2']);
  expect(JSON.stringify([game.history.map(h => h.lan), game.pos.board])).toBe(before);
  expect(matchUntil(game, 0)!.pos.board).toEqual(game.positionAfter(0).board);
});

it('gives the page the stop of the played turn and the match before it, and looks once for each match', async () => {
  const game = QUEEN(), find = vi.fn(async () => findMoment(game, 0, 'loss', real(game)));
  const turn = await costlyTurn(game, 0, () => true, { find });
  expect(turn).toEqual({ stop: 5, line: 'Your move here cost you the Queen.', moves: ['h2-h3', 'h7-h6', 'g2-g3', 'g7-g6'] });
  expect(await costlyTurn(game, 0, () => true, { find })).toBe(turn);
  expect(find).toHaveBeenCalledTimes(1);
  // A search that its page left looks again when the page comes back.
  const other = QUEEN(), none = vi.fn(async () => null);
  expect(await costlyTurn(other, 0, () => false, { find: none })).toBeNull(); await Promise.resolve();
  expect(await costlyTurn(other, 0, () => true, { find: none })).toBeNull();
  expect(none).toHaveBeenCalledTimes(2);
}, 30_000);

it('keeps the original promotion choices when playing again from a turning point', () => {
  for (const promotionSet of ['standard', 'lineup:ALOGKMSR:ALOGKMSR'] as const) {
    const game = new Game('ALOGKMSR', { promotionSet });
    const moves = ['a2-a4', 'b7-b5', 'a4xb5', 'a7-a6', 'b5xa6', 'c7-c6', 'a6-a7', 'd7-d6'];
    const promotion = promotionSet === 'standard' ? 'a7xb8=Q' : 'a7xb8=O';
    expect(game.playLan([...moves, promotion])).toBe(moves.length + 1);
    const retry = matchUntil(game, moves.length)!;
    expect(retry.rules.promotionSet).toBe(promotionSet);
    expect(retry.playLan([promotion])).toBe(1);
    expect(retry.pos).toEqual(game.pos);
  }
});
