import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blowsOf, CastPlayer, FALL_BREAK_MS, Reel, type PaintedMarks } from './clips';
import { blocksOf, castArt, castWhole, type CastArt } from './load';
import { Actor, meeting, withFaint, type Clips, type Encounter, type Meetings } from './meet';
import table from './meetings.json';
import { PAINTED_MS, paintedAsked } from './painted';

const FOLDER = new URL('./sheets/', import.meta.url), file = (name: string) => new Uint8Array(readFileSync(new URL(`${name}.png`, FOLDER)));
const names = readdirSync(new URL('painted/', FOLDER)).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const all = await Promise.all(names.map(async name => ({ name, size: file(`painted/${name}`).length, art: await castArt(file(`painted/${name}`)), today: await castArt(file(name)) })));
const queen = all.find(a => a.name === 'queen')!.art.sheet, pawn = all.find(a => a.name === 'pawn')!.art.sheet;
const FRAME = 1000 / 60;
const run = (player: CastPlayer, ms: number, look: (at: number) => void = () => {}) => { for (let t = 0; t < ms - .01; t += FRAME) { const step = Math.min(FRAME, ms - t); player.update(step); look(t + step); } };
const picture = (art: CastArt, cell: number) => JSON.stringify([blocksOf(art, cell, 'white'), blocksOf(art, cell, 'black')]);

it('is there only when somebody asks for it', () => {
  for (const [search, on] of [['', false], ['?painted=1', true], ['?painted=0', false], ['?bar=sword', true], ['?bar=c', false], ['?bar=sword&painted=0', false]] as const) expect(paintedAsked(search), search).toBe(on);
});

describe.each(all)('the painted sheet of $name', ({ art, today, size }) => {
  const { sheet } = art, painted = Object.entries(sheet.clips).filter(([, c]) => c.painted).map(([k]) => k), mended = Object.entries(sheet.clips).filter(([, c]) => c.whole).map(([k]) => k), marks = sheet.marks as Record<string, PaintedMarks | undefined>;
  /** A fall that begins with the light of the blow, and loses its own dots (packs.test.ts). */
  const lit = (name: string) => marks[name]?.fade !== undefined;
  it('is whole and no heavier than the others', () => { expect(castWhole(art)).toBe(true); expect(size).toBeLessThan(75 * 1024); expect(painted.length + mended.length + Number('stamp' in sheet.clips)).toBeGreaterThan(0); });
  it('leaves every other movement as it is today, dot for dot', () => {
    expect(picture(art, sheet.rest)).toBe(picture(today, today.sheet.rest));
    for (const [name, clip] of Object.entries(today.sheet.clips)) if (!painted.includes(name) && !(name === 'burst' && painted.includes('attack'))) { // the effect of the old blow goes with it
      const own = sheet.clips[name]; expect(own.loop).toBe(clip.loop); expect(own.frames.map(f => f.slice(1)), name).toEqual(clip.frames.map(f => f.slice(1)));
      if (!mended.includes(name)) for (const [i, f] of clip.frames.entries()) if (picture(art, own.frames[i][0]) !== picture(today, f[0])) throw new Error(`${name} ${i} is another drawing`);
      expect(sheet.marks[name as 'step']).toEqual(today.sheet.marks[name as 'step']);
    }
  });
  it('begins with the standing figure and has enough drawings', () => {
    // A walk is as short as its way, and a fall with the light in it begins at the blow.
    for (const name of painted) { const { frames } = sheet.clips[name]; if (!lit(name) && !marks[name]?.turns) expect(frames[0][0], name).toBe(sheet.rest); expect(new Set(frames.map(f => f[0])).size, name).toBeGreaterThanOrEqual(marks[name]?.squares ? 10 : lit(name) || name.startsWith('idle') ? 20 : 28); }
    if (painted.includes('attack')) expect(sheet.clips.attack.frames.at(-1)![0]).toBe(sheet.rest);
  });
  it('says when the medal may leave', () => { for (const name of painted) { const { medal, frames } = sheet.clips[name]; if (marks[name]?.squares || name.startsWith('idle')) continue; if (lit(name)) { expect(marks[name]!.fade!, name).toBeLessThan(frames.reduce((sum, f) => sum + f[3], 0)); continue; } expect(medal, name).toBeGreaterThan(sheet.marks[name as 'attack']?.contact?.[0] ?? 0); expect(medal, name).toBeLessThanOrEqual(frames.reduce((sum, f) => sum + f[3], 0)); } });
});

// The player's words: "your King jumps and only a scrap of him shows after a card; selected he hangs without his lower half".
it.each(readdirSync(FOLDER).filter(f => /^king-.*\.png$/.test(f)).map(f => f.slice(0, -4)))('shows the whole %s while he stands, is picked up, is in check, goes, and after a card', async name => {
  const own = await castArt(file(names.includes(name) ? `painted/${name}` : name)), { cells, clips, rest } = own.sheet, dots = (cell: number) => {
    const [cx, cy, w, h] = cells[cell], rows = Array.from({ length: h }, (_, y) => own.numbers.subarray((cy + y) * own.width + cx, (cy + y) * own.width + cx + w));
    return { all: rows.reduce((sum, row) => sum + row.filter(Boolean).length, 0), loose: Math.max(...rows.map(row => row.filter((n, x) => n && !row[x - 1] && !row[x + 1]).length)) };
  };
  for (const clip of ['stand', 'ready', 'check', 'step', 'power']) for (const [i, [cell]] of clips[clip].frames.entries()) {
    const { all, loose } = dots(cell); expect(all / dots(rest).all, `${clip} ${i}: so much of him is there`).toBeGreaterThan(.8); expect(loose, `${clip} ${i}: loose dots in one row`).toBeLessThan(5);
  }
});

describe('the painted capture of the Queen', () => {
  const reel = new Reel(queen.clips.attack), [blow] = blowsOf(reel, queen.marks.attack!.contact!), drawings = new Set(queen.clips.attack.frames.map(f => f[0]));
  /** The painted wind-up: 1 to 4 lead into the pose, 5 to 9 hold it, 10 to 14 turn. */
  const wind = queen.clips.attack.frames.slice(0, 14), held = new Set(wind.slice(4, 9).map(f => f[0]));
  // Her own time to the contact, then the game's at Normal and at Fast: to the contact, then to the square, and what a meeting would wait. Then: the drawings that
  // no picture shows, the least time of the held pose, and the longest step of the leap (1 is all of it).
  it.each([[510, 538, 360, 0, 200, .15], [340, 538, 360, 0, 160, .15], [187, 269, 198, 6, 80, .27]])('shows the contact with the game (%i ms, then %i ms), then goes with her feet', (lead, follow, stay, lost, still, most) => {
    const player = new CastPlayer(queen), seen = new Set<number>(); expect(player.strike(lead, follow, 0, false, false, stay)).toBe(true); seen.add(player.pose()!.cell);
    let was = 0, pose = 0;
    run(player, lead + 80, t => {
      const p = player.pose()!, i = wind.findIndex(f => f[0] === p.cell), [, x, y] = wind[i]; seen.add(p.cell); expect(p.on).toBe(0);
      expect(p.near * 32 + p.x).toBeCloseTo(x, 6); expect(p.y + 3.5 * p.bound!).toBeCloseTo(y, 6); // to the side it is the painted foot, and its painted height
      if (i < 8) expect(p.near).toBe(0); // she stands on her square until the last drawing of the pose
      if (p.near > 0 && t < lead - 1) expect(p.bound).toBeGreaterThan(0); // on her way she is in the air: no foot slides
      expect(p.near - was).toBeLessThan(most); was = p.near; if (held.has(p.cell)) pose += FRAME;
    });
    expect(pose).toBeGreaterThan(still);
    expect(player.pose()!.cell).toBe(reel.cell(blow.contact - 1)); // the game is late: the drawing before the blow waits
    player.contact(); expect(player.pose()).toMatchObject({ cell: reel.cell(blow.contact), near: 1, on: 0 }); expect(player.reach).toBe(76 - 32); seen.add(player.pose()!.cell);
    let on = 0; run(player, follow, t => {
      const p = player.pose()!, at = blow.contact + t * (blow.there - blow.contact) / follow; seen.add(p.cell);
      if (t < follow) { // the drawing of this moment, and her foot where the painter put it
        expect(p.cell).toBe(reel.cell(at)); expect(-player.reach! * (1 - p.on) + p.x).toBeCloseTo(reel.foot(at, 1) - 76, 6);
      }
      expect(p.on).toBeGreaterThanOrEqual(on - 1e-9); on = p.on;
    });
    expect(player.pose()).toMatchObject({ on: 1, x: 0 });
    player.settle(); run(player, 1000, () => { if (player.busy) seen.add(player.pose()!.cell); });
    expect(player.busy).toBe(false); expect(player.pose()!.cell).toBe(queen.rest); expect(drawings.size - seen.size).toBeLessThanOrEqual(lost);
  });
  it('does not leap on the flat board, which would not lift her', () => {
    const player = new CastPlayer(queen, false); player.strike(340, 538, 0, false);
    run(player, 339, () => { const p = player.pose()!; expect(p.bound).toBe(0); expect(p.y).toBe(wind.find(f => f[0] === p.cell)![2]); });
  });
  it('says how long she needs to the contact, and when the medal may leave: she stands on the square and has her crown again', () => {
    const own = new CastPlayer(queen).painted()!, today = new CastPlayer(all.find(a => a.name === 'queen')!.today.sheet);
    expect(own.windup).toBe(510); expect(blow.contact - blow.from).toBe(510); expect(own.behind).toBe(30);
    expect(own.medal(538)).toBeGreaterThan(620); expect(own.medal(538)).toBeLessThan(680); expect(own.medal(269)).toBeGreaterThan(269);
    expect(today.painted()).toBeUndefined(); expect(today.falls).toBe(false); expect(new CastPlayer(pawn).falls).toBe(true); // today's movements bring nothing
  });
  it('leaps round the one she hits: she comes to the far side without a jump, and turns one time, seen from behind', () => {
    const player = new CastPlayer(queen); expect(player.strike(510, 538, 0, false, false, 360, true)).toBe(true); expect(player.rounds).toBe(true);
    // Her place between her square (0) and the one she hits (76): the way of the game, and her own steps to the side she looks to.
    const place = () => { const p = player.pose()!; return p.near * (76 + 44) + p.x * (p.round ? -1 : 1); }; let was = place(), turned = 0, round = false;
    run(player, 509, () => { const p = player.pose()!; expect(Math.abs(place() - was)).toBeLessThan(22); was = place(); if (!!p.round !== round) { round = !!p.round; turned++; const [, , w, , pivot] = queen.cells[p.cell]; expect(Math.abs(w / 2 - pivot)).toBeLessThan(6); expect(p.near).toBeGreaterThan(.4); expect(p.near).toBeLessThan(.7); } });
    expect(turned).toBe(1); expect(round).toBe(true); expect(was).toBeCloseTo(120, -1);
    player.contact(); expect(player.pose()).toMatchObject({ cell: reel.cell(blow.contact), near: 1, on: 0, round: true }); run(player, 538); expect(player.pose()).toMatchObject({ on: 1, x: 0 });
    player.settle(); expect(player.ending).toBe(true); run(player, 1000); expect(player.ending).toBe(false);
  });
  it('brings its own ending', () => expect(new CastPlayer(queen).tail).toBe(Infinity));
  it('does not strike from her own square with it', () => expect(new CastPlayer(queen).strike(300, 300, 0, true)).toBe(false));
});

const clipsOf = (sheets: Record<string, CastArt['sheet']>): Clips => clip => { const from = Object.entries(sheets).find(([, s]) => s.clips[clip]); return from && { reel: new Reel(from[1].clips[clip]), meet: from[0] === 'meet' }; };
const meets = { pawn: (await castArt(file('meet/pawn'))).sheet, queen: (await castArt(file('meet/queen'))).sheet }, data = table as unknown as Meetings;
const bout = (attacker: string, victim: 'pawn' | 'queen', side: number, more: Partial<Encounter> = {}): Encounter => ({ attacker, victim, place: 'right', side, clips: clipsOf({ meet: meets[victim], own: victim === 'pawn' ? pawn : queen }), looks: side, after: 700, ...more });

describe('the painted fall of the Pawn', () => {
  const reel = new Reel(pawn.clips.fall);
  it.each([1, -1])('plays all of its drawings from the contact, its own way, and is gone after the last one (side %i)', side => {
    const script = meeting(data, bout('queen', 'pawn', side))!, actor = new Actor(bout('queen', 'pawn', side).clips, script.v, side), stop = script.v.find(b => b.clip === 'fall')!.wait!;
    expect(script.hit).toBe(0); expect(actor.at(10).white).toBe(true); expect(script.gone).toBeCloseTo(stop + reel.ms); expect(script.end).toBeGreaterThan(script.gone!);
    expect(actor.at(-1).cell).toBeUndefined(); // he stands as he is until the blow
    for (const [i, [cell, x, y]] of pawn.clips.fall.frames.entries()) expect(actor.at(stop + reel.start(i) + 1)).toMatchObject({ cell, x: 0 - side * x, up: y, gone: 0, order: x < -59 / 2 ? 1 : -1, face: -side });
    const late = actor.at(stop + reel.ms - FALL_BREAK_MS / 2); expect(late.gone).toBeCloseTo(.5); expect(late.order).toBe(1); // somebody can stand on the square where he lies: he is in front of him to the end
    expect(actor.at(script.gone!).gone).toBe(1);
  });
  it('is over in time on the flat board, at each pace', () => {
    for (const [sheet, rate] of [[pawn, 1], [pawn, 1.2], [pawn, 1.8]] as const) { const player = new CastPlayer(sheet); player.fall(rate); let end = 0; run(player, 1200, t => { if (player.falling) end = t; }); expect(end).toBeLessThan(960); expect(player.falling).toBe(false); }
  });
});

describe('the painted faint of the Queen', () => {
  const pairs = structuredClone(data.pairs); withFaint(pairs);
  it('is a story for each one who captures her, and the two pairs with a story keep theirs', () => {
    for (const [name, pair] of Object.entries(pairs)) if (name.endsWith(' queen')) expect(pair.stories![0].id, name).toBe(['pawn queen', 'queen queen'].includes(name) ? name : 'queen faints'); else expect(pair).toEqual(data.pairs[name]);
    expect(Object.values(data.pairs).some(p => p.stories?.some(s => s.id === 'queen faints'))).toBe(false); // the switch is off here
  });
  it.each([1, -1])('fans herself on the floor beside the winner and is gone (side %i)', side => {
    const e = bout('rook', 'queen', side, { story: pairs['rook queen'].stories![0] }), script = meeting({ ...data, pairs }, e)!, actor = new Actor(e.clips, script.v, side), reel = new Reel(queen.clips.faint), seen = new Set<number>();
    let was = actor.at(0).x; for (let t = 0; t < 1160; t += FRAME) { const now = actor.at(t); seen.add(now.cell!); expect(now.gone).toBe(0); expect(Math.abs(now.x - was)).toBeLessThan(6); was = now.x; }
    expect(seen.size).toBe(reel.clip.frames.length); expect(actor.at(620).x * side).toBeCloseTo(46); // off the middle before the winner stands there
    // Behind his blow, then before everybody but him to her last moment: a piece on the next square does not hide her, and she never jumps before the one who stands over her.
    expect(actor.at(100).order).toBe(-1); for (const t of [430, 700, 1300]) expect(actor.at(t).order).toBe(.5);
    expect(actor.at(script.gone!).gone).toBe(1); expect(script.end).toBeGreaterThan(script.gone!);
  });
});

describe('a painted sheet on its way', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });
  const fresh = async (search: string, answer: (url: string) => Promise<Response> | Response) => {
    const asked: string[] = []; vi.resetModules(); vi.stubGlobal('location', { search }); vi.stubGlobal('fetch', (url: string) => { asked.push(/sheets\/(.+)\.png/.exec(url)![1]); return Promise.resolve(answer(url)); });
    const { loadCast, paintEarly } = await import('./load'); return { asked, load: loadCast, early: paintEarly };
  };
  const body = (url: string) => new Response(file(/sheets\/(.+)\.png/.exec(url)![1])), steps = (art?: CastArt) => art?.sheet.clips.attack.frames.length;
  const [now, new_] = [all.find(a => a.name === 'queen')!.today, all.find(a => a.name === 'queen')!.art].map(steps);
  it('is not asked for without the switch', async () => { const { asked, load } = await fresh('', body); expect(steps(await load('queen'))).toBe(now); expect(asked).toEqual(['queen']); });
  it('comes in the place of today\'s sheet', async () => { const { asked, load } = await fresh('?painted=1', body); expect(steps(await load('queen'))).toBe(new_); expect(steps(await load('king-frost'))).toBeGreaterThan(0); expect(asked).toEqual(['painted/queen', 'king-frost']); });
  it('leaves today\'s act when it is lost or broken', async () => {
    for (const bad of [() => new Response('', { status: 404 }), () => new Response(file('painted/queen').slice(0, 9000))]) {
      const { load } = await fresh('?painted=1', url => url.includes('painted') ? bad() : body(url)); expect(steps(await load('queen'))).toBe(now);
    }
  });
  it('leaves today\'s act when it is late, and is there for the next match', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); let come!: (r: Response) => void;
    const { load } = await fresh('?painted=1', url => url.includes('painted') ? new Promise<Response>(r => { come = r; }) : body(url)), first = load('queen');
    await vi.advanceTimersByTimeAsync(PAINTED_MS + 1);
    const fallback = await first;
    expect(steps(fallback)).toBe(now);
    come(body('sheets/painted/queen.png')); await vi.waitFor(async () => expect(steps(await load('queen'))).toBe(new_));
    const quiet = await fallback!.quiet, player = new CastPlayer(fallback!.sheet);
    player.learnIdle(quiet!.sheet);
    expect(player.muse()).toBe(true);
    expect(player.sheet.clips.attack.frames).toHaveLength(now!);
    expect(player.painted()).toBeUndefined();
  });
  const falls = (art?: CastArt) => art?.sheet.clips.fall.frames.length, [fell, falls_] = [all.find(a => a.name === 'pawn')!.today, all.find(a => a.name === 'pawn')!.art].map(falls);
  it('is asked for while the match opens, before and beside all others, and one time', async () => {
    const { asked, load, early } = await fresh('?painted=1', body); const first = ['painted/rook', 'meet/rook', 'meet/props', 'film/rook', 'film/rook-scoop', 'painted/queen', 'meet/queen', 'film/queen-rose', 'painted/pawn', 'meet/pawn', 'film/pawn']; for (const name of ['rook', 'queen', 'pawn', 'queen']) early(name); expect(asked).toEqual(first);
    const king = load('king-frost'), queen = load('queen'); expect(steps(await queen)).toBe(new_); expect(falls(await load('pawn'))).toBe(falls_); await king; early('queen'); await load('meet/queen'); expect(asked).toEqual([...first, 'king-frost']);
  });
  it('is not asked for early without the switch', async () => { const { asked, early } = await fresh('', body); early('queen'); expect(asked).toEqual([]); });
  it('is for everybody or for nobody in one match: a painted blow does not meet today\'s fall because a file was slow or lost', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); let come!: (r: Response) => void;
    const slow = await fresh('?painted=1', url => url.includes('painted/pawn') ? new Promise<Response>(r => { come = r; }) : body(url)); slow.early('queen'); slow.early('pawn');
    const both = [slow.load('queen'), slow.load('pawn')]; await vi.advanceTimersByTimeAsync(PAINTED_MS + 1); expect([steps(await both[0]), falls(await both[1])]).toEqual([now, fell]);
    come(body('sheets/painted/pawn.png')); await vi.waitFor(async () => expect([steps(await slow.load('queen')), falls(await slow.load('pawn'))]).toEqual([new_, falls_])); // the next match
    const lost = await fresh('?painted=1', url => url.includes('painted/pawn') ? new Response('', { status: 404 }) : body(url)); lost.early('queen'); lost.early('pawn');
    expect([steps(await lost.load('queen')), falls(await lost.load('pawn'))]).toEqual([now, fell]);
  });
});

describe('the tool', () => {
  it('writes the same movement again, and refuses a jump, a lost contact and a wrong way', async () => {
    // @ts-expect-error a tool without types
    const { paintMovements, unpack } = await import('../../../../tools/cast-sheets.mjs'), today = unpack(Buffer.from(file('queen'))), art = all.find(a => a.name === 'queen')!.art, { sheet } = art;
    const drawing = (cell: number, army: 'white' | 'black') => { const [x, y, w, h] = sheet.cells[cell], out = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { const n = art.numbers[(y + Math.floor(i / w)) * art.width + x + i % w]; if (n) { out.set(Buffer.from(sheet.colours[army][n].slice(1), 'hex'), i * 4); out[i * 4 + 3] = 255; } } return { data: out, w, h }; };
    let at = 0; const drawings = sheet.clips.attack.frames.map(([cell, x, y, ms]: readonly number[]) => { const [, , , h, pivot, below = 0] = sheet.cells[cell], d = { file: String(cell), at, x, y, foot: [pivot, h - below] }; at += ms; return d; });
    const movement = { figure: 'queen', act: 'attack', contact: sheet.marks.attack!.contact![0], end: at, drawings, draw: async (army: 'white' | 'black', cell: string) => drawing(Number(cell), army) };
    const made = await paintMovements(today, [movement]);
    expect(made.data.clips.attack.painted).toBe(true); expect(made.data.clips.attack.frames.map((f: number[]) => f.slice(1, 3))).toEqual(sheet.clips.attack.frames.map(f => f.slice(1, 3)));
    const again = { sheet: made.data, numbers: made.numbers, width: made.w, height: made.h } as CastArt; for (const [i, f] of sheet.clips.attack.frames.entries()) expect(picture(again, made.data.clips.attack.frames[i][0])).toBe(picture(art, f[0]));
    await expect(paintMovements(today, [{ ...movement, drawings: drawings.slice(1).map((d, i) => i ? d : { ...d, at: 0 }) }])).rejects.toThrow('not the standing figure');
    await expect(paintMovements(today, [{ ...movement, contact: 511 }])).rejects.toThrow('on no drawing');
    expect(made.data.clips.attack.medal).toBeUndefined(); expect((await paintMovements(today, [{ ...movement, medal: 1160 }])).data.clips.attack.medal).toBe(1160); await expect(paintMovements(today, [{ ...movement, medal: 100 }])).rejects.toThrow('the medal leaves at 100');
    await expect(paintMovements(today, [{ ...movement, drawings: drawings.map(d => ({ ...d, x: d.x / 2 })) }])).rejects.toThrow('not on its square');
  }, 60_000);
});
