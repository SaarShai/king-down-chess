import { z } from 'zod';
import { MatchArchive } from '../match/archive';
import { crownRecord, lifetimeRecord, type ArchiveStats } from '../match/archive-format';
import { MatchServiceError, type PostgresMatchStore } from '../match/store';
import { parse } from '../match/service';

export const ARCHIVE_UPLOAD = 'POST /api/me/archive';
export const ARCHIVE_OPERATIONS = [
  ARCHIVE_UPLOAD, 'GET /api/me/archive', 'GET /api/me/archive/totals',
  'GET /api/me/archive/:id', 'POST /api/me/archive/:id/hide',
] as const;
export const ARCHIVE_BODY = 512 * 1024;
const ownerSchema = z.strictObject({ owner: z.uuid() });
const submitArchive = z.strictObject({ owner: z.uuid(), match: z.unknown() });
const archiveSource = z.strictObject({ source: z.enum(['device', 'online']) });
type Route = (actor: string, id: string, body: unknown, query: URLSearchParams) => Promise<unknown>;

export function archiveRoutes(store: PostgresMatchStore, queryInput: (q: URLSearchParams) => Record<string, string>) {
 const archive = new MatchArchive(store);
 return {
  // These operations require a signed-in account. The old record reply stays unchanged.
  'GET /api/me/archive': (actor, _, __, q) => archive.page(actor, queryInput(q)),
  'GET /api/me/archive/totals': async (actor, _, __, q): Promise<ArchiveStats> => {
   const { source } = parse(archiveSource,queryInput(q));
   const groups = await archive.totals(actor, { source });
   const people = source === 'online' ? groups.filter(g => g.kind === 'friend' || g.kind === 'random') : [];
   return { source, crowns:crownRecord(source,groups), lifetime:lifetimeRecord(groups), againstPeople:lifetimeRecord(people), groups };
  },
  'GET /api/me/archive/:id': (actor, id, _, q) => archive.get(actor, { id, ...parse(archiveSource, queryInput(q)) }),
  [ARCHIVE_UPLOAD]: async (actor, _, body) => {
   const { owner, match } = parse(submitArchive, body);
   // An offline queue may outlive sign-in. Its owner is only an assertion, never authority.
   if (actor !== owner) throw new MatchServiceError('FORBIDDEN', 403, 'This match belongs to another account.');
   const moves = (match as {moves?:unknown} | null)?.moves;
   await archive.admit(actor,'upload',Array.isArray(moves) && moves.length <= 20000 ? moves.length : 0);
   return archive.save(actor, match);
  },
  'POST /api/me/archive/:id/hide': async (actor, id, body, q) => {
   if (parse(ownerSchema, body).owner !== actor) throw new MatchServiceError('FORBIDDEN', 403, 'The account changed.');
   const input = parse(archiveSource, queryInput(q));
   await archive.admit(actor,'hide');
   return archive.hide(actor, { id, ...input });
  },
 } satisfies Record<typeof ARCHIVE_OPERATIONS[number], Route>;
}
