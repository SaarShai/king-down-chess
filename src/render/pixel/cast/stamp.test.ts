import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CastPlayer } from './clips';
import { castArt, castWhole } from './load';

const file = (name: string) => readFileSync(new URL(`./sheets/painted/${name}.png`, import.meta.url)), art = async (name: string) => castArt(new Uint8Array(file(name)));
it.each(['king-spirit', 'king-shadow'])('%s stamps for Firewall: from his standing drawing back to it, his sole on the stone when the fire comes out of it', async name => {
  const { sheet, ...rest } = await art(name); expect(castWhole({ sheet, ...rest })).toBe(true); expect(file(name).length).toBeLessThanOrEqual(75 * 1024);
  const { frames } = sheet.clips.stamp, [plant] = sheet.marks.stamp!.plant!, player = new CastPlayer(sheet);
  expect(frames[0][0]).toBe(sheet.rest); expect(frames.at(-1)![0]).toBe(sheet.rest); expect(plant).toBe(510);
  expect(frames.every(([cell, x, y]) => x === 0 && y === 0 && (sheet.cells[cell][5] ?? 0) === 0)).toBe(true); // he never leaves his square
  // Low when the sole comes down, high just before.
  let t = 0; const tall = (ms: number) => { t = 0; for (const [cell, , , long] of frames) { if (t + long > ms) return sheet.cells[cell][3]; t += long; } return 0; };
  expect(tall(plant + 220)).toBeLessThan(tall(plant - 60) - 4); expect(player.firewall).toEqual({ clip: 'stamp', contact: plant });
  expect(player.act(player.firewall.clip)).toBe(true);
});

it.each(['king-flame', 'king-mud', 'king-stratus', 'king-frost'])('%s lights Firewall at the contact of his own power', async name => {
  const bytes = readFileSync(new URL(`./sheets/${name}.png`, import.meta.url));
  const { sheet } = await castArt(new Uint8Array(bytes));
  const player = new CastPlayer(sheet);
  expect(player.firewall).toEqual({ clip: 'power', contact: sheet.marks.power!.sign });
  expect(player.firewall.contact).toBeGreaterThan(0);
  expect(player.act(player.firewall.clip)).toBe(true);
});
