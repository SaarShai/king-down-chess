-- Answer one report. Fill in the lines between the two rows of dashes, then run it. All of it happens, or nothing.
-- It is the same work as `act` in src/online/safety.ts; player-reports.db.test.ts compares the two.
do $answer$
declare
  -- ------------------------------------------------------------------------------------------------
  report_number bigint := 0;        -- the number from 1-look.sql
  what_to_do text := '';            -- 'nothing', 'warning', 'hide name' or 'suspend'
  days int := 0;                    -- only for 'suspend': how many days
  what_happened text := $t$$t$;     -- the player reads this. Never name the person who sent the report.
  which_rule text := $t$$t$;        -- the player reads this: the rule that was broken
  -- ------------------------------------------------------------------------------------------------
  player uuid; old_name text; act text; ends timestamptz; words text; made bigint;
begin
  if report_number < 1 then raise exception 'Fill in the number of the report.'; end if;
  act := case what_to_do when 'nothing' then 'none' when 'warning' then 'warning' when 'hide name' then 'hide' when 'suspend' then 'suspension' end;
  if act is null then raise exception 'what_to_do must be nothing, warning, hide name or suspend.'; end if;
  if act <> 'none' and (btrim(what_happened) = '' or btrim(which_rule) = '') then raise exception 'Say what happened and which rule was broken: the player must be told.'; end if;
  if (act = 'suspension') <> (days between 1 and 3650) or days < 0 then raise exception 'days is only for suspend: from 1 to 3650.'; end if;
  select reported_id into player from public.reports where id = report_number and status = 'open';
  if not found then raise exception 'There is no open report %.', report_number; end if;
  if player is not null then perform pg_advisory_xact_lock(hashtextextended('account:' || player, 0)); end if;
  perform 1 from public.reports where id = report_number and status = 'open' for update;
  if not found then raise exception 'Report % is closed already.', report_number; end if;
  if act <> 'none' then
    if player is null then raise exception 'This player has no account (a guest, or deleted). Only nothing is possible.'; end if;
    if act = 'hide' then
      select handle into old_name from public.profiles where id = player for update;
      if old_name is null then raise exception 'The player has no name now.'; end if;
      insert into public.reserved_handles (handle, reason, user_id) values (old_name, 'blocked', player)
        on conflict (handle) do update set reason = 'blocked', user_id = excluded.user_id;
      update public.profiles set handle = null, handle_changed_at = null where id = player;
      update public.game_players set handle_at_start = null where user_id = player and handle_at_start = old_name;
    elsif act = 'suspension' then
      ends := now() + make_interval(days => days);
    end if;
    words := 'What happened: ' || btrim(what_happened) || E'\nThe rule: ' || btrim(which_rule) || E'\nHow to appeal: follow the steps at https://kingdown.dev/support.html#appeals.';
    insert into public.mod_actions (user_id, action, statement, by, ends_at, report_id, handle)
      values (player, act, words, 'owner', ends, report_number, old_name) returning id into made;
    if act = 'suspension' then
      update auth.users set banned_until = (select max(m.ends_at) from public.mod_actions m where m.user_id = player
        and m.action = 'suspension' and m.appeal_status is distinct from 'reversed' and m.ends_at > now()) where id = player;
    end if;
    insert into public.notifications (user_id, kind, payload)
      values (player, 'moderation', jsonb_build_object('action_id', made, 'action', act, 'statement', words, 'ends_at', ends));
  end if;
  update public.reports set status = 'closed', reviewed_at = now(), outcome = act where id = report_number;
end $answer$;
