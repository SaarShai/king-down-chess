import { abs, at, bell, blue, clamp, cosine, curve, fade, Hall, ir, lerp, light, max, min, mix, N, Rows, sat, span, sq, sqrt, tau, W, wave, type Room } from './sheet';

const BOTTOM = 461, TOP_ROW = 89, REACH = 249, PLEATS = 7, SAMPLES = 26;
/** The silk, from the dark between two folds to the light on the hem. */
const SILK = [0x070510, 0x0b0814, 0x0e0b19, 0x120f22, 0x171226, 0x1c1530, 0x211936, 0x291e3e, 0x30234c, 0x392959, 0x442f68, 0x533876, 0x633f8f, 0x70479f, 0x8e62b9, 0xa76cd1, 0xc287ec, 0xe1a5f4, 0xf7c2fc];
const TAKE = [0, .132, .276, .416, .508, .696, .802, 1];
const EDGE = [88, 229, 112, 204, 131, 186, 141, 179, 151, 175, 161, 171, 171, 168, 181, 166, 190, 164, 204, 162, 206, 162, 212, 164, 214, 166, 218, 166, 220, 163, 224, 161, 228, 163, 232, 160, 239, 158, 243, 158, 246, 159, 249, 159, 251, 157, 422, 157, 424, 159, 432, 160, 435, 162, 437, 164];
const PILLAR = [120, 137, 130, 126, 140, 119, 151, 116, 164, 113, 182, 110, 194, 109, 199, 113, 214, 113, 215, 111, 224, 108, 231, 105, 243, 105, 245, 106, 248, 104, 260, 104, 274, 104, 278, 106, 284, 107, 292, 109, 296, 107, 300, 108, 306, 109, 308, 114, 311, 113, 314, 109, 324, 109, 333, 110, 341, 105, 356, 104, 371, 106, 377, 106, 383, 108, 394, 109, 402, 113, 412, 114, 425, 117, 440, 118];
const BACK = [116, 121, 157, 128, 185, 129, 204, 127, 215, 127, 219, 130, 223, 128, 234, 132, 243, 132, 245, 130, 249, 131, 252, 133, 421, 133, 427, 130, 436, 129, 439, 127], LIMIT = [85, 227, 127, 217, 171, 201, 198, 193, 226, 188, 258, 186, 292, 187, 320, 190, 351, 196, 380, 204, 416, 208, 454, 208];
const side = (u: number, s: number): number => s ? W - 1 - u : u;
/** The oblique light from the window. */
const beamAt = (u: number, y: number): number => max(span(231, 249, 263, 283, y + .741 * (u - 207)), .68 * span(273, 293, 305, 339, y + 1.17 * (u - 207)));
/** A pressure pulse pulls the tops first and travels to the hem. The second, smaller fold follows it. The lee panel answers later. */
const breeze = (p: number): number => .76 * wave(p) + .29 * wave(2 * p - .19) + .098 * wave(3 * p - .11);

/** Two long curtains hang behind the pillars and move in the draught. Their light edge passes in and out of the window's beam, and the floor shows them. */
export class Shadow extends Hall {
  /** Where cloth can be seen: neither the thorns nor the mouldings belong to it. */
  private readonly gaps = new Uint8Array(N); private readonly fabric = new Uint8Array(N); private readonly glass = new Rows({ i: 'int', other: 'int', amount: 'double' });
  private readonly limit = new Float64Array(BOTTOM); private readonly gleam = new Float64Array(BOTTOM * REACH);
  /** One fold, cut in 26 parts: how far along, its sine and cosine, its rim and its depth. */
  private readonly shuttle = Array.from({ length: SAMPLES + 1 }, (_, j) => { const f = j / SAMPLES; return { f, s: wave(f), c: cosine(f), rim: wave(f * .5), depth: .5 - .5 * cosine(f) }; });
  constructor(room: Room) {
    super(room); const { gaps, base } = this;
    for (let y = TOP_ROW; y < BOTTOM; y++) { const edge = curve(y, EDGE), pillar = curve(y, PILLAR), back = curve(y, BACK); this.limit[y] = curve(y, LIMIT); for (let u = 88; u < REACH; u++) { this.gleam[y * REACH + u] = beamAt(u, y); if (u >= edge || u >= pillar && u < back) gaps[at(u, y)] = gaps[at(side(u, 1), y)] = 1; } }
    // The floor reflects the lower folds across the tile joints.
    for (const s of [0, 1]) for (let y = 463; y <= 609; y++) for (let u = 76; u <= 243; u++) {
      const i = at(side(u, s), y), other = at(side(u + ir(.52 * wave(y * .13) + .058 * (y - 464) + .4 * wave(y * .037)), s), ir(460 - 1.14 * (y - 457) + .67 * wave(y * .16))), f = span(462, 513, 555, 610, y) * fade(68, 116, u) * fade(243, 220, u), gloss = fade(12, 42, light(base[i])) * fade(155, 105, light(base[i]));
      if (f * gloss >= .045 && gaps[other]) this.glass.push({ i, other, amount: f * gloss });
    }
  }
  private readonly depths = new Float64Array(REACH); private readonly power = new Float64Array(REACH); private readonly edges = new Float64Array(PLEATS + 1); private readonly fall = new Float64Array(PLEATS + 1); private readonly lip = new Float64Array(PLEATS + 1);
  private hang(s: number, time: number): void {
    const { gaps, fabric, current, base, shuttle, gleam, depths, power, edges, fall, lip } = this, sign = s ? -1 : 1, gust = time - .167 * s + .067;
    for (let k = 0; k <= PLEATS; k++) { const u = TAKE[k], a = gust - .30 - .12 * u; fall[k] = 422 + 6.9 * wave(.296 * k + .16 * s) + 5 * wave(1.6 * u + gust) - 8 * wave(a) - 6 * sq(breeze(a)) - (17 + 9 * cosine(a)) * fade(.82, 1, u); lip[k] = 6 + 3 * wave(.38 * k) + 1.7 * wave(gust * 2 - .25 * k); }
    for (let y = TOP_ROW; y < BOTTOM; y++) {
      const h = sat((y - 89) / 337), p = gust - h * (.32 + .04 * s) - .055 * h * h, drift = sign * breeze(p) * (.52 * h + .48 * sqrt(h)), end = this.limit[y] + (17 + 9 * h) * drift + 5 * wave(1.8 * h - .3 + 2 * time - .4 * s) * h + 4 * s, start = 78 + drift * 7; depths.fill(0);
      for (let k = 0; k <= PLEATS; k++) { const u = TAKE[k]; edges[k] = lerp(start, end, u) + 4 * u * (1 - u) * (3.6 * wave(.39 * k + .4 * h + .05 * s) + 7.3 * h * wave(p + .17 * k - .48 * h) + 2.5 * wave(.6 * k - .51 * h + 2 * p)); }
      for (let k = 0; k < PLEATS; k++) {
        const from = edges[k], width = edges[k + 1] - from, bow = wave(.27 * k + 1.13 * h - p - .18 * s), curl = wave(1.50 * h - 2 * gust + .42 * k), deep = (7 + width * .42) * (1 + .15 * curl), turn = deep * (.145 + .30 * bow + .07 * drift), opening = width * (.089 + .047 * curl + .015 * drift);
        const lit = .90 + .20 * bow + .09 * curl, ripple = wave(.41 * k - .73 * h + p), pinch = .28 + .20 * wave(1.14 * h + .23 * k - .19 * s - .075 * wave(p)), wrinkle = fade(.1, .74, cosine(1.61 * h + .38 * k - .17 * s + .085 * wave(p))), glint = .76 + .054 * curl;
        let x0 = 0, z0 = 0, tone0 = 0, hem0 = 0;
        for (const { f, s: sine, c, rim, depth } of shuttle) {
          const x = from + width * f - opening * sine + turn * depth, z = 5 + deep * depth + 1.8 * rim * ripple;
          // Account for the angle of the cloth to the light, the dark return and the narrow roll at each fold.
          const dx = width - tau * opening * c + 3.14159 * turn * sine, dz = 3.14159 * deep * sine, facing = max(0, (-dz + .07 * dx) / sqrt(dx * dx + dz * dz + .04)), satin = bell((facing - .86) * 5.7) * fade(.04, .73, rim);
          let tone = .9 + 3.7 * rim + lit * (5.35 * facing + 1.95 * satin) - 2.5 * (1 - rim);
          // Short darts of reflected light taper where one smaller crease slips beneath the neighbouring one.
          tone += wrinkle * (4.2 * bell((f - pinch) * 8) - 1.95 * bell((f - pinch - .15) * 10)); tone += 2 * bell((f - glint) * 14) * (.69 + .31 * ripple); if (dx < 0) tone -= 2;
          const hem = lerp(fall[k], fall[k + 1], f) + lip[k] * rim + (6 * ripple + 3.6 * drift) * depth + 2.2 * curl * sine;
          if (f > 0 && abs(x - x0) > .00001) for (let u = max(88, Math.ceil(min(x0, x))), last = min(REACH - 1, Math.floor(max(x0, x))); u <= last; u++) {
            if (!gaps[at(side(u, s), y)]) continue; const t = (u - x0) / (x - x0); if (lerp(hem0, hem, t) - y < 0) continue; const d = lerp(z0, z, t); if (d <= depths[u]) continue; depths[u] = d; power[u] = lerp(tone0, tone, t);
          }
          x0 = x; z0 = z; tone0 = tone; hem0 = hem;
        }
      }
      const dark = 1.28 * fade(204, 117, y), fog = fade(338, 439, y); let edge = REACH - 1; while (edge > 156 && !depths[edge]) edge--;
      for (let u = 88; u < REACH; u++) if (depths[u]) {
        const i = at(side(u, s), y), beam = gleam[y * REACH + u]; let tone = power[u] * (.76 + .23 * fade(101, 213, u)) + beam * (1.7 + .19 * power[u]) + fog * 2.20 - dark;
        // The rolled border belongs to the visible contour, even when the last fold turns back upon itself.
        const away = edge - u; if (away < 6 && u > 156) { const rolled = 11.35 + 4.3 * beam + 1.3 * fog + (.8 * wave(.0046 * y - .09 * s + .15 * wave(p)) + .62 * wave(.017 * y + .5 * h + .14 * s)) - dark; if (!away) tone = rolled; else if (away === 1) tone = lerp(tone, rolled - .8, .60); else if (away === 2) tone -= 2; else if (away === 3) tone += .77; }
        const l = clamp(ir(tone), 0, 18); current[i] = SILK[l]; fabric[i] = l + 1;
      }
    }
    // Place the lower seam last. The dark return of a fold hides its own hem. The light catches only a hem exposed to the air.
    for (let y = 354; y < BOTTOM; y++) for (let u = 98; u < REACH; u++) {
      const i = at(side(u, s), y); if (!fabric[i]) continue; let l = fabric[i] - 1; if (gaps[i + W] && !fabric[i + W]) l = 9 + ir(.31 * l); else if (gaps[i + 2 * W] && !fabric[i + 2 * W]) l = max(1, l - 2); else if (gaps[i + 4 * W] && !fabric[i + 4 * W]) l = min(15, l + 2);
      // Restore a little of the painted haze over the lower edge.
      const smoke = fade(373, 438, y) * fade(66, 157, blue(base[i])) * fade(211, 201, u); if (smoke > .11) l = ir(lerp(l, 13, .34 * smoke)); current[i] = SILK[l]; fabric[i] = l + 1;
    }
  }
  protected draw(t: number): void {
    const { fabric, current, base, glass: { size, is: { i, other, amount } } } = this; fabric.fill(0); this.hang(0, t); this.hang(1, t);
    for (let n = 0; n < size; n++) { const cloth = fabric[other[n]]; if (cloth) current[i[n]] = mix(base[i[n]], SILK[cloth - 1], .33 * amount[n]); }
  }
}
