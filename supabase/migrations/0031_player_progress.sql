-- What a signed-in player has done alone (Daily sets, Learn, the Guide), so that it follows the account.
-- One row per player: {"name": whole number}. Two copies join by one rule: for each name the larger number stays
-- (src/account/progress.ts). So no device can remove or lower what another one sent, also not with an old copy,
-- and a name that an older page does not know stays.
-- Only the game server calls join_progress, for the signed-in player. The browser has no right here. The numbers are the
-- player's own word and only that player sees them: never use them for a ranking or a reward.
-- The row goes with the account (on delete cascade). It can come after 0040. It is safe to run again.
begin;
set local lock_timeout = '5s';

create table if not exists public.player_progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  marks jsonb not null default '{}'::jsonb check (jsonb_typeof(marks) = 'object' and octet_length(marks::text) <= 65536)
);
alter table public.player_progress enable row level security;
revoke all on public.player_progress from public, anon, authenticated;

create or replace function kingdown_jobs.join_marks(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(name, n), '{}'::jsonb) from (
    select e.key as name, max(e.value::text::integer) as n
    from (select * from jsonb_each(a) union all select * from jsonb_each(b)) e group by e.key) joined;
$$;

-- Joins `sent` to the player's row and answers with the whole row. A call with nothing new writes nothing.
-- 64 KB is about nine years of Daily sets with all lessons and the Guide; past it a call fails and the row stays as it is.
create or replace function kingdown_jobs.join_progress(uid uuid, sent jsonb) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare kept jsonb; joined jsonb;
begin
  if sent is null or jsonb_typeof(sent) <> 'object' or octet_length(sent::text) > 65536 then
    raise exception 'Invalid progress' using errcode = '22023';
  end if;
  if exists(select from jsonb_each(sent) e
      where e.key !~ '^[a-z][a-z0-9.-]{0,63}$' or e.value::text !~ '^([1-9][0-9]{0,5}|1000000)$') then
    raise exception 'Invalid progress' using errcode = '22023';
  end if;
  if sent = '{}'::jsonb then return coalesce((select p.marks from public.player_progress p where p.user_id = uid), sent); end if;
  insert into public.player_progress (user_id) values (uid) on conflict do nothing;
  select p.marks into kept from public.player_progress p where p.user_id = uid for update;
  joined := kingdown_jobs.join_marks(kept, sent);
  if joined is distinct from kept then update public.player_progress p set marks = joined where p.user_id = uid; end if;
  return joined;
end $$;

revoke all on function kingdown_jobs.join_marks(jsonb, jsonb), kingdown_jobs.join_progress(uuid, jsonb) from public, anon, authenticated;

-- An existing deployment has this role. A new database adds it with runtime-role.sql, block 23.
do $$ begin
  if exists (select from pg_roles where rolname = 'kingdown_plugin_runtime') then
    grant usage on schema kingdown_jobs to kingdown_plugin_runtime;
    grant execute on function kingdown_jobs.join_progress(uuid, jsonb) to kingdown_plugin_runtime;
  end if;
end $$;

commit;
