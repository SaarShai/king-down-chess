import { expect, it } from 'vitest';
import { claimLine, closedKeepLines, closeKeepLine, guestOffer, KEEP_CLOSED_STORE, keepLineShown, personCardPlates, soloCardPlates } from './guest';
import { guestText } from './screens/copy';
import { INVITE_NOTICES } from '../../match/invite-notices';
import { memoryStorage } from './fake-server';
import type { Rematch } from './controller';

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
  expect(claimLine({ ok: true, games: ['game-a'], game: 'game-a' })).toBe('Your seat is saved to your account.');
  expect(claimLine({ ok: false, code: 'OWN_GAME', message: '' })).toBe(guestText.ownGame);
  expect(claimLine({ ok: false, code: 'SEAT_CLAIMED', message: '' })).toBe(guestText.claimed);
  expect(claimLine({ ok: false, code: 'SEAT_INVALID', message: '' })).toBe(guestText.claimed);
  expect(claimLine({ ok: false, code: 'FORBIDDEN', message: '' })).toBe(guestText.blocked);
  expect(claimLine({ ok: false, code: 'FRIEND_GAME_LIMIT', message: INVITE_NOTICES.gameLimit(5, 'jo-m', true) })).toBe('You have 5 games with jo-m. Finish one, then keep this game.');
  expect(claimLine({ ok: false, code: 'UNAVAILABLE', message: '' })).toBe(guestText.failed);
});

// main's person card (before this branch): the rematch plates, "Player options" for a person, then "New game" and "Home".
const mainPersonCard = (rematch: Rematch, human: boolean) => [
  ...rematch === 'theirs' ? ['Accept rematch', 'Decline'] : rematch === 'accepted' ? ['Open rematch'] : rematch !== 'mine' && rematch !== 'closed' ? ['Rematch'] : [],
  ...human ? ['Player options'] : [], 'New game', 'Home'];
it('the person card keeps the plate count of main: Challenge a friend takes the slot of New game', () => {
  const names = { accept: 'Accept rematch', decline: 'Decline', open: 'Open rematch', rematch: 'Rematch', options: 'Player options', challenge: 'Challenge a friend', home: 'Home' };
  for (const rematch of ['none', 'mine', 'theirs', 'declined', 'closed', 'accepted'] as Rematch[]) for (const human of [true, false]) {
    const plates = personCardPlates(rematch, human).map(plate => names[plate]);
    expect(plates.length, `${rematch} ${human}`).toBe(mainPersonCard(rematch, human).length);
    expect(plates, `${rematch} ${human}`).toEqual(mainPersonCard(rematch, human).map(name => name === 'New game' ? 'Challenge a friend' : name));
  }
  // A guest game: no rematch (rematch_allowed is false), a person opponent.
  expect(personCardPlates('closed', true)).toEqual(['options', 'challenge', 'home']);
});

it('the Bot card does not change: Rematch, the nudge, New game, Home; a Gauntlet battle shows Home only', () => {
  expect(soloCardPlates(false, true)).toEqual(['rematch', 'try', 'new-game', 'home']);
  expect(soloCardPlates(false, false)).toEqual(['rematch', 'new-game', 'home']);
  expect(soloCardPlates(true, true)).toEqual(['home']);
});
