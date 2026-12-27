import { expect, it } from 'vitest';
import { Game } from '../../../game';
import { DraftTurn } from '../turn';
import { snapshot } from '../saved';
import { BATTLES, FIRST_BATTLE, KINGS_LIGHT, battleGame } from './battle';
import { BATTLE_CROWN_FROM, battleLost, crownTurn, endsOpening, isBattle, levelIn, metKings, playOpens } from './path';

it('leads a new player through two exercises to the battle, and leaves a returning player alone', () => {
  expect([0, 1, 2, undefined].map(exercise => playOpens(true, exercise))).toEqual([0, 1, 'battle', 'battle']);
  expect([0, 1, 2, undefined].map(exercise => playOpens(false, exercise))).toEqual(['match', 'match', 'match', 'match']);
  expect([0, 1, 2].map(endsOpening)).toEqual([false, true, true]);
  expect(playOpens(false, 0)).toBe('match');
});

it('keeps the kings from a legacy battle, and never the kings of another save', () => {
  const save = (game: Game, player: 0 | 1 = 0) => snapshot(new DraftTurn(game), null, player), powers = (...kings: object[]) => new Game('QRNAKBBS', { ...battleGame(KINGS_LIGHT).rules, kings } as never);
  const met = KINGS_LIGHT.kings!, flame = { king: 'Flame', power: 'Haste' };
  for (const kind of ['resume', 'finished'] as const) expect(metKings({ kind, save: save(battleGame(KINGS_LIGHT)) }, false)).toEqual(met);
  // Another battle after it: the record of the second battle still says so.
  expect([false, true].map(told => metKings({ kind: 'finished', save: save(battleGame(BATTLES[1])) }, told))).toEqual([undefined, met]);
  // The first whole army that waits for his first turn.
  expect(metKings({ kind: 'empty', save: save(powers(...met)) }, false)).toEqual(met);
  expect(metKings({ kind: 'empty', save: save(powers(flame, met[1])) }, false)).toEqual([flame, met[1]]);
  // A match of the dark side, a match that goes on or is over, one that this page cannot open, one without powers, and nothing.
  expect(metKings({ kind: 'empty', save: save(powers(met[1], met[0]), 1) }, true)).toBeUndefined();
  for (const kind of ['resume', 'finished', 'kept'] as const) expect(metKings({ kind, save: save(powers(flame, met[1])) }, true)).toBeUndefined();
  expect(metKings({ kind: 'kept', save: save(battleGame(KINGS_LIGHT)) }, true)).toBeUndefined();
  expect(metKings({ kind: 'empty', save: save(new Game('QRNAKBBS')) }, true)).toBeUndefined();
  expect(metKings({ kind: 'none', save: null }, true)).toBeUndefined();
});

it('finds a battle in a save by its start, also after moves', () => {
  for (const battle of [...BATTLES, KINGS_LIGHT]) {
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

it('knows a lost battle on the second of your turns in a row without a lead, and only in a battle', () => {
  // Each battle as its start with other boards after it: battleAt reads only the first position.
  const start = battleGame(), strong = start.pos;
  const board = (fen: string, turn = 0) => ({ ...start.context.fromFen(fen), turn }) as typeof strong;
  const lost = board('4k2r/8/8/8/8/8/P7/6K1 w - - 0 1'), even = board('4k2r/8/8/8/8/8/8/3R2K1 w - - 0 1');
  const game = (...after: (typeof strong)[]) => {
    const all = [strong, ...after];
    return { backRank: '', history: all.slice(0, -1).map(pos => ({ pos })), pos: all.at(-1)! } as unknown as Parameters<typeof battleLost>[0];
  };
  const his = (pos: typeof strong) => ({ ...pos, turn: 1 }) as typeof strong;
  expect(battleLost(start)).toBe(false);
  expect(battleLost(game(his(strong), lost))).toBe(false); // one turn: you may win the piece back
  expect(battleLost(game(his(strong), lost, his(lost), lost))).toBe(true);
  expect(battleLost(game(his(strong), even, his(even), even))).toBe(true); // the lead of the start is gone
  expect(battleLost(game(his(strong), lost, his(lost), strong))).toBe(false); // you came back
  expect(battleLost(game(his(strong), lost, his(lost), lost, his(lost)))).toBe(false); // his turn
  expect(battleLost({ ...game(his(strong), lost, his(lost), lost), backRank: 'RNBQKBNR' })).toBe(false); // a full match
});

it('holds the crown back in a battle until his turn 14', () => {
  expect(crownTurn(FIRST_BATTLE, BATTLE_CROWN_FROM - 1)).toBeNull();
  expect(crownTurn(FIRST_BATTLE, BATTLE_CROWN_FROM)).toBe(14);
  expect(crownTurn(undefined, 10)).toBe(10);
  expect(crownTurn(undefined, null)).toBeNull();
});
