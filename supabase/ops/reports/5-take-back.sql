-- An appeal was right: takes one action back, the same steps as SafetyService.appeal with "reversed" (src/online/safety.ts).
-- A suspension ends; a name that was taken away returns. This line shows the actions, the newest first:
--   select m.id as action, p.handle as name_now, m.handle as name_taken, m.action as what, m.statement, m.created_at, m.ends_at, m.appeal_status
--     from public.mod_actions m left join public.profiles p on p.id = m.user_id order by m.id desc limit 20;
do $owner$ declare
  -- ------------------------------------------------------------------
  action_number bigint := 0;       -- "action" from the line above
  player_name text := '';          -- "name_now" from the line above, to be sure that it is the right player; '-' when there is none
  answer text := '';               -- why you take it back. The player reads this. Never say who sent the report
  -- ------------------------------------------------------------------
  player uuid; real_name text; old record;
begin
  if coalesce(btrim(answer), '') = '' then raise exception 'write an answer'; end if;
  select user_id into player from public.mod_actions where id = action_number;
  if not found then raise exception 'no action %', action_number; end if;
  if player is null then raise exception 'the account no longer exists'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account:' || player, 0));
  select handle into real_name from public.profiles where id = player for update;
  if coalesce(real_name, '-') is distinct from lower(btrim(player_name)) then raise exception 'action % is about another name', action_number; end if;
  select * into old from public.mod_actions where id = action_number for update;
  if old.appeal_status is not distinct from 'reversed' then raise exception 'action % is taken back already', action_number; end if;
  if old.handle is not null then
    delete from public.reserved_handles where handle = old.handle and reason = 'blocked';
    update public.profiles set handle = old.handle where id = player;
  end if;
  update public.mod_actions set appeal_status = 'reversed', appeal_note = btrim(answer), ends_at = now() where id = action_number;
  if old.action = 'suspension' then
    update auth.users set banned_until = (select max(m.ends_at) from public.mod_actions m where m.user_id = player
      and m.action = 'suspension' and m.appeal_status is distinct from 'reversed' and m.ends_at > statement_timestamp()) where id = player;
  end if;
  insert into public.notifications(user_id, kind, payload) values (player, 'appeal',
    jsonb_build_object('action_id', action_number, 'status', 'reversed', 'note', btrim(answer)));
end $owner$;
