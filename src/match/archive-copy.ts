/** Add the records introduced by 0037 to a verified, private account data request.
 * Internal use only. Never attach this reader to a game, profile or history route.
 * The caller supplies the confirmed account, a protected local sink and a cancellation signal. */
import { z } from 'zod';
import type { QueryResult } from 'pg';
import { setArchiveOwner } from './archive-visibility';
import { readEnvelope } from './archive-validate';
import type { ArchiveResult, ArchiveSource, SoloRecord } from './archive-format';
import type { PostgresMatchStore } from './store';
import type { Game } from '../game';

type GameCopy = {
  kind:'device';
  match:SoloRecord;
  acceptedAt:string;
  receivedAt:string;
  mode:string;
  result:ArchiveResult;
  captures:number;
  usedCards:string[];
  rules:Game['rules'];
  frames:string[];
};
export type ArchiveCopy = GameCopy | {kind:'hidden';source:ArchiveSource;id:string};
type Row = Omit<GameCopy,'kind'|'match'> & {id:string;input:unknown};

/** One snapshot covers games and preferences. Send a small batch at a time.
 * A failed or cancelled copy is incomplete. Its caller must discard the partial output. */
export async function copyMatchData(store:PostgresMatchStore, confirmedOwner:string,
  write:(line:ArchiveCopy)=>Promise<void>, signal:AbortSignal) {
  const owner=z.uuid().parse(confirmedOwner).toLowerCase();
  signal.throwIfAborted();
  return store.transaction(async db => {
    await db.query('set transaction isolation level repeatable read, read only');
    await setArchiveOwner(db,owner);
    let games=0, preferences=0, after:string|null=null;
    for (;;) {
      signal.throwIfAborted();
      const page:QueryResult<Row> = await db.query<Row>(`select match_id as id,input,mode,result,captures,cards as "usedCards",rules,frames,
        to_char(finished_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "acceptedAt",
        to_char(received_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "receivedAt"
        from public.solo_match_archive where owner_id=$1 and ($2::uuid is null or match_id>$2)
        order by match_id limit 4`,[owner,after]);
      if (!page.rows.length) break;
      for (const {id,input,...row} of page.rows) {
        signal.throwIfAborted();
        const match=readEnvelope(input) as SoloRecord;
        if (match.id!==id || row.frames.length!==match.moves.length+1 || row.frames.at(-1)!==match.finalFen) {
          throw new Error('The account copy needs a replay review.');
        }
        await write({kind:'device',match,...row});
        games++;
        after=id;
      }
    }
    for (const source of ['device','online'] as const) {
      after=null;
      for (;;) {
        signal.throwIfAborted();
        const page:QueryResult<{id:string}> = await db.query<{id:string}>(`select match_id as id from public.match_archive_hidden
          where owner_id=$1 and source=$2 and ($3::uuid is null or match_id>$3)
          order by match_id limit 100`, [owner,source,after]);
        if (!page.rows.length) break;
        for (const {id} of page.rows) {
          signal.throwIfAborted();
          await write({kind:'hidden',source,id});
          preferences++;
          after=id;
        }
      }
    }
    signal.throwIfAborted();
    return {games,preferences};
  });
}
