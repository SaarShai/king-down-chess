import { PLAIN_KINGS } from '../../../rules/engine';
import type { CrownOffer, CrownOfferOptions } from '../../crown/offer';
import { offerWords } from '../../crown/words';
import { drawClose, GOLD, MATCH, PARTS } from '../before/kings';
import { inHall } from '../hall/asked';
import { openPage, type Page } from '../page/frame';
import { clothQuestion } from './cloth';


const SHADOW = `${MATCH}offer-shadow.webp`;
/** A press meant for End turn can still be on its way when the page comes: the sword lies at the same place. */
const HOLD = 700;

export function crownOffer(match: HTMLElement, { king, side, name, winsCrown, onAccept, onDecline }: Pick<CrownOfferOptions, 'king' | 'side' | 'name' | 'winsCrown' | 'onAccept' | 'onDecline'>): CrownOffer {
  let done = false, taken = false, page: Page | undefined, shut = () => {};
  const words = winsCrown ? offerWords.crown : offerWords.win, end = () => { if (done) return; done = true; if (taken) onAccept(`The ${name} gave up.`); else onDecline(); };
  const hang = () => {
    if (done) return; const ask = clothQuestion({ title: words, say: `The ${name} offers to give up.`, stay: offerWords.no, go: offerWords.yes, onGo: () => { taken = true; } });
    shut = () => { ask.element.close('cancel'); }; document.body.append(ask.element); ask.open(match);
    ask.element.addEventListener('close', () => { ask.element.remove(); end(); }, { once: true });
  };
  const stand = async () => {
    const came = performance.now(), ready = () => performance.now() - came > HOLD;
    page = await openPage({
      scene: SHADOW, pictures: [PARTS], words: [{ text: words, as: 'h1', word: { size: 28, room: 400, x: 359, y: 785, tone: 'ink' } }],
      keys: [{ id: 'yes', at: [214, 838, 390, 76], text: offerWords.yes, word: { size: 30, x: 402, y: 876, tone: GOLD }, press: () => { if (ready()) { taken = true; page?.close(); } } }, { id: 'no', at: [644, 17, 58, 58], text: offerWords.no, press: () => { if (ready()) page?.close(); } }],
      paint: (pen, pressed, picture) => drawClose(pen, picture, pressed === 'no' ? 'close' : ''),
    }, { name: `The ${name} offers to give up.`, under: match, closed: end });
    if (!page) hang(); else if (done) page.close(); else shut = () => page?.close();
  };
  if ((king ?? PLAIN_KINGS[side]) === 'Shadow' && inHall()) void stand(); else hang();
  return { close() { done = true; shut(); }, restore() {} };
}
