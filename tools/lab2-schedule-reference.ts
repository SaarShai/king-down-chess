import { createHash } from 'node:crypto';
import { GameRules } from '../src/game-rules';
import { DEFAULT_RULES, KINGS } from '../src/rules/rules';
import { mulberry32 } from '../src/sim/rng';
import { BASE_RULES } from '../src/balance/lab2/contexts';
import { ALWAYS_ON, FAIR_BAND, SHIPPED_POOL, type ScheduledKey } from '../src/balance/lab2/types';
import type { Campaign } from '../src/balance/lab2/campaign';

function digest(value: unknown) {
  const canonical = JSON.stringify(value, (_, obj) => obj && typeof obj === 'object' && !Array.isArray(obj)
    ? Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]])) : obj);
  return createHash('sha256').update(canonical).digest('hex');
}

export function registeredDraw(seed: number, block: number) {
  const rng = mulberry32(parseInt(digest([seed, block]).slice(0, 8), 16));
  const ctx = new GameRules(BASE_RULES);
  let army: string;
  do { army = ctx.randomBackRank(rng, SHIPPED_POOL); } while (new Set([...army].filter(p => 'ALGMOS'.includes(p))).size < 2);
  const deal = [...FAIR_BAND];
  for (let k = deal.length - 1; k > 0; k--) {
    const j = Math.floor(rng() * (k + 1));
    [deal[k], deal[j]] = [deal[j], deal[k]];
  }
  const powers = Object.entries(KINGS).flatMap(([king, ps]) => ps.map(p => king + ':' + p));
  const choose = (pool: readonly string[]) => [pool[Math.floor(rng() * pool.length)], pool[Math.floor(rng() * pool.length)]];
  return { army, hand: deal.slice(0, 4), powers: choose(powers), alwaysOn: choose(ALWAYS_ON) };
}

export function scheduledKeys(m: Campaign): ScheduledKey[] {
  const expected: ScheduledKey[] = [];
  const draws = Array.from({ length: Math.max(...m.arms.map(a => a.pairs)) }, (_, block) => registeredDraw(m.holdoutSeed, block));
  for (const arm of m.arms) {
    const specKey = digest({
      version: 2, context: { campaign: m.id, sourceId: m.sourceId, analysis: m.analysisDigest, defaults: m.defaults, arm },
      seed: m.holdoutSeed, ai: { depth: m.defaults.search.depth }, backRanks: null, asymmetric: null, commonSeeds: false,
      rules: DEFAULT_RULES, baseRules: null, values: null, baseValues: null, evalParams: [null, null],
      holds: m.defaults.powerHoldSides, multiPv: false, openingRandomPlies: 0, maxPlies: m.defaults.search.maxPlies,
      pairs: false, adjudicate: null,
    });
    for (let block = 0; block < arm.pairs; block++) {
      const d = draws[block], stratum = m.defaults.strata[block % m.defaults.strata.length];
      const kings = stratum === 'powers-only' ? d.powers : stratum === 'combined' ? d.alwaysOn : ['none', 'none'];
      const hands = [arm.condition, arm.reference].map(x => stratum === 'combined' || x === 'four' ? d.hand : []);
      for (const color of ['white', 'black'] as const) {
        const swap = color === 'black';
        const startKey = digest({ stratum, army: swap ? [...d.army].reverse().join('') : d.army,
          kings: swap ? [...kings].reverse() : kings, hands: swap ? [...hands].reverse() : hands, opening: [] });
        expected.push({ arm: arm.armId, block, color, startKey, specKey, sourceId: m.sourceId });
      }
    }
  }
  return expected;
}
