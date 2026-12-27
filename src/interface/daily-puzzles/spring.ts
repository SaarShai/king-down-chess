import { onDrama } from '../play/drama';
import { knock } from '../motion/play';
import { fitPaper } from '../play/task';
import { NOT_THIS_MOVE } from '../play/wrong-move';

/** The screen of the puzzle on the board. */
export interface TrapBoard { screen: HTMLElement }

/** "Not this move." in the place of the goal. The board is free at once, and there is no timer: the next touch or key brings the goal back. */
export function hold({ screen }: TrapBoard) {
  const scope = new AbortController(), { signal } = scope, label = document.createElement('div');
  label.className = 'trap-why'; label.textContent = NOT_THIS_MOVE;
  screen.querySelector('.task-words')!.append(label);
  screen.dataset.trap = 'retry';
  const paper = label.closest('.task-paper'); fitPaper(paper); knock(paper);
  const clear = () => {
    if (signal.aborted) return;
    scope.abort(); leave(); label.remove(); delete screen.dataset.trap; fitPaper(paper);
  };
  const leave = onDrama('matchLeft', clear);
  for (const event of ['pointerdown', 'keydown', 'click']) document.addEventListener(event, clear, { capture: true, signal });
}

/** Say that the move was wrong: on the paper of the puzzle, or in a message where no board stands yet. */
export function refuse(host: { trap?(): TrapBoard | undefined; notice(line: string): void; announce(line: string): void }) {
  const field = host.trap?.();
  if (!field) { host.notice(NOT_THIS_MOVE); return; }
  host.announce(NOT_THIS_MOVE);
  hold(field);
}
