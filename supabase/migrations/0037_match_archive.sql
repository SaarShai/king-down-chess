-- Private full matches from a device. Online matches stay in games and game_players.
-- Apply before enabling the archive routes. No backfill or rewrite of games.
-- Creating the reference to games needs a brief lock. A busy deployment must retry later.
begin;
set local lock_timeout = '5s';

create table if not exists public.solo_match_archive (
  owner_id uuid not null references auth.users(id) on delete cascade,
  match_id uuid not null,
  finished_at timestamptz not null,
  received_at timestamptz not null default statement_timestamp(),
  seat smallint not null check (seat in (0,1)),
  level text not null check (level in ('beginner','casual','club')),
  mode text not null check (mode in ('pieces','powers','cards','both')),
  result text not null check (result in ('won','drawn','lost')),
  reason text not null check (reason in ('checkmate','stalemate','draw50','drawRepetition','drawMaterial','resigned','surrender','timeout')),
  actions integer not null check (actions between 1 and 20000),
  captures integer not null check (captures >= 0),
  cards text[] not null check (cardinality(cards) <= 4),
  -- Input has no account ID, name or free text. PostgreSQL can compress the board positions together.
  input jsonb not null,
  rules jsonb not null,
  rival text generated always as (rules->'kings'->(1-seat)->>'king') stored,
  frames text[] not null,
  primary key (owner_id, match_id),
  check (isfinite(finished_at)),
  check (case when reason = 'checkmate' then result <> 'drawn'
              when reason = 'surrender' then result = 'won'
              when reason in ('timeout','resigned') then result = 'lost'
              else result = 'drawn' end),
  check ((jsonb_typeof(input) = 'object' and input->'version' in ('1'::jsonb, '2'::jsonb)
    and input->>'id' = match_id::text and input->>'seat' = seat::text
    and input->>'level' = level and input->>'ending' = reason
    and jsonb_array_length(input->'moves') = actions) is true),
  check (jsonb_typeof(rules) = 'object'),
  check ((cardinality(frames) = actions + 1 and frames[actions + 1] = input->>'finalFen') is true)
);
-- Read a page or count results without fetching any move list or frames.
create index if not exists solo_archive_page
  on public.solo_match_archive(owner_id, finished_at desc, match_id desc)
  include (seat, level, result, reason, actions, rival);

-- Hiding is a display choice. It never erases a match, its result, or a future offline upload.
create table if not exists public.match_archive_hidden (
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('device','online')),
  match_id uuid not null,
  -- A connector removal must take its hide choice with it. An early device hide can wait for an upload.
  online_id uuid generated always as (case when source='online' then match_id end) stored
    references public.games(id) on delete cascade,
  primary key (owner_id, source, match_id)
);
create index if not exists archive_hidden_online on public.match_archive_hidden(online_id) where online_id is not null;

-- Keep these counters separate. Reapplying 0022 restores its own fixed tool list.
create table if not exists public.match_archive_limits (
  owner_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('upload','hide')),
  started_at timestamptz not null default statement_timestamp(),
  requests integer not null default 1 check (requests between 1 and 60),
  actions integer not null check (actions between 0 and 20000),
  primary key (owner_id,purpose)
);

do $$
declare t text;
begin
  foreach t in array array['solo_match_archive', 'match_archive_hidden', 'match_archive_limits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    if exists(select from pg_roles where rolname='service_role') then
      execute format('revoke all on public.%I from service_role', t);
    end if;
    if exists(select from pg_roles where rolname='kingdown_plugin_runtime') then
      execute format('revoke all on public.%I from kingdown_plugin_runtime', t);
      if t = 'match_archive_limits' then
        grant select, insert(owner_id,purpose,actions), update(started_at,requests,actions)
          on public.match_archive_limits to kingdown_plugin_runtime;
      else
        execute format('grant select, insert on public.%I to kingdown_plugin_runtime', t);
      end if;
      execute format('drop policy if exists private_archive on public.%I', t);
      execute format($policy$
        create policy private_archive on public.%I for all to kingdown_plugin_runtime
          using (owner_id = nullif(current_setting('kingdown.archive_owner',true),'')::uuid)
          with check (owner_id = nullif(current_setting('kingdown.archive_owner',true),'')::uuid)
      $policy$, t);
    end if;
  end loop;
end $$;
commit;
