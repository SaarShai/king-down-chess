import { expect, it } from 'vitest';
import type { DramaMove } from '../drama';
import { costume, gaze, recoil } from './gaze';

const shot: DramaMove = { by: 0, yours: true, from: 40, to: 40, piece: 'archer',
  captured: [{ piece: 'rook', side: 1, square: 56 }], cast: null, check: null };

it('seats the actual opposing king in his army colours after a rematch or a custom deal', () => {
  const kings = ['Spirit', 'Shadow'] as const;
  expect(costume({ kings, you: 1 })).toMatchObject({ side: 0, king: 'Spirit', pose: 'ivory' });
  expect(costume({ kings, you: 0 })).toMatchObject({ side: 1, king: 'Shadow', pose: 'shadow' });
  expect(costume({ kings: ['Shadow', 'Spirit'], you: 1 }).head).toBe('shadow-w');
  expect(costume({ kings: ['Shadow', 'Spirit'], you: 0 }).head).toBe('spirit-b');
  expect(costume({ kings: ['Mud', 'Stratus'], you: 0 }).head).toBe('stratus-b');
  expect(costume({ kings: ['Flame', 'Frost'], you: 1 }).head).toBe('flame-w');
});

it('the visor follows the last capture, with the board turned for Black', () => {
  expect(gaze(shot, false)).toEqual({ across: -1, down: 0 });
  expect(gaze(shot, true)).toEqual({ across: 1, down: 1 });
  expect(gaze({ ...shot, captured: [], to: 7 }, false)).toEqual({ across: 1, down: 1 });
  expect(gaze(shot, true, true).across).toBeLessThan(0);
});

it('leaves the hit alone and flinches only after an animated loss', () => {
  const hit = { ...shot, captured: shot.captured[0], animated: true };
  expect(recoil(hit)).toEqual({ delay: 250, heavy: true });
  expect(recoil({ ...hit, captured: { ...hit.captured, piece: 'pawn' } })).toEqual({ delay: 250, heavy: false });
  expect(recoil({ ...hit, animated: false })).toBeNull();
  expect(recoil({ ...hit, yours: false })).toBeNull();
  expect(recoil({ ...hit, captured: { ...hit.captured, side: 0 } })).toBeNull();
});
