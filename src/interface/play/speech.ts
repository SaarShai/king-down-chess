/** The words that lie on your scroll in a match (oak/say.css): the sign that shows a clip, and the size of the letters. */
import { windowSize } from './window-size';
import { mark } from './insignia';

/** The turn alone: the foot says it, so your scroll stays free. */
export const calmTurn = (state: string) => /^(Your turn\.?|Your opponent to move\.|.+’s turn\.?)$/.test(state);

/** A play sign beside a name: its page of the Guide begins with the clip. */
export function clipSign(name: string, open: () => void): HTMLButtonElement {
  const sign = document.createElement('button');
  sign.type = 'button'; sign.className = 'play-clip'; sign.setAttribute('aria-label', `See how ${name} works`); sign.setAttribute('aria-haspopup', 'dialog');
  sign.append(mark('film')); sign.addEventListener('click', open);
  return sign;
}

/** Pixel draws its own letters, which are wider (pixel/dress.ts): it gives its way to dress the words before they are measured. */
let dressed: ((words: HTMLElement) => void) | undefined;
export const dressWords = (by?: (words: HTMLElement) => void) => { dressed = by; known.clear(); };
/** Measured once for each text and place: a second look at the same words costs no layout. */
const known = new Map<string, string>();
/** The paper keeps its height, so the letters of a long text get smaller, then the picture goes. Nothing is cut and nothing moves. */
export function fitWords(reader: HTMLElement) {
  const words = reader.querySelector<HTMLElement>('.play-narrator, .online-status');
  if (!words) { delete reader.dataset.fit; return; }
  const key = `${windowSize().join('x')} ${document.fonts.status} ${reader.parentElement?.dataset.says} ${reader.parentElement?.dataset.notice} ${reader.parentElement?.hasAttribute('data-next')} ${!!words.querySelector('img[src]')} ${words.querySelectorAll('button').length} ${words.textContent}`;
  const kept = known.get(key);
  if (kept !== undefined) { reader.dataset.fit = kept; return; }
  // The sign has a larger place for a finger, which counts as width: the words alone are measured. The rods take their part of the height.
  const copy = words.querySelector<HTMLElement>('.play-narr-copy') ?? words, rods = 2 * parseFloat(getComputedStyle(reader).paddingTop);
  for (let fit = 0; fit <= 4; fit++) {
    reader.dataset.fit = String(fit); dressed?.(words);
    if (fit < 4 && copy.scrollHeight <= reader.clientHeight - rods + 1 && copy.scrollWidth <= copy.clientWidth + 1) break;
  }
  if (known.size > 400) known.clear();
  known.set(key, reader.dataset.fit!);
}
