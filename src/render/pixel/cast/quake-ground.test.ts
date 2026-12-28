import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { castArt } from './load';
import { CRACK, GAP, LIFT, partsOf, QuakeGround, QUAKE_OVER, quakeInks, quakeStones, squareTones, TONES } from './quake-ground';

const parts = partsOf(await castArt(new Uint8Array(readFileSync(new URL('./sheets/card/quake.png', import.meta.url)))));
/** A board seen straight from above: each square is `size` dots wide and high, and the map begins `up` dots above the first row. */
const size = 40, up = 34, cut = (column: number, row: number, free = true, sinks: { column: number; row: number; at: number }[] = []) => {
  const wide = 8 * size, tall = 8 * size + up;
  return new QuakeGround(wide, tall, (x, y, at) => { at[0] = (x + .5) / size; at[1] = (y - up + .5) / size; return at[1] >= 0; }, parts, column, row, true, free, sinks);
};
/** What a square shows, row for row from above. */
const square = (g: QuakeGround, column: number, row: number) => { const out: number[] = []; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out.push(g.codes[(g.tall - 1 - up - row * size - y) * g.wide + column * size + x]); return out; };
const film = Array.from({ length: Math.ceil(QUAKE_OVER / 16) + 4 }, (_, i) => i * 16);

it('has a drawing of the break with five slabs, cracks and two shards', () => {
  const seen = new Set(parts.bits); expect(parts.bits).toHaveLength(parts.wide * parts.tall); for (const n of [1, 2, 3, 4, 5]) expect([...seen].some(b => (b & 7) === n), `slab ${n}`).toBe(true);
  for (const bit of [8, 16, 32]) expect([...seen].some(b => b & bit), `bit ${bit}`).toBe(true);
});
it('cuts the same stone in small slices as at once', () => {
  const whole = cut(3, 4), slices = cut(3, 4); let n = 1; while (!slices.prepare(0)) n++; expect(n).toBeGreaterThan(20); whole.at(240); slices.at(240); expect(slices.codes).toEqual(whole.codes);
});
it('begins and ends with the whole stone, and draws only when something is new', () => {
  const g = cut(3, 4); expect(g.at(0)).toBe(true); expect(g.codes.every(c => !c)).toBe(true); expect(g.at(5)).toBe(false);
  let drawn = 0; for (const t of film) if (g.at(t)) drawn++; expect(drawn).toBeLessThanOrEqual(Math.ceil(QUAKE_OVER / (1000 / 30)) + 1); expect(g.codes.every(c => !c)).toBe(true); expect(g.at(1e6)).toBe(false);
});
it('cracks first, breaks open with the blow, and lies cracked before it heals', () => {
  const g = cut(3, 4), now = (t: number) => { g.at(t); return new Set(square(g, 3, 4)); }; expect([...now(40)].sort()).toEqual([0, CRACK]);
  const open = now(240); expect(open.has(GAP)).toBe(true); expect([...open].some(c => c > LIFT)).toBe(true); expect([...now(840)].sort()).toEqual([0, CRACK]);
});
it('moves nothing beyond the squares round it, except the stone that rises in front of them', () => {
  const g = cut(3, 4); for (const t of film) { g.at(t); for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) if (Math.abs(column - 3) > 1 || row > 5 || row < 2) expect(square(g, column, row).some(c => c), `${column} ${row} at ${t}`).toBe(false); }
});
it('takes each dot from the board: never from beside it, never a tone that is not there', () => {
  for (const [column, row] of [[0, 0], [7, 0], [0, 7], [7, 7], [3, 4]]) { const g = cut(column, row); for (const t of film) { g.at(t); for (let p = 0; p < g.codes.length; p++) { const c = g.codes[p]; if (!c) continue;
    if (c <= TONES || c > LIFT && Math.floor(p / g.wide) - (c - LIFT) >= 0 && Math.floor(p / g.wide) - (c - LIFT) < 8 * size) continue; throw new Error(`${column} ${row} at ${t}: ${c}`); } } }
});
it('only cracks the stone under somebody who stands there', () => { const g = cut(3, 4, false); for (const t of film) { g.at(t); expect(square(g, 3, 4).every(c => c === 0 || c === CRACK || c > LIFT), `${t}`).toBe(true); } });
it('lets the square give by one dot for the one who lands on it', () => {
  const g = cut(3, 4, true, [{ column: 1, row: 4, at: 18 }]), sunk = film.filter(t => { g.at(t); return square(g, 1, 4).some(c => c); }); expect(sunk.length).toBeGreaterThan(0); expect(sunk[0]).toBeGreaterThanOrEqual(590); expect(sunk.at(-1)).toBeLessThan(680);
});
it('has the tones of the board on which it plays', () => {
  const board = new Uint8Array(4 * 151 * 40); for (let p = 0; p < board.length; p += 4) board.set(p / 4 % 302 < 151 ? [40, 90, 50, 255] : [220, 200, 150, 255], p);
  const { deep, pale } = squareTones({ data: board }); expect(deep.map(Math.round)).toEqual([40, 90, 50]); expect(pale.map(Math.round)).toEqual([220, 200, 150]);
  for (const dark of [true, false]) { const inks = quakeInks(deep, pale, dark); expect(inks).toHaveLength(TONES); for (const ink of inks) for (const v of ink) expect(v >= 0 && v <= 255 && Number.isInteger(v)).toBe(true); for (const to of Object.values(quakeStones(deep, pale, dark))) expect(to).toMatch(/^#[0-9a-f]{6}$/); }
});
