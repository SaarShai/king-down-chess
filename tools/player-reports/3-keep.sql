-- After a report to the National Crime Agency: the data of the reported player stays for one year, also when the player deletes the account.
-- Fill in the two lines, then run it. Run it before 2-answer.sql or after it; the player is not told.
do $keep$
declare
  report_number bigint := 0;        -- the number from 1-look.sql
  nca_number text := '';            -- the reference that the agency gave
begin
  if btrim(nca_number) = '' then raise exception 'Fill in the reference of the agency.'; end if;
  update public.reports set nca_reference = btrim(nca_number), hold_until = greatest(hold_until, now() + interval '365 days') where id = report_number;
  if not found then raise exception 'There is no report %.', report_number; end if;
end $keep$;
