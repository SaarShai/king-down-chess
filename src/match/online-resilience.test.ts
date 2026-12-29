/**
 * Lane R: adversarial checks of the online write path before Play a Friend opens to many players. The real
 * `GameService` and the real engine run over an in-memory store. The store runs one transaction at a time: that is
 * the game row lock that each write takes first. The SQL itself (the row lock, the receipt query, the unique
 * (game_id, seat, command_id) key) has its own checks in the `*.db.test.ts` files, which need PostgreSQL.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commandSchema, createSchema, draftSchema, inviteSchema, type LoggedCommand } from './protocol';
import { optionsSchema } from './setup-schema';
import { DEAL_CARDS, DEFAULT_OPTIONS } from './setup';
import { MatchServiceError, type Game, type Log, type PostgresMatchStore } from './store';
import { handleProblem } from '../account/profile';

// Each command starts an engine worker; under a busy machine one test takes some seconds.
vi.setConfig({ testTimeout: 60_000 });
vi.mock('./results', async original => ({ ...await original<typeof import('./results')>(), recordResult: vi.fn(async () => {}), opponentRating: vi.fn(async () => undefined), gameOutcome: vi.fn(async () => undefined) }));

// Exercise the shipped runtime. Each match still owns a fresh worker.
let folder: string, GameService: typeof import('./service').GameService;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'kingdown-resilience-'));
  const build = join(import.meta.dirname, '../../tools/plugin-runtime-build.mjs');
  await promisify(execFile)(process.execPath, [build, folder], { timeout: 30_000 });
  vi.doMock('./index', () => import(/* @vite-ignore */ pathToFileURL(join(folder, 'index.mjs')).href));
  ({ GameService } = await import('./service'));
}, 60_000);
afterAll(async () => {
  vi.doUnmock('./index');
  if (folder) await rm(folder, { recursive: true, force: true });
});
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const ELEVEN = { ...CLASSIC, cards: true, cardPool: DEAL_CARDS.slice(0, 11) };
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const read = (file: string) => readFileSync(join(import.meta.dirname, '../..', file), 'utf8');
const clone = <T>(value: T): T => structuredClone(value);
type Row = Record<string, unknown>;
interface Invite { token_hash: string; code_hash: string; game_id: string; seat: 0 | 1; created_by: string; recipient_id: string | null; expires_at: Date; state: string; used_by?: string }

/** The store calls of `GameService`, in memory. Writes in a transaction apply only at its commit. */
function memoryStore() {
  const games = new Map<string, Game>(), logs = new Map<string, (Log & { seq: number; created_at: Date })[]>(), invites = new Map<string, Invite>(), handles = new Map<string, string>();
  let queue: Promise<unknown> = Promise.resolve();
  const rows = (list: Row[]) => ({ rows: list, rowCount: list.length });
  function query(sql: string, params: unknown[] = []) {
    const [a] = params as string[];
    if (sql.startsWith('select handle from public.profiles where id=$1')) return rows(handles.has(a) ? [{ handle: handles.get(a) }] : []);
    if (sql.startsWith('select * from public.game_invites where token_hash=$1') || sql.startsWith('select * from public.game_invites where code_hash=$1')) {
      const found = [...invites.values()].find(i => (sql.includes('token_hash=$1') ? i.token_hash : i.code_hash) === a);
      return rows(found ? [clone(found) as unknown as Row] : []);
    }
    if (sql.startsWith('select recipient_id from public.game_invites where game_id=$1')) return rows([...invites.values()].filter(i => i.game_id === a).map(i => ({ recipient_id: i.recipient_id })));
    return rows([]);
  }
  /** Each write in a transaction: applied in order at the commit. */
  type Change = () => void;
  function client(changes: Change[]) {
    return {
      query: async (sql: string, params: unknown[] = []) => {
        if (sql.startsWith("update public.game_invites set state='accepted'")) {
          const [token, user] = params as string[];
          changes.push(() => { const i = [...invites.values()].find(x => x.token_hash === token)!; Object.assign(i, { state: 'accepted', used_by: user }); });
          return rows([]);
        }
        if (sql.startsWith("update public.game_invites set state='cancelled'")) {
          changes.push(() => { for (const i of invites.values()) if (i.game_id === params[0] && i.state === 'open') i.state = 'cancelled'; });
          return rows([]);
        }
        return query(sql, params);
      },
      changes,
    };
  }
  type Client = ReturnType<typeof client>;
  const store = {
    contactOpen: async () => true, linksOpen: async () => true,
    pool: { query: async (sql: string, params?: unknown[]) => query(sql, params) },
    async transaction<T>(action: (c: never) => Promise<T>): Promise<T> {
      const run = queue.then(async () => {
        const c = client([]);
        const value = await action(c as never);
        for (const change of c.changes) change();
        return value;
      });
      queue = run.catch(() => {});
      return run;
    },
    async load(id: string, { state = false } = {}): Promise<Game> {
      const game = games.get(id);
      if (!game) throw new MatchServiceError('NOT_FOUND', 404, 'Game not found');
      const copy = clone(game);
      if (!state) delete copy.state;
      return copy;
    },
    async insert(game: Game, c?: Client): Promise<boolean> {
      if (games.has(game.id)) return false;
      const write = () => { games.set(game.id, clone(game)); logs.set(game.id, []); };
      if (c) c.changes.push(write); else write();
      return true;
    },
    async save(c: Client, _before: Game, next: Game, log: Log): Promise<void> {
      const rows = logs.get(next.id)!;
      if (rows.some(r => r.seq === next.revision)) throw new Error('duplicate key value violates "game_commands_pkey"');
      if (log.command_id && rows.some(r => r.seat === log.seat && r.command_id === log.command_id)) throw new Error('duplicate key value violates unique (game_id, seat, command_id)');
      // The engine save and the snapshot change only when the command gives new ones (coalesce in store.ts).
      const saved = clone(next);
      c.changes.push(() => { const old = games.get(next.id)!; games.set(next.id, { ...saved, state: saved.state ?? old.state, snapshot: saved.snapshot ?? old.snapshot }); logs.get(next.id)!.push({ ...clone(log), seq: next.revision, created_at: log.received_at }); });
    },
    async receipt(_c: unknown, game: string, seat: 0 | 1, commandId: string, payload: object): Promise<boolean> {
      const row = (logs.get(game) ?? []).find(r => r.seat === seat && r.command_id === commandId);
      if (!row) return false;
      if (JSON.stringify(row.payload) !== JSON.stringify(payload)) throw new MatchServiceError('COMMAND_CONFLICT', 409, 'Command ID was used with different input');
      return true;
    },
    async commands(game: string, since?: number): Promise<LoggedCommand[]> {
      const list = (logs.get(game) ?? []).filter(r => r.seq > (since ?? 0) && r.kind !== 'start').slice(since === undefined ? -10 : -50);
      return list.map(r => ({ seq: r.seq, seat: r.seat, at: r.created_at.toISOString(),
        action: ['join', 'expire', 'decline'].includes(r.kind) ? { type: r.kind } : r.kind === 'computer' ? { type: 'computer', actions: r.actions! } : (r.payload as { action: never }).action } as LoggedCommand));
    },
    async hasJoined(game: string) { return (logs.get(game) ?? []).some(r => r.kind === 'join'); },
    async privacy() { return { presets: true, online: true, contact: true, rematch_pair: true, can_offer: true, avatar: null }; },
    async lockAccounts() {}, async friendTry() {}, async codeTry() {}, async toolTry() {},
    async now() { return new Date(); },
    async inviteExpired(_c: unknown, token: string) { const i = [...invites.values()].find(x => x.token_hash === token); return !i || i.expires_at.getTime() <= Date.now(); },
    async mayJoin() { return true; }, async unblocked() { return true; }, async takesInvites() { return true; }, async pairCount() { return 0; }, async pendingCount() { return 0; }, async namedCounts() { return { open: 0, day: 0, declined: 0, closed: 0 }; }, async startedToday() { return 0; }, async waitingRandom() { return false; }, async canSwitch() { return false; },
    async avatar() { return null; },
    async addInvite(c: Client, row: Omit<Invite, 'state' | 'expires_at'> & { expires_at: Date | string }) {
      c.changes.push(() => invites.set(row.token_hash, { ...row, expires_at: new Date(row.expires_at), state: 'open' }));
      return true;
    },
  };
  return { store, games, logs, invites, handles };
}

async function world(options: object = CLASSIC) {
  const memory = memoryStore(), service = new GameService(memory.store as unknown as PostgresMatchStore);
  const [alice, bob, carol] = [randomUUID(), randomUUID(), randomUUID()];
  memory.handles.set(alice, 'alice'); memory.handles.set(bob, 'bob'); memory.handles.set(carol, 'carol');
  const created = await service.create(alice, { kind: 'friend', colour: 'white', options, open_link: true });
  const token = created.invite!.token;
  return { ...memory, service, alice, bob, carol, gameId: created.game_id, token, created };
}
async function started(options: object = CLASSIC) {
  const w = await world(options);
  const joined = await w.service.join(w.bob, w.token);
  return { ...w, joined };
}
const turn = (expected_revision: number, actions: string[], command_id = randomUUID()) => ({ command_id, expected_revision, action: { type: 'turn', actions } });
const act = (expected_revision: number, action: object, command_id = randomUUID()) => ({ command_id, expected_revision, action });
const turns = (w: { logs: Map<string, { kind: string }[]> }, gameId: string) => w.logs.get(gameId)!.filter(r => r.kind === 'turn').length;
const code = (promise: Promise<unknown>) => promise.then(() => 'ok', (error: MatchServiceError) => error.code);

describe('crafted payloads: the protocol schemas refuse them before any game read', () => {
  const command = { command_id: 'c1', expected_revision: 2, action: { type: 'turn', actions: ['e2-e4'] } };
  it('accepts a plain turn and refuses extra fields, a spoofed seat or actor, and unknown action types', () => {
    expect(commandSchema.safeParse(command).success).toBe(true);
    for (const bad of [{ ...command, seat: 1 }, { ...command, actor_id: randomUUID() }, { ...command, action: { ...command.action, seat: 0 } },
      { ...command, action: { type: 'win' } }, { ...command, action: { type: 'say', preset: '<img src=x onerror=alert(1)>' } }, { ...command, action: { type: 'claim', reason: 'resign' } },
      { ...command, action: { type: 'rematch', choice: 'force' } }, { command_id: 'c1', action: command.action }, null, 'turn', []])
      expect(commandSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
  it('bounds the revision, the command ID and each move text', () => {
    for (const expected_revision of [-1, 1.5, 1101, '2', Number.NaN]) expect(commandSchema.safeParse({ ...command, expected_revision }).success).toBe(false);
    expect(commandSchema.safeParse({ ...command, expected_revision: 1100 }).success).toBe(true);
    for (const command_id of ['', 'x'.repeat(201), 'a\nb', 'a\u0000b', 42]) expect(commandSchema.safeParse({ ...command, command_id }).success).toBe(false);
    expect(commandSchema.safeParse({ ...command, command_id: 'x'.repeat(200) }).success).toBe(true);
    for (const actions of [[], Array(5).fill('e2-e4'), ['x'.repeat(121)], ['e2-e4\r'], [7]]) expect(commandSchema.safeParse({ ...command, action: { type: 'turn', actions } }).success, JSON.stringify(actions)).toBe(false);
    expect(draftSchema.safeParse({ expected_revision: 0, engine_fingerprint: 'sha256:' + 'a'.repeat(64), actions: Array(5).fill('e2-e4') }).success).toBe(false);
  });
  it('refuses a friend game with a setup position, and a ranked friend game', () => {
    expect(createSchema.safeParse({ kind: 'friend', options: CLASSIC, open_link: true }).success).toBe(true);
    expect(createSchema.safeParse({ kind: 'friend', options: CLASSIC, setup: { fen: '8/8/8/8/8/8/8/8 w - - 0 1' } }).success).toBe(false);
    expect(createSchema.safeParse({ kind: 'friend', mode: 'ranked' }).success).toBe(false);
    expect(createSchema.safeParse({ kind: 'friend', options: CLASSIC, recipient_handle: 'bob', open_link: true }).success).toBe(false);
    expect(inviteSchema.safeParse({ recipient_id: 'not-a-uuid' }).success).toBe(false);
  });
  it('11-card pool interop: 11 released cards pass; a short, repeated, unknown or oversized pool does not', () => {
    expect(optionsSchema.safeParse(ELEVEN).success).toBe(true);
    expect(createSchema.safeParse({ kind: 'friend', options: ELEVEN, open_link: true }).success).toBe(true);
    const bad = [DEAL_CARDS.slice(0, 3), [...DEAL_CARDS.slice(0, 10), DEAL_CARDS[0]], [...DEAL_CARDS.slice(0, 10), 'Teleport'], [...DEAL_CARDS, DEAL_CARDS[0]]];
    for (const cardPool of bad) expect(optionsSchema.safeParse({ ...ELEVEN, cardPool }).success, cardPool.join(',')).toBe(false);
  });
});

describe('display names and invite keys carry no markup', () => {
  it('the handle rule of the page is the database rule, and it refuses markup', () => {
    const page = /const FORMAT = \/(.+)\/;/.exec(read('src/account/profile.ts'))?.[1];
    const database = /profiles_handle_format check \(handle ~ '(.+)'\)/.exec(read('supabase/migrations/0005_accounts_v2.sql'))?.[1];
    expect(page).toBeTruthy(); expect(page).toBe(database);
    for (const handle of ['<script>', 'a"onmouseover=x', "o'neil", 'a&amp;b', 'ali ce', 'javascript:x']) expect(handleProblem(handle), handle).not.toBeNull();
  });
  it('refuses a malformed invitation before any lookup', async () => {
    const w = await world();
    for (const key of ['<script>alert(1)</script>', 'x'.repeat(42), 'x'.repeat(44), '../../etc/passwd', { token: w.token }, 123, null])
      expect(await code(w.service.join(w.bob, key)), String(key)).toBe('INVALID_INPUT');
  });
});

describe('Play a Friend: the real service under double sends and races', () => {
  it('11-card interop: a friend game with 11 cards starts on the join; both seats see the same 4-card deal', async () => {
    const w = await started(ELEVEN);
    const [white, black] = [await w.service.view(w.alice, w.gameId), await w.service.view(w.bob, w.gameId)];
    expect(white.status).toBe('playing'); expect(white.options!.cardPool).toHaveLength(11);
    expect(white.deal).toHaveLength(4); expect(white.deal!.every(card => ELEVEN.cardPool.includes(card))).toBe(true);
    expect(black.deal).toEqual(white.deal); expect(white.hands).toEqual([white.deal, white.deal]);
    // A card move that is not in the legal list (a card not in the hand) and a crafted move: the engine refuses each one.
    const letters = new Set(white.legal.filter(lan => lan.startsWith('!')).map(lan => lan[1]));
    const absent = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(letter => !letters.has(letter))!;
    for (const lan of [`!${absent}:e2`, `!${absent}`, 'e2-e5', 'e7-e5']) expect(await code(w.service.command(w.alice, w.gameId, turn(white.revision, [lan]))), lan).toBe('INVALID_MOVE');
    expect((await w.service.view(w.alice, w.gameId)).revision).toBe(white.revision);
  });

  it('a double click on Send with one command ID applies the turn once; a late resend gets the same answer', async () => {
    const w = await started(), revision = w.joined.revision, id = randomUUID();
    const [first, second] = await Promise.all([w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4'], id)), w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4'], id))]);
    expect(first.revision).toBe(revision + 1); expect(second.revision).toBe(revision + 1); expect(turns(w, w.gameId)).toBe(1);
    await w.service.command(w.bob, w.gameId, turn(revision + 1, ['e7-e5']));
    // The reply was lost: the resend after the opponent's move applies nothing.
    expect((await w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4'], id))).revision).toBe(revision + 2);
    expect(turns(w, w.gameId)).toBe(2);
    expect(await code(w.service.command(w.alice, w.gameId, turn(revision, ['d2-d4'], id)))).toBe('COMMAND_CONFLICT');
  });

  it('two sends with new IDs at one revision: one applies, the other is STALE_REVISION', async () => {
    const w = await started(), revision = w.joined.revision;
    const results = await Promise.all([code(w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4']))), code(w.service.command(w.alice, w.gameId, turn(revision, ['d2-d4'])))]);
    expect(results.sort()).toEqual(['STALE_REVISION', 'ok']); expect(turns(w, w.gameId)).toBe(1);
  });

  it('a move and a resign that race: one wins and the game state stays whole', async () => {
    const w = await started(), revision = w.joined.revision;
    const results = await Promise.all([code(w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4']))), code(w.service.command(w.bob, w.gameId, act(revision, { type: 'resign' })))]);
    expect(results.filter(r => r === 'ok')).toHaveLength(1); expect(results).toContain('STALE_REVISION');
    const view = await w.service.view(w.alice, w.gameId);
    expect(view.revision).toBe(revision + 1);
    // A second resign of the same seat cannot end the game twice.
    if (view.status === 'finished') expect(await code(w.service.command(w.bob, w.gameId, act(view.revision, { type: 'resign' })))).toBe('MATCH_TERMINAL');
  });

  it('refuses a move out of turn, a stale move, the computer action and a stranger, and writes nothing', async () => {
    const w = await started(), revision = w.joined.revision;
    expect(await code(w.service.command(w.bob, w.gameId, turn(revision, ['e7-e5'])))).toBe('WRONG_TURN');
    expect(await code(w.service.command(w.alice, w.gameId, act(revision, { type: 'computer' })))).toBe('WRONG_TURN');
    expect(await code(w.service.command(w.carol, w.gameId, turn(revision, ['e2-e4'])))).toBe('FORBIDDEN');
    expect(await code(w.service.view(w.carol, w.gameId))).toBe('FORBIDDEN');
    expect(await code(w.service.command(w.alice, 'not-a-game', turn(revision, ['e2-e4'])))).toBe('INVALID_INPUT');
    expect(await code(w.service.command(w.alice, w.gameId, { ...turn(revision, ['e2-e4']), seat: 1 }))).toBe('INVALID_INPUT');
    // Half a turn or more than one turn in one command.
    expect(await code(w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4', 'e7-e5'])))).toBe('INVALID_MOVE');
    expect(w.logs.get(w.gameId)!.length).toBe(revision);
    await w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4']));
    // A stale tab of the opponent: its move from before the change.
    expect(await code(w.service.command(w.bob, w.gameId, turn(revision, ['e7-e5'])))).toBe('STALE_REVISION');
    expect(turns(w, w.gameId)).toBe(1);
  });

  it('a double click on the invite link joins once; a third player and the host cannot take the seat', async () => {
    const w = await world();
    const [first, second] = await Promise.all([w.service.join(w.bob, w.token), w.service.join(w.bob, w.token)]);
    expect(first.seat).toBe(1); expect(second.seat).toBe(1); expect(second.revision).toBe(first.revision);
    expect(w.logs.get(w.gameId)!.filter(r => r.kind === 'join')).toHaveLength(1);
    expect(await code(w.service.join(w.carol, w.token))).toBe('INVITE_UNAVAILABLE');
    const other = await world();
    expect(await code(other.service.join(other.alice, other.token))).toBe('INVITE_UNAVAILABLE');
  });

  it('draw offers stop at 3, a seat cannot accept its own offer, and each preset goes once', async () => {
    const w = await started();
    let revision = w.joined.revision;
    expect(await code(w.service.command(w.alice, w.gameId, act(revision, { type: 'draw', choice: 'accept' })))).toBe('NOT_ALLOWED');
    for (let offer = 0; offer < 3; offer++) {
      revision = (await w.service.command(w.alice, w.gameId, act(revision, { type: 'draw', choice: 'offer' }))).revision;
      expect(await code(w.service.command(w.alice, w.gameId, act(revision, { type: 'draw', choice: 'accept' })))).toBe('NOT_ALLOWED');
      revision = (await w.service.command(w.bob, w.gameId, act(revision, { type: 'draw', choice: 'decline' }))).revision;
    }
    expect(await code(w.service.command(w.alice, w.gameId, act(revision, { type: 'draw', choice: 'offer' })))).toBe('NOT_ALLOWED');
    revision = (await w.service.command(w.bob, w.gameId, act(revision, { type: 'say', preset: 'good_luck' }))).revision;
    expect(await code(w.service.command(w.bob, w.gameId, act(revision, { type: 'say', preset: 'good_luck' })))).toBe('NOT_ALLOWED');
  });

  it('rematch: a double accept makes one new game; the old game links to it', async () => {
    const w = await started();
    const over = await w.service.command(w.bob, w.gameId, act(w.joined.revision, { type: 'resign' }));
    expect(over.status).toBe('finished');
    expect(await code(w.service.command(w.bob, w.gameId, act(over.revision, { type: 'rematch', choice: 'accept' })))).toBe('NOT_ALLOWED');
    const offered = await w.service.command(w.alice, w.gameId, act(over.revision, { type: 'rematch', choice: 'offer' }));
    const before = w.games.size;
    const results = await Promise.all([code(w.service.command(w.bob, w.gameId, act(offered.revision, { type: 'rematch', choice: 'accept' }))), code(w.service.command(w.bob, w.gameId, act(offered.revision, { type: 'rematch', choice: 'accept' })))]);
    expect(results.sort()).toEqual(['STALE_REVISION', 'ok']);
    expect(w.games.size).toBe(before + 1);
    const linked = (await w.service.view(w.alice, w.gameId)).rematch_game_id!;
    expect(w.games.has(linked)).toBe(true);
    expect((await w.service.view(w.bob, linked)).seat).toBe(0);
  });

  it('rematch: both players keep the army of the game before it, also in a second rematch, and get new cards', async () => {
    const w = await started({ ...DEFAULT_OPTIONS, arrangement: false, cards: true, cardPool: DEAL_CARDS }), first = w.games.get(w.gameId)!;
    const hands = new Set([first.deal!.join()]);
    let gameId = w.gameId, revision = w.joined.revision;
    for (let round = 0; round < 4; round++) {
      revision = (await w.service.command(w.bob, gameId, act(revision, { type: 'resign' }))).revision;
      revision = (await w.service.command(w.alice, gameId, act(revision, { type: 'rematch', choice: 'offer' }))).revision;
      gameId = (await w.service.command(w.bob, gameId, act(revision, { type: 'rematch', choice: 'accept' }))).rematch_game_id!;
      const next = w.games.get(gameId)!, view = await w.service.view(w.alice, gameId);
      expect(next.draw).toBe(first.draw);
      expect(next.snapshot!.fen.split('/')[0]).toBe(first.draw!.toLowerCase());
      expect(view.status).toBe('playing');
      hands.add(next.deal!.join()); revision = view.revision;
    }
    expect(hands.size).toBeGreaterThan(1);
  });

  it('a stale tab back after the deadline: its move ends the game on time and changes nothing else', async () => {
    const w = await started(), revision = w.joined.revision;
    await w.service.command(w.alice, w.gameId, turn(revision, ['e2-e4']));
    const game = w.games.get(w.gameId)!;
    game.deadline_at = new Date(Date.now() - 1000);
    expect(await code(w.service.command(w.bob, w.gameId, turn(revision + 1, ['e7-e5'])))).toBe('MATCH_TERMINAL');
    const view = await w.service.view(w.alice, w.gameId);
    // Black had not played a turn yet: a missed first turn cancels the game with no result.
    expect(view.status).toBe('aborted'); expect(view.result?.reason).toBe('no_start');
    expect(turns(w, w.gameId)).toBe(1);
  });

  it('reconnect: a read after a revision gives each missed command once, in order; a crafted revision is refused', async () => {
    const w = await started(), start = w.joined.revision;
    let revision = start;
    for (const [player, lan] of [[w.alice, 'e2-e4'], [w.bob, 'e7-e5'], [w.alice, 'Ng1-f3']] as const) revision = (await w.service.command(player, w.gameId, turn(revision, [lan]))).revision;
    const missed = await w.service.view(w.bob, w.gameId, start);
    expect(missed.last_commands.map(c => c.seq)).toEqual([start + 1, start + 2, start + 3]);
    expect(missed.last_commands.map(c => c.action.type === 'turn' && c.action.actions[0])).toEqual(['e2-e4', 'e7-e5', 'Ng1-f3']);
    expect(missed.rules).toBeUndefined(); expect(missed.legal.length).toBeGreaterThan(0);
    for (const since of [-1, 1.5, 1101]) expect(await code(w.service.view(w.bob, w.gameId, since))).toBe('INVALID_INPUT');
  });

  it('a random invitation token or a hash of another token finds no seat', async () => {
    const w = await world();
    expect(await code(w.service.join(w.bob, randomBytes(32).toString('base64url')))).toBe('INVITE_UNAVAILABLE');
    expect(await code(w.service.join(w.bob, { invite_id: hash(w.token) }))).toBe('INVITE_UNAVAILABLE');
  });
});
