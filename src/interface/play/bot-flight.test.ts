import { expect, it } from 'vitest';
import { gameBotOptions as levelOptions, legalBotMove } from '../../ai/bot-policy';
import { useBrowserNet } from '../../ai/browser-net';
import { captureEvalState, setEvalParams } from '../../ai/eval';
import { powerHoldState, search, searchOwned } from '../../ai/search';
import { Game } from '../../game';
import { POWERS_BALANCED, setRules, type Rules } from '../../rules/rules';
import { gameBotOptions } from './bot-match';
import { beginBot, botOf, keepBot } from './bot-switch';
import { gameBotOptions as pageOptions } from './tempers-on';

const SKY: Rules['kings'] = [{ king: 'Stratus', power: 'Flight' }, { king: 'Frost', power: 'IceWall' }];
const start = (kings: Rules['kings'] = SKY, back = 'KGABASRR') => {
  const game = new Game(back, { ...POWERS_BALANCED, kings });
  beginBot(game, false);
  return game;
};
/** The same board on another turn. */
const on = (turn: number, kings = SKY) => {
  const game = start(kings);
  game.load({ ...game.pos, move: turn, ply: 2 * (turn - 1) });
  beginBot(game, false);
  return game;
};
const before = ['easy', 'lineup', 'finish', 'thaw', 'spirit', 'styles', 'lastking'];

it('Fierce wants more for Flight, early and late', () => {
  const price = (turn: number) => gameBotOptions(on(turn), 'club').flightHold;
  expect([1, 20, 80].map(price)).toEqual([160, 160, 160]);
  expect(botOf(start())).toContain('flight');
});

it('plans for it on both seats, also while he hunts a king', () => {
  const black = start([SKY[1], SKY[0]]);
  black.play(black.legal[0]);
  expect(gameBotOptions(black, 'club').flightHold).toBe(160);
  const far = start();
  far.load(far.context.fromFen('6k1/5ppp/8/8/8/8/5PPP/RR4K1 w - - 0 30'));
  beginBot(far, false);
  expect(gameBotOptions(far, 'club')).toMatchObject({ finish: true, flightHold: 160 });
});

it('changes nothing for the other levels, the bosses, other powers, cards and earlier saves', () => {
  const boss = { archetype: 'border-patrol', salt: 'test' } as const, game = start();
  for (const skill of ['beginner', 'casual'] as const) expect(gameBotOptions(game, skill).flightHold).toBeUndefined();
  expect(gameBotOptions(game, 'club', undefined, boss)).toEqual(levelOptions(game, 'club', undefined, boss));
  expect(gameBotOptions(start([{ king: 'Stratus', power: 'Sacrifice' }, SKY[1]]), 'club').flightHold).toBeUndefined();
  const cards = new Game('KGABASRR', { kings: [null, null], hands: [['Flight', 'Burn', 'Vault', 'SkyLift'], ['Flight', 'Burn', 'Vault', 'SkyLift']] } as Partial<Rules>);
  beginBot(cards, false);
  expect(gameBotOptions(cards, 'club').flightHold).toBeUndefined();
  const { flightHold: _price, ...rest } = gameBotOptions(game, 'club');
  keepBot(game, before);
  expect(gameBotOptions(game, 'club')).toEqual(rest);
});

it('keeps the first Flight that he used to spend at once, and leaves the prices as they were', () => {
  const kept = captureEvalState();
  useBrowserNet();
  type Search = (game: Game, plan: Parameters<typeof search>[1]) => ReturnType<typeof search>;
  /** The search of the worker, which the page uses, and the one of a page without a worker. */
  const ways: Search[] = [(game, plan) => { setRules(game.rules); return search(game.pos, plan); }, (game, plan) => searchOwned({}, game.rules, game.pos, plan)];
  /** Depth 4 without a clock: the same on every machine. */
  const pick = (find: Search, saved?: string[]) => {
    const game = start();
    if (saved) keepBot(game, saved);
    const { timeMs: _clock, ...plan } = pageOptions(game, 'club');
    return legalBotMove(game, find(game, { ...plan, maxDepth: 4 }).move)!.power;
  };
  try {
    const prices = powerHoldState();
    for (const find of ways) {
      expect(pick(find, before)).toBe('flight');
      expect(pick(find)).toBeUndefined();
      expect(powerHoldState()).toEqual(prices);
    }
  } finally { setEvalParams(kept); setRules(); }
}, 60_000);
