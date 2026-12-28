import type { Pool } from 'pg';
import { ARCHIVE_OPERATIONS } from './archive-routes';
import { archiveOwnerExpression } from '../match/archive-visibility';

/** Release decision. Keep the server closed until privacy, migration and rollback are approved. */
export const RECORD_MATCHES = false;

/** Only a restricted process may open recording, and only while nobody else can read the tables. A partial migration must not stop play.
 * This checks metadata. It reads no account and writes no rows. */
export async function recordingReady(pool: Pick<Pool,'query'>): Promise<boolean> {
  const result = await pool.query(`
    with required(name,columns,pk) as (values
      ('solo_match_archive',array['owner_id','match_id','finished_at','received_at','seat','level','mode','result',
        'reason','actions','captures','cards','rival','input','rules','frames'],array['owner_id','match_id']),
      ('match_archive_hidden',array['owner_id','match_id','source','online_id'],array['owner_id','source','match_id']),
      ('match_archive_limits',array['owner_id','purpose','requests','actions','started_at'],array['owner_id','purpose'])
    )
    select current_user='kingdown_plugin_runtime' and not r.rolsuper and not r.rolbypassrls
     and (select count(*)=3 from required q join pg_class c on c.relname=q.name and c.relnamespace='public'::regnamespace
       where c.relrowsecurity and c.relowner<>r.oid
       and q.columns <@ array(select a.attname::text from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)
       and exists(select from pg_constraint f where f.conrelid=c.oid and f.contype='f' and f.confdeltype='c'
           and f.conkey=array(select attnum from pg_attribute where attrelid=c.oid and attname='owner_id')
           and f.confrelid=(select t.oid from pg_class t join pg_namespace n on n.oid=t.relnamespace where n.nspname='auth' and t.relname='users') and f.convalidated)
       and exists(select from pg_constraint k where k.conrelid=c.oid and k.contype='p' and not k.condeferrable
           and q.pk=array(select a.attname::text from unnest(k.conkey) with ordinality t(num,i)
              join pg_attribute a on a.attrelid=c.oid and a.attnum=t.num order by t.i))
       and (q.name<>'match_archive_hidden' or exists(select from pg_constraint f
          join pg_attribute a on a.attrelid=c.oid and a.attname='online_id' and a.attgenerated='s'
          where f.conrelid=c.oid and f.contype='f' and f.confdeltype='c' and f.convalidated
            and f.conkey=array[a.attnum] and f.confrelid='public.games'::regclass))
       and exists(select from pg_policy p where p.polrelid=c.oid and p.polname='private_archive'
           and p.polcmd='*' and p.polpermissive and p.polroles=array[r.oid]
           and pg_get_expr(p.polqual,c.oid) = ${archiveOwnerExpression}
           and pg_get_expr(p.polwithcheck,c.oid)=pg_get_expr(p.polqual,c.oid))
       and not exists(select from pg_policy p where p.polrelid=c.oid and p.polname<>'private_archive')
       and has_table_privilege(c.oid,'SELECT') and not has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')
       and not exists(select from aclexplode(c.relacl) g where g.grantee not in (c.relowner,r.oid))
       and not exists(select from pg_attribute a, aclexplode(a.attacl) g where a.attrelid=c.oid and g.grantee not in (c.relowner,r.oid))
       and case when q.name='match_archive_limits' then
         has_column_privilege(c.oid,'owner_id','INSERT') and has_column_privilege(c.oid,'purpose','INSERT')
         and has_column_privilege(c.oid,'actions','INSERT') and has_column_privilege(c.oid,'actions','UPDATE')
         and has_column_privilege(c.oid,'started_at','UPDATE') and has_column_privilege(c.oid,'requests','UPDATE')
         and not has_column_privilege(c.oid,'owner_id','UPDATE') and not has_column_privilege(c.oid,'purpose','UPDATE')
       else has_table_privilege(c.oid,'INSERT') and not has_any_column_privilege(c.oid,'UPDATE') end)
      as ready from pg_roles r where r.rolname=current_user`);
  return result.rows[0]?.ready === true;
}

export async function recordingOperations(operations: ReadonlySet<string>, pool: Pick<Pool,'query'>,
  enabled: boolean = RECORD_MATCHES): Promise<ReadonlySet<string>> {
  // An inherited list of operations must not bypass an off switch or a failed check.
  const base = ARCHIVE_OPERATIONS.some(key => operations.has(key))
    ? new Set([...operations].filter(key => !ARCHIVE_OPERATIONS.some(route => key === route))) : operations;
  if (!enabled || !base.has('GET /api/me/settings')) return base;
  try {
    if (await recordingReady(pool)) return new Set([...base,...ARCHIVE_OPERATIONS]);
  } catch { /* A missing role, schema or grant leaves the feature closed. */ }
  console.warn('Match recording is off. Check the archive schema and permissions.');
  return base;
}
