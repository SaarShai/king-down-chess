import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { Stamp } from '../../../account/recording-stamp';
import { Game } from '../../../game';
import type { ArchiveReplay, ArchiveSource, ArchiveSummary } from '../../../match/archive-format';
import { moveNames } from '../../../match/archive-format';
import { toFen } from '../../../rules/setup';
import { savedGame } from '../../../screen/save';
import { PLAY_CONFIG, snapshot } from '../saved';
import { DraftTurn } from '../turn';
import { accountShelf, openedMatch, replayedGame, type AccountSession } from './account-shelf';
import { hideMatch, keptMatches, type PastMatch } from './matches';
import { pastHost, pastMatch } from './open';

const HOUR = 36e5, NOW = Date.UTC(2026, 11, 26, 12), PROFILE = '22222222-2222-4222-8222-222222222222';
const summary = (n: number, source: ArchiveSource = 'device'): ArchiveSummary => ({ id: source + n, source, finished: new Date(NOW - n * HOUR).toISOString(), kind: source === 'online' ? 'friend' : 'solo', seat: 0, result: 'won', reason: 'checkmate', level: 'club', rival: 'Flame', actions: 1 });
const local = (n: number, archive?: Partial<Stamp>): PastMatch => ({ at: NOW - n * HOUR, end: 'lost', king: 'Frost', save: { moves: [], ...(archive && { archive: { version: 1, id: 'device' + n, profile: PROFILE, seat: 0, level: 'club', finish: { ending: 'resigned', finishedMs: NOW - n * HOUR }, ...archive } }) } as unknown as PastMatch['save'] });
function setup(device: ArchiveSummary[], online: ArchiveSummary[], kept: PastMatch[] = [], sent: string[] = []) {
  const games = { device, online }, hidden = new Set<string>(), down = new Set<string>();
  const client = {
    archive: vi.fn(async (source: ArchiveSource, before?: string) => {
      if (down.has(source)) throw new TypeError('Failed to fetch');
      const all = games[source].filter(({ id }) => !hidden.has(id)), from = before ? all.findIndex(({ id }) => id === before) + 1 : 0, page = all.slice(from, from + 20);
      return { games: page, next: all.length > from + 20 ? page.at(-1)!.id : null };
    }),
    replay: vi.fn(), hideReplay: vi.fn(async (_: string, { id }: { id: string }) => { if (down.has('hide')) throw new TypeError('Failed to fetch'); hidden.add(id); return { id, status: 'hidden' as const }; }),
  };
  const session = (had = sent): AccountSession => ({ owner: 'a', owns: stamp => stamp.profile === PROFILE, sent: () => had, client: client as unknown as AccountSession['client'] });
  return { client, down, session, shelf: accountShelf(session(), () => kept), ids: (shelf: ReturnType<typeof accountShelf>) => shelf.matches().map(({ key, at }) => key?.id ?? `own${(NOW - at) / HOUR}`) };
}

it('puts the matches of every device and against people on one shelf, each one once, the newest first', async () => {
  const { shelf, ids } = setup([summary(0), summary(2), summary(3)], [summary(1, 'online')], [local(2, {}), local(4), local(5, { profile: 'another' })], ['device2']);
  expect(ids(shelf)).toEqual(['device2', 'own4']); // the device's own matches stand there at once, not the one of another account
  await shelf.ready(11);
  expect(ids(shelf)).toEqual(['device0', 'online1', 'device2', 'device3', 'own4']);
  // The device has the moves of its own match already.
  expect(shelf.matches()[2].save).toBeDefined();
});
it('reads on only as far as the player goes, and never leaves a gap between the two lists', async () => {
  const device = Array.from({ length: 50 }, (_, i) => summary(i * 2)), online = Array.from({ length: 30 }, (_, i) => summary(i * 6 + 1, 'online'));
  const { shelf, ids, client } = setup(device, online), all = [...device, ...online].sort((a, b) => Date.parse(b.finished) - Date.parse(a.finished)).map(({ id }) => id);
  await shelf.ready(11);
  expect(client.archive).toHaveBeenCalledTimes(2);
  for (const count of [11, 30, 60, 200]) { await shelf.ready(count); const got = ids(shelf); expect(got.length).toBeGreaterThanOrEqual(Math.min(count, 80)); expect(got).toEqual(all.slice(0, got.length)); }
  expect(ids(shelf)).toHaveLength(80);
});
it('reads each page once when the player presses again while it loads', async () => {
  const { shelf, ids, client } = setup(Array.from({ length: 50 }, (_, i) => summary(i)), []);
  await Promise.all([shelf.ready(11), shelf.ready(11)]); await Promise.all([shelf.ready(31), shelf.ready(31), shelf.ready(45)]);
  expect(client.archive.mock.calls.filter(([source]) => source === 'device')).toHaveLength(3);
  expect(ids(shelf)).toEqual(Array.from({ length: 50 }, (_, i) => 'device' + i));
});
it('drops a match that was hidden on another device, and keeps one that has not gone up yet or that a slow list does not show yet', async () => {
  const kept = [local(1, {}), local(2, {}), local(3, {}), local(90, {})];
  const { shelf, ids } = setup([summary(3), ...Array.from({ length: 25 }, (_, i) => summary(i + 10))], [], kept, ['device1', 'device3', 'device90']);
  await shelf.ready(5);
  // 1 was sent and is gone: hidden. 2 waits for a connection. 90 is below the first page.
  expect(ids(shelf).slice(0, 2)).toEqual(['device2', 'device3']);
  await shelf.ready(99);
  expect(ids(shelf)).not.toContain('device90');
  expect(ids(shelf)).not.toContain('device1');
});
it('shows what is here when the account does not answer', async () => {
  const { shelf, ids, down } = setup([summary(0)], [summary(1, 'online')], [local(2, {}), local(3)], ['device2']);
  down.add('device'); await shelf.ready(11);
  expect(ids(shelf)).toEqual(['online1', 'device2', 'own3']);
});
it('hides from this shelf at once, on the next visit, and after a failed request not at all', async () => {
  const store = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
  try {
    const mine = local(1, {}), old = local(5); for (const match of [mine, old]) { match.save.moves = []; }
    store.set('kingdown.matches', JSON.stringify({ matches: [mine, old], badges: { first_win: 5 } }));
    const { session, client, ids, down } = setup([summary(0), summary(1)], [summary(2, 'online')], [], ['device1']), shelf = accountShelf(session()); await shelf.ready(11);
    expect(ids(shelf)).toEqual(['device0', 'device1', 'online2', 'own5']);
    down.add('hide'); await expect(shelf.hide(shelf.matches()[1])).rejects.toThrow(); expect(ids(shelf)).toHaveLength(4); down.clear();
    for (const left of [['device0', 'online2', 'own5'], ['device0', 'own5'], ['device0']]) { await shelf.hide(shelf.matches()[1]); expect(ids(shelf)).toEqual(left); }
    expect(client.hideReplay.mock.calls.slice(1).map(([, key]) => key)).toEqual([{ source: 'device', id: 'device1' }, { source: 'online', id: 'online2' }]);
    const again = accountShelf(session()); await again.ready(11); expect(ids(again)).toEqual(['device0']);
    // Signed out, the same device does not bring them back. The badge stays.
    expect(keptMatches().matches.filter(match => !match.hidden)).toEqual([]); expect(keptMatches().badges).toEqual({ first_win: 5 });
    hideMatch(12345); // a match that is not here changes nothing
    expect(keptMatches().matches).toHaveLength(2);
  } finally { vi.unstubAllGlobals(); }
});

const replayOf = (game: Game, names: string[], extra: Partial<ArchiveReplay> = {}): ArchiveReplay => ({ ...summary(0), format: 1, playedMs: 61000, rules: game.rules, moves: names, frames: [toFen(game.history[0].pos), ...game.history.map((_, i) => toFen(game.positionAfter(i + 1)))], actions: names.length, ...extra });
it('opens a match of the account with the same boards, result, King and side as on the device that played it', async () => {
  let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const mode of PLAY_CONFIG.canon.modes) for (let n = 0; n < 4; n++) {
    const kings = PLAY_CONFIG.kingChoices(mode), pair = kings.length ? [kings[n], kings[n + 1]] as const : [null, null] as const, cards = PLAY_CONFIG.hasCards(mode) ? PLAY_CONFIG.dealHand(PLAY_CONFIG.canon.releasedDeal, { kings: pair }, random) : [];
    const game = new Game(PLAY_CONFIG.drawArmy(random), PLAY_CONFIG.rules(mode, pair, [cards, cards])), names: string[] = [];
    for (let i = 0; i < 24 && game.status === 'playing'; i++) { const at = Math.floor(random() * game.legal.length); names.push(moveNames(game)[at]); game.play(game.legal[at]); }
    const seat = (n % 2) as 0 | 1, found = openedMatch(replayOf(game, names, { seat, result: 'lost', rival: pair[seat ^ 1]?.king ?? null }))!;
    expect(found.game.history.map(({ lan }) => lan)).toEqual(game.history.map(({ lan }) => lan)); expect(toFen(found.game.pos)).toBe(toFen(game.pos)); expect(found.game.rules).toEqual(game.rules); expect(found.game.backRank).toBe(game.backRank);
    const opened = pastMatch(found)!; expect(opened).toMatchObject({ player: seat, level: 'club', playedMs: 61000, finished: { resigned: game.status === 'playing' ? seat : null, past: true } }); expect(opened.game).toBe(found.game);
    // The saved form is the one that this device writes itself.
    const own = snapshot(new DraftTurn(game), opened.finished.resigned, seat); expect(savedGame(found.save).history.length).toBe(own.moves.length); expect([found.save.back, found.save.fen, found.save.white, found.save.black]).toEqual([own.back, own.fen, own.white, own.black]);
  }
});
it('opens matches of earlier versions of the game, and refuses one whose boards do not agree', () => {
  for (const file of ['cards-only-e58d7d37', 'maester-swap-364365e3', 'material-draw-e97592e3', 'two-walls-e5b4924a']) {
    const { commands, initialFen, rules } = JSON.parse(readFileSync(`src/match/fixtures/${file}.save.json`, 'utf8'));
    const moves = commands.map(({ lan }: { lan: string }) => lan), frames = [initialFen, ...commands.map(({ fen }: { fen: string }) => fen)];
    const game = replayedGame({ rules, moves, frames }); expect(game && [game.history.length, toFen(game.pos).split(' ', 2)], file).toEqual([moves.length, frames.at(-1).split(' ', 2)]);
    expect(replayedGame({ rules, moves, frames: [...frames.slice(0, -1), initialFen] }), file).toBeUndefined();
    expect(replayedGame({ rules, moves, frames: frames.map((frame, i) => i === 1 ? '8/8/8/8/8/8/8/8 w' : frame) }), file).toBeUndefined();
  }
});

it('keeps only unmarked device matches in the shared list and refuses a stale marked scroll', async () => {
  const marked = local(1, {}), guest = local(2), hidden = { ...local(3), hidden: true };
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'kingdown.matches' ? JSON.stringify({ matches: [marked, guest, hidden] }) : null });
  try {
    const { session } = setup([], []);
    let account: AccountSession | undefined = session();
    const open = vi.fn(), host = pastHost({ account: () => account, open, soon: vi.fn(), play: vi.fn(), fault: vi.fn() });
    expect(host.matches()).toEqual([guest]);
    await host.ready!(11);
    expect(host.matches()).toEqual([{ ...marked, key: { id: 'device1', source: 'device' } }, guest]);
    const first = host.matches()[0];
    // A slow refresh can replace the shelf after the previous rows have appeared.
    await host.ready!(11, true);
    host.open(first); expect(open).toHaveBeenCalledOnce();
    const current = open.mock.calls[0][3];
    expect(current()).toBe(true);
    account = undefined;
    expect(current()).toBe(false);
    expect(host.matches()).toEqual([guest]);
    host.open(first); expect(open).toHaveBeenCalledOnce();
    host.open(guest); expect(open).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

it('a replay arrives only on the page and for the player who asked for it', async () => {
  const game = new Game(), name = moveNames(game)[0]; game.play(game.legal[0]);
  for (const change of ['none', 'player', 'page'] as const) {
    const { session, client } = setup([summary(0)], []);
    let account = session(), here = true;
    const open = vi.fn(), fault = vi.fn(), close = vi.fn();
    const host = pastHost({ account: () => account, open, soon: vi.fn(), play: vi.fn(), fault });
    await host.ready!(11);
    const row = host.matches()[0];
    let release!: (match: ArchiveReplay) => void;
    client.replay.mockReturnValue(new Promise<ArchiveReplay>(resolve => { release = resolve; }));
    host.open(row, { close, dark: {} as HTMLCanvasElement }, () => here);
    if (change === 'player') account = session();
    if (change === 'page') here = false;
    release(replayOf(game, [name]));
    await new Promise<void>(done => setImmediate(done));
    expect(open, change).toHaveBeenCalledTimes(change === 'none' ? 1 : 0);
    expect(close, change).toHaveBeenCalledTimes(change === 'none' ? 0 : 1);
    expect(fault, change).not.toHaveBeenCalled();
    if (change === 'player') {
      await host.ready!(11); host.soon(row); host.open(row);
      expect(client.replay).toHaveBeenCalledOnce();
    }
  }
});
