import type { Frame } from './sheet-pack.ts';

/**
 * The frame list of atlas.json from its short form in the web build (tools/lib/pixel-sheet.ts). The art tool puts the
 * frames in rows, from left to right with one empty pixel between them, so a place follows from the sizes before it.
 *
 * Groups are separated by `|`: a name, a colon, then the drawings, separated by `;`. `*` in the name is white, then
 * black, with the same drawings; `#` is the number of the drawing. A drawing is width, height, pivot and, for some,
 * the pixels below the foot. An empty number is the one of the drawing before it. `/` before a name starts a new row.
 */
export function unpackFrames(text: string, sheet: number): Record<string, Frame> {
  const frames: Record<string, Frame> = {};
  let x = 0, y = 0, tall = 0, last: number[] = [];
  for (const group of text.split('|')) {
    const [head, list] = group.split(':'), name = head.replace('/', ''), sizes = list.split(';').map(item => last = item.split(',').map((n, i) => n ? +n : last[i]));
    if (name !== head) x = sheet;
    for (const army of name.includes('*') ? ['white', 'black'] : ['']) sizes.forEach((size, number) => {
      if (x + size[0] > sheet) { x = 0; y += tall + 1; tall = 0; }
      frames[name.replace('*', army).replace('#', `${number}`)] = [x, y, ...size] as unknown as Frame;
      x += size[0] + 1; tall = Math.max(tall, size[1]);
    });
  }
  return frames;
}
