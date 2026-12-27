import { expect, it } from 'vitest';
import { GameService } from './service';
import type { Game, PostgresMatchStore } from './store';
import { DEFAULT_OPTIONS } from './setup';
import type { CreateOptions } from './protocol';
import { readerLevel, sharedPromotion } from './readers';
import { ONLINE_PROMOTION } from '../rules/readings';

it('requires a single positive reader declaration and caps it at the level understood here', () => {
  for (const query of ['', 'reads=', 'reads=0', 'reads=1.5', 'reads=1&reads=2', 'reads=01', 'reads=-1'])
    expect(readerLevel(new URLSearchParams(query))).toBe(0);
  expect(readerLevel(new URLSearchParams('reads=2'))).toBe(1);
  expect(sharedPromotion('standard', 1)).toBeUndefined();
  expect(sharedPromotion(undefined, 1)).toBeUndefined();
});

it('pins the common reading before an immediate start or a delayed setup, even after reloading the invitation', async () => {
  expect(ONLINE_PROMOTION).toBe('lineup');
  const service = new GameService({} as PostgresMatchStore, 'local') as unknown as {
    newGame(actor: string, options: CreateOptions, reads?: number): Promise<Game>;
    prepareEntry(game: Game, reads: number): Promise<Game>;
  };
  for (const creator of [0, 1]) {
    const game = await service.newGame('a', { kind: 'friend', options: { ...DEFAULT_OPTIONS, arrangement: false } }, creator);
    for (const joining of [0, 1]) {
      const next = await service.prepareEntry({ ...game, setup: JSON.parse(JSON.stringify(game.setup)) }, joining);
      expect(next.rules?.promotionSet).toBe(creator && joining ? `lineup:${game.draw}:${game.draw}` : 'standard');
    }
  }
  const pending = await service.newGame('a', { kind: 'friend', options: DEFAULT_OPTIONS }, 1);
  expect((await service.prepareEntry(pending, 0)).setup.offer).toBeUndefined();
  expect((await service.prepareEntry(pending, 1)).setup.offer).toBe('lineup');
}, 20_000);
