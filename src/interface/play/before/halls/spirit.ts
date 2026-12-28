import { at, bell, blue, clamp, fade, farthest, frac, green, Hall, ir, max, min, mix, N, red, roll, Rows, span, sq, W, wave, type Room } from './sheet';

const REPEAT = 512, HONEY = 0xffd27e, PEARL = 0xfffff9, WHEAT = 0xffebbb;
/** The round window: below 1 its lead and its glass, which stay as they are. */
const rosette = (x: number, y: number): number => sq((x - 165) / 44.7) + sq((y - 215) / 61);
/** The edges of clouds that pass over high windows divide the sun into a long shaft and a shorter one. */
const curtain = (p: number): number => .81 * wave(p + .04) + .26 * wave(2 * p - .103) + .155 * wave(3 * p - .021) + .074 * wave(5 * p - .19);

/** Light goes over the far columns and the tiles, and dust rises and turns in it. */
export class Spirit extends Hall {
  private readonly light = new Rows({ i: 'int', amount: 'float', offset: 'int', kind: 'int' });
  private readonly haze = new Float32Array(N); private readonly room = new Float32Array(N);
  constructor(room: Room) { super(room); this.lift(); this.shafts(); }
  /** Lift the still flecks out of the shaft. Compare with the stone above and below and at each side before the gap is filled. */
  private lift(): void {
    const { base, empty, still, lock } = this;
    for (let y = 250; y < 448; y++) for (let x = 143; x <= 268; x++) {
      const i = at(x, y); if (lock[i] || rosette(x, y) < 1.055) continue; const p = base[i], r = red(p), g = green(p); if (r < 193 || g < 153 || r <= blue(p) + 3) continue;
      const u = empty[i - 3 * W], d = empty[i + 3 * W], l = empty[i - 3], e = empty[i + 3], v = g - .5 * (green(u) + green(d)), h = g - .5 * (green(l) + green(e));
      if (v < 14 || h < 8 || g < max(green(u), green(d)) + 5 || min(v, h) < 10 || x < 170 && y > 306) continue; if (r > 242 && g > 191 || r > 213 && v > 27) still[i] = farthest(u, d) < farthest(l, e) ? mix(u, d, .5) : mix(l, e, .5);
    }
  }
  private shafts(): void {
    const { still, lock, light } = this;
    for (let y = 78; y <= 633; y++) for (let x = 20; x < W - 20; x++) {
      const i = at(x, y); if (lock[i]) continue; const p = still[i], right = x >= 359, u = min(x, 717 - x); this.room[i] = span(83, 135, 561, 619, y) * span(36, 68, 220, 282, u);
      const glass = rosette(x, y), warm = fade(-14, 33, red(p) - blue(p)), sun = fade(118, 224, red(p)), marble = fade(64, 142, green(p));
      // These numbers run across the ray, from one glass panel to the next. The air, the stone and the dust share them.
      const blade = x - 197 - .65 * (y - 280), angle = y - 1.13 * (x - 518), well = span(227, 271, 385, 463, y) * span(122, 155, 257, 271, x) * fade(.99, 1.07, glass), core = well * span(-83, -30, 18, 55, blade); let air = core, upper = 0;
      if (right) {
        const extent = span(414, 464, 636, 670, x) * span(105, 174, 421, 464, y), width = 12 + .038 * (x - 436); air = extent * max(.81 * bell((angle - 301) / width) + .18 * bell((angle - 283) / 5), .44 * bell((angle - 227) / 9), .42 * bell((angle - 242) / 6));
        upper = extent * (.57 * bell((angle - 163) / 16) + .24 * bell((angle - 129) / 7)); if (x >= 515 && x <= 545) upper *= .26;
      } else upper = .48 * span(76, 107, 174, 243, y) * span(115, 159, 239, 306, x) * fade(1.01, 1.19, glass) * bell((x - .72 * y - 96) / 39);
      let stone = warm * sun * marble * span(97, 164, 417, 487, y) * span(20, 36, 205, 250, u); if (glass < 1.03) stone = 0; let ground = 0;
      if (y >= 490) { const g = right ? x - 481 - 1.02 * (y - 561) : x - 166 + .75 * (y - 551); ground = span(490, 524, 579, 637, y) * span(66, 107, 252, 272, u) * marble * (.27 + .74 * warm) * bell(g / (right ? 49 : 55)); }
      let kind = 0, amount = 0; if (core > .10 && glass > 1) { kind = 1; amount = core * (.58 + .64 * warm); } if (stone * .83 > amount) { kind = 2; amount = stone * .92; } if ((air + upper) * .98 > amount && glass > 1.04 && core < .05) { kind = 3; amount = (air + upper) * .98; } if (ground > amount) { kind = 4; amount = ground; }
      this.haze[i] = min(1, max(air + upper, .83 * stone, .92 * ground)); if (amount < .145 || !kind) continue;
      // The same passage of light reaches the far piers first.
      let phase = right ? .36 - (angle - 286) / 151 : -blade / 126; if (kind === 4) phase = right ? .69 - (x - .97 * y) / 154 : .48 - (x + .75 * y) / 174; light.push({ i, amount, offset: ir(REPEAT * frac(phase)) % REPEAT, kind });
    }
  }
  private readonly passing = new Float64Array(REPEAT);
  private shine(t: number): void {
    const { passing, current, still, light: { size, is: { i: place, amount, offset, kind } } } = this; for (let j = 0; j < REPEAT; j++) passing[j] = curtain(t + j / REPEAT);
    for (let k = 0; k < size; k++) {
      const v = passing[offset[k]], i = place[k], p = still[i], of = kind[k]; if (of === 3) { const level = ir(amount[k] * max(0, .72 + 1.01 * v) * 4.6); if (level) current[i] = mix(p, 0xfff5db, level / 16); continue; }
      const step = ir(amount[k] * (v - .18) * (of === 1 ? 5.21 : 4.65)); if (!step) continue;
      // The cool stone comes back through the warm light. The brightest white is kept for the small grains.
      current[i] = step < 0 ? mix(p, of === 1 ? 0x9c8ea0 : of === 4 ? 0x77789e : 0x8886ac, -step * (of === 1 ? .082 : of === 4 ? .135 : .105)) : mix(p, of === 1 ? 0xfffbe3 : 0xfff6d6, step * (of === 4 ? .152 : .109));
    }
  }
  private cast(i: number, gold: number, power: number): void { if (this.lock[i]) return; const b = clamp(ir(power * 11), 0, 11); if (b) this.current[i] = mix(this.current[i], gold, b / 11); }
  /** The near grains have an ivory face with an amber edge. A grain goes dim when it leaves the shaft. */
  private dust(x: number, y: number, k: number, z: number, light: number, tilt: number): void {
    const cast = (u: number, v: number, gold: number, weight: number) => this.cast(at(x + u, y + v), gold, light * weight), direction = k % 2 ? 1 : -1, dy = tilt > .44 ? 1 : tilt < -.44 ? -1 : 0;
    if (z === 0) { cast(0, 0, k % 4 ? PEARL : WHEAT, .78); if (k % 4 === 0) cast(direction, dy, HONEY, .48); }
    else if (z === 1) { cast(0, 0, PEARL, 1); cast(direction, dy, WHEAT, .76); if (k % 3 > 0) cast(0, 1, HONEY, .52); }
    else {
      cast(-direction, -dy, HONEY, .72); cast(0, 1, HONEY, .86); cast(direction, 1 + dy, WHEAT, .74); cast(0, 0, PEARL, 1); cast(direction, dy, PEARL, .95); if (k % 3) cast(2 * direction, dy, WHEAT, .67); if (k % 3 !== 2) cast(-direction, 1 - dy, 0xf4b96c, .63);
      if (k % 4 === 1) { cast(0, -1, WHEAT, .69); cast(direction, dy - 1, WHEAT, .58); if (dy === 0) cast(-2 * direction, 1, HONEY, .52); }
    }
  }
  protected draw(t: number): void {
    this.shine(t); const { room, haze, lock } = this;
    for (let k = 0; k < 356; k++) {
      const seed = roll(k, 391), a = roll(k, 186), b = roll(k, 293), z = seed < .41 ? 0 : seed < .83 ? 1 : 2, right = k % 2 === 1; let midX: number, midY: number;
      if (k < 90) { midY = 267 + 161 * b; midX = 194 + .37 * (midY - 284) + 87 * (a - .5); } else if (k < 171) { midX = 466 + 170 * a; midY = 247 + 1.02 * (midX - 518) + (b - .42) * 181; } else if (k < 245) { const u = 73 + 130 * a; midX = right ? 717 - u : u; midY = 167 + 301 * b; }
      else if (k < 286) { midX = right ? 442 + 170 * a : 135 + 137 * a; midY = 111 + 117 * b; } else { midX = right ? 464 + 148 * a : 102 + 125 * a; midY = 459 + 132 * b; }
      const p = frac(t + roll(k, 82)), eddy = p * (1.41 + .73 * roll(k, 49)) + roll(k, 100), draft = t - .0015 * midY + .00045 * midX, travel = roll(k, 800) > .27 ? 1 : -1, run = (p - .5) * travel * (37 + 18 * z + 30 * roll(k, 200)), rise = (.5 - p) * (26 + 57 * roll(k, 883) + z * 12), buoy = bell((midY - 544) / 61);
      const x = midX + run + (14 + z) * wave(draft) + wave(eddy + .13) * (7 + 4 * z) + 3 * wave(2.6 * eddy), y = midY + rise + buoy * (.46 - p) * 43 + 12 * wave(eddy - .2) + 6 * wave(draft - .2) + 6.3 * wave(eddy * 1.76), u = ir(x), v = ir(y); if (u < 6 || u >= W - 6 || v < 85 || v > 620) continue;
      const j = at(u, v); if (!room[j] || lock[j]) continue; let strength = span(.018, .16, .83, .986, p) * room[j]; const side = curtain(t + (right ? .36 - (y - 1.13 * (x - 518) - 286) / 151 : -(x - 197 - .65 * (y - 280)) / 126));
      strength *= (.51 + .58 * haze[j] + .1 * side) * fade(.83, 1.11, rosette(u, v)) * (.97 + .13 * z); if (k < 90) strength *= 1.21; if (v > 465) strength *= 1.07; if (strength > .07) this.dust(u, v, k, z, strength, wave(eddy + .2));
    }
  }
}
