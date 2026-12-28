import { submitIdea, type IdeaWriter } from '../ideas/server';
import { inviteSchema, friendsSchema, invitationsSchema } from '../match/protocol';
/** The website's JSON API (/api/*) and the job endpoints (/internal/*) of the one function (report part 03, sections
 * 4.3, 4.4 and 8). Thin adapters: the game, account and safety services decide; the actor is the verified `sub` of
 * a website session, never input. Errors carry the protocol codes: `{ code, message }`, and a command's refusal is
 * the protocol's `reject` reply. */
import { waitUntil } from '@vercel/functions';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import { readerLevel } from '../match/readers';
import { parse, MatchServiceError, SEAT_KEY, type GameService, type GuestActor } from '../match/service';
import { commandSchema, createSchema, draftSchema, type ClaimReply, type Friend, type GuestReply, type HistoryEntry, type Invite, type InboxEntry, type InvitationPage, type Lobby, type PlayerRecord, type Reply, type View } from '../match/protocol';
import { archiveRoutes, ARCHIVE_UPLOAD, ARCHIVE_BODY, ARCHIVE_OPERATIONS } from './archive-routes';
import { optionsSchema } from '../match/setup-schema';
import { commandLimit, handleSchema, type PluginService } from '../plugin/service';
import { settingsSchema, type PlayerSettings } from '../plugin/settings';
import { noticesBeforeSchema, type AccountService } from '../online/accounts';
import type { SafetyService } from '../online/safety';
import type { AccountNotices, Icon } from '../account/profile';
import { cleanup, DAILY_BUDGET_MS, runDeletions, sweepDeadlines } from '../online/jobs';
import type { Sender } from '../online/mail';
import { createReportNotice } from '../online/report-notice';
import { createTurnMessages, TURN_EMAILS } from '../online/turn-messages';
import { ACTOR_UUID, AuthenticationError, AuthenticationUnavailable, isLoopback, pluginOrigin } from '../plugin/auth';
import { diagnostic } from '../plugin/diagnostics';
import { errorAdmission, readClientError, recordServerError, type ErrorWriter } from '../diagnostics/server';
import { BEACON_BUDGET, funnelAdmission, readFunnelBeacon, scheduleCount, type FunnelWriter } from '../diagnostics/funnel-server';
import { WEB_ACCOUNT_ACCESS_TTL_MS } from './account-access';
import type { WebAccountStatus } from '../online/account-access';

export const MAX_API_BODY = 16 * 1024;
/** Routes that can build or play a match share a bound for each instance, as /mcp has. */
export const MAX_ACTIVE_ENGINE = 4;
/** The iOS app's page (src/platform.ts): the one other origin. It sends a bearer token and no cookies, so CORS adds no ambient authority. */
export const APP_ORIGIN = 'capacitor://localhost';
const AUTH_DOWN = new Set(['ERR_JOSE_GENERIC', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID']); // the key set did not load
const sha256 = (text: string) => createHash('sha256').update(text).digest();
/** The guest seat key header (docs/specs/guest-friend-links). The database stores only its SHA-256. */
export const SEAT_HEADER = 'x-kingdown-seat';
/** The 43-character invite key of an open link (service.ts guestJoin checks it again). */
const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** The only routes that take a guest seat key. Every other route answers a key with 401: the default is to refuse. */
export const GUEST_ROUTES: ReadonlySet<string> = new Set(['POST /api/guest/join', 'GET /api/guest', 'GET /api/games/:id', 'POST /api/games/:id/seen', 'POST /api/games/:id/commands', 'POST /api/games/:id/preview']);
/** Limits with no account (spec, Rules): joins for each server instance, and commands for each guest, in one minute. */
export const GUEST_JOINS_PER_MINUTE = 30, GUEST_COMMANDS_PER_MINUTE = 120, ACCOUNT_COMMANDS_PER_MINUTE = 120;
/** Drop the whole fixed window after one minute. A new identity cannot evict a live one. */
function minuteLimit(limit: number, keys = 1024) {
 const counts = new Map<string, number>();
 let until = 0;
 function full(key: string) {
  if (performance.now() >= until) { counts.clear(); until = performance.now() + 60_000; }
  return (counts.get(key) ?? 0) >= limit || (!counts.has(key) && counts.size >= keys);
 }
 return Object.assign((key: string) => {
  if (full(key)) return false;
  counts.set(key, (counts.get(key) ?? 0) + 1);
  return true;
 }, { full });
}

function peerIp(value: string | string[] | undefined): string | undefined {
 const ip = (Array.isArray(value) ? value[0] : value)?.split(',', 1)[0].trim();
 if (!ip) return;
 const version = isIP(ip);
 if (version === 4) return ip;
 if (version !== 6 || ip.includes('%')) return;
 const canonical = new URL(`http://[${ip}]`).hostname.slice(1, -1);
 const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(canonical);
 if (!mapped) return canonical;
 const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
 return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/** A website session token (Supabase Auth, 1 hour) gives its user ID. Refused: another audience, an OAuth access
 * token for /mcp (it has a client_id), a guest (anonymous), another role. jose checks the signature, issuer and expiry.
 * Reads use this local check until token expiry. Writes also require the injected current-user check. */
export function sessionVerifier(supabaseUrl: string, keys?: JWTVerifyGetKey, { localLoopback = false } = {}): (token: string) => Promise<string> {
 const base = new URL(supabaseUrl);
 const allowedLocal = localLoopback && base.protocol === 'http:' && isLoopback(base.hostname);
 if ((!allowedLocal && base.protocol !== 'https:') || base.username || base.password || base.search || base.hash || base.pathname !== '/') throw new Error('Expected a fixed HTTPS Supabase origin');
 const issuer = `${base.origin}/auth/v1`, jwks = keys ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { timeoutDuration: 5000 });
 return async token => {
  let payload;
  try { ({ payload } = await jwtVerify(token, jwks, { issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256'], requiredClaims: ['sub', 'exp', 'role', 'is_anonymous'] })); }
  catch (error) { throw error instanceof errors.JOSEError && !AUTH_DOWN.has(error.code) ? new AuthenticationError() : new AuthenticationUnavailable(); }
  const audience = Array.isArray(payload.aud) && payload.aud.length === 1 ? payload.aud[0] : payload.aud;
  if (audience !== 'authenticated' || payload.role !== 'authenticated' || payload.is_anonymous !== false || payload.client_id !== undefined
   || typeof payload.sub !== 'string' || !ACTOR_UUID.test(payload.sub)) throw new AuthenticationError();
  return payload.sub.toLowerCase();
 };
}

function respond(res: ServerResponse, status: number, value?: unknown): void {
 if (value === undefined) { res.writeHead(status); res.end(); return; }
 res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value));
}
const failure = (code: MatchServiceError['code'], status: number, message: string) => new MatchServiceError(code, status, message);
/** Headers for every answer, the exact host, and the path; undefined when the request is refused. */
function guard(req: IncomingMessage, res: ServerResponse, origin: string): string | undefined {
 res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
 if (req.headers.host?.toLowerCase() !== new URL(origin).host || !req.url?.startsWith('/')) { respond(res, 403, { code: 'FORBIDDEN', message: 'Untrusted host' }); return; }
 return new URL(req.url, origin).pathname;
}
/** The longest wait for a request body. */
const BODY_MS = 10_000;
async function readJson(req: IncomingMessage, limit = MAX_API_BODY): Promise<unknown> {
 if (Number(req.headers['content-length']) > limit) throw failure('INVALID_INPUT', 413, 'Request body too large');
 const chunks: Buffer[] = []; let bytes = 0;
 // The body has a limit in time, as it has one in size.
 let slow = false; const late = setTimeout(() => { slow = true; req.destroy(); }, BODY_MS);
 try { for await (const chunk of req.iterator({ destroyOnReturn: false })) { if ((bytes += chunk.length) > limit) throw failure('INVALID_INPUT', 413, 'Request body too large'); chunks.push(chunk); } }
 catch (error) { throw slow ? failure('BAD_REQUEST', 408, 'The request took too long') : error; }
 finally { clearTimeout(late); }
 if (!bytes) return undefined;
 try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw failure('INVALID_INPUT', 400, 'Malformed JSON'); }
}

export interface ApiOptions {
 games: GameService; accounts: AccountService; safety: SafetyService;
 recordError?: ErrorWriter; build?: string;
 /** Absent while the inbox is closed. No account or seat is needed to write. */
 ideas?: IdeaWriter;
 /** The invite loop counts (migration 0027): the POST /api/f beacon writes `land` through it. */
 funnel?: FunnelWriter;
 /** The website plays solo on the device; other adapters keep their existing default. */
 localSolo?: boolean;
 muse?: boolean;
 players?: Pick<PluginService, 'settings' | 'profile' | 'handle' | 'block' | 'blocks' | 'toolTry'>;
 publicOrigin: string; operations?: ReadonlySet<string>;
 /** undefined: website sign-in is not configured */ verify?: (token: string) => Promise<string>;
 webAccountAccess?: (fresh?: boolean) => Promise<{ enabled: boolean; expiresAt: number; friends?: boolean }>;
 admit?: (actor: string) => () => void;
 currentUser?: (token: string, actor: string) => Promise<void>;
}
/** `guest`: set only on a GUEST_ROUTES route with a live seat key; `actor` is then the seat ID. The join route has no seat yet (its id is empty). */
type Guest = GuestActor & { hash: string; name: string; recoverOnly?: boolean; admit?: () => boolean };
type Route = (actor: string, id: string, body: unknown, query: URLSearchParams, app?: boolean, guest?: Guest) => Promise<unknown>;
/** The invitation as the website shares it: a link built from the fixed origin, and the short code. */
export type InviteLink = Invite & { url: string };
// The replies that the routes build here. src/api/ios-build-8-replies.test.ts keeps the fields that old iOS builds read.
type Me = { handle: string | null; icon: Icon | null };
export type CreateReply = { view: Omit<View, 'invite'>; invite?: InviteLink };
/** `deletion` only while a deletion waits: every signed-in device can then say so and keep the account. */
export type SettingsReply = { /** Only while this server keeps matches. */ archiveVersion?: 1; settings: PlayerSettings; me: Me & { deletion?: { run_after: string } } };
export type HandleReply = { me: Me; available?: true };
export type RecordReply = Me & AccountNotices & { record: PlayerRecord; blocks: { user_id: string; handle: string | null }[]; next_blocks_after: string | null; history: HistoryEntry[]; next_before: string | null };
export type LobbyReply = Lobby & { server_now: string };
export type BlockReply = { blocked: boolean; view?: View };
export type AckReply = Extract<Reply, { type: 'ack' }>;
export type InvitationsReply = { games: InboxEntry[]; friend_requests: Friend[] } & InvitationPage;
/** `guest_join` and `guest_counts` come only with `?guest=1`: the shipped parsers refuse an unknown field. */
export type StatusReply = WebAccountStatus & { guest_join?: boolean; guest_counts?: boolean; friends?: boolean };
export type { ClaimReply, GuestReply };
const emptySchema = z.strictObject({}).optional();
const startSchema = createSchema.safeExtend({ command_id: commandSchema.shape.command_id });
const findSchema = z.strictObject({ options: optionsSchema.optional(), colour: z.enum(['white', 'black', 'random']).optional(), mode: createSchema.shape.mode, any_rules: z.boolean().optional(), command_id: commandSchema.shape.command_id });
const acceptSchema = z.strictObject({ rating_policy: z.enum(['legacy', 'casual', 'ranked-v1']).optional() }).optional();
const recordSchema = z.strictObject({ before: z.string().max(100).optional(), blocks_after: z.uuid().optional(), notices_before: noticesBeforeSchema.optional() });
const blockTarget = { game_id: z.uuid().optional(), user_id: z.uuid().optional() };
const blockReadSchema = z.strictObject(blockTarget).refine(target => Number(target.game_id !== undefined) + Number(target.user_id !== undefined) === 1);
const blockSchema = z.strictObject({ ...blockTarget, blocked: z.boolean().optional() }).refine(target => Number(target.game_id !== undefined) + Number(target.user_id !== undefined) === 1);
function queryInput(query: URLSearchParams): Record<string, string> {
 const input: Record<string, string> = Object.create(null);
 for (const [key, value] of query) { if (Object.hasOwn(input, key)) throw failure('INVALID_INPUT', 400, 'Repeated query parameter'); input[key] = value; }
 return input;
}
const guestJoinSchema = z.strictObject({ token: z.string().max(100), recover_only: z.literal(true).optional() });
const claimSchema = z.strictObject({ seat_key: z.string().max(100) });
const redeemSchema = z.union([z.strictObject({ invite_id: z.string().regex(/^[a-f0-9]{64}$/) }), z.strictObject({ token: z.string().max(100) }), z.strictObject({ code: z.string().max(20) })]);

export function createApiHandler({ games, accounts, safety, players, publicOrigin, verify, operations, webAccountAccess, admit, currentUser, funnel, ideas, localSolo = false, muse = false }: ApiOptions): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
 const origin = pluginOrigin(publicOrigin);
 const behindVercel = process.env.VERCEL === '1';
 const readAccess = async (fresh = false) => {
  try {
   const access = await webAccountAccess?.(fresh);
   if (access && (!Number.isFinite(access.expiresAt) || performance.now() >= access.expiresAt)) console.error('King Down account switch proof is unavailable');
   return access;
  }
  catch (error) { console.error('King Down account status failed', diagnostic(error)); }
 };
 const accountAccess = async () => {
  const access = await readAccess();
  if (access?.enabled !== true || !Number.isFinite(access.expiresAt) || performance.now() >= access.expiresAt) throw failure('UNAVAILABLE', 503, 'Account play is temporarily unavailable. Try again or play on this device.');
 };
 const playerService = () => { if (!players) throw failure('UNAVAILABLE', 503, 'Account service is not configured'); return players; };
 const recording = ARCHIVE_OPERATIONS.every(key => operations?.has(key));
 const settings = async (actor: string, input: unknown = {}): Promise<SettingsReply> => {
  const service = playerService();
  const [settings, { handle, icon, deletion }] = await Promise.all([service.settings(actor, parse(settingsSchema, input)), service.profile(actor)]);
  return { ...(recording && { archiveVersion: 1 as const }), settings, me: { handle, icon, ...(deletion && { deletion: { run_after: deletion.run_after } }) } };
 };
 // Reopening an invite or retrying a start can return the full board without a separate GET.
 const unreadable = (view: View, query: URLSearchParams) => view.rules?.promotionSet?.startsWith('lineup:') && !readerLevel(query);
 async function readableView(query: URLSearchParams, result: Promise<View>): Promise<View> {
  const view = await result;
  if (unreadable(view, query)) throw failure('MATCH_INCOMPATIBLE', 409, 'Update King Down to open this match.');
  return view;
 }
 const block = async (actor: string, input: z.infer<typeof blockSchema>, query: URLSearchParams): Promise<BlockReply> => {
  const service = playerService(), { blocked: change, ...target } = input;
  const blocked = await service.block(actor, target, change);
  if (change === undefined || !target.game_id) return { blocked };
  const view = await games.view(actor, target.game_id);
  return unreadable(view, query) ? { blocked } : { blocked, view };
 };
 const link = async (actor: string, id: string, input: unknown): Promise<InviteLink> => { const invite = await games.invite(actor, id, input); return { ...invite, url: `${origin}/j#${invite.token}` }; };
 const routes: Record<string, Route> = {
  'GET /api/status': async (_actor, _id, _body, query): Promise<StatusReply> => {
   // The shipped iOS parser needs the exact two-field default response.
   const museStatus = query.get('muse') === '1' ? { muse } : {};
   if (table.some(route => route.method === 'GET' && route.key !== 'GET /api/status' && operations?.has(route.key))) {
    // A residual cached lease can expire in transit and refuse an open page at startup.
    const access = await readAccess(true);
    const remaining = access?.enabled === true && Number.isFinite(access.expiresAt) ? Math.floor(Math.min(WEB_ACCOUNT_ACCESS_TTL_MS, access.expiresAt - performance.now())) : 0;
    if (remaining > 0) {
     const friends = query.get('friends') === '1' && access?.friends === true;
     const guest = query.get('guest') === '1' ? await games.guestAccess().catch(() => ({ join: false, counts: false })) : undefined;
     // A fault in the switch read means no guest offer here: the account status stays as on main.
     // `guest_counts` tells the landing to send its beacon: with both switches off the page sends nothing, as on main.
     const guestStatus = guest ? { guest_join: !!operations?.has('POST /api/guest/join') && guest.join, guest_counts: !!funnel && guest.counts } : {};
     return { account_access: 'open', valid_for_ms: remaining, ...museStatus, ...guestStatus, ...(friends && { friends }) };
    }
   }
   return { account_access: 'closed', valid_for_ms: 0, ...museStatus, ...query.get('guest') === '1' && { guest_join: false, guest_counts: false } };
  },
  // A friend game comes with its invitation (part 03, section 4.4); a lost link gets a new one from /invite.
  'POST /api/games': async (actor, _, body, query, app): Promise<CreateReply> => {
   const { command_id, ...options } = parse(startSchema, body);
   if (localSolo && !app && options.kind === 'solo') throw failure('NOT_ALLOWED', 403, 'Solo games run on this device.');
   await playerService().toolTry(actor, 'kingdown_create');
   const { invite, ...view } = await readableView(query, games.create(actor, options.kind === 'friend' && !options.recipient_id && !options.recipient_handle ? { ...options, open_link: true } : options, command_id, null, readerLevel(query)));
   return { view, ...(invite && { invite: { ...invite, url: `${origin}/j#${invite.token}` } }) };
  },
  'POST /api/games/find': async (actor, _, body, query) => { const input = parse(findSchema, body); await playerService().toolTry(actor, 'kingdown_create'); return readableView(query, games.find(actor, input.options, input.colour, input.command_id, input.any_rules, input.mode, readerLevel(query))); },
  'POST /api/games/:id/accept': (actor, id, body, query) => readableView(query, games.accept(actor, id, parse(acceptSchema, body)?.rating_policy, readerLevel(query))),
  'POST /api/games/:id/cancel': (actor, id, body) => { parse(emptySchema, body); return games.cancel(actor, id); },
  'GET /api/lobby': async (actor): Promise<LobbyReply> => ({ ...await games.lobby(actor), server_now: new Date().toISOString() }),
  'GET /api/games/:id': async (actor, id, _, query, _app, guest) => {
   const since = query.get('since');
   if (since !== null && !/^\d{1,4}$/.test(since)) throw failure('INVALID_INPUT', 400, 'Invalid revision');
   if (!guest && query.get('seat_only') === '1') return games.hasAccountSeat(actor, id);
   return readableView(query, games.view(guest ? { guest: guest.guest } : actor, id, since === null ? undefined : Number(since)));
  },
  // A guest has no account counters: the API counts its commands and previews in memory (GUEST_COMMANDS_PER_MINUTE).
  'POST /api/games/:id/preview': async (actor, id, body, _query, _app, guest) => { const input = parse(draftSchema, body); if (!guest) await playerService().toolTry(actor, 'kingdown_computer'); return games.previewDraft(guest ? { guest: guest.guest } : actor, id, input); },
  'POST /api/games/:id/seen': (actor, id, body, _query, _app, guest) => { parse(z.strictObject({}).optional(), body); return games.seen(guest ? { guest: guest.guest } : actor, id); },
  'POST /api/games/:id/commands': async (actor, id, body, query, app, guest): Promise<AckReply> => {
   const type = (body as { action?: { type?: unknown } } | null)?.action?.type;
   if (guest) {
    if (type === 'rematch' && !games.parts?.guestRematch) throw failure('ACCOUNT_NEEDED', 403, 'Sign in to play again with this player.');
    const view = await games.command({ guest: guest.guest }, id, body, 'web', readerLevel(query)); return { type: 'ack', command_id: (body as { command_id: string }).command_id, revision: view.revision, view };
   }
   if (localSolo && !app && type === 'computer') throw failure('NOT_ALLOWED', 403, 'The Bot plays on this device.');
   if (localSolo && !app && type === 'rematch' && (await games.view(actor, id)).kind === 'solo') throw failure('NOT_ALLOWED', 403, 'Solo games run on this device.');
   const limit = commandLimit((body as { action?: { type?: unknown; choice?: unknown } } | null)?.action); if (limit) await playerService().toolTry(actor, limit); const view = await games.command(actor, id, body, 'web', readerLevel(query)); return { type: 'ack', command_id: (body as { command_id: string }).command_id, revision: view.revision, view }; },
  // Guest seats (docs/specs/guest-friend-links). An account has no seat key, so it gets FORBIDDEN on the two guest-only routes.
  'POST /api/guest/join': (_actor, _id, body, query, _app, guest) => { if (!guest) throw failure('FORBIDDEN', 403, 'This route is for a guest seat.'); return readableView(query, games.guestJoin(guest.hash, parse(guestJoinSchema, body).token, guest.admit, guest.recoverOnly, readerLevel(query))); },
  'GET /api/guest': (_actor, _id, _body, _query, _app, guest): Promise<GuestReply> => { if (!guest) throw failure('FORBIDDEN', 403, 'This route is for a guest seat.'); return games.guest({ id: guest.guest, name: guest.name }); },
  'POST /api/guest/claim': async (actor, _id, body): Promise<ClaimReply> => {
   const input = parse(claimSchema, body);
   // A claim works while the join switch is off, so a guest can still keep a game; it needs only the 0028 tables.
   if (!(await games.guestAccess()).ready) throw failure('GUEST_OFF', 403, 'Guest seats are not available.');
   return games.claim(actor, input.seat_key);
  },
  'POST /api/games/:id/invite': (actor, id, body) => link(actor, id, parse(inviteSchema, body ?? {})),
  'POST /api/invites/preview': (actor, _, body, query) => {
   const key = parse(redeemSchema, body);
   if ('token' in key && query.get('resume') === '1') return games.preview(actor, key.token, true);
   return games.preview(actor, 'invite_id' in key ? key : 'token' in key ? key.token : key.code);
  },
  'POST /api/invites/redeem': (actor, _, body, query) => { const key = parse(redeemSchema, body); return readableView(query, games.join(actor, 'invite_id' in key ? key : 'token' in key ? key.token : key.code, readerLevel(query))); },
  'GET /api/friends': (actor, _, __, query) => games.friends(actor, parse(friendsSchema, queryInput(query))),
  'POST /api/invites/:id/decline': (actor, id, body) => { parse(emptySchema, body); return games.declineInvite(actor, id); },
  'GET /api/me/games': async (actor, _, __, query): Promise<InboxEntry[] | InvitationsReply> => {
   const input = query.has('invitations') ? queryInput(query) : undefined, listed = await games.inbox(actor);
   if (accounts.turnEmails) waitUntil(accounts.here(actor)); // after the list, so the two never hold a database connection each
   if (!input) return listed;
   delete input.invitations;
   return { games: listed, ...await games.invitations(actor, parse(invitationsSchema, input)), friend_requests: await games.friendRequests(actor) };
  },
  'GET /api/me/profile': actor => accounts.profile(actor),
  'PATCH /api/me/profile': (actor, _, body) => accounts.updateSettings(actor, body),
  'GET /api/me/settings': actor => settings(actor),
  'PATCH /api/me/settings': (actor, _, body) => settings(actor, body),
  'POST /api/me/handle': async (actor, _, body): Promise<HandleReply> => { const input = parse(handleSchema, body), { handle, icon } = await playerService().handle(actor, input); return { me: { handle, icon }, ...(input.check && { available: true }) }; },
  'GET /api/me/record': async (actor, _, __, query): Promise<RecordReply> => {
   const { before, blocks_after, notices_before } = parse(recordSchema, queryInput(query)), service = playerService();
   // One after the other, so that one page uses one database connection.
   const { handle, icon } = await service.profile(actor), record = await games.record(actor), history = await games.history(actor, before);
   const blocks = await service.blocks(actor, blocks_after), notices = await accounts.notices(actor, notices_before);
   return { handle, icon, record, ...notices, blocks: blocks.slice(0, 50), next_blocks_after: blocks.length > 50 ? blocks[49].user_id : null, history: history.games, next_before: history.next_before };
  },
  'GET /api/blocks': (actor, _, __, query) => block(actor, parse(blockReadSchema, queryInput(query)), query),
  'POST /api/blocks': (actor, _, body, query) => block(actor, parse(blockSchema, body), query),
  'POST /api/me/deletion': actor => accounts.requestDeletion(actor),
  // A sign-in cancels a deletion in the database (0008); the website also calls this after a sign-in.
  'DELETE /api/me/deletion': actor => accounts.cancelDeletion(actor),
  'GET /api/me/notifications': actor => accounts.notificationPrefs(actor),
  'PUT /api/me/notifications': (actor, _, body) => accounts.setNotificationPrefs(actor, body),
  'POST /api/me/progress': (actor, _, body) => accounts.joinProgress(actor, body),
  'GET /api/relations': actor => accounts.relations(actor),
  'POST /api/relations': (actor, _, body) => accounts.relate(actor, body),
  'DELETE /api/relations': (actor, _, body) => accounts.unrelate(actor, body),
  'POST /api/reports': async (actor, _, body) => { await playerService().toolTry(actor, 'kingdown_report'); return safety.report(actor, body); },
 };
 // The archive is a separately enabled set. Its caller must allow every operation explicitly.
 if (recording) Object.assign(routes, archiveRoutes(accounts.store, queryInput));
 const created = new Set(['POST /api/games', 'POST /api/reports']);
 const table = Object.entries(routes).map(([key, run]) => { const [method, path] = key.split(' '); return { key, method, dynamic: path.includes(':id'), pattern: new RegExp(`^${path.replace(':id', '([^/]+)')}$`), run }; });
 let active = 0, uploading = false;
 // Reserve engine capacity for live moves. The database limits replay work across instances.
 const archiveReads = minuteLimit(120,10000);
 // Two doors for requests with no account. Each has its own limits, so the first cannot use up the second.
 // `open`: the status read and a join, which anybody can send. `play`: a guest seat, counted by its key, because a
 // school class or a family has one address and each active match reads about 20 times a minute.
 const doors = { open: { peer: minuteLimit(180), instance: minuteLimit(1800), active: 0 }, play: { peer: minuteLimit(1200), instance: minuteLimit(6000), active: 0 } };
 const ideaPeer = minuteLimit(12), ideaInstance = minuteLimit(120);
 let activeIdeas = 0;
 const seatCalls = minuteLimit(180, 10_000), badKeys = minuteLimit(180), goodSeats = new Set<string>(), accountCommand = minuteLimit(ACCOUNT_COMMANDS_PER_MINUTE, 10_000);
 const admitJoin = minuteLimit(GUEST_JOINS_PER_MINUTE), guestCommand = minuteLimit(GUEST_COMMANDS_PER_MINUTE), admitBeacon = funnelAdmission();
 // Read these options only in website builds to keep the plugin function unchanged.
 const recorder = import.meta.env?.KINGDOWN_ERROR_RECORDER !== false ? arguments[0] as ApiOptions : undefined;
 const admitError = import.meta.env?.KINGDOWN_ERROR_RECORDER !== false ? errorAdmission() : undefined;
 return async (req, res) => {
  const app = req.headers.origin === APP_ORIGIN, site = req.headers['sec-fetch-site'];
  if (app) { res.setHeader('Access-Control-Allow-Origin', APP_ORIGIN); res.setHeader('Vary', 'Origin'); }
  const preflight = (methods: string) => {
   req.resume(); res.writeHead(204, { 'Cache-Control': 'no-store', 'Access-Control-Allow-Methods': methods, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kingdown-Seat', 'Access-Control-Max-Age': '600' }); res.end();
  };
  const notFound = () => {
   res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
   req.resume(); respond(res, 404, { code: 'NOT_FOUND', message: 'Not found' });
  };
  if (req.url === '/api/ideas') {
   if (!ideas) { notFound(); return; }
   if (guard(req, res, origin) === undefined) { req.resume(); return; }
   const reject = (status: number) => { req.resume(); respond(res, status); };
   if (app ? site && site !== 'cross-site' : req.headers.origin !== origin || site && site !== 'same-origin') return reject(403);
   if (app && req.method === 'OPTIONS') { preflight('POST'); return; }
   if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reject(405); }
   if (req.headers.authorization || req.headers[SEAT_HEADER]) return reject(400);
   if (req.headers['content-encoding'] || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')) return reject(415);
   const ip = (behindVercel ? peerIp(req.headers['x-vercel-forwarded-for']) ?? peerIp(req.headers['x-real-ip']) : undefined)
    ?? peerIp(req.socket.remoteAddress) ?? 'local';
   if (activeIdeas >= 2 || !ideaPeer(ip) || !ideaInstance('all')) { res.setHeader('Retry-After', '60'); return reject(429); }
   activeIdeas++;
   try {
    let input: unknown;
    try { input = await readJson(req); }
    catch (error) { return reject(error instanceof MatchServiceError ? error.status : 400); }
    // No body, account lookup, diagnostic or submitted text in any response or log.
    respond(res, await submitIdea(ideas, input));
   } catch { respond(res, 503); }
   finally { activeIdeas--; }
   return;
  }
  // Fault reports need no account or account-access switch.
  const reports = import.meta.env?.KINGDOWN_ERROR_RECORDER !== false && req.url?.split(/[?#]/, 1)[0] === '/api/client-errors';
  if (reports && app && req.method === 'OPTIONS' && req.headers.host?.toLowerCase() === new URL(origin).host) { preflight('POST'); return; }
  if (reports && req.method === 'POST') {
   res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
   try {
    if (recorder?.recordError && req.headers.host?.toLowerCase() === new URL(origin).host
     && (req.headers.origin === origin && (!site || site === 'same-origin') || app && (!site || site === 'cross-site')) && admitError!()) {
     const report = await readClientError(req);
     if (report) await recorder.recordError(report);
    }
   } catch { /* Dropped reports have the same empty response. */ }
   req.resume(); respond(res, 204); return;
  }
  // The count beacon (spec, Counts): no account, no switch check here, the same empty reply each time. Website pages only.
  if (req.url?.split(/[?#]/, 1)[0] === '/api/f' && req.method === 'POST') {
   res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
   try {
    if (funnel && req.headers.host?.toLowerCase() === new URL(origin).host && req.headers.origin === origin && (!site || site === 'same-origin') && admitBeacon()) {
     const beacon = await readFunnelBeacon(req);
     if (beacon) scheduleCount(funnel, beacon.e, beacon.s, beacon.d, BEACON_BUDGET);
    }
   } catch { /* Dropped counts have the same empty response. */ }
   req.resume(); respond(res, 204); return;
  }
  if (!operations?.size) { notFound(); return; }
  const path = req.url?.startsWith('/') && URL.canParse(req.url, origin) ? new URL(req.url, origin).pathname : '';
  const matched = table.flatMap(route => { const found = route.pattern.exec(path); return found ? [{ ...route, id: found[1] ?? '' }] : []; });
  const matches = matched.some(route => !route.dynamic) ? matched.filter(route => !route.dynamic) : matched;
  const route = matches.find(r => r.method === req.method), allowed = matches.filter(r => operations.has(r.key));
  if (route ? !operations.has(route.key) : !allowed.length) { notFound(); return; }
  if (guard(req, res, origin) === undefined) return;
  // Same origin, or the iOS app's exact origin with CORS: a browser sends Origin on a cross-site call (and every preflight).
  const crossSite = site !== undefined && site !== 'same-origin' && site !== 'none';
  if (app ? crossSite && site !== 'cross-site' : req.headers.origin !== undefined && req.headers.origin !== origin || crossSite) { respond(res, 403, { code: 'FORBIDDEN', message: 'Cross-origin requests are refused' }); return; }
  if (app && req.method === 'OPTIONS') { preflight(allowed.map(r => r.method).join(', ')); return; }
  if (!route) { req.resume(); res.setHeader('Allow', allowed.map(r => r.method).join(', ')); respond(res, 405, { code: 'NOT_ALLOWED', message: 'Method not allowed' }); return; }
  const engine = ['POST /api/games', 'POST /api/games/find', 'POST /api/games/:id/accept', 'POST /api/invites/redeem', 'POST /api/games/:id/commands', 'POST /api/games/:id/preview', 'POST /api/guest/join'].includes(route.key) || route.key === ARCHIVE_UPLOAD;
  let body: unknown, read = false, held = false, holdsUpload = false, release: (() => void) | undefined;
  let door: typeof doors.open | undefined;
  // Only Vercel supplies these headers. A standalone server trusts the socket.
  const peer = () => (behindVercel ? peerIp(req.headers['x-vercel-forwarded-for']) ?? peerIp(req.headers['x-real-ip']) : undefined) ?? peerIp(req.socket?.remoteAddress) ?? 'local';
  const admitGuest = (to: typeof doors.open, seat?: string) => {
   const busy = to.active >= MAX_ACTIVE_ENGINE - 1;
   // A seat that this instance has read already has its own limit and the one of its address, and no other.
   const good = !!seat && goodSeats.has(seat);
   if (busy || seat && (!good && badKeys.full(peer()) || !seatCalls(seat)) || !to.peer(peer()) || !good && !to.instance('all')) {
    res.setHeader('Retry-After', busy ? '1' : '60');
    throw new MatchServiceError('RATE_LIMITED', 429, 'Too many guest requests. Retry later.', busy ? { busy: true } : undefined);
   }
   to.active++; door = to;
  };
  const joinShut = () => { res.setHeader('Retry-After', '60'); return failure('RATE_LIMITED', 429, 'Too many guests are joining. Wait one minute, then try again.'); };
  try {
   if (route.key === 'GET /api/status') {
    req.resume(); res.setHeader('Referrer-Policy', 'no-referrer');
    const query = new URL(req.url!, origin).searchParams;
    if (query.get('guest') === '1') admitGuest(doors.open);
    respond(res, 200, await route.run('', '', undefined, query)); return;
   }
   const seatKey = req.headers[SEAT_HEADER];
   let actor: string, guest: Guest | undefined;
   if (seatKey !== undefined && req.headers.authorization !== undefined) throw failure('BAD_REQUEST', 400, 'Send one credential: a session or a guest seat key.');
   if (seatKey !== undefined) {
    // A guest: a fixed route list, the switch read on each request, and the seat row read on each request (no cache).
    if (!GUEST_ROUTES.has(route.key)) throw failure('UNAUTHENTICATED', 401, 'Sign in again');
    // The key format first: a badly formed key costs no database read.
    if (typeof seatKey !== 'string' || !SEAT_KEY.test(seatKey)) throw failure('SEAT_INVALID', 401, 'This guest seat is not valid. Open the invitation again, or sign in.');
    // Bound guest readers before they buffer any body or take a shared write slot.
    const seatHash = createHash('sha256').update(seatKey).digest('hex');
    if (route.key === 'POST /api/guest/join') admitGuest(doors.open); else admitGuest(doors.play, seatHash);
    let recoverOnly = false;
    if (route.key === 'POST /api/guest/join') {
     // The other cheap checks of a join with no account, before any write slot or database read: the body and its token
     // format, then a look at the instance window (only a join that finds its invite row spends it).
     body = await readJson(req); read = true;
     const input = parse(guestJoinSchema, body);
     recoverOnly = input.recover_only === true;
     if (!INVITE_TOKEN.test(input.token.trim())) throw failure('INVALID_INPUT', 400, 'Invalid invitation');
     if (!recoverOnly && admitJoin.full('instance')) throw joinShut();
    }
    await accountAccess();
    const access = await games.guestAccess();
    if (!access.play) throw failure('GUEST_OFF', 403, 'Guest seats are not available. Sign in to play.');
    if (route.key === 'POST /api/guest/join') {
     // The service calls admit once the invite row exists: only then does the join spend the instance window, take a
     // write slot and an engine slot. A join with a junk token holds none of them.
     const seatActor = `seat:${seatHash}`;
     guest = { guest: '', hash: seatHash, name: '', recoverOnly: recoverOnly || !access.join, admit: () => {
      if (admitJoin.full('instance')) { joinShut(); return false; }
      if (!admit) throw failure('UNAVAILABLE', 503, 'Website writes are not configured');
      if (active >= MAX_ACTIVE_ENGINE) { res.setHeader('Retry-After', '1'); throw failure('UNAVAILABLE', 503, 'This server instance is busy. Retry.'); }
      release = admit(`guest:${seatActor}`);
      // The window is spent last, so a busy instance costs the guest no join of the window.
      if (!admitJoin('instance')) { joinShut(); return false; }
      active++; held = true; return true;
     } }; actor = seatActor;
    } else {
     const seat = await games.guestSeat(seatHash).catch(error => { if (error?.code === 'SEAT_INVALID') { badKeys(peer()); goodSeats.delete(seatHash); } throw error; });
     if (goodSeats.size >= 10_000) goodSeats.clear();
     goodSeats.add(seatHash); guest = { guest: seat.id, hash: seatHash, name: seat.name }; actor = seat.id; }
    if (route.method !== 'GET' && route.key !== 'POST /api/guest/join') {
     if (!admit) throw failure('UNAVAILABLE', 503, 'Website writes are not configured');
     if ((route.key === 'POST /api/games/:id/commands' || route.key === 'POST /api/games/:id/preview') && !guestCommand(actor)) throw failure('RATE_LIMITED', 429, 'Too many moves. Wait one minute, then try again.');
     body = await readJson(req); read = true;
     release = admit(`guest:${actor}`);
    }
   } else {
    await accountAccess();
    if (!verify) throw failure('UNAVAILABLE', 503, 'Website sign-in is not configured');
    const bearer = /^Bearer ([A-Za-z0-9._~-]{1,16384})$/i.exec(req.headers.authorization ?? '')?.[1];
    try { if (!bearer) throw new AuthenticationError(); actor = await verify(bearer); }
    catch (error) {
     if (error instanceof AuthenticationUnavailable) { res.setHeader('Retry-After', '5'); throw failure('UNAVAILABLE', 503, error.message); }
     res.setHeader('WWW-Authenticate', 'Bearer'); throw failure('UNAUTHENTICATED', 401, 'Sign in again');
    }
    await accountAccess();
    if (route.method === 'GET' && route.key.startsWith('GET /api/me/archive') && !archiveReads(actor)) {
     throw failure('RATE_LIMITED',429,'Too many history requests. Wait one minute, then try again.');
    }
    if (route.method !== 'GET') {
     if (!admit || !currentUser) throw failure('UNAVAILABLE', 503, 'Website writes are not configured');
     if ((route.key === 'POST /api/games/:id/commands' || route.key === 'POST /api/games/:id/accept') && !accountCommand(actor)) throw failure('RATE_LIMITED', 429, 'Too many moves. Wait one minute, then try again.');
     body = await readJson(req, route.key === ARCHIVE_UPLOAD ? ARCHIVE_BODY : MAX_API_BODY); read = true; // before the write slot
     // Take at most one shared write slot for recording, even while the identity
     // provider is slow. A second device can retry without competing with a live move.
     if (route.key === ARCHIVE_UPLOAD) {
      if (uploading) {
       res.setHeader('Retry-After','1');
       throw new MatchServiceError('UNAVAILABLE',503,'Another replay is saving. Retry.',{busy:true});
      }
      uploading = holdsUpload = true;
     }
     release = admit(actor);
     try { await currentUser(bearer!, actor); }
     catch (error) { if (error instanceof AuthenticationUnavailable || error instanceof AuthenticationError) throw error; throw new AuthenticationUnavailable(); }
     await accountAccess();
    }
   }
   if (!read) body = await readJson(req);
   await accountAccess();
   if (engine && !guest?.admit) {
    if (active >= MAX_ACTIVE_ENGINE) { res.setHeader('Retry-After', '1'); throw failure('UNAVAILABLE', 503, 'This server instance is busy. Retry.'); }
    active++; held = true;
   }
   try {
    // The service checks the ID (a UUID), so the path segment goes as it is.
    const value = await route.run(actor, route.id, body, new URL(req.url!, origin).searchParams, app, guest);
    respond(res, value === undefined ? 204 : created.has(route.key) ? 201 : 200, value);
   } finally { if (held) { active--; held = false; } }
  } catch (error) {
   const known = error instanceof MatchServiceError ? error : error instanceof AuthenticationUnavailable ? failure('UNAVAILABLE', 503, error.message) : error instanceof AuthenticationError ? failure('UNAUTHENTICATED', 401, 'Sign in again') : failure('UNAVAILABLE', 500, 'Request failed. Retry.');
   if (known.status === 429 && !res.hasHeader('Retry-After')) res.setHeader('Retry-After', '60');
   if (known.status === 503 && !res.hasHeader('Retry-After')) res.setHeader('Retry-After', '5');
   if (known.status === 401 && known.code === 'UNAUTHENTICATED') res.setHeader('WWW-Authenticate', 'Bearer');
   if (known.status === 413) { res.setHeader('Connection', 'close'); req.resume(); }
   if (known.status >= 500 && known.status !== 503) console.error('King Down API failed', { route: route.key, requestId: randomUUID(), ...diagnostic(error) });
   const commandId = (body as { command_id?: unknown } | undefined)?.command_id;
   respond(res, known.status, { ...(route.key === 'POST /api/games/:id/commands' && { type: 'reject', command_id: typeof commandId === 'string' ? commandId : '' }), code: known.code, message: known.message, ...known.details });
   if (import.meta.env?.KINGDOWN_ERROR_RECORDER !== false) {
    release?.(); release = undefined;
    if (!(error instanceof MatchServiceError || error instanceof AuthenticationError || error instanceof AuthenticationUnavailable)) waitUntil(recordServerError(recorder?.recordError, route.key === 'POST /api/guest/claim' ? new Error('Guest claim failed') : error, route.key.split(' ')[1], recorder?.build ?? ''));
   }
  } finally { if (holdsUpload) uploading = false; release?.(); if (door) door.active--; }
 };
}

export interface InternalOptions { games: GameService; publicOrigin: string; /** at least 32 characters; else /internal answers 503 */ secret?: string; /** the emails; none when mail is not configured */ send?: Sender; /** where the notice of a player's report goes; none without it */ reportsTo?: string; /** the "your turn" emails; the owner's switch decides */ turnEmails?: boolean }
/**
 * pg_cron calls these through pg_net with the shared secret (supabase/ops/cron.sql). Each job is idempotent.
 * `startedAt` is the request start, before any server startup work (tools/plugin-server.mjs), so the daily budget holds.
 */
export function createInternalHandler({ games, publicOrigin, secret, send, reportsTo, turnEmails = TURN_EMAILS }: InternalOptions): (req: IncomingMessage, res: ServerResponse, startedAt?: number) => Promise<void> {
 const origin = pluginOrigin(publicOrigin), expected = secret && secret.length >= 32 ? sha256(secret) : undefined;
 const jobs: Record<string, (deadline: number) => Promise<object>> = {
  '/internal/tick': async () => ({ ended: await sweepDeadlines(games) }),
  // Its own route: it is there only with an address and the mail settings, and no email goes out before a person starts its schedule (supabase/ops/cron.sql).
  ...(reportsTo && send && { '/internal/reports': createReportNotice({ pool: () => games.store.pool, to: reportsTo, send }) }),
  // The same: it is there only with the owner's switch and the mail settings, and it has its own schedule.
  ...(turnEmails && send && { '/internal/messages': createTurnMessages({ pool: () => games.store.pool, publicOrigin: origin, secret, send }) }),
  // The cleanup first, so a deletion that fails does not stop it. One budget covers the cleanup, the deletions and the emails.
  '/internal/daily': async deadline => { const cleaned = await cleanup(games, new Date(), deadline); return { deleted: await runDeletions(games, send, deadline), ...cleaned }; },
 };
 return async (req, res, startedAt = Date.now()) => {
  const path = guard(req, res, origin); if (path === undefined) return;
  req.resume(); // the jobs read no body
  if (!expected) { respond(res, 503, { code: 'UNAVAILABLE', message: 'Internal jobs are not configured' }); return; }
  const given = req.headers['x-kingdown-internal'];
  // Equal-length digests, so the compare takes the same time for every wrong secret.
  if (typeof given !== 'string' || !timingSafeEqual(sha256(given), expected)) { respond(res, 403, { code: 'FORBIDDEN', message: 'Internal secret required' }); return; }
  const job = Object.hasOwn(jobs, path) ? jobs[path] : undefined;
  if (!job) { respond(res, 404, { code: 'NOT_FOUND', message: 'Not found' }); return; }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); respond(res, 405, { code: 'NOT_ALLOWED', message: 'Method not allowed' }); return; }
  try { respond(res, 200, await job(startedAt + DAILY_BUDGET_MS)); }
  catch (error) {
   const known = error instanceof MatchServiceError ? error : undefined;
   if (!known) console.error('King Down job failed', { path, requestId: randomUUID(), ...diagnostic(error) });
   respond(res, known?.status ?? 500, { code: known?.code ?? 'UNAVAILABLE', message: known?.message ?? 'Job failed' });
  }
 };
}
