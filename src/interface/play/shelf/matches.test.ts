import { expect, test } from 'vitest';
import { Game } from '../../../game';
import { rulesOf, snapshot } from '../saved';
import { DraftTurn } from '../turn';
import { dayOf, keepMatch, keptMatches, MATCHES_KEY, meetBadge, newBadges, ROOM, statues } from './matches';
import { landStands, ownRecord, pastMatch, shownOf, withOwnBadges } from './open';

const shelf = () => { const data = new Map<string, string>(); return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } }; };
const played = (at: number) => { const game = new Game('QKARBGSO', rulesOf('powers', [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Flame', power: 'Strike' }], [[], []])); game.playLan(['b2-b4', 'b7-b6', 'c2-c3']); return { game, save: { ...snapshot(new DraftTurn(game), 1, 0, 1000), gameAt: at } }; };

test('A match that is over lies on the shelf once, with the King opposite, the moves of the player and the badges it earned', () => {
  const store = shelf(), { game, save } = played(5000);
  expect(keptMatches(store)).toEqual({ matches: [], moves: {}, own: [], badges: {}, met: [] });
  expect(keepMatch(game, save, 0, 'won', false, store)).toEqual(['first_win', 'fairy_tale', 'crowned']);
  expect(keepMatch(game, save, 0, 'won', false, store)).toEqual([]); // the same match again
  const kept = keptMatches(store); expect(kept.matches.map(({ at, end, king }) => [at, end, king])).toEqual([[5000, 'won', 'Flame']]); expect(kept.own).toEqual(['Spirit']);
  expect(Object.values(kept.moves)).toEqual([2]); // two moves of a Pawn; the Bot's move is not the player's
  expect(newBadges(kept)).toEqual(['first_win', 'fairy_tale', 'crowned']); meetBadge('first_win', store); expect(newBadges(keptMatches(store))).toEqual(['fairy_tale', 'crowned']);
});
test('A statue lands on its own day: those of this device and those of the match against a person, each once', () => {
  const now = Date.UTC(2026, 11, 27, 12), hour = 36e5, at = (h: number) => new Date(now - h * hour).toISOString(), kept = { ...keptMatches(shelf()), badges: { first_win: now - hour, crowned: now - 30 * hour, purist: now - 2 * hour }, met: ['purist' as const] };
  expect(statues(kept, undefined, now)).toEqual([{ badge: 'first_win', at: now - hour }]); // the crown is a day old, and the player has met the purist
  expect(statues(kept, [{ badge: 'friend_match', earned_at: at(3) }, { badge: 'first_win', earned_at: at(3) }, { badge: 'purist', earned_at: at(3) }, { badge: 'architect', earned_at: at(25) }], now)).toEqual([{ badge: 'friend_match', at: now - 3 * hour }, { badge: 'first_win', at: now - hour }]);
  expect(statues(kept, [{ badge: 'friend_match', earned_at: at(3) }, { badge: 'friend_match', earned_at: at(2) }], now).filter(({ badge }) => badge === 'friend_match')).toHaveLength(1); // two matches without a visit to Home
  expect(statues(kept, [{ badge: 'nobody' as never, earned_at: at(1) }, { badge: 'stranger_match', earned_at: 'soon' }], now)).toEqual([{ badge: 'first_win', at: now - hour }]);
});
test('The newest match lies on top, the oldest makes room, and the counts stay', () => {
  const store = shelf(), { game } = played(1); for (let at = 1; at <= ROOM + 3; at++) keepMatch(game, played(at).save, 0, at % 2 ? 'lost' : 'drawn', false, store);
  const kept = keptMatches(store); expect(kept.matches.length).toBe(ROOM); expect([kept.matches[0].at, kept.matches.at(-1)!.at]).toEqual([ROOM + 3, 4]); expect(Object.values(kept.moves)).toEqual([2 * (ROOM + 3)]); expect(kept.badges).toEqual({});
});
test('A full or a broken store takes no match away from the game', () => {
  const { game, save } = played(9), full = { getItem: () => null, setItem: () => { throw new Error('full'); } }; expect(keepMatch(game, save, 0, 'won', false, full)).toEqual([]); expect(keepMatch(game, save, 0, 'won', false, undefined)).toEqual([]);
  for (const text of ['', '{', '[]', '{"matches":7,"moves":[1],"badges":{"hero":4},"own":["Nobody"],"met":"x"}', '{"matches":[null,{"at":3},{"at":3,"end":"won","king":"Flame"}]}']) { const store = shelf(); store.data.set(MATCHES_KEY, text); expect(keptMatches(store), text).toEqual({ matches: [], moves: {}, own: [], badges: {}, met: [] }); }
});
test('A scroll opens its match at rest, and a match that this page cannot read stays closed', () => {
  const { save } = played(Date.UTC(2026, 11, 24, 12)), match = { at: save.gameAt!, end: 'lost' as const, king: 'Flame' as const, save }, opened = pastMatch(match)!;
  expect([opened.game.history.length, opened.player, opened.finished]).toEqual([3, 0, { resigned: 1, at: save.gameAt, past: true }]);
  expect(shownOf(match)).toEqual({ name: 'Flame King', day: dayOf(save.gameAt!), result: 'You lost', tone: '#902e29' }); expect(dayOf(save.gameAt!, Date.UTC(2026, 11, 26))).toBe('24 December'); expect(dayOf(save.gameAt!, Date.UTC(2027, 1, 1))).toBe('24 December 2026');
  expect(pastMatch({ ...match, save: { ...save, white: 'human', black: 'human' } })).toBeUndefined(); expect(pastMatch({ ...match, save: { ...save, moves: ['a1-h8'] } })).toBeUndefined(); expect(landStands).toBeTypeOf('function');
});
test('A badge of this device stands beside the badges of the account, once', () => {
  const totals = { played: 1, won: 1, drawn: 0, lost: 0 }, one = (badge: 'first_win' | 'purist', earned_at: string) => ({ badge, earned_at });
  expect(withOwnBadges({ totals, badges: [one('first_win', 'then')] }, { totals, badges: [one('first_win', 'now'), one('purist', 'now')] }).badges).toEqual([one('first_win', 'then'), one('purist', 'now')]); expect(ownRecord().totals.played).toBe(0);
});
