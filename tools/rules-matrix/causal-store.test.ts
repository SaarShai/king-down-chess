/**
 * The causal store module (causal-store.ts): one loader for the three family stores, the replay with
 * `causalVerdict` (real hook switches and switch limits), the clean line digests in
 * `causal-digests.json`, the 14.1 result line, and `causalCatches` on a clean and a mutated engine.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { FAULTS } from './faults';
import { realHookOff, type HookOffProvider } from './causal';
import {
  CAUSAL_BASE, CAUSAL_DIGESTS_FILE, FAMILY_SIZE, causalCatches, causalCount, causalDigests, causalSubCounts, digestText, loadCausalStores, provenEmptyPairs, readClaims, replayCausal, resultLine,
  type CausalFamily, type CausalRow, type ReplayedRow,
} from './causal-store';
import { pairUniverse } from './factors';
import { hookOffWorld } from './hook-off';
import type { Api } from './types';

let api: Api;
let hookOff: HookOffProvider;
let rows: CausalRow[];
let replayed: ReplayedRow[];
beforeAll(async () => {
  api = (await loadEngine()).api;
  hookOff = await realHookOff();
  rows = loadCausalStores();
  replayed = replayCausal(api, hookOff, rows);
}, 120_000);

const FAMS = Object.keys(FAMILY_SIZE) as CausalFamily[];
const universe = (): Record<CausalFamily, string[]> => Object.fromEntries(FAMS.map(f => [f, pairUniverse(api).filter(p => p.kind === f && !p.items.some(i => i.id === 'nextToKing')).map(p => p.id)])) as Record<CausalFamily, string[]>;

describe('causal stores', () => {
  it('loads the three families, one row per pair, each pair in its family', () => {
    const u = universe();
    expect(FAMS.map(f => u[f].length)).toEqual([612, 204, 432]);
    expect(FAMS.reduce((n, f) => n + u[f].length, 0)).toBe(CAUSAL_BASE);
    expect(new Set(rows.map(r => r.pair)).size).toBe(rows.length);
    for (const r of rows) expect(u[r.family], r.pair).toContain(r.pair);
  });

  it('replays every row: covered, unseeded, the stored class, direction and tags', () => {
    const bad = replayed.filter(r => !r.holds).map(r => `${r.pair}: ${r.why}`);
    expect(bad).toEqual([]);
    expect(replayed.every(r => r.verdict.covered && !r.verdict.seeded)).toBe(true);
  });

  it('the stored clean digests equal a fresh digest of every line', () => {
    expect(digestText(causalDigests(api, rows))).toBe(readFileSync(CAUSAL_DIGESTS_FILE, 'utf8'));
  }, 60_000);

  it('the clean engine is caught nowhere (digests and invariants)', () => {
    expect(causalCatches(api, rows, undefined, api)).toEqual([]);
  }, 120_000);

  it('a planted fault (ward-shot) is caught by a digest mismatch and by an invariant on a line that still plays', async () => {
    const fault = FAULTS.find(f => f.id === 'ward-shot')!;
    const bad = (await loadEngine(W, { mutations: [fault.mutation] })).api;
    const caught = causalCatches(bad, rows, undefined, api);
    expect(caught.length).toBeGreaterThan(0);
    expect(caught.some(c => c.what.includes('digest:') && !c.what.includes('line:'))).toBe(true);
    expect(caught.some(c => c.what.includes('invariants:'))).toBe(true);
  }, 120_000);

  it('a mutated engine (every maester swap removed) is caught on the rows whose line holds a swap', async () => {
    const off = (await hookOffWorld('swap'))!.api;
    const caught = causalCatches(off, rows, undefined, api);
    expect(caught.length).toBeGreaterThan(0);
    expect(caught.some(c => c.pair.startsWith('hook:swap|') || c.pair.startsWith('hook:kingSwap|'))).toBe(true);
    expect(caught.every(c => c.what.length > 0)).toBe(true);
  }, 120_000);

  it('line 1 gives the three buckets over 1,248; proven-empty holds the reviewed claim groups', () => {
    const claims = readClaims();
    const c = causalCount(universe(), rows, replayed, claims);
    expect(c.base).toBe(1248);
    expect(c.covered + c.provenEmpty + c.unknown).toBe(1248);
    expect(c.provenEmpty).toBe(306);
    expect(FAMS.reduce((k, f) => k + provenEmptyPairs(claims, f).length, 0)).toBe(306);
    expect(FAMS.reduce((k, f) => k + claims.unknown[f].length, 0)).toBe(10);
    expect(claims.provenEmpty.HxC.every(g => g.reviewer === 'independent refuter, holds' && g.argument.length > 0)).toBe(true);
    expect(c.covered).toBe(rows.length);
    expect(resultLine(c)).toMatch(/^covered \d+ \/ proven-empty 306 \/ unknown [\d,]+ over 1,248; covered \d+ \/ 1,248 \(\d+\.\d%\)$/);
    expect(Object.values(c.perClass).reduce((a, b) => a + b, 0)).toBe(c.covered);
  });

  it('the disclosed sub-counts come from the counting hits and change no bucket', () => {
    const sub = causalSubCounts(replayed);
    const union = new Set(Object.values(sub.lists).flat());
    expect(sub.without + union.size).toBe(replayed.filter(r => r.holds).length);
    expect(sub.lists['reserve-only'].length).toBe(24);
    expect(sub.lists['king-capture']).toContain('hook:noKingCapture|card:Haste');
    for (const p of ['hook:chain|card:Spawn2', 'hook:shot|card:SpawnK2', 'hook:swap|card:Spawn2']) expect(sub.lists['capture-of-created']).toContain(p);
  });

  it('every stored row whose counting hit carries via-royal belongs to a pair that holds royal (14.5 limit 3)', () => {
    const via = rows.filter(r => r.tags.includes('via-royal'));
    expect(via.length).toBeGreaterThan(0);
    expect(via.filter(r => !r.pair.startsWith('hook:royal|')).map(r => r.pair)).toEqual([]);
  });
});
