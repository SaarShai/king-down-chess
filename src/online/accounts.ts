/** The online account (report part 01, sections 5.3 to 5.8; part 03, section 8.8): handle, icon, privacy
 * settings, follows and blocks, the deletion request and alert choices. Server only, on the store's pool
 * (the runtime role). The actor is a verified user ID, never input; other input is `unknown` and checked here. */
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { CHALLENGE_FROM, lookAlike, newHandleProblem, ICONS, NOTIFY_DEFAULTS, ONLINE_VISIBLE_TO, RENAME_DAYS, type MyProfile, type NotifyKind, type NotifyPrefs, type AccountNotice, type AccountNotices } from '../account/profile';
import { INVITE_NOTICES, TOO_MANY_TRIES } from '../match/invite-notices';
import { fail, id, parse } from '../match/service';
import { DECLINE_DAYS, MatchServiceError, mutual, privateRename, requested, REQUEST_DAYS, type PostgresMatchStore } from '../match/store';
import { EMAIL_DEFAULT, TURN_EMAILS } from './turn-messages';

const DAY = 86_400_000;
/** A decimal PostgreSQL bigint, kept as text so IDs above Number.MAX_SAFE_INTEGER stay exact. */
export const noticesBeforeSchema = z.string().refine(value => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n, 'Expected a positive notice ID');
const moderationNotice = z.object({ action_id: z.number().int().positive().safe(), action: z.enum(['warning', 'rename', 'hide', 'suspension']), statement: z.string(), ends_at: z.iso.datetime({ offset: true }).nullable() });
const appealNotice = z.object({ action_id: z.number().int().positive().safe(), status: z.enum(['upheld', 'reversed']), note: z.string() });
type Client = Pool | PoolClient;
const settingsSchema = z.strictObject({
  icon: z.string().refine(key => Object.hasOwn(ICONS, key)).nullable(),
  challenge_from: z.enum(CHALLENGE_FROM), online_visible_to: z.enum(ONLINE_VISIBLE_TO),
  quiet_mode: z.boolean(), accepting_games: z.boolean(), on_leaderboards: z.boolean(),
}).partial().refine(changes => Object.keys(changes).length > 0);
const FOLDED = "translate(handle,'1l0-_','iio')"; // as lookAlike (account/profile.ts)
/** Another player has this name or one that looks the same, or somebody had it before. The player's own old names count too: the server may read only the names of that list, not whose they were.
 * shortcut: it reads every name; add an index on the folded form when there are 100,000 players. */
export const handleTaken = async (client: Client, actor: string, handle: string): Promise<boolean> =>
  (await client.query(`select exists(select from public.profiles where ${FOLDED}=$1 and id<>$2) or exists(select from public.reserved_handles where ${FOLDED}=$1) as taken`, [lookAlike(handle), actor])).rows[0].taken;
/** One other player: by handle, by a game you share with them, or by user ID. */
export const targetSchema = { handle: z.string().max(40).optional(), game_id: z.string().optional(), user_id: z.string().optional() };
const relationSchema = z.strictObject({ kind: z.enum(['follow', 'block']), ...targetSchema });
type Target = { handle?: string; game_id?: string; user_id?: string };
/** SQL: the rows of relations between $1 and $2, both ways. */
const PAIR = 'user_id=$1 and other_id=$2 or user_id=$2 and other_id=$1';
/** A player has at most this many requests with no answer. A refused, blocked or withdrawn one counts until its 30 days end, so that the number tells nothing. */
const OPEN_REQUESTS = 20;
const channels = z.strictObject({ email: z.boolean(), push: z.boolean() }).partial();
const prefsSchema = z.partialRecord(z.enum(Object.keys(NOTIFY_DEFAULTS) as [NotifyKind, ...NotifyKind[]]), channels);

/** The marks of account/progress.ts: names with whole numbers. The database has the same limits (0031). */
const progressSchema = z.strictObject({ marks: z.record(z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/), z.int().min(1).max(1_000_000)) });

/** SQL: the name of the other player `p` in a row `r` of relations; none when that player blocks the reader. */
export const knownName = `case when not ${privateRename('r.user_id', 'p')} and not exists(select from public.relations b where b.user_id=r.other_id and b.other_id=r.user_id and b.kind='block') then p.handle end as handle`;
/** The user ID of the one player that `target` names; never the actor. A game names your opponent in it. */
export async function who(client: Client, actor: string, target: Target): Promise<string> {
  if ([target.handle, target.game_id, target.user_id].filter(value => value !== undefined).length !== 1) fail('INVALID_INPUT', 400, 'Name one player: a handle, a game or a user ID');
  const result = target.handle !== undefined ? await client.query('select id from public.profiles where handle=$1', [target.handle.trim().toLowerCase()])
    : target.game_id !== undefined ? await client.query('select op.user_id as id from public.game_players me join public.game_players op on op.game_id=me.game_id and op.seat<>me.seat where me.game_id=$1 and me.user_id=$2', [id(target.game_id), actor])
    : await client.query('select id from public.profiles where id=$1', [id(target.user_id)]);
  const other: string = result.rows[0]?.id ?? fail('NOT_FOUND', 404, 'Player not found');
  return other === actor ? fail('INVALID_INPUT', 400, 'Name another player') : other;
}
const missingRequest = () => fail('NOT_FOUND', 404, 'This friend request is no longer available.');
async function contactTarget(client: Client, actor: string, target: Target): Promise<string | null> {
  try { return await who(client, actor, target); }
  catch (error) {
    if (error instanceof MatchServiceError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}
/** `who` for a block and a report. The limit of names never stops one; only names that nobody has count (`missTry`). */
export async function whoToStop(store: PostgresMatchStore, actor: string, target: Target): Promise<string> {
  if (target.handle === undefined) return who(store.pool, actor, target);
  await store.missTry(actor);
  try { return await who(store.pool, actor, target); }
  catch (error) { if ((error as { code?: string }).code === 'NOT_FOUND') await store.missTry(actor, true); throw error; }
}

export class AccountService {
  /** When `here` last wrote for a player, on this server instance. */
  private readonly lastHere = new Map<string, number>();
  constructor(readonly store: PostgresMatchStore, readonly turnEmails: boolean = TURN_EMAILS) {}
  /** The actor's own profile: handle, when a rename opens, settings and a waiting deletion. */
  async profile(actor: string, client: Client = this.store.pool): Promise<MyProfile> {
    actor = id(actor);
    const result = await client.query(`select p.id as user_id,p.handle,p.handle_changed_at,p.icon,p.challenge_from,p.online_visible_to,p.quiet_mode,p.accepting_games,p.on_leaderboards,d.requested_at,d.run_after
      from public.profiles p left join public.account_deletions d on d.user_id=p.id and d.cancelled_at is null and d.done_at is null where p.id=$1`, [actor]);
    const { handle_changed_at, requested_at, run_after, ...row } = result.rows[0] ?? fail('NOT_FOUND', 404, 'Profile not found');
    const opens = row.handle && handle_changed_at ? new Date(handle_changed_at.getTime() + RENAME_DAYS * DAY) : null;
    return { ...row, can_rename_at: opens && opens > new Date() ? opens.toISOString() : null,
      deletion: requested_at ? { requested_at: requested_at.toISOString(), run_after: run_after.toISOString() } : null };
  }
  /** Only the actor's own moderation and appeal notices. Payload is projected to the player's safe DTO. */
  async notices(actor: string, before?: string): Promise<AccountNotices> {
    const cursor = parse(noticesBeforeSchema.optional(), before);
    const rows = (await this.store.pool.query("select id::text,kind,payload,created_at from public.notifications where user_id=$1 and kind in ('moderation','appeal') and ($2::bigint is null or id<$2) order by notifications.id desc limit 21", [id(actor), cursor ?? null])).rows;
    const notices: AccountNotice[] = rows.slice(0, 20).map(row => {
      const base = { id: row.id, created_at: row.created_at.toISOString() };
      if (row.kind === 'moderation') {
        const payload = moderationNotice.safeParse(row.payload);
        const data = payload.success ? payload.data : fail('UNAVAILABLE', 503, 'An account notice could not be read');
        return { ...base, kind: 'moderation', action_id: data.action_id, action: data.action, text: data.statement, ends_at: data.ends_at };
      }
      const payload = appealNotice.safeParse(row.payload);
      const data = payload.success ? payload.data : fail('UNAVAILABLE', 503, 'An account notice could not be read');
      return { ...base, kind: 'appeal', action_id: data.action_id, status: data.status, text: data.note };
    });
    return { notices, next_notices_before: rows.length > 20 ? notices.at(-1)!.id : null };
  }
  /** Picks or changes the handle: the first pick and the first change are free, then one change in 90 days.
   * Migration 0008 keeps every old handle reserved and refuses a reserved one. */
  async setHandle(actor: string, input: unknown): Promise<MyProfile> {
    actor = id(actor); const handle = parse(z.strictObject({ handle: z.string().max(40) }), input).handle.trim().toLowerCase();
    const problem = newHandleProblem(handle);
    return this.store.transaction(async client => {
      await this.store.lockAccounts(client, [actor]);
      const row = (await client.query('select handle,handle_changed_at from public.profiles where id=$1 for update', [actor])).rows[0] ?? fail('NOT_FOUND', 404, 'Profile not found');
      if (row.handle === handle) return this.profile(actor, client); // a name from before the newer rules stays
      if (problem) fail('INVALID_INPUT', 400, problem);
      if (row.handle && row.handle_changed_at > new Date(Date.now() - RENAME_DAYS * DAY)) fail('NOT_ALLOWED', 409, `You can change your handle once in ${RENAME_DAYS} days`);
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['handle:' + lookAlike(handle)]); // two look-alike names at the same moment
      if (await handleTaken(client, actor, handle)) fail('HANDLE_TAKEN', 409, 'This handle is taken');
      try { await client.query('update public.profiles set handle=$2,handle_changed_at=case when handle is null then handle_changed_at else now() end where id=$1', [actor, handle]); }
      catch (error) { if ((error as { code?: string }).code === '23505') fail('HANDLE_TAKEN', 409, 'This handle is taken'); throw error; }
      return this.profile(actor, client);
    });
  }
  /** Icon and privacy settings; send only the fields that change. */
  async updateSettings(actor: string, input: unknown): Promise<MyProfile> {
    actor = id(actor); const changes = parse(settingsSchema, input), keys = Object.keys(changes) as (keyof typeof changes)[];
    // The keys are the schema's own field names, so they are safe as column names.
    await this.store.transaction(async client => {
      await this.store.lockAccounts(client, [actor]);
      await client.query(`update public.profiles set ${keys.map((key, index) => `${key}=$${index + 2}`).join(',')} where id=$1`, [actor, ...keys.map(key => changes[key])]);
    });
    return this.profile(actor);
  }
  /** `follow` is an explicit request. `accept` answers only the request on screen. `decline` is "Not now";
   * only the player who said it may ever learn of it. `block` ends a friendship and every open request. A player who
   * blocks and a player who takes no invites give the same refusal. A request that ends without an answer leaves a private
   * 'withdrawn' with its first time: the same player can ask again, and never as a new request. */
  async relate(actor: string, input: unknown): Promise<{ state: 'friend' | 'asked' } | void> {
    actor = id(actor);
    const { kind, request_id, ...target } = parse(relationSchema.extend({
      kind: z.enum(['follow', 'block', 'decline', 'accept']), request_id: z.uuid().optional(),
    }).refine(row => row.kind === 'accept' ? !!row.request_id : !row.request_id || row.kind === 'decline'), input);
    if (target.handle !== undefined) await this.store.friendTry(actor, kind !== 'block'); // one counter with the friend search
    if (kind !== 'block' && (!await this.store.contactOpen() || !await this.store.hasFriends())) fail('UNAVAILABLE', 503, 'Friends are unavailable.');
    if (kind === 'follow') return this.befriend(actor, target);
    const known = kind === 'block' ? { user_id: await whoToStop(this.store, actor, target) } : target;
    return this.store.transaction(async client => {
      const other = kind === 'block' ? await who(client, actor, known) : await contactTarget(client, actor, known);
      if (!other) return request_id ? missingRequest() : undefined;
      await this.store.lockAccounts(client, [actor, other]);
      if (request_id) return this.answer(client, actor, other, request_id, kind === 'accept');
      if (kind === 'decline') {
        // Older clients did not send a request ID. An arbitrary name cannot create a refusal.
        if (!await this.friends(client, actor, other) && (await client.query(`select from public.relations r where r.user_id=$2 and r.other_id=$1
          and r.kind in ('follow','withdrawn') and ${requested('r')} and r.created_at>statement_timestamp()-interval '${REQUEST_DAYS} days'`, [actor, other])).rowCount)
          await this.hide(client, actor, other);
        return;
      }
      if (!await this.friends(client, actor, other)) for (const [from, to] of [[actor, other], [other, actor]]) await this.withdraw(client, from, to);
      await client.query(`delete from public.relations where kind='follow' and (${PAIR})`, [actor, other]);
      await client.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'block') on conflict do nothing", [actor, other]);
    });
  }
  private async befriend(actor: string, target: Target): Promise<{ state: 'friend' | 'asked' }> {
    const known = await contactTarget(this.store.pool, actor, target);
    const result = await this.store.transaction<{ state: 'friend' | 'asked' } | MatchServiceError>(async client => {
      await this.store.lockAccounts(client, [actor, known]);
      const other = known;
      if (!(await client.query('select handle from public.profiles where id=$1', [actor])).rows[0]?.handle) fail('HANDLE_NEEDED', 409, 'Pick a handle before you play another person');
      if (!other || !await this.store.canContact(client, actor, other)) {
        await this.store.askTry(client, actor);
        return new MatchServiceError('FORBIDDEN', 403, INVITE_NOTICES.permission);
      }
      if (await this.friends(client, actor, other)) return { state: 'friend' };
      // Expire, decide and charge under the same account locks. A concurrent retry sees the first follow.
      await client.query(`delete from public.relations r where kind in ('follow','withdrawn') and (${PAIR}) and created_at<=statement_timestamp()-interval '${REQUEST_DAYS} days'
        and ${requested('r')}`, [actor, other]);
      const [mine, theirs] = [await this.asked(client, actor, other), await this.asked(client, other, actor)];
      // Refusals use the same charge as a missing account and the same response after commit.
      const renewed = !mine && !theirs && (await client.query(
        "select from public.relations where user_id=$1 and other_id=$2 and kind='withdrawn'", [actor, other])).rowCount;
      if (!mine && !theirs && !renewed) await this.store.askTry(client, actor);
      if (!theirs) {
        if (mine) return { state: 'asked' };
        const open = (await client.query(`select count(*)::int as n from public.relations r where user_id=$1 and other_id<>$2 and created_at>now()-interval '${REQUEST_DAYS} days'
          and ${requested('r')} and (kind='withdrawn' or kind='follow' and not ${mutual('r.user_id','r.other_id')})`, [actor, other])).rows[0].n;
        if (open >= OPEN_REQUESTS) return new MatchServiceError('RATE_LIMITED', 429, TOO_MANY_TRIES);
      }
      // The same request again keeps its first time: it does not come back to the top of their list, and its 30 days end.
      await this.replaceSubscription(client, actor, other);
      const id = randomUUID(), request = id.slice(0, 14) + '8' + id.slice(15); // UUIDv8 distinguishes explicit asks from 0038's imported v4 IDs.
      await client.query(`insert into public.relations(user_id,other_id,kind,created_at,request_id)
        select $1,$2,'follow',coalesce((select created_at from public.relations where user_id=$1 and other_id=$2 and kind='withdrawn' and not $3),now()),$4`, [actor, other, theirs, request]);
      await client.query("delete from public.relations where user_id=$1 and other_id=$2 and kind in ('decline','withdrawn')", [actor, other]);
      if (theirs) await client.query("delete from public.relations where user_id=$2 and other_id=$1 and kind in ('decline','withdrawn')", [actor, other]);
      return { state: theirs ? 'friend' : 'asked' };
    });
    if (result instanceof MatchServiceError) throw result;
    return result;
  }
  /** Only an explicit ask or acceptance can replace the actor's own old one-way subscription. */
  private async replaceSubscription(client: Client, from: string, to: string): Promise<void> {
    await client.query(`delete from public.relations r where user_id=$1 and other_id=$2 and kind='follow' and not ${requested('r')}`, [from, to]);
  }
  private async asked(client: Client, from: string, to: string): Promise<boolean> {
    return !!(await client.query(`select from public.relations r where user_id=$1 and other_id=$2 and kind='follow' and ${requested('r')}`, [from, to])).rowCount;
  }
  private async friends(client: Client, one: string, two: string): Promise<boolean> {
    return (await client.query(`select ${mutual('$1','$2')} as friends`, [one, two])).rows[0].friends;
  }
  /** Ends the request of `from`, and keeps its first time for `befriend`. No request: nothing. A database before 0038 has no
   * 'withdrawn': there the request only ends, so that a block always works. */
  private async withdraw(client: PoolClient, from: string, to: string): Promise<void> {
    if (await this.store.hasFriends(client)) await client.query(`insert into public.relations(user_id,other_id,kind,created_at,request_id)
      select user_id,other_id,'withdrawn',created_at,request_id from public.relations r
      where ${requested('r')} and user_id=$1 and other_id=$2 and kind='follow' and created_at>now()-interval '${REQUEST_DAYS} days' on conflict do nothing`, [from, to]);
    await client.query("delete from public.relations where user_id=$1 and other_id=$2 and kind='follow'", [from, to]);
  }
  /** Copy the request ID onto the accepting follow. A later Not now can undo that answer, never a separate Add friend. */
  private async answer(client: PoolClient, actor: string, other: string, request: string, yes: boolean): Promise<{ state: 'friend' } | void> {
    const row = (await client.query(`select r.kind,back.request_id as accepted from public.relations r
      left join public.relations back on back.user_id=r.other_id and back.other_id=r.user_id and back.kind='follow' and ${requested('back')}
      where ${requested('r')} and r.user_id=$2 and r.other_id=$1 and r.request_id=$3 and r.kind in ('follow','withdrawn')
      and r.created_at>statement_timestamp()-interval '${REQUEST_DAYS} days'`, [actor, other, request])).rows[0];
    if (!row || row.accepted && row.accepted !== request || !await this.store.unblocked(client, actor, other))
      return missingRequest();
    if (!yes) {
      if (row.accepted) await client.query("delete from public.relations where user_id=$1 and other_id=$2 and kind='follow' and request_id=$3", [actor, other, request]);
      await this.hide(client, actor, other);
      return;
    }
    if (row.accepted) return { state: 'friend' };
    if (!await this.store.canAccept(client, actor, other, request)) return missingRequest();
    await this.replaceSubscription(client, actor, other);
    await client.query("insert into public.relations(user_id,other_id,kind,request_id) values($1,$2,'follow',$3)", [actor, other, request]);
    await client.query(`delete from public.relations where kind in ('decline','withdrawn') and (${PAIR})`, [actor, other]);
    return { state: 'friend' };
  }
  /** Replaying a refusal must not reveal a later name or bring back invites sent after the first answer. */
  private async hide(client: PoolClient, actor: string, other: string): Promise<void> {
    await client.query(`delete from public.relations where user_id=$1 and other_id=$2 and kind='decline'
      and created_at<=now()-interval '${DECLINE_DAYS} days'`, [actor, other]);
    await client.query(`insert into public.relations(user_id,other_id,kind,handle_at_refusal)
      select id,$2,'decline',handle from public.profiles where id=$1 on conflict do nothing`, [actor, other]);
  }
  /** Ends a friendship on both sides, and hides the other player's next request for a time: they are not told. Without a
   * friendship it takes back the actor's own request only. Or it ends the actor's block; that brings nothing back. */
  async unrelate(actor: string, input: unknown): Promise<void> {
    actor = id(actor); const { kind, ...target } = parse(relationSchema, input);
    if (kind === 'follow' && !await this.store.contactOpen()) fail('UNAVAILABLE', 503, 'Friends are unavailable.');
    if (target.handle !== undefined) await this.store.friendTry(actor, true);
    await this.store.transaction(async client => {
      const other = await contactTarget(client, actor, target);
      if (!other) return;
      await this.store.lockAccounts(client, [actor, other]);
      if (kind === 'block' || !await this.store.hasFriends(client)) {
        await client.query("delete from public.relations where user_id=$1 and other_id=$2 and kind=$3", [actor, other, kind]); return;
      }
      if (!await this.friends(client, actor, other)) return this.withdraw(client, actor, other);
      await client.query(`delete from public.relations where kind='follow' and (${PAIR})`, [actor, other]);
      await this.hide(client, actor, other);
    });
  }
  /** The actor's own friends (`follow`) and blocks. An open request, a "Not now" and a withdrawn request are not in it: a refused
   * player must not read a new name here. Nobody sees another player's lists (record of measures, M05). */
  async relations(actor: string): Promise<{ kind: 'follow' | 'block'; user_id: string; handle: string | null; created_at: string }[]> {
    const result = await this.store.pool.query(`select r.kind,r.other_id as user_id,${knownName},r.created_at from public.relations r left join public.profiles p on p.id=r.other_id where r.user_id=$1 and (r.kind='block' or r.kind='follow' and $2 and ${mutual('r.user_id','r.other_id')}) order by r.created_at desc limit 1000`, [id(actor), await this.store.contactOpen()]);
    return result.rows.map(row => ({ ...row, created_at: row.created_at.toISOString() }));
  }
  /** Asks for the deletion after a 7-day grace; a second request keeps the first date. A sign-in or `cancelDeletion` stops it.
   * Migration 0008's helper sets the dates: the runtime role may not write them. */
  async requestDeletion(actor: string): Promise<MyProfile> {
    actor = id(actor);
    await this.store.pool.query('select kingdown_jobs.request_deletion($1)', [actor]);
    return this.profile(actor);
  }
  async cancelDeletion(actor: string): Promise<MyProfile> {
    actor = id(actor);
    await this.store.pool.query('update public.account_deletions set cancelled_at=now() where user_id=$1 and cancelled_at is null and done_at is null', [actor]);
    return this.profile(actor);
  }
  /** Each alert's email and push choice; an alert with no row has its default. With the "your turn" emails on, an email
   *  counts only when the player chose it (`email_choice`, 0030). */
  async notificationPrefs(actor: string): Promise<NotifyPrefs> {
    const rows = (await this.store.pool.query(`select kind,${this.turnEmails ? 'email and email_choice as email' : 'email'},push from public.notification_prefs where user_id=$1`, [id(actor)])).rows;
    return Object.fromEntries(Object.entries(NOTIFY_DEFAULTS).map(([kind, value]) => {
      const row = rows.find(r => r.kind === kind);
      return [kind, { email: row?.email ?? (this.turnEmails ? EMAIL_DEFAULT : value.email), push: row?.push ?? value.push }];
    })) as NotifyPrefs;
  }
  /** Changes only the channels sent, each alert in one statement, so two changes at once both stay. With the "your turn"
   *  emails on, an email choice that the player did not make stays empty: a default is never stored as if it were a yes. */
  async setNotificationPrefs(actor: string, input: unknown): Promise<NotifyPrefs> {
    actor = id(actor);
    for (const [kind, change] of Object.entries(parse(prefsSchema, input)) as [NotifyKind, z.infer<typeof channels>][])
      await this.store.pool.query(this.turnEmails
        ? `insert into public.notification_prefs as n (user_id,kind,email,email_choice,push) values($1,$2,coalesce($3::boolean,$5),$3::boolean,coalesce($4::boolean,$6))
        on conflict (user_id,kind) do update set email=coalesce($3::boolean,n.email),email_choice=coalesce($3::boolean,n.email_choice),push=coalesce($4::boolean,n.push)`
        : `insert into public.notification_prefs as n (user_id,kind,email,push) values($1,$2,coalesce($3::boolean,$5),coalesce($4::boolean,$6))
        on conflict (user_id,kind) do update set email=coalesce($3::boolean,n.email),push=coalesce($4::boolean,n.push)`,
        [actor, kind, change.email ?? null, change.push ?? null, NOTIFY_DEFAULTS[kind].email, NOTIFY_DEFAULTS[kind].push]);
    return this.notificationPrefs(actor);
  }
  /** Joins what the player has done alone on one device to the account, and answers with all of it (0031, account/progress.ts). */
  async joinProgress(actor: string, input: unknown): Promise<{ marks: Record<string, number> }> {
    actor = id(actor);
    const { marks } = parse(progressSchema, input);
    return { marks: (await this.store.pool.query('select kingdown_jobs.join_progress($1,$2::jsonb) as marks', [actor, JSON.stringify(marks)])).rows[0].marks };
  }
  /** Notes that the player has a page open that lists the matches, so that no "your turn" email goes out meanwhile
   *  (0030). Best effort: it never fails its caller, it leaves a busy pool to the moves, and it writes at most each 30
   *  seconds for a player, because Home asks for the list every few seconds. */
  async here(actor: string): Promise<void> {
    const now = performance.now();
    if (!this.turnEmails || this.store.pool.waitingCount || now - (this.lastHere.get(actor) ?? -Infinity) < 30_000) return;
    if (this.lastHere.size >= 1000) this.lastHere.clear();
    this.lastHere.set(actor, now);
    await this.store.pool.query('select kingdown_jobs.player_is_here($1,$2,$3)', [id(actor), EMAIL_DEFAULT, EMAIL_DEFAULT]).catch(() => {});
  }
}
