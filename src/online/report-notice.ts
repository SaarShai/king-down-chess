/** One email to the owner when a player's report waits. The owner reads the report in the list (supabase/ops/reports,
 *  tools/mod.ts), not in the email: it holds a number of reports and no name, words or address of a player.
 *  The reports are marked after the send, so a crash can send twice but never not at all; the key drops the second copy. */
import type { Pool } from 'pg';
import { diagnostic } from '../plugin/diagnostics';
import { Budget, STEP_MS } from './budget';
import type { Mail, Sender } from './mail';

/** The bound of one send, in case the sender has none. */
const SEND_MS = 10_000;
/** The email names this many reports. The list has them all. */
const NAMED = 20;
export interface Waiting { number: string; /** child safety or illegal content */ urgent: boolean }

export function reportMail(to: string, waiting: Waiting[]): Mail {
 const count = waiting.length, urgent = waiting.filter(report => report.urgent), first = [...urgent, ...waiting.filter(report => !report.urgent)];
 const reports = (n: number) => n === 1 ? 'One report' : `${n} reports`, more = count - NAMED;
 return { to, key: `kingdown-report-${count}-${waiting.at(-1)!.number}`,
  subject: `King Down: ${count === 1 ? 'a player report waits' : `${count} player reports wait`}${urgent.length ? ', child safety first' : ''}`,
  text: `${reports(count)} from players ${count === 1 ? 'has' : 'have'} not been read.\n${urgent.length ? `${reports(urgent.length)} about child safety or illegal content ${urgent.length === 1 ? 'comes' : 'come'} first. An intimate image must be gone within 48 hours of its report.\n` : ''}
Open the list: supabase/ops/reports/1-list.sql.
Report ${count === 1 ? 'number' : 'numbers'}: ${first.slice(0, NAMED).map(report => report.number).join(', ')}${more > 0 ? ` and ${more} more` : ''}.\n` };
}

/** `to`: the address that the owner chose for these emails (KINGDOWN_REPORTS_TO). Without it, or without mail settings, nothing goes and each report waits. */
export function createReportNotice({ pool, to, send }: { pool: () => Pool; to?: string; send?: Sender }): (deadline: number) => Promise<{ told: number }> {
 return async deadline => {
  const budget = new Budget(deadline);
  if (!to || !send || !budget.fits(2 * STEP_MS + SEND_MS)) return { told: 0 };
  const db = budget.pool(pool());
  let waiting: Waiting[];
  try { waiting = (await db.query('select number::text, urgent from kingdown_jobs.untold_reports()')).rows; }
  catch (error) { if ((error as { code?: string }).code === '42883') return { told: 0 }; throw error; } // migration 0033 is not there
  if (!waiting.length) return { told: 0 };
  try { await send(reportMail(to, waiting), AbortSignal.timeout(SEND_MS)); }
  catch (error) { console.error('King Down report notice failed', diagnostic(error)); return { told: 0 }; } // the next run tries again
  await db.query('select kingdown_jobs.reports_told($1::bigint[])', [waiting.map(report => report.number)]);
  return { told: waiting.length };
 };
}
