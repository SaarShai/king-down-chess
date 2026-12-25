import type { Game } from '../../game';
import { findKing } from '../../rules/engine';
import type { Board } from '../board-api';
import { reducedMotion } from '../play/fx';
import { mark } from '../play/insignia';
import { stateMarks } from '../play/marks';
import { movesPlayed } from '../play/move-count';
import { survivors } from './check';
import type { Monarchs } from './crest';
import { replayMate } from './ending';
import { drawPicture } from './postcard';
import { captionOf } from './share';
import './replay.css';

export interface ReviewTable extends Monarchs {
  screen: HTMLElement;
  board: HTMLElement;
  cells: HTMLElement[];
  won: boolean;
  fast: boolean;
}

interface Timeline {
  game: Game;
  view: Board;
  active(): boolean;
  pause(): void;
  restore(): void;
}

/** A captured king has no standing figure. Only the mated position gets the film.
 * The cursor can be anywhere, even on the first step of a chain. */
export function recordedMate({ pos, history, context, status, rules }: Game, won: boolean) {
  const last = history.at(-1);
  if (!last || status !== 'checkmate') return null;
  const square = findKing(pos.board, pos.turn);
  if (square < 0) return null;
  const marks = stateMarks(context, pos);
  return {
    square, marks, threats: marks.threats, army: won ? survivors(pos) : [],
    plain: !rules.kings[pos.turn], turns: movesPlayed(history),
  };
}

/** Keep the existing modal and its history entry. Its full-screen button catches
 * every skip, including a tap over Moves, Rematch or the board. */
export function offerFall(dialog: HTMLDialogElement, strip: HTMLElement, table: ReviewTable, timeline: Timeline) {
  const { game, view, active, pause, restore } = timeline;
  const { won, king, dark } = table;
  const end = recordedMate(game, won);
  if (!end) return;
  const card = { king, dark, plain: end.plain, turns: end.turns,
    outcome: won ? 'win' : 'loss', ending: 'checkmate' } as const;
  const watch = document.createElement('button');
  watch.className = 'crown-watch';
  watch.type = 'button';
  const label = document.createElement('span');
  label.textContent = 'Watch the fall';
  watch.append(mark('film'), label);
  watch.style.setProperty('--face', `url('/ui/crown/${king.toLowerCase()}-${dark ? 'b' : 'w'}.webp')`);
  dialog.classList.add('crown-review');
  strip.prepend(watch);
  let kneeling = false;

  watch.addEventListener('click', () => {
    if (!active() || dialog.hasAttribute('data-watching') || document.hidden) return;
    pause();
    const target = watch.getBoundingClientRect();
    const scope = new AbortController(), { signal } = scope;
    const exit = document.createElement('button');
    exit.className = 'crown-exit';
    exit.type = 'button';
    exit.setAttribute('aria-description', captionOf(card));
    const back = document.createElement('span');
    back.textContent = 'Back to review';
    exit.append(back);
    const scroll = dialog.scrollTop;
    dialog.dataset.watching = '';
    dialog.append(exit);
    exit.focus({ preventScroll: true });
    let stop: (() => void) | undefined;
    function finish() {
      if (signal.aborted) return;
      scope.abort();
      stop?.();
      exit.remove();
      delete dialog.dataset.watching;
      if (!active()) return;
      restore();
      dialog.scrollTop = scroll;
      watch.focus({ preventScroll: true });
    }
    const skip = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); finish(); };
    exit.addEventListener('click', skip, { signal });
    dialog.addEventListener('cancel', skip, { signal, capture: true });
    dialog.addEventListener('close', finish, { signal });
    window.addEventListener('pagehide', finish, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); }, { signal });

    function still() {
      if (signal.aborted || !active()) return finish();
      const canvas = document.createElement('canvas');
      exit.dataset.still = '';
      exit.prepend(canvas);
      void drawPicture(canvas, card, innerHeight > innerWidth, async () => null).catch(finish);
    }
    if (reducedMotion()) return still();
    // The renderer keeps a king down on a mated square. Pass through the last
    // playable position in the same frame to clear that pose on a second watch.
    if (kneeling) {
      view.setPosition(game.positionAfter(game.history.length - 1), game.context);
      kneeling = false;
    }
    view.setPosition(game.pos, game.context);
    view.mark(end.marks);
    stop = replayMate({ ...table, ...end }, {
      kneel() {
        if (!active()) return finish();
        kneeling = true;
        void view.play({ kind: 'fall', square: end.square, still: true }).catch(() => {});
        view.skip();
      },
      land(plate, animate) {
        const x = target.left + target.width / 2 - innerWidth / 2;
        const y = target.top + target.height / 2 - innerHeight / 2;
        const size = Math.min(.32, target.width / innerWidth);
        animate(plate, [{ transform: 'none' }, { transform: `translate(${x}px,${y}px) scale(${size})` }],
          4100, 380, 'cubic-bezier(.43,0,.18,1)');
      },
      done(reason) {
        if (reason === 'unavailable') return still();
        finish();
        if (reason === 'landed' && active()) dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, easing: 'ease-out' });
      },
    });
  });
}
