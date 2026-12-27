import { fill, shape } from './draw';

export const PAPER = '#f5e8cc';
export const tabX = (phone: boolean, i: number) => phone ? 88 + 136 * i : 149 + 140 * i;

/** The lower menu is a narrow parchment. The chosen name points into it. */
export function guideTabs(pen: CanvasRenderingContext2D, phone: boolean, index: number): void {
  const x = tabX(phone, index), dark = '#060b17';
  const [middle, half, start, end, top] = phone ? [292, 280, 210, 320, 154] : [359, 302, 105, 209, 63];
  const strip = (inset: number, y: number, h: number, tone: string) =>
    fill(pen, tone, middle - half + inset, start + y, (half - inset) * 2, end - start + h);
  strip(0, 0, 2, dark);
  strip(3, 1, -2, '#b69d80');
  strip(4, 3, -6, '#ebd9b4');
  strip(7, 5, -12, PAPER);
  for (const d of [middle - half + 1, middle + half - 15]) {
    fill(pen, dark, d - 2, start - 4, 18, end - start + 10);
    fill(pen, '#988676', d, start - 2, 14, end - start + 5);
    fill(pen, '#d7c09a', d + 2, start - 2, 10, end - start + 5);
    fill(pen, '#fff3d8', d + 4, start - 1, 4, end - start + 3);
    for (const y of [start, end]) fill(pen, '#4a3640', d + 3, y - 1, 8, 2);
  }
  for (const [by, w, c] of [[5, 63, dark], [3, 61, '#ad7930'], [0, 60, '#ffda81']] as const) {
    shape(pen, c, c, [
      [x - w, top + by], [x + w, top + by], [x + w, start - 10 + by],
      [x, start + 6 + by], [x - w, start - 10 + by],
    ]);
  }
  fill(pen, '#fff0ac', x - 59, top + 1, 119, 3);
  for (const k of [-1, 1]) fill(pen, '#c68e38', x + 54 * k, top, 2, start - top - 8);
}
