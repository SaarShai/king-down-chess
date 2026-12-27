-- Friends (docs/specs/friends/README.md). A follow with no follow back is a request; two follows are a friendship.
-- 'decline' is the private "Not now" of the player who was asked. 'withdrawn' is a request that its sender took back or that a
-- block ended: it keeps the first time, so that the same request never comes back as a new one. Run each marked phase as a separate query.
-- Apply it before the server that uses it. The older server works with it. Safe to run again.
begin;
set local lock_timeout = '5s';
-- Drop the check on kind by its content: 0006 let PostgreSQL choose its name.
do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.relations'::regclass and contype='c'
   and pg_get_constraintdef(oid) ~ '\mkind\M' loop
  execute format('alter table public.relations drop constraint %I', c.conname);
 end loop;
end $$;
alter table public.relations add constraint relations_kind_check check (kind in ('follow','block','decline','withdrawn')) not valid;

-- A reply names exactly one request. Renewing a withdrawn request keeps its original time but gets a fresh ID.
alter table public.relations add column if not exists request_id uuid default gen_random_uuid();

-- Compare only. Keep the handle as long as its private refusal so that refusing alone does not change a visible name.
alter table public.relations add column if not exists handle_at_refusal text;

-- One counter for each player and purpose: requests, whole names looked up, and names that nobody has in a block or a report.
-- Keep them out of plugin_tool_tries: 0022 restores its own fixed tool list each time that it runs.
create table if not exists public.friend_tries (
 user_id uuid not null references auth.users (id) on delete cascade,
 purpose text not null,
 window_start timestamptz not null default now(),
 tries integer not null default 1 check (tries >= 1),
 primary key (user_id, purpose)
);
-- A test database that ran an earlier form of this file has the table with fewer purposes.
alter table public.friend_tries drop constraint if exists friend_tries_purpose_check;
alter table public.friend_tries add constraint friend_tries_purpose_check check (purpose in ('ask','lookup','miss'));
alter table public.friend_tries enable row level security;
revoke all on public.friend_tries from public, anon, authenticated;
-- An existing deployment has this role. A new database adds it with runtime-role.sql.
do $$ begin
 if exists(select from pg_roles where rolname='kingdown_plugin_runtime') then
  grant select, insert (user_id, purpose), update (window_start, tries) on public.friend_tries to kingdown_plugin_runtime;
  drop policy if exists kingdown_plugin_runtime on public.friend_tries;
  create policy kingdown_plugin_runtime on public.friend_tries for all to kingdown_plugin_runtime using (true) with check (true);
 end if;
end $$;
commit;

-- migrate:next
alter table public.relations validate constraint relations_kind_check;
