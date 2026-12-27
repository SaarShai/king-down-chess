import type { Badge } from '../../../match/badges';


export const WIDE = 718, DEEP = 712;
/** The statue: where its picture stands, the middle and the lowest row of its foot, and the first row that comes from feet.webp. The picture has its shadow on the wood; feet.webp has the stone alone. */
export const AT = [140, 200] as const, STONE = [460, 476] as const, FEET = 390, FOOT = 58;
const MIDDLE = 359, FLOOR = 640, DEPTH = 12, EDGE = FLOOR - DEPTH, WOOD = 601, LIP = 674, FALL = 2832;
/** The order of the feet in feet.webp. */
export const ROWS: readonly Badge[] = ['friend_match', 'first_win', 'stranger_match', 'purist', 'fairy_tale', 'architect', 'card_sharp', 'royal_collection', 'crowned', 'giant_slayer'];

/** start and hit: when it falls and when it meets the wood. angle: how far it leans then. tip: until it is upright. first and second: the two smaller tips, `a` and `b` how far. */
interface Mass { start: number; hit: number; angle: number; tip: number; first: number; a: number; second: number; b: number; dust: number; beam: number; shake: readonly (readonly [number, number])[] }
const LIGHT: Mass = { start: 8, hit: 41, angle: -8.6, tip: 6, first: 18, a: 4.55, second: 10, b: 1.6, dust: .84, beam: 58, shake: [[0, 2], [0, 1], [0, -1], [0, -1], [0, 1], [0, 1], [0, -1]] };
const CALM: Mass = { start: 9, hit: 40, angle: 6.95, tip: 5, first: 20, a: 3.75, second: 12, b: 1.22, dust: 1, beam: 60, shake: [[0, 2], [0, 2], [0, -1], [0, -1], [1, 0], [0, 1], [0, -1]] };
const HEAVY: Mass = { start: 10, hit: 38, angle: -5, tip: 4, first: 14, a: 2.15, second: 8, b: .71, dust: 1.34, beam: 64, shake: [[0, 2], [0, 2], [0, 2], [0, -1], [0, -1], [0, 1], [0, -1]] };
/** Saar saw the Pawn, the Queen and the Ogre. Each other statue falls like the one that is as heavy as it looks. */
const massOf = (badge: Badge): Mass => badge === 'first_win' ? LIGHT : badge === 'architect' || badge === 'giant_slayer' || badge === 'fairy_tale' || badge === 'royal_collection' ? HEAVY : CALM;
const clamp = (t: number) => Math.max(0, Math.min(1, t)), ease = (t: number) => { const u = clamp(t); return u * u * (3 - 2 * u); }, rad = (deg: number) => deg * Math.PI / 180;

/** The length of the film, and the picture that counts at a tick: slow parts stand for two ticks. */
export const lengthOf = (badge: Badge) => { const { hit, beam } = massOf(badge); return hit + beam; };
export function held(badge: Badge, tick: number): number {
  const m = massOf(badge), flat = m.hit + m.tip, change = flat + m.first, rest = change + m.second, k = Math.max(0, Math.min(m.hit + m.beam, Math.floor(tick))), twos = (from: number) => from + 2 * Math.floor((k - from) / 2);
  return k <= m.start ? 0 : k < m.start + 9 ? twos(m.start + 1) : k > flat + 5 && k < change - 3 ? twos(flat + 6) : k > rest + 1 && k < m.hit + m.beam ? twos(rest) : k;
}
/** How the statue leans at a tick, in degrees to the right. */
export function lean(badge: Badge, k: number): number {
  const m = massOf(badge), side = Math.sign(m.angle), flat = m.hit + m.tip, change = flat + m.first, rest = change + m.second;
  if (k < m.hit) return m.angle * (.36 + .64 * clamp((k - m.start) / (m.hit - m.start)));
  if (k < flat) { const u = (k - m.hit) / m.tip; return m.angle * (1 - u) * (1 + .13 * u); }
  if (k < change) { const t = 2 * (k - flat) / m.first - 1; return -side * m.a * (1 - t * t) * (1 + .065 * t * t); }
  if (k < rest) { const t = 2 * (k - change) / m.second - 1; return side * m.b * (1 - t * t) * (1 + .03 * t * t); }
  return 0;
}
/** The point of the foot that turns: `px` beside its middle, at x and y on the picture, `gap` dots above the wood. */
export function pose(badge: Badge, k: number, radius: number, rise = 0): { deg: number; px: number; x: number; y: number; gap: number } {
  const m = massOf(badge), deg = lean(badge, k), px = Math.sign(deg) * radius, time = m.hit - m.start, n = Math.min(time, Math.max(0, k - m.start)); if (k >= m.hit) return { deg, px, x: MIDDLE + px, y: EDGE, gap: 0 };
  const arm = STONE[1] * .37, last = rad(m.angle), end = EDGE - px * Math.sin(last) - arm * Math.cos(last), top = -4 - rise - DEPTH - arm, speed = (end - top - .5 * FALL * (time / 60) ** 2) / (time / 60);
  const raw = top + speed * n / 60 + .5 * FALL * (n / 60) ** 2, cx = MIDDLE + px - px * Math.cos(last) + arm * Math.sin(last), now = rad(deg);
  const x = Math.round(cx + px * Math.cos(now) - arm * Math.sin(now) - Math.sign(m.angle) * 4 * (1 - n / time)), y = Math.round(raw + px * Math.sin(now) + arm * Math.cos(now)); return { deg, px, x, y, gap: EDGE - y };
}

type Ink = readonly [number, number, number];
/** The kinds of dust: when it leaves the joint, how fast to the side and up, and how large. */
const BURSTS = [[0, 77, 81, 3], [0, 103, 103, 2], [0, 87, 133, 3], [1, 61, 182, 2], [1, 96, 128, 3], [1, 158, 95, 1], [2, 126, 152, 2], [2, 143, 84, 1], [3, 109, 117, 2], [1, 149, 202, 1], [0, 85, 107, 2], [2, 114, 141, 1], [3, 55, 89, 2], [1, 139, 71, 2], [0, 67, 112, 3], [0, 171, 120, 1], [1, 102, 135, 1], [1, 111, 152, 2], [2, 100, 181, 1], [3, 146, 190, 1], [1, 41, 112, 3]] as const;
const PUFFS = [[0, 124, 100, 1, 17], [1, 67, 151, .76, 21], [2, 161, 85, .72, 20], [1, 46, 47, 1.27, 15], [3, 150, 171, .48, 19], [4, 94, 114, .56, 18]] as const;
const LOW = [[-9, 0], [-7, -2], [-4, -2], [-3, -5], [3, -5], [4, -4], [6, -4], [7, -1], [9, 0], [9, 2], [6, 2], [4, 5], [1, 4], [-1, 5], [-6, 4], [-6, 2], [-9, 1]] as const, HIGH = [[-7, -2], [-5, -2], [-4, -5], [1, -6], [4, -5], [6, -2], [8, -2], [7, 0], [3, 0], [1, 2], [-3, 1], [-4, -1], [-7, -1]] as const, CREST = [[-6, -4], [-3, -6], [3, -6], [4, -5], [0, -5], [-1, -4]] as const;
interface Grain { side: number; x: number; y: number; from: number; vx: number; vy: number; pull: number; life: number; size: number; front: boolean; i: number }
/** The same dust each time. */
const dice = (seed: number) => { let at = seed; const next = () => { at = at + 0x6d2b79f5 | 0; let t = Math.imul(at ^ at >>> 15, 1 | at); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; return (from: number, to: number) => from + (to - from) * next(); };

/** Draws one tick of the landing. `room`: the empty shelf, WIDE x (DEEP + rise) dots. `stone`: the statue alone, STONE dots. */
export class Landing {
  readonly image: ImageData; private readonly out: Uint8ClampedArray; private readonly layer: Int32Array; private readonly mass: Mass; private readonly radius: number; private readonly profile: number[] = []; private readonly grains: Grain[] = []; private readonly rim: Uint8Array;
  constructor(readonly badge: Badge, private readonly room: ImageData, private readonly stone: ImageData, private readonly rise = 0) {
    this.layer = new Int32Array(WIDE * (DEEP + rise)); this.image = new ImageData(WIDE, DEEP + rise); this.out = this.image.data; const m = this.mass = massOf(badge), { data } = stone, [w, h] = STONE, solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[4 * (y * w + x) + 3] > 0;
    // The lower edge of the foot, one height for each column.
    const middle = MIDDLE - AT[0], low = FLOOR - AT[1]; let left = middle, right = middle; for (let x = 0; x < w; x++) for (let y = low - 34; y <= low; y++) if (solid(x, y)) { left = Math.min(left, x); right = Math.max(right, x); } this.radius = Math.floor((right - left + 1) / 2);
    for (let x = -this.radius; x < this.radius; x++) { let y = low; while (y > low - 35 && !solid(middle + x, y)) y--; this.profile.push(y - low); }
    this.rim = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y) && !(solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1))) this.rim[y * w + x] = 1;
    const roll = dice(141 + ROWS.indexOf(badge)), side = Math.sign(m.angle);
    for (const s of [-1, 1]) { const near = s === side; for (let i = 0; i < Math.round(93 * m.dust * (near ? 1 : .8)); i++) {
      const [wait, vx, vy, size] = BURSTS[i % BURSTS.length], front = i % 4 !== 0, fine = i % 4 === 2, off = fine ? roll(-20, 3) : front ? roll(-26, 4) : roll(-6, 11), speed = roll(.83, 1.22) * (.86 + .14 * m.dust), pull = fine ? roll(640, 840) : roll(755, 1040), up = (fine ? roll(152, 248) : vy) * speed * (near ? 1.61 : 1.49);
      this.grains.push({ side: s, x: MIDDLE + s * (this.radius + off), y: FLOOR + roll(-7, -3) - (near ? 4 : 0) - .15 * off, from: (near ? m.hit : m.hit + m.tip) + Math.max(0, Math.min(4, wait + (i > 5 ? Math.floor(roll(-1, 2)) : 0))), vx: vx * speed * roll(.7, 1.53), vy: up, pull, life: Math.min(2 * up / pull, fine ? roll(.42, .69) : roll(.27, .52)), size: fine ? 1 : size, front, i });
    } }
  }
  /** How far the whole picture stands from its place. */
  shake(k: number): readonly [number, number] { return this.mass.shake[k - this.mass.hit] ?? [0, 0]; }
  draw(k: number): ImageData {
    const { out, layer, rise, stone: { data } } = this, at = pose(this.badge, k, this.radius, rise), [w, h] = STONE, turn = rad(at.deg), co = Math.cos(turn), si = Math.sin(turn), sx = MIDDLE - AT[0] + at.px + .5, sy = FLOOR - AT[1] - DEPTH + .5, ray = this.ray(k); out.set(this.room.data); layer.fill(-1);
    // The statue turns as one hard piece: each dot of the picture takes one dot of the stone.
    for (let y = -rise; y < DEEP; y++) for (let x = 0; x < WIDE; x++) { const dx = x - at.x, dy = y - at.y, u = Math.floor(sx + co * dx + si * dy), v = Math.floor(sy - si * dx + co * dy); if (u >= 0 && v >= 0 && u < w && v < h && data[4 * (v * w + u) + 3]) layer[(y + rise) * WIDE + x] = v * w + u; }
    if (ray) for (let y = -rise; y < LIP; y++) for (let x = 0; x < WIDE; x++) { const a = ray(x, y); if (a) this.blend(x, y, y < WOOD ? [151, 191, 249] : [255, 199, 123], a * (y < WOOD ? .26 : .18)); }
    this.floor(at); this.dust(k, false);
    const lift = ease((k - this.mass.hit + 3) / 33), clear = .64 + .36 * lift;
    for (let i = 0; i < layer.length; i++) { const from = layer[i]; if (from < 0) continue; const d = 4 * from, o = 4 * i; let r = 11 + (data[d] - 11) * clear, g = 13 + (data[d + 1] - 13) * clear, b = 38 + (data[d + 2] - 38) * clear;
      const a = ray?.(i % WIDE, Math.floor(i / WIDE) - rise); if (a) { const glint = a / 255 * Math.max(this.rim[from] ? 85 : 0, .26 * (.299 * data[d] + .587 * data[d + 1] + .114 * data[d + 2]) + 3) / 255; r += 255 * glint; g += 228 * glint; b += 177 * glint; } out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255; }
    this.dust(k, true); return this.image;
  }
  private blend(x: number, y: number, [r, g, b]: Ink, alpha: number): void { if (x < 0 || y < -this.rise || x >= WIDE || y >= DEEP || alpha <= 0) return; const { out } = this, o = 4 * ((y + this.rise) * WIDE + x), a = Math.min(1, alpha / 255); out[o] += (r - out[o]) * a; out[o + 1] += (g - out[o + 1]) * a; out[o + 2] += (b - out[o + 2]) * a; }
  /** The light of the window goes from the left to the right, along its own slant. */
  private ray(k: number): ((x: number, y: number) => number) | undefined {
    const z = (k - this.mass.hit - 2) / (this.mass.beam - 2); if (z <= 0 || z >= 1) return; const from = -27 + 613 * ease(z), amp = ease(z / .32) * (1 - ease((z - .58) / .42)); if (amp <= 0) return;
    const line = new Uint8Array(1400), bell = (t: number, wide: number) => Math.exp(-((t / wide) ** 2)); for (let i = 0; i < line.length; i++) { const t = i - 480 - from; line[i] = Math.min(255, Math.round(amp * 21 * (.23 * bell(t - 62, 141) + .52 * bell(t, 74) + .25 * bell(t + 101, 22) + .42 * bell(t - 73, 19) + .19 * bell(t - 138, 15))) * 10); }
    return (x, y) => line[Math.floor(x - 87 - .68 * (y - 407) + 480)] ?? 0;
  }
  /** The shadow comes over the wood before the statue does; the varnish shows the stone again, and the low edge has a dark seam. */
  private floor({ deg, px, gap }: { deg: number; px: number; gap: number }): void {
    const { layer, rise, radius: r, stone: { data } } = this, lean = Math.sin(rad(deg)), t = 1 - ease((gap + r * Math.abs(lean)) / 195), cx = Math.round(MIDDLE + 15 + gap * .38), cy = EDGE + 5, near = Math.min(gap, 100);
    for (let y = WOOD; y < LIP; y++) for (let x = 0; x < WIDE; x++) { let dark = 0; for (let j = 0; j < 8; j++) { const rx = Math.round(r + 47 - j * 6 + near * .13), ry = Math.round(21 - 1.55 * j + near * .036); if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1) break; dark = t * (13 + 16 * j); } if (t < .75 && ((x - MIDDLE) / r) ** 2 + ((y - EDGE - 7) / 6) ** 2 <= 1) dark = Math.max(dark, 41 * (.75 - t)); this.blend(x, y, [26, 10, 26], dark); }
    if (gap > 94) return; const strength = clamp(1 - gap / 100);
    for (let j = 0; j < LIP - FLOOR; j++) { const weight = strength * (1 - j / 34) * (.205 + .117 * Math.sin(j * 2.32)), off = Math.round(2 * Math.sin(j * 4)); for (let x = 0; x < WIDE; x++) { const from = layer[(FLOOR + rise - 2 - j) * WIDE + x]; if (from >= 0) this.blend(x + off, FLOOR + j, [data[4 * from], data[4 * from + 1], data[4 * from + 2]], 255 * weight); } }
    this.profile.forEach((low, i) => { const x = i - r, q = 1 / (1 + (Math.max(0, gap + lean * (px - x)) / 10) ** 1.5); for (let y = -9; y <= 9; y++) { const far = Math.abs(y); this.blend(MIDDLE + x, FLOOR + low + y, [21, 9, 26], q * (far <= 2 ? 179 : far <= 5 ? 109 : 57)); } });
  }
  private dust(k: number, front: boolean): void {
    const m = this.mass, flat = m.hit + m.tip, side = Math.sign(m.angle); if (k < m.hit || k > flat + 46) return;
    for (const s of [-1, 1]) { const near = s === side, q = m.dust * (near ? 1 : .69); PUFFS.forEach(([wait, speed, up, span, life], i) => {
      const t = k - (near ? m.hit : flat) - wait + .5; if (i % 2 === 1 !== front || t < 0 || t > life) return; const u = t / life, a = 1 - u, x = MIDDLE + s * (this.radius + Math.round((i % 2 ? .12 : .16) * speed * (1 - a * a) + 7 - i % 2 * 22)), y = FLOOR - 5 - Math.round(1.42 * up * (t / 60) * (1 - u * .7) * q ** .5) - 2 * (i % 2), w = Math.round((6 + u * 15) * span * q), h = Math.round((3 + u * 10) * span * q ** .67), alpha = Math.min(190, Math.round((s < 0 ? 215 : 144) * a ** 1.04 * q ** .38));
      const dab = (points: readonly (readonly [number, number])[], ink: Ink, part: number) => this.fill(points.map(([j, v]) => [x + Math.round(j * w / 9) * s, y + Math.round(v * h / 6)]), ink, alpha * part); dab(LOW, [101, 54, 47], .72); dab(HIGH, [212, 149, 97], .69); if (i % 2) dab(CREST, [255, 222, 155], .72);
    }); }
    for (const { side: s, x: x0, y: y0, from, vx, vy, pull, life, size, front: before, i } of this.grains) {
      const t = (k - from + .54) / 60; if (before !== front || k < from || t >= life) continue; const u = t / life, x = Math.round(x0 + s * vx * (1 - Math.exp(-2.05 * t)) / 2.05 + 2 * Math.sin(i * 7) * u), y = Math.round(y0 - t * vy + .5 * pull * t * t), bright = i % 3 !== 1, high: Ink = bright ? [255, 228, 180] : [218, 153, 98], shade: Ink = bright ? [116, 61, 45] : [76, 35, 39], alpha = 255 * Math.min(1, (1 - u) ** .67 * 1.15);
      if (size >= 2 && u < .79 || size === 1 && i % 4 === 2 && u < .61) { const chip = (i * 3 + Math.floor(x0)) % 5; this.blend(x, y + 1, shade, alpha * .7); this.blend(x + s, y + 1, shade, alpha * .7); this.blend(x, y, high, alpha); this.blend(chip ? x + s : x, chip ? y : y - 1, high, alpha); if (size === 3 && u < .58 && (chip === 1 || chip === 2)) { this.blend(x, y - 1, high, alpha); this.blend(x + s, y - 1, high, alpha); } }
      else this.blend(x, y, high, alpha);
    }
  }
  /** A shape with hard edges, row by row. */
  private fill(points: readonly (readonly number[])[], ink: Ink, alpha: number): void {
    const ys = points.map(([, y]) => y); for (let y = Math.min(...ys); y <= Math.max(...ys); y++) { const cuts: number[] = []; points.forEach(([x1, y1], i) => { const [x2, y2] = points[(i + 1) % points.length]; if (y1 <= y && y2 > y || y2 <= y && y1 > y) cuts.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1)); }); cuts.sort((a, b) => a - b); for (let i = 0; i + 1 < cuts.length; i += 2) for (let x = Math.round(cuts[i]); x <= cuts[i + 1]; x++) this.blend(x, y, ink, alpha); }
  }
}
