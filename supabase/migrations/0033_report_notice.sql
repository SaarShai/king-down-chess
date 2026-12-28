-- One email to the owner when a player's report waits (src/online/report-notice.ts). The email names nobody.
-- The server role cannot read a report, so these two functions hold the rule and give numbers only.
-- Nothing goes out after this file alone: the job needs its schedule (supabase/ops/cron.sql). Safe to run again,
-- and it needs nothing of a later migration: it can come after 0038 and 0039.
begin;
set local lock_timeout = '5s';
alter table public.reports add column if not exists told_at timestamptz;

-- The numbers of the open reports that no email has named, or no row. Child safety waits at most one hour after the last
-- email, another kind six hours, so many reports cannot use up the emails of a day (sign-in codes share them).
create or replace function kingdown_jobs.untold_reports() returns table(number bigint, urgent boolean)
language sql stable security definer set search_path = '' as $$
  with waiting as (
    select r.id, r.category = 'child_safety_or_illegal' as urgent from public.reports r
    where r.status = 'open' and r.told_at is null
  ), last as (select max(o.told_at) as at from public.reports o where o.told_at > now() - interval '6 hours')
  select w.id, w.urgent from waiting w, last
  where last.at is null or last.at <= now() - interval '1 hour' and exists (select from waiting where waiting.urgent)
  order by w.id
$$;
create or replace function kingdown_jobs.reports_told(numbers bigint[]) returns void
language sql volatile security definer set search_path = '' as $$
  update public.reports set told_at = now() where id = any(numbers) and told_at is null
$$;
revoke all on function kingdown_jobs.untold_reports(), kingdown_jobs.reports_told(bigint[]) from public, anon, authenticated;
do $$ begin
  if exists(select from pg_roles where rolname = 'kingdown_plugin_runtime') then
    grant execute on function kingdown_jobs.untold_reports(), kingdown_jobs.reports_told(bigint[]) to kingdown_plugin_runtime;
  end if;
end $$;
commit;
