// The painted falls, walks and quiet moments: each one plays as the painter drew it, with its own times and on its own spot.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CastPlayer, Reel, type PaintedMarks } from './clips';
import { castArt, castWhole } from './load';
import { walkOf } from '../walk-takes';
import { P, O, G, B, A, N, M, S, L, R, Q } from '../../../rules/engine';
import { Actor, meeting, type Clips, type Encounter, type Meetings } from './meet';
import table from './meetings.json';

const FOLDER = new URL('./sheets/', import.meta.url), file = (name: string) => new Uint8Array(readFileSync(new URL(`${name}.png`, FOLDER)));
const names = readdirSync(new URL('painted/', FOLDER)).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const sheets = new Map(await Promise.all(names.map(async name => [name, (await castArt(file(`painted/${name}`))).sheet] as const)));
const FRAME = 1000 / 60, SQUARE = 76;
const marksOf = (name: string, clip: string) => (sheets.get(name)!.marks as Record<string, PaintedMarks | undefined>)[clip] ?? {};
const acts = (test: (marks: PaintedMarks, clip: string) => boolean) => [...sheets].flatMap(([name, sheet]) => Object.keys(sheet.clips).filter(clip => sheet.clips[clip].painted && test(marksOf(name, clip), clip)).map(clip => ({ name, clip })));
const run = (player: CastPlayer, ms: number, look: (at: number) => void = () => {}) => { for (let t = FRAME; t <= ms; t += FRAME) { player.update(FRAME); look(t); } };

const falls = acts(m => m.fade !== undefined), walks = acts(m => !!m.squares && !m.run), quiet = acts((_m, clip) => /^idle/.test(clip));
it('are all here', () => {
  expect(falls.map(f => f.name)).toEqual(expect.arrayContaining(['archer', 'beast', 'bishop', 'guard', 'knight', 'maester', 'ogre', 'paladin', 'rook']));
  for (const name of ['queen', 'knight', 'beast', 'maester', 'ogre', 'rook', 'bishop', 'paladin', 'guard', 'archer']) expect(walks.filter(w => w.name === name).map(w => marksOf(name, w.clip).squares).sort(), name).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(walks.filter(w => w.name === 'pawn').map(w => marksOf('pawn', w.clip).squares).sort()).toEqual([1, 2, 4]);
  expect(quiet.map(q => `${q.name} ${q.clip}`)).toEqual(expect.arrayContaining(['queen idle', 'rook idle', 'pawn idle', 'guard idle', 'bishop idle', 'maester idle', 'ogre idle', 'paladin idle', 'archer idle', 'archer idle-2']));
});
it('come from sheets whose words are packed small', async () => {
  for (const name of names) { const bytes = file(`painted/${name}`); expect(Buffer.from(bytes).includes('zTXt'), name).toBe(true); expect(castWhole(await castArt(bytes)), name).toBe(true); }
  await expect(castArt(file('painted/ogre').slice(0, 5000))).rejects.toThrow();
});

describe.each(falls)('the painted fall of the $name', ({ name }) => {
  const sheet = sheets.get(name)!, marks = marksOf(name, 'fall'), reel = new Reel(sheet.clips.fall, marks);
  it.each([1, 1.8])('shows every drawing at its own time and adds no light and no break (pace %s)', pace => {
    const player = new CastPlayer(sheet); expect(player.lit).toBe(true); expect(player.fall(pace)).toBe(true); let last = 0;
    expect(player.pose()).toMatchObject({ cell: reel.cell(0), white: false, gone: 0 });
    run(player, 1200, t => { if (!player.falling) return; last = t; const [, x, y] = sheet.clips.fall.frames[reel.index(t)]; expect(player.pose()).toMatchObject({ cell: reel.cell(t), x, y, white: false, gone: 0, wide: reel.wide(t), stone: reel.stone(t) }); });
    expect(last).toBeGreaterThan(reel.ms - 2 * FRAME); expect(last).toBeLessThanOrEqual(reel.ms); expect(player.busy).toBe(false);
  });
  it('is over sooner when somebody opens his square', () => { const player = new CastPlayer(sheet); player.fall(); run(player, 300); player.hasten(200); run(player, 200 + FRAME); expect(player.falling).toBe(false); });
  it('goes the way of the blow', () => { expect(new CastPlayer(sheet).push('fall')).toBe(['archer', 'maester'].includes(name) ? -1 : 1); });
  it.each([['right', 1], ['right', -1], ['above', 1], ['below', -1]] as const)('is the whole story of a capture (%s, side %i): no wait, no white, gone with the last dot', (place, side) => {
    const own: Clips = clip => sheet.clips[clip] && { reel: new Reel(sheet.clips[clip], marksOf(name, clip)), meet: false };
    for (const looks of [1, -1]) {
      const e: Encounter = { attacker: name === 'guard' ? 'king-flame' : 'rook', victim: name, place, side, clips: own, looks, after: 700 }, script = meeting(table as unknown as Meetings, e)!, actor = new Actor(own, script.v, looks);
      expect(script.v.some(b => b.do === 'flash')).toBe(false); expect(script.gone! - reel.ms).toBeCloseTo(1, 6);
      // Struck from behind he looks the way of the blow, else towards the one who strikes him.
      for (let t = 0; t < reel.ms - 1; t += FRAME) { const act = actor.at(t); expect(act).toMatchObject({ cell: reel.cell(t), white: false, gone: 0, face: marks.back ? side : -side }); expect(act.wide).toBe(reel.wide(t)); expect(act.stone).toBe(reel.stone(t)); }
      expect(actor.at(reel.ms + 1).gone).toBe(1);
    }
  });
});
it('moves the stone under the Ogre only', () => { expect(falls.filter(f => marksOf(f.name, 'fall').tile).map(f => f.name)).toEqual(['ogre']); const { tile } = marksOf('ogre', 'fall'), reel = new Reel(sheets.get('ogre')!.clips.fall, marksOf('ogre', 'fall')); expect(tile!.some(([, up]) => up !== 0)).toBe(true); expect(reel.stone(reel.ms)).toBe(0); });
it('leaves today\'s fall to the stories that were written for it, with its own light and its own end', () => {
  const { pairs } = table as unknown as Meetings, told = Object.entries(pairs).flatMap(([pair, p]) => (p.stories ?? []).filter(s => s.beats.some(b => b.clip === 'fall')).map(story => ({ pair, story }))); let n = 0;
  for (const { pair, story } of told) { const [attacker, victim] = pair.split(' '), clipsFor = (name: string): Clips => clip => sheets.get(name)?.clips[clip] && { reel: new Reel(sheets.get(name)!.clips[clip], marksOf(name, clip)), meet: false };
    const script = meeting(table as unknown as Meetings, { attacker: attacker === 'king' ? 'king-flame' : attacker, victim, place: 'right', side: 1, story, clips: clipsFor(victim), own: clipsFor(attacker), looks: 1, after: 700 })!;
    for (const [who, list] of [[victim, script.v], [attacker, script.a]] as const) for (const b of list) if (b.clip === 'fall') { if (!story.rule || who === attacker) expect(marksOf(who, 'fall').fade, pair).toBeUndefined(); } else if (b.clip === 'leave') n++; }
  expect(n).toBeGreaterThanOrEqual(5); // Bishop by Bishop, Archer by Archer, Maester by Knight, Paladin by Beast, Guard by King; and the Paladin who goes after a Rook
});
it('gives a Paladin who gives himself up his fall without a blow', () => {
  const sheet = sheets.get('paladin')!, player = new CastPlayer(sheet), reel = new Reel(sheet.clips.leave); player.fall(1, 700); expect(player.pose()).toMatchObject({ cell: reel.cell(0), white: false }); run(player, 690); expect(player.falling).toBe(true); run(player, 60); expect(player.falling).toBe(false);
});

it('matches the selected step recordings to the footfalls on the shipped sheets', () => {
  for (const code of [P, O, G, B, A, N, M, S, L, R, Q]) {
    const walk = walkOf(code)!;
    for (const [i, count] of walk.plants.entries()) {
      if (!count) continue;
      const action = walks.find(({ name, clip }) => name === walk.name && marksOf(name, clip).squares === i + 1 && !marksOf(name, clip).run);
      expect(action, walk.name + ' at ' + (i + 1)).toBeDefined();
      expect(marksOf(walk.name, action!.clip).plant).toHaveLength(count);
    }
  }
});
describe.each(walks)('the painted walk $clip of the $name', ({ name, clip }) => {
  const sheet = sheets.get(name)!, marks = marksOf(name, clip), reel = new Reel(sheet.clips[clip], marks), squares = marks.squares!, arrive = marks.arrive!;
  /** Where his foot is, in dots of the painter, from his first square. */
  const place = (along: number, x: number) => along * reel.far + x * 72 / SQUARE;
  /** A painter can take the first sole back by one dot. */ const back = 1.01 / reel.far;
  it('goes with its own times to the square, dot for dot, and settles there', () => {
    const player = new CastPlayer(sheet), seen = new Set<number>(); let was = 0, soles = 0; expect(player.paces(squares)).toBe(arrive); expect(reel.far).toBe(72 * squares);
    for (let t = 0; t < arrive; t += FRAME) {
      const along = player.walk(t / arrive, squares, arrive, true, false)!, pose = player.pose()!, i = reel.index(t); if (player.stepped) soles++;
      seen.add(i); expect(pose.cell).toBe(reel.clip.frames[i][0]); expect(place(along, pose.x)).toBeCloseTo(reel.clip.frames[i][1], 6); expect(pose.y).toBe(reel.clip.frames[i][2]); expect(pose.wide).toBe(reel.wide(t));
      expect(along).toBeGreaterThanOrEqual(was - back); expect(along).toBeLessThanOrEqual(1); was = along; expect(player.landing).toBe(true);
    }
    expect(player.walk(1, squares, arrive, true, false)).toBe(1); if (player.stepped) soles++; expect(player.walking).toBe(false); expect(player.busy).toBe(true);
    let end = 0; run(player, 400, t => { if (player.stepped) soles++; if (!player.busy) return; end = t; const pose = player.pose()!, i = reel.index(arrive + t); seen.add(i); expect(pose.cell).toBe(reel.clip.frames[i][0]); expect(place(1, pose.x)).toBeCloseTo(reel.clip.frames[i][1], 6); });
    expect(arrive + end).toBeGreaterThan(reel.ms - 2 * FRAME); expect(player.pose()).toMatchObject({ cell: sheet.rest, x: 0, y: 0 });
    expect(soles).toBeLessThanOrEqual(marks.plant!.length); expect(soles).toBeGreaterThanOrEqual(marks.plant!.length * .9); // two soles in one picture are one sound
    expect(reel.clip.frames.length - seen.size).toBeLessThanOrEqual(Math.ceil(reel.clip.frames.length * .4)); // a screen of 60 pictures a second cannot show drawings of 11 ms each
  });
  it('stands on the square at the end and puts a sole down there', () => { expect(marks.plant!.some(ms => ms >= arrive - 40 && ms <= arrive + 90)).toBe(true); });
  it('goes straight up and down the board without a shift to the side, and is there in time', () => {
    const player = new CastPlayer(sheet); let was = 0, soles = 0;
    for (let t = 0; t <= arrive; t += 4) { const along = player.walk(Math.min(1, t / arrive), squares, arrive, true, true, true)!; expect(player.pose()!.x).toBe(0); expect(along).toBeGreaterThanOrEqual(was - back); was = along; if (player.stepped) soles++; }
    expect(player.walk(1, squares, arrive, true, false, true)).toBe(1); if (player.stepped) soles++; run(player, 400, () => { expect(player.pose()!.x).toBe(0); if (player.stepped) soles++; }); expect(soles).toBe(marks.plant!.length); expect(player.busy).toBe(false);
  });
  it('is quicker at the fast pace, with the same drawings, and settles quicker too', () => {
    const player = new CastPlayer(sheet), ms = arrive * .55; for (let t = 0; t < ms; t += FRAME) { player.walk(t / ms, squares, ms, true, false); expect(player.pose()!.cell).toBe(reel.cell(t / .55)); }
    player.walk(1, squares, ms, true, false); let end = 0; run(player, 400, t => { if (player.busy) end = t; }); expect(end).toBeLessThanOrEqual((reel.ms - arrive) * .56);
  });
  it('is cut by the player at any moment: he stands on his square', () => {
    for (const u of [.3, .8, 1]) { const player = new CastPlayer(sheet); player.walk(u, squares, arrive, true, false); player.cancel(); expect(player.busy).toBe(false); expect(player.pose()).toMatchObject({ cell: sheet.rest, x: 0, y: 0 }); }
    const player = new CastPlayer(sheet); player.walk(1, squares, arrive, true, false); expect(player.walk(0, squares, arrive, true, false)).toBeLessThan(.2); expect(player.walking).toBe(true); // the next move does not wait for the settling
  });
});
it('leaves the walk of today to a length that nobody painted', () => {
  const pawn = new CastPlayer(sheets.get('pawn')!); expect(pawn.paces(3)).toBeUndefined(); expect(pawn.walk(.5, 3, 400, true, false)).toBeGreaterThan(0);
  expect(new CastPlayer(sheets.get('rook')!).walk(.5, 2, 0, true, false)).toBeUndefined(); // no movement at all: the board puts him there
});

it('turns the Archer to her way and back, only when she goes against the way she looks at rest', () => {
  const sheet = sheets.get('archer')!, own = walks.filter(w => marksOf(w.name, w.clip).turns); expect(own.map(w => w.name)).toEqual(Array(7).fill('archer'));
  for (const { clip } of own) {
    const marks = marksOf('archer', clip), { arrive = 0, squares = 0, turns = [0, 0] } = marks, reel = new Reel(sheet.clips[clip], marks), { frames } = sheet.clips[clip], player = new CastPlayer(sheet);
    // Her first and her last drawing are the standing figure turned round: the same size, the foot counted from the other side.
    const [first, last] = [frames[0], frames.at(-1)!].map(f => sheet.cells[f[0]]), rest = sheet.cells[sheet.rest]; expect(frames[0][0]).not.toBe(sheet.rest); expect(first).toEqual(last); expect([first[2], first[3], first[4]]).toEqual([rest[2], rest[3], rest[2] - rest[4]]);
    for (let t = 0; t < arrive; t += FRAME) { player.walk(t / arrive, squares, arrive, true, false); expect(!!player.pose()!.turning).toBe(t + .01 < turns[0]); expect(player.returns).toBe(false); }
    player.walk(1, squares, arrive, true, false); expect(player.returns).toBe(true); run(player, 400, t => { if (player.busy) expect(!!player.pose()!.turning).toBe(arrive + t + .01 >= turns[1]); }); expect(player.returns).toBe(false); expect(reel.ms).toBeGreaterThan(turns[1]);
  }
  const queen = new CastPlayer(sheets.get('queen')!); queen.walk(1, 1, 300, true, false); expect(queen.returns).toBe(false); expect(queen.pose()!.turning).toBeUndefined();
});
it('has two quiet moments for the Archer, one after the other', () => {
  const sheet = sheets.get('archer')!; for (const [turn, clip] of [[0, 'idle'], [1, 'idle-2'], [2, 'idle'], [3, 'idle-2']] as const) { const player = new CastPlayer(sheet); player.muse(turn); run(player, 899); expect(player.pose()!.cell).toBe(new Reel(sheet.clips[clip]).cell(53 * FRAME)); }
});
it('keeps the hat of the Rook one: his story throws it and keeps the fall without it, and with the Paladin his painted fall ends by itself', async () => {
  const { pairs } = table as unknown as Meetings, sheet = sheets.get('rook')!, meet = (await castArt(file('meet/rook'))).sheet; expect(meet.clips['fall-bare']).toBeDefined();
  const clips: Clips = clip => meet.clips[clip] ? { reel: new Reel(meet.clips[clip]), meet: true } : sheet.clips[clip] && { reel: new Reel(sheet.clips[clip], marksOf('rook', clip)), meet: false };
  const play = (attacker: string) => meeting(table as unknown as Meetings, { attacker, victim: 'rook', place: 'right', side: 1, story: pairs[`${attacker} rook`].stories![0], clips, looks: 1, after: 700 })!;
  const hat = play('rook'); expect(hat.things.map(t => t.name)).toEqual(['rook-hat']); expect(hat.v.some(b => b.clip === 'fall-bare')).toBe(true); expect(hat.v.some(b => b.clip === 'fall')).toBe(false);
  const paladin = play('paladin'), ends = paladin.v.filter(b => b.do === 'gone'); expect(paladin.v.some(b => b.clip === 'fall')).toBe(true); expect(ends).toHaveLength(1); expect(ends[0].at).toBeCloseTo(new Reel(sheet.clips.fall).ms, 6); expect(paladin.a.some(b => b.do === 'gone')).toBe(true);
});

describe.each(quiet)('the quiet moment $clip of the $name', ({ name, clip }) => {
  const turn = clip === 'idle' ? 0 : 1;
  const sheet = sheets.get(name)!, reel = new Reel(sheet.clips[clip], marksOf(name, clip));
  it('sleeps through held drawings and keeps the painted duration without footsteps', () => {
    const player = new CastPlayer(sheet);
    expect(player.muse(turn)).toBe(true);
    let elapsed = 0;
    const seen: number[] = [];
    while (player.musing && elapsed < reel.ms + 1) {
      const wait = player.museWait;
      expect(wait).toBeGreaterThan(0);
      seen.push(player.pose()!.cell);
      player.update(wait);
      elapsed += wait;
      expect(player.contacts).toBe(0);
    }
    const cells = sheet.clips[clip].frames.map(f => f[0]);
    expect(seen).toEqual(cells.filter((c, i) => c !== cells[i - 1]));
    expect(elapsed).toBeCloseTo(Math.ceil(reel.ms), 0);
    expect(player.musing).toBe(false);
  });
  it('plays one time, as it was painted, and he stands again', () => {
    const player = new CastPlayer(sheet); expect(player.muse(turn)).toBe(true); expect(player.musing).toBe(true); let end = 0;
    run(player, reel.ms + 100, t => { if (!player.busy) return; end = t; const [cell, x, y] = sheet.clips[clip].frames[reel.index(t)]; expect(player.pose()).toMatchObject({ cell, x, y }); });
    expect(end).toBeGreaterThan(reel.ms - 2 * FRAME); expect(player.musing).toBe(false); expect(player.pose()).toMatchObject({ cell: sheet.rest, x: 0, y: 0 });
  });
  it('ends at once for a finger, for a move, for a blow and when movement goes off', () => {
    const begin = () => { const p = new CastPlayer(sheet); p.muse(turn); run(p, 500); return p; };
    const woken = begin(); expect(woken.wakes()).toBe(true); expect(woken.pose()!.cell).toBe(sheet.rest); expect(woken.wakes()).toBe(false);
    const picked = begin(); picked.ready(true); expect(picked.musing).toBe(false); expect(picked.muse()).toBe(false);
    const off = begin(); expect(off.rest()).toBe(true); expect(off.pose()!.cell).toBe(sheet.rest);
    const cut = begin(); cut.cancel(); expect(cut.busy).toBe(false);
    const taken = begin(); if (taken.fall()) expect(taken.falling).toBe(true);
    const goes = begin(); if (goes.walk(.5, 1, 300, true, false) !== undefined) expect(goes.walking).toBe(true);
  });
  it('does not begin while he does something else', () => { const player = new CastPlayer(sheet); player.hit(); expect(player.busy ? player.muse() : false).toBe(false); });
});
