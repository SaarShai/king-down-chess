/** Server-only daily counts of the invite loop (migration 0027; docs/specs/guest-friend-links). A count holds an event, a
 * source and a short detail: no account, game, seat, key or address. The count beacon (POST /api/f) and the game
 * service write through one writer. It writes only when guest_access.counts_enabled is true, and it never fails a caller. */
import { waitUntil } from '@vercel/functions';
import type { IncomingMessage } from 'node:http';
import type { Pool } from 'pg';
import { z } from 'zod';
import { FUNNEL_EVENTS, FUNNEL_SOURCES, type FunnelEvent, type FunnelSource } from '../match/protocol';

/** `cap`: the most writes in the hour that this call may join (the browser beacon gets half the budget). */
export type FunnelWriter = (event: FunnelEvent, source: FunnelSource, detail?: string, cap?: number) => Promise<void>;
export function scheduleCount(writer: FunnelWriter, ...args: Parameters<FunnelWriter>): void {
 waitUntil(Promise.resolve().then(() => writer(...args)).catch(() => { console.warn('Invite count unavailable'); }));
}
export const MAX_FUNNEL_BODY = 256;
const DETAIL = /^[a-z0-9-]{0,16}$/;
/** The browser sends only `land` from the friend landing, with no detail (spec, Counts): at most one row a day. */
const beaconSchema = z.strictObject({ e: z.literal('land'), s: z.literal('friend'), d: z.literal('').optional() });
/** The hourly write budget, and the part of it that the browser beacon may use. */
export const FUNNEL_BUDGET = 20_000, BEACON_BUDGET = 10_000;

/** No IP keys. The fixed window applies to the whole function instance. */
export function funnelAdmission(limit = 300): () => boolean {
 let start = 0, count = 0;
 return () => {
  const now = Date.now();
  if (now - start >= 60_000) { start = now; count = 0; }
  return count++ < limit;
 };
}

/** The checked beacon, or undefined: any other shape, event or size is dropped. */
export async function readFunnelBeacon(req: IncomingMessage): Promise<{ e: 'land'; s: 'friend'; d: '' } | undefined> {
 if (Number(req.headers['content-length']) > MAX_FUNNEL_BODY) return;
 let bytes = 0;
 const chunks: Buffer[] = [];
 for await (const chunk of req.iterator({ destroyOnReturn: false })) {
  if ((bytes += chunk.length) > MAX_FUNNEL_BODY) return;
  chunks.push(Buffer.from(chunk));
 }
 let value: unknown;
 try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return; }
 const parsed = beaconSchema.safeParse(value);
 return parsed.success ? { e: 'land', s: 'friend', d: '' } : undefined;
}

/** One statement: the switch, the hourly budget (20,000 writes) and the day's upsert. At most 2 writes in flight; a busy pool skips the count. */
export function createFunnelWriter(pool: Pool): FunnelWriter {
 let active = 0;
 return async (event, source, detail = '', cap = FUNNEL_BUDGET) => {
  if (!(FUNNEL_EVENTS as readonly string[]).includes(event) || !(FUNNEL_SOURCES as readonly string[]).includes(source) || !DETAIL.test(detail)) return;
  if (active >= 2 || pool.idleCount <= pool.waitingCount && pool.totalCount >= (pool.options.max ?? 10)) return;
  active++;
  let client;
  try {
   client = await pool.connect();
   if (!(await client.query('select from public.guest_access where singleton and counts_enabled')).rowCount) return;
   await client.query('begin');
   await client.query("set local statement_timeout = 500; set local lock_timeout = 500; set local timezone = 'UTC'");
   await client.query(`with enabled as (select from public.guest_access where singleton and counts_enabled),
    budget as (
     insert into public.funnel_budget(singleton,hour,count) select true,date_trunc('hour',now()),1 where exists(select from enabled)
     on conflict(singleton) do update set hour=excluded.hour,
      count=case when funnel_budget.hour<excluded.hour then 1 else funnel_budget.count+1 end
     where funnel_budget.hour<excluded.hour or funnel_budget.count<least($4::int,${FUNNEL_BUDGET})
     returning 1
    ) insert into public.funnel_counts(day,event,source,detail) select (now() at time zone 'UTC')::date,$1,$2,$3 where exists(select from budget)
    on conflict(day,event,source,detail) do update set count=funnel_counts.count+1`, [event, source, detail, cap]);
   await client.query('commit');
  } catch {
   // A missing table (no 0027 or 0028), a timeout or a full budget: no count, and the caller's reply stays the same.
   if (client) try { await client.query('rollback'); } catch { client.release(true); client = undefined; }
  } finally { client?.release(); active--; }
 };
}
