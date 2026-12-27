// Weight the glint over the bow and the light above the courtyard. Painting coordinates are 480 by 240.
// Run from the worktree root. The shader reads these two data channels in the same space as the painting.
import { execFileSync } from 'node:child_process';
const width = 384, height = 192;
const rgb = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i++) {
  const x = (i % width + .5) * 480 / width, y = (Math.floor(i / width) + .5) * 240 / height;
  const glow = (cx, cy, rx, ry) => Math.max(0, 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2);
  rgb[3 * i] = Math.round(255 * Math.max(glow(192, 91, 38, 34), glow(247, 72, 60, 27), glow(226, 103, 85, 32)));
  rgb[3 * i + 1] = Math.round(255 * Math.max(glow(111, 146, 74, 81), glow(360, 115, 72, 90)));
}
execFileSync('magick', ['-size', `${width}x${height}`, '-depth', '8', 'rgb:-', '-define', 'webp:lossless=true',
  'src/plugin/assets/card-motion/giftring.webp'], { input: rgb });
