/** The one write path for online games (report part 03, section 5.2). Actor IDs come from verified identity, never from input. */
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createMatch, createPinnedMatch, loadMatch, MatchError, type MatchSnapshot } from './index';
import { commandSchema, createSchema, draftSchema, MAX_REVISION, TURN_ACTIONS, type Command, type CreationMode, type RatingPolicy, type CreateOptions, type DraftPosition, type DraftPreview, type EndReason, type InboxEntry, type Invite, type JoinPreview, type Lobby, type Seat, type SeatAction, type Surface, type View } from './protocol';
import { inviteName, MatchServiceError, PostgresMatchStore, privateRename, unblocked, type Game, type Log, type Player } from './store';
import { INVITE_NOTICES } from './invite-notices';
import { inviteSchema, friendsSchema, invitationsSchema, type InvitationRow, type InvitationPage, type Friend, type FriendsPage } from './protocol';
import { diagnostic } from '../plugin/diagnostics';
import { ONLINE_PROMOTION } from '../rules/readings';
import { sharedPromotion } from './readers';
import { MATCH_PARTS, type MatchParts } from './parts';
import { wireFen } from '../rules/wire-fen';
import { buildSetup, RANKED_OPTIONS, defaultChoice, draw, seatChoicesNeeded, switches, setupAdmission, validateChoice } from './setup';
import type { HistoryPage, PlayerRecord } from './protocol';
import { gameHistory, gameOutcome, opponentRating, playerRecord, recordResult } from './results';
import { setArchiveOwner } from './archive-visibility';
import { scheduleCount, type FunnelWriter } from '../diagnostics/funnel-server';
import type { ClaimReply, GuestReply } from './protocol';
export { MatchServiceError } from './store';

const DAY = 86_400_000, FIRST_TURN_DAYS = 3, DRAW_OFFERS = 3, LIMIT = 1000; // the last revision in play
// Each start receipt on an open game takes one of its revisions: Find with new command IDs on your own open game stops here, so play keeps its revisions.
const START_RECEIPTS = 20;
// The same for an unready setup choice: past this revision only Ready is open, so setup cannot spend the revisions of play.
const SETUP_REVISIONS = 100;
// The engine keeps at most this many actions (worker.ts MAX_COMMANDS, the same in every released bundle). A copy: a worker.ts change makes a new engine fingerprint.
const ENGINE_ACTIONS = 1000;
/** The most open invitations by name of one player, to all players together. */
export const NAMED_INVITES = 10, NAMED_INVITES_A_DAY = 40;
/** The most games that one account starts in 24 hours. */
export const STARTS_A_DAY = 200;
export const FRIEND_CODE_DAYS = 7; // a friend code in a game against a person (owner, 2026-10-11)
// The one time for each move in a game against a person; there is no speed or days choice (owner, 2026-10-24; F-031). Older games keep 1 or 7.
export const TURN_DAYS = 3 as const;
export const UNFINISHED = 'This turn is not finished. Send the whole turn in one command.';
const ENGINE_REJECTS = ['Illegal or ambiguous move', 'Match terminal', 'Match history limit reached', 'Stale revision', 'Command ID conflict', 'Malformed command'];
const CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const fail = (code: MatchServiceError['code'], status: number, message: string): never => { throw new MatchServiceError(code, status, message); };
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
/** The game ID of a player's start command (a version 8 UUID): a resent Create or Find makes no second game. */
function startId(actor: string, commandId: string): string {
 const h = hash(`start:${actor}:${commandId}`);
 return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) & 3]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
/** Serializes the starts with one command ID: a Create and a Find with that ID cannot both write a receipt. */
async function startLock(client: Parameters<PostgresMatchStore['save']>[0], actor: string, commandId: string): Promise<void> {
 await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`start:${actor}:${commandId}`]);
}
/** Ranked opens only on the staging server (plan D2; ticket 67). Production keeps 'ranked' in the tool schema and refuses it here. */
export const RANKED_UNAVAILABLE = 'Ranked is not available. Play a Casual game.';
function requireRanked(): void { if (process.env.KINGDOWN_STAGE !== 'staging') fail('RANKED_UNAVAILABLE', 409, RANKED_UNAVAILABLE); }
function canonicalCreate(input: CreateOptions): CreateOptions {
 if (input.mode === 'ranked') requireRanked();
 return input.mode === 'ranked' ? { ...input, colour: 'random', options: RANKED_OPTIONS } : input;
}
/** A start's input with its defaults. The start receipt keeps it; a resend with other input is COMMAND_CONFLICT.
 * Recipient fields use digests so receipts do not keep raw player data.
 * Speed and days come from the kind; they stay in the key, so the receipts of older starts still match.
 * The sender's king is in the key only when it came: a start with no king keeps the older key. */
export function startKey(input: CreateOptions, anyRules = false) {
 const speed: View['speed'] = input.kind === 'solo' ? 'live' : 'daily';
 return { mode: input.mode ?? 'casual', kind: input.kind, speed, days_per_move: speed === 'daily' ? TURN_DAYS : null, colour: input.colour ?? 'white', level: input.level ?? 'club', options: input.options ?? null, setup: input.setup ?? null, any_rules: anyRules, ...(input.recipient_id && { recipient_id_hash: hash(input.recipient_id) }), ...(input.recipient_handle && { recipient_handle_hash: hash(input.recipient_handle.trim().toLowerCase()) }), ...(input.king && { king: input.king }) };
}
type StartKey = ReturnType<typeof startKey>;
export function id(value: unknown): string { return typeof value === 'string' && uuid.test(value) ? value.toLowerCase() : fail('INVALID_INPUT', 400, 'Expected a UUID'); }
export function parse<T>(schema: z.ZodType<T>, input: unknown): T { const result = schema.safeParse(input); return result.success ? result.data : fail('INVALID_INPUT', 400, 'Invalid input'); }
/** A guest seat's actor (migration 0028): the ID of the live guest_seats row that the API found by the hash of the
 * X-Kingdown-Seat key. Never input. An account is a plain user ID; the kind is in the type, never in the UUID. */
export interface GuestActor { guest: string }
export type Actor = string | GuestActor;
/** The seat key that the browser makes: 32 random bytes, base64url. */
export const SEAT_KEY = /^[A-Za-z0-9_-]{43}$/;
export const GUEST_GAMES = 3, GUEST_SEAT_DAYS = 30;
/** New guest seats that one host's links make in one hour (spec, Rules): one account cannot spend the global budget. */
export const GUEST_HOST_SEATS = 40;
const SEAT_INVALID = 'This guest seat is not valid. Open the invitation again, or sign in.';
const ACCOUNT_NEEDED = 'Sign in to play again with this player.';
const actorOf = (actor: Actor): Actor => typeof actor === 'string' ? id(actor) : { guest: id(actor.guest) };
const accountOf = (actor: Actor) => typeof actor === 'string' ? actor : null;
function seatOf(game: Game, actor: Actor): Seat {
 return game.players.find(p => typeof actor === 'string' ? p.user_id === actor : !!p.guest_id && p.guest_id === actor.guest)?.seat ?? fail('FORBIDDEN', 403, 'You do not have a seat in this game');
}
const ADJECTIVES = ['bold', 'brave', 'calm', 'keen', 'swift', 'quiet', 'merry', 'proud', 'wise', 'lucky', 'eager', 'noble', 'rapid', 'witty', 'jolly', 'sunny', 'grand', 'clever'];
const NOUNS = ['ogre', 'owl', 'fox', 'hawk', 'lynx', 'otter', 'raven', 'wolf', 'bear', 'crow', 'heron', 'moose', 'badger', 'falcon', 'tiger', 'eagle', 'panda', 'whale'];
/** A name in the handle format (src/account/profile.ts FORMAT), for example bold-ogre-k7m2. */
export function guestName(): string {
 const tail = Array.from({ length: 4 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');
 return `${ADJECTIVES[randomInt(ADJECTIVES.length)]}-${NOUNS[randomInt(NOUNS.length)]}-${tail}`;
}
const colour = (seat: Seat) => seat === 0 ? 'white' : 'black';
const other = (seat: Seat) => (1 - seat) as Seat;
/** The next revision of a game, for one change to edit. */
function step(game: Game): Game { return { ...game, revision: game.revision + 1, players: [{ ...game.players[0] }, { ...game.players[1] }] }; }
/** No room for the next whole turn, in the revisions or in the engine history: the turn that fills it ends the game as a draw. */
const full = (game: Game) => game.revision >= LIMIT || game.snapshot!.revision > ENGINE_ACTIONS - TURN_ACTIONS;
function actionOf(game: Game, seat: Seat): SeatAction { return game.status === 'playing' ? (game.turn === seat ? 'ready' : 'waiting') : game.status === 'setup' ? (game.players[seat].ready ? 'waiting' : 'ready') : game.status === 'waiting' ? 'waiting' : 'done'; }

/** Refuses what the seat may not do now. True when a Daily deadline has passed: the game then ends on time instead. */
function check(game: Game, seat: Seat, { expected_revision, action }: Command, at: Date, switchOpen = false): boolean {
 if (game.revision !== expected_revision) fail('STALE_REVISION', 409, 'The game changed; reload before you act');
 if (action.type === 'rematch') {
  if (game.revision >= MAX_REVISION) fail('MATCH_LIMIT', 409, 'Match history limit reached');
  if (game.status !== 'finished' || game.rematch_game_id || game.players.some(p => !p.user_id && !p.guest_id && !p.computer) || (game.kind === 'solo' ? action.choice !== 'offer' : action.choice === 'offer' ? game.rematch_offer !== null : game.rematch_offer !== other(seat))) fail('NOT_ALLOWED', 409, 'No rematch is available now');
  return false;
 }
 if (game.status === 'finished' || game.status === 'aborted') fail('MATCH_TERMINAL', 409, 'The game has ended');
 if (game.status === 'waiting' && action.type !== 'abort') fail('WAITING', 409, 'Waiting for the other player');
 const expired = game.status === 'setup' ? !!game.setup_deadline_at && game.setup_deadline_at <= at : game.status === 'playing' && !!game.deadline_at && game.deadline_at <= at;
 if (action.type === 'claim' && (game.status !== 'playing' || !expired || game.turn === seat)) fail('NOT_ALLOWED', 409, 'There is no missed deadline to claim');
 if (expired) return true;
 if (game.status === 'setup' && action.type !== 'choose' && action.type !== 'abort' || action.type === 'choose' && (game.status !== 'setup' || game.players[seat].ready)) fail('NOT_ALLOWED', 409, 'This action is not available during setup');
 if (action.type === 'choose' && !action.ready && game.revision >= SETUP_REVISIONS) fail('RATE_LIMITED', 429, 'Too many setup changes in this game. Mark your seat Ready.');
 // The last revision is kept for a turn or the end of the game: a turn that fills the history ends the game as a draw (full), so the player to move can always play.
 if (game.revision >= LIMIT - 1 && !['turn', 'computer', 'resign', 'abort'].includes(action.type) && !(action.type === 'draw' && action.choice === 'accept')) fail('MATCH_LIMIT', 409, 'Match history limit reached');
 const me = game.players[seat], offer = game.draw_offer;
 if (action.type === 'turn' && game.turn !== seat || action.type === 'computer' && !game.players[game.turn].computer) fail('WRONG_TURN', 403, 'This operation is not permitted on the current turn');
 // Abort stays open until each side has completed its first turn (turns, not actions: Haste).
 if (action.type === 'abort' && game.status === 'playing' && game.players.every(p => p.turns_played > 0) && !switchOpen) fail('NOT_ALLOWED', 409, 'Abort is open only before each side has played a turn');
 if (action.type === 'draw' && (game.kind === 'solo' || (action.choice === 'offer' ? offer !== null || me.draw_offers >= DRAW_OFFERS : offer !== other(seat)))) fail('NOT_ALLOWED', 409, 'No draw offer is possible now');
 if (action.type === 'say' && (game.kind === 'solo' || me.said.includes(action.preset))) fail('NOT_ALLOWED', 409, 'Each preset message goes once in each game');
 return false;
}
function end(game: Game, result: Game['result'], reason: EndReason, at: Date): void {
 Object.assign(game, { status: reason === 'abort' || reason === 'no_start' ? 'aborted' : 'finished', result, end_reason: reason, finished_at: at, moves: game.snapshot?.history ?? [], draw_offer: null, deadline_at: null, deadline_kind: null, setup_deadline_at: null });
}
/** A missed Daily deadline: no first turn cancels the game; a later turn loses on time. */
function expire(game: Game, at: Date): void {
 if (game.status === 'setup' || game.deadline_kind === 'first_turn') end(game, null, 'no_start', at); else end(game, colour(other(game.turn)), 'timeout', at);
}
/** The turn is now `game.turn`'s: a Daily game sets its deadline. */
function turnTo(game: Game, at: Date): void {
 if (game.kind === 'solo' || game.speed !== 'daily' || game.status !== 'playing') return;
 const next = game.players[game.turn], first = next.turns_played === 0;
 game.deadline_kind = first ? 'first_turn' : 'move';
 game.deadline_at = new Date(at.getTime() + (first ? FIRST_TURN_DAYS : game.days_per_move!) * DAY);
}
/** Every seat's action state follows the engine turn; an ended game frees both seats. */
function settle(game: Game, at: Date): void {
 for (const p of game.players) { p.action = actionOf(game, p.seat); if (p.action === 'done' && p.active) { p.active = false; p.ended_at = at; } }
}
interface Played { actions: string[]; state: string; snapshot: MatchSnapshot }
/** Applies a turn's actions in the game's engine worker, all or nothing. Runs before the lock. */
async function play(game: Game, mover: Seat, lans: string[] | 'computer', engineId: (index: number) => string): Promise<Played> {
 let match;
 try { match = await loadMatch(game.state!); }
 catch (error) { if (error instanceof MatchError && error.code === 'MATCH_INCOMPATIBLE') fail('MATCH_INCOMPATIBLE', 409, 'This saved game uses a different game version. Start a new game to continue playing.'); throw error; }
 try {
  const actions = lans === 'computer' ? [await match.chooseMove(game.options ? { level: game.level, maxTimeMs: 2500 } : { maxTimeMs: 250, maxDepth: 6 })] : lans;
  let snapshot = game.snapshot!;
  for (const [index, lan] of actions.entries()) {
   // One command is one side's turn: an action after the turn passed is refused with the whole command.
   if (snapshot.status !== 'playing' || snapshot.turn !== mover) fail('INVALID_MOVE', 400, 'This move is no longer available. Reload and choose a move.');
   snapshot = await match.apply({ id: engineId(index), expectedRevision: snapshot.revision, lan });
  }
  // A player's command is a whole turn (W7 ticket 06). The computer still plays one action for each call.
  if (lans !== 'computer' && snapshot.status === 'playing' && snapshot.turn === mover) fail('INVALID_MOVE', 400, UNFINISHED);
  return { actions, state: await match.exportSave(), snapshot };
 } catch (error) {
  if (error instanceof MatchServiceError) throw error;
  if (error instanceof MatchError && ENGINE_REJECTS.includes(error.message)) fail('INVALID_MOVE', 400, 'This move is no longer available. Reload and choose a move.');
  return fail('UNAVAILABLE', 503, 'The game worker is unavailable. Retry.');
 } finally { await match.close(); }
}

export class GameService {
 /** `funnel` writes the invite loop counts after each commit (migration 0027); it never fails a request. */
 constructor(readonly store: PostgresMatchStore, private readonly inviteSecret = process.env.KINGDOWN_INTERNAL_SECRET, private readonly funnel?: FunnelWriter, readonly parts: Readonly<MatchParts> = MATCH_PARTS) {}
 /** The same service over another store: the daily job gives its game commands a time bound this way (src/online/budget.ts). */
 withStore(store: PostgresMatchStore): GameService { return new GameService(store, this.inviteSecret, this.funnel, this.parts); }
 private count(event: Parameters<FunnelWriter>[0]): void {
  const write = this.funnel;
  if (write) scheduleCount(write, event, 'friend');
 }
 private codeHash(code: string): string {
  const secret = this.inviteSecret;
  if (!secret || secret.length < 32) return fail('UNAVAILABLE', 503, 'Invitation codes are unavailable. Try again later.');
  return createHmac('sha256', secret).update('kingdown:invite-code:').update(code).digest('hex');
 }
 /** With a command ID, a resent Create (the reply was lost or late) gets the first game; other input is COMMAND_CONFLICT.
  * `surface` marks the start receipt: 'muse' marks a game played through Muse (migration 0024 deletes those on a disconnect). */
 async create(actor: string, input: unknown, commandId?: string, surface: Surface | null = null, reads = 0): Promise<View> {
  actor = id(actor); const options = canonicalCreate(parse(createSchema, input)), key = startKey(options);
  if (options.king && !this.parts.kingWithInvite) fail('INVALID_INPUT', 400, 'Invalid input');
  if (options.kind === 'friend' && !await this.store.linksOpen()) this.unavailable();
  if ((options.recipient_id || options.recipient_handle) && !await this.store.contactOpen()) this.unavailable();
  if (options.level && !options.options) fail('INVALID_INPUT', 400, 'A Bot level needs game options');
  if (options.kind !== 'solo') await this.requireHandle(actor);
  const done = commandId === undefined ? undefined : await this.started(undefined, actor, commandId, key, options.mode === undefined);
  if (done) return done;
  if (options.kind === 'friend' && (options.recipient_id || options.recipient_handle || options.open_link)) await this.store.friendTry(actor, options.recipient_handle !== undefined);
  const game = await this.newGame(actor, options, reads, commandId === undefined ? randomUUID() : startId(actor, commandId));
  settle(game, game.created_at);
  const made = await this.store.transaction(async client => {
   if (commandId !== undefined) await startLock(client, actor, commandId);
   const done = commandId === undefined ? undefined : await this.started(client, actor, commandId, key, options.mode === undefined);
   if (done) return done;
   const send = options.kind === 'friend' && !!(options.recipient_id || options.recipient_handle || options.open_link);
   const recipient = send ? await this.recipient(client, actor, options) : null;
   await this.store.lockAccounts(client, [actor, recipient]);
   if (options.kind !== 'solo') await this.requireHandle(actor, client);
   await this.dayLimit(client, actor);
   // `find` gives the player's own open table again. More of them would stand before the tables of other players.
   if (options.kind === 'random' && await this.store.waitingRandom(client, actor, game.rating_policy)) fail('NOT_ALLOWED', 409, 'You already have an open game. Wait for a player, or cancel it.');
   if (send) await this.checkSend(client, actor, recipient);
   if (!await this.store.insert(game, client)) return this.view(actor, game.id);
   const invite = send ? await this.issue(client, game, actor, recipient) : undefined;
   const view = commandId === undefined ? await this.render(game, seatOf(game, actor), { client, rules: true }) : await this.receipt(client, game, actor, commandId, key, surface);
   return { ...view, ...(invite && { invite }) };
  });
  if (made.invite && !made.invite.recipient_id) this.count('challenge_made');
  return made;
 }
 /** The game that this start command ID already made, joined or reused, or undefined. Other input is COMMAND_CONFLICT.
  * A start from before start receipts has no input to compare: a Find's join row keeps {}, and a made game has no row but has the derived ID. */
 private async started(client: Parameters<PostgresMatchStore['save']>[0] | undefined, actor: string, commandId: string, key: StartKey, legacyRetry: boolean): Promise<View | undefined> {
  const db = client ?? this.store.pool;
  const row = (await db.query(`select c.game_id,(c.payload=$3::jsonb or $4 and (c.payload=$3::jsonb-'mode' or c.kind='join' and c.payload='{}'::jsonb and $3::jsonb->>'kind'='random')) as same from public.game_players p join public.game_commands c
   on c.game_id=p.game_id and c.seat=p.seat and c.command_id=$2 and c.kind in ('start','join') where p.user_id=$1 limit 1`, [actor, commandId, JSON.stringify(key), legacyRetry])).rows[0]
   ?? (await db.query("select id as game_id,($2 and rating_policy='legacy') as same from public.games where id=$1", [startId(actor, commandId), legacyRetry])).rows[0];
  if (!row) return;
  if (!row.same) fail('COMMAND_CONFLICT', 409, 'Command ID was used with different input');
  // The full read, as view() gives: the reply keeps the move history.
  const game = await this.store.load(row.game_id, { client, state: true });
  return this.render(game, seatOf(game, actor), { client, rules: true });
 }
 /** Writes the start receipt on a game that a start made or reused: a 'start' row with the command ID and the input. */
 private async receipt(client: Parameters<PostgresMatchStore['save']>[0], game: Game, actor: string, commandId: string, key: StartKey, surface: Surface | null = null): Promise<View> {
  if (game.revision >= START_RECEIPTS) fail('RATE_LIMITED', 429, 'Too many starts on this open game. Wait for an opponent, or cancel the game.');
  const next = step(game), seat = seatOf(game, actor);
  await this.write(client, game, next, { seat, actor_id: actor, command_id: commandId, kind: 'start', payload: key, actions: null, surface, received_at: new Date() });
  return this.render(next, seat, { client, rules: true });
 }
 /** `army` is the drawn army of the game before a rematch: both sides keep it, and the cards are dealt anew, as in a rematch with the Bot. */
 private async newGame(actor: string, input: CreateOptions, reads = 0, gameId: string = randomUUID(), army: string | null = null): Promise<Game> {
  const { speed, days_per_move: days } = startKey(input), options = input.options ?? null;
  const seat: Seat = input.colour === 'black' ? 1 : input.colour === 'random' ? randomInt(2) as Seat : 0;
  const at = new Date(), solo = input.kind === 'solo';
  const fresh = options ? draw(options, () => Math.random()) : null, drawn = fresh && army ? { ...fresh, army } : fresh, needs = options && Object.values(seatChoicesNeeded(options)).some(Boolean);
  const player = (s: Seat): Player => ({ seat: s, user_id: s === seat ? actor : null, computer: solo && s !== seat, handle_at_start: null, handle: null, power: 'none',
   choice: options ? defaultChoice(options, drawn!, s, Math.random, solo && s !== seat) : null, ready: !!options && (solo && s !== seat || !needs),
   action: 'waiting', turns_played: 0, draw_offers: 0, said: [], last_seen_at: s === seat ? at : null, last_seen_ms: s === seat ? 0 : null, last_surface: null, active: true, ended_at: null });
  const powers = options?.kingPowers ?? false;
  // An older rematch can start straight from its stored setup. Only the options
  // flow will replace a promotion offer with a playable setup before starting.
  const setup = !solo && options ? { offer: sharedPromotion(ONLINE_PROMOTION, reads) } : input.setup ?? {};
  const game: Game = {
   id: gameId, rating_policy: input.mode === 'ranked' ? 'ranked-v1' : 'casual', kind: input.kind, speed, days_per_move: days, category: `${speed}${days ? `-${days}d` : ''}/${powers ? 'powers' : 'no-powers'}/${options?.cards ? 'cards' : 'no-cards'}`,
   readings: powers || options?.cards ? 'POWERS_BALANCED' : null, colour_rule: input.colour ?? 'white', engine_fingerprint: null, setup, rules: null,
   setup_admission: options ? setupAdmission(options) : null, options, draw: drawn?.army ?? null, deal: drawn?.hand ?? null, level: input.level ?? 'club', setup_deadline_at: null, rematch_offer: null, rematch_game_id: null,
   status: solo ? needs ? 'setup' : 'playing' : 'waiting', result: null, end_reason: null, turn: 0, revision: 0, draw_offer: null, state: null, snapshot: null,
   deadline_at: null, deadline_kind: null, moves: null, created_by: actor, created_at: at, started_at: null, finished_at: null, updated_at: at,
   players: [player(0), player(1)],
  };
  if (options) {
   if (input.king) {
    // The sender chose the king with the invite: that seat is ready, so the friend's Ready starts the game. A sender who lines up the pieces still has that to do.
    const choice = { king: input.king, order: drawn!.army }, error = validateChoice(options, drawn!, choice, game.setup_admission!);
    if (error) fail('INVALID_INPUT', 400, error);
    Object.assign(game.players[seat], { choice, ready: !seatChoicesNeeded(options).order });
   }
   let probe;
   try {
    probe = await createMatch(buildSetup(options, drawn!, [game.players[0].choice!, game.players[1].choice!], game.setup_admission!));
    game.engine_fingerprint = JSON.parse(await probe.exportSave()).engine;
   } catch { fail('UNAVAILABLE', 503, 'The game worker is unavailable. Retry.'); }
   finally { await probe?.close(); }
  }
  if (!options || solo && !needs) await this.start(game, at);
  return game;
 }
 private async start(game: Game, at: Date): Promise<void> {
  if (game.options) {
   if (!game.engine_fingerprint || !game.setup_admission) fail('MATCH_INCOMPATIBLE', 409, 'This unfinished setup has no fixed game version.');
   const promotion = ONLINE_PROMOTION === 'lineup' ? game.setup.offer : undefined;
   game.setup = buildSetup(game.options, { army: game.draw!, hand: game.deal! }, [game.players[0].choice!, game.players[1].choice!], game.setup_admission!);
   if (promotion) game.setup.promotion = promotion;
  }
  let match;
  try {
   match = game.options ? await createPinnedMatch(game.setup, game.engine_fingerprint!) : await createMatch(game.setup);
   const snapshot = await match.snapshot(), state = await match.exportSave(), powers = snapshot.rules.kings.some(Boolean), balanced = powers || snapshot.rules.hands.some(h => h.length);
   Object.assign(game, { snapshot, state, rules: snapshot.rules, turn: snapshot.turn, engine_fingerprint: JSON.parse(state).engine, setup_deadline_at: null });
   if (game.status !== 'waiting') Object.assign(game, { status: 'playing', started_at: at });
   if (!game.options) Object.assign(game, { readings: balanced ? 'POWERS_BALANCED' : null, category: `${game.speed}${game.days_per_move ? `-${game.days_per_move}d` : ''}/${powers ? 'powers' : 'no-powers'}/no-cards` });
   for (const p of game.players) p.power = snapshot.rules.kings[p.seat]?.power ?? 'none';
  } catch (error) {
   if (error instanceof MatchError && error.code === 'MATCH_INCOMPATIBLE') fail('MATCH_INCOMPATIBLE', 409, 'This unfinished setup uses an unavailable game version.');
   if (error instanceof MatchError && /^(Malformed |Noncanonical FEN|Unsupported or malformed power state|Private card data unsupported)/.test(error.message)) fail('INVALID_INPUT', 400, 'Invalid game setup');
   fail('UNAVAILABLE', 503, 'The game worker is unavailable. Retry.');
  } finally { await match?.close(); }
 }
 private async enterSetup(game: Game, at: Date): Promise<void> {
  if (!game.options || game.snapshot) { Object.assign(game, { status: 'playing', started_at: at }); return; }
  if (!game.engine_fingerprint || !game.setup_admission) fail('MATCH_INCOMPATIBLE', 409, 'This unfinished setup has no fixed game version.');
  game.status = 'setup';
  if (game.players.every(p => p.ready)) await this.start(game, at);
  else game.setup_deadline_at = new Date(at.getTime() + FIRST_TURN_DAYS * DAY);
 }
 /** Records the actor's seat activity at most once each 30 seconds. A read (view) never writes. */
 async seen(actor: Actor, gameId: string): Promise<void> {
  actor = actorOf(actor); gameId = id(gameId);
  seatOf(await this.store.load(gameId), actor);
  await this.store.seen(gameId, actor);
 }
 /** One seat's view. Read-only. */
 async hasAccountSeat(actor: string, gameId: string): Promise<boolean> {
  return !!(await this.store.pool.query('select from public.game_players where game_id=$1 and user_id=$2', [id(gameId), id(actor)])).rowCount;
 }
 async view(actor: Actor, gameId: string, since?: number): Promise<View> {
  actor = actorOf(actor); gameId = id(gameId);
  if (since !== undefined && !(Number.isInteger(since) && since >= 0 && since <= MAX_REVISION)) fail('INVALID_INPUT', 400, 'Invalid revision');
  // A full read also loads the engine save: its initial position starts the move history.
  const game = await this.store.load(gameId, { state: since === undefined });
  return this.render(game, seatOf(game, actor), { since, rules: since === undefined });
 }
 /** A private draft read: the disposable worker changes, the stored game does not. */
 async previewDraft(actor: Actor, gameId: string, input: unknown): Promise<DraftPreview> {
  actor = actorOf(actor); gameId = id(gameId);
  const { expected_revision, engine_fingerprint, actions } = parse(draftSchema, input);
  const game = await this.store.load(gameId, { state: true }), seat = seatOf(game, actor);
  if (game.revision !== expected_revision) fail('STALE_REVISION', 409, 'The game changed; reload before you act');
  if (!game.state || !game.snapshot || game.engine_fingerprint !== engine_fingerprint || JSON.parse(game.state).engine !== engine_fingerprint) fail('MATCH_INCOMPATIBLE', 409, 'This game implementation is unavailable');
  if (game.status !== 'playing') fail('NOT_ALLOWED', 409, 'This game is not in play');
  if (game.turn !== seat) fail('WRONG_TURN', 403, 'This operation is not permitted on the current turn');
  let match;
  try { match = await loadMatch(game.state!); }
  catch (error) { if (error instanceof MatchError && error.code === 'MATCH_INCOMPATIBLE') fail('MATCH_INCOMPATIBLE', 409, 'This game implementation is unavailable'); return fail('UNAVAILABLE', 503, 'The game worker is unavailable. Retry.'); }
  try {
   let snapshot = await match.snapshot();
   const positions: DraftPosition[] = [];
   const keep = () => positions.push({ fen: wireFen(snapshot.fen), status: snapshot.status, turn: snapshot.turn, in_check: snapshot.inCheck, moves: snapshot.moves });
   keep();
   for (const lan of actions) {
    if (snapshot.status !== 'playing' || snapshot.turn !== seat) fail('INVALID_MOVE', 400, 'This turn is already complete');
    snapshot = await match.apply({ id: `preview-${randomUUID()}`, expectedRevision: snapshot.revision, lan });
    keep();
   }
   return { game_id: gameId, revision: expected_revision, engine_fingerprint, actions, positions };
  } catch (error) {
   if (error instanceof MatchServiceError) throw error;
   if (error instanceof MatchError && ENGINE_REJECTS.includes(error.message)) fail('INVALID_MOVE', 400, 'This move is not available. Choose another move.');
   return fail('UNAVAILABLE', 503, 'The game worker is unavailable. Retry.');
  } finally { await match.close(); }
 }
 /** The actor's active games: your turn first, then the nearest deadline. */
 async inbox(actor: string): Promise<InboxEntry[]> { return this.store.inbox(id(actor)); }
 async lobby(actor: string): Promise<Lobby> {
  actor = id(actor);
  const [games, count] = await Promise.all([this.store.lobby(actor), this.store.activeCount()]);
  return { games, ...(count >= 10 && { active_count: count }) };
 }
 private async requireHandle(actor: string, client: Parameters<PostgresMatchStore['privacy']>[0] = this.store.pool): Promise<void> {
  if (!(await client.query('select handle from public.profiles where id=$1', [actor])).rows[0]?.handle) fail('HANDLE_NEEDED', 409, 'Pick a handle before you play another person');
 }
 async accept(actor: string, gameId: string, ratingPolicy?: RatingPolicy, reads = 0): Promise<View> {
  actor = id(actor); gameId = id(gameId);
  await this.requireHandle(actor);
  const before = await this.store.load(gameId);
  if (before.rating_policy === 'ranked-v1') requireRanked();
  if (ratingPolicy !== before.rating_policy && !(ratingPolicy === undefined && before.rating_policy === 'legacy')) fail('MATCH_INCOMPATIBLE', 409, 'Choose this game policy before you accept the seat');
  const prepared = before.status === 'waiting' ? await this.prepareEntry(before, reads) : undefined;
  return this.store.transaction(async client => {
   await this.store.lockAccounts(client, [actor, before.created_by]);
   await this.requireHandle(actor, client);
   const game = await this.store.load(gameId, { client, lock: true });
   if (game.rating_policy === 'ranked-v1') requireRanked();
   if (ratingPolicy !== game.rating_policy && !(ratingPolicy === undefined && game.rating_policy === 'legacy')) fail('MATCH_INCOMPATIBLE', 409, 'Choose this game policy before you accept the seat');
   return this.acceptSeat(client, game, actor, undefined, undefined, undefined, prepared);
  });
 }
 /** Takes the oldest open game in the same policy with the same five switches (`anyRules` broadens only the switches), else opens a new table.
  * With a command ID, a resent Find gets the game that the first send opened, joined or reused; other input is COMMAND_CONFLICT. */
 async find(actor: string, options: unknown, colour?: unknown, commandId?: string, anyRules = false, mode?: CreationMode, reads = 0): Promise<View> {
  actor = id(actor); const input = canonicalCreate(parse(createSchema, { kind: 'random', options, colour, mode })), key = startKey(input, anyRules === true);
  if (input.mode === 'ranked' && anyRules) fail('INVALID_INPUT', 400, 'Ranked uses the fixed ranked rules');
  const ratingPolicy = input.mode === 'ranked' ? 'ranked-v1' : 'casual';
  const gameId = commandId === undefined ? randomUUID() : startId(actor, commandId), wanted = key.any_rules ? undefined : switches(input.options!);
  const prepared = new Map<string, Game>();
  const seek = (made?: Game) => this.store.transaction(async client => {
   // An empty lobby has no row to lock. The search lock stays first.
   await client.query('select pg_advisory_xact_lock(7007008)');
   if (commandId !== undefined) await startLock(client, actor, commandId);
   const done = commandId === undefined ? undefined : await this.started(client, actor, commandId, key, mode === undefined);
   if (done) return done;
   await this.requireHandle(actor, client);
   const own = (await client.query(`select id from public.games where created_by=$1 and kind='random' and status='waiting' and created_at>statement_timestamp()-interval '24 hours'
    and ($2::jsonb is null or options @> $2::jsonb) and rating_policy=$3 order by created_at,id limit 1`, [actor, wanted ?? null, ratingPolicy])).rows[0];
   if (own) {
    await this.store.lockAccounts(client, [actor]);
    const game = await this.store.load(own.id, { client, lock: true });
    if (game.status !== 'waiting') return;
    return commandId === undefined ? this.render(game, seatOf(game, actor), { client, rules: true }) : this.receipt(client, game, actor, commandId, key);
   }
   const candidates = await this.store.lobby(actor, { client, switches: wanted, ratingPolicy });
   for (const open of candidates) {
    const before = await this.store.load(open.game_id, { client });
    const ready = prepared.get(before.id);
    if (!ready || ready.revision !== before.revision + 1) return { prepare: before };
    await client.query('savepoint candidate');
    await this.store.lockAccounts(client, [actor, before.created_by]);
    // A candidate row can be busy. Do not wait on it while the global search lock is held.
    if (!(await client.query('select id from public.games where id=$1 for update skip locked', [before.id])).rowCount) { await client.query('rollback to savepoint candidate'); continue; }
    const game = await this.store.load(before.id, { client }), at = await this.store.now(client);
    if (game.status !== 'waiting' || game.created_at.getTime() + DAY <= at.getTime() || !game.created_by || await this.store.pairCount(client, actor, game.created_by) >= 5 || !await this.store.unblocked(client, actor, game.created_by)) { await client.query('rollback to savepoint candidate'); continue; }
    return this.acceptSeat(client, game, actor, at, commandId, key, ready);
   }
   if (!made) return;
   await this.store.lockAccounts(client, [actor]);
   await this.requireHandle(actor, client);
   await this.dayLimit(client, actor);
   if (!await this.store.insert(made, client)) return this.view(actor, made.id);
   return commandId === undefined ? this.render(made, seatOf(made, actor), { client, rules: true }) : this.receipt(client, made, actor, commandId, key);
  });
  let made: Game | undefined;
  // A bounded preparation pass builds outside every lock. Capped pairs are excluded in the lobby query.
  for (let attempt = 0; attempt < 102; attempt++) {
   const found = await seek(made);
   if (found && 'prepare' in found) { prepared.set(found.prepare.id, await this.prepareEntry(found.prepare, reads)); continue; }
   if (found) return found;
   made = await this.newGame(actor, input, reads, gameId); settle(made, made.created_at);
  }
  return fail('UNAVAILABLE', 503, 'The open games change too fast. Retry.');
 }

 async cancel(actor: string, gameId: string): Promise<View> {
  actor = id(actor); gameId = id(gameId);
  const before = await this.store.load(gameId);
  return this.store.transaction(async client => {
   await this.store.lockAccounts(client, [actor, before.created_by]);
   const game = await this.store.load(gameId, { client, lock: true });
   if (game.created_by !== actor) fail('FORBIDDEN', 403, 'Only the creator can cancel this open game');
   if (game.kind !== 'random') fail('NOT_ALLOWED', 409, 'Only an open random game can be cancelled');
   const seat = seatOf(game, actor);
   if (game.status === 'aborted' && game.end_reason === 'abort') return this.render(game, seat, { client });
   if (game.status !== 'waiting') fail('NOT_ALLOWED', 409, 'This game is no longer waiting for an opponent');
   const at = new Date(), next = step(game);
   end(next, null, 'abort', at);
   await this.write(client, game, next, { seat, actor_id: actor, command_id: null, kind: 'abort', payload: { action: { type: 'abort' } }, actions: null, surface: null, received_at: at });
   return this.render(next, seat, { client });
  });
 }
 /** A Find's command ID and input go on its join row, the start receipt that a resent Find reads. */
 private async acceptSeat(client: Parameters<PostgresMatchStore['save']>[0], game: Game, actor: string, at?: Date, commandId?: string, key?: StartKey, prepared?: Game): Promise<View> {
  at ??= (await client.query('select statement_timestamp() as at')).rows[0].at as Date;
  if (game.kind !== 'random' || game.created_by === actor) fail('NOT_ALLOWED', 409, 'This open game cannot be accepted');
  const seated = game.players.find(p => p.user_id === actor);
  if (seated) return this.render(game, seated.seat, { client, rules: true });
  const seat = game.players.find(p => !p.user_id && !p.guest_id && !p.computer)?.seat;
  if (game.status !== 'waiting' || seat === undefined || game.created_at.getTime() + DAY <= at.getTime()) return fail('NOT_ALLOWED', 409, 'This open game is no longer available');
  if (!game.created_by || !await this.store.unblocked(client, game.created_by, actor)) fail('FORBIDDEN', 403, 'This open game cannot be accepted');
  await this.checkPair(client, actor, game.created_by!, true);
  const next = step(game);
  Object.assign(next.players[seat], { user_id: actor, last_seen_at: at });
  this.enterPrepared(next, prepared!, at); turnTo(next, at);
  await this.write(client, game, next, { seat, actor_id: actor, command_id: commandId ?? null, kind: 'join', payload: commandId === undefined ? {} : key!, actions: null, surface: null, received_at: at });
  return this.render(next, seat, { client, rules: true });
 }
 async record(actor: string): Promise<PlayerRecord> { return playerRecord(this.store.pool, id(actor)); }
 async history(actor: string, before?: string, limit = 20): Promise<HistoryPage> {
  actor = id(actor);
  const page = parse(z.strictObject({ before: z.string().max(100).optional(), limit: z.number().int().min(1).max(20) }), { before, limit });
  const cursor = page.before === undefined ? undefined : parse(z.tuple([z.iso.datetime(), z.string().uuid()]), page.before.split('|'));
  // A restart or upload shutdown must never restore previously hidden matches.
  return this.store.transaction(async client => {
   const installed = await setArchiveOwner(client, actor);
   return gameHistory(client, actor, cursor, page.limit, installed);
  });
 }
 /** One transaction per command: lock, dedupe, seat, turn, revision, status, lazy Daily deadline and write. */
 async command(who: Actor, gameId: string, input: unknown, surface: Surface = 'web', reads = 0): Promise<View> {
  who = actorOf(who); gameId = id(gameId); const command = parse(commandSchema, input), at = new Date(), { action } = command;
  // A guest writes no account row: its log rows have no actor, and its limits are in the API (src/api/http.ts).
  const account = accountOf(who), actor = account ?? '';
  const payload = { expected_revision: command.expected_revision, action };
  // Engine work runs before the lock; the commit re-checks the revision, so a race costs the loser STALE_REVISION, never a wrong write.
  const before = await this.store.load(gameId, { state: true }), seat = seatOf(before, who);
  // A guest plays again only with the account that invited them, and only when both say yes. With this part off, an account needs an account (spec, decision 3).
  const guest = this.parts.guestRematch && action.type === 'rematch' && before.players.some(p => p.user_id) ? before.players.find(p => p.guest_id)?.guest_id : undefined;
  if (before.kind !== 'solo' && (action.type === 'say' || action.type === 'rematch' && action.choice !== 'decline' && !guest) && !await this.store.contactOpen()) this.unavailable();
  if (action.type === 'rematch' && !guest && (!account || before.players.some(p => p.guest_id))) fail('ACCOUNT_NEEDED', 403, ACCOUNT_NEEDED);
  if (guest && !await this.store.linksOpen()) this.unavailable();
  if (before.kind === 'friend' && action.type === 'abort' && account) await this.store.friendTry(account);
  let played: Played | undefined;
  if ((action.type === 'turn' || action.type === 'computer') && !await this.store.receipt(this.store.pool, gameId, seat, command.command_id, payload) && !check(before, seat, command, at))
   played = await play(before, action.type === 'turn' ? seat : before.turn, action.type === 'turn' ? action.actions : 'computer', index => hash(`${seat}:${command.command_id}:${index}`));
  let rematch: Game | undefined;
  if (action.type === 'rematch' && (action.choice === 'accept' || before.kind === 'solo' && action.choice === 'offer')
   && !await this.store.receipt(this.store.pool, gameId, seat, command.command_id, payload)) {
   check(before, seat, command, at);
   const initiator = before.created_by ?? actor, previousSeat = seatOf(before, initiator);
   rematch = await this.newGame(initiator, { kind: before.kind, colour: colour(other(previousSeat)), level: before.level, ...(before.options ? { options: before.options } : { setup: before.setup }) }, sharedPromotion(before.setup.offer, reads) ? reads : 0, undefined, before.draw);
   if (before.kind !== 'solo') {
    for (const p of rematch.players) { const old = before.players[other(p.seat)]; Object.assign(p, { user_id: old.user_id, computer: old.computer }, old.guest_id && { guest_id: old.guest_id }); }
    // The player who offered can be away: the king of the last match stands, so the one who accepts can start. Who lines up the pieces still does.
    const offered = rematch.players[seat], king = this.parts.kingWithInvite ? before.players[other(seat)].choice?.king : undefined;
    if (rematch.options?.kingPowers && king) Object.assign(offered, { choice: { king, order: rematch.draw! }, ready: !seatChoicesNeeded(rematch.options).order });
    await this.enterSetup(rematch, at);
   }
  }
  let firstMove = false;
  const inviteRecipient = action.type === 'abort' ? (await this.store.pool.query('select recipient_id from public.game_invites where game_id=$1', [gameId])).rows[0]?.recipient_id : null;
  const outcome = await this.store.transaction(async client => {
   if (action.type === 'abort' || action.type === 'rematch') await this.store.lockAccounts(client, [...before.players.map(p => p.user_id), inviteRecipient]);
   // Two hosts can say yes at the same moment: the count of a guest's matches needs the seat to itself. The same order as a join and a claim: accounts, seat, game.
   if (guest && action.type === 'rematch' && action.choice !== 'decline') await client.query('select from public.guest_seats where id=$1 for update', [guest]);
   const game = await this.store.load(gameId, { client, lock: true });
   if (!account && !(await client.query('select public.guest_write_open(false) as allowed')).rows[0].allowed)
    fail('GUEST_OFF', 403, 'Guest seats are not available. Sign in to play.');
   // A claim can move a guest seat to an account between the first read and this lock.
   if (seatOf(game, who) !== seat) fail('FORBIDDEN', 403, 'You do not have a seat in this game');
   if (await this.store.receipt(client, gameId, seat, command.command_id, payload)) return this.render(game, seat, { client });
   if (action.type === 'rematch' && action.choice !== 'decline' && game.kind !== 'solo' && game.players.every(p => p.user_id)) {
    const privacy = await this.store.privacy(client, actor, game.players[other(seat)].user_id!, true);
    if (!privacy.rematch_pair || action.choice === 'offer' && !privacy.can_offer) fail('NOT_ALLOWED', 409, 'No rematch is available with this player');
   }
   if (guest && action.type === 'rematch' && action.choice !== 'decline') {
    // A claim waits for the same account lock, so the seat is still the guest's here, or the game shows it.
    if (!game.players.some(p => p.guest_id === guest)) fail('STALE_REVISION', 409, 'The game changed; reload before you act');
    if (!(await client.query('select public.guest_write_open(true) as allowed')).rows[0].allowed) fail('GUEST_OFF', 403, 'Guest seats are not available. Sign in to play.');
    if (!await this.store.guestLive(client, guest)) fail('NOT_ALLOWED', 409, 'This guest cannot play any more');
    if (await this.store.guestActiveCount(client, guest) >= GUEST_GAMES) fail('GUEST_GAME_LIMIT', 409, `A guest plays at most ${GUEST_GAMES} games at a time. Finish a game, or sign in.`);
    if (action.choice === 'offer') {
     // The host's own setting counts as for a new link. One no ends the question for the player who asked.
     const takes = account ? 'everyone' : await this.store.guestPermission(client, before.players.find(p => p.user_id)!.user_id!);
     if (takes !== 'everyone' && takes !== 'signed-in' || await this.store.rematchDeclined(client, game.id, seat)) fail('NOT_ALLOWED', 409, 'The other player does not want a rematch now');
    }
   }
   if (action.type === 'abort' && game.kind === 'friend' && game.created_by === actor && game.status === 'aborted') return this.render(game, seat, { client });
   if (action.type === 'abort' && before.status === 'waiting' && game.status !== 'waiting') fail('NOT_ALLOWED', 409, INVITE_NOTICES.closed);
   if (action.type === 'rematch' && action.choice !== 'decline' && game.kind !== 'solo' && !guest) await this.checkPair(client, actor, game.players[other(seat)].user_id!);
   const switchOpen = action.type === 'abort' && game.kind === 'solo' && !!account && await this.store.canSwitch(account, game.created_at, client);
   // Only unseen commands check time again after engine work, permission reads and the row-lock wait.
   const at = new Date(), next = step(game);
   const log: Log = { seat, actor_id: account, command_id: command.command_id, kind: action.type, payload, actions: null, surface, received_at: at };
   if (check(game, seat, command, at, switchOpen)) {
    expire(next, at);
    // Any other command learns that the game ended on time; the claim is the command that ends it.
    if (action.type !== 'claim') { await this.write(client, game, next, { ...log, seat: null, actor_id: null, command_id: null, kind: 'expire', payload: {}, surface: null }); return 'expired' as const; }
   } else if (action.type === 'turn' || action.type === 'computer') {
    if (!played) return fail('STALE_REVISION', 409, 'The game changed; reload before you act');
    const mover = game.turn;
    Object.assign(next, { state: played.state, snapshot: played.snapshot, turn: played.snapshot.turn });
    if (next.draw_offer !== mover) next.draw_offer = null; // a move declines the opponent's offer
    log.actions = played.actions;
    const status = played.snapshot.status;
    if (status !== 'playing' || next.turn !== mover) next.players[mover].turns_played++;
    if (status !== 'playing') end(next, status === 'checkmate' ? colour(other(next.turn)) : 'draw', status, at);
    // After the whole turn: the computer plays one action for each call and finishes its turn in the space that full keeps.
    // An older save can start a turn past that space; when the engine takes no more actions, the turn cannot finish.
    else if (full(next) && (next.turn !== mover || played.snapshot.revision >= ENGINE_ACTIONS)) end(next, 'draw', 'history', at); // migration 0021 adds the reason
    else if (next.turn !== mover) turnTo(next, at);
   } else if (action.type === 'rematch') {
    if (game.setup.offer) { next.setup = { ...game.setup }; delete next.setup.offer; }
    if (action.choice === 'decline') next.rematch_offer = null;
    else if (action.choice === 'offer' && game.kind !== 'solo') {
     next.rematch_offer = seat;
     // The offer belongs to the new match. Neither device has to be the one that played the last game.
     next.setup = { ...game.setup, offer: sharedPromotion(ONLINE_PROMOTION, reads) };
    }
    else {
     if (!rematch) fail('STALE_REVISION', 409, 'The game changed; reload before you act');
     if (rematch!.status === 'playing') rematch!.started_at = at;
     if (rematch!.status === 'setup') rematch!.setup_deadline_at = new Date(at.getTime() + FIRST_TURN_DAYS * DAY);
     turnTo(rematch!, at); settle(rematch!, at);
     await this.store.insert(rematch!, client);
     next.rematch_offer = null; next.rematch_game_id = rematch!.id;
    }
   } else if (action.type === 'choose') {
    if (!game.engine_fingerprint || !game.setup_admission) fail('MATCH_INCOMPATIBLE', 409, 'This unfinished setup has no fixed game version.');
   const error = validateChoice(game.options!, { army: game.draw!, hand: game.deal! }, action.choice, game.setup_admission!);
    if (error) fail('INVALID_INPUT', 400, error);
    Object.assign(next.players[seat], { choice: action.choice, ready: action.ready });
    if (next.setup.offer) next.setup = { offer: sharedPromotion(next.setup.offer, reads) };
    if (next.players.every(p => p.ready)) { await this.start(next, at); turnTo(next, at); }
   } else if (action.type === 'resign') end(next, colour(other(seat)), 'resignation', at);
   else if (action.type === 'abort') {
    end(next, null, 'abort', at);
    await client.query("update public.game_invites set state='cancelled',closed_at=statement_timestamp() where game_id=$1 and state='open'", [gameId]);
   }
   else if (action.type === 'draw') {
    if (action.choice === 'offer') { next.draw_offer = seat; next.players[seat].draw_offers++; }
    else if (action.choice === 'decline') next.draw_offer = null;
    else end(next, 'draw', 'agreement', at);
   } else if (action.type === 'say') next.players[seat].said = [...next.players[seat].said, action.preset];
   next.players[seat].last_seen_at = at; next.players[seat].last_surface = surface;
   await this.write(client, game, next, log);
   if (!account && action.type === 'turn' && game.players[seat].turns_played === 0 && next.players[seat].turns_played > 0) firstMove = true;
   return this.render(next, seat, { client });
  });
  if (outcome === 'expired') return fail('MATCH_TERMINAL', 409, 'The game ended: the time for a move ran out');
  if (firstMove) this.count('first_move');
  return outcome;
 }
 private async recipient(client: Parameters<PostgresMatchStore['save']>[0], actor: string, input: { recipient_id?: string; recipient_handle?: string }): Promise<string | null> {
  if (!input.recipient_id && !input.recipient_handle) return null;
  if (!await this.store.contactOpen(client)) this.unavailable();
  const row = (await client.query(`select id from public.profiles where ${input.recipient_id ? 'id=$1' : 'handle=$1'} and handle is not null`,
   [input.recipient_id ?? input.recipient_handle!.trim().toLowerCase()])).rows[0];
  if (!row || row.id === actor) fail('FORBIDDEN', 403, INVITE_NOTICES.permission);
  return row.id;
 }
 private async checkSend(client: Parameters<PostgresMatchStore['save']>[0], actor: string, recipient: string | null): Promise<void> {
  if (recipient && !await this.store.mayInvite(client, recipient, actor)) fail('FORBIDDEN', 403, INVITE_NOTICES.permission);
  if (recipient) await this.checkPair(client, actor, recipient);
  const count = await this.store.pendingCount(client, actor, recipient);
  if (count >= 2) throw new MatchServiceError(recipient ? 'FRIEND_INVITE_LIMIT' : 'OPEN_INVITE_LIMIT', 409,
   recipient ? INVITE_NOTICES.namedLimit(await this.currentHandle(client, recipient, actor), count) : INVITE_NOTICES.openLimit,
   { count, ...(recipient && { handle: await this.currentHandle(client, recipient, actor) }) });
  if (!recipient) return;
  const named = await this.store.namedCounts(client, actor, recipient);
  if (named.open >= NAMED_INVITES) throw new MatchServiceError('OPEN_INVITE_LIMIT', 409, INVITE_NOTICES.namedOpen(named.open), { count: named.open });
  if (named.declined >= 3 || named.closed >= 10) {
   const handle = await this.currentHandle(client, recipient, actor);
   throw new MatchServiceError('FRIEND_INVITE_LIMIT', 409, INVITE_NOTICES.namedDay(handle), { count: named.closed, handle });
  }
  if (named.day >= NAMED_INVITES_A_DAY) fail('RATE_LIMITED', 429, INVITE_NOTICES.manyDay);
 }
 private async currentHandle(client: Parameters<PostgresMatchStore['privacy']>[0], user: string, viewer = user): Promise<string | null> {
  return (await client.query(`select handle from public.profiles p where id=$1 and ${unblocked('$1', '$2')} and not ${privateRename('$2', 'p')}`, [user, viewer])).rows[0]?.handle ?? null;
 }
 private async checkPair(client: Parameters<PostgresMatchStore['privacy']>[0], actor: string, opponent: string, accepting = false): Promise<void> {
  const count = await this.store.pairCount(client, actor, opponent);
  if (count >= 5) {
   const handle = await this.currentHandle(client, opponent, actor);
   throw new MatchServiceError('FRIEND_GAME_LIMIT', 409, INVITE_NOTICES.gameLimit(count, handle, accepting), { count, handle });
  }
 }
 private async issue(client: Parameters<PostgresMatchStore['save']>[0], game: Game, actor: string, recipient: string | null, expires?: Date | string): Promise<Invite> {
  expires ??= new Date((await this.store.now(client)).getTime() + FRIEND_CODE_DAYS * DAY);
  for (let attempt = 0; attempt < 5; attempt++) {
   const token = randomBytes(32).toString('base64url'), code = Array.from({ length: 6 }, () => CODE[randomInt(CODE.length)]).join('');
   const invite_id = hash(token);
   if (await this.store.addInvite(client, { token_hash: invite_id, code_hash: this.codeHash(code), game_id: game.id, seat: other(seatOf(game, actor)), created_by: actor, expires_at: expires, recipient_id: recipient }))
    return { token, code, expires_at: (typeof expires === 'string' ? new Date(expires) : expires).toISOString(), invite_id, recipient_id: recipient };
  }
  return fail('UNAVAILABLE', 503, 'Could not make an invitation. Retry.');
 }
 async invite(actor: string, gameId: string, input: unknown = {}): Promise<Invite> {
  if (!await this.store.linksOpen()) this.unavailable();
  actor = id(actor); gameId = id(gameId); const options = parse(inviteSchema, input);
  await this.store.friendTry(actor, options.recipient_handle !== undefined);
  // The transaction still returns the Invite itself (the 0022 transition test reads it); `first` stays outside.
  let first = false;
  const made = await this.store.transaction(async client => {
   first = false;
   const old = (await client.query('select * from public.game_invites where game_id=$1', [gameId])).rows[0];
   if ((old?.recipient_id || options.recipient_id || options.recipient_handle) && !await this.store.contactOpen(client)) this.unavailable();
   const recipient = old?.recipient_id ?? (old ? null : await this.recipient(client, actor, options));
   await this.store.lockAccounts(client, [actor, recipient]);
   const game = await this.store.load(gameId, { client, lock: true });
   if (game.created_by !== actor || game.kind !== 'friend') fail('FORBIDDEN', 403, INVITE_NOTICES.unavailable);
   const stored = (await client.query('select *,expires_at::text as exact_expiry from public.game_invites where game_id=$1 for update', [gameId])).rows[0];
   // Re-read after account locks. A concurrent send can add the first invitation.
   if (stored && (stored.recipient_id ?? null) !== recipient) fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.unavailable);
   if (game.status !== 'waiting' || stored && stored.state !== 'open') fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.closed);
   if (stored && await this.store.inviteExpired(client, stored.token_hash)) fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.expired);
   if (stored && (options.recipient_id && options.recipient_id !== recipient || options.recipient_handle || options.open_link && recipient)) fail('INVALID_INPUT', 400, 'Keep the invitation recipient.');
   if (stored && options.rotate === false) fail('NOT_ALLOWED', 409, 'Make a new code to share this invitation.');
   if (recipient && !await this.store.mayInvite(client, recipient, actor)) fail('FORBIDDEN', 403, INVITE_NOTICES.permission);
   if (!stored) await this.checkSend(client, actor, recipient);
   if (stored) await client.query('delete from public.game_invites where game_id=$1', [gameId]);
   // Keep PostgreSQL microseconds when rotation replaces the row.
   first = !stored;
   return await this.issue(client, game, actor, recipient, stored?.exact_expiry);
  });
  // A new code for the same link (rotation) is no new challenge.
  if (first && !made.recipient_id) this.count('challenge_made');
  return made;
 }
 private async invitation(actor: string, tokenOrCode: unknown) {
  if (typeof tokenOrCode === 'object' && tokenOrCode !== null) {
   const { invite_id } = parse(z.strictObject({ invite_id: z.string().regex(/^[a-f0-9]{64}$/) }), tokenOrCode);
   return { column: 'token_hash', value: invite_id, code: '', byId: true };
  }
  const key = typeof tokenOrCode === 'string' ? tokenOrCode.trim() : '', token = /^[A-Za-z0-9_-]{43}$/.test(key), code = key.toUpperCase().replace(/[\s-]/g, '');
  if (!token && !/^[A-HJKMNP-Z2-9]{6}$/.test(code)) fail('INVALID_INPUT', 400, 'Invalid invitation');
  if (!token) await this.store.codeTry(actor);
  let value = token ? hash(key) : this.codeHash(code);
  // shortcut: legacy codes last at most FRIEND_CODE_DAYS after this build is published, remove this fallback after that.
  if (!token) value = (await this.store.pool.query(`select code_hash from public.game_invites where code_hash=$1 or code_hash=$2
   order by (code_hash=$1) desc limit 1`, [value, hash(code)])).rows[0]?.code_hash ?? value;
  return { column: token ? 'token_hash' : 'code_hash', value, code: token ? key : code, byId: false };
 }
 private unavailable(): never { return fail('INVITE_UNAVAILABLE', 404, INVITE_NOTICES.unavailable); }
 private visible(invite: { created_by: string; recipient_id: string | null }, actor: string, byId = false): void {
  if (byId ? invite.recipient_id !== actor : invite.recipient_id && invite.recipient_id !== actor && invite.created_by !== actor) this.unavailable();
 }
 async preview(actor: string, tokenOrCode: unknown, resume = false): Promise<JoinPreview> {
  if (!await this.store.linksOpen()) this.unavailable();
  actor = id(actor); const { column, value, code, byId } = await this.invitation(actor, tokenOrCode);
  const invite = (await this.store.pool.query(`select * from public.game_invites where ${column}=$1`, [value])).rows[0] ?? this.unavailable();
  if (invite.recipient_id && !await this.store.contactOpen()) this.unavailable();
  this.visible(invite, actor, byId);
  const game = await this.store.load(invite.game_id), host = game.players[other(invite.seat as Seat)];
  if ((invite.state === 'open' || invite.state === 'cancelled' && game.end_reason === 'no_start') && await this.store.inviteExpired(this.store.pool, invite.token_hash)) fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.expired);
  if (host.user_id !== actor && (!host.user_id || !await this.store.mayJoin(this.store.pool, invite.recipient_id ?? host.user_id, invite.recipient_id ? host.user_id : actor))) this.unavailable();
  if (invite.state === 'open' && invite.recipient_id === actor && !await this.store.mayInvite(this.store.pool, actor, host.user_id!)) this.unavailable();
  // A shared link can return an existing player to this game. It never grants a seat.
  const seated = resume && invite.state === 'accepted' && (game.status === 'setup' || game.status === 'playing')
   && game.players.some(player => player.user_id === actor);
  if (!seated && (invite.state !== 'open' || game.status !== 'waiting')) fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.closed);
  // A creator can still hold the original code after a block, even when resuming an accepted game.
  const recipient = !invite.recipient_id ? null : invite.recipient_id === actor ? await this.currentHandle(this.store.pool, actor)
   : (await this.invitationRow(this.store.pool, actor, invite.token_hash))?.player?.handle ?? null;
  const creator = host.user_id && host.user_id !== actor ? await this.currentHandle(this.store.pool, host.user_id, actor) : host.handle;
  return { ...(seated && { resume_game_id: game.id }), code, options: game.options, colour: colour(invite.seat), kind: game.kind, creator: { handle: creator, icon: host.icon ?? null, avatar: null }, expires_at: invite.expires_at.toISOString(), recipient_id: invite.recipient_id, recipient_handle: recipient, invite_id: invite.token_hash };
 }
 /** Build a possible starting position before account or row locks. Recheck the revision on commit. */
 private async prepareEntry(game: Game, reads: number): Promise<Game> {
  const prepared = step(game);
  if (game.setup.offer) prepared.setup = { offer: sharedPromotion(game.setup.offer, reads) };
  await this.enterSetup(prepared, new Date());
  return prepared;
 }
 private enterPrepared(next: Game, prepared: Game, at: Date): void {
  if (next.revision !== prepared.revision) fail('STALE_REVISION', 409, 'The game changed; reload before you act');
  for (const key of ['state', 'snapshot', 'rules', 'setup', 'engine_fingerprint', 'status'] as const) Object.assign(next, { [key]: prepared[key] });
  if (next.status === 'playing') next.started_at = at;
  next.setup_deadline_at = next.status === 'setup' ? new Date(at.getTime() + FIRST_TURN_DAYS * DAY) : null;
  for (const p of next.players) p.power = prepared.players[p.seat].power;
 }
 async join(actor: string, tokenOrCode: unknown, reads = 0): Promise<View> {
  if (!await this.store.linksOpen()) this.unavailable();
  actor = id(actor); await this.requireHandle(actor); await this.store.friendTry(actor);
  const { column, value, byId } = await this.invitation(actor, tokenOrCode);
  const found = (await this.store.pool.query(`select * from public.game_invites where ${column}=$1`, [value])).rows[0] ?? this.unavailable();
  if (found.recipient_id && !await this.store.contactOpen()) this.unavailable();
  this.visible(found, actor, byId);
  const before = await this.store.load(found.game_id);
  const prepared = found.state === 'open' ? await this.prepareEntry(before, reads) : undefined;
  return this.store.transaction(async client => {
   await this.store.lockAccounts(client, [actor, found.created_by, found.recipient_id]);
   const game = await this.store.load(found.game_id, { client, lock: true });
   const invite = (await client.query(`select * from public.game_invites where ${column}=$1 for update`, [value])).rows[0] ?? this.unavailable();
   if (invite.recipient_id && !await this.store.contactOpen(client)) this.unavailable();
   this.visible(invite, actor, byId);
   const seat = invite.seat as Seat, host = game.players[other(seat)].user_id;
   if (invite.state === 'accepted' && invite.used_by === actor && game.players[seat].user_id === actor) return this.render(game, seat, { client, rules: true });
   const at = await this.store.now(client);
   if ((invite.state === 'open' || invite.state === 'cancelled' && game.end_reason === 'no_start') && await this.store.inviteExpired(client, invite.token_hash)) fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.expired);
   if (invite.state !== 'open') fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.closed);
   if (game.status !== 'waiting' || game.players[seat].user_id || game.players[seat].guest_id || host === actor || !host) this.unavailable();
   if (!await (invite.recipient_id ? this.store.mayInvite(client, actor, host!) : this.store.mayJoin(client, host!, actor))) this.unavailable();
   await this.requireHandle(actor, client);
   await this.checkPair(client, actor, host!, true);
   const next = step(game);
   Object.assign(next.players[seat], { user_id: actor, last_seen_at: at });
   this.enterPrepared(next, prepared!, at); turnTo(next, at);
   await this.write(client, game, next, { seat, actor_id: actor, command_id: null, kind: 'join', payload: invite.recipient_id ? {} : { link: true }, actions: null, surface: null, received_at: at });
   await client.query("update public.game_invites set state='accepted',used_by=$2,used_at=$3,closed_at=$3 where token_hash=$1", [invite.token_hash, actor, at]);
   return this.render(next, seat, { client, rules: true });
  });
 }
 /** The guest seat of a key hash, read on each request: SEAT_INVALID for an unknown or expired seat, SEAT_CLAIMED for a claimed one. */
 async guestSeat(seatHash: string): Promise<{ id: string; name: string }> {
  const seat = await this.store.guestSeat(seatHash);
  if (seat?.claimed) fail('SEAT_CLAIMED', 409, 'This game moved to an account. Sign in to play it.');
  if (!seat?.live) fail('SEAT_INVALID', 401, SEAT_INVALID);
  return { id: seat!.id, name: seat!.name };
 }
 async guest(seat: { id: string; name: string }): Promise<GuestReply> {
  return { id: seat.id, name: seat.name, games: await this.store.guestGames(id(seat.id)) };
 }
 /** The operator's switches (0028); off when the table is missing. `ready`: the guest tables exist. */
 async guestAccess(): Promise<{ join: boolean; counts: boolean; play: boolean; ready: boolean }> {
  const access = await this.store.guestAccess();
  return access.join && !await this.store.linksOpen() ? { ...access, join: false } : access;
 }
 /** A guest takes the open seat of an open link (spec, Rules). The first join of a key makes its seat row in the same
  * transaction, after the invitation passes, so a refused join keeps no row and spends no budget. The same key and
  * the same invitation again give the same view. Lock order: the host's account, the key, the game, the invitation. */
 async guestJoin(seatHash: string, token: unknown, admit?: () => boolean, recoverOnly = false, reads = 0): Promise<View> {
  if (!await this.store.linksOpen()) this.unavailable();
  const key = typeof token === 'string' ? token.trim() : '';
  if (!/^[a-f0-9]{64}$/.test(seatHash) || !/^[A-Za-z0-9_-]{43}$/.test(key)) fail('INVALID_INPUT', 400, 'Invalid invitation');
  const value = hash(key);
  if (recoverOnly) {
   const joined = (await this.store.pool.query(`select i.game_id,s.id from public.guest_seats s
    join public.game_invites i on i.used_by_guest=s.id where s.token_hash=$1 and i.token_hash=$2
    and i.state='accepted' and s.claimed_at is null and s.expires_at>statement_timestamp()`, [seatHash, value])).rows[0];
   if (!joined) return fail('GUEST_OFF', 403, 'New guest seats are closed. Sign in to join.');
   return this.view({ guest: joined.id }, joined.game_id);
  }
  const found = (await this.store.pool.query('select * from public.game_invites where token_hash=$1', [value])).rows[0] ?? this.unavailable();
  // A named invitation is for its account only.
  if (found.recipient_id) this.unavailable();
  // A closed link is refused before the join window, so it costs other guests nothing.
  // The guest who already plays on it goes on: a repeated join gives the same view.
  if (found.state !== 'open' && !(await this.store.pool.query('select from public.guest_seats where id=$1 and token_hash=$2', [found.used_by_guest, seatHash])).rowCount)
   fail('INVITE_UNAVAILABLE', 409, found.state === 'cancelled' && await this.store.inviteExpired(this.store.pool, found.token_hash) ? INVITE_NOTICES.expired : INVITE_NOTICES.closed);
  // The instance join window (http.ts): only a join that finds an open invitation spends it.
  if (admit && !admit()) fail('RATE_LIMITED', 429, 'Too many guests are joining. Wait one minute, then try again.');
  const before = await this.store.load(found.game_id);
  const prepared = found.state === 'open' ? await this.prepareEntry(before, reads) : undefined;
  let made = false;
  const view = await this.store.transaction(async client => {
   await this.store.lockAccounts(client, [found.created_by]);
   await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`guest:${seatHash}`]);
   let seat = (await client.query('select id,name,claimed_at is not null as claimed,expires_at>statement_timestamp() as live from public.guest_seats where token_hash=$1 for update', [seatHash])).rows[0];
   if (seat?.claimed) fail('SEAT_CLAIMED', 409, 'This game moved to an account. Sign in to play it.');
   if (seat && !seat.live) fail('SEAT_INVALID', 401, SEAT_INVALID);
   // The full read: a retry gets the same view as the first reply, move history included.
   const game = await this.store.load(found.game_id, { client, lock: true, state: true });
   const invite = (await client.query('select * from public.game_invites where token_hash=$1 for update', [value])).rows[0] ?? this.unavailable();
   if (invite.recipient_id) this.unavailable();
   const at = await this.store.now(client), s = invite.seat as Seat, host = game.players[other(s)].user_id;
   if (seat && invite.state === 'accepted' && invite.used_by_guest === seat.id && game.players[s].guest_id === seat.id) return this.render(game, s, { client, rules: true });
   if ((invite.state === 'open' || invite.state === 'cancelled' && game.end_reason === 'no_start') && await this.store.inviteExpired(client, invite.token_hash)) fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.expired);
   if (invite.state !== 'open') fail('INVITE_UNAVAILABLE', 409, INVITE_NOTICES.closed);
   // A guest game is casual (spec, Rules): an old legacy link takes no guest, so a later claim cannot rate it.
   if (game.status !== 'waiting' || game.rating_policy !== 'casual' || game.players[s].user_id || game.players[s].guest_id || game.players[s].computer || !host) this.unavailable();
   if (!(await client.query('select public.guest_write_open(true) as allowed')).rows[0].allowed)
    fail('GUEST_OFF', 403, 'New guest seats are closed. Sign in to join.');
   const permission = await this.store.guestPermission(client, host!);
   // The open link is the host's yes to one guest. Only a host who takes challenges from nobody, or from follows only, refuses.
   if (permission !== 'signed-in' && permission !== 'everyone') this.unavailable();
   if (seat && await this.store.guestActiveCount(client, seat.id) >= GUEST_GAMES) fail('GUEST_GAME_LIMIT', 409, `A guest plays at most ${GUEST_GAMES} games at a time. Finish a game, or sign in.`);
   if (!seat) {
    // The host's own limit first, so a refused host spends no slot of the global budget.
    if (await this.store.guestHostSeats(client, host!) >= GUEST_HOST_SEATS) fail('RATE_LIMITED', 429, 'This player has too many new guests this hour. Try again later, or sign in.');
    if (!await this.store.guestBudget(client)) fail('RATE_LIMITED', 429, 'Too many new guests. Try again later, or sign in.');
    seat = (await client.query('insert into public.guest_seats(token_hash,name,made_by) values($1,$2,$3) returning id,name', [seatHash, guestName(), host])).rows[0];
    made = true;
   }
   const next = step(game);
   Object.assign(next.players[s], { guest_id: seat.id, handle_at_start: seat.name, handle: seat.name, last_seen_at: at });
   this.enterPrepared(next, prepared!, at); turnTo(next, at);
   await this.write(client, game, next, { seat: s, actor_id: null, command_id: null, kind: 'join', payload: {}, actions: null, surface: null, received_at: at });
   await client.query("update public.game_invites set state='accepted',used_by_guest=$2,used_at=$3,closed_at=$3 where token_hash=$1", [invite.token_hash, seat.id, at]);
   await client.query(`update public.guest_seats set last_used_at=statement_timestamp(),expires_at=statement_timestamp()+interval '${GUEST_SEAT_DAYS} days' where id=$1`, [seat.id]);
   return this.render(next, s, { client, rules: true });
  });
  if (made) this.count('guest_made');
  return view;
 }
 /** Moves all games of a guest seat to the account, in one transaction, and marks the seat claimed: its key
  * stops working. The same account again gets the same reply. Lock order: the accounts, the key, the seat, the games. */
 async claim(account: string, seatKey: unknown): Promise<ClaimReply> {
  if (!await this.store.linksOpen()) this.unavailable();
  account = id(account);
  if (typeof seatKey !== 'string' || !SEAT_KEY.test(seatKey)) fail('SEAT_INVALID', 401, SEAT_INVALID);
  const seatHash = hash(seatKey as string);
  await this.requireHandle(account); await this.store.friendTry(account);
  const opponents = (await this.store.pool.query(`select distinct op.user_id from public.guest_seats s join public.game_players me on me.guest_id=s.id
   join public.game_players op on op.game_id=me.game_id and op.seat<>me.seat where s.token_hash=$1 and op.user_id is not null`, [seatHash])).rows.map(r => r.user_id as string);
  const reply = await this.store.transaction(async client => {
   await this.store.lockAccounts(client, [account, ...opponents]);
   await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`guest:${seatHash}`]);
   const seat = (await client.query('select id,claimed_by,claimed_games,claimed_at is not null as claimed,expires_at>statement_timestamp() as live from public.guest_seats where token_hash=$1 for update', [seatHash])).rows[0];
   if (seat?.claimed) {
    if (seat.claimed_by !== account) fail('SEAT_CLAIMED', 409, 'This guest seat moved to another account.');
    // The seat row keeps the first reply: the daily cleanup and an account deletion remove the used invitations.
    return { games: seat.claimed_games as string[], again: true };
   }
   if (!seat?.live) fail('SEAT_INVALID', 401, SEAT_INVALID);
   await this.requireHandle(account, client);
   const ids = (await client.query(`select g.id from public.games g join public.game_players p on p.game_id=g.id where p.guest_id=$1
    order by g.id for update of g`, [seat.id])).rows.map(r => r.id as string);
   const moving = new Map<string, number>();
   for (const gameId of ids) {
    const game = await this.store.load(gameId, { client }), opponent = game.players.find(p => p.guest_id !== seat.id)!;
    if (opponent.user_id === account) fail('OWN_GAME', 409, 'You play the other side of this game. Sign in with another account, or keep the game on this device.');
    if (!opponent.user_id) continue;
    // A new opponent since the read before the locks: its account lock is missing, so retry.
    if (!opponents.includes(opponent.user_id)) fail('UNAVAILABLE', 503, 'The games changed. Retry.');
    if (!await this.store.unblocked(client, account, opponent.user_id)) fail('FORBIDDEN', 403, 'You cannot keep a game with this player.');
    if (game.status === 'setup' || game.status === 'playing') moving.set(opponent.user_id, (moving.get(opponent.user_id) ?? 0) + 1);
   }
   for (const [opponent, games] of moving) {
    const count = await this.store.pairCount(client, account, opponent) + games;
    if (count > 5) { const handle = await this.currentHandle(client, opponent, account); throw new MatchServiceError('FRIEND_GAME_LIMIT', 409, INVITE_NOTICES.gameLimit(count - games, handle, true), { count: count - games, handle }); }
   }
   try {
    await client.query('update public.game_players set user_id=$2,guest_id=null where guest_id=$1 and game_id=any($3::uuid[])', [seat.id, account, ids]);
   } catch (error) {
    // unique (game_id, user_id): the account sits on the other side.
    if ((error as { code?: string }).code === '23505') fail('OWN_GAME', 409, 'You play the other side of this game.');
    throw error;
   }
   await client.query(`update public.guest_seats set claimed_by=$2,claimed_at=statement_timestamp(),last_used_at=statement_timestamp(),claimed_games=$3::uuid[],
    expires_at=statement_timestamp()+interval '${GUEST_SEAT_DAYS} days' where id=$1`, [seat.id, account, ids]);
   return { games: ids, again: false };
  });
  if (!reply.again) this.count('guest_upgraded');
  return { games: reply.games };
 }
 async invitations(actor: string, input: unknown = {}): Promise<InvitationPage> {
  actor = id(actor); const page = parse(invitationsSchema, input);
  const cursor = page.before === undefined ? undefined : parse(z.tuple([z.iso.datetime(), z.string().regex(/^[a-f0-9]{64}$/)]), page.before.split('|'));
  return this.store.invitations(actor, cursor, page.limit);
 }
 async friends(actor: string, input: unknown = {}): Promise<FriendsPage> {
  actor = id(actor); const page = parse(friendsSchema, input);
  await this.store.friendTry(actor, page.handle !== undefined);
  if (!await this.store.contactOpen() || !await this.store.hasFriends()) return fail('UNAVAILABLE', 503, 'Friends are unavailable.');
  if (page.mine) {
   if (page.handle === undefined) {
    const opponents = await this.store.previousOpponents(actor);
    return { friends: await this.store.myFriends(actor), requests: await this.store.friendRequests(actor), ...(opponents.length && { opponents }), next_after: null };
   }
   return { friends: [await this.store.friendState(actor, page.handle) ?? fail('NOT_FOUND', 404, INVITE_NOTICES.notFound)], next_after: null };
  }
  const result = await this.store.friends(actor, page.after, page.limit, page.handle);
  if (page.handle && !result.friends.length) fail('NOT_FOUND', 404, INVITE_NOTICES.notFound);
  return result;
 }
 /** Who asks to be friends: Home reads them with the invitations. */
 async friendRequests(actor: string): Promise<Friend[]> { return this.store.friendRequests(id(actor)); }
 async declineInvite(actor: string, inviteId: string): Promise<InvitationRow> {
  if (!await this.store.contactOpen()) this.unavailable();
  actor = id(actor); inviteId = parse(z.string().regex(/^[a-f0-9]{64}$/), inviteId);
  await this.store.friendTry(actor);
  const found = (await this.store.pool.query('select * from public.game_invites where token_hash=$1', [inviteId])).rows[0] ?? this.unavailable();
  this.visible(found, actor, true);
  return this.store.transaction(async client => {
   await this.store.lockAccounts(client, [actor, found.created_by]);
   const game = await this.store.load(found.game_id, { client, lock: true });
   const invite = (await client.query('select * from public.game_invites where token_hash=$1 for update', [inviteId])).rows[0] ?? this.unavailable();
   this.visible(invite, actor, true);
   const at = await this.store.now(client);
   if (invite.state === 'open' && !await this.store.inviteExpired(client, invite.token_hash) && game.status === 'waiting') {
    const next = step(game);
    end(next, null, 'abort', at);
    await this.write(client, game, next, { seat: null, actor_id: actor, command_id: null, kind: 'decline', payload: {}, actions: null, surface: null, received_at: at });
    await client.query("update public.game_invites set state='declined',closed_at=$2 where token_hash=$1", [inviteId, at]);
   }
   return await this.invitationRow(client, actor, inviteId) ?? this.unavailable();
  });
 }
 private async invitationRow(client: Parameters<PostgresMatchStore['privacy']>[0], actor: string, inviteId: string, byGame = false): Promise<InvitationRow | null> {
  const r = (await client.query(`select i.*,i.expires_at<=statement_timestamp() as expired,g.revision,g.options,g.end_reason,p.id as player_id,${inviteName('$2')},p.icon from public.game_invites i join public.games g on g.id=i.game_id
   left join public.profiles p on p.id=case when i.created_by=$2 then i.recipient_id else i.created_by end where ${byGame ? 'i.game_id' : 'i.token_hash'}=$1`, [inviteId, actor])).rows[0];
  if (!r) return null;
  return { revision: r.revision, invite_id: r.token_hash, game_id: r.game_id, recipient_id: r.recipient_id, direction: r.created_by === actor ? 'outgoing' : 'incoming', player: r.player_id ? { user_id: r.player_id, handle: r.handle, icon: r.icon, avatar: null } : null,
   options: r.options, expires_at: r.expires_at.toISOString(), state: (r.state === 'open' || r.state === 'cancelled' && r.end_reason === 'no_start') && r.expired ? 'expired' : r.state };
 }
 /** Ends missed deadlines, expired invitations and 24-hour open games; safe to run twice at once. */
 async sweep(now = new Date()): Promise<number> {
  let ended = 0;
  for (const gameId of await this.store.due(now)) try {
   const before = await this.store.load(gameId);
   const recipient = (await this.store.pool.query('select recipient_id from public.game_invites where game_id=$1', [gameId])).rows[0]?.recipient_id;
   ended += await this.store.transaction(async client => {
    await this.store.lockAccounts(client, [...before.players.map(p => p.user_id), recipient]);
    const game = await this.store.load(gameId, { client, lock: true });
    // A command, a new invitation or another sweep may have come first.
    const late = game.status === 'setup' ? !!game.setup_deadline_at && game.setup_deadline_at <= now : game.status === 'playing' ? !!game.deadline_at && game.deadline_at <= now
     : game.status === 'waiting' && (game.kind === 'random' ? game.created_at.getTime() + DAY <= now.getTime()
      : !!(await client.query("select from public.game_invites where game_id=$1 and state='open' and expires_at<=statement_timestamp()", [gameId])).rowCount || game.created_at.getTime() + FRIEND_CODE_DAYS * DAY <= now.getTime() && !(await client.query('select from public.game_invites where game_id=$1', [gameId])).rowCount);
    if (!late) return 0;
    if (game.status === 'waiting') await client.query("update public.game_invites set state='cancelled',closed_at=statement_timestamp() where game_id=$1 and state='open'", [gameId]);
    const next = step(game);
    const at = game.status === 'waiting' && game.kind === 'friend' ? await this.store.now(client) : now;
    if (game.status === 'waiting') end(next, null, 'no_start', at); else expire(next, at);
    await this.write(client, game, next, { seat: null, actor_id: null, command_id: null, kind: 'expire', payload: {}, actions: null, surface: null, received_at: at });
    return 1;
   });
  } catch (error) {
   // One game that cannot end must not stop the others. It stays due, so each run logs it again.
   // ponytail: 100 such games, the first in due(), would hold back the rest; the log shows each one.
   console.error('King Down sweep failed', { game_id: gameId, ...diagnostic(error) });
  }
  return ended;
 }
 private async dayLimit(client: Parameters<PostgresMatchStore['save']>[0], actor: string): Promise<void> {
  if (await this.store.startedToday(client, actor) >= STARTS_A_DAY) fail('RATE_LIMITED', 429, 'You started many games today. Finish some, and start again tomorrow.');
 }
 private async write(client: Parameters<PostgresMatchStore['save']>[0], before: Game, next: Game, log: Log): Promise<void> {
  settle(next, log.received_at);
  if (before.status !== 'finished' && next.status === 'finished') await recordResult(client, next);
  await this.store.save(client, before, next, log);
 }
 private async render(game: Game, seat: Seat, { since, client, rules = false }: { since?: number; client?: Parameters<PostgresMatchStore['save']>[0]; rules?: boolean } = {}): Promise<View> {
  const now = new Date(), opponent = game.players[other(seat)], playing = game.status === 'playing';
  // A guest viewer has no account: it reads no account row (privacy, rating, outcome) and sees no last-seen time of an account.
  const me = game.players[seat], guests = game.players.some(p => p.guest_id);
  const db = client ?? this.store.pool;
  const contact = game.kind === 'solo' || await this.store.contactOpen(db);
  const privacy = me.user_id && opponent.user_id ? await this.store.privacy(db, me.user_id, opponent.user_id, game.status === 'finished') : undefined;
  // A deleted account loses its blocks. Keep its presets hidden even if deletion raced this read.
  const deleted = privacy?.deleted || !opponent.user_id && !opponent.computer && !opponent.guest_id;
  const presets = privacy?.presets ?? (!deleted && (!opponent.guest_id || !me.user_id || !await this.store.quiet(db, me.user_id)));
  const handle = deleted || privacy?.hide_name ? null : privacy?.contact === false ? opponent.handle_at_start : opponent.handle;
  // Both accounts must take new offers. Changing a setting never prevents an answer already owed.
  // With a guest: while guests can play, and after one no the same player cannot ask again.
  const again = this.parts.guestRematch && guests && game.players.some(p => p.user_id) && (game.status !== 'finished' || (await this.store.guestAccess(db)).join
   && (game.rematch_offer !== null || !!game.rematch_game_id || !await this.store.rematchDeclined(db, game.id, seat)));
  const rematchAllowed = !deleted && (again || !guests && (game.kind === 'solo' || contact && !!privacy?.rematch_pair && (game.rematch_offer != null || privacy.can_offer)));
  const commands = await this.store.commands(game.id, since, client);
  // Read the identity and metadata together. A concurrent rotation must not split this read.
  const inviteMeta = game.kind === 'friend' && me.user_id && contact ? await this.invitationRow(db, me.user_id, game.id, true) : null;
  const linkId = !contact && me.user_id && game.kind === 'friend' && game.status === 'waiting'
   ? await this.store.senderLinkId(db, me.user_id, game.id) : null;
  const invitation = game.kind === 'friend' ? { invite_id: inviteMeta?.invite_id ?? linkId } : {};
  const vacant = !opponent.user_id && !opponent.guest_id && !opponent.computer && !opponent.handle_at_start && !await this.store.hasJoined(game.id, db);
  const rating = rules && !deleted && me.user_id && opponent.user_id ? await opponentRating(db, opponent.user_id) : undefined;
  const outcome = rules && game.status === 'finished' ? me.user_id ? await gameOutcome(db, me.user_id, game.id) : { rating_before: null, rating: null, provisional: true, badges: [] } : undefined;
  return {
   ...invitation, ...(inviteMeta && { invitation: inviteMeta }),
   created_at: game.created_at.toISOString(), abort_open: game.status === 'waiting' || game.status === 'setup' || playing && (game.players.some(p => p.turns_played === 0) || game.kind === 'solo' && !!me.user_id && await this.store.canSwitch(me.user_id, game.created_at, db)),
   ...(outcome && { outcome }), level: game.level,
   game_id: game.id, rating_policy: game.rating_policy, revision: game.revision, engine_fingerprint: game.engine_fingerprint, seat, kind: game.kind, speed: game.speed, days_per_move: game.days_per_move, status: game.status, turn: game.turn, action: actionOf(game, seat),
   fen: wireFen(game.snapshot?.fen ?? ''), in_check: game.snapshot?.inCheck ?? false, legal: playing && game.turn === seat ? game.snapshot!.legal : [],
   last_commands: commands.map(entry => entry.seat === opponent.seat && (entry.action.type === 'choose' && !game.players.every(p => p.ready) || entry.action.type === 'say' && (!presets || !contact)) ? { ...entry, action: { type: 'hidden' as const } } : entry),
   opponent: vacant ? null : { handle, icon: deleted ? null : opponent.icon ?? null, avatar: null, ...(rating && { rating }), computer: opponent.computer, deleted, ...(opponent.guest_id && { guest: true as const }), last_seen_ms: contact && privacy?.online ? opponent.last_seen_ms : null },
   rematch_allowed: rematchAllowed, draw_offer: game.draw_offer, rematch_offer: rematchAllowed ? game.rematch_offer : null, rematch_game_id: game.rematch_game_id,
   ...(game.options && { options: game.options, ...(game.setup_admission && { setup_admission: game.setup_admission }), draw: game.draw!, deal: game.deal!, level: game.level,
    choices: game.players.map(p => p.seat === seat || game.players.every(s => s.ready) ? p.choice : null) as View['choices'],
    ready: game.players.map(p => p.ready) as [boolean, boolean], setup_deadline_at: game.setup_deadline_at?.toISOString() ?? null }),
   ...(game.snapshot && { kings: game.snapshot.rules.kings, hands: game.snapshot.rules.hands }),
   ...(game.end_reason && { result: { winner: game.result === 'white' ? 0 : game.result === 'black' ? 1 : null, reason: game.end_reason } }),
   deadline_at: game.deadline_at?.toISOString() ?? null, server_now: now.toISOString(),
   ...(rules && game.rules && { rules: game.rules }),
   ...(rules && game.state && game.snapshot && { history: { initial_fen: wireFen(JSON.parse(game.state).initialFen), actions: game.snapshot.history } }),
  };
 }
}
