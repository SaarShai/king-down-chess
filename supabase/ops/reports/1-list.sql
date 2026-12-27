-- Open reports for the owner: child safety first (an intimate image has 48 hours), then the oldest. Reads only.
-- The same order as SafetyService.queue (src/online/safety.ts). For the Supabase SQL editor.
select r.id as report, r.category, r.intimate_image, case when r.intimate_image then r.created_at + interval '48 hours' end as take_down_by,
  r.target, r.content, rp.handle as reported_name, r.reported_id, r.note, r.created_at, r.hold_until, fp.handle as reporter_name,
  (select count(*) from public.reports o where o.reported_id = r.reported_id and o.status = 'open') as open_reports_on_player,
  (select string_agg(m.action || ' ' || m.created_at::date, ', ' order by m.created_at) from public.mod_actions m where m.user_id = r.reported_id) as earlier_actions,
  r.open_total
from (select *, count(*) over () as open_total,
    row_number() over (partition by coalesce(reporter_id::text, 'gone:' || id), category = 'child_safety_or_illegal', intimate_image order by created_at, id) as nth
  from public.reports where status = 'open') r
left join public.profiles rp on rp.id = r.reported_id left join public.profiles fp on fp.id = r.reporter_id
order by r.category = 'child_safety_or_illegal' desc, r.intimate_image desc, r.nth > 3, r.created_at, r.id limit 200;
