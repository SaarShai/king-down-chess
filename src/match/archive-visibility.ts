import type { PoolClient } from 'pg';
import { MatchServiceError } from './store';

/** pg_get_expr on the supported release. A changed rule needs an explicit review before use. */
export const archiveOwnerExpression = `$owner$(owner_id = (NULLIF(current_setting('kingdown.archive_owner'::text, true), ''::text))::uuid)$owner$`;

/** Limit the policy to the current transaction, including on the older history route. */
export async function setArchiveOwner(client: PoolClient, actor: string) {
  const result = await client.query(`select set_config('kingdown.archive_owner',$1,true),
    to_regclass('public.match_archive_hidden') is not null as installed,
    case when to_regclass('public.match_archive_hidden') is null then
      to_regclass('public.solo_match_archive') is null and to_regclass('public.match_archive_limits') is null
    -- A role above row security, as the owner of a test database, sees every choice.
    else (select rolsuper or rolbypassrls from pg_roles where rolname=current_user) or exists(select from pg_policy p join pg_class t on t.oid=p.polrelid
      where t.oid=to_regclass('public.match_archive_hidden') and t.relrowsecurity
        and p.polname='private_archive' and p.polpermissive and p.polcmd='*'
        and p.polroles=array[current_user::regrole::oid] and pg_get_expr(p.polqual,p.polrelid)=${archiveOwnerExpression}
        and not exists(select from pg_policy extra where extra.polrelid=t.oid and extra.polname<>p.polname))
    end as safe`,[actor]);
  // A missing policy silently hides every preference. Never interpret that as an empty list.
  if (result?.rows[0]?.safe === false) throw new MatchServiceError('UNAVAILABLE',503,'History is temporarily unavailable.');
  return result?.rows[0]?.installed === true;
}

// A null result is never a loss. The server gives both seats one match finish time.
export const completedMatch = "g.status='finished' and g.result in ('white','black','draw')";

/** Only history and replay reads apply this predicate. Results and awards always use all games. */
export function visibleMatch(column: 's.match_id' | 'p.game_id' | 'me.game_id') {
  const source = column === 's.match_id' ? 'device' : 'online';
  return `not exists (select 1 from public.match_archive_hidden h
    where h.owner_id=$1 and h.source='${source}' and h.match_id=${column})`;
}
