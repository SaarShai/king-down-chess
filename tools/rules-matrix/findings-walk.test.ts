/**
 * The known findings on walks: every violation of two short lab walks maps to a finding.
 * findings-scope.test.ts checks the finding scopes and the walk classifier.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { isKnown } from './findings';
import { walk } from './walk';

describe('rules matrix known findings on walks', () => {
  it('maps every violation of a short lab walk to a known finding', async () => {
    const { api } = await loadEngine();
    const unmapped: string[] = [];
    const seen = new Set<string>();
    for (const seed of [20261206, 2]) {
      const r = walk(api, { seed, plies: 5000, lab: true, keepPerInvariant: 1_000_000 });
      expect(r.error).toBeUndefined();
      for (const v of r.violations) {
        const id = isKnown(v);
        if (id) seen.add(id); else unmapped.push(`seed ${seed} ${v.invariant}: ${v.message} (${v.oneMove.lan})`);
      }
    }
    expect(unmapped).toEqual([]);
    expect([...seen].sort()).toEqual(expect.arrayContaining(['B1', 'G1', 'G2-drop']));
  }, 60_000);
});
