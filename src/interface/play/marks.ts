import { A, G, K, L, P, S, colorOf, findKing, landingPair, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import type { GameRules } from '../../game-rules';
import { boardStates } from '../../render/effects/states';
import { PLAIN as C, emptyMarks, type PlainMarks, type PlainRing } from '../../render/plain-marks';
import { checkersOf } from '../../move-text';
import { targetOf } from './turn';

export interface MarkAction { before: Position; move: Move }
const ring = (marks: PlainMarks, pos: Position, square: number, color: string, role: PlainRing['role'], width = .9, dash?: number[], shape?: PlainRing['shape']) => marks.rings.push({ square, color, role, width, size: pos.board[square] ? 1.12 : .78, ...(dash && { dash }), ...(shape && { shape }) });
const path = (marks: PlainMarks, squares: number[], color: string, arc = false) => { if (new Set(squares).size > 1) marks.paths.push({ squares, color, ...(arc && { arc, dash: [2, 7] }) }); };
function color(rules: GameRules, pos: Position, m: Move, target: number): string {
  if (m.power === 'giftring' || m.power === 'freeze' || m.power === 'ward' || m.power === 'firewall') return C.ice;
  if (m.drop === G) return C.holy;
  if (m.power === 'burn' || m.power === 'firestarter') return C.ember;
  const enemy = pos.board[target] && colorOf(pos.board[target]) !== pos.turn;
  if (enemy && (typeOf(pos.board[m.from]) === K && m.from === m.to || typeOf(pos.board[m.from]) === P && rules.rules.kings[pos.turn]?.power === 'Darkness')) return C.shadow;
  return m.swap ? C.friend : enemy ? C.enemy : C.move;
}
// What happens on the square sets the shape: any capture (a card's too) is a broken ring; a push, a castle, a swap,
// a drop or a quiet power is special. A square that offers both shows both.
function shape(moves: readonly Move[]): PlainRing['shape'] {
  const capture = moves.some(m => m.captures.length), special = moves.some(m => !m.captures.length && (m.power || m.swap || m.drop !== undefined || m.shove || m.pushes?.length || m.castle));
  return capture && special ? 'both' : capture ? 'capture' : special ? 'special' : 'dot';
}


/** Legal actions supply every target. Focus supplies only one route, never a new game choice. Playback (shaped false) keeps plain rings. */
export function previewMarks(rules: GameRules, pos: Position, moves: readonly Move[], focus?: number, bites: readonly number[] = [], selected?: number, shaped = true): PlainMarks {
  const out = emptyMarks();
  if (!moves.length) {
    if (selected != null && pos.board[selected] && typeOf(pos.board[selected]) !== G) ring(out, pos, selected, C.actor, 'actor', 1.1);
    return out;
  }
  const target = (m: Move) => typeOf(pos.board[m.from]) === S && m.captures.length ? m.captures[bites.length] : targetOf(m);
  const focused = moves.filter(m => target(m) === focus), route = (focused.length ? focused : moves).reduce((a, b) => b.captures.length > a.captures.length ? b : a);
  const t = target(route), actor = bites.at(-1) ?? route.from, c = color(rules, pos, route, t);
  const direct = route.from === route.to && !route.captures.length, haste = pos.haste !== undefined && pos.rage !== 3, later = shaped && haste;
  for (const square of new Set(moves.map(target).filter(sq => sq !== undefined))) {
    const m = moves.find(m => target(m) === square)!;
    // A Haste second step: a dashed diamond, as in the route preview.
    ring(out, pos, square, color(rules, pos, m, square), square === t ? 'focus' : 'target', square === t ? 1.25 : .9, later ? [5, 5] : undefined, later ? 'special' : shaped ? shape(moves.filter(m => target(m) === square)) : undefined);
    if (m.power === 'giftring' || m.power === 'freeze') out.rings.at(-1)!.frost = true;
  }
  if (!direct && typeOf(pos.board[actor]) !== G) ring(out, pos, actor, C.actor, 'actor', 1.1);
  if (route.power === 'crashlanding') {
    for (const square of landingPair(pos.board, t, pos.turn) ?? []) ring(out, pos, square, c, 'landing', .9, [5, 5]);
    path(out, [actor, t], c, true);
  } else if (route.shove) {
    path(out, [route.shove.from, route.shove.to], C.enemy); ring(out, pos, route.shove.to, C.enemy, 'landing', .9, [5, 5]);
  } else if (route.swap) { path(out, [actor, t], C.friend); path(out, [t, actor], C.friend); }
  else if (typeOf(pos.board[route.from]) === S && route.captures.length || route.captures.length > 1) {
    const rest = route.captures.slice(bites.length); path(out, [actor, ...rest], C.enemy);
    rest.slice(1).forEach(sq => ring(out, pos, sq, C.enemy, 'target', .9, [5, 5]));
  } else if (!direct) {
    const steps = route.power === 'haste' || haste;
    let second: Move | undefined;
    if (route.power === 'haste') { const next = rules.makeMove(pos, route); second = rules.legalMoves(next).find(m => !m.pass && m.from === route.to); }
    path(out, [actor, t, ...(second ? [second.to] : [])], c, typeOf(pos.board[route.from]) === L || typeOf(pos.board[route.from]) === A && route.from === route.to);
    if (steps) { out.steps.push({ square: t, number: route.power === 'haste' ? 1 : 2 }); if (second) { ring(out, pos, second.to, C.move, 'target', .9, [5, 5], shaped ? 'special' : undefined); out.steps.push({ square: second.to, number: 2 }); } }
  }
  return out;
}

/** Before the piece choice, mark the pieces the armed action can use. */
export function actorMarks(pos: Position, moves: readonly Move[], focus?: number): PlainMarks {
  const out = emptyMarks();
  for (const square of new Set(moves.map(m => m.from))) ring(out, pos, square, moves.some(m => m.from === square && m.power === 'burn') ? C.ember : C.move, square === focus ? 'focus' : 'target', square === focus ? 1.25 : .9, undefined, 'special');
  return out;
}

/** Past actions leave amber below the figures. A piece that captures and stays on its square also marks the square it hit. */
export function resultMarks(_pos: Position, actions: readonly MarkAction[]): PlainMarks {
  const out = emptyMarks(), squares = new Set<number>(), hits = new Set<number>(), walks: NonNullable<PlainMarks['walks']> = [];
  let final: number[] = [];
  for (const { before, move: m } of actions) {
    if (m.pass) continue;
    const changed = [m.from, m.to, ...m.captures, ...(m.shove ? [m.shove.from, m.shove.to] : []), ...(m.castle ? [m.castle.from, m.castle.to] : []), ...(m.pushes ?? []).flatMap(p => [p.from, p.to])];
    if (m.power === 'firewall') before.board.forEach((code, sq) => { if (code && colorOf(code) === before.turn) changed.push(sq); });
    for (const square of changed) squares.add(square);
    if (m.from === m.to) for (const square of m.captures) hits.add(square);
    // A power that moves nobody leaves its own sign, and no footprints.
    if (m.from !== m.to || m.captures.length) walks.push({ from: m.from, to: m.to, ...m.captures.length > 1 && m.captures.at(-1) === m.to && { by: m.captures } });
    for (const walk of [m.shove, m.castle, ...m.pushes ?? []]) if (walk) walks.push({ from: walk.from, to: walk.to });
    if (m.swap) walks.push({ from: m.to, to: m.from });
    final = m.power === 'firewall' ? changed : m.pushes?.length ? m.pushes.map(p => p.to) : [m.shove?.to ?? targetOf(m)];
  }
  if (squares.size) out.shadows = [...squares].map(square => ({ square, opacity: final.includes(square) ? .24 : .12 }));
  if (hits.size) out.hits = [...hits];
  if (walks.length) out.walks = walks;
  return out;
}

/** The last square of a side's king in the history: after a king capture, the square where it was taken. */
export function kingSquare(history: readonly { pos: Position }[], side: Color): number {
  for (let i = history.length - 1; i >= 0; i--) { const king = findKing(history[i].pos.board, side); if (king >= 0) return king; }
  return -1;
}

/** Who guards the squares beside the king? The engine answers for a king who stands there. Empty when only the pieces that give check guard them. */
function guardsOf(rules: GameRules, pos: Position, king: number, threats: readonly { sq: number }[]): number[] {
  const out = new Set<number>(), side = colorOf(pos.board[king]);
  for (let way = king - 9; way <= king + 9; way++) {
    if (way < 0 || way > 63 || way === king || Math.abs((way & 7) - (king & 7)) > 1 || Math.abs((way >> 3) - (king >> 3)) > 1) continue;
    if (pos.board[way] && colorOf(pos.board[way]) === side) continue; // his own piece shuts this way
    const board = pos.board.slice(); board[way] = board[king]; board[king] = 0;
    for (const { sq } of checkersOf(rules, { ...pos, board })) out.add(sq);
  }
  for (const { sq } of threats) out.delete(sq);
  return [...out].sort((a, b) => a - b);
}
/** Current state supplies lasting marks. These end only when the engine ends the state. `watched`: also say who guards while the king can still move (the Daily). */
export function stateMarks(rules: GameRules, pos: Position, watched = false): PlainMarks {
  const out = emptyMarks();
  // Haste: after the first move the side that does not move now can be in check.
  const other = { ...pos, turn: (pos.turn ^ 1) as Color }, checked = rules.inCheck(pos) ? pos : pos.haste !== undefined && rules.inCheck(other) ? other : undefined;
  const king = checked ? findKing(checked.board, checked.turn) : -1;
  const threats = checked && king >= 0 ? checkersOf(rules, checked) : [];
  if (king >= 0) out.check = king;
  if (threats.length) out.threats = threats;
  const free = !!checked && threats.length > 0 && rules.legalMoves(checked).length > 0;
  const guards = checked && threats.length && king >= 0 && (watched || !free) ? guardsOf(rules, checked, king, threats) : [];
  if (guards.length) out[free ? 'watch' : 'guards'] = guards;
  for (const state of boardStates(rules, pos)) ring(out, pos, state.sq, state.kind === 'holy-light' || state.kind === 'mercy' ? C.holy : C.ice, 'state', state.kind === 'holy-light' ? 1.1 : 1.25);
  return out;
}
export function mergeMarks(...marks: PlainMarks[]): PlainMarks {
  const rings = marks.flatMap(m => m.rings);
  const check = marks.find(m => m.check != null)?.check, threats = marks.find(m => m.threats)?.threats, guards = marks.find(m => m.guards)?.guards, watch = marks.find(m => m.watch)?.watch, walks = marks.flatMap(m => m.walks ?? []);
  const shadows = marks.flatMap(m => m.shadows ?? []), hits = marks.flatMap(m => m.hits ?? []);
  // The selected mark stays over a protection ring on the same square.
  return {
    rings: [...rings.filter(r => r.role !== 'actor'), ...rings.filter(r => r.role === 'actor')],
    paths: marks.flatMap(m => m.paths), steps: marks.flatMap(m => m.steps),
    ...(shadows.length > 0 && { shadows }), ...(hits.length > 0 && { hits }), ...(check != null && { check }), ...(threats && { threats }), ...(guards && { guards }), ...(watch && { watch }), ...(walks.length > 0 && { walks }),
  };
}
