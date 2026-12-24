import { expect, it, vi } from 'vitest';
import { CLIPS, SHOWN } from './clips';
import { PAGES } from './lesson';

vi.mock('./lesson.css', () => ({}));

it('each clip that is shown has one place in the Guide, and each place has its clip', () => {
  const parts = Object.values(PAGES);
  expect(parts.flat().map(([id]) => id).sort()).toEqual(CLIPS.slice(0, SHOWN).map(c => c.id).sort());
  for (const page of parts) if (page.length > 1) expect(page.every(([, name]) => name)).toBe(true);
});
