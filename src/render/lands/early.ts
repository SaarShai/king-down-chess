import { landAsked, landOf, ownLand } from './pick';
import { hasPainting, readyPainting } from './painted';
import { swordAsked } from './bar-asked';
import { loadGiant, readyGiant } from './giant';
import { loadSword, readySword, type Seats } from './sword';
import { fitting, matchFit } from './fit';
import { slowLink } from '../slow-link';
import { windowSize } from '../../interface/play/window-size';

// Request the hand and both seats while the board starts, not after its
// first render. Keep the same result across the initial resize notifications.
const parts = new WeakMap<HTMLElement, { key: string; ready: Promise<void> }>();
export function tablePictures(game: HTMLElement, phone: boolean, rival = game.dataset.rival ?? game.dataset.foe ?? ''): Promise<void> {
  const key = `${phone}-${rival}-${game.dataset.puzzle}`, old = parts.get(game);
  if (old?.key === key) return old.ready;
  const ready = Promise.all([loadSword(game, phone), game.dataset.puzzle ? undefined : loadGiant(rival)]).then(() => {});
  parts.set(game, { key, ready });
  return ready;
}

// Use the same picture caches as the renderer. A speculative request must
// neither start the clock nor bind a failed download to the next game.
export function warmTable(rival: string, seats: Seats): void {
  if (slowLink()) return;
  const fit = matchFit(...windowSize(), devicePixelRatio), asked = landAsked();
  const name = asked === 'rival' ? landOf(rival) : asked;
  if (!fit || !name || !hasPainting(name, fit.cols, fit.rows)) return;
  void readyPainting(name, fit.cols, fit.rows, fit.wide).catch(() => {});
  void loadGiant(rival).catch(() => {});
  void loadSword(seats, fit.cols === 585).catch(() => {});
}

// Request every layer while the renderer starts. Only the renderer can
// release the deadline, after it has fitted the pictures to this table.
export async function prepareTable(game: HTMLElement, rival: string): Promise<boolean> {
  const fit = matchFit(...windowSize(), devicePixelRatio), asked = landAsked();
  const name = asked === 'rival' ? ownLand(game) || landOf(rival) : asked;
  if (!fit || !name || !hasPainting(name, fit.cols, fit.rows)) return true;
  const table = tablePictures(game, fit.cols === 585, rival);
  try {
    await Promise.all([table, readyPainting(name, fit.cols, fit.rows, fit.wide)]);
    return true;
  } catch {
    // A new king can need a picture missing from an otherwise warm offline cache.
    // A resize may already have requested a replacement table.
    return parts.get(game)?.ready !== table;
  }
}

/** The pictures of a match on a painted board, asked for as soon as the King opposite is known. The board itself asks for them only when it stands, seconds later on a slow first visit; so long the table was dark or, worse, the table of today. */
let known = '';
function bring(): void {
  if (typeof document === 'undefined') return; // a test page that has closed already
  const game = document.querySelector<HTMLElement>('.play-game:is([data-rival], [data-foe])'), rival = game?.dataset.rival ?? game?.dataset.foe, asked = landAsked(), name = asked === 'rival' ? game && ownLand(game) || landOf(rival) : asked;
  if (!name || !rival) return;
  const [w, h] = windowSize(), fit = fitting() && matchFit(w, h, devicePixelRatio);
  const [cols, rows] = fit ? [fit.cols, fit.rows] : [w, h].map(side => Math.ceil(side * devicePixelRatio / 2)), key = `${name}-${rival}-${cols}x${rows}`;
  if (game && fit) { if (!parts.has(game)) void prepareTable(game, rival); return; }
  if (key === known || !hasPainting(name, cols, rows)) return;
  known = key; void readyPainting(name, cols, rows).catch(() => {}); if (swordAsked()) readyGiant(rival);
}
export function early(): void {
  void import('./Land').catch(() => {}); if (swordAsked() && (!fitting() || !slowLink())) readySword();
  bring(); if (typeof MutationObserver !== 'undefined') new MutationObserver(bring).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-rival', 'data-foe'] });
}
