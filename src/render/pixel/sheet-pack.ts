/**
 * The download form of the Pixel sheet (atlas.webp). The two armies are one drawing in two sets of colours, so each
 * drawing is stored one time: one number for each pixel, and for each number its white and its black colour. The build
 * makes it from atlas.webp (tools/lib/pixel-sheet.ts); every pixel comes back exactly (PixelBoardSheet.test.ts).
 *
 * The bytes, before the deflate: a count of palettes; for each palette the drawings it serves (2 bytes, low byte first),
 * its colours (1 byte) and six bytes for each colour (red, green, blue for white, then for black). Then the pixels of all
 * drawings, row by row. Number 0 is a clear pixel; number n is colour n - 1.
 */
export type Frame = readonly [x: number, y: number, w: number, h: number, pivot: number, below?: number];
/** A drawing: its frame, and the same drawing in black. An effect has no second frame. */
export type Drawing = readonly [key: string, black?: string];

const BLACK = /(^|-)black(-|$)/;
const as = (key: string, army: string) => key.replace(/(^|-)(?:white|black)(-|$)/, `$1${army}$2`);
/** The two standing drawings of a figure: at rest, and with the chest up. They are part of the board's code. */
export const breathes = (key: string) => /^(?:king-[a-z]+|[a-z]+)-(?:white|black)-[01]$/.test(key) && !key.startsWith('fx-');
/** The drawings of one part, in the order of atlas.json. A black frame of another size is a drawing of its own. */
export function drawings(frames: Record<string, Frame>, part: 'standing' | 'rest'): Drawing[] {
  const twin = (key: string, other: string) => key !== other && other in frames && frames[key][2] === frames[other][2] && frames[key][3] === frames[other][3];
  return Object.keys(frames).filter(key => breathes(key) === (part === 'standing') && !(BLACK.test(key) && twin(key, as(key, 'white'))))
    .map(key => twin(key, as(key, 'black')) ? [key, as(key, 'black')] : [key]);
}

/** Draw a part into the pixels of a picture that is `width` wide. `at` gives the place of a frame there. */
export function draw(bytes: Uint8Array, list: readonly Drawing[], frames: Record<string, Frame>, out: Uint32Array, width: number, at: (key: string) => readonly [x: number, y: number, ...unknown[]] = key => frames[key]): void {
  const palettes: { until: number; white: Uint32Array; black: Uint32Array }[] = [];
  let from = 1, until = 0;
  for (let i = 0; i < bytes[0]; i++) {
    const count = bytes[from + 2], white = new Uint32Array(256), black = new Uint32Array(256);
    until += bytes[from] | bytes[from + 1] << 8; from += 3;
    for (let n = 1; n <= count; n++, from += 6) {
      white[n] = (255 << 24 | bytes[from + 2] << 16 | bytes[from + 1] << 8 | bytes[from]) >>> 0;
      black[n] = (255 << 24 | bytes[from + 5] << 16 | bytes[from + 4] << 8 | bytes[from + 3]) >>> 0;
    }
    palettes.push({ until, white, black });
  }
  let palette = 0;
  list.forEach(([key, dark], i) => {
    while (i >= palettes[palette].until) palette++;
    const { white, black } = palettes[palette], [, , w, h] = frames[key], [x, y] = at(key), [bx, by] = dark ? at(dark) : [0, 0];
    for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
      const n = bytes[from++];
      if (!n) continue;
      out[(y + row) * width + x + col] = white[n];
      if (dark) out[(by + row) * width + bx + col] = black[n];
    }
  });
  if (from !== bytes.length) throw new Error('The pixel sheet has a wrong length.');
}

/** Undo the deflate. Every browser of the build target has the stream (vite.config.ts, buildTarget). */
export async function inflate(packed: BodyInit): Promise<Uint8Array> {
  const stream = new Response(packed).body!.pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
