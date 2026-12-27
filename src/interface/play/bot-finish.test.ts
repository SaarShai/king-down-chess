import { expect, it } from 'vitest';
import { gameBotOptions as levelOptions, originalBotOptions } from '../../ai/bot-policy';
import { Game } from '../../game';
import { gameBotOptions } from './bot-match';
import { beginBot, botOf, keepBot } from './bot-switch';

function position(rank: string) {
  const game = new Game('RNBQKBNR', { kings: [null, null], hands: [[], []] });
  game.load(game.context.fromFen(`3qk3/r4ppp/8/8/8/8/5PPP/${rank} b - - 0 20`));
  return game;
}

it('Fierce hunts with a clear lead on his usual clock, with no depth cap or style choice', () => {
  const game = position('6K1');
  keepBot(game, ['easy']);
  expect(gameBotOptions(game, 'club')).toEqual(levelOptions(game, 'club'));
  beginBot(game, false);
  expect(botOf(game)).toContain('finish');
  const plan = gameBotOptions(game, 'club', 375);
  expect(plan).toMatchObject({ finish: true, timeMs: 375 });
  expect(plan.maxDepth).toBeUndefined();
  expect(plan.candidates).toBeUndefined();
  expect(gameBotOptions(game, 'club').cardTakes).toBe(true);
});

it('leaves even games, old matches, other levels and bosses alone', () => {
  const even = position('R1Q3K1'), ahead = position('6K1');
  keepBot(even, ['finish']);
  expect(gameBotOptions(even, 'club')).toEqual(levelOptions(even, 'club'));
  const boss = { archetype: 'border-patrol', salt: 'test' } as const;
  for (const list of [[], ['easy'], ['battle'], ['finish']]) {
    keepBot(ahead, list);
    expect(gameBotOptions(ahead, 'club', undefined, boss)).toEqual(levelOptions(ahead, 'club', undefined, boss));
    if (!list.includes('finish')) expect(gameBotOptions(ahead, 'club')).toEqual(levelOptions(ahead, 'club'));
    for (const skill of ['beginner', 'casual', 'strong'] as const) {
      if (!list.includes('battle')) expect(gameBotOptions(ahead, skill)).toEqual(list.length ? levelOptions(ahead, skill) : originalBotOptions(ahead, skill));
    }
  }
});

it('starts hunting at five pawns, for either colour', () => {
  for (const turn of ['w', 'b']) for (const count of [4, 5]) {
    const game = position('6K1');
    const rank = (turn === 'w' ? 'P' : 'p').repeat(count) + (8 - count);
    game.load(game.context.fromFen(`4k3/8/8/8/${rank}/8/8/4K3 ${turn} - - 0 20`));
    keepBot(game, ['finish']);
    expect(!!gameBotOptions(game, 'club').finish).toBe(count === 5);
  }
});
