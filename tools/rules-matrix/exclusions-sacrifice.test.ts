/**
 * The probe of admission.sacrifice (exclusions.ts FROZEN) on the clean engine. It is the slowest frozen
 * probe (the 18 cards beside the Sacrifice power under the commutation test), so it has its own file.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { FROZEN } from './exclusions';

describe('exclusions: admission.sacrifice', () => {
  it('passes the admission.sacrifice probe on the clean engine', async () => {
    const { api } = await loadEngine();
    const rule = FROZEN.find(r => r.id === 'admission.sacrifice');
    expect(rule?.probe).toBeTypeOf('function');
    expect(rule!.probe!(api)).toBeNull();
    expect(api.RULES.hands).toEqual([[], []]);
  }, 60_000);
});
