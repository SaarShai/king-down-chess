-- A player's picture shows to another player only after both had a seat in one started game.
-- `create or replace` keeps the owner and the rights of the function. Safe to run again.
begin;

create or replace function kingdown_jobs.user_avatar(viewer uuid, subject uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  meta jsonb;
  app jsonb;
  url text;
begin
  if viewer is null or subject is null or viewer = subject then
    return null;
  end if;
  if exists (
    select from public.relations r
    where r.kind = 'block'
      and ((r.user_id = viewer and r.other_id = subject)
        or (r.user_id = subject and r.other_id = viewer))
  ) then
    return null;
  end if;
  if not (
    exists (
      select from public.game_players a
      join public.game_players b on b.game_id = a.game_id
      join public.games g on g.id = a.game_id
      where a.user_id = viewer and b.user_id = subject and g.started_at is not null
    )
  ) then
    return null;
  end if;
  select u.raw_user_meta_data, to_jsonb(u) -> 'raw_app_meta_data'
  into meta, app
  from auth.users u
  where u.id = subject;
  if meta is null or coalesce(app ->> 'provider', '') = 'email' then
    return null;
  end if;
  url := coalesce(
    case when jsonb_typeof(meta -> 'avatar_url') = 'string' then nullif(btrim(meta ->> 'avatar_url'), '') end,
    case when jsonb_typeof(meta -> 'picture') = 'string' then nullif(btrim(meta ->> 'picture'), '') end
  );
  if url is not null and url ~ '^https://' and char_length(url) <= 2048 then
    return url;
  end if;
  return null;
end $$;

commit;
