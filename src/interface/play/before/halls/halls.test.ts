import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { fileOf, ROW } from '../kings';
import { Earth } from './earth';
import { Flame } from './flame';
import { Frost } from './frost';
import type { HallName } from './halls.worker';
import { columns, rows } from './phone-room';
import { PHONE_ROOM, WIDE_ROOM } from './place';
import { Shadow } from './shadow';
import { distance, farthest, FOOT, H, STEPS, TOP, W, type Hall, type Room } from './sheet';
import { Sky } from './sky';
import { Spirit } from './spirit';

const lands = new URL('../../../../../public/ui/lands/', import.meta.url), HALLS: Partial<Record<HallName, new (room: Room) => Hall>> = { frost: Frost, flame: Flame, spirit: Spirit, earth: Earth, sky: Sky, shadow: Shadow };
/** Four drawings of each approved film, the room of each folded into one number, as the painters' own program draws them. */
const FILMS: Partial<Record<HallName, readonly number[]>> = {
  frost: [1880392367, 741968091, 4084902963, 3651550363],
  flame: [4229750719, 1110040980, 1783567083, 1765919509],
  spirit: [4057762034, 2057036012, 2375021180, 3233125464],
  earth: [952458230, 3406757966, 1573489656, 1391731796],
  sky: [2597432932, 1994852104, 2264585085, 1004916825],
  shadow: [705119340, 2047000248, 1281844270, 2966831057],
};
const fold = (dots: Int32Array): number => { let h = 0x811c9dc5; for (let i = TOP * W; i < FOOT * W; i++) h = Math.imul(h ^ dots[i], 0x01000193); return h >>> 0; };
const dots = async (file: string) => { const { data, info } = await sharp(fileURLToPath(new URL(`${file}.webp`, lands))).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { wide: info.width, high: info.height, dots: Int32Array.from({ length: info.width * info.height }, (_, i) => data[i * 3] << 16 | data[i * 3 + 1] << 8 | data[i * 3 + 2]) }; };
/** The room as the worker reads it (halls.worker.ts). */
async function room(name: HallName): Promise<Room> {
  const base = (await dots(`halls/${name}`)).dots, more = await dots(`halls/alive/${name}`), empty = base.slice(), king = new Uint8Array(W * H), size = (FOOT - TOP) * W; expect([more.wide, more.high]).toEqual([W, 2 * (FOOT - TOP)]);
  for (let i = 0; i < size; i++) { if (more.dots[i]) empty[TOP * W + i] = more.dots[i]; if (more.dots[size + i] & 255) king[TOP * W + i] = 1; } return { base, empty, king };
}

it('each of the six kings has a hall that moves, and all of them together are light', () => {
  expect(ROW.map(fileOf).sort()).toEqual(Object.keys(HALLS).sort()); const folder = new URL('halls/alive/', lands), files = readdirSync(folder).sort();
  expect(files).toEqual(Object.keys(HALLS).flatMap(name => [`${name}-phone.webp`, `${name}.webp`]).sort()); expect(files.reduce((sum, file) => sum + statSync(new URL(file, folder)).size, 0)).toBeLessThan(400_000);
  expect(WIDE_ROOM).toEqual({ x: 0, y: TOP, w: W, h: FOOT - TOP });
});
describe.each(Object.keys(HALLS) as HallName[])('%s', name => {
  it('is the approved film, goes round without a seam and leaves the king, the name and the keys alone', async () => {
    const made = await room(name), hall = new HALLS[name]!(made), first = hall.frame(0).slice(); expect([0, 48, 96, 160].map(n => fold(hall.frame(n)))).toEqual(FILMS[name]);
    expect(fold(hall.frame(STEPS))).toBe(fold(first)); let moves = 0, touched = 0;
    for (const n of [20, 100, 191]) { const now = hall.frame(n); for (let i = 0; i < now.length; i++) { if (now[i] !== first[i]) moves++; if ((made.king[i] || i < TOP * W || i >= FOOT * W) && now[i] !== made.base[i]) touched++; } } expect(touched).toBe(0); expect(moves).toBeGreaterThan(3000);
    // No drawing jumps: from one to the next, and from the last to the first, only a small part of the room changes by much.
    let last = hall.frame(STEPS - 1).slice(); for (const n of [0, 1, 2]) { const now = hall.frame(n); let far = 0; for (let i = 0; i < now.length; i++) if (distance(now[i], last[i]) > 150) far++; expect(far, `${n}`).toBeLessThan(.02 * W * (FOOT - TOP)); last = now.slice(); }
  });
  it('moves on a phone only where the picture of the phone shows the same room', async () => {
    const page = await dots(`match/phone/rival-${name}`), mask = await dots(`halls/alive/${name}-phone`), { base, empty } = await room(name), under = name === 'flame' ? base : empty; expect([mask.wide, mask.high]).toEqual([PHONE_ROOM.w, PHONE_ROOM.h]);
    let free = 0, other = 0; for (let v = 0; v < PHONE_ROOM.h && rows[v] < FOOT /* below it stand the keys: there the worker moves nothing */; v++) for (let u = 0; u < PHONE_ROOM.w; u++) if (mask.dots[v * PHONE_ROOM.w + u] & 255) { free++; if (farthest(page.dots[(PHONE_ROOM.y + v) * page.wide + u], under[rows[v] * W + columns[u]]) > 24) other++; }
    expect(free).toBeGreaterThan(.3 * PHONE_ROOM.w * PHONE_ROOM.h); expect(other).toBe(0);
  });
});
