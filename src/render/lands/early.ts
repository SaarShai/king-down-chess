import { landAsked, landOf, ownLand } from './pick';
import { hasPainting, readyPainting } from './painted';
import { swordAsked } from './bar-asked';
import { readyGiant } from './giant';
import { readySword } from './sword';
import { windowSize } from '../../interface/play/window-size';

/** The pictures of a match on a painted board, asked for as soon as the King opposite is known. The board itself asks for them only when it stands, seconds later on a slow first visit; so long the table was dark or, worse, the table of today. */
let known = '';
function bring(): void {
  if (typeof document === 'undefined') return; // a test page that has closed already
  const game = document.querySelector<HTMLElement>('.play-game:is([data-rival], [data-foe])'), rival = game?.dataset.rival ?? game?.dataset.foe, asked = landAsked(), name = asked === 'rival' ? game && ownLand(game) || landOf(rival) : asked;
  if (!name || !rival) return;
  const [cols, rows] = windowSize().map(side => Math.ceil(side * devicePixelRatio / 2)), key = `${name}-${rival}-${cols}x${rows}`;
  if (key === known || !hasPainting(name, cols, rows)) return;
  known = key; readyPainting(name, cols, rows); if (swordAsked()) readyGiant(rival);
}
export function early(): void {
  void import('./Land').catch(() => {}); if (swordAsked()) readySword();
  bring(); if (typeof MutationObserver !== 'undefined') new MutationObserver(bring).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-rival', 'data-foe'] });
}
