/** Count the same move events from a live game's history and from its saved notation.
 */
import { A, C, G, K, L, LETTERS, Move, P, type PieceType, Position, S, colorOf, inCheck, legalMoves, makeMove, typeOf } from '../rules/engine';
import { fromFen, legacyStrikeForLan, toLan } from '../rules/setup';
import { RULES } from '../rules/rules';
import type { Events, GameRecord } from './game';

const NO_SHOT: ReadonlySet<string> = new Set(['firewall', 'rescue', 'growth', 'growthb', 'quake', 'quakeb', 'morph', 'morphb']);

export function emptyEvents(): Events {
  return {
    archerShots: [0, 0], beastChains: [[], []], maesterSwaps: [0, 0], maesterLongSwaps: [0, 0],
    paladinSacrifices: [0, 0], promotions: [0, 0], checks: [0, 0],
    ogreShoves: [0, 0], ogreShovesFriend: [0, 0], ogreShovesGuard: [0, 0], catapultChecks: [0, 0],
    strikes: [0, 0], powers: {},
  };
}

/** Count one move, exactly as `playGame` does. `post` is the position after the move. */
export function countMove(events: Events, pos: Position, move: Move, post: Position): void {
  const c = pos.turn;
  const mt = typeOf(pos.board[move.from]);
  // The 2014 cards that keep `to === from` name a square, not an archer's shot.
  if (mt === A && move.to === move.from && !NO_SHOT.has(move.power ?? '')) events.archerShots[c]++;
  if (mt === S && move.captures.length) events.beastChains[c].push(move.captures.length);
  if (move.swap && move.power !== 'skylift' && move.power !== 'firewallb' && move.power !== 'morphs') { // SkyLift, FirewallB and MorphS use the swap's shape, but no maester
    events.maesterSwaps[c]++;
    if (typeOf(pos.board[move.to]) === K) events.maesterLongSwaps[c]++;
  }
  if (move.selfRemove) events.paladinSacrifices[c]++;
  if (move.promo) events.promotions[c]++;
  if (move.shove) {
    const shoved = pos.board[move.shove.from];
    events.ogreShoves[c]++;
    if (colorOf(shoved) === c) events.ogreShovesFriend[c]++;
    if (typeOf(shoved) === G) events.ogreShovesGuard[c]++;
  }
  if (move.power === 'strike') events.strikes[c]++;
  // The card spent: a Mirror's copy counts as the Mirror (`via`).
  if (move.power) (events.powers[move.via ?? move.power] ??= [0, 0])[c]++;
  else if (move.pass) (events.powers.pass ??= [0, 0])[c]++;
  // A Curse moves an enemy piece: an enemy catapult never checks its own king; nor is a quake's square or a swap's enemy the catapult's move.
  if (inCheck(post)) { events.checks[c]++; if (mt === C && move.power !== 'curse' && !move.pushes) events.catapultChecks[c]++; }
}

function legalLan(pos: Position, lan: string): Move | null {
  const legal = legalMoves(pos);
  return legal.find(m => toLan(pos, m) === lan) ?? legacyStrikeForLan(pos, lan, legal);
}

/** `Sd4xe5xf6`, `Ae4*d5`, `Ma1<>e1`, `Oe4>f5-f6` (shove), `d7xe8=Q` -> the move the recorder made. */
export function parseLan(source: Position | Uint8Array, lan: string): Move {
  if (!(source instanceof Uint8Array)) {
    const match = legalLan(source, lan);
    if (!match) throw new Error(`No legal move for ${lan}`);
    return match;
  }
  const board = source;
  const sq = (n: string): number => ((n.charCodeAt(1) - 49) << 3) | (n.charCodeAt(0) - 97);
  let text = lan;
  let promo: PieceType | undefined;
  const eq = text.indexOf('=');
  if (eq >= 0) { promo = LETTERS.indexOf(text.slice(eq + 1)) as PieceType; text = text.slice(0, eq); }
  if (text && LETTERS.indexOf(text[0]) > 0) text = text.slice(1); // any piece letter (T a Templar); never a file
  // Strike (Flame A): a trailing `!` marks the one queen-like action, so replay spends the flag.
  let strike = false;
  if (text.endsWith('!')) { strike = true; text = text.slice(0, -1); }
  const mark = (m: Move): Move => (strike ? { ...m, power: 'strike' } : m);
  const from = sq(text.slice(0, 2)), rest = text.slice(2);
  if (rest.startsWith('>')) {
    // Mirror engine.ts: under `ogreMode: 'push'` the ogre follows onto the square it emptied.
    const shove = { from: sq(rest.slice(1, 3)), to: sq(rest.slice(4)) };
    return mark({ from, to: RULES.ogreMode === 'push' ? shove.from : from, captures: [], shove });
  }
  if (rest.startsWith('<>')) return mark({ from, to: sq(rest.slice(2)), captures: [], swap: true });
  if (rest.startsWith('*')) return mark({ from, to: from, captures: [sq(rest.slice(1))] });
  // Reaver: `xc3-d3` is one capture then a step onto the landing square; `-d3` alone is a quiet move.
  if (/^x/.test(rest) && rest.includes('-')) {
    const [caps, land] = rest.split('-');
    return mark({ from, to: sq(land), captures: caps.split('x').filter(Boolean).map(sq) });
  }
  if (rest.startsWith('-')) return mark({ from, to: sq(rest.slice(1)), captures: [], ...(promo ? { promo } : {}) });
  const captures = rest.split('x').filter(Boolean).map(sq);
  const m: Move = mark({ from, to: captures[captures.length - 1], captures, ...(promo ? { promo } : {}) });
  if (typeOf(board[from]) === L) {
    // Mirror engine.ts: 'always' dies on any capture, 'nonPawn' survives pawn captures, 'never' never dies.
    const k = RULES.paladinKamikaze as string, victim = typeOf(board[m.to]);
    if (k === 'always' || (k === 'nonPawn' && victim !== P)) m.selfRemove = true;
  }
  return m;
}

/** Classic moves use the live castling rights and en passant square. Powers and drops also need the full position. */
export function recordMove(pos: Position, lan: string, gameId?: number, ply?: number): Move {
  if (RULES.classicChess || /[!~@]|^--$/.test(lan)) {
    const move = legalLan(pos, lan);
    if (!move) throw new Error(`game ${gameId ?? '?'} ply ${ply ?? '?'}: parsed nothing from ${lan}`);
    return move;
  }
  return parseLan(pos.board, lan);
}

export interface Replay { events: Events; plies: number; end: Position }

/**
 * Replay the recorded LANs under the **live** rules (the caller sets them from the run's stamp
 * first). Throws on the first move that does not round-trip under them: the parsed move must print
 * as the recorded LAN, because the same LAN can move different pieces under two rule sets
 * (LESSONS.md 2026-09-14: `Ld4xd5` under old and new paladin semantics). That is not a legality
 * check. Classic chess, powers and drops use the legal moves. An ordinary variant move is
 * parsed, so one that round-trips but is not legal (`Qd8-d4` through the queen's own pawn) replays
 * without an error. A caller that must refuse it checks `legalMoves` itself
 * (`tools/piece-activity.ts` does).
 *
 * `onMove` sees every move with the positions before and after it and its 0-based ply
 * (`tools/piece-activity.ts` counts per piece with it).
 */
export function replayRecord(
  rec: Pick<GameRecord, 'gameId' | 'startFen'> & { moves: readonly { lan: string }[] },
  onMove?: (pos: Position, move: Move, next: Position, ply: number) => void,
): Replay {
  let pos = fromFen(rec.startFen);
  const events = emptyEvents();
  for (let i = 0; i < rec.moves.length; i++) {
    const lan = rec.moves[i].lan;
    const m = recordMove(pos, lan, rec.gameId, i);
    if (toLan(pos, m) !== lan) throw new Error(`game ${rec.gameId} ply ${i}: parsed ${toLan(pos, m)} from ${lan}`);
    const next = makeMove(pos, m);
    countMove(events, pos, m, next);
    onMove?.(pos, m, next, i);
    pos = next;
  }
  return { events, plies: rec.moves.length, end: pos };
}

/** Fields the record carries (an older record may lack the lab counters) must agree with the replay. */
export function eventsMatch(recomputed: Events, stored: Partial<Events>): string | null {
  for (const k of Object.keys(recomputed) as (keyof Events)[]) {
    const s = stored[k];
    if (s === undefined) continue;
    if (JSON.stringify(recomputed[k]) !== JSON.stringify(s)) {
      return `${k}: stored ${JSON.stringify(s)}, replay ${JSON.stringify(recomputed[k])}`;
    }
  }
  return null;
}
