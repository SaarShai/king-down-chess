/**
 * The standing Pixel figures (src/render/pixel/stand-in.webp), cut from atlas.webp at full size, side by side in the
 * order of `standing` below. The board shows them while the whole sheet is on its way (src/render/pixel/PixelBoardSheet.ts).
 *
 *   node tools/build-pixel-stand-in.mjs
 *
 * Run it again after a change to atlas.webp or atlas.json; src/render/pixel/PixelBoardSheet.test.ts fails until then.
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const at = name => fileURLToPath(new URL(`../src/render/pixel/${name}`, import.meta.url));
export async function standInPixels() {
  const { frames } = JSON.parse(readFileSync(at('atlas.json'), 'utf8')), keys = Object.keys(frames).filter(key => /^[a-z]+(-[a-z]+)?-(white|black)-0$/.test(key) && !key.includes('-attack-') && !key.startsWith('fx-')).sort();
  let width = 0, height = 0;
  const cells = keys.map(key => { const [x, y, w, h] = frames[key], cell = { left: x, top: y, width: w, height: h, to: width }; width += w; height = Math.max(height, h); return cell; });
  const parts = await Promise.all(cells.map(async ({ to, ...cell }) => ({ input: await sharp(at('atlas.webp')).extract(cell).png().toBuffer(), left: to, top: 0 })));
  return { keys, image: sharp({ create: { width, height, channels: 4, background: '#0000' } }).composite(parts) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { keys, image } = await standInPixels(), file = await sharp(await image.png().toBuffer()).webp({ lossless: true, effort: 6 }).toBuffer();
  await writeFile(at('stand-in.webp'), file); console.log(`${keys.length} figures, ${file.length} bytes`);
}
