import { beastLesson, lessonLine, lessonWords } from '../lesson-words';
import { Game } from '../../game';
import { A, S, colorOf, parseSq, typeOf } from '../../rules/engine';
import { NOT_THIS_MOVE } from './wrong-move';
import { DraftTurn } from './turn';

/** Three Seals, from prototypes/try-king-down/games/start.html. The engine, not the artwork, decides legality. */
const seals = [
  { goal: 'Capture the Queen', fen: '6k1/3q1ppp/3p4/3A4/8/8/5PPP/6K1 w - - 0 1', start: 'd5',
    turns: ['Ad5*d7'], reward: 'The Archer shoots over the Pawn without moving.' },
  { goal: 'Checkmate in 1', fen: '7k/6b1/5n2/4p3/3S4/8/8/B5K1 w - - 0 1', start: 'd4',
    turns: ['Sd4xe5xf6xg7'], reward: 'Checkmate! The King is attacked and has no way out.' },
  { goal: 'Trap the King', fen: '2s5/KPk5/1N6/2N5/1P6/8/8/8 b - - 0 1', start: 'c8',
    turns: ['Sc8-b8', 'Ka7-a6', 'Sb8xb7xb6'], reward: 'You stopped at 2 captures. That’s checkmate.' },
] as const;
export const trapPrompt = [lessonWords.daily, 'Checkmate in 2 turns.'] as const;
export const SEAL_COUNT = seals.length;
// This exact position and winning line are shared with the second puzzle in Learn.
export const beastSeal = seals[1];
const progressKey = 'kingdown.three-seals.v1';
// A browser that keeps nothing counts them for this visit.
let solvedNow = 0;
export function sealsEarned(): number {
  try {
    const i = Number(localStorage.getItem(progressKey));
    return Math.max(solvedNow, Number.isInteger(i) && i >= 0 && i <= SEAL_COUNT ? i : 0);
  } catch { return solvedNow; }
}
export function saveSeals(n: number) {
  const earned = Math.max(sealsEarned(), n);
  try { localStorage.setItem(progressKey, String(earned)); } catch { solvedNow = earned; }
}

export class SealRound {
  readonly game = new Game('RNBQKBNR');
  readonly turn = new DraftTurn(this.game);
  selected = -1;
  message = '';
  solved = false;
  constructor(readonly index: number) {
    this.game.load(this.game.context.fromFen(this.seal.fen));
  }
  get seal() { return seals[this.index]; }
  get replyPlayed() { return this.index === 2 && this.game.history.length > 0; }
  get cursor() { return parseSq(this.replyPlayed ? 'b8' : this.seal.start); }
  /** The opening vignette shows all eight steps and both enemy targets of the Archer. */
  get squares() {
    if (!this.index) return Array.from({ length: 20 }, (_, n) => 49 - 8 * Math.floor(n / 5) + n % 5);
    return Array.from({ length: 64 }, (_, n) => n ^ (this.index === 2 ? 7 : 56));
  }
  get targets() { return this.selected < 0 || this.solved ? [] : this.turn.targets(this.selected); }
  /** Only the second seal sets a capture count. Do not signal when to stop in the mate. */
  get moreToCapture() {
    return this.index === 1 && !!this.turn.chain && this.turn.captures.length < 3 && this.targets.length > 0;
  }
  get goal() {
    return this.solved ? ['A clean shot', '3 in a row', '3 puzzles solved'][this.index] : this.seal.goal;
  }
  get instruction(): string {
    if (this.solved) return this.seal.reward;
    if (this.message) return this.message;
    const t = this.turn;
    if (t.chain) {
      const n = t.captures.length;
      if (this.moreToCapture) return `${n} of 3 captured. ${n === 1 ? '2 more' : '1 more'} this turn.`;
      if (this.targets.length) return `${n} captured. Capture again or end your turn.`;
      return `${n} captured. End your turn or undo.`;
    }
    if (t.length) return t.steps[0].move.captures.length ? 'Shot ready. End turn to confirm.' : 'Move ready. End turn to confirm.';
    if (this.index === 0) return this.selected < 0 ? lessonLine('queen', 'Tap Archer, then Queen.') : 'Shoot 2 squares away. Dots are moves.';
    if (this.index === 1) return this.selected < 0 ? beastLesson() : 'Capture a piece next to the Beast to start a chain.';
    if (this.replyPlayed) return 'The white King runs. Checkmate him in 1 turn.';
    return lessonLine('trap', trapPrompt.join(' '));
  }
  tap(sq: number): 'select' | 'step' | 'shot' | 'chain' | 'refuse' {
    const turn = this.turn;
    if (this.solved) return 'refuse';
    if (turn.length && !this.targets.length) { this.message = 'Undo to change your move, or end your turn.'; return 'refuse'; }
    this.message = '';
    const piece = turn.position.board[sq];
    if (!turn.chain && piece && colorOf(piece) === this.game.pos.turn) {
      if (this.index === 1 && typeOf(piece) !== S) { this.message = 'Only the Beast can chain captures.'; return 'refuse'; }
      if (this.index === 2 && typeOf(piece) !== S) { this.message = 'Use your Beast to trap the King.'; return 'refuse'; }
      this.selected = this.selected === sq ? -1 : sq;
      return 'select';
    }
    let move = this.selected < 0 ? undefined : turn.at(this.selected, sq)[0];
    // A player can also choose the end of a visible chain. Each bite stays separately reversible.
    if (!move && this.selected >= 0 && typeOf(turn.now.board[this.selected]) === S) {
      const paths = turn.options(this.selected).filter(m => m.to === sq && m.captures.length > turn.captures.length);
      if (paths.length === 1) move = paths[0];
    }
    if (!move) {
      this.message = this.selected < 0 ? (this.index ? 'Tap your Beast first.' : 'Tap the Archer first.')
        : this.index ? 'Move to a dot, or capture an enemy next to the Beast.' : 'The Archer captures only by shooting exactly 2 squares.';
      return 'refuse';
    }
    if (typeOf(turn.now.board[this.selected]) === S && move.captures.length) {
      const path = move.captures.slice(turn.captures.length);
      for (const next of path) { turn.bite(this.selected, next); if (next === sq) break; }
      return 'chain';
    }
    turn.stage(move);
    return move.captures.length && typeOf(turn.base.board[move.from]) === A ? 'shot' : 'step';
  }
  undo() {
    if (this.solved) return;
    this.message = '';
    if (this.turn.length) this.turn.undo();
    else this.selected = -1;
  }
  finish(): 'miss' | 'reply' | 'solved' | 'blocked' {
    const t = this.turn;
    if (this.solved || !t.canFinish) return 'blocked';
    const move = t.previewMove ?? t.steps[0].move;
    const lan = this.game.context.toLan(t.base, move);
    if (lan !== this.seal.turns[this.game.history.length]) {
      this.message = NOT_THIS_MOVE;
      while (t.length) t.undo();
      this.selected = -1;
      return 'miss';
    }
    this.message = '';
    this.selected = -1;
    t.commit();
    if (this.index === 2 && this.game.history.length === 1) {
      this.game.playLan([this.seal.turns[1]!]);
      return 'reply';
    }
    this.solved = true;
    return 'solved';
  }
}
