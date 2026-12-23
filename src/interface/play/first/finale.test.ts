import { expect, it } from 'vitest';
import { canCut } from './finale';

it('uses the match close-up only with the actual losing King and his loose crown ready', () => {
  const ready = new Set(['/ui/crown/coronet.webp', '/ui/crown/bow-shadow-b.webp']);
  const cut = (dark: boolean) => canCut({ king: 'Shadow', dark }, url => ready.has(url));
  expect(cut(true)).toBe(true);
  expect(cut(false)).toBe(false);
  expect(canCut({ king: 'Frost', dark: true }, url => ready.has(url))).toBe(false);
  ready.delete('/ui/crown/coronet.webp');
  expect(cut(true)).toBe(false);
});
