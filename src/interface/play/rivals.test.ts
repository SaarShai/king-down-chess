import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { kingLabel } from './texts';
import { countRival, rematchKing, rivalEnding, rivalScore, RIVALS_KEY } from './rivals';

const shadow = kingLabel(undefined, 1), spirit = kingLabel(undefined, 0);
function memory(raw: string | null = null) {
  const items = new Map<string, string>();
  if (raw !== null) items.set(RIVALS_KEY, raw);
  return { getItem: (key: string) => items.get(key) ?? null, setItem: vi.fn((key: string, value: string) => { items.set(key, value); }), items };
}

it('keeps six rivalries on this device and returns the score only for the counted result', () => {
  const store = memory();
  expect(rivalScore(1, shadow, store)).toBeUndefined();
  countRival(1, shadow, 'win', store);
  expect(rivalScore(1, shadow, store)).toEqual({ you: 1, king: 0, draws: 0 });
  countRival(2, spirit, 'mate', store);
  expect(rivalScore(2, spirit, store)).toEqual({ you: 0, king: 1, draws: 0 });
  expect(rivalScore(2, shadow, store)).toBeUndefined();
  countRival(3, kingLabel('Shadow', 0), 'resign', store);
  expect(rivalScore(3, shadow, store)).toEqual({ you: 1, king: 1, draws: 0 });
  countRival(4, kingLabel('Mud', 1), 'time', store);
  countRival(5, kingLabel('Stratus', 1), 'draw', store);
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

it('a king you beat asks for a rematch from the next day on, until you finish another match', () => {
  const store = memory(), won = new Date(2026, 11, 27, 23, 50).getTime(), late = won + 5 * 60_000, morning = won + 20 * 60_000;
  expect(rematchKing(store, morning)).toBeUndefined();
  countRival(won, shadow, 'win', store);
  expect(rematchKing(store, late), 'the same evening').toBeUndefined();
  expect(rematchKing(store, morning)).toBe('Shadow');
  expect(rematchKing(store, morning + 40 * 86_400_000), 'he does not forget').toBe('Shadow');
  for (const [i, end] of (['mate', 'resign', 'time', 'draw'] as const).entries()) { countRival(won + i + 1, shadow, end, store); expect(rematchKing(store, morning), end).toBeUndefined(); }
  countRival(won + 9, kingLabel('Mud', 1), 'win', store); expect(rematchKing(store, morning)).toBe('Mud');
  expect(rematchKing(memory('{'), morning)).toBeUndefined(); expect(rematchKing(undefined, morning)).toBeUndefined();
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
  // The Bot king gave up: the player wins.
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
    countRival(9, spirit, 'time', store);
    expect(rivalScore(9, spirit, store)).toBeUndefined();
  }
  for (const last of [{ name: spirit, end: 'unknown', at: 1 }, { name: spirit, end: 'time', at: -1 }, { name: 'Nobody', end: 'win', at: 1 }]) {
    const invalid = memory(JSON.stringify({ scores: { [spirit]: { king: 1 } }, last }));
    expect(rivalScore(1, spirit, invalid)).toBeUndefined();
  }
  const store = memory(JSON.stringify({ scores: { [spirit]: { you: -2, king: '7', draws: 3.5 } }, last: { name: 'unknown', end: 'win', at: 7 } }));
  countRival(8, spirit, 'mate', store);
  expect(rivalScore(8, spirit, store)).toEqual({ you: 0, king: 1, draws: 0 });
});
