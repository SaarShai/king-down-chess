import { gameTime, MATCHES_KEY } from '../../../account/local';
import { BADGES, earnedBadges, type Badge } from '../../../match/badges';
import type { HistoryEntry, PlayerRecord } from '../../../match/protocol';
import type { Game } from '../../../game';
import { KINGS, PLAIN_KINGS, typeOf, type Color, type KingName } from '../../../rules/engine';
import type { Save } from '../../../screen/save';

/** THE MATCHES THAT ARE OVER, on this device only: the shelf of past matches opens them again, and the numbers and the badges are counted from them.
 * A match is the same record as the saved match (screen/save.ts). Nothing here goes to an account; the matches that an account keeps are in account-shelf.ts. The oldest matches go first; the counts and the badges stay. */
export { MATCHES_KEY };
export const ROOM = 120;
export type End = 'won' | 'lost' | 'drawn';
export interface PastMatch { at: number; end: End; /** The King opposite. */ king: KingName; save: Save; /** The player took it from the shelf. Its counts and badges stay. */ hidden?: true }
export interface Kept {
  /** The newest one first. */
  matches: PastMatch[];
  /** How often the player moved each kind of piece, by its letter in the engine. */
  moves: Partial<Record<number, number>>;
  /** Your own Kings that have won. */
  own: KingName[];
  badges: Partial<Record<Badge, number>>;
  /** The badges that have been shown as new. */
  met: Badge[];
}
export const resultWords: Readonly<Record<End, { text: string; tone: `#${string}` }>> = { won: { text: 'You won', tone: '#16513b' }, lost: { text: 'You lost', tone: '#902e29' }, drawn: { text: 'Draw', tone: '#79442e' } };
/** "26 December", and the year when it is not this one. */
export const dayOf = (at: number, now = Date.now()) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...new Date(at).getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' } });
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
const ends: readonly unknown[] = ['won', 'lost', 'drawn'] satisfies End[];
const isMatch = (v: Partial<PastMatch> | null): v is PastMatch => !!v && count(v.at) > 0 && ends.includes(v.end) && Object.hasOwn(KINGS, v.king ?? '') && Array.isArray(v.save?.moves);
const table = (v: unknown): [string, unknown][] => v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : [];

export function keptMatches(store = local()): Kept {
  let data: Partial<Kept> = {};
  try { data = JSON.parse(store?.getItem(MATCHES_KEY) ?? 'null') ?? {}; } catch { /* Nothing is kept. */ }
  const list = <T>(v: T[] | undefined): T[] => Array.isArray(v) ? v : [];
  return {
    matches: list(data.matches).filter(isMatch),
    moves: Object.fromEntries(table(data.moves).map(([piece, n]) => [piece, count(n)])),
    own: list(data.own).filter(king => Object.hasOwn(KINGS, king)),
    badges: Object.fromEntries(table(data.badges).filter(([badge, at]) => Object.hasOwn(BADGES, badge) && count(at))),
    met: list(data.met).filter(badge => Object.hasOwn(BADGES, badge)),
  };
}
/** The oldest matches make room when the device has none left. */
function write(kept: Kept, store: Store | undefined): boolean {
  for (let left = Math.min(ROOM, kept.matches.length); ; left >>= 1) {
    try { store!.setItem(MATCHES_KEY, JSON.stringify({ ...kept, matches: kept.matches.slice(0, left) })); return true; } catch { if (!left || !store) return false; }
  }
}
/** The match as the badges of an account read it (match/results.ts). */
function entry(game: Pick<Game, 'rules'>, save: Save, player: Color, end: End, at: number, arranged: boolean): HistoryEntry {
  const { rules } = game, own = rules.kings[player], first = save.fen.split(' ')[0];
  return {
    rating_policy: 'casual', game_id: String(at), finished_at: new Date(at).toISOString(), kind: 'solo', colour: player ? 'black' : 'white', result: end, reason: 'checkmate',
    opponent: { handle: null, icon: null, computer: true, deleted: false, level: save.skill ?? null },
    features: { fairy: /[ALGMOS]/i.test(first), arrangement: arranged, classic: !!rules.classicChess, cards: rules.hands.some(hand => hand.length), powers: rules.kings.some(Boolean), king: own?.king ?? PLAIN_KINGS[player], power: own?.power ?? null },
  } as HistoryEntry;
}
/** Keeps a match that has just ended, once. `arranged`: the player put the lineup in an own order. */
export function keepMatch(game: Pick<Game, 'rules' | 'history'>, save: Save, player: Color, end: End, arranged = false, store = local()): Badge[] {
  const at = gameTime(save), kept = keptMatches(store); if (!at || !store || kept.matches.some(match => match.at === at)) return [];
  for (const { pos, move } of game.history) {
    if (pos.turn !== player || move.pass || !move.captures.length && move.from === move.to) continue;
    const piece = typeOf(pos.board[move.from]); if (piece) kept.moves[piece] = (kept.moves[piece] ?? 0) + 1;
  }
  const past = entry(game, save, player, end, at, arranged);
  const fresh = earnedBadges(past, { badges: Object.keys(kept.badges) as Badge[], wonKings: kept.own }); for (const badge of fresh) kept.badges[badge] = at;
  if (end === 'won' && !kept.own.includes(past.features.king)) kept.own.push(past.features.king);
  kept.matches.unshift({ at, end, king: game.rules.kings[player ^ 1]?.king ?? PLAIN_KINGS[player ^ 1], save }); kept.matches.sort((a, b) => b.at - a.at);
  return write(kept, store) ? fresh : [];
}
export function hideMatch(at: number, store = local()): void { const kept = keptMatches(store), match = kept.matches.find(match => match.at === at); if (match) { match.hidden = true; write(kept, store); } }
/** The new badges that nobody has seen yet, the first one first. */
export const newBadges = ({ badges, met }: Kept): Badge[] => (Object.keys(badges) as Badge[]).filter(badge => !met.includes(badge)).sort((a, b) => badges[a]! - badges[b]!);
/** The statues that land at Home. `won`: the badges that the server gave for the match against a person that the player comes from. After a day a badge only stands on the shelf: nobody meets a row of old ones on the first day of this page. */
export function statues(kept: Kept, won: PlayerRecord['badges'] = [], now = Date.now()): { badge: Badge; at: number }[] {
  const own = newBadges(kept).map(badge => ({ badge, at: kept.badges[badge]! })), theirs = won.map(({ badge, earned_at }) => ({ badge, at: Date.parse(earned_at) }));
  return [...own, ...theirs.filter(({ badge }, i) => theirs.findIndex(one => one.badge === badge) === i && Object.hasOwn(BADGES, badge) && !kept.met.includes(badge) && !own.some(one => one.badge === badge))].filter(({ at }) => now - at < 864e5).sort((a, b) => a.at - b.at);
}
export function meetBadge(badge: Badge, store = local()): void { const kept = keptMatches(store); if (!kept.met.includes(badge)) { kept.met.push(badge); write(kept, store); } }
