import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { kingLabel } from './texts';
import { countRival, lastRivalLine, rivalEnding, rivalScore, RIVALS_KEY } from './rivals';

const shadow = kingLabel(undefined, 1), spirit = kingLabel(undefined, 0);
function memory(raw: string | null = null) {
  const items = new Map<string, string>();
  if (raw !== null) items.set(RIVALS_KEY, raw);
  return { getItem: (key: string) => items.get(key) ?? null, setItem: vi.fn((key: string, value: string) => { items.set(key, value); }), items };
}

it('keeps six rivalries on this device and returns the score only for the counted result', () => {
  const store = memory();
  expect(lastRivalLine(store)).toBeUndefined();
  expect(rivalScore(1, shadow, store)).toBeUndefined();
  countRival(1, shadow, 'win', store);
  expect(lastRivalLine(store)).toBe(`The ${shadow} wants his crown back.`);
  expect(rivalScore(1, shadow, store)).toEqual({ you: 1, king: 0, draws: 0 });
  countRival(2, spirit, 'mate', store);
  expect(lastRivalLine(store)).toBe(`Your king fell to the ${spirit} last time.`);
  expect(rivalScore(2, spirit, store)).toEqual({ you: 0, king: 1, draws: 0 });
  expect(rivalScore(2, shadow, store)).toBeUndefined();
  countRival(3, kingLabel('Shadow', 0), 'resign', store);
  expect(lastRivalLine(store)).toBe(`The ${shadow} is ready for a rematch.`);
  expect(rivalScore(3, shadow, store)).toEqual({ you: 1, king: 1, draws: 0 });
  countRival(4, kingLabel('Mud', 1), 'time', store);
  expect(lastRivalLine(store)).toBe('The clock ran out last time. The Earth King is ready.');
  countRival(5, kingLabel('Stratus', 1), 'draw', store);
  expect(lastRivalLine(store)).toBe('You and the Sky King have not settled it yet.');
  expect(rivalScore(5, 'Sky King', store)).toEqual({ you: 0, king: 0, draws: 1 });
  countRival(6, kingLabel('Frost', 1), 'win', store);
  countRival(7, kingLabel('Flame', 0), 'time', store);
  countRival(8, shadow, 'draw', store);
  expect(rivalScore(8, shadow, store)).toEqual({ you: 1, king: 1, draws: 1 });
  expect([...store.items.keys()]).toEqual(['kingdown.rivals']);
});

it('a second tab finishing the same save counts once, identical play in a new game counts again', () => {
  const store = memory(), secondTab = { ...store };
  countRival(10, spirit, 'win', store);
  countRival(10, spirit, 'win', secondTab);
  expect(store.setItem).toHaveBeenCalledTimes(1);
  expect(rivalScore(10, spirit, secondTab)).toEqual({ you: 1, king: 0, draws: 0 });
  countRival(11, spirit, 'win', secondTab);
  expect(rivalScore(11, spirit, store)).toEqual({ you: 2, king: 0, draws: 0 });
  expect(rivalScore(12, spirit, store)).toBeUndefined();
});

it('only a handed-over player turn permits a resignation, even for Black', () => {
  const game = new Game('RNBQKBNR');
  expect(rivalEnding(game, 0, null, false)).toBeUndefined();
  expect(rivalEnding(game, 0, 0, false)).toBeUndefined();
  game.playLan(['a2-a3']);
  expect(rivalEnding(game, 1, 1, false)).toBeUndefined();
  game.playLan(['h7-h6']);
  expect(rivalEnding(game, 1, 1, false)).toBe('resign');
  expect(rivalEnding(game, 0, 0, true)).toBe('time');
  // The Bot king gave up his crown: the player wins.
  expect(rivalEnding(game, 0, 1, false)).toBe('win');
  const board = { pos: game.pos, history: game.history };
  expect(rivalEnding({ ...board, status: 'checkmate' }, 0, null, false)).toBe('mate');
  expect(rivalEnding({ ...board, status: 'checkmate' }, 1, null, false)).toBe('win');
  for (const status of ['stalemate', 'draw50', 'drawRepetition', 'drawMaterial'] as const)
    expect(rivalEnding({ ...board, status }, 0, null, false)).toBe('draw');
});

it('malformed, denied and full storage show no invented result, and invalid counts start at zero', () => {
  const refuse = () => { throw new Error('Unavailable'); };
  for (const store of [memory('{'), memory('null'), memory('[]'), { getItem: refuse, setItem: refuse }, { ...memory(), setItem: refuse }]) {
    expect(lastRivalLine(store)).toBeUndefined();
    countRival(9, spirit, 'time', store);
    expect(rivalScore(9, spirit, store)).toBeUndefined();
  }
  for (const last of [{ name: spirit, end: 'unknown', at: 1 }, { name: spirit, end: 'time', at: -1 }, { name: 'Nobody', end: 'win', at: 1 }]) {
    const invalid = memory(JSON.stringify({ scores: { [spirit]: { king: 1 } }, last }));
    expect(lastRivalLine(invalid)).toBeUndefined();
    expect(rivalScore(1, spirit, invalid)).toBeUndefined();
  }
  const store = memory(JSON.stringify({ scores: { [spirit]: { you: -2, king: '7', draws: 3.5 } }, last: { name: 'unknown', end: 'win', at: 7 } }));
  expect(lastRivalLine(store)).toBeUndefined();
  countRival(8, spirit, 'mate', store);
  expect(rivalScore(8, spirit, store)).toEqual({ you: 0, king: 1, draws: 0 });
});
