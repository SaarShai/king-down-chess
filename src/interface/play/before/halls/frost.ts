import { abs, at, blue, cosine, curve, fade, frac, green, Hall, inside, ir, light, max, min, mix, N, roll, sat, sq, W, wave, type Room } from './sheet';

const FIRST = [48, 200, 64, 161, 76, 134, 97, 123, 103, 107, 118, 94, 141, 79, 155, 95, 162, 102, 186, 74, 233, 72, 340, 72];
const REAR = [40, 223, 66, 186, 91, 159, 125, 196, 139, 148, 162, 212, 180, 215, 206, 197, 225, 143, 260, 114, 276, 100, 313, 95, 360, 82];
const SIDE = [114, 93, 122, 91, 126, 85, 150, 72, 157, 69, 165, 72, 182, 70, 195, 63, 216, 52, 233, 54, 240, 49, 474, 48, 497, 52, 511, 65, 573, 65, 580, 74];
const NEAR = [112, 21, 189, 19, 199, 34, 207, 34, 233, 22, 248, 24, 259, 20, 422, 20, 445, 26, 453, 30, 486, 30], NEXT = [115, 33, 152, 29, 197, 21, 221, 28, 233, 24, 256, 18, 418, 18, 438, 22, 460, 26, 476, 25];
const FAR_MOUTHS = [66, 143, 147, 222, 225], MOUTHS = [108, 141, 186, 216, 266];

/** Snow comes in between the icicles, passes behind the ice, crosses the columns at three depths and comes to rest on the floor. */
export class Frost extends Hall {
  private depth = new Uint8Array(N);
  constructor(room: Room) {
    super(room); const { base, still, lock, depth } = this;
    // The mouths of the vault lie behind the line of hanging ice.
    for (let x = 0; x < W; x++) {
      const u = min(x, 717 - x), first = ir(curve(u, FIRST)), rear = ir(curve(u, REAR));
      for (let y = first; y < 584; y++) {
        const i = at(x, y); if (lock[i]) continue; const c = base[i], side = curve(y, SIDE); if (u < side) continue;
        const r = c >> 16, g = green(c), b = blue(c), ice = y < 228 && g > 93 && (b > 147 || b > r + 123); if (ice && (u < 114 && y < 227 || u > 114 && y < 168 || u > 198 && u < 246 && y < 212)) continue;
        depth[i] = 1; const column1 = abs(u - 98.5) < curve(y, NEAR) && y < 482, column2 = abs(u - 182) < curve(y, NEXT) && y < 473;
        if (!column1 || y < 169) depth[i] = 2; if (!column2 && !column1 && y > rear && y < 487 && b > 109) depth[i] = 3;
      }
    }
    // The four fixed flecks on the original glass and the near column join the fall.
    for (const [x, y, wx, wy] of [[93, 386, 4, 4], [541, 412, 4, 4], [218, 400, 2, 3], [218, 427, 3, 4]]) for (let j = -wy; j <= wy; j++) for (let k = -wx; k <= wx; k++) {
      const i = at(x + k, y + j); if (x === 93 || x === 541) still[i] = base[i - 12 * W]; else if (light(base[i]) > light(base[i - 8 * W]) + 8) still[i] = base[i - 8 * W];
    }
    // Narrow the remaining bright fringes of the icicles by one dot, so that the tips stay whole.
    const a = depth.slice(); for (let x = 60; x < W - 60; x++) for (let y = 73; y < 222; y++) { const i = at(x, y); if ((!depth[i - 1] || !depth[i + 1]) && green(base[i]) > 74 && blue(base[i]) > 128) a[i] = 0; } this.depth = a;
  }
  private paint(x: number, y: number, power: number, z: number, reflection: boolean): void {
    if (!inside(x, y)) return; const i = at(x, y), { current } = this; if (this.depth[i] < z || power < .05) return;
    const lit = reflection ? 0xa7eaff : power < .66 ? 0xcaf6ff : 0xf7fdff, snow = mix(this.still[i], lit, ir(12 * sat(power)) / 12); if (light(snow) > light(current[i])) current[i] = snow;
  }
  private cluster(x: number, y: number, z: number, id: number, angle: number, intensity: number, squash = 1): void {
    const cx = ir(x), cy = ir(y);
    // Rolled snow has an irregular rim. The shaded underside remains blue.
    if (z === 3) { this.paint(cx, cy, intensity * .85, z, false); if (id % 5) this.paint(cx + (id % 2 ? -1 : 1), cy, intensity * .57, z, false); if (id % 3 === 1) this.paint(cx, cy + 1, intensity * .41, z, false); return; }
    const radius = (z === 1 ? 1.97 : 1.25) + roll(id, 95) * (z === 1 ? 1.09 : .59), sx = radius * (1 + .13 * angle), sy = radius * squash * (.88 + .19 * wave(angle * .28));
    for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) {
      const xx = u + .19 * (id % 3 - 1) - angle * v * .31, yy = v - .17, r = sq(xx / sx) + sq(yy / max(.60, sy)) + .27 * roll(id + u, 71 + v); if (r > 1.21) continue;
      const tone = (r < .57 ? 1 : r < .90 ? .83 : .50) - (v > 0 ? .13 : 0); if (v > 0 && r > .84 && (u * 3 + v + id) % 4 === 0) continue; this.paint(cx + u, cy + v, tone * intensity, z, false);
    }
  }
  protected draw(t: number): void {
    // Three falls, separated by the piers. All read the same gust.
    for (let k = 0; k < 296; k++) {
      const z = k < 104 ? 3 : k < 214 ? 2 : 1, seed = roll(k, 401), phase = frac(t + roll(k, 90)), u = (z === 3 ? FAR_MOUTHS : MOUTHS)[(k >> 1) % 5] + 27 * (roll(k, 93) - .5), x0 = k & 1 ? 717 - u : u;
      const y0 = z === 3 ? ir(122 + 56 * roll(k, 110)) : 54 - 20 * roll(k, 73), floorY = z === 3 ? 482 + 4 * seed : z === 2 ? 490 + 43 * seed : 528 + 51 * seed;
      const lifetime = z === 3 ? .93 + .067 * roll(k, 661) : z === 2 ? .815 + .137 * roll(k, 202) : .713 + .108 * roll(k, 107), p = phase / lifetime, b = 1.071 + .964 * roll(k, 9), seedB = roll(k, 600);
      const wt = t - .00036 * x0 + .028 * z, lift = wave(2.53 * p + seedB), breeze = (13 + 6 * (3 - z)) * wave(wt - .27 * p) + 8 * wave(2 * wt - p * .61), eddy = wave(p * b + seed), sway = eddy * (8 + 9 * seedB) + wave(p * 3.21 + seedB) * 4;
      const x = x0 + (.15 + .85 * fade(.02, .46, p)) * (breeze + 22 * p) + sway - 5 * wave(seed) + 5 * seedB, y = y0 + (floorY - y0) * p + (4 * lift + 4 * eddy) * fade(.97, .73, p);
      let strength = (z === 3 ? .56 : z === 2 ? .91 : 1.13) * (.85 + .15 * roll(k, 29)); strength *= .88 + .12 * fade(460, 220, y);
      if (p < 1) {
        if (z === 3) strength *= fade(y0, y0 + 42, y); if (y < 72 || y > 582) continue; this.cluster(x, y, z, k, cosine(p * 2.53 + seedB), strength);
        // The reflection and the flake join at the surface.
        const ground = ir(2 * floorY - y); if (ground < 583 && z < 3) { const j = fade(581, 543, ground) * .45 * strength; for (let u = -2; u <= 2; u++) this.paint(ir(x) + u, ground, j * (1 - .28 * abs(u)), 1, true); }
      } else {
        const dp = (p - 1) * lifetime; if (z === 3 || dp > .087) continue;
        // Flatten and stop on contact, then soften into the blue of the ice.
        const e = wave(b + seed), w0 = wt - dp, drift = (13 + 6 * (3 - z)) * wave(w0 - .27) + 8 * wave(2 * w0 - .61), impact = x0 + drift + 22 + e * (8 + 9 * seedB) + wave(3.21 + seedB) * 4 - 5 * wave(seed) + 5 * seedB;
        this.cluster(impact + 3 * fade(0, .036, dp), floorY, z, k, 0, strength * fade(.086, 0, dp), .77 - .50 * fade(0, .016, dp));
      }
    }
  }
}
