import { expect, it } from 'vitest';
import { gameBotOptions as levelOptions, legalBotMove } from '../../ai/bot-policy';
import { useBrowserNet } from '../../ai/browser-net';
import { captureEvalState, setEvalParams } from '../../ai/eval';
import { searchOwned } from '../../ai/search';
import { Game } from '../../game';
import { gameBotOptions } from './bot-match';
import { beginBot, botOf, keepBot } from './bot-switch';
import { gameBotOptions as pageOptions } from './tempers-on';

const at = (fen: string) => {
  const game = new Game('RNBQKBNR', { kings: [null, null], hands: [[], []] });
  game.load(game.context.fromFen(fen));
  beginBot(game, false);
  return game;
};
/** A Rook is worth less than the lead from which the hunt starts today. */
const ROOK = '8/8/8/3k4/8/8/8/R3K3 w - - 0 60';
const before = ['easy', 'lineup', 'finish', 'thaw', 'spirit', 'styles'];

it('Focused hunts a king who stands alone, on the limits of the hunt he has', () => {
  for (const fen of [ROOK, '8/8/8/3k4/8/8/8/S3K3 w - - 0 60', '8/8/8/3k4/8/8/8/M3K3 w - - 0 60', '8/8/3gk3/8/8/8/8/R3K3 w - - 0 60', 'r3k3/8/8/8/3K4/8/8/8 b - - 0 60']) {
    const game = at(fen);
    expect(botOf(game)).toContain('lastking');
    const plan = gameBotOptions(game, 'casual');
    expect(plan).toMatchObject({ finish: true, maxDepth: 6, timeMs: 800 });
    expect(plan.candidates).toBeUndefined();
  }
});

it('changes nothing while the rival has a man that can hurt him, or his own men cannot mate alone', () => {
  for (const fen of ['8/8/8/3k4/3p4/8/8/R3K3 w - - 0 60', '8/8/8/3kn3/8/8/8/R3K3 w - - 0 60', '8/8/8/3k4/8/8/P7/4K3 w - - 0 60', '8/8/8/3k4/8/8/8/G3K3 w - - 0 60', '8/8/8/3k4/8/8/8/R3K3 b - - 0 60',
    // One Knight, one Bishop or Paladins cannot mate alone, so the pawn must promote.
    '8/8/8/3k4/8/8/P7/N3K3 w - - 0 60', '8/8/3gk3/8/8/8/P7/B3K3 w - - 0 60', '8/8/8/3k4/8/8/8/L3K3 w - - 0 60'])
    for (const skill of ['casual', 'club'] as const) {
      const game = at(fen), today = gameBotOptions(game, skill);
      expect(today.finish).toBeUndefined();
      keepBot(game, before);
      expect(gameBotOptions(game, skill)).toEqual(today);
    }
});

it('leaves Friendly, Fierce, the bosses and every match that began before it as they were', () => {
  const game = at(ROOK), boss = { archetype: 'border-patrol', salt: 'test' } as const;
  for (const skill of ['casual', 'club'] as const) expect(gameBotOptions(game, skill, undefined, boss)).toEqual(levelOptions(game, skill, undefined, boss));
  const others = ['beginner', 'club'] as const, plans = others.map(skill => gameBotOptions(game, skill));
  for (const plan of plans) expect(plan.finish).toBeUndefined();
  keepBot(game, before);
  expect(others.map(skill => gameBotOptions(game, skill))).toEqual(plans);
  expect(gameBotOptions(game, 'casual').finish).toBeUndefined();
});

it('changes nothing from the lead on which both hunt today', () => {
  for (const skill of ['casual', 'club'] as const) {
    const game = at('8/8/8/3k4/8/8/8/RR2K3 w - - 0 60'), now = gameBotOptions(game, skill);
    expect(now.finish).toBe(true);
    keepBot(game, before);
    expect(gameBotOptions(game, skill)).toEqual(now);
  }
});

it('Focused mates a lone king well inside fifty moves, and did not before', () => {
  const kept = captureEvalState();
  useBrowserNet();
  /** Both sides are Focused. Depth 5 without a clock: shallower than the page, and the same on every machine. */
  const end = (fen: string, on?: string[]) => {
    const game = at(fen), owners = [{}, {}];
    if (on) keepBot(game, on);
    while (game.status === 'playing' && game.history.length < 80) {
      const { timeMs: _clock, ...plan } = pageOptions(game, 'casual');
      game.play(legalBotMove(game, searchOwned(owners[game.pos.turn], game.rules, game.pos, { ...plan, maxDepth: plan.finish ? 5 : plan.maxDepth }).move)!);
    }
    return game.status;
  };
  try {
    expect(end(ROOK, before)).toBe('playing');
    expect(end(ROOK)).toBe('checkmate');
    expect(end('r3k3/8/8/8/3K4/8/8/8 b - - 0 60')).toBe('checkmate');
  } finally { setEvalParams(kept); }
}, 60_000);
