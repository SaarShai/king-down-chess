import type { IdeaKind } from '../../../ideas/feature';
import { fill, oval } from '../field-guide/draw';
import type { Key } from '../page/frame';
import { ideaTitle } from './scroll';

export type GuideKind = Exclude<IdeaKind, 'feedback'>;

/** The last place belongs to the category. Its press is the one entry point for a future maker. */
export function emptyPlace(kind: GuideKind, phone: boolean, selected: boolean, open: () => void) {
  const card = kind === 'card', rule = kind === 'rule';
  const x = phone ? card ? 497 : rule ? 511 : 532 : card ? 581 : rule ? 601 : 599;
  const y = phone ? 266 : 162, half = card ? 67 : 40;
  const key: Key = { id: 'idea', text: ideaTitle(kind), at: [x - half, y - 45, half * 2, 90],
    marks: selected ? { 'aria-current': 'true' } : {}, press: open };
  function paint(pen: CanvasRenderingContext2D, pressed: string) {
    const dip = pressed === key.id ? 2 : 0;
    const bar = (color: string, left: number, top: number, w: number, h: number) => fill(pen, color, x + left, y + top + dip, w, h);
    const plus = (color: string, top: number, r: number, t: number) => {
      bar(color, -r, top - t, 2 * r + 1, 2 * t + 1);
      bar(color, -t, top - r, 2 * t + 1, 2 * r + 1);
    };
    if (card || rule) {
      // Leave the middle of the card unpainted. The rule is a narrower leaf with two rollers.
      const w = card ? 60 : 24, h = card ? 42 : 30;
      bar('#171422', -w - 2, -h - 2, w * 2 + 4, h * 2 + 4);
      bar('#c18c38', -w, -h, w * 2, h * 2);
      bar('#edddbb', 3 - w, 3 - h, w * 2 - 6, h * 2 - 6);
      bar('#fff1cd', 3 - w, 3 - h, w * 2 - 6, 2);
      if (rule) for (const row of [-30, 29]) {
        bar('#171422', -32, row - 5, 64, 11);
        bar('#81613f', -30, row - 3, 60, 7);
        bar('#ffdc98', -29, row - 2, 58, 2);
        bar('#e5ae64', -24, row, 48, 2);
      }
      plus('#8b571b', 0, 10, 2);
      if (selected) fill(pen, '#ffc452', x - w, y + 45, 2 * w, 3);
    } else {
      const foot = y + 30 + dip;
      oval(pen, '#080d18', x, foot + 3, 34, 5);
      oval(pen, selected ? '#ac6928' : '#34415a', x, foot, 31, 5);
      oval(pen, selected ? '#ffeb9d' : '#bacce2', x, foot - 3, 30, 5);
      oval(pen, selected ? '#644228' : '#525e75', x, foot - 4, 27, 4);
      oval(pen, selected ? '#bd893c' : '#8698ae', x, foot - 5, 24, 2);
      plus('#161324', -4, 16, 5);
      plus('#b2722f', -4, 14, 3);
      plus(selected ? '#fff9c8' : '#ffd476', -6, 14, 3);
      bar('#fff6c7', -3, -20, 7, 2);
      bar('#fff6c7', -14, -9, 11, 2);
    }
  }
  return { key, paint };
}
