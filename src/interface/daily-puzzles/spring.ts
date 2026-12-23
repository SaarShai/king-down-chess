import type { Game } from '../../game';
import type { Board, Move, Position } from '../board-api';
import type { ReplayStep } from '../play/replay';
import { onDrama } from '../play/drama';
import { reducedMotion } from '../play/fx';
import { targetOf } from '../play/turn';
import { trapScene } from '../play/first/trap';

export interface TrapBoard {
  screen: HTMLElement;
  board: Board;
  animate(before: Position, move: Move, after: Position): Promise<unknown>;
  skip(): void;
  rewind(before: Position, move: Move): void;
  draw(position?: Position): void;
}
export interface PuzzleReply {
  first: Game['history'][number];
  answer: ReplayStep;
}

/** An answer belongs to one position. A player may follow a free first action with a
 * different second action. Never play the written reply if it no longer exists. */
export function trapReply(game: Game, reply?: string): PuzzleReply | undefined {
  const first = game.history[0], before = game.pos;
  if (!reply || !first || before.turn === first.pos.turn || game.status !== 'playing') return;
  const move = game.legal.find(m => game.context.toLan(before, m) === reply);
  if (!move || move.pass) return;
  const answer: ReplayStep = { before, move, after: game.context.makeMove(before, move) };
  return { first, answer };
}

/** The playable board has already reset. Only its renderer visits the failed line.
 * Clear it before the next input reaches the board, including the first tap of a retry. */
export function spring(field: TrapBoard, { first, answer }: PuzzleReply, why: string, cost: boolean) {
  const { screen, board } = field, { before, move, after } = answer;
  const scope = new AbortController(), { signal } = scope;
  const still = () => reducedMotion() || document.hidden || screen.hasAttribute('data-symbols');
  const scene = trapScene(screen, move, why, cost, !first.pos.board[targetOf(move)]);
  let returned = false;
  const timers: number[] = [];
  const wait = (ms: number, fn: () => void) => timers.push(window.setTimeout(() => {
    if (!signal.aborted && screen.isConnected) fn();
  }, ms));
  function reset() {
    if (signal.aborted || returned || !screen.isConnected) return;
    returned = true;
    timers.forEach(clearTimeout);
    field.skip();
    board.setPosition(first.pos);
    field.draw();
    scene.retry();
  }
  function cleanup(restore: boolean) {
    if (signal.aborted) return;
    if (restore) reset();
    scope.abort();
    timers.forEach(clearTimeout);
    leave(); contact(); scene.remove();
  }
  const leave = onDrama('matchLeft', () => cleanup(false));
  const contact = onDrama('contact', event => {
    if (event.captured.square === targetOf(move)) scene.hit();
  });
  const retry = () => cleanup(true);
  // The longest explanations can scroll at large text sizes. A tap still dismisses them.
  document.addEventListener('pointerdown', event => {
    if (!(event.target as Element).closest('.trap-why')) retry();
  }, { capture: true, signal });
  for (const event of ['keydown', 'click']) document.addEventListener(event, retry, { capture: true, signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); }, { signal });
  board.setPosition(before);
  field.draw(before);
  function rewind() {
    if (returned) return;
    scene.reverse();
    if (still()) { reset(); return; }
    board.setPosition(first.pos);
    field.rewind(before, first.move);
    field.draw();
    wait(365, reset);
  }
  async function strike() {
    scene.strike();
    if (still()) board.setPosition(after);
    else await field.animate(before, move, after);
    if (signal.aborted || returned) return;
    field.draw(after);
    scene.hit();
    wait(still() || screen.dataset.seal === 'trap' ? 1000 : 740, rewind);
  }
  wait(260, () => void strike().catch(reset));
  wait(4500, reset);
}
