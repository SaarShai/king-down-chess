import { A, B, G, K, L, M, N, O, P, Q, R, S, TAG_POWER, colorOf, file, piece, rank, sqName, typeOf, type Color, type Move } from '../../../rules/engine';
import { boardStates } from '../../../render/effects/states';
import { armKey, targetOf, type DraftTurn } from '../turn';
import { powerRefusal } from '../power-refusal';
import { cardName } from '../../../powers-ui';
import { pieces, targetCue, text } from '../texts';
import { missingChessRule } from '../field-guide/chess-rule';

const lines = {
  power: 'A power prevents that move.',
  armed: 'Tap a marked square.',
  frozen: 'Frozen for this turn.',
  'no-moves': 'No move now',
  path: 'This piece cannot move there.',
  'in-check': 'Choose a move that keeps your King safe.',
  'not-yours': 'Tap a piece of yours.',
  guard: 'Only a King can capture a Guard.',
  'card-used': 'You used this card.',
  'not-in-preview': 'Not in this preview.',
  'not-your-turn': 'Wait for your turn.',
} as const;
const general = 'It cannot move now.';

export type Refusal = { code: keyof typeof lines; line: string };
export type HelpTap =
  | { kind: 'board'; square: number; source: number | null }
  | { kind: 'card'; index: number; key: string }
  | { kind: 'end' };

const reason = (code: Refusal['code'], line: string = lines[code]): Refusal => ({ code, line });

/** What stops each piece type when no square, capture, swap or push is open to it. */
const shut: Record<number, string> = {
  [P]: 'A piece blocks this pawn, and it has nothing to capture.',
  [N]: 'Every square it can jump to is blocked.',
  [B]: 'Pieces block every diagonal.',
  [R]: 'Its row and column are blocked.',
  [Q]: 'Pieces block it on every side.',
  [K]: 'Every square around him is blocked.',
  [A]: 'No empty square next to it, and no enemy in shooting range.',
  [S]: 'No empty square next to it, and no enemy it can capture.',
  [G]: 'No empty square next to it. A Guard never captures.',
  [M]: 'No empty square next to it, and nothing to capture or swap with.',
  [O]: 'No empty square next to it, and nothing it can capture or push.',
  [L]: 'No empty square it can reach, and no enemy it can capture.',
};

const noShot = 'No empty square next to it, and no enemy it can shoot.';

/** Why a piece of the side to move has no move of its own now. Each line states only what the rules and the board show. */
export function blockedReason(draft: DraftTurn, square: number): string {
  const context = draft.game.context, pos = draft.now, type = typeOf(pos.board[square]), side = pos.turn;
  if (boardStates(context, draft.position).some(state => state.kind === 'freeze' && state.sq === square)) return lines.frozen;
  // A power or a card can still move this piece out of the check, so the line does not rule it out.
  if (context.inCheck(pos) && draft.legal.some(move => !move.pass && (move.from === square || move.swap && move.to === square))) return lines['in-check'];
  const own = context.pseudoMoves(pos).filter(move => move.from === square && !move.pass && !armKey(move));
  if (context.inCheck(pos)) return type === K
    ? `Your King has no safe square. ${draft.legal.some(move => !move.pass && pos.board[move.from] && colorOf(pos.board[move.from]) === side) ? 'Another piece must stop the check.' : 'Stop the check another way.'}`
    : `Your King is in check. This piece cannot stop the check.`;
  if (own.length) return own.every(move => context.inCheck({ ...context.makeMove(pos, move), turn: side }))
    ? type === K ? 'Every move puts it under attack.' : 'If it moves, your King is in check.' : general;
  // In a second move the power limits which piece moves (`rage` 3: a Rally). The squares around this one are not the cause.
  if (pos.haste !== undefined) return pos.rage === 3 ? square === pos.haste ? 'It has moved. Another piece can move now.' : general
    : square === pos.haste ? general : 'Only the piece that just moved can move again.';
  // The squares that the line of this type speaks about: none of them may be empty.
  const step = (dx: number, dy: number) => {
    const x = square % 8 + dx, y = (square >> 3) + dy;
    return x < 0 || x > 7 || y < 0 || y > 7 ? [] : [x + y * 8];
  };
  const straight = [[1, 0], [-1, 0], [0, 1], [0, -1]], diagonal = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ahead = side ? -1 : 1;
  const darkness = type === P && context.rules.kings[side]?.power === 'Darkness';
  const steps = type === P ? [[0, ahead], ...(darkness ? [[1, ahead], [-1, ahead]] : [])]
    : type === N ? [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]
    : type === B ? diagonal : type === R ? straight : [...straight, ...diagonal];
  if (steps.some(([dx, dy]) => step(dx, dy).some(sq => !pos.board[sq]))) return general;
  if (darkness) return 'Pieces block this pawn, and it has nothing to capture.';
  // An enemy can stand in range and still be safe from the shot, for example a Guard.
  if (type === A && [...[[2, 0], [-2, 0], [0, 2], [0, -2]], [2, 2 * ahead], [-2, 2 * ahead]]
    .some(([dx, dy]) => step(dx, dy).some(sq => pos.board[sq] && colorOf(pos.board[sq]) !== side))) return noShot;
  return shut[type] ?? general;
}

/** Only other pieces and the edge stop it: no check, freeze or second move. */
export const shutIn = (type: number, why: string) => why === shut[type] || type === A && why === noShot;

/** An empty destination was refused. Explain that path without ruling out the piece's other moves. */
function pathReason(draft: DraftTurn, from: number, to: number) {
  const { board, turn } = draft.now, { rules } = draft.game.context;
  const type = typeOf(board[from]);
  const dx = file(to) - file(from), dy = rank(to) - rank(from);
  // A Mercy king steps up to two squares in a line. Like the Paladin, it passes its own pieces and no enemy.
  const strides = type === K && rules.kings[turn]?.power === 'Mercy' && Math.max(Math.abs(dx), Math.abs(dy)) === 2 && [dx, dy].every(d => d % 2 === 0);
  if (type !== B && type !== R && type !== Q && type !== L && !strides) return;
  const diagonal = Math.abs(dx) === Math.abs(dy), straight = !dx || !dy;
  if (type === B && !diagonal) return 'The Bishop moves diagonally.';
  if (type === R && !straight) return 'The Rook moves along a row or column.';
  if (!diagonal && !straight) return `The ${pieces[type].name} moves straight or diagonally.`;
  const step = Math.sign(dx) + 8 * Math.sign(dy);
  const leap = rules.kings[turn]?.power === 'Leap' && rules.leapUses === 0;
  for (let at = from + step; at !== to; at += step) {
    const code = board[at];
    if (!code || (leap && code === piece(P, turn)) || (type === L || strides) && colorOf(code) === turn) continue;
    const blocker = `${pieces[typeOf(code)].name} on ${sqName(at)}`, own = colorOf(code) === turn;
    // The path is shut for the plain move only: a Leap or a Hop that is legal now passes this piece.
    const jump = draft.legal.find(move => move.from === from && move.to === to && !move.via && (move.power === 'leap' || move.power === 'vault'));
    if (jump) return `Use ${jump.power === 'leap' ? 'Leap' : 'Hop'} to jump over ${own ? 'your' : 'their'} ${blocker}.`;
    return `${own ? 'Your' : 'Their'} ${blocker} blocks the path.`;
  }
}

/** A chess move that King Down does not have, tried by a player who knows chess: castling, or en passant. */
function chessHabit(draft: DraftTurn, from: number, to: number) {
  const { board, turn } = draft.now, type = typeOf(board[from]), home = turn ? 7 : 0;
  if (draft.game.context.rules.classicChess) return;
  const dx = file(to) - file(from), dy = rank(to) - rank(from);
  if (type === K && !dy && Math.abs(dx) === 2 && rank(from) === home
    && board.some((code, sq) => code === piece(R, turn) && rank(sq) === home && Math.sign(file(sq) - file(from)) === Math.sign(dx))) return missingChessRule('piece/K');
  if (type === P && Math.abs(dx) === 1 && dy === (turn ? -1 : 1) && rank(from) === (turn ? 3 : 4) && board[from + dx] === piece(P, (turn ^ 1) as Color)) return missingChessRule('piece/P');
}

/** Could the piece on `source` act on `square` now, but for the safety of its own king? A pinned Ogre push, for example. */
export function unsafeTarget(draft: DraftTurn, source: number, square: number): boolean {
  const context = draft.game.context, pos = draft.now, type = typeOf(pos.board[source]);
  return context.pseudoMoves(pos).some(move => !move.pass && move.from === source && armKey(move) === draft.armed
    && (type === S && move.captures.length ? move.captures[0] : targetOf(move)) === square
    && context.inCheck({ ...context.makeMove(pos, move), turn: pos.turn }));
}

/** A piece type that a card or power never moves. Any other piece can use it on a later turn, so its line says "now". */
function never(id: string, type: number): boolean {
  if (id === 'March' || id === 'MorphP' || id === 'Sacrifice') return type !== P;
  if (id === 'Leap' || id === 'Vault') return type !== R && type !== B && type !== Q;
  if (id === 'Haste' || id === 'Rally') return false;
  return type === K || type === P && id !== 'Flight' || type === G && (id === 'Burn' || id === 'FireStarter');
}

/** An armed card or power refuses a square: say who can use it, how to make the ordinary move, or the next step again. */
function armedReason(draft: DraftTurn, player: Color, source: number | null, square: number): string | undefined {
  const { armed, armedMoves } = draft, context = draft.game.context, pos = draft.now, target = pos.board[square];
  const id = armed === 'mirrorb' ? 'MirrorB' : TAG_POWER[armed as keyof typeof TAG_POWER];
  if (!armed || !id || !armedMoves.length || draft.chain) return;
  if (armed === 'firewall') return 'Tap your King to use Firewall.';
  if (armed === 'ward') return target === piece(K, player) ? 'Ice Wall cannot protect a King.' : 'Tap one of your pieces.';
  if (source != null && source !== square && !pos.free && pos.haste === undefined
    && context.legalMoves(pos).some(move => !move.pass && !armKey(move) && move.from === source
      && (typeOf(pos.board[source]) === S && move.captures.length ? move.captures[0] : targetOf(move)) === square)) {
    return `Cancel the ${context.rules.hands[player].length ? 'card' : 'power'} to move here.`;
  }
  if (id === 'Flight' && source != null && pos.board[source] === piece(P, player) && !target && rank(square) === (player ? 7 : 0))
    return 'A pawn cannot land on your first row.';
  // A move that this card gives, but that leaves the King in check, keeps its own reason.
  const gives = (from: number | null) => context.pseudoMoves(pos).some(move => move.from === from && armKey(move) === armed);
  if (target && colorOf(target) === player && armedMoves.some(move => pos.board[move.from] && colorOf(pos.board[move.from]) === player)) {
    return gives(square) ? undefined : never(id, typeOf(target)) ? `This piece cannot use ${cardName(id)}.` : `It cannot use ${cardName(id)} now.`;
  }
  return gives(source) && unsafeTarget(draft, source!, square) ? undefined : targetCue(id, armedMoves, pos, source, player);
}

/** Call before the tap changes the draft. A preview restriction is optional. */
export function refusalReason(
  { draft, player, inputLocked, previewBlocked, lockedLine, stagedLine = text.staged }: { draft: DraftTurn; player: Color; inputLocked?: boolean; previewBlocked?: boolean; lockedLine?: string; stagedLine?: string },
  tap: HelpTap,
): Refusal | null {
  if (draft.game.status !== 'playing') return null;
  // `lockedLine` names a lock that is not the other side's turn, for example an online move time that ran out.
  if (draft.base.turn !== player || inputLocked) return reason('not-your-turn', lockedLine);
  if (previewBlocked) return reason('not-in-preview');
  const context = draft.game.context, pos = draft.now;
  const checked = () => context.inCheck(pos);
  // Nothing is on the board yet, or a Beast must go on: the player does have a move, so "No move now" would be false.
  if (tap.kind === 'end') return draft.canFinish ? null : checked() ? reason('in-check') : reason('no-moves', draft.chain ? text.mustContinue : 'Move first.');

  if (tap.kind === 'card') {
    if ((draft.base.used?.[player] ?? 0) & (1 << tap.index)) return reason('card-used');
    if (draft.armed === tap.key || draft.armable(tap.key)) return null;
    if (draft.length) {
      const playedFreeze = draft.steps.some(step => step.move.power === 'freeze');
      const line = playedFreeze ? `You played Freeze. ${text.undo} to play a card.`
        : draft.steps.some(step => !step.move.power) || draft.chain ? `You moved. ${text.undo} to play a card.` : 'One card per turn.';
      return reason('card-used', line);
    }
    if (checked()) return reason('in-check', tap.key === 'freeze' ? 'Freeze cannot stop a check.'
      : tap.key === 'firewall' || tap.key === 'ward' ? 'Not while you are in check.' : 'This card cannot stop the check.');
    // An always-on March king already gives each double step as a plain move, so the March card has none of its own.
    if (tap.key === 'march' && context.rules.kings[player]?.power === 'March' && context.rules.marchUses === 0) return reason('no-moves', 'Your King’s March already makes this move.');
    if (tap.key === 'march' && !pos.board.some((code, square) => code === piece(P, player) && rank(square) !== (player ? 6 : 1))) {
      return reason('no-moves', 'March is for a pawn that left its start row.');
    }
    return reason('no-moves');
  }

  // The waiting move is the cause, not the piece under the tap.
  if (!draft.open && !draft.chain) return reason('no-moves', stagedLine);
  const { square, source } = tap;
  const target = draft.position.board[square];
  const enemy = !!target && colorOf(target) !== player;
  const frozen = (sq: number) => boardStates(context, draft.position).some(state => state.kind === 'freeze' && state.sq === sq);
  if (source != null && draft.at(source, square).length) return null;
  if (draft.armed === 'freeze') {
    if (draft.armedMoves.some(move => move.from === square)) return null;
    if (enemy && typeOf(target) === K) return reason('not-yours', 'Not the King.');
    if (enemy && frozen(square)) return reason('frozen', 'It is frozen already.');
    if (!enemy) return reason('not-yours', 'Choose an enemy piece.');
    return reason(checked() ? 'in-check' : 'no-moves', checked() ? 'Freeze cannot stop a check.' : undefined);
  }

  if (source === square && !draft.chain && !draft.armed) return null;
  if (!draft.chain && draft.options(square).length) return null;
  const actor = enemy || !target || draft.chain ? source : square;
  if (actor != null && !draft.chain && frozen(actor)) return reason('frozen');
  const step = armedReason(draft, player, source, square);
  if (step) return reason('armed', step);
  const type = source == null ? null : typeOf(pos.board[source]);
  const matches = (move: Move) => !move.pass && move.from === actor && armKey(move) === draft.armed
    && (actor !== source || (draft.chain
      ? draft.captures.every((sq, i) => move.captures[i] === sq) && move.captures[draft.captures.length] === square
      : (type === S && move.captures.length ? move.captures[0] : targetOf(move)) === square));
  // A push can expose the King even when its target is protected from capture.
  const unsafe = actor != null && context.pseudoMoves(pos).some(move => matches(move)
    && context.inCheck({ ...context.makeMove(pos, move), turn: pos.turn }));
  if (unsafe && actor !== square) return reason('in-check');
  if (enemy && type != null && type !== K && typeOf(target) === G && context.rules.guardImmune) return reason('guard');

  const power = source != null && (enemy || !target) && powerRefusal(draft, source, square);
  if (power) return reason('power', power);
  // `checked` reads the board before the chain. A chain that may end here has already stopped the check.
  if (actor != null && (checked() && !(draft.chain && draft.canFinish) || unsafe)) {
    if (actor === square && !draft.chain && !draft.armed && pos.board[actor]
      && !context.legalMoves(pos).some(move => move.from === actor)) return reason('in-check', blockedReason(draft, actor));
    return reason('in-check');
  }
  // In a chain only this Beast can act, so another enemy piece gets the line of the chain below.
  if (enemy && !draft.chain) {
    if (source == null) return reason('not-yours');
    if (type === A && context.rules.archerShots === 'far2' && !draft.armed) {
      const distance = Math.max(Math.abs(file(square) - file(source)), Math.abs(rank(square) - rank(source)));
      return reason('path', distance === 2 ? 'No shot there.' : 'Shoot 2 squares.');
    }
    return reason('path', 'No move there.');
  }
  if (!target && source != null && !draft.chain && !draft.armed && pos.haste === undefined) {
    return reason('path', pathReason(draft, source, square) ?? chessHabit(draft, source, square) ?? (draft.options(source).length ? 'Not there. Tap a marked square.' : undefined));
  }
  // The second move of Haste or Rally, or a Beast chain: the piece can go on, but not here.
  if ((draft.chain || !target) && source != null && !draft.armed && draft.options(source).length) return reason('no-moves', 'Tap a marked square.');
  return actor != null || draft.armed ? reason('no-moves', draft.chain ? stagedLine : undefined) : null;
}
