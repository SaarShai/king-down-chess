import { expect, it } from 'vitest';
import { canCut, playsCloseUp } from './finale';

it('keeps painted endings on the stone board and the short finish after a Pixel fallback', () => {
  expect(playsCloseUp('papercraft', 'figures', false)).toBe(true);
  expect(playsCloseUp('pixel', 'figures', false)).toBe(false);
  expect(playsCloseUp(undefined, 'figures', false)).toBe(true);
  expect(playsCloseUp('papercraft', 'symbols', false)).toBe(false);
  expect(playsCloseUp('papercraft', 'figures', true)).toBe(false);
});

it('uses the match close-up only with the actual losing King and his loose crown ready', () => {
  const ready = new Set(['/ui/crown/coronet.webp', '/ui/crown/bow-shadow-b.webp']);
  const cut = (dark: boolean) => canCut({ king: 'Shadow', dark }, url => ready.has(url));
  expect(cut(true)).toBe(true);
  expect(cut(false)).toBe(false);
  expect(canCut({ king: 'Frost', dark: true }, url => ready.has(url))).toBe(false);
  ready.delete('/ui/crown/coronet.webp');
  expect(cut(true)).toBe(false);
});
