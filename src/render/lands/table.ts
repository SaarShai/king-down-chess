import type { MatchFit } from './fit';
import type { LandName } from './pick';
import { barAsked, setBar } from './bar';
import { swordAsked } from './bar-asked';
import { hasPainting, lowerAsked, LOWER } from './painted';

/** Where the board lies in the drawings of each window, and where the table of today puts it: with a hand of cards it stands higher. All in CSS pixels from the top.
 * A drawing cannot move, so the board of the match goes to its place in the drawing, and the things below give way (lands.css, [data-table]). */
const TOPS: Record<string, { drawn: number; hand: number }> = { '718x937': { drawn: 63.22, hand: 55.03 }, '585x1266': { drawn: 188.29, hand: 133.29 }, '540x960': { drawn: 94.85, hand: 77.44 } };
/** On a large screen the board of today stands at the left (`top`), with everything else in a column beside it. With the bar it goes to the middle and up, and is as large as the place above the bar allows. At 1920 x 1080 it stays under 1070: from there on a dot of the figures counts as two screen pixels, and the drawing has one. */
const BROAD: Record<string, { top: number; x: number; y: number; board: number }> = { '1440x900': { top: 39.69, x: 282.5, y: -52.31, board: 873 }, '1920x1080': { top: 98.2, x: 428, y: -62.4, board: 1064 } };
const near = (a: number, b: number) => Math.abs(a - b) < .3;
/** The line that offers a guest to keep his match lifts the board of today by up to so many CSS pixels. The board of a drawing stays where it is. */
const LIFT = 13;

/** A run of puzzles has its own strip above the board, and no bar. In the window and on the phone that were drawn for them, a lesson and the Daily have the sword (daily.ts, task-phone.ts), including Daily cards. Keep the plain page for the exercise behind "Try cards" (first/hop.ts), whose instructions need more space. */
const ownStrip = (game: HTMLElement, size: string, hand: boolean) => {
  if (game.dataset.puzzle && swordAsked() && (size === '585x1266' || size === '718x937')) return game.dataset.puzzle !== 'daily' && (hand || !!game.querySelector('.play-rival-cards'));
  return document.documentElement.dataset.gauntlet === 'on';
};

export function canFit(game: HTMLElement, fit: MatchFit): boolean {
  const hand = parseFloat(game.style.getPropertyValue('--t-hand-h')) > 0;
  return !ownStrip(game, `${fit.cols}x${fit.rows}`, hand);
}

/** Publish the fit only when every layer can stand. The inline layout written
 * by main.ts stays intact, so dropping the painting restores the whole table. */
export function placeFit(game: HTMLElement, fit: MatchFit): void {
  const hand = parseFloat(game.style.getPropertyValue('--t-hand-h')) > 0;
  const { x, y, dot } = fit.lower;
  setBar(game, `${fit.cols}x${fit.rows}${hand ? '-hand' : ''}`, dot, { x: -x, y: -y }, fit);
  game.style.setProperty('--drawn-b', `${fit.board}px`);
  game.style.setProperty('--drawn-x', `${fit.x + (fit.cols * fit.dot - fit.board) / 2}px`);
  game.style.setProperty('--drawn-y', `${fit.top}px`);
  game.dataset.table = 'bar';
  game.dataset.fit = fit.wide ? 'wide' : fit.cols === 585 ? 'phone' : 'window';
}

/** Sets the table for a painted board and tells how many dots lower than in the first drawing its board stands. Without an answer the board has no place in a drawing here. */
export function settle(game: HTMLElement, name: LandName, cols: number, rows: number, dot: number): number | undefined {
  const size = `${cols}x${rows}`, top = hasPainting(name, cols, rows) ? TOPS[size] : undefined, box = game.getBoundingClientRect();
  // main.ts writes these two on the table itself. The computed value would already be the changed one.
  const now = parseFloat(game.style.getPropertyValue('--board-y')) + box.y, hand = parseFloat(game.style.getPropertyValue('--t-hand-h')) > 0;
  const broad = BROAD[size];
  if (broad && hasPainting(name, cols, rows)) {
    if (box.x || !near(now, broad.top) || document.documentElement.dataset.gauntlet === 'on') { unsettle(game); return undefined; }
    setBar(game, `${size}${hand ? '-hand' : ''}`, dot, box); for (const [name, value] of [['x', broad.x], ['y', broad.y - box.y], ['b', broad.board]] as const) game.style.setProperty(`--drawn-${name}`, `${value}px`); game.dataset.table = 'bar'; return 0;
  }
  const from = top && (hand ? top.hand : top.drawn), bar = barAsked() && from !== undefined && !box.x && now < from + .3 && now > from - LIFT && !ownStrip(game, size, hand);
  setBar(game, bar ? `${size}${hand ? '-hand' : ''}` : undefined, dot, box);
  if (bar) { const drop = LOWER[name]?.[size] ?? 0; game.style.setProperty('--drawn-y', `${top!.drawn + drop * dot - box.y}px`); game.dataset.table = 'bar'; return drop; }
  if (!top || box.x || !near(now, hand ? top.hand : top.drawn)) { delete game.dataset.table; return undefined; }
  const drop = !hand && lowerAsked() ? LOWER[name]?.[size] ?? 0 : 0, table = hand ? `hand-${size}` : drop ? `lower-${size}` : '';
  if (table) { game.style.setProperty('--drawn-y', `${now + (hand ? top.drawn - top.hand : drop * dot) - box.y}px`); game.dataset.table = table; } else delete game.dataset.table;
  return drop;
}
/** Takes the table of the drawing away again: the match has its own. */
export function unsettle(game: HTMLElement): void { delete game.dataset.table; delete game.dataset.fit; setBar(game, undefined, 1, { x: 0, y: 0 }); }
