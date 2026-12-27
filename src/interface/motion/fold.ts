/**
 * Your cards slide together into a pile while you look at the board, and out into the hand again (play/pile.ts sets
 * `data-folded`). Each card has its final place from the first frame: these are the steps on the way, in whole art pixels.
 */
import { onTouch, pixel, poses, settle, still, unit } from './play';
import { STEP } from './times';

/** How far each card still is from its place. It goes together at once, and comes out one step past its place. */
export const TOGETHER = [.66, .3, .08], APART = [.74, .4, .14, -.02];
export interface Spot { x: number; y: number }
/** The steps of one card, in art pixels. `late`: the cards that lie far from the pile start later, so the hand closes and opens like a fan. Going out, a card has its full height already: it stays on its own row and covers no button under it. */
export const way = (was: Spot, now: Spot, folded: boolean, late: number, u: number) =>
  [...Array.from({ length: late }, () => 1), ...folded ? TOGETHER : APART].map(part => ({ x: Math.round((was.x - now.x) * part / u), y: folded ? Math.round((was.y - now.y) * part / u) : 0 }));

/** `quiet` forgets what the page heard while the old places were read. */
export function foldCards(screen: HTMLElement, folded: boolean, quiet: () => void): void {
  const hand = screen.querySelector<HTMLElement>('.play-own > .play-hand'), cards = hand ? [...hand.querySelectorAll<HTMLElement>(':scope > .play-card')] : [];
  if (!hand || cards.length < 2 || !pixel() || still()) return;
  const spots = () => { const box = hand.getBoundingClientRect(); return cards.map(card => ({ x: box.left + card.offsetLeft, y: box.top + card.offsetTop })); };
  const now = spots(); screen.toggleAttribute('data-folded', !folded);
  const was = spots(); screen.toggleAttribute('data-folded', folded); quiet();
  const u = unit(), forget = onTouch(() => cards.forEach(card => settle(card)));
  let left = cards.length;
  cards.forEach((card, i) => poses(card, way(was[i], now[i], folded, i > 1 ? 1 : 0, u), { channel: 'fold', beat: STEP, done: () => { if (!--left) forget(); } }));
}
