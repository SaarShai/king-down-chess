/** Personal records. The caller supplies the verified account, never a request field. */
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { MatchServiceError, type PostgresMatchStore } from './store';
import { readEnvelope, readSolo, verifySolo } from './archive-validate';
import { completedMatch, setArchiveOwner, visibleMatch } from './archive-visibility';
import type { ArchiveKey, ArchivePage, ArchiveReplay, ArchiveSource, ArchiveSummary, ArchiveTotals, Receipt } from './archive-format';

const pageSize = 20;
const source = z.enum(['device','online']);
const key = z.strictObject({ source, id: z.uuid() });
const query = z.strictObject({ source, before: z.string().max(72).optional() });
function bad(): never { throw new MatchServiceError('INVALID_INPUT', 400, 'Invalid archive request.'); }
function missing(): never { throw new MatchServiceError('NOT_FOUND', 404, 'Match not found.'); }
function unavailable(): never { throw new MatchServiceError('MATCH_INCOMPATIBLE', 409, 'This replay is incomplete.'); }
function cursor(before: string | undefined) {
  if (before === undefined) return [];
  const [at, id, ...rest] = before.split('|');
  if (rest.length || !z.iso.datetime({ precision: 6 }).safeParse(at).success || !z.uuid().safeParse(id).success) bad();
  return [at, id];
}

// Read both original and claimed seats. No join to names or profiles.
const device = {
  at: 's.finished_at', id: 's.match_id' as const,
  facts: "'solo'::text as kind,s.level,s.result,s.rival",
  summary: 's.seat,s.reason,s.actions',
  from: 'public.solo_match_archive s where s.owner_id=$1',
};
const online = {
  at: 'g.finished_at', id: 'p.game_id' as const,
  facts: `g.kind,case when g.kind='solo' then g.level end as level,
    case when g.result='draw' then 'drawn' when (g.result='white')=(p.seat=0) then 'won' else 'lost' end as result,
    g.rules->'kings'->(1-p.seat)->>'king' as rival`,
  summary: 'p.seat,g.end_reason as reason,cardinality(g.moves) as actions',
  from: `public.game_players p join public.games g on g.id=p.game_id
    where p.user_id=$1 and ${completedMatch}`,
};
function visibleHistory(source: ArchiveSource, purpose: 'history' | 'replay') {
  const q = source === 'device' ? device : online;
  const filter = ` and ${q.at} is not null and ${visibleMatch(q.id)}`;
  const extra = source === 'device' ? ",s.input->'moves' as moves,s.frames,s.rules,s.input->'playedMs' as \"playedMs\" " : ',g.moves,g.state,g.rules';
  return { ...q, sql: `select '${source}'::text as source,${q.id} as id,
    to_char(${q.at} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as finished,
    ${q.facts},${q.summary}${purpose === 'replay' ? extra : ''} from ${q.from}${filter}` };
}

interface Detail extends ArchiveSummary {
  rules: ArchiveReplay['rules'];
  moves: string[];
  frames?: string[];
  state?: string;
}

/** Use the stored execution of an online match. Command IDs, internal state and identity stay here. */
export function unpackReplay(row: Detail): ArchiveReplay {
  const { state, frames: local, ...summary } = row;
  if (!row.rules || !Array.isArray(row.moves) || row.moves.length !== row.actions) unavailable();
  let frames = local;
  if (row.source === 'online') {
    try {
      const saved = JSON.parse(state!);
      if (saved.schema !== 'kingdown-local-match/1' || !Array.isArray(saved.commands)) unavailable();
      frames = [saved.initialFen, ...saved.commands.map((c: { lan: string; fen: string }, i: number) =>
        c.lan === row.moves[i] ? c.fen : unavailable())];
    } catch { unavailable(); }
  }
  if (!Array.isArray(frames) || frames.length !== row.actions + 1 || frames.some(f => typeof f !== 'string' || !f)) unavailable();
  return { ...summary, format: 1, frames };
}

export class MatchArchive {
  constructor(private readonly store: PostgresMatchStore) {}

  // The policy sees this ID only until COMMIT or ROLLBACK. Never leave an owner on a pooled connection.
  private run<T>(actor: string, write: boolean, task: (client: PoolClient) => Promise<T>) {
    return this.store.transaction(async client => {
      await setArchiveOwner(client, actor);
      if (write) await this.store.lockAccounts(client, [actor]);
      return task(client);
    }).catch((error:unknown) => {
      // Account deletion may commit after the request verified its session.
      // Do not ask a stale device to retry an insert for a missing owner.
      const failure = error as { code?:string; constraint?:string } | null;
      if (failure?.code === '23503' && failure.constraint === 'match_archive_hidden_online_id_fkey') missing();
      if (failure?.code === '23503' && ['solo_match_archive_owner_id_fkey','match_archive_hidden_owner_id_fkey',
        'match_archive_limits_owner_id_fkey'].includes(failure.constraint ?? '')) {
        throw new MatchServiceError('FORBIDDEN',403,'This account is no longer available.');
      }
      throw error;
    });
  }

  /** Bound work across instances. An oversized request must not consume the next smaller one's budget. */
  async admit(actor: string, purpose: 'upload' | 'hide', actions = 0) {
    const fresh = "t.started_at > statement_timestamp() - interval '1 minute'";
    const allowed = await this.run(actor,false,async client => (await client.query(`
      insert into public.match_archive_limits as t(owner_id,purpose,actions) values($1,$2,$3)
      on conflict(owner_id,purpose) do update set
        requests=case when ${fresh} then t.requests+1 else 1 end,
        actions=case when ${fresh} then t.actions+excluded.actions else excluded.actions end,
        started_at=case when ${fresh} then t.started_at else statement_timestamp() end
      where not (${fresh}) or (t.requests<60 and t.actions+excluded.actions<=20000)
      returning requests`,[actor,purpose,actions])).rowCount);
    if (!allowed) throw new MatchServiceError('RATE_LIMITED',429,'Wait one minute before changing more matches.');
  }

  async save(actor: string, raw: unknown): Promise<Receipt> {
    const envelope = readEnvelope(raw);
    const { id, finishedMs, seat, level, ending, moves } = envelope;
    const previous = async (client: PoolClient): Promise<Receipt | undefined> => {
      // A visibility choice can arrive before an offline result. It is never proof of storage.
      const row = (await client.query(`select (input-'finishedMs'-'playedMs')=($3::jsonb-'finishedMs'-'playedMs') as same
        from public.solo_match_archive where owner_id=$1 and match_id=$2`, [actor, id, envelope])).rows[0];
      if (row?.same === false) throw new MatchServiceError('COMMAND_CONFLICT', 409, 'This match already has a different replay.');
      if (row?.same === true) return { id, status: 'stored' };
    };
    // Reopening the same finish can change local clocks. Keep the first time and duration.
    const receipt = await this.run(actor, false, previous);
    if (receipt) return receipt;
    const record = readSolo(envelope);
    const replay = await verifySolo(record);
    return this.run(actor, true, async client => {
      const raced = await previous(client);
      if (raced) return raced;
      await client.query(`insert into public.solo_match_archive
          (owner_id,match_id,finished_at,seat,level,mode,result,reason,actions,captures,cards,input,rules,frames)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [actor, id, new Date(Math.min(finishedMs,Date.now())), seat, level, replay.mode, replay.result, ending,
            moves.length, replay.captures, replay.cards, record, replay.rules, replay.frames]);
      return { id, status: 'stored' };
    });
  }

  async page(actor: string, raw: unknown): Promise<ArchivePage> {
    const parsed = query.safeParse(raw);
    if (!parsed.success) bad();
    const { source, before } = parsed.data, values = cursor(before);
    const { sql, at, id } = visibleHistory(source, 'history');
    const after = values.length ? ` and (${at},${id}) < ($2::timestamptz,$3::uuid)` : '';
    return this.run(actor, false, async client => {
      const { rows } = await client.query<ArchiveSummary>(
        sql + after + ` order by ${at} desc,${id} desc limit ${pageSize + 1}`, [actor, ...values]);
      const last = rows[pageSize - 1];
      return { games: rows.slice(0, pageSize), next: rows.length > pageSize ? last.finished + '|' + last.id : null };
    });
  }

  // Separate the Bot levels, device results and verified human games. Never add browser counters.
  async totals(actor: string, raw: unknown): Promise<ArchiveTotals[]> {
    const parsed = query.omit({ before: true }).safeParse(raw);
    if (!parsed.success) bad();
    // The lifetime query never joins history preferences or loads moves, dates or frames.
    const { facts, from } = parsed.data.source === 'device' ? device : online;
    return this.run(actor, false, async client => (await client.query<ArchiveTotals>(`
      select kind,level,rival,count(*) filter (where result='won')::int as won,
        count(*) filter (where result='lost')::int as lost,count(*) filter (where result='drawn')::int as drawn
      from (select ${facts} from ${from}) as results group by kind,level,rival order by kind,level,rival`, [actor])).rows);
  }

  async get(actor: string, raw: ArchiveKey): Promise<ArchiveReplay> {
    const parsed = key.safeParse(raw);
    if (!parsed.success) bad();
    const q = visibleHistory(parsed.data.source, 'replay');
    const row = await this.run(actor, false, async client =>
      (await client.query<Detail>(q.sql + ` and ${q.id}=$2`, [actor, parsed.data.id])).rows[0]);
    return row ? unpackReplay(row) : missing();
  }

  /** Hide only from this player's history. No write to the game, result, awards or other seat. */
  async hide(actor: string, raw: ArchiveKey): Promise<Receipt> {
    const parsed = key.safeParse(raw);
    if (!parsed.success) bad();
    const { id, source } = parsed.data;
    return this.run(actor, true, async client => {
      // Device IDs are private to their owner and can still be waiting to upload.
      // A shared match requires a finished seat. Do not reveal whether other games exist.
      if (source === 'online') {
        const seat = (await client.query(`select g.status,g.result from public.game_players p join public.games g on g.id=p.game_id
          where p.user_id=$1 and p.game_id=$2`, [actor,id])).rows[0];
        if (!seat || seat.status === 'aborted') missing();
        if (seat.status !== 'finished' || !seat.result) throw new MatchServiceError('COMMAND_CONFLICT',409,'The match has not finished.');
      }
      await client.query(`insert into public.match_archive_hidden(owner_id,source,match_id)
        values ($1,$2,$3) on conflict do nothing`, [actor, source, id]);
      return { id, status: 'hidden' };
    });
  }
}
