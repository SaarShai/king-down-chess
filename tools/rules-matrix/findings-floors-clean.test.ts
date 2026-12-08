/**
 * The walk floors on the clean engine: a default-length product walk meets every floor and passes.
 * findings-floors-nocard.test.ts holds the contrast (a walk that deals no card is INCOMPLETE).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { DEFAULT_PLIES, walk, walkVerdict } from './walk';
import type { Api } from './types';

let clean: Api;
beforeAll(async () => { clean = (await loadEngine(W)).api; });

describe('rules matrix walk floors: the clean engine', () => {
  it('passes the floors on a clean default-length walk', () => {
    const r0 = walk(clean, { seed: 20261206, plies: DEFAULT_PLIES, fullEvery: 0 });
    const v0 = walkVerdict(r0, false);
    expect(v0.floors.missing).toEqual([]);
    expect(v0.verdict).toBe('PASS');
  }, 120_000);
});
