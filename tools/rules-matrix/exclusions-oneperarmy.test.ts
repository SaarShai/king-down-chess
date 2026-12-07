/**
 * The probe of setup.onePerArmy (exclusions.ts FROZEN) on the clean engine: the Morph refusal, then
 * the membership sweep of its 18 pairs (SPEC 13 note 3), with every item active. It is a slow frozen
 * probe, so it has its own file.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { FROZEN } from './exclusions';

describe('exclusions: setup.onePerArmy', () => {
  it('passes the setup.onePerArmy probe on the clean engine', async () => {
    const { api } = await loadEngine();
    const rule = FROZEN.find(r => r.id === 'setup.onePerArmy');
    expect(rule?.probe).toBeTypeOf('function');
    expect(rule!.probe!(api)).toBeNull();
    expect(api.RULES.hands).toEqual([[], []]);
  }, 60_000);
});
