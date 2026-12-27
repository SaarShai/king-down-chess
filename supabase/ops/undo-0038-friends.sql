-- Undo of 0038_friends.sql. Put the older server back first: it works with 0038, so most ways back need no undo.
-- Keep mutual follows and unanswered requests. A refusal must never turn into a fresh request on reapplication.
-- Run each marked phase as a separate query. Safe to run again.
begin;
set local lock_timeout = '5s';
delete from public.relations r where r.kind='follow'
 and exists(select from public.relations d where d.user_id=r.other_id and d.other_id=r.user_id and d.kind='decline')
 and not exists(select from public.relations f where f.user_id=r.other_id and f.other_id=r.user_id and f.kind='follow');
delete from public.relations where kind in ('decline','withdrawn');
alter table public.relations drop column if exists request_id, drop column if exists handle_at_refusal;
alter table public.relations drop constraint if exists relations_kind_check;
alter table public.relations add constraint relations_kind_check check (kind in ('follow','block')) not valid;
drop table if exists public.friend_tries;
commit;

-- migrate:next
alter table public.relations validate constraint relations_kind_check;
