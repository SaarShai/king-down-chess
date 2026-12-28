import { abs, add, at, bell, blue, clamp, cosine, curve, distance, fade, floor, frac, green, Hall, ir, lerp, min, mix, N, poly, red, roll, Rows, smooth, span, sq, trunc, W, wave, type Room } from './sheet';

/** The nine greens of the two falls of water, from the shade to the foam. */
const AQUA = [0x336562, 0x3d6b65, 0x4a8780, 0x4e998e, 0x5aa79b, 0x6bb3a7, 0x81bba7, 0x8ec9b7, 0xbde1bf];
const BANK = [25, 385, 59, 429, 97, 460, 140, 483, 196, 489, 280, 496], LEAF_STARTS = [.54, .72, .94, .06, .29, .83];

/** A square of eddies, 256 dots wide, that fits to itself on every side. */
class Spray {
  private readonly field = new Float32Array(256 * 256);
  constructor() {
    for (const [n, a] of [[4, .44], [8, .29], [16, .17], [32, .078], [64, .022]]) {
      const r = (x: number, y: number) => roll(x % n + n * 15, y % n + n * 11);
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        let f = x * n / 256, g = y * n / 256; const ix = trunc(f), iy = trunc(g); f = smooth(frac(f)); g = smooth(frac(g));
        const m = lerp(lerp(r(ix, iy), r(ix + 1, iy), f), lerp(r(ix, iy + 1), r(ix + 1, iy + 1), f), g); this.field[256 * y + x] += (m - .50) * a;
      }
    }
  }
  at(a: number, b: number): number {
    const { field } = this, x = floor(a), y = floor(b), u = x + 1 & 255, v = (y + 1 & 255) * 256, p = x & 255, q = (y & 255) * 256; a -= x; b -= y;
    return lerp(lerp(field[p + q], field[u + q], a), lerp(field[p + v], field[u + v], a), b);
  }
}

/** Mist flows between the roots in two banks, the water falls, the sun goes over the leaves of the wood, and three leaves come down. */
export class Earth extends Hall {
  private readonly stream = new Rows({ i: 'int', y: 'int', phase: 'float', grade: 'int' });
  private readonly fog = new Rows({ i: 'int', x: 'int', density: 'float', height: 'float', light: 'float', dx: 'float', dy: 'float', plane: 'int' });
  private readonly rays = new Rows({ i: 'int', along: 'float', weight: 'float' });
  private readonly autumn: Map<number, number>[] = []; private readonly cloud = new Spray();
  private cut(x: number, y: number, w: number, h: number): void {
    const { base, still, king } = this, leaf = new Map<number, number>();
    for (let v = y - h; v <= y + h; v++) for (let u = x - w; u <= x + w; u++) {
      const i = at(u, v); if (king[i]) continue; const c = base[i], r = red(c), g = green(c), b = blue(c);
      if (g > b * 1.30 && r > b * 1.4 && g > 112 && r > 125) leaf.set((u - x) * 32 + v - y, c); if (g > b * 1.27 || r > 120) still[i] = base[i - 9 * W];
    }
    this.autumn.push(leaf);
  }
  constructor(room: Room) {
    super(room); const { still, lock, stream, fog, rays, cloud } = this; this.cut(144, 385, 6, 4); this.cut(184, 406, 6, 4); this.cut(219, 472, 6, 4);
    // The upper roots screen the oldest bank of mist. Further down, the shoulders of the two roots part a second current on the near side.
    const distant = poly([130, 212, 210, 202, 205, 271, 207, 326, 202, 395, 193, 431, 181, 443, 161, 457, 125, 431, 126, 335, 122, 273, 136, 240]);
    const source = poly([493, 177, 552, 184, 575, 210, 572, 250, 578, 279, 574, 382, 558, 438, 534, 460, 506, 474, 473, 500, 458, 513, 445, 440, 484, 392, 495, 327]);
    const nearL = poly([52, 302, 90, 294, 91, 393, 118, 434, 149, 464, 201, 493, 229, 492, 258, 506, 246, 589, 168, 562, 111, 529, 77, 502, 62, 473, 44, 429]);
    const nearR = poly([619, 287, 661, 295, 657, 400, 635, 457, 594, 498, 567, 518, 524, 542, 468, 554, 410, 541, 427, 469, 528, 476, 566, 454, 615, 399]);
    const coast = new Uint8Array(N); for (let i = 0; i < N; i++) coast[i] = nearL[i] || nearR[i] ? 30 : 0;
    for (let i = W + 2; i < N - W - 2; i++) if (coast[i]) coast[i] = min(30, 1 + min(coast[i - 1], coast[i - W]));
    for (let i = N - W - 2; i > W + 2; i--) if (coast[i]) coast[i] = min(coast[i], 1 + min(coast[i + 1], coast[i + W]));
    for (let y = 78; y < 617; y++) for (let x = 4; x < W - 4; x++) {
      const i = at(x, y); if (lock[i]) continue; const c = still[i], r = red(c), g = green(c), b = blue(c);
      // The two drops of water. Test each stone so the moss stays still.
      const top = y > 317 && y < 391 && x >= 530 - trunc((y - 320) / 14) && x < 550 - trunc((y - 320) / 43), foot = y >= 394 && y < 453 && (x > 523 - trunc((y - 396) / 13) && x <= 537 - trunc((y - 396) / 25) || x >= 498 && x < 507 && y < 428);
      if ((top || foot) && g >= 129 && b >= 114 && g > r + 18 && g - b < 43) {
        const v = top ? y - 317 : y - 394, u = x + trunc(v / (top ? 19 : 13)); let grade = 0, d = 300; for (let j = 0; j < 9; j++) if (distance(c, AQUA[j]) < d) { grade = j; d = distance(c, AQUA[j]); }
        stream.push({ i, y: v, phase: roll(trunc(u / 3), top ? 91 : 73) - v * .024 + sq(v) * .000072, grade });
      }
      const sun = x < 359, u = sun ? x : 717 - x; let plane = 0, k = 0, height = 0, amber = 0;
      if (distant[i] || source[i]) {
        plane = 1;
        if (sun) { height = 391 + .44 * (x - 141) - 22 * wave(x * .006); k = span(221, 295, 419, 459, y) * span(110, 139, 192, 217, x); if (g > b * 1.26 && r > 140 && y > 374) k *= .2; amber = .25 + .63 * fade(422, 315, y); }
        else { height = 412 - .17 * (x - 534) - 18 * wave(x * .006); k = span(182, 240, 429, 476, y) * span(458, 500, 551, 573, x); k *= .82 + .18 * fade(245, 280, y); if (y > 350 && y < 448 && x > 520 && x < 550) k *= .63; }
      }
      if (nearL[i] || nearR[i]) {
        plane = 2; height = curve(u, BANK); k = span(23, 74, 192, 267, u) * span(284, 389, 505, 562, y); k *= fade(-1, 14, coast[i]); if (g > b * 1.9 && g > 108) k *= .18; if (y > height + 19) k *= .85; amber = sun ? .17 + .31 * fade(490, 411, y) : .04;
      }
      if (plane > 0 && k > .05) {
        const l = y - height, offset = cloud.at(1.88 * x, 1.89 * y) * 18, veil = plane === 1 ? .41 * bell((l + 72) / 37) + .43 * bell((l + 153) / 29) : 0;
        fog.push({ i, x, density: k, height: l + offset, light: amber, dx: 27 * cloud.at(1.27 * x + 71, 1.84 * y), dy: veil + .005 * wave(-.073 * x - .032 * y), plane });
      }
      // The shifting canopy cuts the direct sun into a few bands.
      if (sun && y < 407) {
        const a = x - .805 * y, shaft = span(-171, -113, 38, 132, a) * span(75, 123, 299, 406, y) * span(52, 106, 236, 304, x), w = shaft * (fade(19, 59, r - b) * fade(50, 155, g));
        if (w > .12) rays.push({ i, along: a * .009 - .001 * y, weight: w * 1.19 });
      }
      if (!sun && y < 286 && x < 598 && g > 74) { const w = span(73, 115, 198, 284, y) * span(403, 486, 532, 595, x); if (w > .15 && g > r - 49) rays.push({ i, along: .0025 * y - .006 * x, weight: w * .78 }); }
      if (y > 512 && y < 608 && g > 141 && r - b > 44) { const w = span(499, 538, 584, 609, y) * span(63, 122, 236, 290, u); if (w > .1) rays.push({ i, along: .006 * x - .012 * y, weight: w * .85 }); }
    }
  }
  private readonly sway = new Float64Array(W); private readonly curl = new Float64Array(W);
  private mist(t: number): void {
    // Each bank moves in a single direction. Open clear patches between the streamers so the stone and the trees remain easy to read.
    const { sway, curl, cloud, current, fog: { size, is: { i: place, x: across, density, height, light, dx, dy, plane } } } = this, wind = 256 * t + 5 * wave(t + .3);
    for (let x = 0; x < W; x++) { sway[x] = 10 * wave(t + x * .0051) + 6 * wave(2 * t + .010 * x); curl[x] = 15 * wave(t + x * .0062 + .08) + 6 * wave(3 * t + x * .016); }
    for (let n = 0; n < size; n++) {
      const x = across[n], close = plane[n] === 2, u = x * (close ? 1.28 : 1.63) + dx[n] + wind, v = height[n] + sway[x], w = cloud.at(u, .9 * v + 73), y = v + 29 * w, r = cloud.at(u + 20 * w + 74, 1.96 * y + 17), line = cloud.at(u - curl[x], 4.4 * y + 45 + 26 * r);
      const q = .76 * bell((y + 6 + curl[x] * .27) / 21) + .33 * bell((v - 22) / 12) + dy[n]; let z = (q + .70 * w + 1.11 * r + .49 * line - .35) * density[n]; if (v < -42 && !close) z += .075 * density[n];
      const level = clamp(ir(z * 6.1), 0, 5); if (level) current[place[n]] = mix(current[place[n]], !close && x > 390 ? 0xa5ead5 : mix(0xa1dfcb, 0xf8f4b8, light[n]), level / (close ? 7.65 : 8.6));
    }
  }
  /** The three leaves of this painting enter the draft in turn. */
  private leaves(t: number): void {
    const { current, lock } = this;
    for (let k = 0; k < 6; k++) {
      const p = frac(t + LEAF_STARTS[k]), near = k === 3 || k === 4, right = k >= 4, id = roll(k, 16), turn = p * (2.35 + 1.41 * id) + id, q = wave(turn), u = (near ? 105 : 170) + (id - .5) * 47 + 20 * wave(p * 1.7 + id) + 10 * q - 21 * p;
      const x = ir(right ? 717 - u : u), y = ir((near ? 174 : 221) + p * (near ? 355 : 269) + 9 * wave(turn + .3)), edge = ir(7 * span(0, .084, .87, 1, p)) / 7, tilt = .66 * wave(turn * 1.28 + .54), s = .63 + .33 * cosine(turn * .82), d = .64 + .35 * abs(q);
      for (let j = -9; j <= 9; j++) for (let l = -8; l <= 8; l++) {
        const a = ir(l / s), b = ir((j - a * tilt) / d); if (abs(a) > 6 || abs(b) > 4) continue; let c = this.autumn[k % 3].get(a * 32 + b); if (c === undefined) continue; const i = at(x + l, y + j); if (lock[i]) continue;
        if (right) c = mix(c, 0x819323, .69); if (q < -.15) c = mix(c, 0x926632, .24); current[i] = mix(current[i], c, edge);
      }
    }
  }
  protected draw(t: number): void {
    const { current, still, rays, stream } = this;
    { const { i, along, weight } = rays.is; for (let n = 0; n < rays.size; n++) { const w = .67 * wave(t + along[n]) + .33 * wave(2 * t + .21 + .47 * along[n]), lift = ir(weight[n] * (w - .13) * 3.5); if (lift) current[i[n]] = add(still[i[n]], lift * 10, lift * 8, lift * 4); } }
    // Water speeds up between the lip and the pool. Adjacent strands stay together.
    { const { i, y, phase, grade } = stream.is; for (let n = 0; n < stream.size; n++) { const p = frac(t * 6 + phase[n]), amount = ir((1.56 * span(.26, .43, .51, .69, p) - .98 * span(.43, .73, .77, 1, p)) * span(1, 10, 56, 79, y[n])); if (amount) current[i[n]] = AQUA[clamp(grade[n] + amount, 1, 8)]; } }
    this.mist(t); this.leaves(t);
  }
}
