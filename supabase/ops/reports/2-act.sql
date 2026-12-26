-- The owner acts on one report: the same steps as SafetyService.act (src/online/safety.ts), in one transaction.
-- Fill in the values between the lines, then run the whole file one time. It refuses an empty or a wrong value.
--   none        closes the report, nothing else
--   hide        takes the player's name away for good; the player picks another
--   suspension  stops sign-in for `days`; a page that is open works for one hour at most
-- The new page does not show `facts` and `the_rule` to the player, only /play does. Send them by email too:
-- Authentication, Users, look for "reported_id" of 1-list.sql. Never say who sent the report.
-- A picture that must go: this file cannot take it away. It comes from the player's sign-in account.
do $owner$ declare
  -- ------------------------------------------------------------------
  report_number bigint := 0;       -- "report" in 1-list.sql
  player_name text := '';          -- "reported_name" in 1-list.sql, to be sure that it is the right report; '-' when there is none
  what text := '';                 -- none, hide or suspension
  days integer := null;            -- only for a suspension: 1 to 3650
  facts text := '';                -- what happened, in plain words. The player reads this
  the_rule text := '';             -- the rule of the terms that it breaks. The player reads this
  -- ------------------------------------------------------------------
  player uuid; real_name text; old_name text; ends timestamptz; words text; action_number bigint;
begin
  if what is null or what not in ('none', 'hide', 'suspension') then raise exception 'what is none, hide or suspension'; end if;
  if (what = 'suspension') <> (days is not null) or days not between 1 and 3650 then raise exception 'days belongs to a suspension: 1 to 3650'; end if;
  if what <> 'none' and (btrim(facts) = '' or btrim(the_rule) = '') then raise exception 'an action needs the facts and the rule'; end if;
  select reported_id into player from public.reports where id = report_number and status = 'open';
  if not found then raise exception 'no open report %', report_number; end if;
  select handle into real_name from public.profiles where id = player;
  if coalesce(real_name, '-') is distinct from lower(btrim(player_name)) then raise exception 'report % is about another name', report_number; end if;
  if what <> 'none' then
    if player is null then raise exception 'the reported account no longer exists'; end if;
    perform pg_advisory_xact_lock(hashtextextended('account:' || player, 0));
    perform from public.reports where id = report_number and status = 'open' for update;
    if not found then raise exception 'no open report %', report_number; end if;
    if what = 'hide' then
      select handle into old_name from public.profiles where id = player for update;
      if old_name is null then raise exception 'the player has no name'; end if;
      insert into public.reserved_handles(handle, reason, user_id) values (old_name, 'blocked', player)
        on conflict (handle) do update set reason = 'blocked', user_id = excluded.user_id;
      update public.profiles set handle = null, handle_changed_at = null where id = player;
      update public.game_players set handle_at_start = null where user_id = player and handle_at_start = old_name;
    else
      ends := now() + make_interval(days => days);
    end if;
    words := 'What happened: ' || btrim(facts) || E'\nThe rule: ' || btrim(the_rule) || E'\n' || 'How to appeal: follow the steps at https://kingdown.dev/support.html#appeals.';
    insert into public.mod_actions(user_id, action, statement, by, ends_at, report_id, handle)
      values (player, what, words, 'owner', ends, report_number, old_name) returning id into action_number;
    if what = 'suspension' then
      update auth.users set banned_until = (select max(m.ends_at) from public.mod_actions m where m.user_id = player
        and m.action = 'suspension' and m.appeal_status is distinct from 'reversed' and m.ends_at > statement_timestamp()) where id = player;
    end if;
    insert into public.notifications(user_id, kind, payload) values (player, 'moderation',
      jsonb_build_object('action_id', action_number, 'action', what, 'statement', words, 'ends_at', ends));
  end if;
  update public.reports set status = 'closed', reviewed_at = now(), outcome = what where id = report_number;
end $owner$;
