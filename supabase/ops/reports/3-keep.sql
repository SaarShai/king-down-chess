-- After a report to the police or the National Crime Agency: keep the player's data for a year. The same as
-- SafetyService.hold (src/online/safety.ts). A deletion waits so long. A hold only grows. The player is not told.
-- Write the agency's number in your own log too, and keep that for five years: the report here goes after the hold and 12 months.
do $owner$ declare
  -- ------------------------------------------------------------------
  report_number bigint := 0;       -- "report" in 1-list.sql
  player_name text := '';          -- "reported_name" in 1-list.sql, to be sure that it is the right report; '-' when there is none
  reference text := '';            -- the number that the police or the agency gave
  days integer := 365;
  -- ------------------------------------------------------------------
  real_name text;
begin
  if coalesce(btrim(reference), '') = '' or days is null or days not between 1 and 3650 then raise exception 'fill in the reference and the days'; end if;
  select p.handle into real_name from public.reports r left join public.profiles p on p.id = r.reported_id where r.id = report_number;
  if not found then raise exception 'no report %', report_number; end if;
  if coalesce(real_name, '-') is distinct from lower(btrim(player_name)) then raise exception 'report % is about another name', report_number; end if;
  update public.reports set nca_reference = btrim(reference), hold_until = greatest(hold_until, now() + make_interval(days => days)) where id = report_number;
end $owner$;
