import { expect, it } from 'vitest';
import { createDraft, DEFAULT_OPTIONS, startOf } from '../new-game';
import { powersIntro } from './draft';

it('meets the Black seat king in the result offer without rewriting the next game', () => {
  const king = { king: 'Spirit', power: 'HolyLight' } as const;
  const next = createDraft({ setup: 'pieces', sideChoice: 'dark', level: 'casual', options: { ...DEFAULT_OPTIONS, king } });
  const both = powersIntro(next), game = startOf(both);
  expect(both).toMatchObject({ player: 0, setup: 'both', back: next.back, level: 'casual' });
  expect(game.rules.kings).toEqual([king, { king: 'Shadow', power: 'Darkness' }]);
  expect(game.rules.hands[0]).toHaveLength(4);
  expect(game.rules.hands[1]).toEqual(game.rules.hands[0]);
  expect(next.player).toBe(1);
  expect(next.options.opponentKing).toBeUndefined();
  expect(next.game.rules.kings).toEqual([null, null]);
});
