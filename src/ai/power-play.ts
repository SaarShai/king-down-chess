/**
 * Each king plays to the strength of his power: the part of his temper (`tempers.ts`) that belongs to the power, behind the
 * same switch. The page selects eligible matches and powers in tempers-on.ts.
 *
 * - `moment`: a power that is spent waits for a good moment. A use that is his kind counts more than its score, another
 *   use counts less. The search adds this to the score of the move at the root, so he still finds a mate and still sees
 *   what a use loses. The search gives its true score back at the end.
 * - `taste`: extra points for the quiet moves that prepare the power, and for the moves that a power gives for ever
 *   (March, Holy Light, Mercy, Death Touch, Darkness), which carry no tag.
 *
 * Engine names: Earth is `Mud`, Sky is `Stratus`.
 */
import { K, N, P, Q, R, S, colorOf, file, findKing, genPiece, inCheck, isAttacked, makeMove, moverOf, piece, powerOf, rank, typeOf, type Color, type Move, type Position } from '../rules/engine';
import type { Game } from '../game';
import { RULES, type KingName, type PowerName } from '../rules/rules';
import type { SkillName } from './skill';
import { TEMPERS, temperWith, type LastMove, type Sign } from './tempers';
import { SHIPPED_VALUES } from './piece-values';
import { materialLead } from './bot-sight';
import { mulberry32 } from '../gauntlet/rng';

/** What a player can see of one use of a power that is spent. */
export type UseSign =
  | 'beside' // the piece lands beside the enemy king
  | 'atKing' // the piece lands two squares from the enemy king
  | 'check' // it gives check
  | 'hitsBig' // it now attacks a queen or a rook that stood in peace
  | 'hits' // it now attacks another piece that stood in peace
  | 'captures' // it captures
  | 'onward' // the piece goes ahead and lands past the middle
  | 'guard' // Freeze: the frozen piece alone guards something that he can capture
  | 'prey' // Freeze: he attacks the frozen piece itself, it cannot run, and it is worth it: nobody guards it, or it is big
  | 'trap' // Freeze: he can attack the frozen piece at once, from a square where nothing captures him
  | 'big' // Freeze: a prey or a trap that is a queen, a rook or a Beast
  | 'hunter' // Ice Wall: the walled piece can capture a guarded piece
  | 'raider' // Ice Wall: it can capture a guarded pawn, and no piece
  | 'follow' // the move after the mark: he captures the frozen piece, or the walled piece captures something that is guarded
  | 'escape' // Flight: the piece stood attacked, and lands where nothing attacks it
  | 'again' // the piece that he moved last
  | 'home' // Flight: it comes back from the enemy's half
  | 'close'; // Sacrifice: the pawn stood past the middle

export interface PowerPlay {
  /** What a player says after one match. */
  says: string;
  /** What a clever player can use. */
  weakness: string;
  /** Spent powers: how much a use that is not his kind must win more than another move, in centipawns, and what each sign of a good moment is worth. */
  /** `most`: at Friendly and Focused a good use may cost this much, not `MOMENT.most`: as much as the moves that his king likes, or they would always win. */
  moment?: { keep: number; most?: number; signs: Partial<Record<UseSign, number>> };
  /** Points added to the taste of his king, sign by sign. */
  taste?: Partial<Record<Sign, number>>;
  /** The same for his second act (`Temper.then`), when it is not `taste`. */
  then?: Partial<Record<Sign, number>>;
  /** Changes how his king walks (`Temper.walk`). */
  walk?: { hot: number; row: number };
  /** How strong his taste is with this power, beside `Temper.pull` (1). The power shows who he is too, so most kings pay less for their habits; the two of Sky pay a little more. */
  pull?: number;
  /** The same at one level where his habits cost more, instead of `pull`. */
  pulls?: Partial<Record<SkillName, number>>;
  /** Friendly: how often he sees a capture of his own kind with this power (`Temper.eyes`). */
  eyes?: number;
  /** Friendly: his dearest planned mistake with this power (`Temper.careless`). */
  careless?: number;
  /** What stays of his taste late in the match (`Temper.late`). */
  late?: number;
}

export const POWER_PLAY: Partial<Record<PowerName, PowerPlay>> = {
  Strike: { says: 'He waits, and then one piece suddenly strikes at your king or at a big piece.', weakness: 'Keep a guard beside your king: after his strike the piece stands alone.',
    moment: { keep: 60, signs: { beside: 75, atKing: 60, check: 15, hitsBig: 35, hits: 10 } }, pull: .86, pulls: { beginner: .43 } },
  Haste: { says: 'He runs at you with two steps at once.', weakness: 'He runs too far: capture the runner.',
    moment: { keep: 40, signs: { beside: 45, atKing: 40, check: 30, hitsBig: 45, hits: 25 } }, pulls: { beginner: .25 } },
  Freeze: { says: 'He freezes one of your pieces, then he comes and captures it.', weakness: 'He freezes once: keep a second guard beside your best piece.',
    moment: { keep: 60, signs: { guard: 15, prey: 85, trap: 60, big: 40, follow: 30 } }, eyes: .25, careless: 850 },
  IceWall: { says: 'The piece that captures wears a wall: you cannot capture it back.', weakness: 'The wall lasts one turn: capture that piece after it.',
    moment: { keep: 45, signs: { hunter: 100, raider: 25, follow: 30 } }, pull: .8, eyes: .1, careless: 1000 },
  Flight: { says: 'His piece flies out of your attack, or straight at one of your pieces.', weakness: 'He can fly once: chase that piece a second time.',
    moment: { keep: 90, signs: { escape: 80, again: 40, home: 20, hitsBig: 25, hits: 5, check: 25 } }, taste: { again: 1 }, pull: 1.13 },
  Sacrifice: { says: 'You capture one of his pieces, and he gives a pawn to bring it back.', weakness: 'Capture the pawns that come close: it comes back in place of one of them.',
    moment: { keep: 90, signs: { close: 100, check: 40, hitsBig: 40, hits: 20 } }, taste: { past: 1.5, near: 2, check: 1, pawn: .5, pawnFar: 2 }, pull: 1.4, pulls: { club: .6 } },
  March: { says: 'His pawns come two squares at a time, again and again.', weakness: 'Get behind his pawns: nobody is there.',
    taste: { march: 2, pawnFar: .4, roll: -.7, pair: -.8, kick: -.5, follow: -.6, wake: -.1, wall: .7 }, pull: 1, careless: 750,
    then: { march: 2, pawnFar: .4, roll: -.5, pair: -.4, kick: -.5, burst: -.6, wake: .4, wall: .4 } },
  Leap: { says: 'His pieces shoot right through his own pawns.', weakness: 'Put a pawn against his pawn: the line behind it is shut.',
    moment: { keep: 0, signs: { captures: 70, check: 60, hitsBig: 60, hits: 45, onward: 30 }, most: 75 }, taste: { aim: 2, pour: -1, piece: .7 }, pull: .9, eyes: .25, careless: 800,
    then: { aim: 2, pour: -2, piece: .3 } },
  HolyLight: { says: 'His people stand close around him, and there you cannot touch them.', weakness: 'The ring has four places: attack the ones who stand outside.',
    taste: { cover: 3, gather: 2, scatter: -2, kingOut: -1 }, pull: .5 },
  Mercy: { says: 'He can capture any piece next to him. Pawns cannot capture his friends on his four sides.', weakness: 'A pawn can still capture at his corners.',
    taste: { cover: 3, gather: 1.5, scatter: -1.5, stride: .3, kingOut: -1 }, pull: .5 },
  DeathTouch: { says: 'He walks up to your pieces, and what he touches is gone.', weakness: 'He is out in the open: check him from afar.',
    taste: { stalk: 2, touch: 2 }, walk: { hot: 2, row: 3 } },
  Darkness: { says: 'His pawns slip in front of your pieces, then capture straight ahead.', weakness: 'His pawns capture only straight ahead: walk past them.',
    taste: { face: 2, unveil: 2, stride: 1.2, slip: .5 }, walk: { hot: 1, row: 3 } },
};

/**
 * How far the moment may go at each level: the share of `keep`, and the most that a use of his own kind may cost, in
 * centipawns. No `keep` is above 90: to wait for a better moment never costs more than a pawn by his own search.
 */
export const MOMENT: Record<SkillName, { share: number; most: number; whole: number; gone: number; least: number }> = {
  beginner: { share: 1, most: 90, whole: 16, gone: 32, least: -.5 }, casual: { share: 1, most: 45, whole: 20, gone: 40, least: -.3 }, club: { share: .5, most: 15, whole: 30, gone: 60, least: 0 }, strong: { share: 0, most: 0, whole: 0, gone: 1, least: 0 },
};
/** What stays of the price: all of it until ply `whole`, nothing at ply `gone`, and then he is paid to use it, down to `least`: a power that nobody saw is no power. */
export const keepAt = (ply: number, skill: SkillName): number => { const { whole, gone, least } = MOMENT[skill]; return Math.max(least, Math.min(1, (gone - ply) / (gone - whole))); };

/**
 * The captures that his mark was made for: the frozen piece, on this turn and the next, and what the walled piece can
 * capture on this turn.
 */
export function followUps(game: Pick<Game, 'pos' | 'history' | 'legal'>): Move[] {
  const { pos, history, legal } = game, side = pos.turn;
  let i = history.length - 1;
  while (i >= 0 && history[i].pos.turn !== side) i--;
  for (; i >= 0 && history[i].pos.turn === side; i--) {
    const { power, from } = history[i].move;
    if (power === 'freeze') return legal.filter(m => !m.power && m.captures.includes(from));
    if (power === 'ward' && pos.free) return legal.filter(m => !m.power && m.from === from && m.captures.length);
  }
  return [];
}
/** The captures of his own kind that this king sees at Friendly (`Temper.eyes`), beside the few that everybody sees. Half as sharp while he is a pawn ahead. */
function withEyes<T extends { rootMoves?: readonly Move[]; candidates?: object }>(plan: T, game: Pick<Game, 'pos' | 'legal' | 'history'>): T {
  const c = plan.candidates as { king?: KingName; seed?: number } | undefined, eyes = c?.king && temperWith(c.king, powerOf(game.pos.turn)).eyes;
  if (!eyes?.chance || !plan.rootMoves) return plan;
  const { pos } = game, side = pos.turn, rng = mulberry32(((c!.seed ?? 0) ^ 0x2545f491) >>> 0), roll = Array.from({ length: 64 }, rng), chance = eyes.chance * (materialLead(pos, side) >= 100 ? .5 : 1);
  // What his last move began to attack, he does not forget one turn later.
  const own = game.history.at(-2), then = own && own.pos.turn === side && !own.move.pass ? makeMove(own.pos, own.move).board : undefined;
  const announced = (s: number) => !!then && then[s] === pos.board[s] && own!.pos.board[s] === pos.board[s] && isAttacked(then, s, side) && !isAttacked(own!.pos.board, s, side);
  const his = (m: Move) => !m.power && m.captures.some(s => announced(s) || roll[s] < chance && (eyes.on === 'pawns' ? typeOf(moverOf(pos.board, m, side)) === P : (side ? 7 - rank(s) : rank(s)) <= 3));
  return { ...plan, rootMoves: game.legal.filter(m => plan.rootMoves!.includes(m) || his(m)) };
}

/** You have just captured a man of his, and he can capture back without losing by it. Inside `scoped` only. */
export function capturesBack(game: Pick<Game, 'pos' | 'history' | 'legal'>): boolean {
  const { pos } = game, side = pos.turn, last = game.history.at(-1);
  if (!last || last.pos.turn === side || !last.move.captures.some(s => colorOf(last.pos.board[s]) === side)) return false;
  const at = last.move.to, worth = (code: number) => SHIPPED_VALUES[typeOf(code)] ?? 0;
  return game.legal.some(m => (!m.power || m.power === 'leap') && m.captures.includes(at) && (m.captures.reduce((sum, s) => sum + worth(pos.board[s]), 0) >= worth(moverOf(pos.board, m, side)) - 60 ||
    !m.selfRemove && !isAttacked(makeMove(pos, m).board, m.to, (side ^ 1) as Color)));
}

/** The page keeps the rules of a match in the match, not in `RULES`, and this plan is made on the page: so look them up there. */
function scoped<T>(game: Pick<Game, 'rules'>, plan: () => T): T {
  const prior = { ...RULES };
  try { Object.assign(RULES, game.rules); return plan(); } finally { Object.assign(RULES, prior); }
}
/** Spirit keeps the ordinary Bot. Death Touch is already too strong without a hunt. */
export const AS_TODAY: ReadonlySet<PowerName> = new Set<PowerName>(['DeathTouch', 'HolyLight', 'Mercy']);
type Plan = { rootMoves?: readonly Move[]; candidates?: Readonly<{ king?: KingName; temper?: true; last?: LastMove; gentle?: true; careless?: number; skill?: SkillName }> };
/** Friendly overlooks many captures (`seenMoves`), but not those: he made the mark for them. The plan of `withTemper` for this one move. */
export function withMemory<T extends Plan>(plan: T, game: Pick<Game, 'pos' | 'history' | 'legal' | 'rules'>): T {
  const c = plan.candidates;
  if (!c?.temper) return plan;
  const power = game.rules.kings[game.pos.turn]?.power;
  if (power && AS_TODAY.has(power)) {
    const { temper: _temper, last: _last, ...candidates } = c;
    return { ...plan, candidates: Object.freeze(candidates) };
  }
  // Most page replies have no recapture or perception check. Leave the engine rules alone for those.
  if (!c.gentle && (c.skill === 'club' || !c.king || !TEMPERS[c.king].bold)) return plan;
  return scoped(game, () => remembered(plan, game));
}
function remembered<T extends Plan>(plan: T, game: Pick<Game, 'pos' | 'history' | 'legal'>): T {
  const king = plan.candidates!.king, own = king && temperWith(king, powerOf(game.pos.turn));
  // A person captures back first. No style and no mistake for this one move: the best that he sees. Fierce finds it by himself.
  if (own?.bold && plan.candidates!.skill !== 'club' && capturesBack(game)) return { ...plan, candidates: undefined };
  if (!plan.candidates!.gentle) return plan;
  plan = withEyes(plan, game);
  const careless = own?.careless, kept = followUps(game);
  if (!kept.length) return careless && !plan.candidates!.careless ? { ...plan, candidates: Object.freeze({ ...plan.candidates, careless, margin: careless }) } : plan;
  const { gentle: _gentle, careless: _careless, ...candidates } = plan.candidates!;
  return { ...plan, candidates: Object.freeze(candidates), ...(plan.rootMoves && { rootMoves: game.legal.filter(m => plan.rootMoves!.includes(m) || kept.includes(m)) }) };
}

const apart = (a: number, b: number): number => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));
const officer = (code: number, side: number): boolean => !!code && colorOf(code) === side && typeOf(code) !== P && typeOf(code) !== K;

/** The signs of one use of a power that is spent. `legal`: every legal move on `pos`. */
export function usesOf(pos: Position, legal: readonly Move[], last?: LastMove): (move: Move) => UseSign[] {
  const { board } = pos, side = pos.turn, enemy = (side ^ 1) as Color, foe = findKing(board, enemy);
  const forward = (s: number) => side ? 7 - rank(s) : rank(s);
  const calm: number[] = [];
  for (let s = 0; s < 64; s++) if (officer(board[s], enemy) && !isAttacked(board, s, side)) calm.push(s);
  const gone = (on: Uint8Array, s: number) => { const b = on.slice(); b[s] = 0; return b; };
  /** Would the enemy capture a piece of his on `s`? */
  const held = (on: Uint8Array, s: number) => { const b = on.slice(); b[s] = piece(N, side); return isAttacked(b, s, enemy); };
  /** Without its one guard, is the enemy piece on `t` free to capture? */
  let targets: number[] | undefined, reach: Set<number> | undefined;
  const guardOf = (s: number) => {
    targets ??= [...new Set(legal.filter(m => !m.power).flatMap(m => m.captures))].filter(t => held(board, t));
    const bare = gone(board, s);
    return targets.some(t => t !== s && !held(bare, t));
  };
  /** Can his piece on `s` capture there where the enemy captures it back? */
  const hunts = (s: number, pawns: boolean) => legal.some(m => !m.power && m.from === s && m.to !== s && !m.selfRemove && m.captures.some(c => (typeOf(board[c]) === P) === pawns) && isAttacked(makeMove(pos, m).board, m.to, enemy));
  return move => {
    const out: UseSign[] = [];
    if (move.power === 'freeze') {
      if (guardOf(move.from)) out.push('guard');
      const big = [Q, R, S].includes(typeOf(board[move.from])), now = officer(board[move.from], enemy) && (big || !held(board, move.from)) && (isAttacked(board, move.from, side) ? 'prey' : trapped(move.from) ? 'trap' : '');
      if (now) { out.push(now); if (big) out.push('big'); }
      return out;
    }
    if (pos.free) { // the move after his mark
      const mark = pos.marks?.[side]?.sq;
      if (mark !== undefined && move.captures.length && (move.captures.includes(mark) || move.from === mark && !move.selfRemove && isAttacked(makeMove(pos, move).board, move.to, enemy))) out.push('follow');
      return out;
    }
    if (move.power === 'ward') { if (hunts(move.from, false)) out.push('hunter'); else if (hunts(move.from, true)) out.push('raider'); return out; }
    const after = makeMove(pos, move), kind = typeOf(moverOf(board, move, side));
    if (move.power === 'haste') return runs(after, move);
    if (move.captures.length) out.push('captures');
    landing(after.board, move, out);
    if (move.power === 'sacrifice') { if (forward(move.to) >= 4) out.push('close'); return out; }
    if (last && move.from === last.to && kind !== P) out.push('again');
    if (move.power === 'flight' && kind !== P) {
      if (isAttacked(board, move.from, enemy) && !isAttacked(after.board, move.to, enemy)) out.push('escape');
      if (forward(move.from) >= 4) out.push('home');
    }
    return out;
  };
  /** What the piece does where it lands. */
  function landing(now: Uint8Array, move: Move, out: UseSign[]): void {
    if (foe >= 0 && !move.selfRemove && apart(move.to, foe) <= 2) out.push(apart(move.to, foe) === 1 ? 'beside' : 'atKing');
    if (inCheck({ ...pos, board: now, turn: enemy }, enemy)) out.push('check');
    const hit = calm.filter(s => now[s] === board[s] && isAttacked(now, s, side));
    if (hit.some(s => typeOf(board[s]) === Q || typeOf(board[s]) === R)) out.push('hitsBig'); else if (hit.length) out.push('hits');
    if (forward(move.to) > forward(move.from) && forward(move.to) >= 4) out.push('onward');
  }
  /** Haste: the second step tells. He takes the first step for the best second one, and that one counts here. */
  function runs(after: Position, first: Move): UseSign[] {
    const second: Move[] = [];
    genPiece(after.board, first.to, 'all', second);
    let best: UseSign[] = [];
    for (const step of second) {
      if (step.captures.length || step.from === step.to) continue;
      const signs: UseSign[] = [];
      landing(makeMove({ ...after, haste: undefined, turn: side }, step).board, { ...step, from: first.from }, signs);
      if (signs.length > best.length) best = signs;
      if (best.length >= 2) break;
    }
    return best;
  }
  /** Can he attack the enemy piece on `s` with the move that follows the mark, and stand there in peace? (The frozen piece itself cannot capture him.) */
  function trapped(s: number): boolean {
    reach ??= new Set(legal.filter(m => !m.power && !m.captures.length && m.from !== m.to).flatMap(m => { const now = makeMove(pos, m).board; return calm.filter(t => now[t] === board[t] && isAttacked(now, t, side) && !isAttacked(gone(now, t), m.to, enemy)); }));
    return reach.has(s);
  }
}

/**
 * What the moment adds to the score of each use of the power, in centipawns: less than nothing for a use that is not his
 * kind. Undefined when this king has nothing to spend.
 */
export function momentOf(pos: Position, legal: readonly Move[], power: PowerName | '', skill: SkillName, last?: LastMove): ((move: Move) => number) | undefined {
  const moment = power ? POWER_PLAY[power]?.moment : undefined, { share } = MOMENT[skill];
  if (!moment || !share) return;
  const most = Math.max(MOMENT[skill].most, share === 1 ? moment.most ?? 0 : 0);
  const keep = moment.keep * share * keepAt(pos.ply, skill), signs = usesOf(pos, legal, last);
  return move => {
    // The second step of a Haste and the move after a mark: the use is paid, and a good end still counts.
    if (!move.power && (move.pass || !pos.free && (pos.haste === undefined || move.captures.length))) return 0;
    let sum = move.power ? -keep : 0;
    for (const sign of signs(move)) sum += (moment.signs[sign] ?? 0) * share;
    return Math.round(Math.min(most, sum));
  };
}
