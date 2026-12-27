import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CastPlayer, Reel } from './clips';
import { castArt, type CastArt } from './load';
import { Actor, meeting, type Clips, type Meetings } from './meet';
import table from './meetings.json';

// The painted movements (painted.ts) stand beside the movements of today. Without the switch no drawing of the game may change: not its
// cell, not its place, not its moment. These numbers were taken from the game before the painted ones got their own time, side and medal
// (commit 9ed0620b9). A movement of today that changes on purpose gets a new number here.
const FOLDER = new URL('./sheets/', import.meta.url), sheet = async (name: string) => (await castArt(new Uint8Array(readFileSync(new URL(`${name}.png`, FOLDER))))).sheet;
const names = readdirSync(FOLDER).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4)).sort(), sheets: Record<string, { own: CastArt['sheet']; meet: CastArt['sheet'] }> = {};
for (const name of names) sheets[name] = { own: await sheet(name), meet: await sheet(`meet/${name}`) };
const number = (of: unknown) => createHash('sha256').update(JSON.stringify(of, (_, v: unknown) => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)).digest('hex').slice(0, 16), FRAME = 1000 / 60;
/** Every pose of a figure in his blows, his fall and what comes after, 60 a second. */
function poses(own: CastArt['sheet']): unknown[] {
  const seen: unknown[] = [];
  for (const leaps of [true, false]) for (const [lead, follow, stay] of [[340, 538, 360], [187, 269, 198], [300, 423, 0]]) for (const turn of [0, 1, 2]) for (const [stationary, push] of [[false, false], [true, false], [false, true]]) {
    const player = new CastPlayer(own, leaps), look = (ms: number) => { for (let t = 0; t < ms; t += FRAME) { player.update(FRAME); seen.push(player.pose()); } };
    seen.push(player.strike(lead, follow, turn, stationary, push, stay)); look(lead); player.contact(); seen.push(player.reach); look(follow); player.settle(turn ? 200 : undefined); look(900);
  }
  const player = new CastPlayer(own); for (const rate of [1, 1.8]) { seen.push(player.fall(rate)); for (let t = 0; t < 1000; t += FRAME) { player.update(FRAME); seen.push(player.pose()); } }
  return seen;
}
/** Both figures of every pair, from the first beat to the last one. */
function bouts(attacker: string): unknown[] {
  const seen: unknown[] = [], data = table as unknown as Meetings;
  for (const victim of names) for (const side of [1, -1]) for (const place of ['right', 'above', 'below'] as const) {
    const { own, meet } = sheets[victim], clips: Clips = clip => { const from = meet.clips[clip] ? meet : own; return from.clips[clip] && { reel: new Reel(from.clips[clip]), meet: from === meet }; };
    const script = meeting(data, { attacker, victim, place, side, clips, looks: own.mirror ? -1 : 1, after: 700 }); if (!script) continue;
    const { a, v, things, dusts, hit, silent, slide, gone, end } = script, actor = new Actor(clips, v, own.mirror ? -1 : 1); seen.push({ a, v, things, dusts, hit, silent, slide, gone, end });
    for (let t = -320; t < end; t += 2 * FRAME) seen.push(actor.at(t));
  }
  return seen;
}
it('draws each movement of today as before', () => {
  expect(Object.fromEntries(names.map(name => [name, number(poses(sheets[name].own))]))).toEqual({
    archer: 'eeee646ee1df185b', beast: 'fa57dba27eb5959b', bishop: 'd7a75a7eb01be79a', guard: 'abaa5284dad9414a', 'king-flame': '6a62496e51d78338',
    'king-frost': '3c1bcdbd487bffc9', 'king-mud': '44ae2f779a7f8fb8', 'king-shadow': 'baf72fc868389170', 'king-spirit': '3e8790b4b7cb2957', 'king-stratus': '95b63f1e6fbacf73',
    knight: 'f9eacb2c5177907b', maester: '7cb39c09c0f2d2e5', ogre: '963d6ee101ad4b85', paladin: '4f8a53f58c5ea160', pawn: 'c3bf687b4a55719b',
    queen: '19490916b2c5749c', rook: '699ba2597118cde9',
  });
});
it('draws each meeting of today as before', () => {
  expect(Object.fromEntries(names.map(name => [name, number(bouts(name))]))).toEqual({
    archer: '801734a139e156e3', beast: '6afd883289d0bc62', bishop: '0993de36bad3fac9', guard: '4f53cda18c2baa0c', 'king-flame': '1b480b625ce585d7',
    'king-frost': 'c5898506266e6fcd', 'king-mud': 'b4d4ac3bdf399c07', 'king-shadow': 'c5898506266e6fcd', 'king-spirit': '1b480b625ce585d7', 'king-stratus': '1b480b625ce585d7',
    knight: '987166a0f59ab42d', maester: 'fcd327d8fa86d222', ogre: 'c499288bce05774d', paladin: '6b00219691cdb459', pawn: '42d2a229a08dc801',
    queen: 'd4676ceb597c043a', rook: '7bb3b09c8a5c07e7',
  });
}, 60_000);
