-- Guest seats (docs/specs/guest-friend-links/spec.md): a friend plays an open invite link with no account. The browser
-- keeps a random seat key; the server keeps only its SHA-256. A claim moves the seat's games to an account.
-- All switches start off. Run each marked phase as a separate query. Do not wrap this file in a transaction.
-- Safe to run again.
begin;
set local lock_timeout = '5s';
-- The operator's switches. The server reads them on each guest request; a missing table or row means off.
create table if not exists public.guest_access (
 singleton boolean primary key default true check (singleton),
 join_enabled boolean not null default false,
 counts_enabled boolean not null default false
);
alter table public.guest_access add column if not exists guest_seats_hard_stop boolean not null default false;
-- Hold a shared row lock through seat creation. Only the operator may change a switch.
create or replace function public.guest_write_open(new_seat boolean) returns boolean
language sql volatile security definer set search_path = '' as $$
 select (join_enabled or not new_seat) and not guest_seats_hard_stop from public.guest_access where singleton for share
$$;
revoke all on function public.guest_write_open(boolean) from public, anon, authenticated;
insert into public.guest_access(singleton) values (true) on conflict (singleton) do nothing;
create table if not exists public.guest_seats (
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
 name text not null check (name ~ '^[a-z][a-z0-9_-]{1,18}[a-z0-9]$'),
 created_at timestamptz not null default now(),
 last_used_at timestamptz not null default now(),
 expires_at timestamptz not null default now() + interval '30 days',
 claimed_by uuid references auth.users (id) on delete set null,
 claimed_at timestamptz,
 check (claimed_by is null or claimed_at is not null)
);
-- The games of the first claim: a repeat claim by the same account gets the same reply after the invitations go.
alter table public.guest_seats add column if not exists claimed_games uuid[] not null default '{}';
-- The host whose link made the seat: one host's links make at most 20 new seats in one hour (service.ts GUEST_HOST_SEATS).
alter table public.guest_seats add column if not exists made_by uuid references auth.users (id) on delete set null;
create index if not exists guest_seats_expiry on public.guest_seats (expires_at);
create index if not exists guest_seats_made_by on public.guest_seats (made_by, created_at) where made_by is not null;
-- One row allows at most 500 new seats in one UTC hour across all instances.
create table if not exists public.guest_budget (
 singleton boolean primary key check (singleton),
 hour timestamptz not null,
 count integer not null check (count between 1 and 500)
);
alter table public.game_players add column if not exists guest_id uuid;
alter table public.game_invites add column if not exists used_by_guest uuid;
do $$ begin
 if not exists(select from pg_constraint where conrelid='public.game_players'::regclass and conname='game_players_guest_id_fkey') then
  alter table public.game_players add constraint game_players_guest_id_fkey foreign key (guest_id) references public.guest_seats (id) on delete set null not valid;
 end if;
 if not exists(select from pg_constraint where conrelid='public.game_invites'::regclass and conname='game_invites_used_by_guest_fkey') then
  alter table public.game_invites add constraint game_invites_used_by_guest_fkey foreign key (used_by_guest) references public.guest_seats (id) on delete set null not valid;
 end if;
end $$;
-- A seat has an account or a guest, never both. A Bot seat has no guest.
alter table public.game_players drop constraint if exists game_players_guest;
alter table public.game_players add constraint game_players_guest check (guest_id is null or (user_id is null and not computer)) not valid;
alter table public.guest_access enable row level security;
revoke all on public.guest_access from public, anon, authenticated;
alter table public.guest_seats enable row level security;
revoke all on public.guest_seats from public, anon, authenticated;
alter table public.guest_budget enable row level security;
revoke all on public.guest_budget from public, anon, authenticated;
-- An existing deployment has this role. A new database adds it with runtime-role.sql.
do $$ begin
 if exists(select from pg_roles where rolname='kingdown_plugin_runtime') then
  grant execute on function public.guest_write_open(boolean) to kingdown_plugin_runtime;
  grant select on public.guest_access to kingdown_plugin_runtime;
  drop policy if exists kingdown_plugin_runtime on public.guest_access;
  create policy kingdown_plugin_runtime on public.guest_access for select to kingdown_plugin_runtime using (true);
  grant select, insert (token_hash, name, made_by), update (last_used_at, expires_at, claimed_by, claimed_at, claimed_games), delete on public.guest_seats to kingdown_plugin_runtime;
  drop policy if exists kingdown_plugin_runtime on public.guest_seats;
  create policy kingdown_plugin_runtime on public.guest_seats for all to kingdown_plugin_runtime using (true) with check (true);
  drop policy if exists kingdown_plugin_runtime_old_seats on public.guest_seats;
  create policy kingdown_plugin_runtime_old_seats on public.guest_seats as restrictive for delete to kingdown_plugin_runtime
   using (expires_at < now());
  grant select, insert, update on public.guest_budget to kingdown_plugin_runtime;
  drop policy if exists kingdown_plugin_runtime on public.guest_budget;
  create policy kingdown_plugin_runtime on public.guest_budget for all to kingdown_plugin_runtime using (true) with check (true);
  grant update (guest_id) on public.game_players to kingdown_plugin_runtime;
  grant update (used_by_guest) on public.game_invites to kingdown_plugin_runtime;
 end if;
end $$;
commit;

-- migrate:next
-- One guest seat for each game; it also serves the seat's game list and the foreign key.
create unique index concurrently if not exists game_players_one_guest on public.game_players (guest_id, game_id) where guest_id is not null;
-- migrate:next
create index concurrently if not exists game_invites_guest on public.game_invites (used_by_guest) where used_by_guest is not null;

-- migrate:next
do $$ begin
 if exists(select from pg_index where indexrelid in ('public.game_players_one_guest'::regclass, 'public.game_invites_guest'::regclass) and not indisvalid) then
  raise exception 'Invalid guest seat index. Drop the failed index concurrently and repeat this migration.';
 end if;
end $$;
-- migrate:next
alter table public.game_players validate constraint game_players_guest_id_fkey, validate constraint game_players_guest;
-- migrate:next
alter table public.game_invites validate constraint game_invites_used_by_guest_fkey;
