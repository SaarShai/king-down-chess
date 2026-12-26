-- An appeal was right: take one action back. A suspension ends and a hidden name returns; the player is told.
-- Fill in the two lines, then run it. This shows the actions, newest first:
--   select id, action, statement, created_at, ends_at, appeal_status from public.mod_actions order by id desc limit 20;
do $back$
declare
  action_number bigint := 0;        -- the id from the line above
  answer text := $t$$t$;            -- the player reads this
  player uuid; done record; words text := btrim(answer);
begin
  if words = '' then raise exception 'Write an answer: the player reads it.'; end if;
  select user_id into player from public.mod_actions where id = action_number;
  if not found then raise exception 'There is no action %.', action_number; end if;
  if player is not null then perform pg_advisory_xact_lock(hashtextextended('account:' || player, 0)); end if;
  select * into done from public.mod_actions where id = action_number for update;
  if done.appeal_status = 'reversed' then raise exception 'Action % is taken back already.', action_number; end if;
  if done.user_id is not null and done.handle is not null then
    delete from public.reserved_handles where handle = done.handle and reason = 'blocked';
    update public.profiles set handle = done.handle where id = done.user_id;
  end if;
  update public.mod_actions set appeal_status = 'reversed', appeal_note = words, ends_at = now() where id = action_number;
  if done.action = 'suspension' and done.user_id is not null then
    update auth.users set banned_until = (select max(m.ends_at) from public.mod_actions m where m.user_id = done.user_id
      and m.action = 'suspension' and m.appeal_status is distinct from 'reversed' and m.ends_at > now()) where id = done.user_id;
  end if;
  if done.user_id is not null then
    insert into public.notifications (user_id, kind, payload)
      values (done.user_id, 'appeal', jsonb_build_object('action_id', action_number, 'status', 'reversed', 'note', words));
  end if;
end $back$;
