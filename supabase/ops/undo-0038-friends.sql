-- Undo of 0038_friends.sql. Put the older server back first: it works with 0038, so most ways back need no undo.
-- Friends and open requests stay. Each "Not now" and each withdrawn request is lost, so a refused request can show again if 0038 comes back within 30 days.
-- Run each marked phase as a separate query. Safe to run again.
begin;
set local lock_timeout = '5s';
delete from public.relations where kind in ('decline','withdrawn');
alter table public.relations drop constraint if exists relations_kind_check;
alter table public.relations add constraint relations_kind_check check (kind in ('follow','block')) not valid;
drop table if exists public.friend_tries;
commit;

-- migrate:next
alter table public.relations validate constraint relations_kind_check;
