-- Daily counts of the steps of the invite loop (docs/specs/guest-friend-links/spec.md). No account, game, seat or
-- address. The server writes a count only when guest_access.counts_enabled is true (0028). Safe to run again.
begin;
create table if not exists public.funnel_counts (
 day date not null,
 event text not null check (event in ('land','first_move','game_end','second_game','share_tap','share_done',
  'challenge_made','guest_made','guest_upgraded','find','return')),
 source text not null check (source in ('direct','try','vs','friend','daily','replay','mail','other')),
 detail text not null default '' check (detail ~ '^[a-z0-9-]{0,16}$'),
 count bigint not null default 1 check (count > 0),
 primary key (day, event, source, detail)
);
-- One row allows at most 20,000 count writes in one UTC hour across all instances.
create table if not exists public.funnel_budget (
 singleton boolean primary key check (singleton),
 hour timestamptz not null,
 count integer not null check (count between 1 and 20000)
);
alter table public.funnel_counts enable row level security;
revoke all on public.funnel_counts from public, anon, authenticated;
alter table public.funnel_budget enable row level security;
revoke all on public.funnel_budget from public, anon, authenticated;
-- An existing deployment has this role. A new database adds it with runtime-role.sql.
do $$ begin
 if exists(select from pg_roles where rolname='kingdown_plugin_runtime') then
  grant select, insert, update (count) on public.funnel_counts to kingdown_plugin_runtime;
  grant select, insert, update on public.funnel_budget to kingdown_plugin_runtime;
  drop policy if exists kingdown_plugin_runtime on public.funnel_counts;
  create policy kingdown_plugin_runtime on public.funnel_counts for all to kingdown_plugin_runtime using (true) with check (true);
  drop policy if exists kingdown_plugin_runtime on public.funnel_budget;
  create policy kingdown_plugin_runtime on public.funnel_budget for all to kingdown_plugin_runtime using (true) with check (true);
 end if;
end $$;
commit;
