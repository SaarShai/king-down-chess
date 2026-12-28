-- Read an isolated restore as its owner after 0037. Returns counts only.
-- Use a read-only transaction. The restricted application role cannot see all owners.
-- A device hide with no uploaded game can be a normal offline preference.
with device as (
  select count(*) as device_games,
    count(*) filter (where
      a.owner_id is null or a.actions <> cardinality(a.frames) - 1
      or a.frames[cardinality(a.frames)] is distinct from a.input->>'finalFen'
      or a.input->>'id' is distinct from a.match_id::text
      or coalesce(a.input->>'version','') not in ('1','2')
      or (a.mode in ('powers','both')) is distinct from (a.rival is not null)
      or exists(select from unnest(a.frames) as pos where nullif(pos,'') is null)
    ) as invalid_replays
  from public.solo_match_archive a
), online as (
  select count(*) as online_games,
    count(*) filter (where result is null or result not in ('white','black','draw')
      or finished_at is null or end_reason is null) as incomplete_outcomes,
    count(*) filter (where moves is null or rules is null or case
      when not pg_input_is_valid(state,'jsonb') then true
      when state::jsonb->>'schema' is distinct from 'kingdown-local-match/1' then true
      when jsonb_typeof(state::jsonb->'commands') is distinct from 'array' then true
      else jsonb_array_length(state::jsonb->'commands') <> cardinality(moves) end
    ) as online_replays_to_review
  from public.games where status='finished'
), preferences as (
  select count(*) as hidden,
    count(*) filter (where h.source='device' and not exists(
      select from public.solo_match_archive a where a.owner_id=h.owner_id and a.match_id=h.match_id
    )) as waiting_for_upload,
    count(*) filter (where h.source='online' and not exists(
      select from public.game_players p join public.games g on g.id=p.game_id
        where p.user_id=h.owner_id and p.game_id=h.match_id and g.status='finished'
    )) as stale_shared_choices
  from public.match_archive_hidden h
), deletion as (
  select count(*) as completed_deletions_with_private_rows from public.account_deletions d
  where d.done_at is not null and (
    exists(select from auth.users u where u.id=d.user_id)
    or exists(select from public.solo_match_archive a where a.owner_id=d.user_id)
    or exists(select from public.match_archive_limits l where l.owner_id=d.user_id)
    or exists(select from public.match_archive_hidden h where h.owner_id=d.user_id)
    or exists(select from public.game_players p where p.user_id=d.user_id)
    or exists(select from public.profiles p where p.id=d.user_id)
    or exists(select from public.user_data u where u.user_id=d.user_id)
    or exists(select from public.player_badges b where b.user_id=d.user_id)
    or exists(select from public.rating_history r where r.user_id=d.user_id)
  )
)
select * from device cross join online cross join preferences cross join deletion
