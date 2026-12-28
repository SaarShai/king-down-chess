-- Private inbox. Only the owner can read. The web role can submit and expire.
begin;
create table if not exists kingdown_jobs.player_ideas (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  kind text not null check (kind in ('piece', 'king', 'card', 'rule', 'feedback')),
  message text not null check (length(message) between 1 and 500 and message ~ '[^[:space:]]'),
  device_day bytea not null,
  receipt bytea not null unique
);
create index if not exists player_ideas_received on kingdown_jobs.player_ideas(received_at);
alter table kingdown_jobs.player_ideas enable row level security;
revoke all on kingdown_jobs.player_ideas from public, anon, authenticated;
revoke all on sequence kingdown_jobs.player_ideas_id_seq from public, anon, authenticated;

-- Serialize this small inbox across server instances. Count only accepted ideas,
-- and acknowledge an identical retry even at the cap or after midnight.
create or replace function kingdown_jobs.accept_idea(topic text, body text, device uuid, ticket uuid)
returns text language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  today timestamptz := date_trunc('day', now());
  bucket bytea := sha256(convert_to(device::text || today::date::text, 'UTF8'));
  token bytea := sha256(uuid_send(device) || uuid_send(ticket));
  previous kingdown_jobs.player_ideas%rowtype;
begin
  perform pg_advisory_xact_lock(400040, 1);
  select * into previous from kingdown_jobs.player_ideas where receipt = token;
  if found then
    if previous.kind = topic and previous.message = body then return 'saved'; end if;
    return 'conflict';
  end if;
  if (select count(*) >= 500 or count(*) filter (where device_day = bucket) >= 3
      from kingdown_jobs.player_ideas where received_at >= today) then
    return 'limited';
  end if;
  insert into kingdown_jobs.player_ideas(kind, message, device_day, receipt)
    values (topic, body, bucket, token);
  return 'saved';
end $$;

create or replace function kingdown_jobs.expire_ideas() returns void
language sql security definer set search_path = '' as $$
  delete from kingdown_jobs.player_ideas where received_at <= now() - interval '720 hours'
$$;
revoke all on function kingdown_jobs.accept_idea(text,text,uuid,uuid), kingdown_jobs.expire_ideas()
  from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'kingdown_plugin_runtime') then
    grant execute on function kingdown_jobs.accept_idea(text,text,uuid,uuid), kingdown_jobs.expire_ideas()
      to kingdown_plugin_runtime;
  end if;
end $$;
commit;
