import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import atlas from '../atlas.json';
import { blowsOf, CastPlayer, FALL_BREAK_MS, FALL_MS, hopsOf, Reel, walkAt, walkOf, type CastSheet } from './clips';
import { blocksOf, castArt, castWhole } from './load';

const FOLDER = new URL('./sheets/', import.meta.url), sheets = await Promise.all(readdirSync(FOLDER).filter(f => f.endsWith('.png')).map(async file => {
  const bytes = new Uint8Array(readFileSync(new URL(file, FOLDER)));
  return { name: file.slice(0, -4), size: bytes.length, bytes, art: await castArt(bytes) };
}));
const sheetOf = (name: string) => sheets.find(s => s.name === name)!.art.sheet;
const run = (player: CastPlayer, ms: number, look: (at: number) => void = () => {}, step = 1000 / 60) => { for (let t = 0; t < ms; t += step) { player.update(step); look(t + step); } };

describe.each(sheets)('the sheet of $name', ({ name, art, size, bytes }) => {
  const { sheet } = art;
  it('is whole, small, and stands as the approved drawing does', () => {
    expect(castWhole(art)).toBe(true);
    expect(size).toBeLessThan(100 * 1024);
    const [, , w, h] = (atlas.frames as unknown as Record<string, number[]>)[`${name}-white-0`], cell = sheet.cells[sheet.rest];
    expect(Math.abs(cell[2] - w)).toBeLessThanOrEqual(1); expect(cell[3]).toBe(h);
  });
  it('is refused with one wrong colour number', () => {
    const numbers = art.numbers.slice(); numbers[7] = sheet.codes;
    expect(castWhole({ ...art, numbers })).toBe(false);
  });
  it('is refused when half of the file is missing', () => expect(castArt(bytes.slice(0, size / 2))).rejects.toThrow());
  it.each([[320, 295], [360, 324], [242, 250], [198, 162]])('strikes in %i ms and is on the square in %i ms', (lead, follow) => {
    const player = new CastPlayer(sheet), attack = sheet.marks.attack!, still = !attack.contact?.length;
    if (!player.strike(lead, follow, 0, still)) return expect(sheet.clips.attack).toBeUndefined();
    let near = 0;
    run(player, lead + 200, t => { const p = player.pose()!; if (!still) { expect(p.near).toBeGreaterThanOrEqual(near - 1e-9); near = p.near; expect(p.on).toBe(0); if (t < lead * .5) expect(p.near).toBeLessThan(.7); } });
    // The game is late: he waits just before the blow.
    const reel = new Reel(sheet.clips.attack), hit = attack.contact?.[0] ?? attack.release!, before = player.pose()!.cell;
    expect(before).toBe(reel.cell(hit - 1));
    player.contact();
    expect(player.pose()!.cell).toBe(reel.cell(hit)); if (!still) expect(player.pose()!.near).toBe(1);
    let on = 0; run(player, follow, () => { const p = player.pose()!; expect(p.on).toBeGreaterThanOrEqual(on - 1e-9); on = p.on; });
    if (!still) { expect(player.pose()!.on).toBe(1); expect(player.pose()!.x).toBeCloseTo(0); }
    player.settle(); run(player, 3000);
    expect(player.busy).toBe(false); expect(player.pose()!.cell).toBe(sheet.rest);
  });
  it('walks one to seven squares on the ground without a slide back, and lands on time', () => {
    for (const squares of [1, 2, 7]) {
      const player = new CastPlayer(sheet), ms = 260 + 260 * squares; let along = 0;
      for (let t = 0; t <= ms; t += 1000 / 60) { const now = player.walk(Math.min(1, t / ms), squares, ms, true, false); if (now === undefined) return; expect(now).toBeGreaterThanOrEqual(along - .03); along = now; player.update(1000 / 60); }
      expect(player.walk(1, squares, ms, true, false)).toBe(1);
      run(player, 1500); expect(player.busy).toBe(false);
    }
  });
  it('keeps his place while one drawing shows, so no sole slides', () => {
    // A figure that only leaps may hold one drawing at the top of his arc: there he touches nothing.
    if (!sheet.clips.step && sheet.clips.leap) return sheet.clips.leap.frames.forEach((f, i, all) => { const old = all[i - 1]; if (old && old[0] === f[0] && old[1] !== f[1]) expect(Math.min(old[2], f[2])).toBeGreaterThan(0); });
    for (const up of [false, true]) {
      const player = new CastPlayer(sheet), places = new Map<string, number>(); let turns = 0, was = '';
      for (let t = 0; t < 700; t += 1000 / 120) {
        const along = player.walk(t / 700, 2, 700, true, false, up)!, { cell, y } = player.pose()!, square = Math.floor(along * 2 + 1e-9), key = `${square} ${cell} ${y}`;
        if (key !== was) { turns++; was = key; places.delete(key); }
        expect(along).toBe(places.get(key) ?? along); places.set(key, along);
      }
      expect(turns).toBeLessThan(50); // of the 84 looks
    }
  });
  it('begins moving within one beat when already on the board and keeps the same pivot', () => {
    const player = new CastPlayer(sheet);
    player.stand(120);
    if (player.pose()!.cell === sheet.rest) player.beat(120);
    expect(player.pose()!.cell).not.toBe(sheet.rest);
    for (let i = 0; i < 50; i++) {
      expect(player.pose()).toMatchObject({ x: 0, y: 0 });
      player.beat(120);
    }
    expect(player.standing).toBe(false);
    expect(player.pose()!.cell).toBe(sheet.rest);
  });
  it('falls, breaks up and is gone', () => {
    const player = new CastPlayer(sheet); if (!player.fall()) return;
    expect(player.pose()!.white).toBe(true);
    const end = Math.min(FALL_MS, new Reel(sheet.clips.fall).ms);
    run(player, end - FALL_BREAK_MS - 20); expect(player.pose()!.gone).toBe(0); expect(player.pose()!.white).toBe(false);
    run(player, FALL_BREAK_MS - 20); expect(player.pose()!.gone).toBeGreaterThan(.8); expect(player.falling).toBe(true);
    run(player, 60); expect(player.falling).toBe(false);
  });
  it('gives a whole pose at every moment of every movement, also on a slow device', () => {
    for (const half of [false, true]) for (const start of [(p: CastPlayer) => p.strike(300, 300, 2, false), (p: CastPlayer) => p.hit(), (p: CastPlayer) => p.fall(1.8), (p: CastPlayer) => p.fall(1, 1015), (p: CastPlayer) => p.ready(true), (p: CastPlayer) => p.stand()]) {
      const player = new CastPlayer(sheet); player.half = half; start(player);
      for (let t = 0; t < 6000; t += 40) { player.update(40); if (t === 320) player.contact(); player.beat(40); const p = player.pose(); if (p) { expect(sheet.cells[p.cell]).toBeDefined(); expect(Number.isFinite(p.x + p.y + p.near + p.on + p.gone)).toBe(true); } }
    }
  });
});

describe('the Beast', () => {
  const sheet = sheetOf('beast'), reel = new Reel(sheet.clips.attack);
  it('has three bites in one clip, each from the square of the one before', () => {
    const blows = blowsOf(reel, sheet.marks.attack!.contact!);
    expect(blows.map(b => Math.round(b.contact))).toEqual([333, 1032, 1698]);
    for (const [i, b] of blows.entries()) { expect(b.from).toBe(i ? blows[i - 1].there : 0); expect(b.contact).toBeGreaterThan(b.back); expect(b.leave).toBeGreaterThan(b.contact); expect(b.there).toBeGreaterThan(b.leave); expect(Math.abs(reel.foot(b.there, 1) - 76 * (i + 1))).toBeLessThan(9); expect(b.there).toBeLessThan(blows[i + 1]?.contact ?? Infinity); }
  });
  it('stays low between two bites, and stands up after the last one', () => {
    const player = new CastPlayer(sheet), low = reel.cell(blowsOf(reel, sheet.marks.attack!.contact!)[0].there, false);
    player.strike(320, 295, 0, false); player.contact(); run(player, 295); player.settle();
    run(player, 100, () => expect(player.pose()!.cell).toBe(low));
    run(player, 120); expect(player.pose()!.cell).not.toBe(low);
    player.strike(320, 295, 2, false); player.contact(); run(player, 330); player.settle(); expect(player.pose()!.cell).not.toBe(low);
  });
  it('bites again before he has settled, and a cut ends everything', () => {
    const player = new CastPlayer(sheet);
    player.strike(320, 295, 0, false); player.contact(); run(player, 295); player.settle(); expect(player.landing).toBe(true);
    player.strike(281, 295, 1, false); expect(player.blowing).toBe(true); expect(player.pose()!.near).toBe(0);
    player.cancel(); expect(player.busy).toBe(false); expect(player.pose()).toMatchObject({ cell: sheet.rest, x: 0, y: 0, near: 0, on: 0, gone: 0, white: false });
  });
});

const tiny = (more: Partial<CastSheet> = {}): CastSheet => ({ mirror: false, rest: 0, codes: 2, fx: [], cells: Array.from({ length: 9 }, () => [0, 0, 4, 4, 2, 0] as const), marks: { ready: { loop: 200 } }, colours: { white: [], black: [] },
  clips: { stand: { loop: true, frames: [[0, 0, 0, 100], [1, 0, 0, 100]] }, step: { loop: false, frames: [[0, 0, 0, 100], [2, 0, 3, 100], [3, 40, 5, 100], [4, 80, 0, 100], [5, 80, 0, 100]] },
    ready: { loop: false, frames: [[6, 0, 0, 200], [7, 0, 0, 100], [8, 0, 0, 100]] }, hit: { loop: false, frames: [[5, -3, 0, 100], [0, 0, 0, 100]] } }, ...more });
describe('a figure', () => {
  it('leaves his foot, takes the squares one by one and keeps the end of the step for after the move', () => {
    const reel = new Reel(tiny().clips.step);
    expect(walkOf(reel)).toEqual({ away: 100, there: 300 });
    expect(walkAt(reel, 2, 0, 1000).along).toBe(0);
    expect(walkAt(reel, 2, .999, 1000, true).along).toBe(.75); expect(walkAt(reel, 2, 1, 1000, true).along).toBe(1);
    expect(walkAt(reel, 2, 1, 1000).ms).toBeGreaterThan(300);
  });
  it('is chosen: he takes the pose, breathes on the slow beat, and goes back the way he came', () => {
    const player = new CastPlayer(tiny()); player.ready(true);
    expect(player.pose()!.cell).toBe(6); run(player, 220); expect(player.idling).toBe(true); expect(player.pose()!.cell).toBe(7);
    expect(player.beat(100)).toBe(true); expect(player.pose()!.cell).toBe(8); expect(player.beat(100)).toBe(true); expect(player.pose()!.cell).toBe(7);
    player.ready(false); expect(player.idling).toBe(false); run(player, 40); expect(player.pose()!.cell).toBe(6); run(player, 60); expect(player.busy).toBe(false); expect(player.pose()!.cell).toBe(0);
  });
  it('keeps one still pose when movement is reduced, and today\'s pose when the sheet has none', () => {
    const player = new CastPlayer(tiny()); player.ready(true, true); expect(player.busy).toBe(false); expect(player.pose()!.cell).toBe(7); expect(player.beat(500)).toBe(false);
    const { ready: _, ...clips } = tiny().clips, bare = new CastPlayer(tiny({ clips })); bare.ready(true); expect(bare.pose()).toBeUndefined();
  });
  it('stands through his loop one time', () => {
    const player = new CastPlayer(tiny()); player.stand(); expect(player.beat(100)).toBe(true); expect(player.pose()!.cell).toBe(1); expect(player.beat(100)).toBe(true); expect(player.idling).toBe(false); expect(player.pose()!.cell).toBe(0);
  });
  it('does not strike with a movement that the sheet does not have', () => {
    const player = new CastPlayer(tiny()); expect(player.strike(300, 300, 0, false)).toBe(false); expect(player.fall()).toBe(false); expect(player.busy).toBe(false);
  });
});

describe('a move straight up the board', () => {
  it('rests on each sole that comes down, and hops between two of them', () => {
    const { step } = sheetOf('pawn').clips, reel = new Reel(step), hops = hopsOf(reel, sheetOf('pawn').marks.step!.plant)!; expect(hops).toHaveLength(5);
    const { away, there } = walkOf(reel), rise = (ms: number) => walkAt(reel, 1, (ms + .5) / there, there, true, hops).rise;
    for (const h of hops.slice(0, -1)) expect(rise(h)).toBe(0);
    expect(rise((hops[1] + hops[2]) / 2)).toBe(2); expect(away).toBe(0);
  });
  it('is not for a figure that rests in his own drawing, floats, or has no such moments', () => {
    for (const name of ['guard', 'king-mud', 'king-stratus', 'king-spirit', 'paladin', 'beast']) expect(hopsOf(new Reel(sheetOf(name).clips.step), sheetOf(name).marks.step?.plant)).toBeUndefined();
  });
});

describe('what a blow does to the other one', () => {
  const with_ = sheets.filter(s => s.art.sheet.clips.burst);
  it('is there for each one whose approved attack has it, and who does not bring it in his own drawing', () => {
    expect(with_.map(s => s.name).sort()).toEqual(['bishop', 'king-flame', 'king-frost', 'king-mud', 'king-shadow', 'king-spirit', 'king-stratus', 'maester', 'ogre', 'queen', 'rook']);
  });
  it.each(with_)('$name: begins with the contact, or just before it, and is over with the blow', ({ art }) => {
    const player = new CastPlayer(art.sheet), { from } = art.sheet.marks.burst!, end = from! + new Reel(art.sheet.clips.burst).ms;
    expect(from).toBeLessThanOrEqual(0); expect(from).toBeGreaterThanOrEqual(-60); expect(end).toBeLessThan(420);
    expect(player.burst(from! - 1)).toBeUndefined(); expect(player.burst(0)).toBeDefined(); expect(player.burst(end)).toBeUndefined();
  });
  it.each(with_)('$name: goes into few blocks, and they are the drawing', ({ art }) => {
    for (const [cell] of art.sheet.clips.burst.frames) for (const army of ['white', 'black'] as const) {
      const [x, y, w, h, pivot, below = 0] = art.sheet.cells[cell], blocks = blocksOf(art, cell, army), seen = new Map<number, string>();
      expect(blocks.length).toBeLessThan(400); // PixelInk has room for 512
      for (const [bx, by, bw, bh, colour] of blocks) for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const at = (h - 1 - (by + below + j)) * w + bx + pivot + i; expect(seen.has(at)).toBe(false); seen.set(at, colour); }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const n = art.numbers[(y + j) * art.width + x + i]; if ((n ? art.sheet.colours[army][n] : undefined) !== seen.get(j * w + i)) throw new Error(`another pixel at ${i},${j} of cell ${cell}`); }
    }
  });
});

describe('the moves of one character only', () => {
  it.each(['ogre', 'maester'])('%s draws himself in after the lunge, before his first step', name => {
    const sheet = sheetOf(name), player = new CastPlayer(sheet), reel = new Reel(sheet.clips.attack), step = new Set(sheet.clips.step.frames.map(f => f[0])), seen: number[] = [];
    player.strike(300, 440, 0, false); run(player, 300); player.contact();
    run(player, 440, () => { const { cell } = player.pose()!; if (cell !== seen.at(-1)) seen.push(cell); }, 8);
    const first = seen.findIndex(c => step.has(c)), wide = (c: number) => sheet.cells[c][2], before = seen.slice(0, first);
    expect(before.length).toBeGreaterThan(5); expect(wide(before.at(-1)!)).toBeLessThan(wide(reel.cell(sheet.marks.attack!.contact![0])) * .8);
    expect(Math.abs(wide(before.at(-1)!) - wide(seen[first]))).toBeLessThan(14);
  });
  it.each(['ogre', 'maester'])('%s strikes from his own square, and then takes one step onto the other', name => {
    const player = new CastPlayer(sheetOf(name)); expect(player.strike(300, 320, 0, false)).toBe(true); expect(player.reach).toBeUndefined();
    let top = 0; run(player, 300, () => { const p = player.pose()!; expect(p.on).toBe(0); top = Math.max(top, p.bound!); });
    expect(top).toBeGreaterThan(.9); expect(player.pose()).toMatchObject({ near: 1, bound: 0 }); // beside the other one before the blow
    player.contact(); let on = 0; run(player, 320, () => { const p = player.pose()!; expect(p.on).toBeGreaterThanOrEqual(on - 1e-9); on = p.on; });
    expect(player.pose()!.on).toBe(1); expect(player.pose()!.x).toBeCloseTo(0);
    player.settle(); expect(player.landing).toBe(true); run(player, 1500); expect(player.pose()!.cell).toBe(sheetOf(name).rest);
  });
  it('the Ogre pushes with his push, the Guard with his shield', () => {
    for (const [name, clip] of [['ogre', 'push'], ['guard', 'bash']] as const) {
      const sheet = sheetOf(name), player = new CastPlayer(sheet), ms = sheet.marks[clip]!.contact![0];
      expect(player.strike(300, 300, 0, false, true)).toBe(true); player.contact();
      expect(player.pose()!.cell).toBe(new Reel(sheet.clips[clip]).cell(ms));
    }
    expect(new CastPlayer(sheetOf('queen')).strike(300, 300, 0, false, true)).toBe(false);
  });
  it('the Maester changes places in the time of the game, and not in the middle of a blow', () => {
    const player = new CastPlayer(sheetOf('maester')); expect(player.act('swap', 310)).toBe(true); expect(player.acting).toBe(true);
    run(player, 290); expect(player.acting).toBe(true); run(player, 60); expect(player.busy).toBe(false);
    player.strike(300, 300, 0, false); expect(player.act('swap', 310)).toBe(false); expect(player.blowing).toBe(true);
  });
  it.each(['king-shadow', 'king-frost', 'king-flame', 'king-stratus', 'king-mud', 'king-spirit'])('%s stays on his square when his power strikes, and gives his sign at the contact', name => {
    const sheet = sheetOf(name), player = new CastPlayer(sheet), power = new Reel(sheet.clips.power), sign = sheet.marks.power!.sign!;
    expect(player.strike(360, 300, 0, true)).toBe(true); player.contact(); expect(player.pose()!.cell).toBe(power.cell(power.start(power.index(sign))));
    for (const clip of ['win', 'lose']) for (const ms of [-200, 0, 440, 900, 99999]) expect(sheet.cells[player.at(clip, ms)!.cell]).toBeDefined();
    expect(player.at('lose', -5)!.cell).toBe(sheet.rest);
  });
  it('a finger wins over a sign of his own', () => {
    const player = new CastPlayer(sheetOf('king-shadow')); player.act('check'); player.ready(true); expect(player.acting).toBe(false); expect(player.busy).toBe(true);
    player.ready(false); expect(player.busy).toBe(false); // he had not begun to move
    player.ready(true); run(player, 200); player.ready(false); player.walk(.1, 1, 500, true, false); expect(player.walking).toBe(true); // a move does not wait for it
  });
});
