/**
 * The built cases of the pair composer (fixtures-powers.ts BUILT, FOUND, RESIDUAL): with the product
 * and scatter tiers shut, each pair of a built case meets through its built case alone, except the
 * cases that hand means hand undid (SPEC 13 note 4). Split from pairwise.test.ts for its run time.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { BUILT, FOUND, RESIDUAL } from './fixtures-powers';
import { runPairwise } from './pairwise';

const SEED = 20261206;
const T = 60_000;

/** The built cases that met through an undrawn pile copy, before hand means hand (SPEC 13 note 4). */
const HAND_MEANS_HAND_LOST = [
  'hook:kingSwap|card:Sacrifice', 'hook:kingSwap|card:Leap', 'hook:kingSwap|card:Vault', 'hook:kingSwap|card:Curse',
  'hook:kingSwap|card:Salvation', 'hook:kingSwap|card:SpawnK', 'hook:kingSwap|card:SpawnK2', 'card:Salvation|power:IceWall',
];

describe('pairwise built cases', () => {
  let api: Awaited<ReturnType<typeof loadEngine>>['api'];
  beforeAll(async () => { ({ api } = await loadEngine(W)); }, T);

  it('covers every pair of a built case with the built case alone, but the residual cases that hand means hand undid', () => {
    const ids = [...new Set([...BUILT, ...FOUND, ...RESIDUAL].flatMap(c => c.pairs))].sort();
    // Budget 0 shuts the product blocks and the scatter tier: only the built cases search.
    const r = runPairwise(api, { seed: SEED, only: ids, budget: 0 });
    // These cases met only through a card that sat in the undrawn pile. SPEC 13 note 4 (hand means
    // hand) gives such a copy no off switch, so they no longer meet; they stay uncovered.
    expect(r.uncovered.map(u => u.pair)).toEqual(HAND_MEANS_HAND_LOST);
    expect(r.witnesses.filter(w => !w.setup.startsWith('built ')).map(w => w.pair)).toEqual([]);
    expect(r.witnesses.length).toBe(ids.length - HAND_MEANS_HAND_LOST.length);
  }, T);

});
