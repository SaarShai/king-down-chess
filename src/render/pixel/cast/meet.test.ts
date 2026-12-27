import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CastPlayer, Reel, type CastSheet } from './clips';
import { castArt } from './load';
import { Actor, DOWN_MS, STEP_MS, flying, kindOf, meeting, type Clips, type Encounter, type Meetings, type Place } from './meet';
import table from './meetings.json';

const data = table as unknown as Meetings;
const NAMES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'guard', 'archer', 'maester', 'ogre', 'beast', 'paladin', 'king-shadow', 'king-frost', 'king-flame', 'king-stratus', 'king-mud', 'king-spirit'];
const sheets = new Map<string, CastSheet>(), read = async (name: string) => (await castArt(new Uint8Array(readFileSync(new URL(`./sheets/${name}.png`, import.meta.url))))).sheet;
for (const name of NAMES) { sheets.set(name, await read(name)); sheets.set(`meet/${name}`, await read(`meet/${name}`)); }
const reels = new Map<string, ReturnType<Clips>>();
const clipsOf = (name: string): Clips => clip => {
  const key = `${name} ${clip}`; if (reels.has(key)) return reels.get(key);
  const own = sheets.get(`meet/${name}`)!.clips[clip], made = own ?? sheets.get(name)!.clips[clip], found = made && { reel: new Reel(made), meet: !!own };
  reels.set(key, found); return found;
};
const looks = (name: string) => sheets.get(name)!.mirror ? -1 : 1;
/** Every pair that can happen, each way, by its rule and by its story. */
function* bouts(): Generator<Encounter & { title: string }> {
  for (const attacker of NAMES) for (const victim of NAMES) {
    const pair = data.pairs[`${kindOf(attacker)} ${kindOf(victim)}`]; if (!pair || pair.kind === 'mate' || victim.startsWith('king-')) continue;
    for (const place of ['right', 'above', 'below'] as Place[]) for (const side of [1, -1]) for (const story of [undefined, pair.stories?.[0]]) {
      if (story === undefined && pair.stories && place !== 'right' && side < 0) continue;
      yield { attacker, victim, place, side, story, push: pair.kind === 'push', home: pair.blow === 'shot', clips: clipsOf(victim), looks: looks(victim), after: 700, title: `${attacker} ${victim} ${place} ${side} ${story ? 'story' : 'rule'}` };
    }
  }
}

it('takes every captured figure away in time, by the rule and by the story', () => {
  let n = 0;
  for (const e of bouts()) {
    const script = meeting(data, e)!; expect(script, e.title).toBeDefined(); n++;
    if (e.push) continue;
    const actor = new Actor(e.clips, script.v, e.looks);
    expect(script.gone, e.title).toBeLessThanOrEqual(DOWN_MS); expect(actor.at(DOWN_MS).gone, e.title).toBe(1);
    expect(actor.at(200).gone, e.title).toBe(0);
  }
  expect(n).toBeGreaterThan(400);
});
it('never lets the one who is hit jump: from picture to picture he moves a little', () => {
  for (const e of bouts()) {
    const script = meeting(data, e)!, actor = new Actor(e.clips, script.v, e.looks);
    // The Maester who changes places comes out on another square: there he is not seen.
    let was = actor.at(-460);
    for (let t = -444; t < Math.min(script.end, DOWN_MS); t += 16) {
      const now = actor.at(t);
      if (now.gone < 1 && was.gone < 1 && was.face === now.face) expect(Math.abs(now.x - was.x), `${e.title} at ${t}`).toBeLessThan(28);
      was = now;
    }
  }
});
it('turns a blow to the left into the mirror of one to the right', () => {
  for (const [attacker, victim] of [['rook', 'knight'], ['queen', 'queen'], ['king-flame', 'pawn'], ['pawn', 'queen']] as const) {
    const make = (side: number) => meeting(data, { attacker, victim, place: 'right', side, story: data.pairs[`${kindOf(attacker)} ${victim}`].stories?.[0], clips: clipsOf(victim), looks: side })!;
    const [right, left] = [make(1), make(-1)].map((s, i) => [new Actor(clipsOf(victim), s.v, i ? -1 : 1), s] as const);
    for (const t of [40, 160, 300, 480]) { const a = right[0].at(t), b = left[0].at(t); expect(b.x).toBeCloseTo(-a.x, 6); expect(b.cell).toBe(a.cell); expect(b.face).toBe(-a.face!); }
  }
});
it('hits at the contact, and later only where the story says so', () => {
  for (const e of bouts()) { const s = meeting(data, e)!; expect(s.hit, e.title).toBe(e.story?.id === 'knight maester' ? 376 : 0); expect(s.silent, e.title).toBe(e.story?.id === 'beast paladin'); }
});
it('pushes a figure one whole square on his feet, and he stays', () => {
  for (const victim of ['pawn', 'guard', 'beast', 'archer']) {
    const s = meeting(data, { attacker: 'ogre', victim, push: true, friend: victim === 'pawn', place: 'right', side: -1, clips: clipsOf(victim), looks: looks(victim) })!, actor = new Actor(clipsOf(victim), s.v, looks(victim));
    const bent = actor.at(-1).slid;
    expect(s.gone).toBeUndefined(); expect(actor.at(s.slide!).slid - bent).toBeCloseTo(-76, 6); expect(actor.at(s.slide!).gone).toBe(0);
    expect(s.v.some(b => b.do === 'flash')).toBe(victim !== 'pawn'); // a friend gets no white
  }
});
it('gives a chain only the blow: no look before it and no ending', () => {
  const s = meeting(data, { attacker: 'beast', victim: 'pawn', place: 'right', side: 1, chain: true, clips: clipsOf('pawn'), looks: 1 })!;
  expect(s.a).toEqual([]); expect(s.v.every(b => b.at >= -40)).toBe(true);
});
it('throws a hat only where the blow is heavy, and lets it bounce and lie', () => {
  const make = (attacker: string, victim: string) => meeting(data, { attacker, victim, place: 'right', side: 1, clips: clipsOf(victim), looks: looks(victim) })!.things.map(t => t.name);
  expect(make('rook', 'bishop')).toEqual(['bishop-hat']); expect(make('knight', 'bishop')).toEqual([]); expect(make('rook', 'pawn')).toEqual([]); expect(make('ogre', 'archer')).toEqual(['bow']);
  const { things: [hat] } = meeting(data, { attacker: 'rook', victim: 'rook', place: 'right', side: 1, clips: clipsOf('rook'), looks: 1 })!;
  const heights = Array.from({ length: 50 }, (_, i) => flying(hat, data.things[hat.name], hat.at + i * 20)?.y ?? NaN).filter(Number.isFinite);
  expect(Math.max(...heights)).toBeGreaterThan(60); expect(Math.min(...heights)).toBeGreaterThanOrEqual(3); expect(heights.at(-1)).toBe(3);
  expect(flying(hat, data.things[hat.name], 1100)).toBeUndefined();
});
it('never shows a hat twice: who loses it in the air has none on his head', () => {
  for (const e of bouts()) { const s = meeting(data, e)!; if (s.things.some(t => t.name === `${e.victim}-hat`)) for (const b of s.v) if (b.do === 'clip' && b.at >= 0 && /^(?:hit|fall)/.test(b.clip!)) expect(b.clip, e.title).toMatch(/-bare$/); }
});
it('every clip that a meeting asks for is in a sheet', () => {
  for (const e of bouts()) { const s = meeting(data, e)!; for (const [who, beats] of [[e.attacker, s.a], [e.victim, s.v]] as const) for (const b of beats) if (b.do === 'clip') expect(clipsOf(who)(b.clip!), `${e.title}: ${who} ${b.clip}`).toBeDefined(); }
});

it('lets the winner wait beside the one he hit, and brings him to the square in time', () => {
  for (const name of NAMES.filter(n => n !== 'archer')) {
    const player = new CastPlayer(sheets.get(name)!), step = 170, follow = STEP_MS + step;
    if (!player.strike(300, follow, 0, false, false, STEP_MS)) { expect(name).toBe('nobody'); continue; }
    player.update(300); player.contact();
    let on = 0; for (let t = 0; t < follow; t += 10) { on = player.pose()!.on; if (t < STEP_MS - 95) expect(on, `${name} at ${t}`).toBe(0); player.update(10); }
    expect(player.pose()!.on, name).toBeGreaterThan(.95);
    player.settle(120); expect(player.busy, name).toBe(true);
  }
});
