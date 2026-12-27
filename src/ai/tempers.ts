/**
 * Six tempers: each king plays like himself. Behind one switch (`CandidateRequest.temper`), off by default: with no
 * switch the Bot is the Bot of before, choice for choice.
 *
 * A temper is taste, not strength. Among moves that cost nearly the same he prefers his own kind, and in the opening
 * more than later. Every move that he plays has an exact score from the search inside the budget of his level, and the
 * search keeps its own guards: a mate that he sees, he plays, and he never walks into a mate in one.
 * Engine names: Earth is `Mud`, Sky is `Stratus`.
 */
import { B, G, K, P, Q, R, colorOf, file, findKing, genPiece, inCheck, isAttacked, legalMoves, makeMove, moverOf, powerOf, rank, typeOf, type Color, type Move, type Position } from '../rules/engine';
import { KINGS, RULES, type KingName, type PowerName } from '../rules/rules';
import { POWER_PLAY } from './power-play';
import { SHIPPED_VALUES } from './piece-values';
import type { SkillName } from './skill';

/** What a player can see of one move. Each king has a taste for some of them. */
export type Sign =
  | 'check' // it gives check
  | 'capture' // it captures
  | 'trade' // an equal trade: he captures a piece of about the same worth, and can be taken back
  | 'stepAway' // he takes a piece out of an attack, to a square where nothing attacks it
  | 'threat' // it attacks a piece (not a pawn) that stood in peace
  | 'pawn' // a pawn steps ahead
  | 'pawnFar' // that pawn passes the middle
  | 'kingOut' // the king walks towards the enemy, to a square where few enemy pieces look at the squares around him
  | 'kingFar' // the king steps further ahead than `walk.row`, or ahead or aside to a square where it is hot
  | 'kingHome' // the king goes back
  | 'cool' // it is hot around the king who walked out (`walk.hot`), and he steps to a square where it is not, never further ahead
  | 'wall' // a pawn takes one step out of its first place: side by side they make a wall
  | 'door' // a pawn or piece leaves a square in front of his own king, so that the king can walk
  | 'past' // a piece lands past the middle
  | 'far' // a piece flies three squares or more
  | 'back' // a piece goes back
  | 'ahead' // a piece goes ahead
  | 'wake' // a piece goes ahead for the first time: it leaves the home row
  | 'guard' // a piece comes to stand near his own king
  | 'leave' // a piece leaves his king
  | 'near' // a piece comes within three squares of the enemy king
  | 'middle' // a piece or pawn takes a square in the middle, on his own side
  | 'copy' // he does on his side what the other side did one move before
  | 'undo' // a piece steps straight back to the square that it left one move before
  | 'again' // the piece that he moved one move before moves again, and captures nothing
  | 'mirror' // he does what the other side did some moves before: the board is more like a mirror again
  | 'piece' // a quiet move of a piece that is not a pawn or the king
  // Who comes to his half of the board, and what he does then (Frost).
  | 'repel' // he captures on his own half of the board
  | 'sortie' // a piece of his captures or lands past the middle, and nothing wins it there
  | 'chase' // a quiet move attacks the prey (`preyOf`), which stood in peace, from a square where he does not lose the man for nothing
  | 'cage' // a quiet move leaves the prey fewer ways out: two fewer, or at most one
  | 'bite' // he captures the prey
  // Pawns that come together (Earth).
  | 'crack' // a pawn captures
  | 'pour' // a piece leaves his first two rows for a file where no pawn of his stands, and is not lost there for nothing
  | 'roll' // a pawn steps ahead, and nothing of his can be captured for nothing that could not be before
  | 'spill' // after this move more of his men can be captured for nothing than before
  | 'kick' // a quiet pawn step attacks a piece: it has to go
  | 'pair' // the pawn lands beside another pawn of his, or where one guards it
  | 'run' // a pawn that no enemy pawn can stop steps ahead, and is not lost there for nothing
  | 'burst' // a pawn leaves the wall or the front and touches an enemy: one of them can capture the other. A man of his guards it
  | 'follow' // a piece goes ahead and stands behind a pawn of his that is out: in its file or the next
  // The signs of a power (`power-play.ts`): moves that it gives for ever, and quiet moves that prepare it.
  | 'march' // a pawn takes two squares, not from its first place, and nobody captures it there for nothing
  | 'slip' // a pawn steps aside: diagonally, and captures nothing
  | 'unveil' // a pawn steps off a line, and the piece behind it now attacks a piece that stood in peace, or the king
  | 'stride' // the king steps two squares
  | 'stalk' // the king steps to a square where he can capture more pieces than before
  | 'touch' // the king captures
  | 'gather' // more of his pieces stand beside the king than before
  | 'scatter' // fewer of his pieces stand beside the king than before
  | 'face' // Darkness: a pawn steps aside to stand in front of a piece or pawn, which it can capture next, and nothing captures it there for nothing
  | 'cover' // Holy Light and Mercy: a piece under attack reaches a safe square in the shelter
  | 'aim'; // more enemy pieces stand on a line of his rook, bishop or queen behind his own pawns

export interface Temper {
  /** What a player would say after one match. */
  says: string;
  /** What a clever player can use. */
  weakness: string;
  /** How strong his taste is beside the others (1): a king whose own kind of move costs more needs more. */
  pull: number;
  /** How his king walks: at most `hot` squares around him may be under attack, and he goes no further than `row` (0 is home). */
  walk?: { hot: number; row: number };
  /** His habit comes before a mistake of another kind (Friendly makes many, and they would hide it). */
  sure?: true;
  /** Friendly overlooks most captures (`seenMoves`). This king sees his own kind with this chance: what comes to his half of the board, or what his pawns can capture. */
  eyes?: { on: 'home' | 'pawns'; chance: number };
  /** Friendly: a planned mistake may cost up to this many centipawns, not 350: then he sometimes overlooks that a piece of his is attacked. A king who is busy with one thing forgets another. */
  careless?: number;
  /** His planned mistakes look human (`Taste.human`): too greedy, too eager, or too small. Never a free gift, a forgotten piece or a step back. The number is how much he prefers a greedy or eager one, which you can punish, in points of his taste. */
  bold?: number;
  /** What stays of his taste late in the match, when it is not `LATE`. */
  late?: number;
  /** Points for each sign; the sum of a move is held between -3 and 3. */
  taste: Partial<Record<Sign, number>>;
  /** His second act: from this ply on, or as soon as so many of his pawns stand in the wall, he likes other things. `full` and `late`: until which ply the whole taste, and what stays at the end. */
  then?: { ply: number; wall?: number; pull?: number; full?: number; late?: number; taste: Partial<Record<Sign, number>> };
}

export const TEMPERS: Record<KingName, Temper> = {
  Flame: { says: 'He throws his pieces at you, and he does not mind losing them.', weakness: 'He gives pieces away: stay calm, and capture what he leaves.',
    pull: .76, late: .6, taste: { capture: 3, wake: 2, ahead: .8, near: 1, check: 1, back: -3, guard: -1, again: -2.5 } },
  Frost: { says: 'He shuts the door, then hunts the piece that you left out in the cold.', weakness: 'He hunts only your furthest piece: guard it well as bait, and strike on the other side.',
    pull: 1.4, late: .5, bold: 1.8, eyes: { on: 'home', chance: .6 }, taste: { wall: 2.2, chase: 3.5, cage: 1.5, bite: 2.5, repel: 3, wake: 1.3, spill: -2, pawnFar: -1.5, past: -1, kingOut: -1, undo: -3 },
    then: { ply: 8, wall: 3, pull: 1, full: 60, late: .5, taste: { chase: 3.8, cage: 2, bite: 3, repel: 3, sortie: 1.6, threat: 1, check: .5, wake: 1.3, spill: -2, pawnFar: -1.8, undo: -3, back: -1, wall: -.8, past: -.4 } } },
  Mud: { says: 'His pawns roll in. Capture one, and his big pieces come through the hole.', weakness: 'Slip a piece behind his pawns: nobody guards the ground there.',
    pull: 1.05, late: .5, bold: 2.6, eyes: { on: 'pawns', chance: .6 }, taste: { roll: 1.5, pair: 1.3, kick: 2, burst: 1.2, run: 1.5, crack: 2.5, pour: 1, spill: -3, piece: 0, door: -1, follow: 1.2, wall: -.7, wake: .5 },
    then: { ply: 16, full: 60, late: .6, taste: { roll: 1.2, pair: .8, kick: 2, burst: 2, run: 2.5, crack: 3, pour: 2, follow: .7, spill: -3, piece: -.3, wall: -.4 } } },
  Stratus: { says: 'He sends one piece flying around, while the others sleep.', weakness: 'Chase that piece: each step wins you time, and nobody helps it.',
    pull: .62, late: .3, taste: { past: 1, far: .5, threat: 1.5, again: .7, pawn: -1.5, guard: -1, back: -1, undo: -7 } },
  Spirit: { says: 'He copies your moves, like a mirror.', weakness: 'Make a move that is bad to copy: strike first, and his copy comes too late.',
    pull: 2.3, late: .7, sure: true, taste: { copy: 3, mirror: 1.5 } },
  Shadow: { says: 'He walks out and comes to you himself.', weakness: 'He is out in the open: check him.',
    pull: .85, sure: true, walk: { hot: 1, row: 2 }, taste: { kingOut: 3, kingFar: -3, door: 1.2, pawn: -.5, kingHome: -1, cool: 3 } },
};

/**
 * How far his taste may go at each level, in centipawns: `cp` for each point, and never a move that costs more than
 * `budget`. Sovereign Boss (the Gauntlet) has no temper.
 */
export const PULL: Record<SkillName, { cp: number; budget: number }> = {
  beginner: { cp: 45, budget: 130 }, casual: { cp: 32, budget: 75 }, club: { cp: 14, budget: 30 }, strong: { cp: 0, budget: 0 },
};
/** The whole pull until this ply, then less and less down to `LATE` at `FADED`. */
export const FULL_UNTIL = 28, FADED = 60, LATE = .15;
export const pullAt = (ply: number, late = LATE, full = FULL_UNTIL): number => ply <= full ? 1 : ply >= full + FADED - FULL_UNTIL ? late : 1 - (1 - late) * (ply - full) / (FADED - FULL_UNTIL);

const worth = (code: number): number => SHIPPED_VALUES[typeOf(code)] ?? 0;
const apart = (a: number, b: number): number => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));

/** A move just before: of the other side, for the king who copies it, or his own, for the king who does not go straight back (`recalled`). */
export type LastMove = Readonly<{ from: number; to: number }>;

/** The squares that the piece on `at` can go to, and where `hunter` does not attack it then. */
export function waysOut(board: Uint8Array, at: number, hunter: Color): number {
  const moves: Move[] = [], seen = new Set<number>(), code = board[at];
  genPiece(board, at, 'all', moves);
  let n = 0;
  for (const m of moves) {
    if (m.to === at || m.selfRemove || m.swap || seen.has(m.to)) continue;
    seen.add(m.to);
    const now = board.slice(); now[at] = 0; for (const s of m.captures) now[s] = 0; now[m.to] = code;
    if (!isAttacked(now, m.to, hunter)) n++;
  }
  return n;
}
/**
 * The one piece that he hunts: the enemy piece (no pawn, Guard or king) that has come furthest from its home. Early it must stand
 * further out, or he would hunt before he has a wall. Of two that stand as far, the one with fewer ways out, then the bigger one. -1: nobody.
 */
export function preyOf(pos: Position): number {
  const { board, turn: side } = pos, out = (s: number) => side ? rank(s) : 7 - rank(s), from = pos.ply < 10 ? 3 : pos.ply < 24 ? 2 : 1;
  let best = -1, far = from - 1, ways = 0;
  for (let s = 0; s < 64; s++) {
    const code = board[s], kind = code && colorOf(code) !== side ? typeOf(code) : 0;
    if (!kind || kind === P || kind === K || kind === G || out(s) < from || out(s) < far) continue;
    const w = waysOut(board, s, side);
    if (out(s) > far || w < ways || (w === ways && worth(code) > worth(board[best]))) { best = s; far = out(s); ways = w; }
  }
  return best;
}

/** A king who walks out keeps so many ways out. */
export const EXITS = 3;
/** The signs of a move on `pos`, and only those that `want` names: each costs time at the root of a search. */
export function signsOf(pos: Position, want: (sign: Sign) => boolean, walk = { hot: 2, row: 7 }, last?: LastMove): (move: Move) => Sign[] {
  const { board } = pos, side = pos.turn, enemy = (side ^ 1) as Color, home = findKing(board, side), foe = findKing(board, enemy);
  const forward = (s: number) => side ? 7 - rank(s) : rank(s);
  const hunted = new Map<number, boolean>();
  // The match decides the shape of the shelter. isAttacked checks which attackers it stops.
  const mercy = powerOf(side) === 'Mercy', ortho = mercy ? RULES.mercyAuraOrtho : RULES.holyLightShelterOrtho;
  const lit = (s: number, at: number) => apart(s, at) === 1 && (!ortho || file(s) === file(at) || rank(s) === rank(at));
  const attacked = (s: number) => { let a = hunted.get(s); if (a === undefined) hunted.set(s, a = isAttacked(board, s, enemy)); return a; };
  /** What the king sees around `at`: the squares under attack, and the ways out (a square that is not, with no man of his on it). */
  const around = (now: Uint8Array, at: number) => {
    let hot = 0, exits = 0;
    for (let s = 0; s < 64; s++) if (s !== at && apart(s, at) === 1) { if (isAttacked(now, s, enemy)) hot++; else if (!now[s] || colorOf(now[s]) === enemy) exits++; }
    return { hot, exits };
  };
  /** The king looks where he steps: at most `walk.hot` squares around him are under attack, and three ways lead out. */
  const calm = (now: Uint8Array, at: number) => { const { hot, exits } = around(now, at); return hot <= walk.hot && exits >= EXITS; };
  const heat = want('cool') && home >= 0 && forward(home) > 0 ? around(board, home).hot : 0;
  /** How many squares of the enemy's half of a mirror hold the same as their twins (both armies start alike). */
  const twins = (now: Uint8Array) => { let n = 0; for (let s = 0; s < 32; s++) { const a = now[s], b = now[s ^ 56]; if (a && b ? typeOf(a) === typeOf(b) && colorOf(a) !== colorOf(b) : a === b) n++; } return n; };
  const alike = want('mirror') ? twins(board) : 0;
  /** The enemy pieces that the king can capture from where he stands (only the original Death Touch reaches two squares ahead and back). */
  const reached = (now: Uint8Array, at: number) => {
    let n = 0;
    for (let s = 0; s < 64; s++) if (now[s] && colorOf(now[s]) === enemy && typeOf(now[s]) !== K) {
      const d = apart(s, at);
      if (d === 1 ? typeOf(now[s]) !== P : RULES.deathTouchReach && d === 2 && file(s) === file(at) && powerOf(side) === 'DeathTouch' && !now[(s + at) >> 1]) n++;
    }
    return n;
  };
  /** Friends inside the shelter, including pawns with Holy Light or the four-sided Mercy. */
  const people = (now: Uint8Array, at: number) => {
    let n = 0;
    for (let s = 0; s < 64; s++) if (now[s] && colorOf(now[s]) === side && typeOf(now[s]) !== K && (powerOf(side) === 'HolyLight' || mercy && RULES.mercyAuraPawns || typeOf(now[s]) !== P) && lit(s, at)) n++;
    return n;
  };
  const hurt = want('cover') && home >= 0 ? [...board.keys()].filter(s => board[s] && colorOf(board[s]) === side && typeOf(board[s]) !== P && typeOf(board[s]) !== K && !lit(s, home) && attacked(s)) : [];
  /** Enemy pieces that a leap through his own pawns would capture. From the dark: behind one pawn, which steps aside. */
  const aimed = (now: Uint8Array) => {
    let n = 0;
    for (let s = 0; s < 64; s++) { const kind = now[s] && colorOf(now[s]) === side ? typeOf(now[s]) : 0; if (kind !== Q && kind !== R && kind !== B) continue;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (!dx && !dy || kind === R && dx && dy || kind === B && !(dx && dy)) continue;
        let through = 0;
        for (let x = file(s) + dx, y = rank(s) + dy; x >= 0 && x < 8 && y >= 0 && y < 8; x += dx, y += dy) { const pc = now[y * 8 + x]; if (!pc) continue;
          if (colorOf(pc) === side && typeOf(pc) === P) { through++; continue; }
          if ((powerOf(side) === 'Darkness' ? through === 1 : through) && colorOf(pc) === enemy && typeOf(pc) !== P) n++;
          break; } } }
    return n;
  };
  /** His men that can be captured for nothing: attacked, and nobody of his looks there. */
  const loose = (now: Uint8Array) => { let n = 0; for (let s = 0; s < 64; s++) if (now[s] && colorOf(now[s]) === side && typeOf(now[s]) !== K && isAttacked(now, s, enemy) && !isAttacked(now, s, side)) n++; return n; };
  const free = want('roll') || want('spill') ? loose(board) : 0;
  const prey = want('chase') || want('cage') || want('bite') ? preyOf(pos) : -1, peace = prey >= 0 && !isAttacked(board, prey, side), ways = prey >= 0 && want('cage') ? waysOut(board, prey, side) : 0;
  const alone = want('unveil') || want('threat');
  const loud: number[] = [];
  if (alone) for (let s = 0; s < 64; s++) if (board[s] && colorOf(board[s]) === enemy && typeOf(board[s]) !== P && typeOf(board[s]) !== K && !isAttacked(board, s, side)) loud.push(s);
  return move => {
    const out: Sign[] = [];
    if (move.pass || move.power) return out;
    let after: Position | undefined;
    const next = () => after ??= makeMove(pos, move);
    const safe = (s: number) => !mercy || !isAttacked(next().board, s, enemy);
    const mover = moverOf(board, move, side), kind = typeOf(mover), steps = move.from !== move.to && !move.drop, quiet = !move.captures.length;
    const up = forward(move.to) - forward(move.from), reach = apart(move.from, move.to);
    if (!quiet) out.push('capture');
    if (kind === P) { if (quiet && up > 0) { out.push('pawn'); if (forward(move.to) >= 4) out.push('pawnFar'); if (up === 1 && forward(move.to) === 2) out.push('wall'); } }
    else if (kind === K) {
      if (steps && up <= 0 && heat > walk.hot && around(next().board, move.to).hot <= (up < 0 ? Math.max(walk.hot, heat - 2) : walk.hot)) out.push('cool');
      else if (steps && quiet) { if (up < 0) out.push('kingHome'); else if (up && forward(move.to) > walk.row || !calm(next().board, move.to)) out.push('kingFar'); else if (up) out.push('kingOut'); }
    }
    else if (steps) {
      if (quiet) out.push('piece');
      if (forward(move.to) >= 4 && !move.selfRemove) out.push('past');
      if (reach >= 3) out.push('far');
      if (up < 0) out.push('back'); else if (up > 0) { out.push('ahead'); if (forward(move.from) === 0) out.push('wake'); }
      // Coming home counts as much as leaving, and a swap is neither: else he would walk in and out for ever.
      if (home >= 0 && !move.swap) { const was = apart(move.from, home), is = apart(move.to, home); if (is <= 2 && is < was) out.push('guard'); else if (was <= 2 && is > 2) out.push('leave'); }
      if (foe >= 0 && apart(move.to, foe) <= 3 && apart(move.to, foe) < apart(move.from, foe) && !move.selfRemove) out.push('near');
    }
    if (want('middle') && steps && kind !== K && file(move.to) >= 2 && file(move.to) <= 5 && (forward(move.to) === 3 || forward(move.to) === 2) && !(forward(move.from) === 3 && file(move.from) >= 2 && file(move.from) <= 5)) out.push('middle');
    if (want('door') && quiet && steps && kind !== K && home >= 0 && apart(move.from, home) === 1 && forward(move.from) > forward(home) && apart(move.to, home) > 1) out.push('door');
    if (want('trade') && move.captures.length === 1 && kind !== K && kind !== P && typeOf(board[move.captures[0]]) !== P &&
      Math.abs(worth(mover) - worth(board[move.captures[0]])) <= 80 && (move.selfRemove || isAttacked(next().board, move.to, enemy))) out.push('trade');
    if (want('stepAway') && quiet && steps && kind !== K && kind !== P && attacked(move.from) && !isAttacked(next().board, move.to, enemy)) out.push('stepAway');
    if (last && steps && last.from !== last.to && move.from === (last.from ^ 56) && move.to === (last.to ^ 56)) out.push('copy');
    if (last && steps && quiet && kind !== K && move.from === last.to) { out.push('again'); if (move.to === last.from) out.push('undo'); }
    if (want('mirror') && steps && up >= 0 && forward(move.to) > 0 && twins(next().board) >= alike + 2) out.push('mirror');
    if (kind === P && steps && quiet) {
      if (up === 2 && forward(move.from) !== 1 && (!isAttacked(next().board, move.to, enemy) || isAttacked(next().board, move.to, side))) out.push('march');
      if (file(move.from) !== file(move.to)) {
        out.push('slip');
        const ahead = move.to + (side ? -8 : 8), prey = ahead >= 0 && ahead < 64 ? next().board[ahead] : 0;
        if (want('face') && prey && colorOf(prey) === enemy && (!isAttacked(next().board, move.to, enemy) || isAttacked(next().board, move.to, side))) {
          // A pawn facing a piece under Mercy cannot capture it. Check this pawn, not the whole army.
          const attacks: Move[] = [];
          genPiece(next().board, move.to, 'captures', attacks);
          // Even with a guard, moving again could expose his own king.
          if (attacks.some(m => m.captures.includes(ahead) && !inCheck(makeMove({ ...next(), turn: side }, m), side))) out.push('face');
        }
      }
      if (want('unveil') && (loud.some(s => !(apart(s, move.to) === 1 && file(s) === file(move.to)) && isAttacked(next().board, s, side)) || (foe >= 0 && apart(foe, move.to) > 1 && inCheck(next(), enemy)))) out.push('unveil');
    }
    if (kind === K && !quiet) out.push('touch');
    if (kind === K && steps && quiet) {
      if (reach === 2) out.push('stride');
      if (want('stalk') && reached(next().board, move.to) > reached(board, move.from)) out.push('stalk');
    }
    if (hurt.length && steps && quiet && kind !== P && (kind === K ? hurt.some(s => lit(s, move.to) && safe(s)) : hurt.includes(move.from) && lit(move.to, home) && safe(move.to))) out.push('cover');
    if ((want('gather') || want('scatter')) && steps && quiet && (kind !== P || powerOf(side) === 'HolyLight' || mercy && RULES.mercyAuraPawns) && home >= 0) { const more = people(next().board, kind === K ? move.to : home) - people(board, home); if (more) out.push(more > 0 ? 'gather' : 'scatter'); }
    if (prey >= 0) {
      if (move.captures.includes(prey)) out.push('bite');
      else if (quiet && steps && kind !== K && (!isAttacked(next().board, move.to, enemy) || isAttacked(next().board, move.to, side))) {
        if (peace && isAttacked(next().board, prey, side)) out.push('chase');
        else if (want('cage') && next().board[prey] === board[prey]) { const left = waysOut(next().board, prey, side); if (left <= ways - 2 || (left < ways && left <= 1)) out.push('cage'); }
      }
    }
    if (kind === P && !quiet) out.push('crack');
    if (want('pour') && kind !== P && kind !== K && steps && !move.swap && forward(move.from) <= 1 && (file(move.to) !== file(move.from) || up > 0) && !move.selfRemove && (!isAttacked(next().board, move.to, enemy) || isAttacked(next().board, move.to, side))) {
      const men = next().board; let shut = false;
      for (let r = 0; r < 8 && !shut; r++) { const code = men[r * 8 + file(move.to)]; shut = !!code && typeOf(code) === P && colorOf(code) === side; }
      if (!shut) out.push('pour');
    }
    if (want('repel') && move.captures.some(s => forward(s) <= 3)) out.push('repel');
    if (want('sortie') && kind !== P && kind !== K && forward(move.to) >= 4 && !move.selfRemove && !isAttacked(next().board, move.to, enemy)) out.push('sortie');
    if (want('spill') || want('roll')) { const more = loose(next().board) > free; if (more) out.push('spill'); else if (kind === P && quiet && up > 0) out.push('roll'); }
    if (kind === P && steps && quiet && up > 0) {
      const men = next().board, own = (s: number, code: number) => s >= 0 && s < 64 && !!men[s] && colorOf(men[s]) === side && typeOf(men[s]) === code;
      if (want('kick') && [-1, 1].some(d => { const s = move.to + (side ? -8 : 8) + d; return s >= 0 && s < 64 && apart(s, move.to) === 1 && men[s] && colorOf(men[s]) === enemy && typeOf(men[s]) !== P && typeOf(men[s]) !== G; })) out.push('kick');
      const kept = () => !isAttacked(men, move.to, enemy) || isAttacked(men, move.to, side);
      if (want('run')) {
        let clear = true;
        for (let s = 0; s < 64 && clear; s++) if (men[s] && colorOf(men[s]) === enemy && typeOf(men[s]) === P && forward(s) > forward(move.to) && Math.abs(file(s) - file(move.to)) <= 1) clear = false;
        if (clear && kept()) out.push('run');
      }
      if (want('burst') && isAttacked(men, move.to, side) && [-1, 1].some(d => { const s = move.to + (side ? -8 : 8) + d; return s >= 0 && s < 64 && apart(s, move.to) === 1 && men[s] && colorOf(men[s]) === enemy && typeOf(men[s]) !== G; })) out.push('burst');
      if (want('pair') && [-1, 1].some(d => [move.to + d, move.to + (side ? 8 : -8) + d].some(s => apart(s, move.to) === 1 && own(s, P)))) out.push('pair');
    }
    if (want('follow') && kind !== P && kind !== K && steps && up > 0) {
      const men = next().board;
      for (let s = 0; s < 64; s++) if (men[s] && colorOf(men[s]) === side && typeOf(men[s]) === P && forward(s) >= 3 && forward(s) > forward(move.to) && Math.abs(file(s) - file(move.to)) <= 1) { out.push('follow'); break; }
    }
    if (want('aim') && steps && quiet && aimed(next().board) > aimed(board)) out.push('aim');
    if (want('check') && inCheck(next(), enemy)) out.push('check');
    if (want('threat') && loud.length && quiet && loud.some(s => isAttacked(next().board, s, side))) out.push('threat');
    return out;
  };
}

/** The most that a human mistake (`Temper.bold`) may lose with your next move, in centipawns: more than a Knight or an Archer, less than a Rook. */
const MOST_LOST = 400;
/** The best that `side` can win with one move on `pos`: the prey and a promotion, less his man when you can capture it back. Nothing when the other king stands in check. */
function bestPrize(pos: Position, side: Color): { won: number; move?: Move } {
  const enemy = (side ^ 1) as Color, value = (code: number) => typeOf(code) === K ? 0 : worth(code);
  if (inCheck({ ...pos, turn: enemy } as Position, enemy)) return { won: 0 };
  // Out of his turn he has no second step, and nothing of the turn that is on.
  const seen = pos.turn === side ? pos : { ...pos, turn: side, haste: undefined, rage: undefined, free: undefined, ep: undefined } as Position;
  let best: { won: number; move?: Move } = { won: 0 };
  for (const move of legalMoves(seen)) {
    if (!move.captures.length && !move.promo || move.power || move.drop) continue;
    const mover = value(moverOf(pos.board, move, side)), now = move.promo ? SHIPPED_VALUES[move.promo] ?? mover : mover;
    const won = move.captures.reduce((sum, s) => sum + value(pos.board[s]), now - mover);
    if (won <= best.won) continue;
    const net = won - (move.selfRemove || isAttacked(makeMove(seen, move).board, move.to, enemy) ? now : 0);
    if (net > best.won) best = { won: net, move };
  }
  return best;
}
export const prizeOf = (pos: Position, side: Color): number => bestPrize(pos, side).won;
export interface Taste {
  /** The points of a move, -3 to 3. */
  points(move: Move): number;
  /** Centipawns for one point, and the most that a move of his kind may cost, on this ply. */
  cp: number;
  budget: number;
  sure?: true;
  /** How much he prefers a mistake of grade 2 (`Temper.bold`). */
  dare?: number;
  /** Is this move a mistake that a person makes (`Temper.bold`)? 2: he captures, or asks something of you. 1: a quiet move that is only too small. 0: it looks silly. Absent: every mistake is good enough. */
  human?(move: Move): 0 | 1 | 2;
  /** He never overlooks a whole move of his own kind (`Temper.eyes`). */
  sharp?: true;
  /** Where his king stands while the taste is strong (`FADED`), then -1: until then he makes no planned mistake with the king himself. */
  king: number;
}
/** At Fierce, moves with this many points or more are his kind (the prior of the search proves what they cost). */
export const OWN_KIND = 2;
/** The most points of one move: this is what he is known for (a capture of the Flame King, a copy of the Spirit King). */
export const WHOLE = 3;

export const ownPower = (king: KingName, power: PowerName | ''): boolean => !!power && KINGS[king].includes(power);
/** His temper with the power that he has in this match (`power-play.ts`): the same king, and a few habits more. */
export function temperWith(king: KingName, power: PowerName | '', skill?: SkillName): Temper {
  const own = TEMPERS[king], play = ownPower(king, power) ? POWER_PLAY[power as PowerName] : undefined;
  if (!play) return own;
  const taste = { ...own.taste };
  for (const [sign, points] of Object.entries(play.taste ?? {}) as [Sign, number][]) taste[sign] = (taste[sign] ?? 0) + points;
  const then = own.then && { ...own.then, taste: { ...own.then.taste } };
  if (then) for (const [sign, points] of Object.entries(play.then ?? play.taste ?? {}) as [Sign, number][]) then.taste[sign] = (then.taste[sign] ?? 0) + points;
  return { ...own, taste, ...(then ? { then } : {}), ...(own.eyes && play.eyes !== undefined ? { eyes: { ...own.eyes, chance: play.eyes } } : {}), ...(play.careless ? { careless: play.careless } : {}), walk: play.walk ?? own.walk, pull: own.pull * ((skill && play.pulls?.[skill]) ?? play.pull ?? 1), late: play.late ?? own.late };
}

/** The act that he is in: his taste, or his second taste (`Temper.then`). */
export function actOf(temper: Temper, pos: Position): Temper & { full?: number } {
  const { then } = temper;
  if (!then) return temper;
  const ahead = pos.turn ? 5 : 2;
  let wall = 0;
  for (let f = 0; f < 8; f++) { const code = pos.board[ahead * 8 + f]; if (code && typeOf(code) === P && colorOf(code) === pos.turn) wall++; }
  return pos.ply >= then.ply || (then.wall !== undefined && wall >= then.wall) ? { ...temper, taste: then.taste, pull: temper.pull * (then.pull ?? 1), late: then.late ?? temper.late, full: then.full } : temper;
}

/** The taste of `king` on `pos`, or undefined when he has none at this level. Points are worked out once for each move. */
export function tasteOf(pos: Position, king: KingName, skill: SkillName, last?: LastMove): Taste | undefined {
  const temper = actOf(temperWith(king, powerOf(pos.turn), skill), pos);
  const { cp, budget } = PULL[skill], pull = pullAt(pos.ply, temper.late, temper.full) * temper.pull;
  if (!cp) return;
  const { taste, walk } = temper, signs = signsOf(pos, sign => taste[sign] !== undefined, walk, last), known = new Map<Move, number>();
  const left = temper.bold && signsOf(pos, sign => sign === 'spill' || sign === 'back' || sign === 'undo', walk, last); let could: number | undefined, risk: number | undefined;
  const kinds = new Map<Move, 0 | 1 | 2>(), kindOf = (move: Move): 0 | 1 | 2 => {
    const side = pos.turn, enemy = (side ^ 1) as Color, mover = moverOf(pos.board, move, side), after = makeMove(pos, move), loses = bestPrize(after, enemy);
    // He may lose a Knight like that, but never his Queen for less, a Rook for nothing, or a pawn that promotes.
    if (loses.won + (move.selfRemove ? worth(mover) : 0) - move.captures.reduce((sum, s) => sum + worth(pos.board[s]), 0) > MOST_LOST) return 0;
    if (move.captures.length || inCheck({ ...after, turn: enemy } as Position, enemy)) return 2;
    const signs = left ? left(move) : [];
    if (signs.includes('spill') && typeOf(mover) === P) return 0;
    // He asks you something: he can win next what he could not win before. If he forgets a whole piece for it, it is at least as big, and it does not simply capture him.
    const next = bestPrize(after, side);
    if (next.won >= 100 && next.won > (could ??= prizeOf(pos, side)) + 50 &&
      (loses.won < 200 || next.won >= loses.won && !(loses.move!.captures.includes(move.to) && next.move!.captures.includes(loses.move!.from)))) return 2;
    if (signs.includes('back') || signs.includes('undo')) return 0;
    return loses.won < 200 && loses.won < (risk ??= prizeOf(pos, enemy)) + 80 ? 1 : 0;
  };
  return {
    cp: cp * pull, budget: Math.round(budget * pull), sure: temper.sure, ...(temper.eyes ? { sharp: true as const } : {}), king: pos.ply < FADED ? findKing(pos.board, pos.turn) : -1,
    ...(left ? { dare: temper.bold, human(move: Move): 0 | 1 | 2 {
      let kind = kinds.get(move);
      if (kind === undefined) kinds.set(move, kind = kindOf(move));
      return kind;
    } } : {}),
    points(move) {
      let sum = known.get(move);
      if (sum === undefined) {
        sum = 0;
        for (const sign of signs(move)) sum += taste[sign] ?? 0;
        known.set(move, sum = Math.max(-3, Math.min(3, sum)));
      }
      return sum;
    },
  };
}

/** The moves of his own kind that come nearest to the best one: at most `n`, by what they are worth to him less what they seem to cost. */
export function likedMoves(taste: Taste, rows: readonly { move: Move; loss: number }[], n: number): Move[] {
  const best: { move: Move; value: number }[] = [];
  for (const { move, loss } of rows) {
    if (loss > taste.budget) continue;
    const points = taste.points(move);
    if (points <= 0) continue;
    const value = taste.cp * points - loss, at = best.findIndex(b => value > b.value);
    if (at < 0) best.push({ move, value }); else best.splice(at, 0, { move, value });
    if (best.length > n) best.pop();
  }
  return best.map(b => b.move);
}

/**
 * When he makes a mistake, he makes his own: of the mistakes in reach, only those that fit him best stay. A king who is
 * `sure` makes no mistake of another kind while a good move that he is known for is there. Until
 * `FADED` nobody makes a mistake with the king himself: he walks where it is good, or he stays. The other rows stay as they are.
 */
export function ownMistakes<T extends { move: Move; score: number; spends?: boolean }>(taste: Taste, rows: T[], best: number, band: { slipMin: number; slipMax: number }): T[] {
  const slip = (r: T) => !r.spends && best - r.score > band.slipMin && best - r.score < band.slipMax;
  const all = rows.length;
  rows = rows.filter(r => !slip(r) || r.move.from !== taste.king || r.move.drop);
  const kind = new Map<T, number>(taste.human ? rows.filter(slip).map(r => [r, taste.human!(r.move)]) : []);
  rows = rows.filter(r => kind.get(r) !== 0);
  // The king's own mistakes are out: then one of another kind keeps him at his level.
  const slips = rows.filter(slip), sure = taste.sure && rows.length === all;
  if (!slips.length) return rows;
  const likes = (r: T) => taste.points(r.move) + (kind.get(r) === 2 ? taste.dare ?? 0 : 0), top = Math.max(...slips.map(likes));
  if (sure && Math.max(...slips.map(r => taste.points(r.move))) < WHOLE && rows.some(r => !r.spends && best - r.score <= band.slipMin && taste.points(r.move) >= WHOLE)) return rows.filter(r => !slips.includes(r));
  return rows.filter(r => !slips.includes(r) || likes(r) >= top - .5);
}

/** The one move that this king remembers: yours, when he copies it, or his own, when he does not like to go straight back or to move the same piece again. */
export const recalled = (king: KingName, last?: LastMove, own?: LastMove): LastMove | undefined => TEMPERS[king].taste.copy ? last : TEMPERS[king].taste.undo || TEMPERS[king].taste.again ? own : undefined;

/** Your last move and his own last move, also when one of you moved twice in a turn. `side`: the king who thinks now. */
export function lastMoves(history: readonly { pos: { turn: 0 | 1 }; move: Move }[], side: 0 | 1): [LastMove | undefined, LastMove | undefined] {
  const found: [LastMove | undefined, LastMove | undefined] = [undefined, undefined];
  for (let i = history.length - 1; i >= 0 && !(found[0] && found[1]); i--) if (!history[i].move.pass) found[+(history[i].pos.turn === side)] ??= history[i].move;
  return found;
}

/** Switch his temper on in the options of a search (`gameBotOptions`). `last` is your last move, `own` is his. The Gauntlet, the match server and friend games never call it. */
export function withTemper<T extends { candidates?: Readonly<{ king?: KingName; skill: SkillName; archetype?: unknown }> }>(options: T, last?: LastMove, own?: LastMove): T {
  const c = options.candidates;
  if (!c?.king || c.archetype || !PULL[c.skill].cp) return options;
  const move = recalled(c.king, last, own);
  return { ...options, candidates: Object.freeze({ ...c, temper: true, ...(move ? { last: { from: move.from, to: move.to } } : {}) }) };
}
