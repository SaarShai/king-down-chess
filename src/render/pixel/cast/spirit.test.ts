import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import atlas from '../atlas.json';
import { castArt } from './load';

// The board must show through the robe. His sleeves part further when he lunges,
// and the opening moves to the right of the hanging glove when he bows down.
function opening(width: number, pivot: number, solid: (x: number) => boolean) {
  let clear = 0, widest = 0;
  for (let x = Math.max(0, pivot - 9); x < Math.min(width, pivot + 16); x++) {
    clear = solid(x) ? 0 : clear + 1;
    widest = Math.max(widest, clear);
  }
  return widest;
}

it.each(['king-spirit', 'painted/king-spirit', 'meet/king-spirit', 'end/king-spirit-win', 'card/mercy'])('%s keeps the Spirit King hollow through each movement', async name => {
  const { sheet, width, numbers } = await castArt(new Uint8Array(readFileSync(new URL(`./sheets/${name}.png`, import.meta.url))));
  for (const [act, clip] of Object.entries(sheet.clips)) {
    if (act === 'burst' || act === 'stamp' || act === 'under') continue; // The burst is light alone. The glove strike has its own test. Under his leap stands a pawn.
    for (const [cell] of clip.frames) {
      const [x, y, w, h, pivot] = sheet.cells[cell];
      // When he fades out, some cells show only the helmet and beard.
      if (h < 48 && act !== 'lose' && act !== 'fall') continue;
      const row = (y + h - 6) * width + x;
      // Both armies share the same transparent colour number.
      expect(opening(w, pivot, i => numbers[row + i] !== 0), `${act} cell ${cell}`).toBeGreaterThanOrEqual(7);
    }
  }
});

it('keeps the opening in both armies before movement sheets arrive and when the king gives up his crown', async () => {
  const pixels = await sharp('src/render/pixel/atlas.webp').ensureAlpha().raw().toBuffer();
  for (const [name, [x, y, w, h, pivot]] of Object.entries(atlas.frames)) {
    if (!name.startsWith('king-spirit-') || name.startsWith('king-spirit-crown-')) continue;
    const row = (y + h - 6) * atlas.width + x;
    expect(opening(w, pivot, i => pixels[4 * (row + i) + 3] !== 0), name).toBeGreaterThanOrEqual(10);
  }
});
