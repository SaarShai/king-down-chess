import type { TacticPuzzle } from '../../puzzles/types';
import { RELEASED_CARDS } from '../../content/cards';
import { cardPicture } from './card-picture';
import { pieceArt } from './piece-art';
import { overlay } from '../motion/door';
import './table-journey.css';

/** A spot on the road. Each pair is a point in the printed landscape, in per cent. */
const stops = [[29,96],[39,91],[49,86],[47,80],[42,77],[51,74],[60,71],[55,66],[58,61],[64,61],
  [70,59],[76,56],[70,54],[77,50],[84,47],[78,45],[81,42],[87,39],[83,36],[81,31]];

export function routePin(step: number) {
  const holder = document.createElement('div'), pin = document.createElement('span');
  holder.className = 'way-map';
  holder.dataset.stop = String(step);
  holder.setAttribute('aria-hidden', 'true');
  const [x, y] = stops[step];
  holder.setAttribute('style', `--point:${y}%`);
  pin.className = 'way-pin';
  pin.setAttribute('style', `left:${x}%;top:${y}%`);
  pin.textContent = '✦';
  holder.append(pin);
  return holder;
}

/** The subject of an exercise, which its task names too. A Daily puzzle has pictures of its own (daily-puzzles/goal-picture.ts). */
export function vignetteSource(puzzle: TacticPuzzle): string {
  if (puzzle.category === 'card') {
    const card = RELEASED_CARDS.find(c => c.id === puzzle.rules.hands?.[0]?.[0]);
    return cardPicture(card?.art);
  }
  const king = puzzle.rules.kings?.[0]?.king;
  const name = puzzle.category === 'king' ? 'king-' + (king || 'spirit').toLowerCase() : puzzle.category;
  return pieceArt(name + '-w');
}

export function vignette(puzzle: TacticPuzzle, source = vignetteSource(puzzle)) {
  const img = document.createElement('img');
  img.className = 'way-piece';
  img.alt = '';
  img.draggable = false;
  img.loading = 'lazy';
  img.src = source;
  if (puzzle.category === 'card') img.dataset.card = 'true';
  return img;
}

/** Show one native dialog. The browser also protects the page behind it from voice and keyboard input. */
/** The button of Home that opens this page. */
const opener = (scrim: Element) => () => document.querySelector(scrim.classList.contains('kd-learn-scrim') ? '.home-learn' : '.home-daily-btn');
export function puzzleSheet(scrim: HTMLDialogElement, title: string, onExit: () => void, initial: () => HTMLElement | null, stop?: () => void) {
  scrim.setAttribute('aria-labelledby', title);
  scrim.addEventListener('cancel', event => { event.preventDefault(); onExit(); });
  return {
    element: scrim,
    focus() {
      const button = initial();
      if (button) button.autofocus = true;
      if (!scrim.open) { scrim.showModal(); overlay(scrim, opener(scrim), true); }
      button?.focus({ preventScroll: true });
    },
    dispose() {
      stop?.(); scrim.close();
      // Back on Home: the page closes on its button. It is no dialog any more, so Home takes every press at once.
      if (document.body?.dataset?.page === 'home' && scrim.isConnected) {
        scrim.setAttribute('open', ''); scrim.inert = true; scrim.style.pointerEvents = 'none';
        if (overlay(scrim, opener(scrim), false, () => scrim.remove())) return;
      }
      scrim.remove();
    },
  };
}
