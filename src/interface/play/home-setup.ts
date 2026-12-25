/**
 * The setup of a match on Home: the tiles Powers, Cards and Clock, and the plates of the two kings with their choices.
 * The rules stand in setup-rules.ts. They are still those of New game: Cards can change a king, and a king can turn Powers on. home.ts puts the element on the page and keeps the choice.
 * Names that home.css uses, in Oak and in Pixel: .home-setup holds .home-tile (data-tile=powers|cards|clock, data-on) and
 * .home-plate (data-seat=own|other); .home-choice is the page of a plate, with .home-done.
 */
import './oak/home.css';
import type { Seats } from './setup-rules';

export interface HomeSetupHost {
  seats(): Seats;
  /** Keep the new choice. The host draws Home again and calls update(). */
  change(next: Seats): void;
}
export interface HomeSetup { element: HTMLElement; update(): void }

/** Not on the page yet: Home still opens New game. */
export function homeSetup(_host: HomeSetupHost): HomeSetup {
  const element = document.createElement('section');
  element.className = 'home-setup'; element.hidden = true;
  return { element, update() {} };
}
