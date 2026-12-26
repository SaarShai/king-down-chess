-- Deletes an account by hand: a player who writes by email, or a child who signed in without permission. THERE IS NO WAY BACK.
-- First be sure who asks: the email comes from the address of the account, or from the child's parent.
-- It stops new sign-ins now (a sign-in would cancel the deletion) and makes the deletion due. The daily job (03:17 UTC)
-- ends the open matches, so the friends win, and deletes the account. A report that must be kept holds it back: run 3-keep.sql first.
do $owner$ declare
  -- ------------------------------------------------------------------
  player uuid := null;             -- Authentication, Users: "User UID"
  player_name text := '';          -- the name in the game, to be sure that it is the right account; '-' when there is none
  -- ------------------------------------------------------------------
  real_name text;
begin
  select coalesce(handle, '-') into real_name from public.profiles where id = player;
  if not found then raise exception 'no such account'; end if;
  if real_name <> lower(btrim(player_name)) then raise exception 'the account has another name'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account:' || player, 0));
  -- A report about this player or by this player that must be kept delays the deletion: no sign-in may cancel it in that time.
  update auth.users set banned_until = greatest(banned_until, now() + interval '30 days',
    (select max(hold_until) + interval '30 days' from public.reports where player in (reported_id, reporter_id))) where id = player;
  insert into public.account_deletions as d (user_id, requested_at, run_after) values (player, now(), now())
    on conflict (user_id) do update set requested_at = now(), run_after = now(), cancelled_at = null where d.done_at is null;
end $owner$;
