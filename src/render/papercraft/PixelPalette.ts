/** The one palette of the pixel board and its valley: evening stone, gold, embers and water,
 * then the few strong colours that a power brings. It never changes, so no pixel flickers. */
const PALETTE = ('000002 040a15 011118 011a20 231c1f 04242a 122c38 3b2720 153535 1e3649 3b3535 204254 642d22 4a3e34 2c4b58 275072 ' +
  '4a4e4a 6a482e 345766 933728 4c5e65 64594b 855733 2a7169 686663 476f84 7c6a54 c54526 9e683b 777673 8b7560 648c94 ' +
  'ae784e 978470 929055 ee5b1f c28759 a7957f ce9363 f9831f ea9e62 d1ae7d 92bec2 fdb32b f1c881 ffdd3e c4e7e5 fffdaa ' +
  '3f7d3a 8cc45a 5a3a80 9a6bc8 d8352c 6fb8e8 ffffff').split(' ').map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)));

/** Steps on each side of the colour cube. */
export const CUBE = 32;

/** Oklab: equal steps look equal. */
function lab(red: number, green: number, blue: number): [number, number, number] {
  const line = (v: number) => (v /= 255) > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92;
  const r = line(red), g = line(green), b = line(blue);
  const l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
  return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s];
}

let cube: Uint8Array<ArrayBuffer> | undefined;
/** The palette colour for each cell of the colour cube, as RGBA bytes with red fastest. */
export function paletteCube(): Uint8Array<ArrayBuffer> {
  if (cube) return cube;
  const inks = PALETTE.map(([r, g, b]) => lab(r, g, b)), out = new Uint8Array(CUBE ** 3 * 4), clamp = (v: number) => Math.min(255, Math.max(0, v));
  let at = 0;
  for (let b = 0; b < CUBE; b++) for (let g = 0; g < CUBE; g++) for (let r = 0; r < CUBE; r++) {
    // A little more contrast and colour before the choice: few colours need clear steps.
    const [x, y, z] = [r, g, b].map(v => ((v + .5) * 256 / CUBE - 128) * 1.12 + 128), grey = (x + y + z) / 3;
    const [L, A, B] = lab(clamp(grey + (x - grey) * 1.08), clamp(grey + (y - grey) * 1.08), clamp(grey + (z - grey) * 1.08));
    let best = 0, least = Infinity;
    for (let i = 0; i < inks.length; i++) {
      const d = (inks[i][0] - L) ** 2 + (inks[i][1] - A) ** 2 + (inks[i][2] - B) ** 2;
      if (d < least) { least = d; best = i; }
    }
    const [red, green, blue] = PALETTE[best];
    out[at++] = red; out[at++] = green; out[at++] = blue; out[at++] = 255;
  }
  return cube = out;
}

/** The offset of a colour's palette entry in the cube. */
export const cubeAt = (r: number, g: number, b: number): number => 4 * ((r >> 3) + CUBE * ((g >> 3) + CUBE * (b >> 3)));

/** Break-up order in a 4 x 4 block, 0 to 15. */
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;
