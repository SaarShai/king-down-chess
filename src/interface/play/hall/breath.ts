/** THE HOMES THAT MOVE: the bridge (c), the sky (f), the dark tower (e), the ice (b) and the flood (d), as Saar approved their films on 26 December. Ten seconds without a seam, ten pictures a second.
 * Every dot stays on its place in the picture: painted clouds glide, light and water go one step up or down their own row of colours, and a few flakes or leaves cross. Kings, words and stones stand still.
 * `air.webp` beside each picture says for every dot what it belongs to: red the sky it glides with (255: no flake covers it), green how far, blue the row of colours (upper half) and its step in it (lower half). */
export type Breathing = 'b' | 'c' | 'd' | 'e' | 'f';
const W = 718, H = 937, FRAMES = 100;
/** After so many pictures everything stands again as at the start: the warm light on the rocks of `e` needs two rounds. */
export const FRAME_MS = 100, ROUND = 200;

const roll = (a: number, b: number): number => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Soft clouds of light, 128 x 128, that meet themselves at every edge. */
let mist: Float64Array | undefined;
function haze(): Float64Array {
  if (mist) return mist; mist = new Float64Array(128 * 128);
  for (const [cell, weight] of [[32, .58], [16, .3], [8, .12]] as const) {
    const n = 128 / cell, at = (i: number, j: number) => roll((i % n) + cell * 91, (j % n) + cell), soft = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const i = Math.floor(x / cell), j = Math.floor(y / cell), u = soft((x % cell) / cell), v = soft((y % cell) / cell);
      mist[y * 128 + x] += weight * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
    }
  }
  return mist;
}
const veil = (x: number, y: number) => haze()[(y & 127) * 128 + (x & 127)], step = (v: number, up: number, down = -1) => v > up ? 1 : v < down ? -1 : 0;

const LEAF = ['001 101 110 210', '010 101 201 110', '001 100 010 110'], EMBER = ['001 100 010 110', '000 101 010 111', '000 101 200 110'], SNOW = ['001 101 010 111', '001 100 111'];
interface Drift { count: number; box: readonly [x0: number, x1: number, y0: number, y1: number]; go: readonly [x: number, y: number]; shapes: readonly string[]; seed: number; tone: readonly [string, string] }
interface Row { tones: readonly string[]; /** How many steps this dot goes up or down at time `f`. */ by: (x: number, y: number, f: number) => number }
interface Air { slides: readonly (readonly [far: number, late: number])[]; rows: readonly Row[]; drifts: readonly Drift[] }
const tones = (row: string) => row.split(' ').map(tone => `#${tone}`), wide = (f: number, span: number) => Math.round(f * span / FRAMES), turn = (f: number) => 2 * Math.PI * f / FRAMES;
const LAVA = tones('9e5846 be7458 f99140 cfad96 f7aa9b ffce7a fff6d6'), COLD = tones('40667e 5e7690 6c9bac 88b1c1 aecad3 cfe3e5');
const gate = (f: number) => step(Math.sin(turn(f) * 2) * .55 + Math.sin(turn(f) * 3 + 1.1) * .45, .45, -.5), lava = (x: number, y: number, f: number) => step(veil(x * 2 + wide(f, 256), y * 2 - wide(f, 128)), .54, .38);
export const AIR: Record<Breathing, Air> = {
  c: { slides: [[34, 0], [28, .5]], rows: [{ tones: tones('49435a 67596e 787082 ad7a87 c5958d d5c7b7 f4e3bf'), by: (x, y, f) => step(veil((x >> 1) - wide(f, 128), y >> 1), .62, y >= 886 ? .32 : -1) }],
    drifts: [[26, 385, 650, 111], [24, 645, 925, 112]].map(([count, top, foot, seed]) => ({ count, box: [0, W, top, foot], go: [1, 0], shapes: LEAF, seed, tone: ['#d5c7b7', '#f4e3bf'] })) },
  e: { slides: [[36, 0]], rows: [
    { tones: LAVA, by: lava }, { tones: LAVA, by: (_x, _y, f) => gate(f) },
    { tones: LAVA, by: (x, y, f) => { const v = veil(x * 2 - wide(f, 256), y * 2 - wide(f, 128)); return v > .64 ? 2 : step(v, .48, .32); } },
    { tones: tones('14152b 252548 332f54 45395c 5c445e 6861a4'), by: (x, y, f) => step(veil((x >> 1) - (wide(f, 256) >> 2), (y >> 1) + wide(f, 128)), .62, .33) },
    { tones: LAVA, by: (x, y, f) => gate(f) || lava(x, y, f) }], // the river inside the light of the gate
    drifts: [{ count: 44, box: [180, W - 15, 420, 675], go: [0, -1], shapes: EMBER, seed: 211, tone: [LAVA[2], LAVA[6]] }, { count: 42, box: [10, W - 10, 760, 935], go: [0, -1], shapes: EMBER, seed: 212, tone: [LAVA[1], LAVA[5]] }] },
  b: { slides: [[34, 0]], rows: [
    { tones: COLD, by: (x, y, f) => step(veil((x >> 1) - wide(f, 256), y * 2), .61, .36) }, { tones: tones('000000 172332 1c3046 273c4e 30485a'), by: (x, y, f) => step(veil((x >> 1) - wide(f, 128), y * 2), .55, .38) },
    { tones: tones('395d74 476b81 63899b 7da9b9 9dc2ce bfdde4'), by: (x, y, f) => step(veil((x >> 1) - wide(f, 128), y >> 1), .62) }],
    drifts: [{ count: 42, box: [0, W, 345, 920], go: [1, 1], shapes: SNOW, seed: 511, tone: [COLD[4], COLD[5]] }] },
  d: { slides: [[34, 0]], rows: [
    { tones: tones('83939b 919fa6 a9b6bb bbc4c6 dbe0e1 f1f3ef'), by: (x, y, f) => step(.65 * Math.sin((x - 359) * .16 - turn(f)) + .35 * Math.sin((x - 359) * .28 + y * .018 - turn(f) * 2), .52, -.54) },
    { tones: tones('121720 1e2731 2e3c47 3c4a54 546570 647680'), by: (x, y, f) => step(veil((x >> 1) - wide(f, 128), y * 2), .59, .37) }], drifts: [] },
  f: { slides: [[34, 0], [28, .5]], rows: [{ tones: tones('88a6d5 92aad6 9fb1d9 babdd9 c4c1d7'), by: (x, y, f) => step(veil(x * 4, y * 4 - wide(f, 256) + Math.floor(roll(x, 7) * 64)), .54, .38) }],
    drifts: [[28, 180, 750, 711], [20, 828, 932, 712]].map(([count, top, foot, seed]) => ({ count, box: [0, W, top, foot], go: [1, 0], shapes: LEAF, seed, tone: ['#babdd9', '#fffffa'] })) },
};

const ink = (tone: string) => { const n = parseInt(tone.slice(1), 16); return (0xff000000 | (n & 255) << 16 | n & 0xff00 | n >> 16) >>> 0; }, around = (n: number, span: number) => ((n % span) + span) % span;
/** `still` is the picture and `air` its map, both as dots; the drawing at time `f` holds only the dots that differ from the picture. No flake covers a figure, a word or a stone (red 255). */
export function breath(name: Breathing, still: Uint32Array, air: Uint8ClampedArray): (out: Uint32Array, f: number) => void {
  const { slides, rows, drifts } = AIR[name], colours = rows.map(row => row.tones.map(ink)), moving: number[] = [], stepping: number[] = [];
  for (let at = 0; at < W * H; at++) {
    const shade = air[at * 4 + 2];
    if (name === 'b') {
      // The cloud map includes the bottom three rows of each title shadow.
      if ((at >= 183 * W && at < 186 * W) || (at >= 294 * W && at < 297 * W)) continue;
      // The first colour row covers rectangular parts of the frozen board. Only the water and floes below shimmer.
      if (shade >> 4 === 1) continue;
    }
    if (name === 'd' && shade >> 4 === 2) {
      // End the ripples at different dots in the last twelve before the still water.
      // Keep the two dots shared with the wide painting still on every frame.
      const x = at % W, y = Math.floor(at / W), side = Math.min(x, W - 1 - x), bottom = H - 1 - y;
      if (side < 12 && side < 2 + roll(y, 1) * 10) continue;
      if (bottom < 12 && bottom < 2 + roll(x >> 2, 2) * 10) continue;
    }
    if (air[at * 4 + 1]) moving.push(at);
    if (shade) stepping.push(at);
  }
  const flakes = drifts.map(({ count, box: [x0, x1, y0, y1], go, shapes, seed, tone }) => ({ box: [x0, x1, y0, y1], tone: tone.map(ink), shapes: shapes.map(shape => shape.split(' ').map(dot => [...dot].map(Number))),
    all: Array.from({ length: count }, (_, i) => ({ x: roll(i, seed + 1) * (x1 - x0), y: roll(i, seed + 2) * (y1 - y0), vx: go[0] * (roll(i, seed + 3) < .65 ? 1 : 2), vy: go[1] * (roll(i, seed + 4) < .7 ? 1 : 2), sx: 3 + roll(i, seed + 5) * 9, sy: 2 + roll(i, seed + 6) * 6, late: roll(i, seed + 7) * 2 * Math.PI, shape: Math.floor(roll(i, seed + 8) * shapes.length) % shapes.length })) }));
  return (out, f) => {
    out.fill(0); const phase = turn(f), drift = slides.map(([far, late]) => Math.cos(phase - late) * far);
    for (const at of moving) {
      const sky = air[at * 4], x = at % W, from = x - Math.round(drift[sky - 1] * air[at * 4 + 1] / 255 * 1.4);
      if (from >= 0 && from < W && from !== x && air[(at - x + from) * 4] === sky) out[at] = still[at - x + from];
    }
    for (const at of stepping) {
      const own = air[at * 4 + 2], n = own >> 4 > rows.length ? rows.length - 1 : (own >> 4) - 1, up = rows[n].by(at % W, Math.floor(at / W), f), row = colours[n];
      if (up) out[at] = row[Math.max(0, Math.min(row.length - 1, (own & 15) + up))];
    }
    for (const { box: [x0, x1, y0, y1], tone, shapes, all } of flakes) for (const { x, y, vx, vy, sx, sy, late, shape } of all) {
      const t = f / FRAMES, left = Math.floor(x0 + around(x + vx * (x1 - x0) * t + Math.sin(phase + late) * sx, x1 - x0)), top = Math.floor(y0 + around(y + vy * (y1 - y0) * t + Math.cos(phase * 2 + late) * sy, y1 - y0));
      for (const [dx, dy, bright] of shapes[(shape + (Math.sin(phase * 2 + late) > .2 ? 1 : 0)) % shapes.length]) { const u = left + dx, v = top + dy, at = v * W + u; if (u < x1 && v < y1 && u < W && v < H && air[at * 4] !== 255) out[at] = tone[bright]; }
    }
  };
}
