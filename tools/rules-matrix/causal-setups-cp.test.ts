/**
 * The CARD x POWER causal store (causal-setups-cp.ts): the store rebuilds from its sources to the
 * same bytes, and every row is covered again by `causalVerdict`. The mark-slot reading of
 * `sequenceState` is repaired in causal.ts; its controls live in causal.test.ts (repair c), and the
 * builder's case below now checks that the verdict itself refuses it.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { causalVerdict } from './causal';
import { buildScenario } from './causal-probes';
import { CP_BASE, CP_STORE_FILE, SETUPS, buildCpStore, soundHits, storeText, type CpStore } from './causal-setups-cp';
import { pairUniverse } from './factors';
import { pairOfId } from './witness-store';
import type { Api } from './types';

let api: Api;
beforeAll(async () => { api = (await loadEngine()).api; }, 120_000);

const FILE = readFileSync(CP_STORE_FILE, 'utf8');
const STORED = JSON.parse(FILE) as CpStore;

describe('causal store, CARD x POWER', () => {
  it('rebuilds from the stored witnesses and the set-ups to the same bytes, in under 15 s', () => {
    const t0 = performance.now();
    const store = buildCpStore(api);
    const ms = performance.now() - t0;
    expect(storeText(store)).toBe(FILE);
    expect(ms).toBeLessThan(15_000);
  }, 60_000);

  it('holds one row per covered pair, sorted, all of the family, each covered again', () => {
    const ids = new Set(pairUniverse(api).filter(p => p.kind === 'CxP').map(p => p.id));
    const pairs = STORED.rows.map(r => r.pair);
    expect(STORED.family).toBe('CxP');
    expect([...pairs].sort()).toEqual(pairs);
    expect(new Set(pairs).size).toBe(pairs.length);
    for (const r of STORED.rows) {
      expect(ids.has(r.pair), r.pair).toBe(true);
      expect(r.scenario.prefix.length, r.pair).toBeLessThanOrEqual(6);
      const it = pairOfId(r.pair).items;
      const v = causalVerdict(api, r.scenario, it[0], it[1]);
      expect(v.covered, r.pair).toBe(true);
      expect(v.seeded, r.pair).toBe(false);
      const h = soundHits(api, r.scenario, v)[0];
      expect(h, r.pair).toBeDefined();
      expect({ class: h.class, direction: h.direction, tags: h.tags }, r.pair).toEqual({ class: r.class, direction: r.direction, tags: r.tags });
    }
  }, 60_000);

  it('builds every set-up from a board-only FEN start', () => {
    for (const s of SETUPS) expect(s.fen.split(' ').length, s.pair).toBe(6);
  });

  it('the mark-slot case: a Flight while a two-turn ward counts down is no sequence hit of the repaired verdict', () => {
    const rules = { ...CP_BASE, hands: [['Flight'], []], kings: [null, { king: 'Frost', power: 'IceWall' }], markTurns: 2 } as const;
    const sc = buildScenario(api, rules as never, '2R2r1g/8/6n1/7P/1a1Q4/Q7/8/1K5k b - - 0 1', ['!W:f8', 'Ab4-c5', 'Qd4~f2', '!W:c5']);
    const it = pairOfId('card:Flight|power:IceWall').items;
    const v = causalVerdict(api, sc, it[0], it[1]);
    expect(v.covered).toBe(false);
    expect(v.hits.some(h => h.class === 'sequence' && h.direction === 'card:Flight -> power:IceWall')).toBe(false);
    expect(soundHits(api, sc, v)).toEqual([]);
  });

  it('negative control: a Spawn that makes the pawn a Freeze then names is a counting sequence hit', () => {
    const row = STORED.rows.find(r => r.pair === 'card:Spawn|power:Freeze')!;
    expect(row.class).toBe('sequence');
    const it = pairOfId(row.pair).items;
    const v = causalVerdict(api, row.scenario, it[0], it[1]);
    expect(soundHits(api, row.scenario, v).some(h => h.class === 'sequence')).toBe(true);
  });
});
