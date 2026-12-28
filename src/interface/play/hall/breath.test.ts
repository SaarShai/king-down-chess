import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AIR, breath, ROUND, type Breathing } from './breath';

const W = 718, H = 937, SIZE = W * H, still = Uint32Array.from({ length: SIZE }, (_, at) => 0xff000000 + at);
/** A small land: the upper rows are sky, one block is a stone that nothing may cover, the lowest rows go up and down their colours. */
function land(rows: number): Uint8ClampedArray {
  const air = new Uint8ClampedArray(SIZE * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const at = (y * W + x) * 4; if (x > 300 && x < 400) air[at] = 255; else if (y < 300) { air[at] = 1; air[at + 1] = 180; } else if (y > 800) air[at + 2] = (1 + x % rows) << 4 | 2; }
  return air;
}
const draw = (name: Breathing, f: number, move = breath(name, still, land(AIR[name].rows.length))) => { const out = new Uint32Array(SIZE); move(out, f); return out; };

describe('the Homes that move', () => {
  it('lets Flood ripples end in steps before they meet the still sides and foot', () => {
    const air = new Uint8ClampedArray(SIZE * 4), out = new Uint32Array(SIZE);
    // Three strips of water in the second colour row. Count the dots that ever move at each depth.
    const strips = [
      (i: number, depth: number) => (i + 500) * W + depth,
      (i: number, depth: number) => (i + 500) * W + W - 1 - depth,
      (i: number, depth: number) => (H - 1 - depth) * W + 200 + i,
    ];
    const samples = strips.map(at => [0, 1, 6, 12].map(depth => Array.from({ length: 96 }, (_, i) => at(i, depth))));
    const dots = samples.flat(2), moving = new Set<number>();
    for (const at of dots) air[at * 4 + 2] = 0x22;
    const move = breath('d', still, air), frames = Array.from({ length: 100 }, (_, f) => f);
    for (const f of frames) {
      move(out, f);
      for (const at of dots) if (out[at]) moving.add(at);
    }
    const moves = (at: number) => moving.has(at);
    for (const [edge, overlap, middle, inside] of samples) {
      expect([...edge, ...overlap].some(moves)).toBe(false);
      expect(middle.some(moves)).toBe(true);
      expect(middle.filter(moves).length).toBeLessThan(inside.filter(moves).length);
      const wave = AIR.d.rows[1].by;
      expect(inside.filter(moves)).toEqual(inside.filter(at => frames.some(f => wave(at % W, Math.floor(at / W), f))));
    }
  });
  it('keeps both title shadows and the rectangular ice patches out of the moving sky and water', () => {
    const air = land(3);
    for (let x = 0; x < 65; x++) air[(470 * W + x) * 4 + 2] = 19;
    const move = breath('b', still, air);
    for (const f of [0, 50]) {
      const frame = draw('b', f, move);
      for (const y of [183, 184, 185, 294, 295, 296]) expect(frame[y * W + 210]).toBe(0);
      expect(frame.slice(470 * W, 470 * W + 65).some(Boolean)).toBe(false);
      expect(frame[210 * W + 120]).not.toBe(0);
    }
  });
  it.each(Object.keys(AIR) as Breathing[])('%s: moves, keeps the stone clear, and begins again without a seam', name => {
    const move = breath(name, still, land(AIR[name].rows.length)), first = draw(name, 0, move), half = draw(name, 50, move);
    const differ = (a: Uint32Array, b: Uint32Array) => a.reduce((n, dot, at) => n + Number(dot !== b[at]), 0);
    expect(differ(draw(name, ROUND, move), first)).toBe(0); expect(differ(half, first)).toBeGreaterThan(500);
    for (const frame of [first, half]) for (let y = 0; y < H; y++) {
      for (let x = 301; x < 400; x++) {
        if (frame[y * W + x] !== 0) throw new Error(`Covered stone at ${x},${y}`);
      }
    }
  });
  it('glides a cloud with its own dots of the same height, and never with the stone', () => {
    const out = draw('b', 0); let moved = 0;
    for (let at = 0; at < 300 * W; at++) {
      if (!out[at] || out[at] === 0xffcfe3e5) continue;
      const from = out[at] - 0xff000000;
      if (from < 0 || from >= SIZE) continue;
      if (Math.floor(from / W) !== Math.floor(at / W)) throw new Error(`Cloud changed rows from ${from} to ${at}`);
      if (from % W > 300 && from % W < 400) throw new Error(`Cloud used stone from ${from} at ${at}`);
      moved++;
    }
    expect(moved).toBeGreaterThan(1000);
  });
  it('has a map beside each picture', () => { for (const file of [...'bcdef'].map(name => `${name}/air`).concat('e/air-lineup')) expect(readFileSync(new URL(`../../../../public/ui/lands/home/${file}.webp`, import.meta.url)).length).toBeGreaterThan(1000); });
});
