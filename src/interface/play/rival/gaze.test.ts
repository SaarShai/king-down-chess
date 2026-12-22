import { expect, it } from 'vitest';
import type { DramaMove } from '../drama';
import { gaze } from './gaze';

const shot: DramaMove = { by: 0, yours: true, from: 40, to: 40, piece: 'archer',
  captured: [{ piece: 'rook', side: 1, square: 56 }], cast: null, check: null };

it('the visor follows the last capture, with the board turned for Black', () => {
  expect(gaze(shot, false)).toEqual({ across: -1, down: 0 });
  expect(gaze(shot, true)).toEqual({ across: 1, down: 1 });
  expect(gaze({ ...shot, captured: [], to: 7 }, false)).toEqual({ across: 1, down: 1 });
});
