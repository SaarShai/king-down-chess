/** The parts of the interface, drawn again in the pixels of a character. Every part keeps its size on the screen and gets more pixels, or fewer.
 * `r` says how many pixels of a character stand along one pixel of the old drawing (2 CSS px): 2 in a window of 718 x 937, 3 on a phone.
 * Flat tones and hard edges only. Nothing here touches the page: a drawing is a field of colours, so a test can read it. */
export class Cells {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  constructor(readonly w: number, readonly h: number) { this.data = new Uint8ClampedArray(w * h * 4); }
  dot(x: number, y: number, colour?: string): void {
    if (!colour || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const n = parseInt(colour, 16), i = (y * this.w + x) * 4;
    this.data[i] = n >> 16; this.data[i + 1] = n >> 8 & 255; this.data[i + 2] = n & 255; this.data[i + 3] = 255;
  }
  box(x: number, y: number, w: number, h: number, colour?: string): void { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, colour); }
  at(x: number, y: number): string { const i = (y * this.w + x) * 4; return this.data[i + 3] ? [0, 1, 2].map(k => this.data[i + k].toString(16).padStart(2, '0')).join('') : ''; }
}

export const INK = '1c131c';
const GOLD = ['fffbd6', 'fff3a6', 'facd61', 'eea930', 'd08224', 'a8641e', '784013', '4a2410'], IRON = ['b4b8bb', '8d8d95', '6f7375', '4c505c', '363b47', '262835', '181f28', '100b0e'];
/** A size of the old drawing in the new pixels. A line never disappears. */
export const grow = (old: number, r: number): number => Math.max(1, Math.round(old * r));
/** The same number for the same place, on every visit. */
const roll = (a: number, b = 0, c = 0): number => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };

/** How deep a pixel lies inside a plate with round corners, and how much its rim looks at the light, which comes from the upper left. */
function rim(x: number, y: number, w: number, h: number, round: number): [deep: number, light: number] {
  const px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - (w / 2 - round), qy = Math.abs(py) - (h / 2 - round);
  const corner = qx > 0 && qy > 0, deep = corner ? round - Math.hypot(qx, qy) : round - Math.max(qx, qy);
  const nx = corner ? qx / Math.hypot(qx, qy) : Number(qx > qy), ny = corner ? qy / Math.hypot(qx, qy) : Number(qx <= qy);
  return [deep, -(nx * Math.sign(px) * .5 + ny * Math.sign(py) * .86)];
}

/** A plate that can be cut into nine: corners, repeating edges, a flat middle. `rows` are the rings from the rim inwards, each with its tone in the light, at the side and in the shade. */
type Ring = readonly [wide: number, light: string, side: string, shade: string];
function slab(size: number, round: number, rings: Ring[], face: string): Cells {
  const out = new Cells(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [deep, light] = rim(x, y, size, size, round); if (deep < .3) continue;
    let from = 0, tone = face;
    for (const [wide, up, side, down] of rings) { if (deep < from + wide) { tone = light > .6 ? up : light > -.3 ? side : down; break; } from += wide; }
    out.dot(x, y, tone);
  }
  return out;
}
/** A round head of a nail: a dark bed, a body, one bright point. */
function nail(out: Cells, x: number, y: number, r: number, tones: string[]): void {
  const n = Math.max(1, Math.round(1.3 * r)); if (n < 2) { out.dot(x, y, tones[0]); return; }
  for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) {
    const far = Math.hypot(i + .5 - n / 2, j + .5 - n / 2);
    if (far < n / 2 + .25) out.dot(x + i, y + j, i + j < n - 1 ? tones[1] : tones[2]); else if (far < n / 2 + 1 && i + j >= n - 1) out.dot(x + i, y + j, tones[3]);
  }
  out.dot(x + Number(n > 2), y + Number(n > 2), tones[0]);
}

/** The iron plate of a button that helps: `slice` is where it is cut. */
export function plate(r: number, state: 'up' | 'down' | 'off' = 'up'): { cells: Cells; slice: number } {
  const slice = grow(7, r), size = slice * 2 + grow(8, r), up = state === 'up', line = Math.max(1, Math.round(r * .5));
  const face = up ? IRON[5] : IRON[6];
  const cells = slab(size, grow(3, r), [
    [Math.max(1, Math.round(r * .75)), INK, INK, INK],
    [line, up ? IRON[1] : IRON[6], up ? IRON[2] : IRON[6], IRON[4]],
    [line, up ? IRON[2] : IRON[7], up ? IRON[3] : IRON[6], up ? IRON[4] : IRON[3]],
    [grow(1.6, r), up ? IRON[4] : IRON[6], up ? IRON[4] : IRON[5], IRON[4]],
    [line, IRON[6], IRON[6], up ? IRON[3] : IRON[5]],
  ], face);
  if (state !== 'off') { const n = Math.max(1, Math.round(1.3 * r)), a = grow(3.4, r), b = size - a - n; for (const [x, y] of [[a, a], [b, a], [a, b], [b, b]]) nail(cells, x, y, r, [IRON[1], IRON[2], IRON[3], IRON[6]]); }
  return { cells, slice };
}
/** The gold bar of the one action that goes on. */
export function bar(r: number, down = false): { cells: Cells; slice: number } {
  const slice = grow(9, r), size = slice * 2 + grow(8, r), line = Math.max(1, Math.round(r * .5));
  const cells = slab(size, grow(3, r), [
    [Math.max(1, Math.round(r * .75)), INK, INK, INK],
    [line, down ? GOLD[5] : GOLD[0], down ? GOLD[5] : GOLD[2], down ? GOLD[4] : GOLD[6]],
    [line, down ? GOLD[4] : GOLD[1], down ? GOLD[4] : GOLD[2], down ? GOLD[3] : GOLD[5]],
    [grow(1, r), down ? GOLD[4] : GOLD[2], GOLD[3], GOLD[4]],
    [grow(1.5, r), GOLD[3], GOLD[3], GOLD[3]],
    [line, GOLD[5], GOLD[5], GOLD[5]],
    [line, down ? GOLD[3] : GOLD[2], down ? GOLD[3] : GOLD[2], GOLD[2]],
  ], GOLD[3]);
  // The inlaid line turns inwards at each corner, round a small nail.
  const a = Math.max(1, Math.round(r * .75)) + 2 * line + grow(1, r) + grow(1.5, r), n = grow(2.6, r), far = size - 1;
  for (let j = 0; j < n + line; j++) for (let i = 0; i < n + line; i++) {
    const d = Math.hypot(i + .5, j + .5), tone = d < n - .2 ? GOLD[3] : d < n + line - .2 ? GOLD[5] : undefined; if (!tone) continue;
    for (const [x, y] of [[a + i, a + j], [far - a - i, a + j], [a + i, far - a - j], [far - a - i, far - a - j]]) cells.dot(x, y, tone);
  }
  const m = Math.max(1, Math.round(1.3 * r)), at = a + Math.round(r * .25), to = size - at - m;
  for (const [x, y] of [[at, at], [to, at], [at, to], [to, to]]) nail(cells, x, y, r, [GOLD[1], GOLD[2], GOLD[4], GOLD[5]]);
  return { cells, slice };
}

/** A ring of brass, round like a rope: its outer rim and its inner rim catch the light on opposite sides. */
function brass(out: Cells, r: number, inside: (x: number, y: number, deep: number, light: number) => string | undefined): Cells {
  const n = out.w, c = n / 2, ink = Math.max(1, Math.round(r * .75)), ring = grow(2, r), line = Math.max(1, Math.round(r * .5));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x + .5 - c, dy = y + .5 - c, d = Math.hypot(dx, dy), deep = c - d; if (deep < .15) continue;
    const light = d ? -(dx * .55 + dy * .83) / d : 1;
    if (deep < ink) { out.dot(x, y, INK); continue; }
    if (deep < ink + ring) {
      const p = (deep - ink) / ring, s = light * Math.cos(Math.PI * p) * .95 + Math.sin(Math.PI * p) * .3;
      out.dot(x, y, GOLD[s > .86 ? 1 : s > .5 ? 2 : s > .16 ? 3 : s > -.16 ? 4 : s > -.55 ? 5 : 6]); continue;
    }
    if (deep < ink + ring + line) { out.dot(x, y, INK); continue; }
    out.dot(x, y, inside(x, y, deep - ink - ring - line, light));
  }
  return out;
}
/** The round iron button: menu, back, guide. */
export const disc = (r: number, down = false): Cells => brass(new Cells(grow(22, r), grow(22, r)), r, (_, __, deep, light) => down ? IRON[deep < r && light > .2 ? 7 : 6]
  : deep < r * .9 && light > .25 ? IRON[7] : deep < r * .9 && light < -.45 ? IRON[3] : deep < r * 2 && light < -.6 ? IRON[4] : IRON[5]);

/** The enamel of the twelve powers: light, middle, shade, and the deep tone under the sign. */
export const ENAMEL: Record<string, readonly [string, string, string, string]> = {
  strike: ['c25a3a', 'a8452c', '87351f', '5a2018'], 'ice-wall': ['3a8a80', '2a7169', '1f5752', '123d3a'], 'holy-light': ['a5651f', '8e511e', '784013', '542a0c'], 'death-touch': ['5c4f6c', '473c56', '372d44', '211726'],
  freeze: ['3c76a6', '2c5f8a', '204a6c', '143450'], haste: ['8e4530', '723423', '592619', '3c170f'], flight: ['35678a', '275072', '1e3f5c', '122a40'], sacrifice: ['643872', '4e2a5a', '3d2048', '261230'],
  march: ['66733a', '4f5a26', '3e471d', '282e12'], leap: ['317452', '245c40', '1a4630', '0f2e1f'], mercy: ['bd5468', 'a34556', '823444', '58202c'], darkness: ['4e4b66', '3b3850', '2d2b40', '1c1a2a'],
};
/** A power: the brass ring, two tones of enamel, and its sign with one lit and one shaded edge. `sign` answers for a cell whether the sign covers it. */
export function medal(r: number, power: string, sign: (x: number, y: number) => boolean): Cells {
  const [pale, face, shade, deepest] = ENAMEL[power] ?? ENAMEL.darkness, n = grow(22, r), drop = Math.max(1, Math.round(r * .6)), out = new Cells(n, n);
  return brass(out, r, (x, y, deep, light) => {
    if (sign(x, y)) return !sign(x, y + 1) && r >= 1.5 ? 'd9b099' : 'fff3e0';
    if (sign(x, y - drop) || sign(x - Math.max(1, drop >> 1), y - drop)) return deepest;
    if (deep < r * .8 && light > .1) return deepest;
    return deep < r * 1.6 && light < -.55 ? pale : y > n * .64 + (x - n / 2) * -.12 ? shade : face;
  });
}

const VS = ['###....###..#####.', '.##....##..##...##', '.##....##..##....#', '.##....##..###....', '..##..##....####..', '..##..##.....####.', '..##..##.......###', '...####....#....##', '...####....##...##', '....##.....######.', '....##.....#.###..'];
/** The seal between the two Kings before a match: a brass coin, dark inside, so that it is seen before fire and snow. */
export function versus(): Cells {
  const n = 35, x0 = 9, y0 = 12, on = (x: number, y: number) => VS[y - y0]?.[x - x0] === '#';
  return brass(new Cells(n, n), 1.6, (x, y, deep, light) => on(x, y) ? y - y0 < 3 ? 'fff3a6' : y - y0 < 8 ? 'facd61' : 'eea930' : on(x, y - 1) || on(x - 1, y - 1) ? '05161b' : deep < 1.4 && light > .1 ? '05161b' : y > 20 ? '0b2b31' : '12393f');
}

/** Four planks of oak. The tile is 256 CSS px wide and high, and its middle is the middle of the table: no joint and no nail stands there, behind the words. */
export function oak(r: number): Cells {
  const n = grow(128, r), out = new Cells(n, n), tall = [0, 1, 2, 3, 4].map(i => Math.round(i * n / 4)), BASE = ['7b3c1c', '7d3e1d', '793a1b', '7c3d1c'];
  for (let k = 0; k < 4; k++) {
    const top = tall[k], high = tall[k + 1] - top, joint = Math.round(n * [.075, .82, .19, .93][k]);
    out.box(0, top, n, high, BASE[k]);
    // The grain: thin threads that follow one slow wave, broken at uneven places. A thread is one pixel high at every size.
    const threads = Math.round(high / (3.1 * Math.sqrt(r)));
    for (let t = 0; t < threads; t++) {
      const y0 = top + 3 * r + roll(k, t, 1) * (high - 5 * r), wave = (.5 + roll(k, t, 2)) * r, turns = 1 + Math.floor(roll(k, t, 3) * 2), tone = roll(k, t, 4);
      let x = Math.floor(roll(k, t, 5) * 30 * r);
      while (x < n) {
        const long = Math.round((5 + roll(k, t, x) * 22) * r);
        for (let i = x; i < Math.min(n, x + long); i++) out.dot(i, Math.round(y0 + wave * Math.sin(2 * Math.PI * turns * i / n + t)), tone > .82 ? '84481e' : tone > .3 ? '743718' : '6e3318');
        x += long + Math.round((10 + roll(k, x, t) * 46) * r);
      }
    }
    // The gap between two planks: a dark line, the lit edge of the next plank, and a softer line below it.
    const line = Math.max(1, Math.round(r * .5));
    out.box(0, top, n, line, '56250f'); out.box(0, top + line, n, line, '8a4c22'); out.box(0, top + 2 * line, n, 1, '80421e'); out.box(0, top + high - line, n, line, '6a3016');
    out.box(joint, top + line, line, high - line, '56250f'); out.box(joint + line, top + line, line, high - 2 * line, '8a4c22');
    for (const x of [joint - grow(4, r), joint + grow(4, r)]) for (const y of [top + grow(5, r), top + high - grow(5, r)]) nail(out, x, y, r, ['7b3c1c', '672d15', '602a13', '743718']);
  }
  return out;
}
/** The iron beam that closes the top of the wood. */
export function beam(r: number): Cells {
  const w = grow(48, r), h = grow(5, r), out = new Cells(w, h), ink = Math.max(1, Math.round(r * .5));
  for (let y = 0; y < h; y++) {
    const p = (y - ink + .5) / (h - 2 * ink), tone = y < ink || y >= h - ink ? INK : IRON[p < .16 ? 1 : p < .36 ? 2 : p < .62 ? 3 : p < .86 ? 4 : 5];
    out.box(0, y, w, 1, tone);
  }
  const line = Math.max(1, Math.round(r * .5)); // where two lengths meet, and the nails beside it
  out.box(0, ink, line, h - 2 * ink, IRON[6]); out.box(line, ink, line, h - 2 * ink - 1, IRON[1]);
  for (const x of [grow(4, r), w - grow(5, r)]) nail(out, x, Math.round(h / 2 - r * .65), r, [IRON[0], IRON[1], IRON[2], IRON[6]]);
  for (let i = 0; i < 5 * r; i++) out.dot(Math.round((9 + roll(i, 3) * 32) * r), Math.round(h * (.45 + .4 * roll(i, 4))), IRON[roll(i, 5) > .5 ? 3 : 5]);
  return out;
}
/** The brass corners with their nails and the iron between them, for a panel that stands free. */
export function frame(r: number): { cells: Cells; slice: number } {
  const slice = grow(16, r), size = slice * 2 + grow(24, r), out = new Cells(size, size), wide = grow(5, r), ink = Math.max(1, Math.round(r * .5));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const edge = Math.min(x, y, size - 1 - x, size - 1 - y); if (edge >= wide) continue;
    const top = edge === y || edge === x, p = (edge - ink + .5) / (wide - 2 * ink), q = top ? p : 1 - p;
    out.dot(x, y, edge < ink || edge >= wide - ink ? INK : IRON[q < .16 ? 1 : q < .36 ? 2 : q < .62 ? 3 : q < .86 ? 4 : 5]);
  }
  // Every twelve pixels of the old drawing two lengths of iron meet, with a rivet between the joints.
  const seam = Math.max(1, Math.round(r * .5)), head = Math.max(2, Math.round(1.3 * r)), rows = wide - 2 * ink, mid = ink + Math.round((rows - head) / 2), rivet = [IRON[0], IRON[1], IRON[3], IRON[6]] as [string, string, string, string];
  for (let k = 0; k < 2; k++) for (const far of [0, size - wide]) {
    const at = slice + grow(4 + 12 * k, r), on = slice + grow(9 + 12 * k, r);
    out.box(at, far + ink, seam, rows, IRON[6]); out.box(at + seam, far + ink, seam, rows - seam, IRON[1]); nail(out, on, far + mid, r, rivet);
    out.box(far + ink, at, rows, seam, IRON[6]); out.box(far + ink, at + seam, rows - seam, seam, IRON[1]); nail(out, far + mid, on, r, rivet);
  }
  const arm = grow(14, r), hole = grow(9, r), a = grow(13.5, r), line = Math.max(1, Math.round(r * .5));
  for (let j = 0; j < arm; j++) for (let i = 0; i < arm; i++) {
    const cut = Math.hypot(arm - .5 - i, arm - .5 - j) - hole, out0 = Math.min(i, j), end = Math.max(i, j); if (cut < 0) continue;
    for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const x = fx ? size - 1 - i : i, y = fy ? size - 1 - j : j, lit = (fy ? -1 : 1) * (j <= i ? 1 : .4) + (fx ? -.5 : .5) * (i < j ? 1 : .3);
      const tone = i + j < ink ? undefined : out0 < ink || cut < ink || end >= a - 1 ? INK : out0 < ink + line ? lit > 0 ? GOLD[1] : GOLD[5] : cut < ink + line ? lit > 0 ? GOLD[5] : GOLD[2] : out0 < ink + 2 * line ? lit > 0 ? GOLD[2] : GOLD[4] : GOLD[3];
      if (tone) out.dot(x, y, tone);
    }
  }
  const n = Math.max(1, Math.round(1.3 * r)), at = grow(3, r), to = size - at - n, along = grow(10, r), back = size - along - n;
  for (const [x, y] of [at, to].flatMap(y => [at, along, back, to].map(x => [x, y])).concat([along, back].flatMap(y => [[at, y], [to, y]]))) nail(out, x, y, r, [GOLD[0], GOLD[1], GOLD[4], GOLD[6]]);
  return { cells: out, slice };
}
/** A rod of a scroll: `h` pixels high, with a gold cap at each end. The middle is one column that repeats. */
export function rod(r: number, h: number): { cells: Cells; cap: number } {
  const cap = grow(5, r), out = new Cells(cap * 2 + 1, h), ink = Math.max(1, Math.min(Math.floor(h / 5), Math.round(r * .5))) || 1;
  const PAPER = ['fffaf0', 'fff6e6', 'fbe6c8', 'f1d6b0', 'dcb487', 'c18f62', 'a06d45'], CAP = [GOLD[1], GOLD[2], GOLD[2], GOLD[3], GOLD[4], GOLD[5], GOLD[6]];
  for (let y = 0; y < h; y++) {
    const edge = y < ink || y >= h - ink, p = edge ? 0 : (y - ink + .5) / (h - 2 * ink), tone = Math.min(6, Math.floor(p * 7));
    out.box(cap, y, 1, 1, edge ? INK : PAPER[tone]);
    for (let x = 0; x < cap; x++) {
      const round = x < ink && (y < ink + Math.round(r * .5) || y >= h - ink - Math.round(r * .5)); if (round) continue;
      const c = x < ink || x >= cap - ink || edge ? INK : x === cap - ink - 1 ? CAP[Math.min(6, tone + 1)] : CAP[tone];
      out.dot(x, y, c); out.dot(cap * 2 - x, y, c);
    }
  }
  return { cells: out, cap };
}
/** The small arrow on a scroll: it points where the moves roll out. */
export function chevron(r: number): Cells {
  const w = grow(9, r) | 1, thick = grow(2.4, r), h = (w >> 1) + thick, out = new Cells(w, h);
  for (let x = 0; x < w; x++) { const y = Math.min(x, w - 1 - x); out.box(x, y, 1, thick, '8a4f27'); out.dot(x, y + thick - 1, '6b3719'); }
  return out;
}
/** Three round dots in a row: the menu. Drawn by hand, because three dots must be the same to the pixel. */
export function dots(r: number): Cells {
  const n = grow(11, r), size = Math.max(2, grow(1.8, r)), step = grow(3.6, r), out = new Cells(n, n), x = Math.round((n - size) / 2), y = x;
  for (const at of [x - step, x, x + step]) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (size < 4 || (i % (size - 1) || j % (size - 1))) out.dot(at + i, y + j, INK);
  return out;
}

/** The crown of a win, 35 x 21 of the old pixels: a spire between two towers, a leather band and one stone. All sizes below are old pixels. */
/** The small crown that shows where a King stands, drawn by hand for the pixels of a phone. */
export function tinyCrown(): Cells {
  const rows = ['.........A.........', '.A......ABA......A.', 'ABA....ABBCA....ADA', 'ABBA...ABBCA...ADDA', '.ABBA.ABBCEEA.AEDA.', '.ABBBABBCCEEEAEEDA.', '.ABBCCBCCCEEEEEEDA.', '..ABCCCCCCEEEEEDA..', '..AFFFFFFFFFFFFFA..', '..AFFFFFFFFFFFFFA..', '..ABCCCCGGGEEEEDA..', '..ABCCCCCGEEEEEDA..', '..AAAAAAAAAAAAAAA..'];
  const tones: Record<string, string> = { A: '1c131c', B: 'fff3a6', C: 'facd61', D: 'a9621b', E: 'eea72f', F: '7a3f14', G: 'c4312b' }, cells = new Cells(19, rows.length);
  rows.forEach((row, y) => [...row].forEach((mark, x) => cells.dot(x, y, tones[mark]))); return cells;
}
/** The colour of the winner's crown at a place of the old drawing of 35 x 21, or nothing. */
function crownAt(x: number, y: number): string {
  const mid = 17.5;
  const side = Math.abs(x - mid), left = x < mid;
  // The stone lies over everything.
  const gem = side / 3.3 + Math.abs(y - 16.5) / 3.5;
  if (gem < .66) return Math.hypot(x - mid + .85, y - 15.6) < .5 ? 'ffe0c4' : y < 16.5 ? left ? 'f59366' : 'e65a2c' : left ? 'cf4a22' : '8e2c17';
  if (gem < 1) return y < 16.5 ? left ? GOLD[1] : GOLD[2] : left ? GOLD[3] : GOLD[4];
  if (gem < 1.24 && y > 13) return INK;
  if (y >= 13 && y < 20.25 && side < 14.5) return y < 14 ? GOLD[3] : y < 14.9 ? GOLD[1] : y < 15.7 ? INK : y < 16.3 ? '96501f' : y < 17.6 ? '7c3a1a' : y < 18.1 ? '5c290f' : y < 18.9 ? INK : y < 19.7 ? x < 22 ? GOLD[2] : GOLD[4] : x < 22 ? GOLD[4] : GOLD[5];
  const spire = y < .8 ? 0 : y < 8.3 ? 5 * ((y - .7) / 7.6) ** .8 : y < 9.9 ? 5 - (y - 8.3) * .9 : 3.5;
  if (y < 13.1 && side < spire) {
    if (y >= 8.9 && y < 9.9) return left ? GOLD[5] : GOLD[6];
    const edge = spire - side; if (y >= 9.9) return left ? edge < .9 ? GOLD[2] : GOLD[3] : edge < .9 ? GOLD[4] : GOLD[3];
    return left ? edge < 1 ? GOLD[2] : side < .55 && y > 2.5 ? GOLD[0] : GOLD[1] : edge < 1.1 ? GOLD[4] : GOLD[3];
  }
  const out = y < 7 ? 16.4 : 14.5 + 1.9 * Math.max(0, 1 - (y - 7) / 3) ** 2, inner = y < 7.6 ? 7.7 : 8.7, top = 6.5 - 1.1 * Math.max(0, (side - 12.5) / 3.9) ** 2;
  if (y >= 13.1 || y < top || side > out || side < inner) return '';
  const heart = 11.6, off = Math.abs(side - heart), lip = 8.1 + Math.max(0, 1.5 - off * 1.3);
  if (y < lip) return y < top + .5 ? left ? GOLD[0] : GOLD[1] : left ? GOLD[1] : GOLD[2];
  if (y < lip + .5) return left ? GOLD[4] : GOLD[5];
  if (off < 1.9 && y > 9.2 + Math.max(0, off - 1.1)) return (left ? x < mid - heart + 1.3 : x < mid + heart + 1.2) ? left ? GOLD[4] : GOLD[5] : left ? GOLD[5] : GOLD[6];
  return (left ? out - side : side - inner) < .9 ? GOLD[2] : (left ? side - inner : out - side) < 1 ? GOLD[4] : GOLD[3];
}
export function crown(r: number): Cells {
  const w = grow(35, r), h = grow(21, r), fill: string[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fill.push(crownAt((x + .5) * 35 / w, (y + .5) * 21 / h));
  return inked(fill, w, h, Math.max(1, Math.round(r * .75)));
}
/** The same crown after a loss, 41 x 27: broken from the notch beside its middle point down through the stone. The halves fall away from each other, and three chips lie between them. */
export function brokenCrown(r: number): Cells {
  const w = grow(41, r), h = grow(27, r), fill: string[] = Array(w * h).fill(''), sharp = [[-1, 21.8], [7, 21.4], [9.6, 19.2], [11.6, 20.6], [13.9, 17.4], [16.2, 18.8], [18.4, 16.6], [22, 18]];
  const cut = (y: number) => { const at = Math.max(0, sharp.findIndex(p => p[0] > y) - 1), [y0, x0] = sharp[at], [y1, x1] = sharp[at + 1] ?? [y0 + 1, x0]; return x0 + (x1 - x0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); };
  const lean = .09, sin = Math.sin(lean), cos = Math.cos(lean);
  for (const way of [-1, 1]) for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const X = (u + .5) * 41 / w - 20.5 - way * 1.8, Y = (v + .5) * 27 / h - 22.9, x = X * cos + way * Y * sin + 17.5, y = -way * X * sin + Y * cos + 21, deep = way * (x - cut(y)); if (deep < 0) continue;
    const gold = crownAt(x, y); if (gold) fill[v * w + u] = deep < .95 && gold !== INK && y > 7 ? way < 0 ? GOLD[5] : GOLD[1] : gold; // the raw edge: dark on the left half, in the light on the right one
  }
  for (const [cx, cy, wide, high, turn] of [[17.4, 25.2, 1.6, 1.1, .5], [20.6, 24.6, 1, .8, -.3], [23.4, 25.4, 1.4, 1.1, .9]]) for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const X = (u + .5) * 41 / w - cx, Y = (v + .5) * 27 / h - cy, a = X * Math.cos(turn) + Y * Math.sin(turn), b = Y * Math.cos(turn) - X * Math.sin(turn);
    if (Math.abs(a) / wide + Math.abs(b) / high < 1) fill[v * w + u] = Y < -.25 ? GOLD[1] : X < .3 ? GOLD[3] : GOLD[4];
  }
  return inked(fill, w, h, Math.max(1, Math.round(r * .75)));
}
/** Puts a dark line round a drawing, outside its colours. */
function inked(fill: string[], w: number, h: number, line: number): Cells {
  const out = new Cells(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let ink = fill[y * w + x];
    for (let j = -line; !ink && j <= line; j++) for (let i = -line; !ink && i <= line; i++) if (Math.hypot(i, j) < line + .3 && x + i >= 0 && x + i < w && fill[(y + j) * w + x + i]) ink = INK;
    out.dot(x, y, ink);
  }
  return out;
}
/** The flash where the crown leaves and lands: four long rays and a ring of dust, 21 x 21 of the old pixels. */
export function glint(r: number): Cells {
  const n = grow(21, r) - (1 - grow(21, r) % 2), out = new Cells(n, n), c = (n - 1) / 2, k = n / 21;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = Math.abs(x - c) / k, dy = Math.abs(y - c) / k, far = Math.max(dx, dy), near = Math.min(dx, dy), ray = 1.75 * (1 - far / 10) ** 1.5 + .12;
    if (near <= ray) out.dot(x, y, near <= ray * .5 && far < 5 ? 'fffbe0' : far + near * 2 < 7.5 ? 'ffe48a' : 'd08224');
    else if (dx + dy < 4.2) out.dot(x, y, dx + dy < 3.3 ? 'ffe48a' : 'd08224');
    else if (Math.abs(Math.hypot(dx, dy) - 6.4) < 1.5 && near > 2 && (x + y) % (2 * Math.max(1, Math.round(k))) === 0 && x % Math.max(1, Math.round(k)) === 0 && roll(Math.min(x, n - 1 - x), Math.min(y, n - 1 - y)) < .75) out.dot(x, y, 'd08224');
  }
  return out;
}
