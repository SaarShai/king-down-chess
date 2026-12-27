import { expect, it } from 'vitest';
import { gameBotOptions as original } from '../../ai/bot-policy';
import { searchOwned } from '../../ai/search';
import { Game } from '../../game';
import { POWERS_BALANCED } from '../../rules/rules';
import { gameBotOptions } from './bot-match';
import { beginBot, keepBot } from './bot-switch';

const attack = '5r1k/6pp/4n3/8/6Q1/8/1B6/6K1';
const danger = 'r5k1/8/8/8/8/8/1r6/7K';
function at(board: string, turn: number, card = false) {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED,
    kings: card ? [null, null] : [{ king: 'Frost', power: 'Freeze' }, null],
    hands: card ? [['Freeze'], ['Freeze']] : [[], []] });
  game.load(game.context.fromFen(`${board} w - - 0 ${turn}`));
  beginBot(game, false);
  return game;
}
function pick(game: Game, skill: 'casual' | 'club', budget?: number) {
  const plan = gameBotOptions(game, skill);
  return searchOwned({}, game.rules, game.pos, { ...plan, timeMs: undefined, maxDepth: 2, nodeBudget: budget });
}

for (const skill of ['casual', 'club'] as const) {
  it(`${skill} saves a winning Freeze until turn four and leaves earlier saves alone`, () => {
    for (const card of [false, true]) {
      for (const turn of [1, 2, 3]) {
        const game = at(attack, turn, card);
        expect(pick(game, skill).move?.power).not.toBe('freeze');
        expect(gameBotOptions(game, 'beginner')).toEqual(original(game, 'beginner'));
        keepBot(game, ['easy']);
        expect(gameBotOptions(game, skill)).toEqual(original(game, skill));
        expect(pick(game, skill).move?.power).toBe('freeze');
      }
      expect(pick(at(attack, 4, card), skill).move?.power).toBe('freeze');
    }
  });
  it(`${skill} can still freeze the Rook when every other move allows mate`, () => {
    const game = at(danger, 3);
    const moves = game.legal.filter(m => m.power !== 'freeze');
    expect(moves).toHaveLength(1);
    const after = game.context.makeMove(game.pos, moves[0]);
    expect(game.context.legalMoves(after).some(reply =>
      game.context.status(game.context.makeMove(after, reply)) === 'checkmate')).toBe(true);
    expect(game.context.toLan(game.pos, pick(game, skill).move!)).toBe('!F:a8');
  });
}

it('keeps the mate check inside a tiny search budget', () => {
  const result = pick(at(attack, 2), 'club', 1);
  expect(result.charged).toBeLessThanOrEqual(1);
  expect(result.move?.power).not.toBe('freeze');
});

it('counts a free mark and its follow-up as one turn when Black has Freeze', () => {
  const game = new Game('BNGKASMB', { ...POWERS_BALANCED,
    kings: [{ king: 'Frost', power: 'IceWall' }, { king: 'Frost', power: 'Freeze' }] });
  const moves = ['!W:b1', 'Nb1-c3', 'Nb8-c6', 'f2-f3', 'f7-f5', 'Nc3-a4'];
  expect(game.playLan(moves)).toBe(moves.length);
  beginBot(game, false);
  expect(game.legal.some(m => game.context.toLan(game.pos, m) === '!F:a4')).toBe(true);
  for (const skill of ['casual', 'club'] as const) {
    expect(gameBotOptions(game, skill).saveFreeze).toBe(true);
    expect(pick(game, skill).move?.power).not.toBe('freeze');
  }
});

it('checks the follow-up after other cards and only spends Freeze if it can save the king', () => {
  const hand = ['Freeze', 'Firewall', 'Sacrifice', 'SkyLift'] as const;
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null], hands: [[...hand], [...hand]] });
  game.load(game.context.fromFen(`${danger} w - - 0 3`));
  beginBot(game, false);
  expect(game.legal.some(m => m.power === 'firewall')).toBe(true);
  expect(game.context.toLan(game.pos, pick(game, 'casual').move!)).toBe('!F:a8');
  const doomed = at('r5k1/2r5/8/8/8/8/1r6/7K', 3);
  expect(pick(doomed, 'casual').move?.power).not.toBe('freeze');
});
