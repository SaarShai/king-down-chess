/**
 * Key integrity against the search: its incremental key after a move and after the undo, its own
 * legal generator at the root and after a move. Ported from the rule battery (rule-battery.ts
 * zobrist.after, zobrist.back, legal.search-generator, legal.probe-after).
 *
 * `initPosition` seeds the search key from `positionKey`, so these checks compare the incremental
 * update with a key from scratch. A field that `positionKey` leaves out by design is invisible here;
 * `invariants.ts` lists those fields as exclusions.
 */
import { diffText, moveSetDiff } from './oracles';
import type { Api, Move, Position } from './types';

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** probeApply(pos, m): `after` equals positionKey(makeMove(pos, m)) and `back` equals positionKey(pos). Null when both hold. */
export function probeKeys(api: Api, pos: Position, m: Move, after: Position, baseKey = api.positionKey(pos)): string | null {
  let probe: { after: number; back: number };
  try { probe = api.probeApply(pos, m); } catch (error) { return `probeApply throws: ${message(error)}`; }
  const want = api.positionKey(after);
  if (probe.after !== want) return `incremental key after the move ${probe.after} != positionKey ${want}`;
  if (probe.back !== baseKey) return `incremental key after the undo ${probe.back} != positionKey ${baseKey}`;
  return null;
}

/** searchLegal(pos) equals legalMoves(pos) as a multiset of move objects. */
export function searchLegalDiff(api: Api, pos: Position, legal: readonly Move[]): string | null {
  try { return diffText(moveSetDiff(legal, api.searchLegal(pos))); } catch (error) { return `searchLegal throws: ${message(error)}`; }
}

/** probeLegalAfter(pos, m) equals legalMoves(makeMove(pos, m)) as a multiset of move objects. */
export function probeAfterDiff(api: Api, pos: Position, m: Move, legalAfter: readonly Move[]): string | null {
  try { return diffText(moveSetDiff(legalAfter, api.probeLegalAfter(pos, m))); } catch (error) { return `probeLegalAfter throws: ${message(error)}`; }
}
