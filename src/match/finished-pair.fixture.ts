/** Older finished games for disposable database tests that exercise a later contact action.
 * The eligibility tests also play through a real join and finish in the service. */
import type { Pool } from 'pg';

export async function finishedPair(db: Pool, actor: string, ...others: string[]) {
 await db.query(`with pairs as (select gen_random_uuid() as id, opponent from unnest($2::uuid[]) opponent),
 games as (insert into public.games(id,kind,speed,category,colour_rule,engine_fingerprint,setup,rules,status,turn,
  revision,state,snapshot,created_by,started_at,finished_at,updated_at,end_reason,result)
  select id,'random','daily','daily/no-powers/no-cards','white','fixture','{}','{"kings":[null,null],"hands":[[],[]],"classicChess":false}','finished',0,2,'{}','{}',$1,
   now()-interval '2 days',now()-interval '1 day',now()-interval '1 day','agreement','draw' from pairs returning id),
 seats as (insert into public.game_players(game_id,seat,user_id,action,active,turns_played)
  select id,0,$1::uuid,'done',false,1 from games union all select id,1,opponent,'done',false,1 from pairs)
 insert into public.game_commands(game_id,seq,seat,actor_id,kind,payload,turn_after,status_after,received_at)
 select id,1,1,opponent,'join','{}',0,'playing',now()-interval '2 days' from pairs`, [actor, others]);
}
