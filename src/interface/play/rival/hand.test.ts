import { expect, it } from 'vitest';
import { handShifts } from './hand';

const slot = (card: number | null, spent?: string) => ({ card, side: 1 as const, control: { dataset: { spent } } });

it('keeps the player fan still when the opponent uses a card or a power changes', () => {
  expect(handShifts([slot(null, 'false'), slot(0, 'false'), slot(2, 'true')], [1, 4])).toBe(false);
  expect(handShifts([slot(0), slot(1)], [0, 3])).toBe(false);
  expect(handShifts([slot(null, 'false'), slot(0, 'false')], [0, 2])).toBe(false);
});

it('measures before a player card leaves the hand or comes back on Undo', () => {
  expect(handShifts([slot(0, 'false'), slot(3, 'false')], [0, 8])).toBe(true);
  expect(handShifts([slot(0, 'true'), slot(3, 'false')], undefined)).toBe(true);
});
