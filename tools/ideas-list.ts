/** The owner runs this on the server. No web listing and no interpreter or
 * renderer for a player's message. Keep the cursor locally for the next run. */
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { ideaKinds, type IdeaKind } from '../src/ideas/feature';

type Row = { id: string; kind: IdeaKind; message: string };
const titles = { piece: 'Pieces', king: 'Kings', card: 'Cards', rule: 'Rules', feedback: 'Ideas & feedback' };

function quote(text: string): string {
  // One quoted line. Escape terminal controls, bidi overrides and markup.
  return JSON.stringify(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>&`]/gu,
    char => `\\u{${char.codePointAt(0)!.toString(16)}}`);
}

export async function listIdeas(pool: Pick<pg.Pool, 'query'>, args: string[]): Promise<string> {
  if (args.length && (args.length !== 2 || args[0] !== '--after' || !/^\d{1,19}$/.test(args[1]))) throw Error('Invalid cursor');
  const { rows } = await pool.query<Row>(`select id, kind, message from kingdown_jobs.player_ideas
    where id > $1 and received_at > now() - interval '720 hours' order by id limit 100`, [args[1] ?? '0']);
  if (!rows.length) return 'No new ideas.';
  const lines: string[] = [];
  for (const kind of ideaKinds) {
    const group = rows.filter(row => row.kind === kind);
    if (group.length) lines.push(titles[kind], ...group.map(row => `  #${row.id}  ${quote(row.message)}`), '');
  }
  return [...lines, `Next read with --after ${rows.at(-1)!.id}`].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const connectionString = process.env.PLUGIN_DATABASE_URL;
  const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
  try {
    if (!connectionString) throw Error();
    process.stdout.write(await listIdeas(pool, process.argv.slice(2)) + '\n');
  } catch {
    console.error('Could not read ideas. Use the owner connection and ideas:list [--after <number>].');
    process.exitCode = 1;
  } finally { await pool.end(); }
}
