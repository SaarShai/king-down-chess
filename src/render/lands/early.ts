import { landAsked, landOf, ownLand, type LandName } from './pick';
import { hasPainting, openPainting, readyPainting, type Painting } from './painted';
import { swordAsked } from './bar-asked';
import { loadGiant, readyGiant } from './giant';
import { loadSword, readySword, type Seats } from './sword';
import { beforeDeadline, fitting, matchFit, paintExpired, startPainting, type MatchFit } from './fit';
import { gridStyle } from '../onepixel/load';
import { lookOf } from './look';
import { slowLink } from '../slow-link';
import { windowSize } from '../../interface/play/window-size';

// Request the hand and both seats while the board starts, not after its
// first render. Keep the same result across the initial resize notifications.
interface BoardLoad {
  name: LandName; wide: boolean; pictures: Promise<void>;
  ready?: Promise<Painting | undefined>; art?: Painting;
}
const parts = new WeakMap<HTMLElement, { key: string; ready: Promise<void>; board?: BoardLoad }>();
const rivalOf = (game: HTMLElement) => game.dataset.rival ?? game.dataset.foe ?? '';
const seatKey = (game: HTMLElement, phone: boolean, rival = rivalOf(game)) => `${phone}-${rival}-${game.dataset.puzzle}`;
export function tablePictures(game: HTMLElement, phone: boolean, rival = rivalOf(game)): Promise<void> {
  const key = seatKey(game, phone, rival), old = parts.get(game);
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

function boardFor(game: HTMLElement, name: LandName, fit: MatchFit, rival?: string): BoardLoad {
  const { cols, rows, wide = false } = fit;
  const seats = tablePictures(game, cols === 585, rival), table = parts.get(game)!;
  if (table.board?.name === name && table.board.wide === wide) return table.board;
  const pictures = Promise.all([seats, readyPainting(name, cols, rows, wide)]).then(() => {});
  return table.board = { name, wide, pictures };
}

// Assemble each table once. A late or superseded download must not
// allocate the canvas sheets.
function assemble(game: HTMLElement, fit: MatchFit, board: BoardLoad) {
  return board.ready ??= board.pictures.then(async () => {
    if (!game.isConnected || paintExpired(game) || parts.get(game)?.board !== board) return;
    const { cols, rows, dot } = fit;
    const art = await openPainting(board.name, cols, rows, dot, cols === 718 ? 42 : 0, board.wide);
    if (!paintExpired(game)) board.art = art;
    return art;
  });
}

// At the cutoff the plain board can open immediately. Only a fully prepared
// table can still be fitted, and only before the hidden match is revealed.
export function firstPainting(game: HTMLElement, name: LandName, fit: MatchFit, current?: Painting) {
  startPainting(game);
  if (paintExpired(game)) {
    const table = parts.get(game), board = table?.board;
    if (game.isConnected && game.style.visibility === 'hidden' && table?.key === seatKey(game, fit.cols === 585)
      && board?.name === name && board.wide === !!fit.wide) return board.art;
    return;
  }
  const ready = current ? tablePictures(game, fit.cols === 585).then(() => current) : assemble(game, fit, boardFor(game, name, fit));
  return beforeDeadline(game, ready);
}

export async function prepareTable(game: HTMLElement, rival: string): Promise<boolean> {
  const fit = matchFit(...windowSize(), devicePixelRatio), asked = landAsked();
  const name = asked === 'rival' ? ownLand(game) || landOf(rival) : asked;
  if (!fit || !name || !hasPainting(name, fit.cols, fit.rows)) return true;
  if (paintExpired(game)) return false;
  if (lookOf().get('pixels') === 'one') void gridStyle();
  const board = boardFor(game, name, fit, rival);
  try {
    // A retained board can reuse its current painting on a rematch.
    await (game.style.visibility === 'hidden' ? assemble(game, fit, board) : board.pictures);
    return true;
  } catch {
    // A resize may already have requested a replacement table.
    return parts.get(game)?.board !== board;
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
  if (game && fit) { if (!parts.has(game) && document.documentElement.dataset.boardStyle === 'pixel') void prepareTable(game, rival); return; }
  if (key === known || !hasPainting(name, cols, rows)) return;
  known = key; void readyPainting(name, cols, rows).catch(() => {}); if (swordAsked()) readyGiant(rival);
}
export function early(): void {
  if (swordAsked() && (!fitting() || !slowLink())) readySword();
  bring(); if (typeof MutationObserver !== 'undefined') new MutationObserver(bring).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-rival', 'data-foe'] });
}
