/**
 * The HOOK x POWER causal store (causal-setups-hp.ts): the rebuild from the constructors equals
 * `causal-store-hp.json`, every row is covered by `causalVerdict` for exactly its pair with the real
 * hook switch and no switch limit, and covered, claimed empty and unknown partition the 204 pairs.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { realHookOff, type HookOffProvider } from './causal';
import { CARRIER_TEMPLATES, PLAN, WITNESS_PAIRS, buildStore, checkRow, familyPairs, slice, storeText, type Store } from './causal-setups-hp';
import type { Api } from './types';

const STORE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), 'causal-store-hp.json');

let api: Api;
let hookOff: HookOffProvider;
let store: Store;
let rebuildMs = 0;
beforeAll(async () => {
  api = (await loadEngine()).api;
  hookOff = await realHookOff();
  const t = performance.now();
  store = buildStore(api, hookOff);
  rebuildMs = performance.now() - t;
}, 120_000);

describe('HOOK x POWER causal store', () => {
  it('rebuilds byte for byte from the constructors, in under 10 s', () => {
    expect(storeText(store)).toBe(readFileSync(STORE_FILE, 'utf8'));
    expect(rebuildMs).toBeLessThan(10_000);
    console.log(`causal-store-hp: ${store.rows.length} rows rebuilt and verified in ${(rebuildMs / 1000).toFixed(2)} s`);
  });

  it('holds one row per covered pair: the 202-set witnesses plus the plan', () => {
    const pairs = store.rows.map(r => r.pair);
    expect(pairs).toEqual([...pairs].sort());
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(pairs).toEqual([...WITNESS_PAIRS, ...Object.keys(PLAN)].sort());
    expect(store.rows.filter(r => r.source === 'witness').map(r => r.pair)).toEqual([...WITNESS_PAIRS].sort());
  });

  it('re-verifies every stored row from the file with causalVerdict', () => {
    const file = JSON.parse(readFileSync(STORE_FILE, 'utf8')) as Store;
    expect(file.family).toBe('HxP');
    for (const r of file.rows) {
      const c = checkRow(api, r.pair, r.scenario, hookOff);
      expect(c.ok, `${r.pair}: ${c.ok ? '' : c.why}`).toBe(true);
      if (!c.ok) continue;
      const win = c.v.hits.find(h => h.counts)!;
      expect([win.class, win.direction], r.pair).toEqual([r.class, r.direction]);
      expect(r.scenario.prefix.length).toBeLessThanOrEqual(6);
      expect(c.v.seeded).toBe(false);
    }
  });

  it('partitions the 204 pairs into covered, claimed empty and unknown', () => {
    const s = slice(api);
    expect(familyPairs(api)).toHaveLength(204);
    const n = s.covered.length + s.claimedEmpty.reduce((k, g) => k + g.pairs.length, 0) + s.unknown.length;
    expect(n).toBe(204);
    expect(s.covered).toEqual(store.rows.map(r => r.pair));
  });

  it('names the carrier rows (an always-on power that only keeps the king legal)', () => {
    const carriers = store.rows.filter(r => CARRIER_TEMPLATES.includes(r.source));
    expect(carriers.length).toBeGreaterThan(0);
    for (const r of carriers) expect(['co-move', 'intercept']).toContain(r.class);
  });
});
