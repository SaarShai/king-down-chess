import { boardStates } from '../../render/effects/states';
import { A, B, G, K, L, N, O, P, Q, R, S, TAG_POWER, colorOf, typeOf, type Move } from '../../rules/engine';
import { cardName, POWER_NAME } from '../../powers-ui';
import { armKey, isDirect, targetOf, type DraftTurn } from './turn';
import { powerRefusal } from './power-refusal';
import { pieces, text } from './texts';
const reasons = {
  closed: 'Your move is ready. Tap End turn, or Undo to change it.',
  source: 'Choose one of your pieces first.',
  guardTarget: 'Only a King can capture a Guard.',
  guardActor: 'The Guard never captures. Choose an empty square.',
  archer: 'The Archer captures only with a shot: 2 straight, 2 diagonally ahead.',
  ogreEdge: 'The Ogre cannot push a piece off the board.',
  ogreKing: 'The Ogre cannot push a King.',
  ogreBlocked: 'The Ogre needs an empty square behind the piece.',
  paladinKing: 'The Paladin never captures a King.',
  safety: 'That leaves your King in check. Choose another move.',
  chain: 'Tap a marked enemy next to the Beast.',
};
/** One proved cause. Pseudo membership alone does not prove a king-safety refusal. */
export function refusalForTap(draft: DraftTurn, source: number | null, square: number): string {
  if (!draft.open && !draft.chain) return reasons.closed;
  if (source == null && !draft.armed) return reasons.source;
  const rules = draft.game.context, pos = draft.now, shown = draft.position, code = source == null ? 0 : pos.board[source], target = shown.board[square];
  const states = boardStates(rules, shown), type = typeOf(code), name = pieces[type]?.name;
  const armed = draft.armed;
  const matches = (m: Move) => (source == null ? isDirect(m) && m.from === square : m.from === source) && !m.pass && (armed ? armKey(m) === armed : !armKey(m)) && (draft.chain ? draft.captures.every((q, i) => m.captures[i] === q) && m.captures[draft.captures.length] === square : (type === S && m.captures.length ? m.captures[0] : targetOf(m)) === square);
  const unsafe = rules.pseudoMoves(pos).filter(matches).some(m => rules.inCheck({ ...rules.makeMove(pos, m), turn: pos.turn }));
  if (unsafe) return reasons.safety;
  if (source != null && states.some(state => state.kind === 'freeze' && state.sq === source)) return `The ${name} is frozen this turn.`;
  // A tap on a piece of yours that has no legal action names that fact, not a target rule (check "play" fault 12).
  if (source === square && !armed && !draft.chain) return text.noMoves;
  if (draft.chain) {
    const max = rules.rules.beastChainMax;
    if (max && draft.beastCaptures >= max) return `The Beast has made all ${max} captures. Tap End turn or Undo.`;
    if (!draft.targets(source!).length) return text.staged;
    return max ? `${reasons.chain} Up to ${max} captures per turn.` : reasons.chain;
  }
  const enemy = target && colorOf(target) !== pos.turn;
  if (!armed && source != null && type === O && target && Math.max(Math.abs(square % 8 - source % 8), Math.abs((square >> 3) - (source >> 3))) === 1) {
    if (typeOf(target) === K) return reasons.ogreKing;
    const x = 2 * (square % 8) - source % 8, y = 2 * (square >> 3) - (source >> 3);
    if (x < 0 || x > 7 || y < 0 || y > 7) return reasons.ogreEdge;
    if (shown.board[x + y * 8]) return reasons.ogreBlocked;
  }
  const power = source != null && powerRefusal(draft, source, square);
  if (power) return power;
  const protection = states.find(state => state.sq === square && state.kind !== 'freeze' && enemy && !(state.exception === 'pawn' && type === P));
  if (protection) return `${protection.kind === 'ward' ? 'Ice Wall' : protection.kind === 'firewall' ? 'Firewall' : protection.kind === 'mercy' ? 'Mercy' : 'Holy Light'} protects that piece. Choose another one.`;
  // Armed effects use their action geometry before the actor's ordinary move rule.
  if (armed) {
    const active = draft.armedMoves, sample = active.find(m => source == null || m.from === source), id = sample?.power ? TAG_POWER[sample.power] : TAG_POWER[armed as keyof typeof TAG_POWER];
    const title = armed === 'mirrorb' ? 'Mirror' : id ? (id in POWER_NAME ? POWER_NAME[id as keyof typeof POWER_NAME] : cardName(id)) : 'This card';
    if (armed === 'crashlanding') return source == null ? 'Choose a marked piece of yours. No King or pawn.' : 'Tap an empty square between two enemies.';
    if (armed === 'giftring') return typeOf(target) === K ? 'You cannot give a king.' : 'Choose a marked piece of yours.';
    if (armed === 'freeze') return typeOf(target) === K ? 'Freeze does not work on a King. Tap a marked piece.' : 'Tap an enemy piece to freeze.';
    if (armed === 'ward') return typeOf(target) === K ? 'Ice Wall cannot protect a King. Tap another piece.' : 'Tap one of your pieces to protect.';
    if (source == null || !active.some(m => m.from === source)) return `${title} cannot be used there. Tap a marked square.`;
    // A Haste or Rally move can still swap or push, so its target can hold a piece.
    if ((sample?.power === 'haste' || sample?.power === 'rally') && target) return `${title} cannot capture. Tap a marked square.`;
    if (['flight', 'strike', 'mimic', 'curse'].includes(sample?.power ?? '') && target) return `${title} needs an empty square. Tap a marked one.`;
    if (sample?.power === 'burn' || sample?.power === 'firestarter') return `${title} cannot capture there. Tap a marked enemy.`;
    return `${title} cannot be used there. Tap a marked square.`;
  }
  if (source == null) return reasons.source;
  if (pos.haste !== undefined && target && (pos.rage === undefined || pos.rage === 3)) return 'This move cannot capture. Tap a marked square, or End turn.';
  if (type === L && typeOf(target) === K) return reasons.paladinKing;
  if (enemy && typeOf(target) === G && type !== K) return reasons.guardTarget;
  if (type === G && enemy) return reasons.guardActor;
  if (type === A && enemy) return reasons.archer;
  if (type === K) {
    const power = rules.rules.kings[pos.turn]?.power;
    if (power === 'DeathTouch') return 'Step 1 to safety. Capture without moving.';
    if (power === 'Darkness') return 'Step 1 or cross 2 empty squares. Land safely.';
    if (power === 'Mercy') return 'Step 1 or 2 to safety. No capture 2 away.';
  }
  if (type === R) return 'The Rook cannot move there: its row or column must be clear.';
  const path: Record<number, string> = { [P]: rules.rules.kings[pos.turn]?.power === 'Darkness' ? 'move forward or diagonally to an empty square, or capture straight ahead' : 'move forward to an empty square, or capture on a forward diagonal', [N]: 'jump 2 squares, then 1 to the side', [B]: 'use a clear diagonal', [R]: 'use a clear row or column', [Q]: 'use a clear row, column or diagonal', [K]: 'move 1 square to a safe square', [A]: 'move 1 square to an empty square', [S]: 'move 1 square, or capture an enemy next to it', [G]: 'move 1 square to an empty square', [O]: 'move 1 square, or push onto an empty square', [L]: 'use a clear line past your pieces', };
  return `The ${name} cannot move there: ${path[type] ?? 'move 1 square, or swap with a friendly piece next to it'}.`;
}
