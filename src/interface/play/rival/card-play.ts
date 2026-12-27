import type { Board } from '../../board-api';
import type { DramaCast } from '../drama';
import { CARD_CATALOG } from '../../../content/cards';
import { cardName } from '../../../powers-ui';

export function face({ name, via }: Pick<DramaCast, 'name' | 'via'>) {
  const card = CARD_CATALOG.find(c => c.id === (via ?? name));
  if (card) return { art: card.art, title: via ? 'Mirror · ' + cardName(name) : card.name };
}

interface Box { x: number; y: number; width: number; height: number }
/** The card rests on his outstretched hand. Bound it by the edge of the table and the bottom of the crown. */
export function displayBox(king: Box, rail: Box, wide: boolean) {
  const palm = king.y + king.height * .77;
  const right = king.x + king.width * .26;
  const left = Math.max(5, rail.x - (wide ? 32 : 6));
  const height = Math.min(palm - 4, (right - left) * .61, king.height * (king.height < 72 ? .86 : .7));
  // A landscape phone or a short portrait has room for the name beside the painting.
  const width = Math.min(right - left, Math.max(154, height * 2.18));
  return { x: right - width, y: palm - height, width, height };
}

/** Load the second half of the gesture into the same playback budget as a normal hit. */
export function timing(painting: boolean, fast: boolean) {
  const rate = fast ? .55 : 1;
  const boardAt = (painting ? 512 : 630) * rate;
  return { boardAt, hold: boardAt - 128 * rate, landing: boardAt + 26 * rate, duration: 825 * rate };
}

export type Offer = (board: Pick<Board, 'setMotion'>, live: () => boolean, skipBoard: () => void,
  play: () => Promise<unknown>, land: () => void) => { skip: () => void; done: Promise<unknown> };

/** Only the picture waits. A tap before launch sets the final position in that very event.
 * Afterwards the board owns the move and skipBoard finishes it. Neither path can replay a move. */
export function present(delay: number, normal: () => boolean, dismiss: () => void,
  listen: (skip: () => void) => void, release: () => void, interrupt?: () => void): Offer {
  return (board, live, skipBoard, play, land) => {
    let start: (() => void) | undefined, restore = false, ended = false;
    const due = new Promise<void>(resolve => { start = resolve; });
    const timer = setTimeout(() => { start?.(); }, delay);
    function finish() {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      dismiss();
      if (restore && live() && normal()) board.setMotion('normal');
      restore = false;
    }
    function skip() {
      if (ended) return;
      interrupt?.();
      if (start) {
        if (live()) land();
        start(); start = undefined;
      }
      finish();
    }
    listen(skipBoard);
    const done = due.then(async () => {
      if (!start || ended || !live()) return;
      start = undefined;
      if (normal()) { board.setMotion('fast'); restore = true; }
      release();
      await play();
    }).finally(finish);
    return { skip, done };
  };
}
