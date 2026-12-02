import {
  A, B, G, K, P, Q, R, colorOf, file, findKing, handOf, inCheck, isAttacked, makeMove,
  moverOf, powerOf, powerUses, rank, spend, typeOf, type Color, type Move, type Position,
} from '../rules/engine';
import { Cue } from './bot-policy';

export function rootResource(pos: Position, move: Move): { group?: string; spends?: boolean } | undefined {
  if (!move.power) return {};
  const side = pos.turn;
  if (handOf(side).length) {
    const used = pos.used?.[side] ?? 0;
    const bit = spend(side, used, move.power, pos.drawn?.[side], move.via) ^ used;
    if (!bit || (bit & (bit - 1)) || (bit & used)) return;
    return { group: `card/${side}/${31 - Math.clz32(bit)}`, spends: true };
  }
  return { group: `power/${side}/${powerOf(side)}`, spends: powerUses(side) > 0 };
}

const directions = [-1, 0, 1].flatMap(y => [-1, 0, 1].filter(x => x || y).map(x => [x, y]));
const onBoard = (x: number, y: number) => x >= 0 && x < 8 && y >= 0 && y < 8;
const owns = (code: number, side: Color) => !!code && colorOf(code) === side;

function boardCues(board: Uint8Array, side: Color) {
  const enemy = (side ^ 1) as Color;
  const ownKing = findKing(board, side), king = findKing(board, enemy);
  let shelter = 0, ring = 0, centre = 0;
  const pins = new Set<number>();
  const attackedTargets = new Map<number, number>();
  for (const s of [27, 28, 35, 36]) if (owns(board[s], side) || isAttacked(board, s, side)) centre++;
  for (const [dx, dy] of directions) {
    const ox = file(ownKing) + dx, oy = rank(ownKing) + dy;
    if (ownKing >= 0 && onBoard(ox, oy) && owns(board[oy * 8 + ox], side)) shelter++;
    if (king < 0) continue;
    let x = file(king) + dx, y = rank(king) + dy;
    if (onBoard(x, y) && isAttacked(board, y * 8 + x, side)) ring++;
    let pinned = -1;
    for (; onBoard(x, y); x += dx, y += dy) {
      const sq = y * 8 + x, pc = board[sq];
      if (!pc) continue;
      if (pinned < 0 && owns(pc, enemy) && typeOf(pc) !== K) { pinned = sq; continue; }
      if (pinned >= 0 && owns(pc, side) && [Q, dx && dy ? B : R].includes(typeOf(pc))) pins.add(king * 64 + pinned);
      break;
    }
  }
  for (let s = 0; s < 64; s++) {
    const pc = board[s], kind = typeOf(pc);
    if (owns(pc, enemy) && kind !== P && kind !== K && isAttacked(board, s, side)) attackedTargets.set(s, pc);
  }
  return { ownKing, centre, shelter, ring, pins, attackedTargets };
}

/** Cache the root geometry once. Inspect one resulting board for each scored action. */
export function rootFeatures(pos: Position): (move: Move, spends?: boolean) => number {
  const side = pos.turn, enemy = (side ^ 1) as Color;
  const before = boardCues(pos.board, side);
  const forward = (s: number) => side ? 7 - rank(s) : rank(s);
  return (move, spends) => {
    const after = makeMove(pos, move), board = after.board;
    const cues = boardCues(board, side);
    const kind = typeOf(moverOf(pos.board, move, side));
    const ordinary = !move.power && !move.pass;
    const quiet = !move.captures.length;
    const survives = !move.selfRemove && owns(board[move.to], side);
    const moved = survives && !move.drop && move.from !== move.to;
    const gainsRank = moved && forward(move.to) > forward(move.from);
    let mask = 0;
    if (ordinary && survives && move.captures.some(s => typeOf(pos.board[s]) !== P) && isAttacked(board, move.to, enemy)) mask |= Cue.exchange;
    if (moved && forward(move.from) === 0 && forward(move.to) > 0 && kind !== P && kind !== K && kind !== G) mask |= Cue.develop;
    if (ordinary && gainsRank) mask |= Cue.advance;
    if (ordinary && quiet && gainsRank && kind === P && !move.promo) mask |= Cue.pawnMarch;
    if (quiet && survives && kind === G && cues.ownKing >= 0 && move.to !== cues.ownKing &&
      Math.abs(file(move.to) - file(cues.ownKing)) <= 1 && Math.abs(rank(move.to) - rank(cues.ownKing)) <= 1) mask |= Cue.wall;
    if (cues.centre > before.centre) mask |= Cue.centre;
    if (cues.shelter > before.shelter) mask |= Cue.shelter;
    if (cues.ring > before.ring) mask |= Cue.ring;
    if ([...cues.pins].some(pin => !before.pins.has(pin))) mask |= Cue.pin;
    if (ordinary && kind === A && move.from === move.to && !quiet) mask |= Cue.shot;
    if (move.shove) mask |= Cue.shove;
    if (quiet && moved && kind !== P && forward(move.from) < 4 && forward(move.to) >= 4) mask |= Cue.raid;
    const check = inCheck(after, enemy);
    if (check) mask |= Cue.check;
    for (const [sq, target] of cues.attackedTargets) {
      // A shove or swap can move the same target onto a different square.
      const from = move.shove?.to === sq ? move.shove.from
        : move.pushes?.find(push => push.to === sq)?.from
          ?? (move.swap && move.from === sq ? move.to : move.power === 'curse' && move.to === sq ? move.from : sq);
      if (before.attackedTargets.get(from) === target) continue;
      if (quiet && !spends) mask |= Cue.threat;
      if (check && (typeOf(target) === R || typeOf(target) === Q)) mask |= Cue.royalAttack;
    }
    return mask;
  };
}
