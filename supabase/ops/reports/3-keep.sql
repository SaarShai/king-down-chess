-- After a report to the police or the National Crime Agency: keep the player's data for a year. The same as
-- SafetyService.hold (src/online/safety.ts). A deletion waits so long. A hold only grows. The player is not told.
do $owner$ declare
  -- ------------------------------------------------------------------
  report_number bigint := 0;       -- "report" in 1-list.sql
  reference text := '';            -- the number that the police or the agency gave
  days integer := 365;
  -- ------------------------------------------------------------------
begin
  if btrim(reference) = '' or days not between 1 and 3650 then raise exception 'fill in the reference and the days'; end if;
  update public.reports set nca_reference = btrim(reference), hold_until = greatest(hold_until, now() + make_interval(days => days)) where id = report_number;
  if not found then raise exception 'no report %', report_number; end if;
end $owner$;
