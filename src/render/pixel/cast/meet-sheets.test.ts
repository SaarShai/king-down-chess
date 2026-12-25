import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { castArt, castNames, castWhole, loadCast } from './load';
import meetings from './meetings.json';

const read = (name: string) => castArt(new Uint8Array(readFileSync(new URL(`./sheets/${name}.png`, import.meta.url))));
const names = castNames(), base = (name: string) => name.startsWith('king') ? 'king' : name;
interface Beat { who?: string; do: string; clip?: string; name?: string }
interface Pair { kind: string; weight: string; prop?: string; propBy?: string; blow: string; blowByKing?: Record<string, string>; propByKing?: Record<string, string>; stories?: { beats: Beat[]; friend?: Beat[] }[] }
const pairs = Object.entries(meetings.pairs as unknown as Record<string, Pair>).map(([key, pair]) => { const [attacker, victim] = key.split(' '); return { attacker, victim, pair }; });
const figures = meetings.figures as Record<string, { brace: { clip?: string }; after?: { clip: string } }>;
/** Blows that throw his thing far away. The others leave it to his own fall. */
const lost = (pair: Pair) => pair.propBy === 'thrown' || Object.values(pair.propByKing ?? {}).includes('thrown');

it('has the 17 figures, and the meetings are not among them', () => { expect(names).toHaveLength(17); expect(names.filter(n => n.includes('/'))).toEqual([]); });

describe.each(names)('the meetings of %s', name => {
  it('are whole, and look and stand as his own sheet does', async () => {
    const art = await read(`meet/${name}`), { sheet } = await read(name), { sheet: more } = art;
    expect(castWhole(art)).toBe(true); expect(more.mirror).toBe(false); expect(art.width).toBeLessThanOrEqual(1024);
    for (const clip of ['see', 'nod', 'bow']) expect(more.clips[clip], clip).toBeDefined();
    // The two sheets never hold one movement twice.
    expect(Object.keys(more.clips).filter(clip => clip in sheet.clips)).toEqual([]);
    const [, , w, , pivot] = sheet.cells[sheet.rest], [, , nw, , np] = more.cells[more.clips.nod.frames[0][0]];
    expect(Math.abs(np - pivot)).toBeLessThanOrEqual(1); expect(Math.abs(nw - w)).toBeLessThanOrEqual(2);
  });
  it('have every movement that a rule or a story asks for', async () => {
    const mine = new Set([...Object.keys((await read(name)).sheet.clips), ...Object.keys((await read(`meet/${name}`)).sheet.clips)]), me = base(name);
    const wanted = new Set(['see', 'hit', 'nod', 'bow', 'stand', 'fall']);
    for (const clip of [figures[me].brace.clip, figures[me].after?.clip]) if (clip) wanted.add(clip);
    for (const { attacker, victim, pair } of pairs) {
      if (pair.kind === 'mate' && victim === me) wanted.add('lose');
      if (victim === me && pair.prop && lost(pair)) { wanted.add('fall-bare'); wanted.add('hit-bare'); }
      for (const { beats, friend = [] } of pair.stories ?? []) {
        for (const beat of beats) if (beat.clip && (beat.who === 'a' ? attacker : victim) === me) wanted.add(beat.clip);
        if (me === 'king') for (const beat of friend) if (beat.clip) wanted.add(beat.clip);
      }
    }
    expect([...wanted].filter(clip => !mine.has(clip))).toEqual([]);
  });
});

it('has eleven things in twelve turns, and every thing that somebody loses', async () => {
  const art = await read('meet/props'), { clips } = art.sheet;
  expect(castWhole(art)).toBe(true);
  expect(Object.keys(clips)).toHaveLength(11); expect(Object.keys(clips).sort()).toEqual(Object.keys(meetings.things).sort());
  for (const [name, { frames }] of Object.entries(clips)) expect(frames.length, name).toBe(12);
  for (const { victim, pair } of pairs) {
    if (pair.prop && lost(pair)) expect(clips[pair.prop === 'hat' ? `${victim}-hat` : pair.prop], victim).toBeDefined();
    for (const { beats } of pair.stories ?? []) for (const beat of beats) if (beat.do === 'thing') expect(clips[beat.name!], beat.name).toBeDefined();
  }
});

it('has a cell of the grammar for every blow, place and weight', () => {
  const grammar = meetings.grammar as Record<string, Record<string, Record<string, unknown>>>;
  for (const { pair } of pairs) for (const blow of [pair.blow, ...Object.values(pair.blowByKing ?? {})]) for (const place of ['right', 'left', 'above', 'below']) expect(grammar[blow][place][pair.weight]).toBeDefined();
});

it('comes through the same queue as the other sheets', async () => {
  const asked: string[] = [], fetched = globalThis.fetch;
  globalThis.fetch = (async (url: string) => { asked.push(url); return new Response(readFileSync(new URL('./sheets/meet/guard.png', import.meta.url))); }) as typeof fetch;
  try { expect((await loadCast('meet/guard'))?.sheet.clips.see).toBeDefined(); expect(await loadCast('meet/nobody')).toBeUndefined(); } finally { globalThis.fetch = fetched; }
  expect(asked).toHaveLength(1); expect(asked[0]).toContain('sheets/meet/guard.png'); // a file, also for the smallest one
});
