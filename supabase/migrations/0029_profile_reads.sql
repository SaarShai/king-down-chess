-- Browser sessions can read their own profile. The game server has a separate runtime policy.
begin;
drop policy if exists "Signed-in players read profiles" on public.profiles;
drop policy if exists "Players read their own profile" on public.profiles;
create policy "Players read their own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
commit;
