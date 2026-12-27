/** A looping GIF of true pixels, for a browser that has no video encoder. Each picture holds only what changed. */
const CLEAR = 256, END = 257, SAME = 255;

/** The 255 colours that cover most of the drawing. The last place means "as before". */
export function paletteOf(pictures: readonly Uint8ClampedArray[]): number[] {
  const count = new Map<number, number>();
  for (const px of pictures) for (let i = 0; i < px.length; i += 4) { const c = px[i] << 16 | px[i + 1] << 8 | px[i + 2]; count.set(c, (count.get(c) ?? 0) + 1); }
  // Close shades share a place, so that a small bright part of the drawing keeps its own colour.
  const cells = new Map<number, [colour: number, n: number, most: number]>();
  for (const [c, n] of count) {
    const cell = c >> 3 & 0x1f1f1f, seen = cells.get(cell);
    if (!seen) cells.set(cell, [c, n, n]); else { seen[1] += n; if (n > seen[2]) { seen[0] = c; seen[2] = n; } }
  }
  return [...cells.values()].sort((a, b) => b[1] - a[1]).slice(0, SAME).map(([c]) => c);
}

const word = (n: number) => [n & 255, n >> 8 & 255];

export class Gif {
  private readonly parts: Uint8Array<ArrayBuffer>[] = [];
  private readonly near = new Map<number, number>();
  private last?: Uint8Array;
  private readonly table = new Int32Array(8192);
  private readonly codes = new Int16Array(8192);

  constructor(private readonly width: number, private readonly height: number, private readonly palette: readonly number[]) {
    const letters = (s: string) => [...s].map(c => c.charCodeAt(0));
    const colours = Array.from({ length: 256 }, (_, i) => palette[i] ?? 0).flatMap(c => [c >> 16, c >> 8 & 255, c & 255]);
    this.parts.push(new Uint8Array([...letters('GIF89a'), ...word(width), ...word(height), 0xf7, 0, 0, ...colours, 0x21, 0xff, 11, ...letters('NETSCAPE2.0'), 3, 1, 0, 0, 0]));
  }

  private index(c: number): number {
    const known = this.near.get(c);
    if (known !== undefined) return known;
    let best = 0, least = Infinity;
    this.palette.forEach((p, i) => {
      const r = (p >> 16) - (c >> 16), g = (p >> 8 & 255) - (c >> 8 & 255), b = (p & 255) - (c & 255), d = 3 * r * r + 6 * g * g + b * b;
      if (d < least) { least = d; best = i; }
    });
    this.near.set(c, best);
    return best;
  }

  /** `hundredths`: how long the picture stays, in 1/100 second. */
  add(px: Uint8ClampedArray, hundredths: number): void {
    const { width: w, height: h, last } = this, now = new Uint8Array(w * h);
    let before = -1, place = 0, left = w, top = h, right = -1, foot = -1;
    for (let y = 0, p = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, p++, i += 4) {
      const c = px[i] << 16 | px[i + 1] << 8 | px[i + 2];
      if (c !== before) { before = c; place = this.index(c); }
      now[p] = place;
      if (last && last[p] === place) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      foot = y;
    }
    if (right < 0) left = top = right = foot = 0;
    const wide = right - left + 1, high = foot - top + 1, part = new Uint8Array(wide * high);
    for (let y = 0, to = 0; y < high; y++) for (let x = 0, p = (y + top) * w + left; x < wide; x++, p++) part[to++] = last && last[p] === now[p] ? SAME : now[p];
    this.parts.push(new Uint8Array([0x21, 0xf9, 4, 0x05, ...word(hundredths), SAME, 0, 0x2c, ...word(left), ...word(top), ...word(wide), ...word(high), 0, 8]), this.pack(part));
    this.last = now;
  }

  /** The LZW of the format, in blocks of at most 255 bytes. */
  private pack(px: Uint8Array): Uint8Array<ArrayBuffer> {
    const { table, codes } = this;
    let out = new Uint8Array(px.length + 1024), at = 1, block = 0, bits = 0, held = 0, size = 9, next = 258;
    const byte = (b: number) => {
      if (at + 8 > out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; }
      out[at++] = b;
      if (at - block === 256) { out[block] = 255; block = at++; }
    };
    const put = (code: number) => { bits |= code << held; held += size; while (held >= 8) { byte(bits & 255); bits >>>= 8; held -= 8; } };
    table.fill(-1);
    put(CLEAR);
    let prefix = px[0];
    for (let i = 1; i < px.length; i++) {
      const key = prefix << 8 | px[i];
      let slot = Math.imul(key, 2654435) >>> 15 & 8191;
      while (table[slot] !== -1 && table[slot] !== key) slot = slot + 1 & 8191;
      if (table[slot] === key) { prefix = codes[slot]; continue; }
      put(prefix);
      if (next < 4096) { table[slot] = key; codes[slot] = next; if (next++ === 1 << size) size++; }
      else { put(CLEAR); table.fill(-1); next = 258; size = 9; }
      prefix = px[i];
    }
    put(prefix);
    put(END);
    if (held) byte(bits & 255);
    // Close the open block. An empty one is itself the end mark.
    if (at - block > 1) { out[block] = at - block - 1; out[at++] = 0; } else out[block] = 0;
    return out.slice(0, at);
  }

  finish(): Blob { return new Blob([...this.parts, new Uint8Array([0x3b])], { type: 'image/gif' }); }
}
