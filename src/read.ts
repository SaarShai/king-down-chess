import { promotionText } from './promotion-text';
import type { GameRules } from './game-rules';
import { A, B, C, G, K, L, M, N, LETTERS, O, P, Q, R, S, T, V, colorOf, file, findKing, rank, sqName, type ArcherShots, type Color, type Move, typeOf, type PieceType, type Position, type PowerName, type Rules } from './rules/engine';
import { needsArming, offered, POWER_NAME, POWER_TAG } from './powers-ui';
import { POOL } from './rules/setup';
import { describe } from './workshop/text';

type ReadRules = Pick<GameRules, 'rules' | 'legalMoves' | 'pseudoMoves' | 'nameOf' | 'theName' | 'playedDesign' | 'markKind' | 'inCheck'>;

/** The title of a piece in the plugin board context line. The web game keeps the lower-case name. */
export function pieceTitle(context: ReadRules, code: number): string {
  const name = context.nameOf(typeOf(code));
  return `${colorOf(code) ? 'Black' : 'White'} ${name[0].toUpperCase() + name.slice(1)}.`;
}

export interface Reach {
  step: Set<number>;
  take: Set<number>;
  shot: Set<number>;
  swap: Set<number>;
  push: { from: number; to: number }[];
}

/** Read ordinary legal moves from the piece's side, outside a held turn. */
export function reachOf(context: ReadRules, pos: Position, sq: number): Reach {
  const reach: Reach = { step: new Set(), take: new Set(), shot: new Set(), swap: new Set(), push: [] };
  const cell = pos.board[sq];
  if (!cell) return reach;
  const side = { ...pos, turn: colorOf(cell), haste: undefined, rage: undefined, free: undefined };
  for (const m of context.legalMoves(side).filter(m => m.from === sq && !needsArming(m) && !m.drop)) {
    if (m.to === m.from && m.captures.length) reach.shot.add(m.captures[0]);
    else if (m.shove) {
      if (!reach.push.some(p => p.from === m.shove!.from)) reach.push.push(m.shove);
    } else if (m.swap) reach.swap.add(m.to);
    else if (m.captures.length) reach.take.add(m.captures[0]);
    else reach.step.add(m.to);
  }
  return reach;
}

/** Player-facing columns for one piece under the owned rules (and `POOL`). */
type GuideRow = { moves: string; captures: string; special: string };

const ARCHER_SHOT_TEXT: Record<ArcherShots, string> = {
  classic: 'Shoots without moving: an enemy diagonally adjacent, or exactly 2 squares away orthogonally, through blockers.',
  plusDiag2: 'Shoots without moving: classic shots (diagonal-adjacent or orthogonal-2) plus any enemy exactly 2 squares away diagonally, through blockers.',
  ring2: 'Shoots without moving: any enemy on a diagonally adjacent square or anywhere on the ring 2 squares away, through blockers.',
  forward3: 'Shoots without moving: an enemy on either forward diagonal, or the square exactly 2 ahead, through blockers.',
  plusDiagFwd2: 'Shoots without moving: classic shots (diagonal-adjacent or orthogonal-2) plus either forward diagonal at distance 2, through blockers.',
  plusDiagFwd2Clear: 'Shoots without moving: classic shots (diagonal-adjacent or orthogonal-2, through blockers) plus either forward diagonal at distance 2, over an empty square.',
  fwd2NoBack: 'Shoots without moving: an enemy diagonally adjacent, exactly 2 squares ahead or to the side, or either forward diagonal at distance 2, through blockers.',
  fwd2NoSide: 'Shoots without moving: an enemy diagonally adjacent, exactly 2 squares ahead or behind, or either forward diagonal at distance 2, through blockers.',
  far2: 'Shoots without moving. It captures an enemy 2 squares away in a straight line, or 2 squares away on a forward diagonal. The shot goes over pieces.',
  over2: 'Shoots without moving: an enemy exactly 2 squares away orthogonally, or on either forward diagonal at distance 2, only over a piece on the square between.',
  nearOver2: 'Shoots without moving: an enemy diagonally adjacent, or exactly 2 squares away orthogonally or on either forward diagonal, only over a piece on the square between.',
  fwdNearOver2: 'Shoots without moving: an enemy on either forward diagonal next to it, or exactly 2 squares away orthogonally or on either forward diagonal, only over a piece on the square between.',
};

const ARCHER_READ: Record<ArcherShots, string> = {
  classic: 'Shoots near diagonals or 2 squares straight.',
  plusDiag2: 'Shoots near diagonals, 2 straight or 2 diagonally.',
  ring2: 'Shoots near diagonals or anywhere 2 squares away.',
  forward3: 'Shoots diagonally forward nearby, or 2 squares ahead.',
  plusDiagFwd2: 'Shoots near diagonals, 2 straight or diagonally ahead.',
  plusDiagFwd2Clear: 'Shoots near diagonals or 2 straight. Far forward diagonals need an empty middle.',
  fwd2NoBack: 'Shoots near diagonals; 2 ahead, sideways, diagonally forward.',
  fwd2NoSide: 'Shoots near diagonals; 2 ahead, behind, diagonally forward.',
  far2: 'Shoots 2 squares straight or diagonally forward.',
  over2: 'Shoots 2 straight or diagonally forward, only over a piece.',
  nearOver2: 'Shoots near diagonals; 2 straight or diagonally forward, only over a piece.',
  fwdNearOver2: 'Shoots nearby diagonally forward; 2 straight or diagonally forward, only over a piece.',
};

const paladinLeaves = (mode: Rules['paladinKamikaze']) => mode === 'always' ? 'Leaves the board after every capture. This includes card captures and captures with a king power.'
  : mode === 'never' ? 'Stays on the board after every capture.'
  : 'Leaves the board after it captures anything but a pawn, also with a card or a power.';

/** One guide for both the dialog table and the hover card — reads owned rules and POOL. */
export function pieceGuide(context: ReadRules, t: PieceType, side?: Color): GuideRow {
  const r = context.rules, power = side == null ? undefined : r.kings[side]?.power;
  switch (t) {
    case P:
      return {
        moves: power === 'Darkness' && r.darknessMoves ? 'Steps ahead or diagonally. 2 ahead from start row.'
          : power === 'March' && !r.marchUses ? 'Steps 1 or 2 clear squares ahead from any row.'
          : 'Moves 1 square ahead. Moves 2 from its start row.',
        captures: power === 'Darkness' && r.darknessMoves ? 'Captures only straight ahead.' : 'Captures 1 square diagonally forward.',
        special: promotionText(r.promotionSet),
      };
    case N:
      return { moves: 'Moves in an L, over any piece. Moves 2 squares, then 1 across.', captures: 'Captures by moving onto the enemy.', special: '' };
    case B:
      return { moves: 'Moves any distance diagonally.', captures: 'Captures by moving onto the enemy.', special: '' };
    case R:
      return { moves: 'Moves any distance along its row or column.', captures: 'Captures by moving onto the enemy.', special: '' };
    case Q:
      return { moves: 'Moves any distance in any direction.', captures: 'Captures by moving onto the enemy.', special: '' };
    case K:
      if (power === 'DeathTouch' && !r.deathTouchMoves) return {
        moves: 'Steps 1 to an empty square.',
        captures: 'Captures in place, even a Guard.',
        special: r.deathTouchReach ? '1 away. 2 ahead/back if clear.' : 'Reach 1 square.',
      };
      if (power === 'Mercy') return {
        moves: r.mercyNoJump ? 'Steps 1 or 2 clear squares.' : 'Steps 1–2 past friendly pieces.',
        captures: r.mercyCaptures ? 'Captures 1 square away.' : r.mercyTakesPawns ? 'Captures only pawns and Guards.' : 'Captures only Guards.',
        special: 'Only a king can capture a guard.',
      };
      if (power === 'Darkness' && r.darknessKingStep2 && !r.darknessKingStepTakes) return {
        moves: 'Steps 1 or 2 empty squares.',
        captures: 'Captures 1 square away.',
        special: 'Only a king can capture a guard.',
      };
      return {
        moves: 'Moves 1 square in any direction.',
        captures: 'Captures by moving onto the enemy.',
        special: 'Only a king can capture a guard.',
      };
    case A: {
      const step = r.archerMove === 'ortho' ? 'Moves 1 square orthogonally.'
        : r.archerMove === 'fwdBack' ? 'Moves 1 square ahead or back.'
        : 'Moves 1 square in any direction.';
      return {
        moves: step,
        captures: ARCHER_SHOT_TEXT[r.archerShots],
        special: 'Its step never captures. ' + (r.archerChecks ? 'Gives check the same way it shoots.' : 'Cannot capture a king or give check.'),
      };
    }
    case L: {
      const die = paladinLeaves(r.paladinKamikaze);
      const check = r.paladinChecks
        ? 'Can capture a king (gives check).'
        : 'Cannot capture a king (never gives check).';
      const promo = r.promotionSet === 'anyNonKing' || r.promotionSet === 'anyNonKingNoGuard';
      const draw = POOL.includes('L')
        ? 'It is in the random draw.'
        : promo
          ? 'Not in the random draw. Custom setup, FEN, and promotion can still use it.'
          : 'Not in the random draw. Custom setup and FEN can still place it. A pawn does not promote to it.';
      return {
        moves: 'Moves like a queen. Jumps friendly pieces.',
        captures: 'Captures by moving onto the enemy.',
        special: `${check} ${die} ${draw}`,
      };
    }
    case G:
      return {
        moves: 'Steps to empty squares beside it.',
        captures: 'Cannot capture.',
        special: 'Only a king can capture it.',
      };
    case M: {
      const long = r.maesterLongSwap
        ? ' It can swap with your king at any distance if both are on your first row.'
        : '';
      const any = r.maesterSwapAny ? ' Swaps with any friendly piece anywhere.' : '';
      return {
        moves: 'Moves 1 square in any direction.',
        captures: 'Captures an adjacent enemy.',
        special: `Swap with a friendly neighbour. A swap never puts a pawn on rank 1 or 8.${long}${any}`,
      };
    }
    case S: {
      const step = r.beastMove === 'forward' ? 'Moves 1 square straight ahead, empty only.'
        : r.beastMove === 'diagFwdBack' ? 'Steps on four diagonals, empty squares only.'
        : 'Steps to empty squares beside it.';
      let take: string;
      if (r.beastCapture === 'diagForward') take = 'Captures on either forward diagonal.';
      else if (r.beastCapture === 'diagonal') take = 'Captures on any of the four diagonals.';
      else take = r.beastCaptureForward
        ? 'Captures on any square next to it.'
        : 'Captures on any square next to it, but not straight ahead.';
      return {
        moves: step,
        captures: take,
        special: !r.beastChains || r.beastChainMax === 1 ? 'One capture per move.'
          : `${beastSummary(r)} Select each enemy from the new square. A chain cannot continue onto a king. Stop when your king is safe.`,
      };
    }
    case O: {
      const shove = r.ogreMode === 'push'
        ? 'The Ogre steps into its place.'
        : 'The Ogre stays in place.';
      return {
        moves: 'Moves 1 square in any direction.',
        captures: 'Captures an enemy beside it, except a Guard.',
        special: `It can push a neighbour 1 square away. ${shove} It can push a Guard, but not a king. A push captures nothing and never puts a pawn on rank 1 or 8.`,
      };
    }
    case C:
      return {
        moves: 'Moves like a rook. Never captures by moving.',
        captures: 'Lobs along a rank or file over one enemy screen and captures the first piece beyond it.',
        special: '',
      };
    case V:
      return {
        moves: 'Moves like a knight. After a capture it can step one square onto an empty square as part of the same move.',
        captures: 'Captures like a knight; the step after never captures.',
        special: 'Select the enemy piece, then the landing square.',
      };
    case T: {
      // A design in the slot (ticket 17): the Workshop's own sentences for it.
      const d = context.playedDesign(), t = d && describe(d);
      if (t) return { moves: `Moves ${t.moves}`, captures: t.takes.startsWith('Shoots') ? t.takes : `Captures ${t.takes}`, special: t.special.join(' ') };
      return {
        moves: 'Moves 1 square in any direction. On a capital square (d4 e4 d5 e5) it moves and captures like a queen.',
        captures: 'Captures by moving onto the enemy.',
        special: '',
      };
    }
    default:
      return { moves: '', captures: '', special: '' };
  }
}


function beastSummary(r: Pick<Rules, 'beastChains' | 'beastChainMax'>): string {
  if (!r.beastChains || r.beastChainMax === 1) return 'One capture per move.';
  return r.beastChainMax ? `Can capture up to ${r.beastChainMax} times per turn.` : 'Can capture again from each new square.';
}

/** A short rule sentence for the fixed read line. */
export function readText(context: ReadRules, pos: Position, sq: number): string {
  const code = pos.board[sq];
  if (!code) return '';
  const t = typeOf(code), r = context.rules;
  const special: Partial<Record<PieceType, string>> = {
    [A]: ARCHER_READ[r.archerShots],
    [L]: r.paladinJumpsFriends ? 'Jumps friendly pieces.' : 'Moves like a queen.',
    [G]: r.guardImmune ? 'Only a king can capture it.' : pieceGuide(context, G).captures,
    [M]: 'Swaps places with a friendly piece.',
    [S]: beastSummary(r),
    [O]: 'Can push a neighbour.',
    [C]: 'Captures beyond an enemy piece.',
    [V]: 'Can step after a capture.',
    ...(!context.playedDesign() && { [T]: 'Moves like a queen on capital squares.' }),
    [P]: r.kings[colorOf(code)]?.power === 'Darkness' && r.darknessMoves ? 'Steps diagonally too. Captures straight ahead.' : pieceGuide(context, P, colorOf(code)).moves,
    [K]: pieceGuide(context, K, colorOf(code)).moves,
  };
  const first = special[t] ?? pieceGuide(context, t).moves.split(/(?<=[.!?])\s/)[0];
  const states = pieceStates(context, pos, sq);
  return `${context.nameOf(t)} · ${first}` + (states.length ? `\n${states.join(' · ')}` : '');
}

/** Kind and words of an enemy move that chess does not have, for the Beginner notes (option A). */
export function teachNote(pre: Position, m: Move, r: Pick<Rules, 'archerShots' | 'ogreMode' | 'paladinKamikaze' | 'beastChains' | 'beastChainMax'>): [string, string] | undefined {
  const t = typeOf(pre.board[m.from]), lower = (s: string) => s[0].toLowerCase() + s.slice(1);
  if (t === A && m.to === m.from && m.captures.length) return ['shot', `Their archer stayed put. It ${lower(ARCHER_READ[r.archerShots])}`];
  if (t === O && m.shove) return ['shove', `Their ogre pushed a piece 1 square and ${r.ogreMode === 'push' ? 'stepped into its place' : 'stayed in place'}.`];
  if (t === S && m.captures.length > 1) return ['chain', `Their Beast captured ${m.captures.length} pieces. It ${lower(beastSummary(r))}`];
  if (t === L && m.selfRemove) return ['leave', `Their paladin ${lower(paladinLeaves(r.paladinKamikaze))}`];
  if (t === M && m.swap) return ['swap', 'Their maester swapped places with one of their pieces.'];
}

/** Live state words, also used for a refused move. */
export function pieceStates(context: ReadRules, pos: Position, sq: number): string[] {
  const code = pos.board[sq], states: string[] = [];
  if (!code) return states;
  for (const by of [0, 1] as const) {
    const mark = pos.marks?.[by];
    if (!mark || mark.left === 0) continue;
    const kind = context.markKind((by ^ 1) as Color, by, mark.ward);
    if (kind === 'frozen' && (mark.sq === sq || mark.ring?.includes(sq)) && colorOf(code) !== by) states.push('Frozen');
    if (kind === 'warded' && colorOf(code) === by && (mark.all || mark.sq === sq)) states.push('Ice Wall');
  }
  return states;
}

/** Why a tap on `to` did not play a move for the piece on `from` (only exported engine functions). */
export function whyNot(context: ReadRules, pos: Position, from: number, to: number, tag: string | null = null, bites: readonly number[] = []): string {
  const mover = pos.board[from], target = pos.board[to];
  if (bites.length && typeOf(mover) === S && target && typeOf(target) === K) return 'A bite chain cannot capture a king.';
  if (pieceStates(context, pos, from).includes('Frozen')) return 'Frozen: it cannot move this turn.';
  if (pieceStates(context, pos, to).includes('Ice Wall')) return 'Ice Wall: nothing can capture it now.';
  if (target && colorOf(target) !== colorOf(mover)) {
    if (tag === 'strike' && !context.rules.strikeCaptures) return 'Strike cannot capture this turn.';
    const quietHaste = !context.rules.hasteCaptures || context.rules.hasteSecond === 'quiet';
    if ((tag === 'haste' && !context.rules.hasteCaptures) || (pos.haste !== undefined && pos.rage === undefined && quietHaste)) return 'Haste cannot capture this turn.';
  }
  if (target && colorOf(target) !== colorOf(mover) && typeOf(target) !== K) {
    const side = colorOf(target), power = context.rules.kings[side]?.power, king = findKing(pos.board, side);
    const df = Math.abs(file(to) - file(king)), dr = Math.abs(rank(to) - rank(king));
    const beside = king >= 0 && Math.max(df, dr) === 1;
    if (power === 'HolyLight' && beside && context.rules.holyLightShelter && (!context.rules.holyLightShelterOrtho || df === 0 || dr === 0)) {
      return 'Holy Light: this piece cannot be captured.';
    }
    if (power === 'Mercy' && beside && context.rules.mercyAura && (!context.rules.mercyAuraOrtho || df === 0 || dr === 0)) {
      const pawn = typeOf(mover) === P;
      if (context.rules.mercyAuraPawns && pawn) return 'Mercy: pawns cannot capture beside this king.';
      if (!context.rules.mercyAuraPawns && context.rules.mercyAuraPawnsTake && !pawn) return 'Only a pawn can capture beside Mercy.';
      if (!context.rules.mercyAuraPawns && !context.rules.mercyAuraPawnsTake) return 'Mercy: nothing can capture beside this king.';
    }
  }
  // Only the moves a click can reach (candidates()): an unarmed power move is not "a move into check".
  if (context.pseudoMoves(pos).some(m => m.from === from && offered(m, tag) && (m.shove?.from ?? m.captures[0] ?? m.to) === to)) {
    return 'That leaves your king in check.';
  }
  if (context.rules.guardImmune && target && typeOf(target) === G && colorOf(target) !== pos.turn && typeOf(mover) !== K) return 'Only a king can capture a guard.';
  return `${context.theName(typeOf(mover), 'The')} cannot ${target ? `capture ${context.theName(typeOf(target))} on` : 'reach'} ${sqName(to)}.`;
}

/** A read keeps the move role; a movable friend takes that role. */
export function readTap(pos: Position, sq: number, selected: number | null, inspected: number | null, canMove: boolean) {
  const code = pos.board[sq];
  if (canMove && !code) return { selected: null, inspected: null };
  if (canMove && code && colorOf(code) === pos.turn) return { selected: selected === sq ? null : sq, inspected: null };
  return { selected, inspected: code && inspected !== sq ? sq : null };
}

/** Refusals keep the move role; a bite chain waits for its next marked tap. */
export function unmarkedTap(context: ReadRules, pos: Position, sq: number, selected: number | null, inspected: number | null, pending: number[], tag: string | null = null) {
  if (pending.length) return { selected, inspected, pending, notice: 'Select a marked piece, or stop here.' };
  const next = readTap(pos, sq, selected, inspected, true);
  const enemy = pos.board[sq] && colorOf(pos.board[sq]) !== pos.turn;
  let notice = selected != null && (!pos.board[sq] || enemy) ? whyNot(context, pos, selected, sq, tag) : '';
  if (next.selected != null && next.selected !== selected && !context.legalMoves(pos).some(m => m.from === next.selected && offered(m, tag))) {
    // An armed power names itself, so the player knows to choose another piece or cancel (playtest F-103).
    const power = tag && (Object.keys(POWER_TAG) as PowerName[]).find(name => POWER_TAG[name] === tag);
    notice = pieceStates(context, pos, sq).includes('Frozen') ? 'Frozen: it cannot move this turn.'
      : power ? `${POWER_NAME[power]} cannot move ${context.theName(typeOf(pos.board[sq]), 'this')}.`
      // In check, name the check so the player looks for a piece that can stop it (playtest smoke-01).
      // A piece with a move that needs an armed power can still stop the check: it keeps the plain line.
      : context.inCheck(pos) && !context.legalMoves(pos).some(m => m.from === sq) ? (typeOf(pos.board[sq]) === K ? 'Your king is in check and has no safe square. Stop the check another way.'
        : `Your king is in check. ${context.theName(typeOf(pos.board[sq]), 'This')} cannot stop the check.`)
      : `${context.theName(typeOf(pos.board[sq]), 'This')} has no legal move.`;
  }
  return { ...next, pending: [], notice };
}

/** Chess pieces always; fairies in POOL or the fixed set A L G M S O. */
export function guideTypes(pos: Position): PieceType[] {
  const always = new Set<PieceType>([P, N, B, R, Q, K, A, L, G, M, S, O]);
  for (const ch of POOL) {
    const t = LETTERS.indexOf(ch) as PieceType;
    if (t > 0) always.add(t);
  }
  for (const p of pos.board) if (p) always.add(typeOf(p));
  return [...always].sort((a, b) => a - b);
}
