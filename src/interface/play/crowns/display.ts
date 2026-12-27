import type { KingName } from '../../../rules/engine';
import { CROWNS, FLAGS } from '../shelf/court-parts';
import { kingLabel } from '../texts';
import { crownsWon, ROAD } from './road';

/** Reuse the six paintings from Your numbers. The court's flags have a different order from the road. */
export const CROWN_SHEET = '/ui/lands/shelf/crowns.webp';
export function paintCrown(pen: CanvasRenderingContext2D, sheet: HTMLImageElement, king: KingName, x: number, base: number, large = false) {
  const [left, top, width, height] = CROWNS[5 * FLAGS.indexOf(king) + (large ? 4 : 0)];
  pen.drawImage(sheet, left, top, width, height, x - Math.floor(width / 2), base - height, width, height);
}
export const collection = (won: ReturnType<typeof crownsWon>) =>
  `${won.length} of ${ROAD.length} crowns won. ${won.map(w => kingLabel(w.king, 1)).join(', ')}.`;

/** Put only the player's real crowns under the title, in the order won. No other part of Home moves. */
export function homeCrowns(home: HTMLElement) {
  const old = home.querySelector<HTMLElement>('.home-crowns'), won = crownsWon();
  if (!won.length) { old?.remove(); return; }
  const label = collection(won), holder = home.hasAttribute('data-hall') ? home : home.querySelector('.horizon') ?? home;
  if (old?.ariaLabel === label) { if (old.parentNode !== holder) holder.append(old); return; }
  const row = document.createElement('canvas');
  row.className = 'home-crowns'; row.setAttribute('role', 'img'); row.ariaLabel = label;
  row.width = 56 * won.length; row.height = 48;
  const sheet = new Image();
  sheet.onload = () => {
    const pen = row.getContext('2d');
    if (pen) won.forEach(({ king }, i) => paintCrown(pen, sheet, king, 28 + 56 * i, row.height));
  };
  sheet.src = CROWN_SHEET;
  old?.remove(); holder.append(row);
}
