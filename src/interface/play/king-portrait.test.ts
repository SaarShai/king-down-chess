import { readdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { KINGS, type KingName } from '../../rules/engine';
import { KING_FRAME, portraitName, portraitSrc } from './king-portrait';

/** The painted rows of a file: the first and the last row with an opaque pixel, over the file height. */
async function painted(file: string) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let top = -1, bottom = -1;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 24) { if (top < 0) top = y; bottom = y; break; }
  return { top: top / info.height, bottom: (bottom + 1) / info.height };
}

it('the frame table measures every king portrait file', async () => {
  const files = readdirSync('public/ui/kings').filter(f => f.endsWith('.webp')).map(f => f.replace('.webp', '')).sort();
  expect(Object.keys(KING_FRAME).sort()).toEqual(files);
  for (const name of files) {
    const { top, bottom } = await painted(`public/ui/kings/${name}.webp`);
    expect(Math.abs(KING_FRAME[name].fill - (bottom - top)), name).toBeLessThan(.002);
    expect(Math.abs(KING_FRAME[name].foot - (1 - bottom)), name).toBeLessThan(.002);
  }
});
it('a pixel king fills its file from the crown to the feet', async () => {
  for (const file of readdirSync('public/ui/pixel').filter(f => f.startsWith('king-'))) expect(await painted(`public/ui/pixel/${file}`), file).toEqual({ top: 0, bottom: 1 });
});
it('all 6 kings, Light and Dark, Powers on and off, have one painted height and one ground line', async () => {
  // The CSS: image height = H / --fill, moved down by --foot of its height. Use the true painted rows of each file.
  const H = 300, heights: number[] = [], grounds: number[] = [];
  const names = [...(Object.keys(KINGS) as KingName[]).flatMap(king => [portraitName(king, 0), portraitName(king, 1)]), portraitName(null, 0), portraitName(null, 1)];
  for (const name of names) {
    const { top, bottom } = await painted(`public/ui/kings/${name}.webp`), box = H / KING_FRAME[name].fill, shift = KING_FRAME[name].foot * box;
    heights.push(box * (bottom - top)); grounds.push(H + shift - box * (1 - bottom) - H);
  }
  for (const h of heights) expect(Math.abs(h - H)).toBeLessThan(1);
  for (const g of grounds) expect(Math.abs(g)).toBeLessThan(1);
});
it('the Spirit King uses one file with Powers off and on: no board-piece image on New Game', () => {
  expect(portraitSrc(null, 0)).toBe(portraitSrc('Spirit', 0));
  expect(portraitSrc(null, 0)).toBe('/ui/kings/spirit.webp');
  expect(portraitSrc(null, 1)).toBe('/ui/kings/shadow-b.webp');
  const setup = readFileSync('src/interface/play/setup-table.ts', 'utf8');
  expect(setup).not.toContain('/ui/pieces/king');
  expect(setup).not.toContain('art.figure(K');
});
it('the kings stand on the page: no plinth disc and no shadow under them', () => {
  const menus = readFileSync('src/interface/play/menus.css', 'utf8'), paper = readFileSync('src/interface/play/paper-skin-screens.css', 'utf8');
  expect(menus.match(/\.setup-figure \{[^}]*\}/)![0]).not.toMatch(/background|shadow|gradient/);
  expect(paper).not.toMatch(/\.setup-figure \{/);
  expect(`${menus}${paper}`).not.toMatch(/\.setup-figure[^{,]*\{[^}]*(drop-shadow|box-shadow)/);
  expect(menus).not.toContain('--plinth');
});
