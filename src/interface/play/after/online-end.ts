import { fit, write } from '../page/letters';
import type { End } from './end';

/** Use the match's buttons themselves, including their handlers and busy states. The scroll has
 * room for Home, review, Share (or Decline) and one way to the less common actions. */
export interface OnlineWay { text: string; x: number; wide: number; disabled: boolean }
export function onlinePlaces(count: number, phone: boolean) {
  const centre = phone ? 292 : 354, span = phone ? 470 : 424, wide = span / count;
  return Array.from({ length: count }, (_, i) => ({ x: centre - span / 2 + (i + .5) * wide, wide }));
}
const label = (control: HTMLElement) => control.querySelector('[data-button-label]')?.textContent?.trim() || control.ariaLabel || control.textContent?.trim() || '';

export function onlineEnd(card: HTMLElement, phone: boolean, dot = phone ? 2 / 3 : 1, originX = 0): End | undefined {
  const one = (selector: string) => card.querySelector<HTMLElement>(selector);
  const home = one('.play-result-home'), main = one('.result-next [data-kind=main]') ?? home;
  if (!main) return;
  const decline = one('.result-next > button:not([data-kind=main], .play-result-home)');
  const past = one('.play-result-review'), share = one('.crown-print'), more = one('.result-more');
  const extra = [one('.play-result-new'), one('.play-result-friend')].filter((button): button is HTMLElement => !!button);
  const front = [home, past, decline ?? share].filter((button): button is HTMLElement => !!button && button !== main);
  // A thumbnail arrives asynchronously. Its place must stay free from the first frame.
  const reserve = !decline && !share && !!one('[data-print]');
  const first = reserve ? [...front, null] : front;
  const split = first.length + extra.length > 4;
  const back = split && more?.ariaExpanded === 'true';
  const keys = split && more ? [...(back ? extra : first), more] : [...first, ...extra];
  const boxes = onlinePlaces(keys.length, phone);
  const controls = [...card.querySelectorAll<HTMLElement>('button')];
  for (const control of controls) {
    const i = keys.indexOf(control);
    if (i < 0) { control.dataset.net = control === main ? 'main' : 'hidden'; continue; }
    const { x, wide } = boxes[i];
    control.dataset.net = 'link';
    control.style.setProperty('--link-left', `${(x - wide / 2) * dot - originX}px`);
    control.style.setProperty('--link-width', `${wide * dot}px`);
  }
  const cause = one('.play-result-cause'), facts = one('.play-result-facts');
  const reason = cause?.dataset.plain || cause?.textContent || '';
  return {
    title: one('h3')?.textContent ?? '', lines: [reason, facts?.textContent ?? ''].filter(Boolean),
    hangs: '', links: [], next: label(main),
    online: keys.map((key, i) => ({ ...boxes[i], text: key ? label(key) : '', disabled: !key || key.ariaDisabled === 'true' })),
  };
}

export function drawOnlineWays(pen: CanvasRenderingContext2D, links: readonly OnlineWay[], phone: boolean) {
  const y = phone ? 957 : 785;
  links.forEach(({ text, x, wide, disabled }, i) => {
    if (!text) return;
    const { size, lines } = fit(text, phone ? 24 : 20, wide - 8, 2, 'strong');
    const step = size + 2;
    write(pen, lines, { face: 'strong', size, step, tone: disabled ? 'umber' : 'ink', x: Math.round(x), y: y - Math.round((lines.length - 1) * step / 2) });
    if (i) { pen.fillStyle = '#ae7850'; pen.fillRect(Math.round(x - wide / 2), y - 16, 1, 33); }
  });
}
