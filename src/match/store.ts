/** Server-only PostgreSQL I/O for online games; never import into a browser bundle. The service decides; this writes. */
import type { Pool, PoolClient } from 'pg';
import type { Options, Choice, SetupAdmission } from './setup';
import type { Icon } from '../account/profile';
import type { SkillName } from '../ai/skill';
import type { CardName } from '../rules/rules';
import type { MatchSetup, MatchSnapshot, PublicMatchRules } from './index';
import { TOO_MANY_TRIES } from './invite-notices';
import type { EndReason, ErrorCode, RatingPolicy, GameStatus, InboxEntry, LobbyEntry, LoggedCommand, Preset, Seat, SeatAction, Surface, LimitDetails, InvitationPage, FoundPlayer, Friend, FriendsPage } from './protocol';
// A link-only reader can invalidate an old code without reading a recipient's profile.
// Both the board and the inbox bind $1 to the signed-in sender.
const senderLink = "i.created_by=$1 and i.recipient_id is null and i.state='open' and i.expires_at>statement_timestamp()";
export class MatchServiceError extends Error {
 constructor(public code: ErrorCode, public status: number, message: string, public details?: LimitDetails | { busy: true }) { super(message); this.name = 'MatchServiceError'; }
}
/** `user_id` is an account only. A guest seat (migration 0028) has `guest_id` and keeps its server-made name in `handle_at_start` and `handle`. */
export interface Player { seat: Seat; user_id: string | null; guest_id?: string | null; computer: boolean; handle_at_start: string | null; /** current, from profiles */ handle: string | null; icon?: Icon | null; power: string; choice: Choice | null; ready: boolean; action: SeatAction; turns_played: number; draw_offers: number; said: Preset[]; last_seen_at: Date | null; last_seen_ms: number | null; last_surface: Surface | null; active: boolean; ended_at: Date | null }
export interface Game {
 rating_policy: RatingPolicy; id: string; kind: 'solo' | 'friend' | 'random'; speed: 'daily' | 'live'; days_per_move: 1 | 3 | 7 | null; category: string; readings: string | null; colour_rule: 'white' | 'black' | 'random';
 setup_admission: SetupAdmission | null; options: Options | null; draw: string | null; deal: CardName[] | null; level: SkillName; setup_deadline_at: Date | null; rematch_offer: Seat | null; rematch_game_id: string | null;
 engine_fingerprint: string | null; setup: MatchSetup & { offer?: 'lineup' }; rules: PublicMatchRules | null; status: GameStatus; result: 'white' | 'black' | 'draw' | null; end_reason: EndReason | null;
 turn: Seat; revision: number; draw_offer: Seat | null; /** the engine save; loaded only for engine work */ state?: string | null; snapshot: MatchSnapshot | null;
 deadline_at: Date | null; deadline_kind: 'first_turn' | 'move' | null; moves: string[] | null; created_by: string | null;
 created_at: Date; started_at: Date | null; finished_at: Date | null; updated_at: Date; players: [Player, Player];
}
/** One game_commands row: a seat's command, or an event (no command_id). */
export interface Log { seat: Seat | null; actor_id: string | null; command_id: string | null; kind: string; payload: object; actions: string[] | null; surface: Surface | null; received_at: Date }
type Client = Pool | PoolClient;
const GAME = 'rating_policy,id,kind,speed,days_per_move,category,readings,colour_rule,engine_fingerprint,setup,rules,status,result,end_reason,turn,revision,draw_offer,snapshot,deadline_at,deadline_kind,moves,created_by,created_at,started_at,finished_at,updated_at,options,draw,deal,level,setup_deadline_at,rematch_offer,rematch_game_id,setup_admission';
// to_jsonb reads guest_id also on a database without 0028, so account games work before that migration.
const PLAYER = "p.seat,p.user_id,(to_jsonb(p)->>'guest_id')::uuid as guest_id,p.computer,p.handle_at_start,coalesce(pr.handle,case when to_jsonb(p)->>'guest_id' is not null then p.handle_at_start end) as handle,pr.icon," + 'p.power,p.choice,p.ready,p.action,p.turns_played,p.draw_offers,p.said,p.last_seen_at,(extract(epoch from statement_timestamp()-p.last_seen_at)*1000)::double precision as last_seen_ms,p.last_surface,p.active,p.ended_at';
/** SQL: no block either way between users `a` and `b`. */
export const unblocked = (a: string, b: string) => `not exists(select from public.relations where kind='block' and ((user_id=${a} and other_id=${b}) or (user_id=${b} and other_id=${a})))`;
// Before 0038 a follow is a one-way subscription and accepting_games has no effect.
export const HAS_FRIENDS = "to_regclass('public.friend_tries') is not null";
const openForContact = (profile: string) => `(not (${HAS_FRIENDS}) or (${profile}.accepting_games and ${profile}.challenge_from<>'nobody'))`;
// Only a rename changes what a refused player sees. An unchanged list must not give away Not now.
// Read the optional field through the row for databases before 0038. Never display the stored handle.
export const privateRename = (viewer: string, profile: string) => `exists(select from public.relations d
 where d.user_id=${profile}.id and d.other_id=${viewer} and d.kind='decline' and d.created_at>statement_timestamp()-interval '${DECLINE_DAYS} days'
 and (to_jsonb(d)->>'handle_at_refusal') is distinct from ${profile}.handle)`;
/** SQL: the name of the opponent `op` (its profile `pr`) that `viewer` reads. After a block it is the name that the game began with, so a new name stays hidden. */
export const nameOf = (viewer: string) => `case when ${privateRename(viewer, 'pr')} then null when ${unblocked(viewer, 'op.user_id')} and (pr.id is null or pr.handle is null or ${openForContact('pr')}) then coalesce(pr.handle,case when to_jsonb(op)->>'guest_id' is not null then op.handle_at_start end) else op.handle_at_start end`;
/** SQL: the name of the other player `p` of an invitation `i`, as `viewer` reads it. After a block it is the name that this game began with, if they joined it. */
export const inviteName = (viewer: string) => `case when ${privateRename(viewer, 'p')} then null when ${unblocked(viewer, 'p.id')} and (p.id is null or p.handle is null or ${openForContact('p')}) then p.handle else (select seat.handle_at_start from public.game_players seat where seat.game_id=i.game_id and seat.user_id=p.id) end as handle`;
/** A request with no answer ends after this many days; "Not now" hides a player for longer (docs/specs/friends/README.md). */
export const REQUEST_DAYS = 30, DECLINE_DAYS = 90;
const REQUESTS_A_DAY = 10, NAMES_A_DAY = 200, MISSES_A_DAY = 20;
// 0038 assigns random v4 IDs to imported rows. Only an explicit new request uses our application-specific v8 IDs.
// Compare the versions of both directions so an old subscription can never accept a new request.
export const requested = (row: string) => `(coalesce(to_jsonb(${row})->>'request_id','') like '______________8%')`;
export const mutual = (a: string, b: string) => `exists(select from public.relations f join public.relations back
 on back.user_id=f.other_id and back.other_id=f.user_id and back.kind='follow'
 where f.user_id=${a} and f.other_id=${b} and f.kind='follow' and ${requested('f')}=${requested('back')})`;
const pending = (a: string, b: string) => `exists(select from public.relations req where req.user_id=${a} and req.other_id=${b}
 and req.kind='follow' and ${requested('req')} and req.created_at>statement_timestamp()-interval '${REQUEST_DAYS} days')`;
// A signed-in join is durable evidence even after the invite or a claimed guest seat has gone.
// Older links need the original accepted row. A missing record is never proof of a link.
const finishedTogether = (a: string, b: string) => `exists(select from public.game_players one
 join public.game_players two on two.game_id=one.game_id and two.seat<>one.seat
 join public.games played on played.id=one.game_id
 join public.game_commands entered on entered.game_id=played.id and entered.kind='join'
 where one.user_id=${a} and two.user_id=${b} and not one.computer and not two.computer
 and entered.actor_id in (one.user_id,two.user_id) and played.status='finished' and played.finished_at is not null
 and (played.kind='random' or played.kind='friend' and (entered.payload->>'link'='true'
 or exists(select from public.game_invites original where original.game_id=played.id and original.state='accepted'
 and original.recipient_id is null and original.used_by=entered.actor_id))))`;
const refused = (from: string, to: string) => `exists(select from public.relations denial where denial.user_id=${to} and denial.other_id=${from}
 and denial.kind='decline' and denial.created_at>statement_timestamp()-interval '${DECLINE_DAYS} days')`;
/** SQL: `user` is suspended now. The notices to that player say it: this role may not read the sign-in accounts. */
const suspended = (user: string) => `exists(select from public.notifications n where n.user_id=${user} and n.kind='moderation'
 and case when n.payload->>'action'='suspension' then statement_timestamp()<(n.payload->>'ends_at')::timestamptz end
 and not exists(select from public.notifications a where a.user_id=n.user_id and a.kind='appeal' and a.payload->>'status'='reversed' and a.payload->>'action_id'=n.payload->>'action_id'))`;
/** SQL: a request from `from` stands for `to`: no answer yet, not too old, no "Not now", and the sender is not suspended. */
const asks = (from: string, to: string) => `(${pending(from, to)} and not ${mutual(to, from)} and not ${refused(from, to)})`;
const takes = (p: string) => `(${p}.handle is not null and ${p}.accepting_games and ${p}.challenge_from<>'nobody')`;
// Contact requires evidence of a shared game or mutual friendship, even when an ID is known.
const eligiblePair = (a: string, b: string) => `(${HAS_FRIENDS} and ${unblocked(a, b)}
 and not ${suspended(a)} and not ${suspended(b)} and (${mutual(a, b)} or ${finishedTogether(a, b)}))`;
const reachable = (from: string, to: string) => `(${eligiblePair(from, to)} and not ${refused(from, to)}
 and exists(select from public.profiles target where target.id=${to} and ${takes('target')}))`;
/** SQL: `viewer` may see when `other` was last seen (their "who sees that I am online", given in `setting`). */
const online = (viewer: string, other: string, setting: string) => `${unblocked(viewer, other)} and (${setting}='everyone' or ${setting}='mutual'
 and ${mutual(viewer, other)})`;

export class PostgresMatchStore {
 async hasFriends(client: Client = this.pool): Promise<boolean> {
  return (await client.query(`select ${HAS_FRIENDS} as ready`)).rows[0].ready;
 }
 /** Account locks precede game and invite row locks. Permission writes use the same order. */
 async lockAccounts(client: PoolClient, users: (string | null | undefined)[]): Promise<void> {
  for (const user of [...new Set(users.filter((u): u is string => !!u))].sort())
   await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`account:${user}`]);
 }
 async now(client: Client = this.pool): Promise<Date> { return (await client.query('select statement_timestamp() as at')).rows[0].at; }
 /** Count on its own commit so failed writes still use the budget. */
 async toolTry(actor: string, tool: string, { count, seconds, message }: { count: number; seconds: number; message: string }): Promise<void> {
  const fresh = "t.window_start>now()-$3*interval '1 second'";
  const { tries } = (await this.pool.query(`insert into public.plugin_tool_tries as t(user_id,tool) values($1,$2)
   on conflict(user_id,tool) do update set tries=case when ${fresh} then least(t.tries+1,$4) else 1 end,
   window_start=case when ${fresh} then t.window_start else now() end returning tries`, [actor, tool, seconds, count+1])).rows[0];
  if (tries > count) throw new MatchServiceError('RATE_LIMITED', 429, message);
 }
 /** Counts a friend or invitation request. With `named`, the caller sent a whole player name: a day has a limit, so that nobody can try all names. */
 async friendTry(actor: string, named = false): Promise<void> {
  await this.toolTry(actor, 'kingdown_friends', { count: 60, seconds: 60, message: 'Too many invitation requests. Wait one minute, then try again.' });
  if (named) await this.lookupTry(actor);
 }
 async lookupTry(actor: string): Promise<void> {
  // Before migration 0038 there is no counter, and a read-only connection keeps none: names still work, and the limit for each minute stands.
  try { await this.dayTry(actor, 'lookup', NAMES_A_DAY); }
  catch (error) { if (!['42P01', '25006'].includes((error as { code?: string }).code ?? '')) throw error; }
 }
 async askTry(client: PoolClient, actor: string): Promise<void> { await this.dayTry(actor, 'ask', REQUESTS_A_DAY, client); }
 /** A block and a report by name: a real name costs nothing, so no limit stops them. Names that nobody has count (`missed`);
  * after 20 in a day no name helps until the next day, so that this is no way to try all names. */
 async missTry(actor: string, missed = false): Promise<void> {
  try {
   if (missed) return await this.dayTry(actor, 'miss', MISSES_A_DAY);
   const { rowCount } = await this.pool.query("select from public.friend_tries where user_id=$1 and purpose='miss' and tries>=$2 and window_start>now()-interval '1 day'", [actor, MISSES_A_DAY]);
   if (rowCount) throw new MatchServiceError('RATE_LIMITED', 429, TOO_MANY_TRIES);
  } catch (error) { if ((error as { code?: string }).code !== '42P01') throw error; } // before migration 0038
 }
 /** As toolTry, in the friend counters. The words name no day: the page shows its own line. */
 private async dayTry(actor: string, purpose: 'ask' | 'lookup' | 'miss', count: number, client: Client = this.pool): Promise<void> {
  const fresh = "t.window_start>now()-interval '1 day'";
  const { tries } = (await client.query(`insert into public.friend_tries as t(user_id,purpose) values($1,$2)
   on conflict(user_id,purpose) do update set tries=case when ${fresh} then least(t.tries+1,$3) else 1 end,
   window_start=case when ${fresh} then t.window_start else now() end returning tries`, [actor, purpose, count+1])).rows[0];
  if (tries > count) throw new MatchServiceError('RATE_LIMITED', 429, TOO_MANY_TRIES);
 }
 async inviteExpired(client: Client, inviteId: string): Promise<boolean> {
  return (await client.query('select expires_at<=statement_timestamp() as expired from public.game_invites where token_hash=$1', [inviteId])).rows[0]?.expired ?? true;
 }
 async pairCount(client: Client, a: string, b: string): Promise<number> {
  return (await client.query(`select count(distinct g.id)::int as n from public.game_players a
   join public.game_players b on b.game_id=a.game_id join public.games g on g.id=a.game_id
   where a.user_id=$1 and b.user_id=$2 and not a.computer and not b.computer and g.kind<>'solo' and g.status in ('setup','playing')`, [a, b])).rows[0].n;
 }
 /** Invitations by name of one sender: open now and sent in the last day to all players, and in that day to `recipient` declined or cancelled. */
 async namedCounts(client: Client, sender: string, recipient: string): Promise<{ open: number; day: number; declined: number; closed: number }> {
  const recent = "i.created_at>statement_timestamp()-interval '1 day'";
  return (await client.query(`select count(*) filter (where i.state='open' and i.expires_at>statement_timestamp() and g.status='waiting')::int as open,
   count(*) filter (where ${recent})::int as day,
   count(*) filter (where ${recent} and i.recipient_id=$2 and i.state='declined')::int as declined,
   count(*) filter (where ${recent} and i.recipient_id=$2 and i.state in ('declined','cancelled'))::int as closed
   from public.game_invites i join public.games g on g.id=i.game_id where i.created_by=$1 and i.recipient_id is not null`, [sender, recipient])).rows[0];
 }
 /** Games that this account started in the last day. */
 async startedToday(client: Client, actor: string): Promise<number> {
  return (await client.query(`select count(*)::int as n from public.game_players p join public.games g on g.id=p.game_id
   where p.user_id=$1 and g.created_by=$1 and g.created_at>statement_timestamp()-interval '1 day'`, [actor])).rows[0].n;
 }
 async waitingRandom(client: Client, actor: string, ratingPolicy: RatingPolicy): Promise<boolean> {
  return !!(await client.query(`select from public.games where created_by=$1 and kind='random' and status='waiting' and rating_policy=$2
   and created_at>statement_timestamp()-interval '24 hours' limit 1`, [actor, ratingPolicy])).rowCount;
 }
 async pendingCount(client: Client, sender: string, recipient: string | null): Promise<number> {
  return (await client.query(`select count(*)::int as n from public.game_invites i join public.games g on g.id=i.game_id
   where i.created_by=$1 and ${recipient ? 'i.recipient_id=$2' : 'i.recipient_id is null'} and i.state='open'
   and i.expires_at>statement_timestamp() and g.status='waiting'`, recipient ? [sender, recipient] : [sender])).rows[0].n;
 }
 async invitations(actor: string, before?: [string, string], limit = 20, client: Client = this.pool): Promise<InvitationPage> {
  if (!await this.contactOpen(client)) return { invitations: [], next_before: null };
  // The cursor keeps PostgreSQL microseconds. JavaScript dates keep only milliseconds.
  const rows = (await client.query(`select i.token_hash as invite_id,i.game_id,g.revision,i.recipient_id,i.created_at,
   to_char(i.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at,
   case when i.created_by=$1 then 'outgoing' else 'incoming' end as direction,
   case when (i.state='open' or i.state='cancelled' and g.end_reason='no_start') and i.expires_at<=statement_timestamp() then 'expired' else i.state end as state,
   i.expires_at,g.options,p.id as user_id,${inviteName('$1')},p.icon from public.game_invites i join public.games g on g.id=i.game_id
   left join public.profiles p on p.id=case when i.created_by=$1 then i.recipient_id else i.created_by end
   -- A cancelled invitation leaves the list of the invited player, so that the open ones stay in view.
   where (i.created_by=$1 or i.recipient_id=$1 and (i.state<>'cancelled' or g.end_reason='no_start') and ${reachable('i.created_by', '$1')})
   and ($2::timestamptz is null or (i.created_at,i.token_hash)<($2::timestamptz,$3::text))
   order by i.created_at desc,i.token_hash desc limit $4`, [actor, before?.[0] ?? null, before?.[1] ?? null, limit + 1])).rows;
  return { invitations: rows.slice(0, limit).map(({ created_at: _at, cursor_at: _cursor, user_id, handle, icon, ...row }) => ({ ...row,
   player: user_id ? { user_id, handle, icon, avatar: null } : null, expires_at: row.expires_at.toISOString() })),
   next_before: rows.length > limit ? `${rows[limit-1].cursor_at}|${rows[limit-1].invite_id}` : null };
 }
 async friends(actor: string, after?: string, limit = 20, handle?: string): Promise<FriendsPage> {
  const rows = (await this.pool.query(`with candidates as (
   select op.user_id as user_id,'recent' as source,max(g.updated_at) as recent from public.game_players me
   join public.game_players op on op.game_id=me.game_id and op.seat<>me.seat and not op.computer
   join public.games g on g.id=me.game_id where me.user_id=$1 and op.user_id is not null group by op.user_id
   union all select r.other_id,'follow',null::timestamptz from public.relations r where r.user_id=$1 and r.kind='follow' and ${mutual('r.other_id', '$1')}
  ), people as (select (select max(c.recent) from candidates c where c.user_id=p.id) as recent,p.id as user_id,p.handle,p.icon,case when exists(select from candidates c where c.user_id=p.id and c.source='recent') then 'recent' when exists(select from candidates c where c.user_id=p.id) then 'follow' else 'lookup' end as source
   from public.profiles p where p.id<>$1 and p.handle is not null and ${reachable('$1', 'p.id')}
   and (p.challenge_from in ('signed-in','everyone') or p.challenge_from='follows' and ${mutual('$1', 'p.id')})
   and ($4::text is null and not ${privateRename('$1', 'p')} and exists(select from candidates c where c.user_id=p.id) or p.handle=$4))
   , ordered as (select *,row_number() over(order by source desc,recent desc nulls last,user_id) as position from people)
   select user_id,handle,icon,source from ordered where $2::uuid is null or position>(select position from ordered where user_id=$2)
   order by position limit $3`, [actor, after ?? null, limit + 1, handle?.trim().toLowerCase() ?? null])).rows;
  // Recent opponents precede friends. A request alone brings no name: a refused player must not learn a new one. The cursor includes a user ID from this actor's own list.
  return { friends: rows.slice(0, limit), next_after: rows.length > limit ? rows[limit-1].user_id : null };
 }
 /** The actor's friends, 200 at most: the newest of the last match and the first day of the friendship comes first. */
 async myFriends(actor: string): Promise<Friend[]> {
  return (await this.pool.query(`select p.id as user_id,p.handle,p.icon,case when m.last is null then 'follow' else 'recent' end as source,'friend' as state
   from public.relations mine join public.relations theirs on theirs.user_id=mine.other_id and theirs.other_id=mine.user_id and theirs.kind='follow'
   join public.profiles p on p.id=mine.other_id
   left join lateral (select max(g.updated_at) as last from public.game_players me join public.game_players op on op.game_id=me.game_id and op.seat<>me.seat and op.user_id=mine.other_id
    join public.games g on g.id=me.game_id where me.user_id=$1) m on true
   where mine.user_id=$1 and mine.kind='follow' and ${requested('mine')}=${requested('theirs')} and ${reachable('$1','p.id')}
   order by greatest(m.last,mine.created_at,theirs.created_at) desc,p.id limit 200`, [actor])).rows;
 }
 /** For the local name filter. Friends and requests have their own lists. No unplayed account can qualify. */
 async previousOpponents(actor: string): Promise<Friend[]> {
  if (!await this.contactOpen()) return [];
  return (await this.pool.query(`with met as (
   select op.user_id,max(g.finished_at) as last from public.game_players me
   join public.game_players op on op.game_id=me.game_id and op.seat<>me.seat
   join public.games g on g.id=me.game_id where me.user_id=$1 and g.status='finished' and op.user_id is not null
   group by op.user_id)
   select p.id as user_id,p.handle,p.icon,'recent' as source,
    case when ${pending('$1','p.id')} then 'asked' else 'open' end as state
   from met join public.profiles p on p.id=met.user_id
   where not ${mutual('$1','p.id')} and not ${asks('p.id','$1')} and ${reachable('$1','p.id')}
   order by met.last desc,p.id limit 200`, [actor])).rows;
 }
 /** The newest 20 requests that stand for the actor; none while they take no requests. */
 async friendRequests(actor: string): Promise<Friend[]> {
  if (!await this.contactOpen()) return [];
  return (await this.pool.query(`select p.id as user_id,p.handle,p.icon,'lookup' as source,'asks' as state,to_jsonb(r)->>'request_id' as request_id from public.relations r join public.profiles p on p.id=r.user_id
   where ${HAS_FRIENDS} and r.other_id=$1 and r.kind='follow' and p.handle is not null and ${asks('p.id', '$1')} and ${reachable('p.id', '$1')} and ${reachable('$1', 'p.id')}
   order by r.created_at desc,p.id limit 20`, [actor])).rows;
 }
 /** Only an eligible account is a match. Unavailable and unknown names have the same answer. */
 async friendState(actor: string, handle: string): Promise<FoundPlayer | undefined> {
  const row = (await this.pool.query(`select p.id as user_id,p.handle,p.icon,'lookup' as source,
   case when ${mutual('$1','p.id')} then 'friend' when ${asks('p.id','$1')} and ${takes('me')} then 'asks'
    when ${pending('$1','p.id')} then 'asked' else 'open' end as state,
   r.request_id from public.profiles p join public.profiles me on me.id=$1
   left join public.relations r on r.user_id=p.id and r.other_id=$1 and r.kind='follow'
   where p.handle=$2 and p.id<>$1 and ${reachable('$1','p.id')}`, [actor, handle.trim().toLowerCase()])).rows[0];
  if (row && row.state !== 'asks') delete row.request_id;
  return row;
 }
 /** Only the currently visible request can be accepted. A second device may have refused it. */
 async canAccept(client: PoolClient, actor: string, other: string, request: string): Promise<boolean> {
  return !!(await client.query(`select from public.relations r join public.profiles me on me.id=r.other_id
   where r.user_id=$2 and r.other_id=$1 and r.kind='follow' and r.request_id=$3 and ${asks('$2', '$1')} and ${reachable('$2','$1')} and ${reachable('$1','$2')}`, [actor, other, request])).rowCount;
 }
 // Serving instances use the account switch on every contact check, including connectors.
 // A test store can set a fixed policy without requiring a shared web admission row.
 constructor(readonly pool: Pool, readonly contactEnabled: boolean | 'account' | 'links' = true) {}
 /** A player may share a link without looking up a person. Keep the account kill switch and require no Friends tables. */
 async linksOpen(client: Client = this.pool): Promise<boolean> {
  if (typeof this.contactEnabled === 'boolean') return this.contactEnabled;
  const { rows } = await client.query('select enabled from public.web_account_access where singleton=true');
  return rows.length === 1 && rows[0].enabled === true;
 }
 async senderLinkId(client: Client, actor: string, game: string): Promise<string | null> {
  if (!await this.linksOpen(client)) return null;
  const result = await client.query(`select i.token_hash from public.game_invites i where i.game_id=$2 and ${senderLink}`, [actor, game]);
  return result.rows[0]?.token_hash ?? null;
 }
 async contactOpen(client: Client = this.pool): Promise<boolean> {
  if (this.contactEnabled !== 'account') return this.contactEnabled === true;
  const { rows } = await client.query(`select enabled and ${HAS_FRIENDS} as allowed from public.web_account_access where singleton=true`);
  return rows.length === 1 && rows[0].allowed === true;
 }
 async canContact(client: Client, from: string, to: string): Promise<boolean> {
  if (!await this.contactOpen(client)) return false;
  return (await client.query(`select ${reachable('$1', '$2')} as allowed`, [from, to])).rows[0]?.allowed === true;
 }
 async transaction<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await this.pool.connect();
  let discard = false;
  try { await client.query('begin'); const value = await action(client); await client.query('commit'); return value; }
  catch (error) {
   // A failed rollback leaves the transaction and its account settings in an unknown state.
   try { await client.query('rollback'); } catch { discard = true; }
   throw error;
  }
  finally { client.release(discard); }
 }
 /** `lock` takes the game row for the rest of the transaction; every write takes it first. */
 async load(id: string, { client = this.pool as Client, lock = false, state = false } = {}): Promise<Game> {
  const seats = `select ${PLAYER} from public.game_players p left join public.profiles pr on pr.id=p.user_id where p.game_id=$1`;
  // A read takes a single snapshot. A writer must first wait for the game lock, then read the seats after that wait.
  const together = lock ? '' : `, to_json(array(select s from (${seats}) s order by s.seat)) as players`;
  const result = await client.query(`select ${GAME}${state ? ',state' : ''}${together} from public.games where id=$1${lock ? ' for update' : ''}`, [id]);
  const game: Game | undefined = result.rows[0];
  if (!game) throw new MatchServiceError('NOT_FOUND', 404, 'Game not found');
  if (lock) game.players = (await client.query(seats + ' order by p.seat', [id])).rows as [Player, Player];
  else for (const player of game.players) {
   // Restore the two timestamptz fields that pg normally converts outside JSON.
   if (player.last_seen_at) player.last_seen_at = new Date(player.last_seen_at);
   if (player.ended_at) player.ended_at = new Date(player.ended_at);
  }
  return game;
 }
 /** False when a game with this ID exists already: a resent start keeps the first game. */
 async insert(game: Game, client?: PoolClient): Promise<boolean> {
  if (!client) return this.transaction(c => this.insert(game, c));
  const added = await client.query(`insert into public.games(id,kind,speed,days_per_move,category,readings,colour_rule,engine_fingerprint,setup,rules,status,turn,revision,state,snapshot,created_by,created_at,started_at,updated_at,options,draw,deal,level,setup_deadline_at,deadline_at,deadline_kind,setup_admission,rating_policy)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$17,$19,$20,$21,$22,$23,$24,$25,$26,$27) on conflict (id) do nothing`,
   [game.id, game.kind, game.speed, game.days_per_move, game.category, game.readings, game.colour_rule, game.engine_fingerprint, game.setup, game.rules, game.status, game.turn, game.revision, game.state, game.snapshot, game.created_by, game.created_at, game.started_at, game.options, game.draw, game.deal === null ? null : JSON.stringify(game.deal), game.level, game.setup_deadline_at, game.deadline_at, game.deadline_kind, game.setup_admission, game.rating_policy]);
  if (!added.rowCount) return false;
  for (const p of game.players) await client.query(`insert into public.game_players(game_id,seat,user_id,computer,handle_at_start,power,action,last_seen_at,choice,ready)
   values($1,$2,$3,$4,(select handle from public.profiles where id=$3),$5,$6,$7,$8,$9)`, [game.id, p.seat, p.user_id, p.computer, p.power, p.action, p.last_seen_at, p.choice, p.ready]);
  // A guest seat of a rematch. A server without the guest tables (0028) never comes here.
  for (const p of game.players) if (p.guest_id) await client.query('update public.game_players set guest_id=$3,handle_at_start=(select name from public.guest_seats where id=$3) where game_id=$1 and seat=$2', [game.id, p.seat, p.guest_id]);
  return true;
 }
 /** The user's seat activity, at most once each 30 seconds; a user with no seat changes nothing. */
 async seen(game: string, user: string | { guest: string }): Promise<void> {
  await this.pool.query(`update public.game_players set last_seen_at=statement_timestamp() where game_id=$1 and ${typeof user === 'string' ? 'user_id' : 'guest_id'}=$2 and (last_seen_at is null or last_seen_at<=statement_timestamp()-interval '30 seconds')`, [game, typeof user === 'string' ? user : user.guest]);
 }
 /** The operator's guest switches (0028). A missing table, row or grant means both are off. Any other fault (a timeout,
  * a lost connection) is a retryable 503: a short fault must not read as the switch off and stop a live guest game. */
 async guestAccess(client: Client = this.pool): Promise<{ join: boolean; counts: boolean; play: boolean; ready: boolean }> {
  try {
   const row = (await client.query('select join_enabled,counts_enabled,guest_seats_hard_stop from public.guest_access where singleton')).rows[0];
   return { play: !!row && !row.guest_seats_hard_stop, join: row?.join_enabled === true && !row.guest_seats_hard_stop, counts: row?.counts_enabled === true, ready: !!row };
  } catch (error) {
   if (['42P01', '42501'].includes((error as { code?: unknown }).code as string)) return { join: false, counts: false, play: false, ready: false };
   throw new MatchServiceError('UNAVAILABLE', 503, 'Guest seats do not answer now. Retry.');
  }
 }
 /** The seat of a key hash, read on each request (no cache). A live seat's expiry moves on at most once an hour, so a read seldom writes. */
 async guestSeat(seatHash: string): Promise<{ id: string; name: string; claimed: boolean; live: boolean } | undefined> {
  return (await this.pool.query(`with seat as (select id,name,claimed_at is not null as claimed,expires_at>statement_timestamp() as live from public.guest_seats where token_hash=$1),
   touch as (update public.guest_seats set last_used_at=statement_timestamp(),expires_at=statement_timestamp()+interval '30 days'
    where token_hash=$1 and claimed_at is null and expires_at>statement_timestamp() and last_used_at<=statement_timestamp()-interval '1 hour')
   select * from seat`, [seatHash])).rows[0];
 }
 /** A guest's games, active first, then the newest. */
 async guestGames(guest: string): Promise<string[]> {
  return (await this.pool.query(`select p.game_id from public.game_players p join public.games g on g.id=p.game_id where p.guest_id=$1
   order by g.status in ('waiting','setup','playing') desc,g.updated_at desc,g.id limit 20`, [guest])).rows.map(r => r.game_id);
 }
 /** This guest can still play: an unclaimed seat whose key works. */
 async guestLive(client: Client, guest: string): Promise<boolean> {
  return !!(await client.query('select from public.guest_seats where id=$1 and claimed_at is null and expires_at>statement_timestamp()', [guest])).rowCount;
 }
 /** The other side said no to a rematch of this seat. One no is enough: the same player cannot ask again in this match. */
 async rematchDeclined(client: Client, game: string, seat: Seat): Promise<boolean> {
  return !!(await client.query("select from public.game_commands where game_id=$1 and kind='rematch' and seat<>$2 and payload->'action'->>'choice'='decline' limit 1", [game, seat])).rowCount;
 }
 async guestActiveCount(client: Client, guest: string): Promise<number> {
  return (await client.query(`select count(*)::int as n from public.game_players p join public.games g on g.id=p.game_id
   where p.guest_id=$1 and g.status in ('waiting','setup','playing')`, [guest])).rows[0].n;
 }
 /** New guest seats that the links of `host` made in the last hour. The join holds the host's account lock, so the count is exact. */
 async guestHostSeats(client: Client, host: string): Promise<number> {
  return (await client.query("select count(*)::int as n from public.guest_seats where made_by=$1 and created_at>statement_timestamp()-interval '1 hour'", [host])).rows[0].n;
 }
 /** Takes one slot of the hourly budget of new guest seats (at most 500 in one hour). False when the budget is spent. */
 async guestBudget(client: Client): Promise<boolean> {
  return !!(await client.query(`insert into public.guest_budget(singleton,hour,count) values(true,date_trunc('hour',statement_timestamp()),1)
   on conflict(singleton) do update set hour=excluded.hour,count=case when guest_budget.hour<excluded.hour then 1 else guest_budget.count+1 end
   where guest_budget.hour<excluded.hour or guest_budget.count<500 returning 1`)).rowCount;
 }
 /** The challenge setting of a host with a handle: undefined for a host with none. */
 async guestPermission(client: Client, host: string): Promise<string | undefined> {
  return (await client.query("select challenge_from from public.profiles where id=$1 and handle is not null", [host])).rows[0]?.challenge_from;
 }
 /** Writes `next` (revision = before + 1) and its log row. State and snapshot are written only when they changed. */
 async save(client: PoolClient, before: Game, next: Game, log: Log): Promise<void> {
  await client.query(`update public.games set status=$2,result=$3,end_reason=$4,turn=$5,revision=$6,draw_offer=$7,state=coalesce($8,state),snapshot=coalesce($9,snapshot),
   deadline_at=$10,deadline_kind=$11,moves=$12,started_at=$13,finished_at=$14,updated_at=now(),setup=$15,rules=$16,engine_fingerprint=$17,setup_deadline_at=$18,rematch_offer=$19,rematch_game_id=$20 where id=$1`,
   [next.id, next.status, next.result, next.end_reason, next.turn, next.revision, next.draw_offer, next.state !== before.state ? next.state : null, next.snapshot !== before.snapshot ? next.snapshot : null,
    next.deadline_at, next.deadline_kind, next.moves, next.started_at, next.finished_at, next.setup, next.rules, next.engine_fingerprint, next.setup_deadline_at, next.rematch_offer, next.rematch_game_id]);
  // A seat keeps the handle its opponent first saw; it is copied once, when the seat gets its player.
  for (const p of next.players) await client.query(`update public.game_players set user_id=$3,handle_at_start=coalesce(handle_at_start,(select handle from public.profiles where id=$3)),action=$4,turns_played=$5,draw_offers=$6,said=$7,
   last_seen_at=greatest(last_seen_at,$8),last_surface=$9,active=$10,ended_at=$11,choice=$12,ready=$13,power=$14 where game_id=$1 and seat=$2`,
   [next.id, p.seat, p.user_id, p.action, p.turns_played, p.draw_offers, p.said, p.last_seen_at, p.last_surface, p.active, p.ended_at, p.choice, p.ready, p.power]);
  // Only a guest join changes guest_id, so an account game writes no 0028 column. The seat keeps the guest's name as the handle its opponent saw.
  for (const p of next.players) if ((p.guest_id ?? null) !== (before.players[p.seat].guest_id ?? null))
   await client.query('update public.game_players set guest_id=$3,handle_at_start=coalesce(handle_at_start,$4) where game_id=$1 and seat=$2', [next.id, p.seat, p.guest_id ?? null, p.handle_at_start]);
  await client.query(`insert into public.game_commands(game_id,seq,seat,actor_id,command_id,kind,payload,actions,turn_after,status_after,surface,received_at)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
   [next.id, next.revision, log.seat, log.actor_id, log.command_id, log.kind, log.payload, log.actions, next.turn, next.status, log.surface, log.received_at]);
 }
 /** True when this seat already sent this command with the same input; COMMAND_CONFLICT for other input. */
 async receipt(client: Client, game: string, seat: Seat, commandId: string, payload: object): Promise<boolean> {
  const result = await client.query('select payload=$4::jsonb as same from public.game_commands where game_id=$1 and seat=$2 and command_id=$3', [game, seat, commandId, JSON.stringify(payload)]);
  if (!result.rows.length) return false;
  if (!result.rows[0].same) throw new MatchServiceError('COMMAND_CONFLICT', 409, 'Command ID was used with different input');
  return true;
 }
 /** The commands after `since` (at most 50, the newest), or the last 10. */
 async commands(game: string, since?: number, client: Client = this.pool): Promise<LoggedCommand[]> {
  // A start receipt is no move: its time would show when a player who hides online status chose Find (RV7-2).
  const result = await client.query(`select seq,seat,kind,payload,actions,created_at from public.game_commands where game_id=$1 and seq>$2 and kind<>'start' order by seq desc limit $3`, [game, since ?? 0, since === undefined ? 10 : 50]);
  return result.rows.reverse().map(r => ({ seq: r.seq, seat: r.seat, at: r.created_at.toISOString(),
   action: r.kind === 'join' || r.kind === 'expire' || r.kind === 'decline' ? { type: r.kind } : r.kind === 'computer' ? { type: 'computer', actions: r.actions } : r.payload.action }));
 }
 async hasJoined(game: string, client: Client = this.pool): Promise<boolean> {
  return (await client.query("select exists(select from public.game_commands where game_id=$1 and kind='join') as joined", [game])).rows[0].joined;
 }
 async canSwitch(actor: string, started: Date, client: Client = this.pool): Promise<boolean> {
  return (await client.query(`select exists(select from public.games g join public.game_commands c on c.game_id=g.id and c.kind='join'
   where g.created_by=$1 and g.kind='random' and g.status in ('setup','playing') and g.created_at<=$2 and c.created_at>$2) as available`, [actor, started])).rows[0].available;
 }
 async addInvite(client: PoolClient, row: { token_hash: string; code_hash: string; game_id: string; seat: Seat; created_by: string; expires_at: Date | string; recipient_id: string | null }): Promise<boolean> {
  const result = await client.query('insert into public.game_invites(token_hash,code_hash,game_id,seat,created_by,expires_at,recipient_id) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing',
   [row.token_hash, row.code_hash, row.game_id, row.seat, row.created_by, row.expires_at, row.recipient_id]);
  return result.rowCount === 1;
 }
 /** Counts one short-code try, on its own commit so a refused join still counts: RATE_LIMITED after 10 in one hour
  * (report part 03, section 8.5). The row lock queues tries at once, so a burst cannot pass the limit. */
 async codeTry(actor: string): Promise<void> {
  const fresh = "t.window_start>now()-interval '1 hour'";
  const { tries } = (await this.pool.query(`insert into public.invite_code_tries as t (user_id) values($1) on conflict (user_id) do update
   set tries=case when ${fresh} then t.tries+1 else 1 end,window_start=case when ${fresh} then t.window_start else now() end returning tries`, [actor])).rows[0];
  if (tries > 10) throw new MatchServiceError('RATE_LIMITED', 429, 'Too many invitation codes. Wait one hour, or use the invitation link.');
 }
 /** A block either way refuses; so does the host's "who can challenge me" setting (nobody, or only people they follow). */
 async mayJoin(client: Client, host: string, joiner: string): Promise<boolean> {
  const result = await client.query(`select exists(select from public.profiles where id=$1 and handle is not null) and ${unblocked('$1', '$2')}
   and case (select challenge_from from public.profiles where id=$1) when 'nobody' then false
    when 'follows' then ${mutual('$1', '$2')} else true end as allowed`, [host, joiner]);
  return result.rows[0].allowed;
 }
 /** `mayJoin` for an invitation by name: the invited player must also take invites. A link asks only mayJoin. */
 async mayInvite(client: Client, recipient: string, sender: string): Promise<boolean> {
  return await this.canContact(client, sender, recipient) && this.mayJoin(client, recipient, sender);
 }
 async unblocked(client: Client, host: string, joiner: string): Promise<boolean> {
  return (await client.query(`select ${unblocked('$1', '$2')} as allowed`, [host, joiner])).rows[0].allowed;
 }
 async inbox(actor: string): Promise<InboxEntry[]> {
  const contact = await this.contactOpen();
  const invite = contact ? 'true' : await this.linksOpen() ? senderLink : 'false';
  const result = await this.pool.query(`select g.id as game_id,g.rating_policy,g.kind,g.speed,g.status,me.seat,me.action,g.turn,g.revision,g.deadline_at,g.updated_at,g.options,g.level,g.created_at,
    nullif(split_part(g.snapshot->>'fen',' ',6),'')::int as move,
    case when g.kind='friend' and g.status='waiting' then (select i.token_hash from public.game_invites i where i.game_id=g.id and ${invite}) end as invite_id,
    case when g.status='waiting' then case when g.kind='random' then g.created_at+interval '24 hours' else (select expires_at from public.game_invites where game_id=g.id) end end as open_until,
    op.user_id as op_user,to_jsonb(op)->>'guest_id' is not null as op_guest,op.computer as op_computer,case when ${online('$1', 'op.user_id', 'pr.online_visible_to')} then (extract(epoch from statement_timestamp()-op.last_seen_at)*1000)::double precision end as op_seen,${nameOf('$1')} as op_handle,pr.icon as op_icon
   from public.game_players me join public.games g on g.id=me.game_id
   join public.game_players op on op.game_id=me.game_id and op.seat<>me.seat left join public.profiles pr on pr.id=op.user_id
   where me.user_id=$1 and me.active order by me.action='ready' desc,g.deadline_at asc nulls last,g.updated_at desc limit 100`, [actor]);
  return result.rows.map(({ op_user, op_guest, op_computer, op_seen, op_handle, op_icon, ...r }) => ({ ...r, created_at: r.created_at.toISOString(), open_until: r.open_until?.toISOString() ?? null, deadline_at: r.deadline_at?.toISOString() ?? null, updated_at: r.updated_at.toISOString(),
   opponent: r.status === 'waiting' && !op_user ? null : { handle: op_handle ?? null, icon: op_icon ?? null, avatar: null, computer: op_computer, deleted: !op_user && !op_computer && !op_guest, ...(op_guest && { guest: true }), last_seen_ms: contact ? op_seen : null } }));
 }
 /** Open random games, oldest first. `switches` (JSON) keeps only games whose options contain those values. */
 async lobby(actor: string, { client = this.pool as Client, lock = false, switches, ratingPolicy }: { client?: Client; lock?: boolean; switches?: string; ratingPolicy?: RatingPolicy } = {}): Promise<LobbyEntry[]> {
  const result = await client.query(`select g.id as game_id,g.rating_policy,g.options,p.seat,pr.handle,pr.icon,g.created_at from public.games g
   join public.game_players p on p.game_id=g.id and p.user_id is null and not p.computer
   join public.profiles pr on pr.id=g.created_by
   where g.kind='random' and g.status='waiting' and g.created_at>statement_timestamp()-interval '24 hours' and g.created_by<>$1 and pr.handle is not null and ${unblocked('$1', 'g.created_by')} and not ${privateRename('$1', 'pr')}
   and (select count(distinct paired.id) from public.game_players a join public.game_players b on b.game_id=a.game_id join public.games paired on paired.id=a.game_id
    where a.user_id=$1 and b.user_id=g.created_by and not a.computer and not b.computer and paired.kind<>'solo' and paired.status in ('setup','playing'))<5
   and ($2::jsonb is null or g.options @> $2::jsonb) and ($3::text is null or g.rating_policy=$3) order by g.created_at,g.id limit ${lock ? 1 : 100}${lock ? ' for update of g skip locked' : ''}`, [actor, switches ?? null, ratingPolicy ?? null]);
  return result.rows.map(({ seat, handle, icon, created_at, ...row }) => ({ ...row, colour: seat === 0 ? 'white' : 'black', creator: { handle, icon }, created_at: created_at.toISOString() }));
 }
 async activeCount(): Promise<number> {
  return (await this.pool.query("select count(distinct user_id)::int as n from public.game_players where user_id is not null and last_seen_at>=now()-interval '10 minutes'")).rows[0].n;
 }
 /** What `viewer` sees of `other`: their presets (no block, and the viewer's quiet mode is off) and when they were last seen. */
 async privacy(client: Client, viewer: string, other: string, finished = false): Promise<{ rematch_pair: boolean; presets: boolean; online: boolean; contact: boolean; hide_name: boolean; unblocked: boolean; can_offer: boolean; deleted?: boolean }> {
  const result = await client.query(`select ${unblocked('$1', '$2')} and (p.handle is null or ${openForContact('p')}) as contact,
   ${privateRename('$1', 'p')} as hide_name, ${unblocked('$1', '$2')} as unblocked,
   ${finished ? eligiblePair('$1', '$2') : unblocked('$1', '$2')} and not ${refused('$1', '$2')} and not ${refused('$2', '$1')} as rematch_pair,
   ${takes('me')} and ${takes('p')} as can_offer,
   ${unblocked('$1', '$2')} and not me.quiet_mode as presets,
   ${online('$1', '$2', 'p.online_visible_to')} as online
   from public.profiles me, public.profiles p where me.id=$1 and p.id=$2`, [viewer, other]);
  // Account deletion can commit after the game was loaded. Losing the block row cannot grant access.
  return result.rows[0] ?? { deleted: true, presets: false, online: false, contact: false, hide_name: true, unblocked: false, rematch_pair: false, can_offer: false };
 }
 /** The viewer's quiet mode: it hides a guest opponent's presets. */
 async quiet(client: Client, viewer: string): Promise<boolean> {
  return (await client.query('select quiet_mode from public.profiles where id=$1', [viewer])).rows[0]?.quiet_mode === true;
 }
 /** Games past their deadline, expired invitations, friends with no code after 7 days and random games after 24 hours. */
 async due(now: Date, limit = 100): Promise<string[]> {
  return (await this.pool.query(`(select id from public.games where status='playing' and deadline_at<=$1 order by deadline_at limit $2)
   union all (select id from public.games where status='setup' and setup_deadline_at<=$1 order by setup_deadline_at limit $2)
   union all (select i.game_id from public.game_invites i join public.games g on g.id=i.game_id where g.status='waiting' and g.kind<>'random' and i.state='open' and i.expires_at<=statement_timestamp() limit $2)
   union all (select g.id from public.games g where g.kind='friend' and g.status='waiting' and g.created_at<=$1::timestamptz-interval '7 days' and not exists(select from public.game_invites where game_id=g.id) order by g.created_at limit $2)
   union all (select id from public.games where kind='random' and status='waiting' and created_at<=$1::timestamptz-interval '24 hours' order by created_at limit $2)`, [now, limit])).rows.map(r => r.id);
 }
}
