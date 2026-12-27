-- Old pages and apps read only saved_game. Keep their last readable game available.
begin;
alter table public.user_data add column if not exists lineup_game jsonb
  check (lineup_game is null or (coalesce(jsonb_typeof(lineup_game -> 'at') = 'number', false)
    and octet_length(lineup_game::text) <= 262144));
grant insert (lineup_game), update (lineup_game) on public.user_data to authenticated;

-- Handle a copy uploaded before this migration. Moving it preserves its original time.
update public.user_data set lineup_game = saved_game, saved_game = null
  where saved_game #>> '{v,rules,promotionSet}' like 'lineup:%';
-- A stale tab can share local storage with a newer one. Never accept its upload in the old slot.
alter table public.user_data drop constraint if exists saved_game_legacy;
alter table public.user_data add constraint saved_game_legacy
  check (saved_game #>> '{v,rules,promotionSet}' not like 'lineup:%');

-- Independent of 0001's trigger, which can be installed again.
create or replace function public.keep_newer_lineup() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.lineup_game is null or (new.lineup_game ->> 'at')::numeric <= (old.lineup_game ->> 'at')::numeric then
    new.lineup_game := old.lineup_game;
  end if;
  return new;
end $$;
revoke all on function public.keep_newer_lineup() from public, anon, authenticated;
create or replace trigger user_data_keep_lineup before update of lineup_game on public.user_data
  for each row execute function public.keep_newer_lineup();
commit;
