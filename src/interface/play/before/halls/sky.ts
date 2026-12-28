import { abs, at, blue, cosine, curve, distance, fade, frac, H, Hall, ir, lerp, light, max, min, mix, mod, red, sat, span, trunc, W, wave, type Room } from './sheet';

/** The highest row of the clouds and the last row of the open air. The near clouds repeat after 192 dots, the far ones after 126. */
const SEA = 473, END = 581, PERIOD = 192, BEYOND = 126;
const LENGTH = [160, 184, 149, 162], WEIGHTS = [5, .025, 8, .074, 12, .16, 21, .30, 30, .39, 51, .61, 84, .84];
const CREST_LEFT = [140, 526, 147, 522, 155, 519, 161, 519, 168, 514, 174, 515, 179, 516, 185, 514, 192, 519, 196, 527, 202, 530, 209, 528, 216, 529, 220, 533, 225, 538, 234, 533, 239, 535, 243, 539, 248, 538, 257, 532, 266, 535, 272, 530, 281, 523, 286, 523, 291, 523, 296, 521, 301, 523, 306, 526, 310, 534, 316, 535, 323, 538, 330, 536, 339, 544];
const CREST_RIGHT = [140, 516, 147, 515, 152, 508, 160, 507, 169, 505, 179, 510, 187, 510, 191, 514, 197, 522, 205, 527, 214, 526, 222, 524, 229, 525, 234, 529, 240, 536, 246, 542, 255, 540, 264, 539, 271, 544, 279, 546, 290, 545, 295, 542, 305, 539, 314, 540, 322, 538, 330, 542, 342, 544];
/** Both windows count from the outer wall: the same number is the same place in each. */
const inward = (x: number, side: number): number => side ? W - 1 - x : x;

/** Join the painted cloud bank in its shade: on each row, the two matching dots that also belong to the best joint above. */
function wrap(a: number, b: number, repeat: number, pixel: (u: number, y: number) => number): Int32Array {
  const wide = b - a + 1, here = new Int32Array(wide), path = new Uint8Array(H * wide), tile = new Int32Array((END + 1) * repeat); let prev = new Int32Array(wide);
  for (let y = SEA; y <= END; y++) {
    for (let j = 0; j < wide; j++) {
      const u = a + j, loss = distance(pixel(u, y), pixel(u + repeat, y)) * 2 + distance(pixel(u - 1, y), pixel(u + repeat - 1, y)) + distance(pixel(u + 1, y), pixel(u + repeat + 1, y)) + abs(light(pixel(u, y)) - light(pixel(u + repeat - 1, y)));
      let via = j; for (let d = max(0, j - 2); d <= min(wide - 1, j + 2); d++) if (prev[d] + abs(d - j) * 7 < prev[via] + abs(via - j) * 7) via = d; here[j] = prev[via] + abs(via - j) * 7 + loss; path[y * wide + j] = via;
    }
    prev = here.slice();
  }
  let c = 0; for (let j = 1; j < wide; j++) if (prev[j] < prev[c]) c = j; const count = repeat === PERIOD ? 11 : 4;
  for (let y = END; y >= SEA; y--) {
    const cut = a + c, from = max(139, cut - count); c = path[y * wide + c]; for (let u = cut; u < cut + repeat; u++) tile[y * repeat + u % repeat] = pixel(u, y);
    for (let u = from; u < cut + count; u++) tile[y * repeat + u % repeat] = mix(pixel(u + repeat, y), pixel(u, y), fade(from, cut + count, u));
  }
  return tile;
}

interface Wisp { x: number; y: number; tint: number; weight: number }
/** Two ranks of clouds go by outside the windows, the high clouds blow over, the towers of cloud climb, and three gulls fly round. */
export class Sky extends Hall {
  private readonly wind: Wisp[][] = [[], [], [], []]; private readonly birds: { ax: number; ay: number; drawing: number[] }[] = [];
  private readonly towers: number[][] = [[], []]; private readonly banks: number[] = [];
  private readonly near: Int32Array[] = []; private readonly far: Int32Array[] = []; private readonly crest = [new Int32Array(PERIOD), new Int32Array(PERIOD)];
  /** Where the open air begins on each row, left and right. */
  private readonly edge = new Int32Array(H * 2); private readonly taken = new Uint8Array(W * H);
  private arch(): void {
    for (let y = 116; y <= END; y++) for (const s of [0, 1]) {
      let k = 118; if (y <= 266) { k = 116; for (let u = 115; u <= 162; u++) { const p = this.empty[at(inward(u, s), y)]; if (red(p) + 26 >= blue(p)) k = u + 1; } }
      else if (y >= 498) k = y < 500 ? 119 : y < 505 ? 121 : y < 511 ? 122 : y < 520 ? 126 : y < 531 ? 135 : y < 562 ? 133 : y < 564 ? 136 : y < 568 ? 138 : 139;
      this.edge[y * 2 + s] = k;
    }
  }
  private air(x: number, y: number): boolean { const s = x >= 359 ? 1 : 0, u = inward(x, s); return y >= 116 && y <= END && (u >= this.edge[y * 2 + s] || y >= 269 && y <= 496 && u >= 52 && u <= 65); }
  /** The three gulls are already in the painting. Keep each one, with its own short wing and the warm light under the breast. */
  private gull(x: number, y: number, w: number, h: number, ax: number, ay: number): void {
    const { empty, still } = this, drawing: number[] = [];
    for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) { const i = at(u, v); still[i] = empty[at(u - 25, v)]; if (red(empty[i]) > red(empty[at(x - 3, v)]) + 10) drawing.push(u - ax, v - ay, empty[i]); }
    this.birds.push({ ax, ay, drawing });
  }
  /** Read the bright clusters out of the blue. The original rows near each streak supply the blue that the wind uncovers. */
  private cirrus(layer: number, side: number, left: number, right: number, top: number, bottom: number, slope: number, intercept: number, half: number): void {
    // The slope in two parts: the painters' program rounds the product and the difference once, and a dot on the very edge of a streak hangs on that.
    const { empty, still, edge, taken } = this, coarse = Math.fround(slope), fine = slope - coarse;
    for (let y = top; y <= bottom; y++) {
      const first = edge[y * 2 + side], blues: number[] = [], haze = fade(225, 295, y); for (let u = max(first, 120); u < 298; u++) blues.push(red(empty[at(inward(u, side), y)])); blues.sort((a, b) => a - b); const reference = blues[trunc(blues.length / 5)];
      for (let u = max(first + 1, left); u < right; u++) {
        const x = inward(u, side), i = at(x, y); if (abs(y - intercept - coarse * (u - left) - fine * (u - left)) > half || taken[i]) continue; const p = empty[i], excess = red(p) - reference - trunc(max(0, u - 170) * haze * .059); if (excess < 6) continue;
        let plain = p; for (let k = 1; k <= 135; k++) { const a = u + (k % 2 === 1 ? 1 : -1) * (k + 1 >> 1); if (a < first + 2 || a > 310) continue; const c = empty[at(inward(a, side), y)]; if (red(c) < reference + 5 + max(0, a - 170) * haze * .059) { plain = c; break; } }
        const weight = fade(left, left + 12, u) * fade(right, right - 18, u); if (!weight) continue;
        // Two levels of light on each streak. The lower accents are warmer where the sunshine passes through the bank.
        this.wind[layer].push({ x, y, tint: mix(0xcacbe7, 0xffdfc6, fade(204, 301, y)), weight: curve(excess, WEIGHTS) * weight }); still[i] = plain; taken[i] = 1;
      }
    }
  }
  private bank(s: number): void {
    const { empty } = this;
    // A distant rank of pale peaks. Below it the next ridge casts a violet shadow, visible between the pink crests.
    this.far[s] = wrap(201, 239, BEYOND, (u, y) => { const v = ir(2 * wave((u + 8) / BEYOND) + 1.5 * wave((u + 4) * 3 / BEYOND)); return mix(empty[at(inward(u, s), y)], mix(0x9d95c6, empty[at(inward(u, s), y - 16)], .31), fade(511 + v, 520 + v, y)); });
    // Level the two valleys under the points of the cloak, where we join the near rank. The cloud carries its own contour with it.
    const near = this.near[s] = wrap(149, 163, PERIOD, (u, y) => empty[at(inward(u, s), y + ir(fade(229, 345, u) * 19 * sat((581 - y) / 72)))]), top = this.crest[s], lit = (u: number, v: number) => red(near[v * PERIOD + mod(u, PERIOD)]);
    for (let j = 0; j < PERIOD; j++) {
      const u = j < 140 ? j + PERIOD : j, r = 19 * fade(229, 345, u) / 72, line = ir((ir(curve(u, s ? CREST_RIGHT : CREST_LEFT)) - 581 * r) / (1 - r)); top[j] = line; for (let y = line - 5; y <= line + 4; y++) if (lit(j, y) >= 216 && lit(j, y + 1) >= 208) { top[j] = y; break; }
    }
    for (let n = 0; n < 4; n++) for (let j = 0; j < PERIOD; j++) top[j] = ir((top[mod(j - 1, PERIOD)] + 2 * top[j] + top[(j + 1) % PERIOD]) * .25);
  }
  constructor(room: Room) {
    super(room); this.arch(); this.gull(524, 195, 24, 14, 537, 204); this.gull(474, 224, 19, 11, 484, 231); this.gull(502, 234, 18, 10, 511, 240);
    this.cirrus(0, 0, 135, 247, 135, 189, .44, 141, 12); this.cirrus(1, 0, 128, 298, 174, 239, .30, 182, 13); this.cirrus(2, 0, 118, 264, 255, 326, .27, 273, 18); this.cirrus(3, 1, 118, 263, 237, 319, .32, 252, 21); this.bank(0); this.bank(1);
    for (let y = 321; y <= END; y++) for (let x = 52; x < 666; x++) if (this.air(x, y) && !this.lock[at(x, y)]) { if (y < SEA) this.towers[x >= 359 ? 1 : 0].push(x, y); else this.banks.push(x, y); }
  }
  private high(t: number): void {
    const { current, king } = this;
    for (let k = 0; k < 4; k++) {
      const dx = ir(LENGTH[k] * t), dy = ir((k < 2 ? 7 : 4) * wave(t + .29 * k)), right = k === 3, low = right ? 395 : 108, end = right ? 610 : 324;
      for (const w of this.wind[k]) for (let y = w.y + dy, x = mod(w.x + dx - low, LENGTH[k]) + low; x < end; x += LENGTH[k]) { if (!this.air(x, y) || king[at(x, y)]) continue; const a = w.weight * (right ? fade(400, 447, x) : fade(324, 259, x)); if (a > .014) current[at(x, y)] = mix(current[at(x, y)], w.tint, a); }
    }
  }
  private readonly across = new Int32Array(SEA); private readonly down = new Int32Array(SEA); private readonly outer = new Int32Array(SEA);
  private climb(t: number, s: number): void {
    const { across, down, outer, current, empty } = this, p = t + .59 * s, dx = ir(10 * wave(p) + 2 * wave(p * 2 + .04)), dy = ir(-7 * cosine(p) + 2 * wave(p * 2 + .18)), dx2 = ir(6 * wave(p - .14)), dy2 = ir(-4 * cosine(p - .14));
    for (let y = 321; y < SEA; y++) { const a = span(324, 349, 447, SEA, y), b = fade(400, 433, y); across[y] = ir(lerp(dx, dx2, b) * a); down[y] = ir(lerp(dy, dy2, b) * a); outer[y] = ir(.5 * lerp(dy, dy2, b) * a); }
    const list = this.towers[s]; for (let n = 0; n < list.length; n += 2) { const x = list[n], y = list[n + 1]; if (inward(x, s) < 66) { current[at(x, y)] = empty[at(x, y - outer[y])]; continue; } let z = inward(x - across[y], s); if (z < 118) z = 236 - z; current[at(x, y)] = empty[at(inward(z, s), y - down[y])]; }
  }
  protected draw(t: number): void {
    this.high(t); this.climb(t, 0); this.climb(t, 1); const { current, banks } = this;
    // Near clouds travel steadily across the opening while the cumulus climbs overhead. The arched windows and the cape hide their ends.
    const run = ir(PERIOD * t), slow = ir(BEYOND * t);
    for (let n = 0; n < banks.length; n += 2) {
      const x = banks[n], y = banks[n + 1], s = x >= 365 ? 1 : 0, a = mod(inward(x - run, s) + 25, PERIOD), b = mod(inward(x - slow, s) + 90, BEYOND), front = this.near[s][y * PERIOD + a], back = this.far[s][y * BEYOND + b], d = y - this.crest[s][a];
      current[at(x, y)] = d <= -8 ? back : d >= 6 ? front : mix(back, front, max(fade(-7, 6, d), fade(178, 229, red(front)) * fade(-8, -2, d)));
    }
    for (let n = 0; n < 3; n++) {
      const { ax, ay, drawing } = this.birds[n], flight = frac(t + (ax - 360) / 254), x = 360 + ir(254 * flight + 4 * wave(flight + .24 * n)), y = ay + ir((ax - x) * .12 + 6 * wave(1.2 * flight + .22 * n) + 2 * wave(2.25 * flight + .1 * n));
      for (let k = 0; k < drawing.length; k += 3) { const a = x + drawing[k], b = y + drawing[k + 1]; if (this.air(a, b)) current[at(a, b)] = drawing[k + 2]; }
    }
  }
}
