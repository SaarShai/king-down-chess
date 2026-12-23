import type { Color, KingName } from '../../rules/engine';
import type { pixelOfferPortrait } from './PixelOffer';

/** The Pixel picture of the crown offer, with the calls of `offerPortrait`. It answers at once and fetches the Pixel
 * board's file on its own, so that the offline install stays free of the Pixel sheet. */
export function pixelOffer(stage: HTMLElement, king: KingName, side: Color) {
  let inner: ReturnType<typeof pixelOfferPortrait> = null, gone = false, last: [number, number] = [0, 0];
  void import('./PixelBoard').then(module => {
    if (gone) return;
    inner = module.pixelOfferPortrait(stage, king, side); inner?.draw(...last);
  }).catch(() => {}); // no file, no picture: the dialog stays with its words and buttons
  return {
    draw(t: number, a: number) { last = [t, a]; inner?.draw(t, a); },
    ready: () => !!inner?.ready(),
    dispose() { gone = true; inner?.dispose(); },
  };
}
