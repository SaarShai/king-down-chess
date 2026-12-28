-- "Your turn" emails (src/online/turn-messages.ts). The job asks kingdown_jobs.claim_turn_message for one due message at
-- a time. That function is the only way to a player's address, and it gives one only when every rule holds at that
-- moment. It writes the try down before it answers, so a crash or a second run cannot start the same message again.
-- A move writes nothing here: the function reads the games as they are, and it locks no game row.
-- Nothing goes out after this file alone: the job needs its schedule (supabase/ops/cron.sql) and a player's yes.
-- Safe to run again.
begin;
set local lock_timeout = '5s';

-- `email_choice` is what the player chose. Empty means "not chosen": then EMAIL_DEFAULT (src/online/turn-messages.ts)
-- decides, and nothing else does. The old column `email` cannot prove a yes: its default was "on", and a change of the
-- push choice alone also stored "on". An "off" there can only be a choice, so it always counts. The old column keeps its
-- form, so an older server works on this database.
alter table public.notification_prefs add column if not exists email_choice boolean;

-- One message for each player at a time: this row is the player's one place for it.
--   message_*           which message: its kind, the game, and the player's turn in that game (turns_played)
--   tries, tried_at     how often it was tried, and the last time. A try with no answer may have arrived, so each try
--                       counts as an email for the limit of one in 24 hours.
--   next_try_at         when to try it again; empty when it was sent or given up
--   turn_email_sent_at  the last "your turn" email that the mail service took (0006). One that failed does not count, so
--                       a fault of the mail service cannot silence a player
--   returned_at         when the player last had the page open (0006; written by player_is_here)
alter table public.alert_state
  add column if not exists message_kind text check (message_kind in ('turn', 'reminder')),
  add column if not exists message_game uuid,
  add column if not exists message_turn integer,
  add column if not exists tries smallint not null default 0 check (tries between 0 and 3),
  add column if not exists tried_at timestamptz,
  add column if not exists next_try_at timestamptz;

create schema if not exists kingdown_jobs;
revoke all on schema kingdown_jobs from public, anon, authenticated;

-- The one reading of a player's email choice: what the player wrote, else the server's default.
create or replace function kingdown_jobs.wants_email(uid uuid, what text, by_default boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select n.email and n.email_choice from public.notification_prefs n where n.user_id = uid and n.kind = what), by_default, false)
$$;

-- Takes one due message, or gives no row. The database clock decides, so no caller can make a message due earlier than
-- `pause` after the turn arrived. The caller sends the message after this commits.
create or replace function kingdown_jobs.claim_turn_message(pause interval, turn_by_default boolean, reminder_by_default boolean)
returns table (player uuid, message text, game uuid, turn integer, address text, opponent text, deadline timestamptz, first_turn boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  this_moment timestamptz;
  due record;
begin
  -- One claim at a time. A second run waits here for some milliseconds, then reads what the first one wrote.
  perform pg_advisory_xact_lock(hashtext('kingdown.turn_messages'));
  this_moment := clock_timestamp();
  -- shortcut: reads every game in play for each message; add an index on the choices when there are many thousands.
  select me.user_id as player, m.kind, g.id as game, me.turns_played as turn, u.email::text as address, g.deadline_at as deadline,
      g.deadline_kind = 'first_turn' as first_turn, s.again,
      -- A guest's name was made by the server. An account shows its handle of today, so a removed handle does not come back.
      coalesce(pr.handle, case when op.guest_id is not null then op.handle_at_start end) as opponent
    into due
  from public.games g
  join public.game_players me on me.game_id = g.id and me.seat = g.turn
  join public.game_players op on op.game_id = g.id and op.seat <> g.turn
  join auth.users u on u.id = me.user_id
  left join public.profiles pr on pr.id = op.user_id
  left join public.alert_state a on a.user_id = me.user_id
  cross join (values ('turn', turn_by_default), ('reminder', reminder_by_default)) as m (kind, by_default)
  cross join lateral (select
    -- The deadline is set when the turn passes, and only then (src/match/service.ts, turnTo).
    g.deadline_at - make_interval(hours => 24 * case g.deadline_kind when 'first_turn' then 3 else g.days_per_move end) as arrived,
    -- The last time the player was in the game: at any match, or on a page that lists the matches.
    greatest(a.returned_at, (select max(any_seat.last_seen_at) from public.game_players any_seat where any_seat.user_id = me.user_id)) as here,
    coalesce(a.next_try_at is not null and a.message_kind = m.kind and a.message_game = g.id and a.message_turn = me.turns_played, false) as again) s
  where g.status = 'playing' and g.kind <> 'solo' and g.deadline_at > this_moment
    -- Two people: the opponent is an account or a guest, not the Bot and not a deleted account.
    and not me.computer and not op.computer and (op.user_id is not null or op.guest_id is not null)
    and kingdown_jobs.wants_email(me.user_id, m.kind, m.by_default)
    -- An address that nobody confirmed can belong to somebody else.
    and u.email <> '' and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= this_moment)
    and not exists (select from public.account_deletions d where d.user_id = me.user_id and d.cancelled_at is null and d.done_at is null)
    and not exists (select from public.relations r where r.kind = 'block'
      and (r.user_id = me.user_id and r.other_id = op.user_id or r.user_id = op.user_id and r.other_id = me.user_id))
    -- Not while the player is here: an open page writes its visit about each 30 seconds. A player who was here in the
    -- last hour needs no reminder either.
    and (s.here is null or s.here < this_moment - case m.kind when 'turn' then interval '2 minutes' else interval '1 hour' end)
    and s.arrived <= this_moment - pause
    -- "Your turn" is for a player who has not looked at the match since the turn arrived. The reminder is for the last day.
    and case m.kind when 'turn' then me.last_seen_at is null or me.last_seen_at < s.arrived
      -- An old match with one day for each move has its last day at once: its "your turn" email says enough.
      else g.deadline_at < this_moment + interval '24 hours' and g.deadline_at > s.arrived + interval '24 hours' end
    -- A new try comes within 6 hours or never: the mail service knows the message again for 24 hours.
    and case when s.again then a.next_try_at <= this_moment and a.tried_at > this_moment - interval '6 hours'
      -- One email in 24 hours. This also makes the reminder the only one for its turn: 24 hours later the time is over.
      else (a.tried_at is null or a.tried_at <= this_moment - interval '24 hours')
        and (m.kind = 'reminder' or
          -- Never the same turn again.
          (a.message_kind, a.message_game, a.message_turn) is distinct from ('turn', g.id, me.turns_played)
          -- After a "your turn" email the player must come back first. A turn that waited already then gets its own email
          -- only when the player has not seen it in the list on Home.
          and (a.turn_email_sent_at is null or s.here > a.turn_email_sent_at
            and (s.arrived > a.turn_email_sent_at or a.returned_at is null or a.returned_at < s.arrived))) end
  order by s.again desc, m.kind = 'reminder' desc, s.arrived, g.id
  limit 1;
  if not found then return; end if;

  -- The pauses after the first and the second try. There is no fourth try.
  insert into public.alert_state as a (user_id, message_kind, message_game, message_turn, tries, tried_at, next_try_at)
    values (due.player, due.kind, due.game, due.turn, 1, this_moment, this_moment + interval '10 minutes')
  on conflict (user_id) do update set
    message_kind = excluded.message_kind, message_game = excluded.message_game, message_turn = excluded.message_turn, tried_at = this_moment,
    tries = case when due.again then a.tries + 1 else 1 end,
    next_try_at = case when not due.again then this_moment + interval '10 minutes' when a.tries = 1 then this_moment + interval '2 hours' end;

  return query select due.player, due.kind, due.game, due.turn, due.address, due.opponent, due.deadline, due.first_turn;
end $$;

-- The mail service took the message: no more tries.
create or replace function kingdown_jobs.close_turn_message(player uuid, message text, game uuid, turn integer) returns void
language sql volatile security definer set search_path = '' as $$
  update public.alert_state set next_try_at = null, turn_email_sent_at = case when $2 = 'turn' then tried_at else turn_email_sent_at end
    where user_id = $1 and message_kind = $2 and message_game = $3 and message_turn = $4
$$;

-- The player has a page open that lists the matches. Kept only for a player who gets these emails.
create or replace function kingdown_jobs.player_is_here(uid uuid, turn_by_default boolean, reminder_by_default boolean) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.alert_state (user_id, returned_at)
    select uid, statement_timestamp()
    where kingdown_jobs.wants_email(uid, 'turn', turn_by_default) or kingdown_jobs.wants_email(uid, 'reminder', reminder_by_default)
  on conflict (user_id) do update set returned_at = excluded.returned_at
$$;

revoke all on function kingdown_jobs.wants_email(uuid, text, boolean),
  kingdown_jobs.claim_turn_message(interval, boolean, boolean),
  kingdown_jobs.close_turn_message(uuid, text, uuid, integer),
  kingdown_jobs.player_is_here(uuid, boolean, boolean) from public, anon, authenticated;

-- An existing deployment has this role. A new database adds it with runtime-role.sql, block 22.
do $$ begin
  if exists (select from pg_roles where rolname = 'kingdown_plugin_runtime') then
    revoke all on public.alert_state from kingdown_plugin_runtime;
    grant update (email_choice) on public.notification_prefs to kingdown_plugin_runtime;
    grant usage on schema kingdown_jobs to kingdown_plugin_runtime;
    grant execute on function kingdown_jobs.claim_turn_message(interval, boolean, boolean),
      kingdown_jobs.close_turn_message(uuid, text, uuid, integer),
      kingdown_jobs.player_is_here(uuid, boolean, boolean) to kingdown_plugin_runtime;
  end if;
end $$;

commit;
