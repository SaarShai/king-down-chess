import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { accountData } from '../../account/data';
import { recordingSession, type SessionRecorder } from '../../account/recording';
import { gameJSON, savedGame, type Save } from '../../screen/save';
import { PLAY_CONFIG, snapshot } from './saved';
import { matchRecording } from './recording';
import { DraftTurn } from './turn';

function device() {
  const map = new Map<string, string>();
  const store = { get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } };
  const saveSolo = vi.fn(async (_owner: string, match: { id: string }) => ({ id: match.id, status: 'stored' as const }));
  const session = (owner: string, signal = new AbortController().signal) => recordingSession({ owner, store, data: accountData(owner, store), client: { saveSolo }, signal });
  return { store, saveSolo, session };
}
/** A page with one match of two moves. `saved` is what the device then holds. */
function page() {
  let recorder: SessionRecorder | undefined, owner: string | null = null, saved: Save = undefined!;
  const game = new Game('RNBQKBNR', PLAY_CONFIG.rules('pieces', [null, null], [[], []]));
  const keeping = matchRecording(() => recorder, () => owner);
  const save = (resigned: 0 | 1 | null = null, played = game) => keeping.save(snapshot(new DraftTurn(played), resigned), played, false, state => { saved = JSON.parse(JSON.stringify(state)); return true; });
  const step = (played = game) => { played.play(played.legal[0]); return save(null, played); };
  return { keeping, game, save, step, get saved() { return saved; }, signIn(to: SessionRecorder | undefined, as = to?.owner ?? null) { recorder = to; owner = as; }, sees(as: string | null) { owner = as; } };
}
const sent = async (saveSolo: ReturnType<typeof device>['saveSolo'], times: number) => { await vi.waitFor(() => expect(saveSolo).toHaveBeenCalledTimes(times)); };

it('changes nothing in the save while the server keeps no matches, signed in or not', () => {
  for (const owner of [null, 'a']) {
    const at = page(); at.sees(owner);
    at.keeping.start(0, 'club');
    expect(at.step()).toBe(true);
    at.save(0);
    expect(at.saved).not.toHaveProperty('archive');
  }
});
it('keeps a match for its player: from the start, after a reload, and once', async () => {
  const { session, saveSolo } = device(), at = page(), recorder = await session('a');
  at.signIn(recorder); at.keeping.start(0, 'beginner'); at.step();
  const mark = at.saved.archive!;
  expect(mark).toMatchObject({ seat: 0, level: 'beginner' });
  // The mark is not a part of the match: another tab sees the same match.
  expect(gameJSON(at.saved)).toBe(gameJSON({ ...at.saved, archive: undefined }));
  const later = page(), game = savedGame(at.saved);
  later.signIn(recorder); later.keeping.resume(at.saved); later.step(game); later.save(0, game);
  await sent(saveSolo, 1);
  expect(saveSolo.mock.calls[0].slice(0, 2)).toMatchObject(['a', { id: mark.id, version: 2, level: 'beginner', ending: 'resigned', moves: game.history.map(h => h.lan) }]);
  // The result opens again: the same match keeps its mark, and nothing goes twice.
  const again = page(); again.signIn(recorder); again.keeping.resume(later.saved); again.save(0, game);
  expect(again.saved.archive?.finish).toEqual(later.saved.archive!.finish);
  await new Promise(done => setTimeout(done, 5));
  expect(saveSolo).toHaveBeenCalledTimes(1);
});
it('waits for a slow account, and never gives a match to a player who was not signed in at its start', async () => {
  const { session, saveSolo } = device(), a = await session('a'), b = await session('b');
  const slow = page(); slow.sees('a'); slow.keeping.start(1, 'club'); slow.step();
  expect(slow.saved).not.toHaveProperty('archive');
  slow.signIn(a); slow.step(); slow.save(1);
  await sent(saveSolo, 1);
  expect(saveSolo.mock.calls[0].slice(0, 2)).toMatchObject(['a', { seat: 1, moves: slow.game.history.map(h => h.lan) }]);
  const other = page(); other.sees('a'); other.keeping.start(0, 'club'); other.step(); other.signIn(b); other.step(); other.signIn(a); other.save(0);
  const guest = page(); guest.keeping.start(0, 'club'); guest.step(); guest.signIn(a); guest.step(); guest.save(0);
  const reopened = page(); reopened.signIn(a); reopened.keeping.resume(guest.saved); reopened.step(savedGame({ ...guest.saved, resigned: null }));
  for (const { saved } of [other, guest, reopened]) expect(saved).not.toHaveProperty('archive');
  // Another player finds the open match of Alice on this device: it goes on, and nobody gets it.
  const started = page(); started.signIn(a); started.keeping.start(0, 'club'); started.step();
  const found = page(); found.signIn(b); found.keeping.resume(started.saved); found.save(0, savedGame(started.saved));
  expect(found.saved).not.toHaveProperty('archive');
  expect(saveSolo).toHaveBeenCalledTimes(1);
});
it('keeps the end of a match after the session is over, for the next visit of the same player', async () => {
  const { session, saveSolo, store } = device(), life = new AbortController(), at = page();
  at.signIn(await session('a', life.signal)); at.keeping.start(0, 'casual'); at.step();
  life.abort(); at.signIn(undefined); at.save(0);
  store.setItem('kingdown.save', JSON.stringify(at.saved));
  await new Promise(done => setTimeout(done, 5));
  expect(saveSolo).not.toHaveBeenCalled();
  await (await session('b')).recover();
  expect(saveSolo).not.toHaveBeenCalled();
  await (await session('a')).recover();
  await sent(saveSolo, 1);
});
it('leaves out a retry from a turn, a battle, a puzzle and a match from the shelf: the page clears the mark', async () => {
  const { session, saveSolo } = device(), at = page();
  at.signIn(await session('a')); at.keeping.start(0, 'club'); at.keeping.clear(); at.step(); at.save(0);
  expect(at.saved).not.toHaveProperty('archive');
  expect(saveSolo).not.toHaveBeenCalled();
});
