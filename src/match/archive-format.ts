/** The account owns a private copy. A device game never enters online matchmaking or ratings. */
import type { Game } from '../game';
import type { CardName, KingChoice, KingName, Rules } from '../rules/rules';
import type { PowerReading, PromotionReading } from '../rules/readings';
import type { Color, Status } from '../rules/engine';
import type { EndReason } from './protocol';

export type ArchiveSource = 'device' | 'online';
export type ArchiveKey = { source: ArchiveSource; id: string };
export type ArchiveEnd = Exclude<Status, 'playing'> | 'resigned' | 'timeout' | 'surrender';
export type ArchiveResult = 'won' | 'lost' | 'drawn';
/** The rules a match began with, by name (rules/readings.ts). A device never sends the rules themselves. */
export interface RulesNames {
  /** Null: no powers and no cards. */
  reading: PowerReading | null;
  promotion: PromotionReading;
}
/** Version 1 is from before a match named its rules: the launch powers and the old promotion. */
export interface SoloRecord extends Partial<RulesNames> {
  version: 1 | 2;
  /** The edition that dealt the match (rules/editions.ts), for counts later. A replay goes by the names. Missing: a save from before the numbers. */
  edition?: number;
  id: string;
  finishedMs: number;
  /** Active play only. An older save can have no clock. */
  playedMs?: number;
  seat: Color;
  level: 'beginner' | 'casual' | 'club';
  rows: [string, string];
  kings: [KingChoice | null, KingChoice | null];
  hand: CardName[];
  moves: string[];
  finalFen: string;
  ending: ArchiveEnd;
}
export interface ArchiveSummary extends ArchiveKey {
  finished: string;
  kind: 'solo' | 'friend' | 'random';
  seat: Color;
  result: ArchiveResult;
  reason: ArchiveEnd | EndReason;
  level: string | null;
  /** The opposing king when powers are in play. A plain match has no crown target. */
  rival: KingName | null;
  actions: number;
}
export type Receipt = { id: string; status: 'stored' | 'hidden' };
export type ArchivePage = { games: ArchiveSummary[]; next: string | null };
export type ArchiveTotals = Pick<ArchiveSummary,'kind' | 'level' | 'rival'> & { won: number; lost: number; drawn: number };

/** Use the full totals for one source, never a page of visible games or an average of percentages. */
export function lifetimeRecord(rows: readonly ArchiveTotals[]) {
  let won = 0, lost = 0, drawn = 0;
  for (const row of rows) {
    won += row.won;
    lost += row.lost;
    drawn += row.drawn;
  }
  const played = won + lost + drawn;
  return { played, won, lost, drawn, winRate: played ? won / played : null };
}
export type CrownRecord = { king: KingName; ghosts: number };
/** Each complete win with powers adds one crown or one repeat. Only the full device game
 * enforces the local challenge rules. Never award a crown from a human opponent or a rating. */
export function crownRecord(source: ArchiveSource, groups: readonly ArchiveTotals[]): CrownRecord[] {
  if (source !== 'device') return [];
  const wins = new Map<KingName,number>();
  for (const {kind,rival,won} of groups) {
    if (kind === 'solo' && rival && won>0) wins.set(rival,(wins.get(rival)??0)+won);
  }
  return Array.from(wins,([king,count]) => ({king,ghosts:count-1})).sort((a,b)=>a.king.localeCompare(b.king));
}

export type ArchiveStats = {
  crowns: CrownRecord[];
  source: ArchiveSource;
  lifetime: ReturnType<typeof lifetimeRecord>;
  againstPeople: ReturnType<typeof lifetimeRecord>;
  groups: ArchiveTotals[];
};
/** Frames include the opening board. Old games can play even after a change to the rules. */
export interface ArchiveReplay extends ArchiveSummary {
  format: 1;
  playedMs?: number | null;
  rules: Partial<Rules>;
  moves: string[];
  frames: string[];
}

// The rules allow distinct moves with the same notation. Use the transcript's one-based #k suffix.
export function moveNames(game: Pick<Game, 'context' | 'pos' | 'legal'>): string[] {
  const names = game.legal.map(move => game.context.toLan(game.pos, move));
  if (new Set(names).size === names.length) return names;
  const totals = new Map<string, number>(), seen = new Map<string, number>();
  for (const name of names) totals.set(name, (totals.get(name) ?? 0) + 1);
  return names.map(name => {
    if (totals.get(name) === 1) return name;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return name + '#' + n;
  });
}
