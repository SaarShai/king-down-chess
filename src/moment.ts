import { C, G, K, Move, Position, V, typeOf } from './rules/engine';

/** Completed-move captions and prospective hover text for the same move. */
const LINES = {
  shoveGuard: ['The ogre pushed the guard.', 'Push the guard one square away.'],
  shove: ['The ogre pushed a piece.', 'Push this piece one square away.'],
  shot: ['The archer shot without moving.', 'Shoot without moving the archer.'],
  lob: ['The catapult lobbed over a screen.', 'Lob over the screen to capture the piece beyond it.'],
  chain: ['The beast captured several pieces in one move.', 'Capture these pieces in one beast chain.'],
  swapKing: ['The maester swapped with the king.', 'Swap the maester and its king.'],
  swap: ['The maester swapped places.', 'Swap these two pieces.'],
  paladin: ['The paladin captured and left the board.', 'Capture this piece; the paladin will also leave the board.'],
  strike: ['A piece used its one-time queen move.', 'Spend the one-time Strike to move this piece like a queen.'],
  strikeCapture: ['A piece used its one-time Strike to capture without moving.', 'Spend the one-time Strike to capture without moving.'],
  freeze: ['The king froze an enemy piece for one turn.', 'Freeze this piece: it cannot move on its next turn.'],
  ward: ['The king put an ice wall on a piece for one turn.', 'Ice Wall: this piece cannot be captured next turn.'],
  haste: ['A piece used Haste: it may move again.', 'Haste: move this piece, then move it again (or end the turn).'],
  pass: ['The turn ended.', 'End the turn here.'],
  flight: ['A piece flew to its half.', 'Fly this piece to any empty square in your half.'],
  sacrifice: ['A pawn was sacrificed to bring a lost piece back.', 'Sacrifice this pawn to return a lost piece here.'],
  march: ['A pawn marched two squares.', 'March two clear squares ahead.'],
  leap: ['A piece jumped friendly pawns.', 'Jump friendly pawns.'],
  mimic: ['A piece copied another friendly type.', 'Copy a different friendly type. No capture.'],
  vault: ['A piece hopped over one piece.', 'Hop over one piece on the line.'],
  curse: ['An enemy piece was moved one square.', 'Curse: move this enemy piece one square.'],
  crashlanding: ['A piece landed between two enemies.', 'Fly into the gap between two enemies.'],
  giftring: ['A piece changed sides and froze with its new neighbours.', 'Gift Ring freezes the gift and nearby enemies for a turn.'],
  skylift: ['Two pieces traded squares.', 'Use Lift to swap these two pieces.'],
  salvation: ['A lost piece returned to its first row.', 'Return this lost piece here with Salvation.'],
  rage: ['With Rage it can move and capture again.', 'Move once or twice with Rage. Either move can capture.'],
  rageb: ['A second move must capture.', 'Move, then capture with it or end the turn.'],
  firewall: ['Firewall blocks captures and Curse next turn.', 'Stop captures and Curse next turn.'],
  firewallb: ['A piece traded squares with an enemy piece.', 'Firewall: trade the squares of this piece and the enemy piece next to it.'],
  quake: ['An earthquake pushed the pieces around a square.', 'Push neighbours out one square if clear. Kings stay.'],
  quakeb: ['An earthquake pushed the pieces around a square.', 'Push neighbours out one square if clear. Kings stay.'],
  burn: ['A piece burned an enemy piece in the centre.', 'Capture this centre piece like a queen.'],
  firestarter: ['A piece captured on the enemy’s first row.', 'Capture like a queen on the enemy’s first row.'],
  control: ['A piece moved the way a friendly piece next to it moves.', 'Copy a friendly neighbour of another type.'],
  rescue: ['A mark was kept for one more turn.', 'Rescue: your last Freeze, Ice Wall or Firewall binds one more turn.'],
  growth: ['A card was drawn.', 'Growth: draw the next card.'],
  growthb: ['A card was drawn.', 'Growth: draw the next card, then make your move.'],
  rally: ['A rally: another piece may move.', 'Move this piece and, if you like, a different one. No captures.'],
  morph: ['A piece became another kind of piece.', 'Morph: this piece becomes another kind of piece where it stands.'],
  morphb: ['A piece became another kind of piece.', 'Morph: this piece becomes another kind of piece (not a queen) where it stands.'],
  spawn: ['A new pawn appeared on its start rank.', 'Spawn: a new pawn appears on this square.'],
  spawnk: ['A new pawn appeared next to its king.', 'Spawn: a new pawn appears on this square next to your king.'],
  spawn2: ['Two new pawns appeared on their start rank.', 'Spawn: two new pawns appear on these squares.'],
  spawnk2: ['Two new pawns appeared next to their king.', 'Spawn: two new pawns appear on these squares next to your king.'],
  morphp: ['A pawn became a knight or a bishop.', 'Morph: this pawn becomes a knight or a bishop where it stands.'],
  morphs: ['Two pieces swapped places.', 'Morph: these two pieces swap places.'],
  mirror: ['A card was copied from the opponent.', 'Mirror: play the card your opponent played last.'],
  mirrorb: ['Mirror copied a card.', 'Copy this card and keep it.'],
  deathTouch: ['The king captured without moving.', 'Capture this piece without moving the king.'],
  reaver: ['The reaver captured, then stepped aside.', 'Capture, then step onto the chosen empty square.'],
} as const;

export function momentKind(pre: Position, m: Move): keyof typeof LINES | null {
  const t = typeOf(pre.board[m.from]);
  if (m.pass) return 'pass';
  if (m.via) return m.via;
  if (m.power === 'strike') return m.to === m.from ? 'strikeCapture' : 'strike';
  if (m.power) return m.power;
  if (m.shove) return typeOf(pre.board[m.shove.from]) === G ? 'shoveGuard' : 'shove';
  if (m.swap) return typeOf(pre.board[m.to]) === K ? 'swapKing' : 'swap';
  if (m.selfRemove) return 'paladin';
  if (t === V && m.captures.length === 1 && m.to !== m.captures[0]) return 'reaver';
  if (t === C && m.captures.length) return 'lob';
  if (m.to === m.from && m.captures.length) return t === K ? 'deathTouch' : 'shot';
  if (m.captures.length > 1) return 'chain';
  return null;
}

export function momentText(pre: Position, m: Move, seen: Set<string>, preview = false): string | null {
  const kind = momentKind(pre, m);
  if (!kind || (!preview && seen.has(kind))) return null;
  if (!preview) seen.add(kind);
  return LINES[kind][preview ? 1 : 0];
}

/** A played move that gave away much of its mover's position (centipawns), or a forced mate. */
export interface KeyMoment { ply: number; loss: number; kind: 'loss' | 'missedMate' | 'allowedMate' }

/**
 * `before[k]`: the search score of the position before ply k, for its mover. `after[k]`: the score
 * of the position after it, for the opponent, searched to the same horizon (depth counts turns).
 * Move k gave away before[k] + after[k]. Returns up to `limit` moves that gave away `threshold`
 * or more, largest first, then in game order.
 */
export function keyMoments(before: readonly number[], after: readonly number[], limit = 3, threshold = 200): KeyMoment[] {
  const MATED = 99_000, CAP = 1500; // search.ts: MATE − 1000 bounds the mate scores
  const cap = (s: number): number => Math.max(-CAP, Math.min(CAP, s));
  const found: KeyMoment[] = [];
  for (let k = 0; k < before.length; k++) {
    const loss = cap(before[k]) + cap(after[k]);
    if (loss < threshold) continue;
    found.push({ ply: k, loss, kind: after[k] >= MATED ? 'allowedMate' : before[k] >= MATED ? 'missedMate' : 'loss' });
  }
  return found.sort((a, b) => b.loss - a.loss).slice(0, limit).sort((a, b) => a.ply - b.ply);
}
