-- Every open report of a player, the most serious first. It only reads. Run it once each day.
-- remove_before: only for an intimate picture; what it shows must be gone before that time.
select r.id as report,
  case when r.intimate_image then 'INTIMATE PICTURE' when r.category = 'child_safety_or_illegal' then 'CHILD SAFETY OR ILLEGAL'
    else replace(r.category, '_', ' ') end as reason,
  case when r.intimate_image then r.created_at + interval '48 hours' end as remove_before,
  coalesce(about.handle, r.content, 'deleted player') as about_player,
  r.target as about_what,
  r.note as what_they_wrote,
  coalesce(sender.handle, 'guest or deleted player') as from_player,
  r.created_at as sent,
  (select count(*) from public.reports o where o.reported_id = r.reported_id and o.status = 'open') as open_about_player,
  (select count(*) from public.mod_actions a where a.user_id = r.reported_id) as earlier_actions,
  r.hold_until as kept_until,
  r.game_id as game
from public.reports r
left join public.profiles about on about.id = r.reported_id
left join public.profiles sender on sender.id = r.reporter_id
where r.status = 'open'
order by r.category = 'child_safety_or_illegal' desc, r.intimate_image desc, r.created_at, r.id
limit 200;
