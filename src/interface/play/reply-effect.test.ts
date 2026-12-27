import { expect, it } from 'vitest';
import { Game } from '../../game';
import { Q } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import type { ReleasedCardId } from '../../content/cards';
import { hasPowerReply, replyEffect } from './reply-effect';

const examples = {
  CrashLanding: ['Nf5-f3!CL', 'Crash Landing: the Knight landed between your pieces on f3.'],
  GiftRing: ['!GR:d5', 'Gift Ring gave you the Pawn on d5. The pieces in ice cannot move this turn.'],
  Freeze: ['!F:a1', 'Freeze: your Rook on a1 cannot move this turn.'],
  IceWall: ['!W:d5', 'Ice Wall: you cannot capture the Pawn on d5 now.'],
  Strike: ['Nf5-g5!', 'Strike: the Knight moved like a Queen to g5.'],
  Haste: ['d5-d4!H', 'Haste: the Pawn moved to d4.'],
  Flight: ['d5~a5', 'Flight: the Pawn flew from d5 to a5.'],
  Sacrifice: ['!S:d5=Q', 'Sacrifice: the Queen returned in place of a pawn on d5.'],
  March: ['d5-d3!M', 'March: a pawn moved 2 squares to d3.'],
  Leap: ['Rd7-d4!L', 'Leap: the Rook jumped a pawn to d4.'],
  Salvation: ['Q@a8!R', 'Salvation brought back the Queen on a8.'],
  MirrorB: ['Nf5xe4!N!Z', 'Mirror as Burn captured your Queen on e4.'],
  Firewall: ['!P', 'Firewall: you cannot capture this turn.'],
  EarthQuake: ['!Q:e1', 'Earthquake pushed 1 piece away from e1.'],
  Burn: ['Nf5xe4!N', 'Burn captured your Queen on e4.'],
  FireStarter: ['Nf5xf1!T', 'Fire Starter captured your Bishop on f1.'],
  Control: ['Rd7-e8!O', 'Control: the Rook moved like a Bishop to e8.'],
  Rally: ['d5-d4!J', 'Rally moved the Pawn to d4.'],
  MorphP: ['!IP:d5=N', 'Morph: the pawn on d5 became a Knight.'],
  Mimic: ['Nf5-g6!X', 'Mimic: the Knight moved like a Bishop to g6.'],
  Vault: ['Rd7-d4!V', 'Hop: the Rook jumped a pawn to d4.'],
  Curse: ['!C:a1-b1', 'Curse moved your Rook from a1 to b1.'],
  SkyLift: ['!K:f5<>d7', 'Lift swapped the Knight on f5 with the Rook on d7.'],
} satisfies Record<ReleasedCardId, [string, string]>;

function turn(id: ReleasedCardId, moves: string[]) {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null], hands: [[], id === 'MirrorB' ? [id, 'Burn'] : [id]] });
  const lost = Array(32).fill(0);
  lost[16 + Q] = 1;
  game.load({ ...game.context.fromFen('2b3k1/3r1ppp/8/3p1n2/4Q3/8/6PP/R4B1K b - - 0 1'), lost });
  expect(game.playLan(moves)).toBe(moves.length);
  return game;
}

it.each(Object.keys(examples) as ReleasedCardId[])('describes a legal %s move', id => {
  const [lan, line] = examples[id], game = turn(id, [lan]);
  expect(replyEffect(game.context, game.history)).toBe(line);
  expect(hasPowerReply(game.history, 0)).toBe(true);
  expect(hasPowerReply(game.history, 1)).toBe(false);
});

it('reports a gift recaptured before handing over the turn', () => {
  const game = turn('GiftRing', ['!GR:d5', 'Rd7xd5']);
  expect(replyEffect(game.context, game.history)).toBe('Gift Ring gave you the Pawn on d5. Your rival captured it.');
});

it('uses the real second action and follows a protected piece', () => {
  for (const [id, second, words] of [
    ['IceWall', 'd5-d4', 'Ice Wall: you cannot capture the Pawn on d4 now.'],
    ['Rally', 'g7-g6', 'Rally moved the Pawn to d4 and the Pawn to g6.'],
    ['Haste', 'd4-d3', 'Haste: the Pawn moved to d4, then to d3.'],
  ] as const) {
    const game = turn(id, [examples[id][0], second]);
    expect(replyEffect(game.context, game.history)).toBe(words);
  }
  const game = turn('Burn', ['g7-g6']);
  expect(replyEffect(game.context, game.history)).toBe('');
});

it('identifies the blocker and the captured piece from the earlier board', () => {
  const game = new Game('RNBQKBNR', { hands: [[], ['Vault']] });
  game.load(game.context.fromFen('6k1/5ppp/8/b7/8/2p5/5PPP/4Q1K1 b - - 0 1'));
  expect(game.playLan(['Ba5xe1!V'])).toBe(1);
  expect(replyEffect(game.context, game.history)).toBe('Hop: the Bishop jumped a pawn and captured your Queen on e1.');
});

it('describes a spent king power even without a hand', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }], hands: [[], []] });
  game.load(game.context.fromFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1'));
  expect(game.playLan(['!F:a1', 'h7-h6'])).toBe(2);
  expect(replyEffect(game.context, game.history)).toBe('Freeze: your Rook on a1 cannot move this turn.');
});
