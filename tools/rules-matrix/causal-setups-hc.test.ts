/**
 * The HOOK x CARD causal store (causal-setups-hc.ts): the rebuild from the constructors equals the
 * file, every row is re-verified by `causalVerdict` with the real hook switch, and no row reads a hook
 * switch where `switchUnknown` says it cannot speak.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { causalVerdict, MAX_PREFIX, realHookOff, seededStart, type HookOffProvider } from './causal';
import { SETUPS, accepted, buildStore, familyPairs, storeText, type Store } from './causal-setups-hc';
import { pairOfId } from './witness-store';
import type { Api } from './types';

const FILE = join(dirname(fileURLToPath(import.meta.url)), 'causal-store-hc.json');

let api: Api;
let hookOff: HookOffProvider;
let rebuilt: Store;
let ms = 0;
beforeAll(async () => {
  api = (await loadEngine()).api;
  hookOff = await realHookOff();
  const t = performance.now();
  rebuilt = buildStore(api, hookOff);
  ms = performance.now() - t;
}, 120_000);

describe('causal store HxC', () => {
  it('rebuilds from the constructors to the file, in under 20 s on one thread', () => {
    expect(storeText(rebuilt)).toBe(readFileSync(FILE, 'utf8'));
    expect(ms).toBeLessThan(20_000);
  });

  it('holds one row per covered pair of the family, sorted', () => {
    const family = new Set(familyPairs(api));
    expect(family.size).toBe(612);
    const ids = rebuilt.rows.map(r => r.pair);
    expect(ids.every(p => family.has(p))).toBe(true);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SETUPS.length).toBe(ids.length);
  });

  it('re-verifies every stored row: covered, unseeded, at most 6 prefix plies, no switch limit', () => {
    const file = JSON.parse(readFileSync(FILE, 'utf8')) as Store;
    for (const row of file.rows) {
      const [a, b] = pairOfId(row.pair).items;
      expect(row.scenario.prefix.length, row.pair).toBeLessThanOrEqual(MAX_PREFIX);
      api.setRules(JSON.parse(JSON.stringify(row.scenario.rules)));
      expect(seededStart(api, row.scenario.fen).seeded, row.pair).toBe(false);
      const v = causalVerdict(api, row.scenario, a, b, { hookOff });
      expect(v.covered, row.pair).toBe(true);
      const acc = accepted(api, row.scenario, row.pair, v);
      expect(acc.ok, `${row.pair}: ${acc.reason}`).toBe(true);
      expect(acc.hit!.class, row.pair).toBe(row.class);
      // royal: a sequence (a later ply) is a switch limit; only a counting intercept stands.
      if (row.pair.startsWith('hook:royal|')) expect(row.class).toBe('intercept');
    }
  });
});
