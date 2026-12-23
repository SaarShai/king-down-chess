import { GameRules } from '../../game-rules';
import { TAG_POWER, colorOf, typeOf, K, L, N, P, type Move, type Position, type CardName } from '../../rules/engine';
import { RELEASED_CARDS } from '../../content/cards';

const released = new Set<CardName>(RELEASED_CARDS.map(card => card.id));

/** Tags describe the copied action. Only via describes the card Mirror spends. */
function actionOf(before: Position, move: Move): { id: string; mirror: boolean; index: number } | null {
  if (move.pass) return null;
  if (move.power) {
    const id = TAG_POWER[move.power];
    return released.has(id) ? { id, mirror: !!move.via, index: 0 } : null;
  }
  if (before.haste !== undefined) {
    if (before.rage === 3) return { id: 'Rally', mirror: false, index: 1 };
    if (before.rage === undefined) return { id: 'Haste', mirror: false, index: 1 };
  }
  if (before.free && before.marks?.[before.turn]?.all) return { id: 'Firewall', mirror: false, index: 1 };
  return null;
}

/** These keep the figure's real walk or attack; the material is an overlay (power-overlays.ts), so the figure never slides. */
const WALKS = new Set(['Strike', 'FireStarter', 'Haste', 'Rally', 'March']);
const keepsRealMotion = (before: Position, move: Move, action: { id: string; mirror: boolean }) => !action.mirror
  && (WALKS.has(action.id) || (action.id === 'Flight' && [N, L].includes(typeOf(before.board[move.from]))));

/** The Mercy king jumps a piece in his two-square path. A walk would cross that figure, so he goes through the air. */
function mercyHop(context: GameRules, before: Position, move: Move): ReturnType<typeof actionOf> {
  const value = before.board[move.from];
  if (move.pass || move.power || move.castle || typeOf(value) !== K || context.rules.kings[colorOf(value)]?.power !== 'Mercy') return null;
  const dx = (move.to & 7) - (move.from & 7), dy = (move.to >> 3) - (move.from >> 3);
  if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2 || dx % 2 || dy % 2) return null;
  return before.board[(move.from + move.to) / 2] ? { id: 'MercyHop', mirror: false, index: 0 } : null;
}

/** A quiet Darkness step goes through the floor. A capture or a promotion keeps its real motion and has DarkGrip. */
function darkSink(context: GameRules, before: Position, move: Move): ReturnType<typeof actionOf> {
  const value = before.board[move.from];
  if (!value || move.pass || move.power || move.castle || move.promo || move.drop !== undefined || move.pushes || move.shove || move.swap || move.captures.length) return null;
  if (context.rules.kings[colorOf(value)]?.power !== 'Darkness' || ![K, P].includes(typeOf(value))) return null;
  return needsPower(context, before, move) ? { id: 'DarkSink', mirror: false, index: 0 } : null;
}

/** These replace the walk with their own route but keep the live board states, which fade as they do under a walk. */
export const keepsLiveStates = (id: string) => id === 'MercyHop' || id === 'DarkSink';

export function cardAction(context: GameRules, before: Position, move: Move): ReturnType<typeof actionOf> {
  const hop = mercyHop(context, before, move);
  if (hop) return hop;
  const action = actionOf(before, move);
  if (action) return keepsRealMotion(before, move, action) ? null : action;
  return darkSink(context, before, move);
}

export function walkAction(_context: GameRules, before: Position, move: Move): ReturnType<typeof actionOf> {
  const action = actionOf(before, move);
  return action && keepsRealMotion(before, move, action) ? action : null;
}

const plainGames = new WeakMap<GameRules, GameRules>();
/** The same game with powerless kings: the engine's own answer to what any king or pawn can do. */
function plainGame(context: GameRules): GameRules {
  let plain = plainGames.get(context);
  if (!plain) plainGames.set(context, plain = new GameRules({ ...context.rules, kings: [null, null] }));
  return plain;
}
/** Does this move exist only because of the mover's king power? */
export function needsPower(context: GameRules, before: Position, move: Move): boolean {
  const moves: Move[] = [];
  plainGame(context).genPiece(before.board as Uint8Array, move.from, 'all', moves);
  return !moves.some(m => m.to === move.to && m.captures.length === move.captures.length && m.captures.every((sq, i) => sq === move.captures[i]));
}
/** Control and Mimic: the friendly piece whose movement this move borrows. */
export function cardLender(context: GameRules, before: Position, move: Move): number | undefined {
  if (move.power !== 'control' && move.power !== 'mimic') return;
  const own = before.board[move.from];
  for (let sq = 0; sq < 64; sq++) {
    const value = before.board[sq];
    if (!value || colorOf(value) !== before.turn || [K, P, typeOf(own)].includes(typeOf(value))) continue;
    if (move.power === 'control' && Math.max(Math.abs((sq & 7) - (move.from & 7)), Math.abs((sq >> 3) - (move.from >> 3))) !== 1) continue;
    const board = new Uint8Array(before.board), borrowed: Move[] = [];
    board[move.from] = value;
    context.genPiece(board, move.from, 'all', borrowed);
    if (borrowed.some(m => m.to === move.to && m.captures.length === move.captures.length && m.captures.every((s, i) => s === move.captures[i]))) return sq;
  }
}
