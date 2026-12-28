import { GameRules } from '../../game-rules';
import { pieceGuide } from '../../read';
import { A, G, K, KINGS, L, M, O, P, S, type Color, type PieceType, type PowerName, type Position } from '../../rules/engine';
import type { CardName } from '../../rules/rules';
import { CARD_CATALOG, type ReleasedCardId } from '../../content/cards';
import { cardName, cardText, powerText, POWER_NAME, usesAllowed } from '../../powers-ui';
import { cardLine, pieceRule, pieces, powerLine, text } from './texts';
import type { DraftTurn } from './turn';
import { learningNotes } from './learning-content';
import { pieceArt } from './piece-art';
export { diagramFor } from './learning-diagrams';
export type LearnSubject = { kind: 'piece'; type: PieceType } | { kind: 'power'; id: PowerName } | { kind: 'card'; id: CardName };
export const subjectKey = (subject: LearnSubject) => `${subject.kind}:${subject.kind === 'piece' ? subject.type : subject.id}`;
export const newPieces = new Set<number>([A, S, G, M, O, L]);
const complete = (line: string) => `${line[0].toUpperCase()}${line.slice(1).replace(/\.$/, '')}.`;
export const freeActionFollowUp = 'After this you can still move a piece. If your King is safe, you can also tap End turn.';
/** One Guide serves solo and online play, so it names the finish button of each. */
export const guideFollowUp = freeActionFollowUp.replace(text.finish, `${text.finish} or ${text.send}`);
const isFreeMark = (id: string, context: GameRules) => id === 'GiftRing' || context.rules.markFree && ['Freeze', 'IceWall', 'Firewall'].includes(id);
export function effectRule(subject: Exclude<LearnSubject, { kind: 'piece' }>, context: GameRules): string {
  if (subject.kind === 'card' && subject.id === 'March') return cardLine(subject.id);
  const line = subject.kind === 'power' ? powerText(subject.id, context.rules) : cardText(subject.id, context.rules);
  const copy = isFreeMark(subject.id, context) ? line
    .replace('; you can still move, but not capture', '. If you move a piece, it cannot capture')
    .replace('; you can still move', '')
    .replace('; the', '. The') : line;
  return complete(copy);
}
export function learningEntry(subject: LearnSubject, context: GameRules, pos?: Position, side: Color = 0, cardIndex?: number) {
  const isPiece = subject.kind === 'piece', name = isPiece ? pieces[subject.type].name : subject.kind === 'power' ? POWER_NAME[subject.id] : cardName(subject.id);
  let full: string, uses = '', king = '', short = isPiece ? pieces[subject.type].short : subject.kind === 'card' ? cardLine(subject.id) : powerLine(subject.id, context.rules);
  const power = context.rules.kings[side]?.power;
  // A Darkness king on either side removes en passant for both sides (engine genClassic; the Darkness pawns give none).
  const passant = context.rules.classicChess && !context.rules.kings.some(k => k?.power === 'Darkness');
  if (isPiece) {
    const guide = pieceGuide(context, subject.type);
    full = pieceRule(guide);
    if (subject.type === S && (!context.rules.beastChains || context.rules.beastChainMax !== 3)) short = guide.captures;
    if (subject.type === P && context.rules.kings[side]?.power === 'Darkness') full = 'Moves 1 square forward or diagonally forward, to an empty square. Captures only straight ahead. From its start row it can move 2 empty squares ahead. ' + guide.special;
    if (subject.type === P && power === 'March') {
      short = 'Moves 1 or 2 squares ahead from any row. Captures diagonally forward.';
      full = 'Moves 1 or 2 squares forward, from any row. Captures 1 square diagonally forward. ' + guide.special;
    }
    if (subject.type === P) full += ` The path must be clear. ${passant ? 'En passant is allowed.' : 'There is no en passant.'}`;
    if (subject.type === K) {
      if (power === 'Mercy' || power === 'DeathTouch') {
        full = `${power === 'DeathTouch' ? 'Moves 1 square in any direction. ' : ''}${complete(powerText(power, context.rules))} Only a King can capture a Guard.`;
        short = power === 'Mercy' ? `Moves 1 or 2 squares. Captures only pawns and Guards next to him.${context.rules.kings[side ^ 1]?.power === 'Mercy' ? '' : ' The other King can check him.'}` : powerLine(power, context.rules);
      } else if (power === 'Darkness' && context.rules.darknessKingStep2) {
        const r = context.rules;
        short = 'Moves 1 safe square, or 2 if both are empty.';
        full += ` With Darkness he can also move 2 squares in any direction, over an empty square${r.darknessKingStepSafe && !r.darknessKingStepTakes ? ' that no enemy attacks' : ''}${r.darknessKingStepTakes ? '; you can also capture there' : ' to an empty square; this move cannot capture'}.`;
      }
      full += ` Never leave him in check. ${context.rules.classicChess ? 'Castling is allowed.' : 'There is no castling.'}`;
    }
  } else {
    full = effectRule(subject, context);
    if (subject.kind === 'power') {
      king = context.rules.kings[side]?.power === subject.id ? context.rules.kings[side]!.king : Object.entries(KINGS).find(([, powers]) => (powers as readonly string[]).includes(subject.id))![0];
      const n = usesAllowed(subject.id, context.rules);
      uses = n == null || n === 0 ? 'Always on' : pos ? `${Math.max(0, n - (pos.used?.[side] ?? 0))} of ${n} left` : `${n} ${n === 1 ? 'use' : 'uses'} per match`;
    } else uses = pos && cardIndex != null && (pos.used?.[side] ?? 0) >> cardIndex & 1 ? 'Used in this match' : '1 use';
  }
  let [limits, against] = learningNotes[isPiece ? name : subject.id];
  if (subject.kind === 'power' && subject.id === 'DeathTouch' && context.rules.deathTouchReach) {
    limits = `${text.earlierRules} 2 squares away, he reaches only straight ahead and back. That reach can give check. The enemy cannot use a power or a card on him.`;
    against = 'Stay off the 2 squares ahead of him and behind him, or put a piece between.';
  }
  if (isPiece && passant) limits = limits.replace('There is no en passant.', 'En passant is allowed.');
  if (isPiece && subject.type === P && context.rules.kings[side]?.power === 'Darkness') limits += ' With Darkness it moves forward or diagonally forward, and captures only straight ahead.';
  if (isPiece && subject.type === P && context.rules.kings[side]?.power === 'March') limits += ' With March it can always move 2 squares forward, if both are empty.';
  if (isPiece && subject.type === K && short !== pieces[K].short) limits += ` ${full}`;
  if (!isPiece && subject.id === 'March' && context.rules.kings[side]?.power === 'Darkness') limits = limits.replace('Pawns still capture diagonally.', 'With Darkness, pawns capture only straight ahead.');
  if (!isPiece && subject.id === 'CrashLanding') {
    if (context.rules.guardNoCapital) limits += ' A Guard cannot land on the four centre squares.';
    if (context.rules.guardNoSecondRank) limits += ' A Guard cannot land on its own second row.';
  }
  if (!isPiece && isFreeMark(subject.id, context)) limits += ` ${freeActionFollowUp}`;
  return { key: subjectKey(subject), subject, name, short: isPiece && subject.type === P && power === 'Darkness' ? 'Darkness: also moves diagonally, but captures only straight ahead.' : short, full, limits, against, uses, king, kind: isPiece ? 'Piece' : subject.kind === 'power' ? 'King’s power' : 'Card', isNew: isPiece && newPieces.has(subject.type), art: isPiece ? pieceArt(`${subject.type === K ? 'king-spirit' : name.toLowerCase()}-${side ? 'b' : 'w'}`) : subject.kind === 'power' ? pieceArt(`king-${king.toLowerCase()}-${side ? 'b' : 'w'}`) : `/${CARD_CATALOG.find(card => card.id === subject.id)!.art}` };
}
/** Pass and a free mark do not count as the first move. The computer's actions before the player's first turn do not count. */
export function firstMinute(draft: DraftTurn, player: Color = 0): boolean {
  const real = (move: { pass?: boolean; power?: string }) => !move.pass && !['giftring', 'freeze', 'ward', 'firewall'].includes(move.power ?? '');
  const h = draft.game.history, mine = h.findIndex(entry => entry.pos.turn === player);
  return !(mine < 0 ? [] : h.slice(mine)).some(entry => real(entry.move)) && !draft.steps.some(h => real(h.move)) && !draft.captures.length;
}
const steps: Record<string, string> = {
  CrashLanding: 'Tap your piece, then the marked gap between two enemies.',
  GiftRing: 'Choose a piece to give. Then move, or select End turn.',
  Freeze: 'Tap a marked enemy. Then move a piece, or tap End turn.',
  IceWall: 'Tap a marked piece of yours. Then move a piece, or tap End turn.',
  Strike: 'Tap a marked piece, then an empty square a Queen could reach. It uses your move.',
  Haste: 'Tap a marked piece, then a marked square.',
  Flight: 'Tap a marked piece of yours, then an empty square in your half.',
  Sacrifice: 'Tap a marked pawn of yours. Choose the lost piece that replaces it.',
  March: 'Tap a marked pawn, then the square 2 ahead of it.',
  Leap: 'Tap a marked Rook, Bishop or Queen, then a marked square beyond your pawns.',
  Salvation: 'Tap a marked empty square on your first row. Choose the lost piece to return.',
  MirrorB: 'Tap a marked piece or square. Then do what the copied card says.',
  Firewall: 'Tap your King. Then move a piece, or tap End turn.',
  EarthQuake: 'Tap a marked square to push the pieces around it. Look where they land before you end your turn.',
  Burn: 'Tap a marked piece, then a marked enemy on d4, e4, d5 or e5.',
  FireStarter: 'Tap a marked piece, then a marked enemy on their first row.',
  Control: 'Tap a marked piece, then a marked square. It moves like your piece next to it.',
  Rally: 'Tap a marked piece, then a marked square. Then you can move another piece. No captures.',
  MorphP: 'Tap a marked pawn. Then choose Knight or Bishop.',
  Mimic: 'Tap a marked piece, then a marked square. It moves like another piece of yours.',
  Vault: 'Tap a marked Rook, Bishop or Queen, then a marked square beyond 1 piece.',
  Curse: 'Tap a marked enemy piece, then an empty square next to it.',
  SkyLift: 'Tap a marked piece, then the other piece to swap. They must be of different kinds.',
} satisfies Record<ReleasedCardId | Exclude<PowerName, 'HolyLight' | 'Mercy' | 'DeathTouch' | 'Darkness'>, string>; // stepLine reads it for a king power with uses too
export const stepLine = (subject: LearnSubject) => subject.kind === 'piece' ? '' : steps[subject.id] ?? '';
