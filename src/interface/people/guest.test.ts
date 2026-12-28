import { expect, it } from 'vitest';
import { accountOpponent, challengeOffered, claimLine, guestRecovery, safetyShown, safetyTarget, closedKeepLines, closeKeepLine, guestOffer, inTime, KEEP_CLOSED_STORE, keepLineShown, personCardPlates } from './guest';
import { guestText } from './screens/copy';
import { INVITE_NOTICES } from '../../match/invite-notices';
import { memoryStorage } from './fake-server';
import type { Rematch } from './controller';
import type { View } from '../../match/protocol';

it('the landing offers Play now only on the website, signed out, with the switch on', () => {
  expect(guestOffer({ app: false, signedIn: false, enabled: true })).toBe(true);
  expect(guestOffer({ app: false, signedIn: false, enabled: false })).toBe(false);
  expect(guestOffer({ app: true, signedIn: false, enabled: true })).toBe(false);
  expect(guestOffer({ app: false, signedIn: true, enabled: true })).toBe(false);
});

it('the keep line shows after the guest move 1 only, in a playing game, and one time for each game', () => {
  const view = { game_id: 'game-a', status: 'playing' as const, seat: 1 as const };
  const turn = (side: 0 | 1) => ({ pos: { turn: side } });
  const game = (...sides: (0 | 1)[]) => ({ history: sides.map(turn) }) as never;
  expect(keepLineShown(view, game(), [])).toBe(false);
  expect(keepLineShown(view, game(0), [])).toBe(false); // only the opponent moved
  expect(keepLineShown(view, game(0, 1), [])).toBe(true); // the guest's move 1
  expect(keepLineShown(view, game(0, 1, 0, 1), [])).toBe(true);
  expect(keepLineShown({ ...view, status: 'finished' }, game(0, 1), [])).toBe(false);
  expect(keepLineShown({ ...view, status: 'setup' }, game(), [])).toBe(false);
  expect(keepLineShown(view, game(0, 1), ['game-a'])).toBe(false);
  expect(keepLineShown(undefined, game(0, 1), [])).toBe(false);
  // A close stays on the device; a refused write does not throw.
  const storage = memoryStorage();
  closeKeepLine(storage, 'game-a'); closeKeepLine(storage, 'game-b'); closeKeepLine(storage, 'game-a');
  expect(closedKeepLines(storage)).toEqual(['game-a', 'game-b']);
  for (let i = 0; i < 30; i++) closeKeepLine(storage, `game-${i}`);
  expect(closedKeepLines(storage)).toHaveLength(20);
  expect(() => closeKeepLine({ getItem: () => null, setItem: () => { throw new Error('quota'); } }, 'game-a')).not.toThrow();
  storage.setItem(KEEP_CLOSED_STORE, 'bad json'); expect(closedKeepLines(storage)).toEqual([]);
});

it('a claim gives one clear line for each answer', () => {
  expect(claimLine({ ok: true, games: [] })).toBe('There was no match to move to your account.');
  expect(claimLine({ ok: true, games: ['game-a'], game: 'game-a' })).toBe('This match is now in your account.');
  expect(claimLine({ ok: false, code: 'OWN_GAME', message: '' })).toBe(guestText.ownGame);
  expect(claimLine({ ok: false, code: 'SEAT_CLAIMED', message: '' })).toBe(guestText.claimed);
  // An unknown or expired key is not a seat of another account.
  expect(claimLine({ ok: false, code: 'SEAT_INVALID', message: '' })).toBe('Your guest place in this match has ended.');
  expect(claimLine({ ok: false, code: 'FORBIDDEN', message: '' })).toBe(guestText.blocked);
  expect(claimLine({ ok: false, code: 'FRIEND_GAME_LIMIT', message: INVITE_NOTICES.gameLimit(5, 'jo-m', true) })).toBe('You have 5 matches with jo-m. Finish one, then keep this match.');
  expect(claimLine({ ok: false, code: 'UNAVAILABLE', message: '' })).toBe(guestText.failed);
});

// The person card: the rematch plates, then "New game" and "Home". Report and Block are in Menu, not on the card.
const mainPersonCard = (rematch: Rematch) => [
  ...rematch === 'theirs' ? ['Accept rematch', 'Decline'] : rematch === 'accepted' ? ['Open rematch'] : rematch !== 'mine' && rematch !== 'closed' ? ['Rematch'] : [],
  'New game', 'Home'];
it('the person card keeps the plate count of main: Challenge a friend takes the slot of New game', () => {
  const names = { accept: 'Accept rematch', decline: 'Decline', open: 'Open rematch', rematch: 'Rematch', challenge: 'Challenge a friend', 'new-game': 'New game', friend: 'Add friend', home: 'Home' };
  for (const rematch of ['none', 'mine', 'theirs', 'declined', 'closed', 'accepted'] as Rematch[]) {
    const plates = personCardPlates(rematch, { challenge: true }).map(plate => names[plate]);
    expect(plates.length, rematch).toBe(mainPersonCard(rematch).length);
    expect(plates, rematch).toEqual(mainPersonCard(rematch).map(name => name === 'New game' ? 'Challenge a friend' : name));
    // No challenge (switch off, the iOS app, a Bot game): main's card, plate for plate.
    expect(personCardPlates(rematch, { challenge: false }).map(plate => names[plate]), `${rematch} off`).toEqual(mainPersonCard(rematch));
  }
  // After one no the player who asked has no way to ask again.
  expect(personCardPlates('refused', { challenge: true })).toEqual(['challenge', 'home']);
  // A guest game: no rematch (rematch_allowed is false).
  expect(personCardPlates('closed', { challenge: true })).toEqual(['challenge', 'home']);
});
it('the card offers "Add friend" beside the plates of main, for an opponent with an account only', () => {
  expect(personCardPlates('none', { challenge: true, friend: true })).toEqual(['rematch', 'challenge', 'friend', 'home']);
  const view = (opponent: object | null, kind = 'random') => ({ kind, opponent }) as unknown as View, ben = { handle: 'ben', computer: false, deleted: false };
  expect(accountOpponent(view(ben))).toBe(true);
  for (const other of [view({ ...ben, guest: true }), view({ ...ben, deleted: true }), view({ ...ben, computer: true }), view({ ...ben, handle: null }), view(null), view(ben, 'solo')]) expect(accountOpponent(other)).toBe(false);
});

it('offers Challenge a friend only on the website, in a person game, with the join switch on or for a guest', () => {
  expect(challengeOffered({ app: false, kind: 'friend', guest: false, join: true })).toBe(true);
  expect(challengeOffered({ app: false, kind: 'random', guest: false, join: true })).toBe(true);
  expect(challengeOffered({ app: false, kind: 'friend', guest: true, join: false })).toBe(true);
  expect(challengeOffered({ app: false, kind: 'friend', guest: false, join: false })).toBe(false);
  expect(challengeOffered({ app: true, kind: 'friend', guest: false, join: true })).toBe(false);
  expect(challengeOffered({ app: false, kind: 'solo', guest: false, join: true })).toBe(false);
  expect(challengeOffered({ app: false, kind: undefined, guest: false, join: true })).toBe(false);
});

it('the sign-in state of a game page: the lost seat and the guest game only for their own game; a claimed seat reopens as the account', () => {
  const base = { auth: true, signedIn: false, guestGame: false, lost: false, holds: false };
  // Not a guest game and no lost mark for it: main's state (Sign in again), also after a lost seat on another game.
  expect(guestRecovery(base)).toBe('main');
  expect(guestRecovery({ ...base, auth: false, guestGame: true, lost: true })).toBe('main');
  expect(guestRecovery({ ...base, lost: true })).toBe('seat-lost');
  expect(guestRecovery({ ...base, guestGame: true, holds: true })).toBe('guest-auth');
  // Signed in (another tab claimed the seat): the game opens again as an account game, one time.
  expect(guestRecovery({ ...base, signedIn: true, guestGame: true })).toBe('reopen');
  // Signed in with the key still holding the game (the switch went off): keep the game, no Sign in again loop.
  expect(guestRecovery({ ...base, signedIn: true, guestGame: true, holds: true })).toBe('guest-auth');
  expect(guestRecovery({ ...base, signedIn: true, lost: true })).toBe('main');
});

it('Player options show to an account in a game with a person; a guest opponent can be reported and not blocked', () => {
  const view = (opponent: Partial<NonNullable<View['opponent']>> | null, kind: View['kind'] = 'friend') =>
    ({ kind, opponent: opponent && { handle: 'jo-m', icon: null, avatar: null, computer: false, deleted: false, last_seen_ms: null, ...opponent } }) as View;
  expect(safetyShown(view({}), false)).toBe(true);
  expect(safetyShown(view({ guest: true }), false)).toBe(true);
  expect([safetyTarget(view({})), safetyTarget(view({ guest: true }))]).toEqual([{ game_id: undefined }, { game_id: undefined, guest: true }]);
  expect(safetyShown(view({}), true)).toBe(false);
  expect(safetyShown(view({ computer: true }), false)).toBe(false);
  expect(safetyShown(view({ deleted: true }), false)).toBe(false);
  expect(safetyShown(view(null), false)).toBe(false);
  expect(safetyShown(view({}, 'solo'), false)).toBe(false);
});

it('the landing does not wait for a slow switch read: a late read counts as off, a read in time keeps its answer', async () => {
  let late = () => {};
  const wait = (run: () => void) => { late = run; };
  const slow = inTime(new Promise<boolean>(() => {}), 400, false, wait); late();
  expect(await slow).toBe(false);
  expect(await inTime(Promise.resolve(true), 400, false, wait)).toBe(true);
  expect(await inTime(Promise.reject<boolean>(new Error('down')), 400, false, wait)).toBe(false);
});
