import { expect, it, vi } from 'vitest';
import { arrivalPage } from './arrival-page';

it('names the full-page action with the badge and date, whether another badge follows or not', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
  try {
    const badge = { badge: 'first_win', at: new Date(2026, 11, 27).getTime() } as const;
    for (const list of [[badge], [badge, badge]]) {
      const { keys } = arrivalPage(list, () => {}).first();
      expect(keys).toHaveLength(1);
      expect(keys[0].name).toBe(`First Win, 27 December 2026. ${list.length === 1 ? 'Back' : 'Next'}`);
    }
  } finally { vi.unstubAllGlobals(); }
});
