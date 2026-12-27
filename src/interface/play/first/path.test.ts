import { expect, it } from 'vitest';
import { Game } from '../../../game';
import { DraftTurn } from '../turn';
import { snapshot } from '../saved';
import { BATTLES, FIRST_BATTLE, battleGame } from './battle';
import { BATTLE_CROWN_FROM, battleAgain, crownTurn, endsOpening, isBattle, levelIn, playOpens } from './path';

it('leads a new player through two exercises to the battle, and leaves a returning player alone', () => {
  expect([0, 1, 2, undefined].map(exercise => playOpens(true, exercise))).toEqual([0, 1, 'battle', 'battle']);
  expect([0, 1, 2, undefined].map(exercise => playOpens(false, exercise))).toEqual(['match', 'match', 'match', 'match']);
  expect([0, 1, 2].map(endsOpening)).toEqual([false, true, true]);
});

it('finds a battle in a save by its start, also after moves', () => {
  for (const battle of BATTLES) {
    const game = battleGame(battle);
    expect(isBattle(snapshot(new DraftTurn(game)))).toBe(true);
    game.play(game.legal[0]);
    expect(isBattle(snapshot(new DraftTurn(game)))).toBe(true);
  }
  expect(isBattle(snapshot(new DraftTurn(new Game('RNBQKBNR'))))).toBe(false);
  expect(isBattle(null)).toBe(false);
});

it('plays a battle at Friendly and any other match at the player’s level', () => {
  expect(levelIn(battleGame(), 'club')).toBe('casual');
  expect(levelIn(new Game('RNBQKBNR'), 'club')).toBe('club');
});

it('gives the same battle until it is won, then the next one, and starts again after the last', () => {
  expect(battleAgain(FIRST_BATTLE, false)).toBe(FIRST_BATTLE);
  expect(BATTLES.map(battle => battleAgain(battle, true).id)).toEqual([BATTLES[1].id, BATTLES[2].id, BATTLES[0].id]);
});

it('holds the crown back in a battle until his turn 14', () => {
  expect(crownTurn(FIRST_BATTLE, BATTLE_CROWN_FROM - 1)).toBeNull();
  expect(crownTurn(FIRST_BATTLE, BATTLE_CROWN_FROM)).toBe(14);
  expect(crownTurn(undefined, 10)).toBe(10);
  expect(crownTurn(undefined, null)).toBeNull();
});
