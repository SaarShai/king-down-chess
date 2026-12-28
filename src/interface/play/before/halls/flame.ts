import { add, bell, blue, clamp, curve, distance, fade, frac, green, Hall, inside, ir, light, max, min, red, roll, Rows, span, sq, W, at, wave, lerp, type Room } from './sheet';

/** Ten steps from the shadow at the foot of a pillar to the very hot surface. */
const SHADES = [0x4d2d25, 0x6c2e20, 0x8d3c24, 0xae4f27, 0xd35e2a, 0xdb6f2e, 0xe28e3e, 0xefa846, 0xf8c560, 0xffdd89];
const tone = (c: number): number => { let best = 0, err = 1 << 20; for (let k = 0; k < 10; k++) { const d = distance(c, SHADES[k]); if (d < err) { err = d; best = k; } } return best; };
const OUTER = [88, 136, 109, 100, 135, 80, 156, 64, 190, 60, 235, 47, 490, 47, 550, 63], MIDDLE = [83, 160, 110, 141, 149, 123, 195, 114, 218, 119, 251, 111, 464, 111, 495, 122], INNER = [77, 249, 110, 229, 151, 209, 198, 196, 218, 197, 248, 188, 465, 188, 497, 202];
const POOL = [0, .16, .09, .43, .145, .90, .20, 1, .26, .83, .36, .60, .44, .22, .51, .08, .56, .18, .65, .69, .69, .71, .77, .40, .89, .02, .94, 0, 1, .16];
/** A heavy surge and a smaller one after it, each quicker to come than to go. */
const pool = (t: number): number => curve(frac(t), POOL);
/** The embers of the painting: place, size, where the stone of the hole comes from, and whether it rises. */
const EMBERS = [[139, 422, 13, 15, -16, 1], [567, 379, 16, 14, -14, 1], [622, 390, 9, 12, -13, 1], [132, 461, 10, 17, -16, 1], [153, 448, 7, 9, -12, 1], [609, 407, 7, 10, -12, 0], [537, 373, 8, 7, -10, 1], [578, 350, 6, 7, -9, 0], [59, 377, 9, 9, -12, 0], [140, 384, 10, 10, -14, 0], [90, 504, 9, 9, -10, 0], [186, 486, 8, 7, -12, 0], [172, 492, 10, 10, -13, 0], [138, 367, 6, 7, -10, 0]];
const RINGS = new Set([139, 567, 132, 622, 153, 609, 537, 90, 172]);

/** The lava breathes: its light climbs the pillars, seams of heat run under the crust, and hot coals rise. */
export class Flame extends Hall {
  private readonly sparks: { dx: number; dy: number; heat: number }[][] = [];
  private readonly bearings = new Rows({ i: 'int', amount: 'float', delay: 'float', phase: 'float', sparkle: 'float', material: 'int' });
  private take(x: number, y: number, w: number, h: number, donor: number, keep: number): void {
    // Save only the hot fleck. Restore its source from the same band of stone.
    const { base, still, king } = this, spark: { dx: number; dy: number; heat: number }[] = [];
    for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) {
      const i = at(u, v); if (king[i]) continue; const c = base[i], r = red(c), g = green(c), b = blue(c); if (r >= 135 && r > b * 1.66) spark.push({ dx: u - (x + (w >> 1)), dy: v - (y + (h >> 1)), heat: tone(c) });
      if (r >= 97 && r > b * 1.5 || light(c) < 30 || r >= g + 25 || b + 8 < g || RINGS.has(x) && sq((u - x - w * .5) / (.51 * w)) + sq((v - y - h * .5) / (.54 * h)) < 1.24) still[i] = base[at(u, v + donor)];
    }
    if (keep && spark.length) this.sparks.push(spark);
  }
  constructor(room: Room) {
    super(room); const { still, lock, bearings } = this; for (const [x, y, w, h, donor, keep] of EMBERS) this.take(x, y, w, h, donor, keep);
    // Upper heat on the inward edges of the three ranks of piers.
    for (let y = 81; y < 657; y++) for (let x = 0; x < W; x++) {
      const i = at(x, y); if (lock[i]) continue; const c = still[i], r = red(c), g = green(c), b = blue(c), u = min(x, W - 1 - x), level = 584 + 8 * fade(186, 164, u), d = bell((u - 147) / 147);
      let w = 0, lag = 0, flow = 0, shape = 0, type = 0;
      if (y >= 518 && y < level && u > 64 && r >= 141 && r > b * 2 && g >= 59) {
        // Different rows carry separate crusts on a single flow.
        w = 1; type = 3; shape = tone(c); lag = (y - 535) * .004 + (x - 351) * .00053; const row = Math.trunc(y / 3); flow = roll(row, 67) + y % 3 * .035 + x * (.005 + .007 * roll(row, 83));
      } else if (y >= 582) {
        if (x > 214 && x < 515) continue; w = (.3 + .65 * fade(20, 80, u)) * fade(638, 584, y) * (.05 + .95 * fade(23, 84, light(c))); w *= fade(203, 159, u) * (.75 + .25 * wave(x * .012 + .03 * y)); type = 4; lag = .02;
      } else if (y > 322 && r >= 62 && r > g * 1.32 && u > 47) {
        let drift = .48 + .24 * wave(x * .0037 + y * .002) + .18 * wave(x * .0131 - y * .001); lag = (546 - y) * .00104 + .0004 * x; w = (.59 + .5 * drift) * fade(306, 492, y) * (.42 + .58 * d);
        if (u > 74 && u < 119 || u > 164 && u < 194) { w *= .58 + .42 * fade(59, 98, r); drift = .25; } shape = tone(c); flow = drift + .006 * y; type = 2;
      } else {
        // Reflected light reaches the inner shafts and finally rolls along the arch.
        const rim = max(bell((u - curve(y, OUTER)) / 14), bell((u - curve(y, MIDDLE)) / 12), bell((u - curve(y, INNER)) / 10)), inner = min(1, .026 + .24 * d + 1.04 * rim + .16 * bell((u - 290) / 53)), facet = .12 + .70 * fade(23, 58, light(c)) + .22 * fade(32, 74, r);
        w = inner * facet * fade(75, 131, y) * (.95 + .29 * fade(69, 451, y)); w *= fade(300, 235, u) * (.75 + .25 * fade(6, 43, u)); if (c === 0x2f3c49 && y < 290) w = 0; else if (y < 224) w *= 1.26; if (u < 28) w *= .15;
        if (u > 50 && u < 211) w += fade(212, 500, y) * .20 * fade(17, 37, light(c)); lag = (541 - y) * .00062 + .0004 * Math.abs(u - 150); shape = rim; type = 1;
      }
      if (w < .039 || light(c) < 12) continue; bearings.push({ i, amount: w, delay: lag, phase: flow, sparkle: shape, material: type });
    }
  }
  private readonly levels = [new Float64Array(801), new Float64Array(801)];
  protected draw(t: number): void {
    const { levels, current, still, bearings: { size, is: { i: place, amount, delay, phase, sparkle, material } } } = this;
    for (let j = 0; j <= 800; j++) { const q = t - (j - 200) / 1000; levels[0][j] = pool(q); levels[1][j] = .74 * pool(q - .205) + .26 * pool(q + .23); }
    for (let k = 0; k < size; k++) {
      const i = place[k], x = i % W, y = (i - x) / W, c = still[i], u = min(x, W - 1 - x), h = levels[x > 358 ? 1 : 0][clamp(200 + ir((delay[k] + (u - 140) * .00042) * 1000), 0, 800)], q = amount[k];
      switch (material[k]) {
        // Keep the dark joints. Move in a handful of warm, solid tones.
        case 1: { const a = ir((h - .13) * q * 5.1); if (a) current[i] = add(c, 11 * a, 4.2 * a, .32 * a); break; }
        case 2: {
          const plume = .38 * wave(2 * t + phase[k] + y * .0029) + .18 * wave(3 * t + .008 * y - x * .003), a = ir((h - .26 + plume * .31) * q * 5.9); if (!a) break;
          current[i] = sparkle[k] >= 3 ? SHADES[clamp(ir(sparkle[k] + .53 * a), 0, 9)] : add(c, a * 12, a * 5, a * 1.3); break;
        }
        // Luminous seams travel below floating, thicker islands.
        case 3: {
          const p = phase[k] + y % 5 * .02, bank = .69 * wave(p - t) + .21 * wave(p * 1.71 - 2 * t + .023 * y) + .10 * wave(.61 * p - 2 * t), a = .93 * bank + .64 * wave(.009 * x + .017 * y - t) + 1.91 * (h - .39);
          current[i] = SHADES[clamp(ir(sparkle[k] + a), sparkle[k] >= 5 ? 3 : 1, 9)]; break;
        }
        case 4: { const a = ir((h - .19) * q * 4); current[i] = add(c, a * 10, a * 5, a); }
      }
    }
    for (let k = 0; k < 46; k++) {
      const r = k & 1, z = k >> 1, step = frac(t + roll(z, 8) * .047 + z / 23 + r * .31), life = .49 + .45 * roll(k, 17); if (step >= life) continue;
      const p = step / life, bias = roll(k, 5), w = z % 5 === 1 || z % 7 === 3 ? 1 : .76 * roll(k, 37), speed = .74 + .27 * roll(k, 39), top = 521 - (244 + 196 * w) * speed;
      let u = lerp(88, 222, bias) + 32 * wave(.8 * p + .15 + bias) + 14 * wave(1.8 * p + roll(k, 7)); u += 15 * wave(t + r * .12 - p * .3) + 29 * fade(.4, 1, p);
      const x = ir(r ? 717 - u : u), y = ir(lerp(527 + 21 * roll(k, 11), top, 1.32 * p - .32 * p * p)), strength = span(0, .105, .66 + .12 * roll(k, 61), 1, p), pose = z % 5 === 1 ? 0 : z % 7 === 3 ? 1 : z % 3 === 0 ? 2 : z % 3 === 1 ? 4 : 5, tilt = (roll(k, 11) > .57 ? 1 : -1) * (r ? -1 : 1);
      for (const c of this.sparks[pose] ?? []) {
        const xx = x + tilt * ir(c.dx * (.74 + .26 * strength) + .25 * c.dy * wave(p + roll(k, 66))), yy = y + c.dy; if (!inside(xx, yy) || min(xx, 717 - xx) < 53) continue;
        const i = at(xx, yy), b = (c.heat + 1.75) * strength; if (b < 1.4) continue; const colour = SHADES[clamp(ir(b) - 1, 0, 8)]; if (light(colour) > light(current[i]) + 5) current[i] = colour;
      }
    }
  }
}
