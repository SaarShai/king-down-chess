import { expect, it } from 'vitest';
import type { KingName } from '../../../rules/engine';
import type { DramaMove } from '../drama';
import { beat, hisKind } from './temper';

const e2 = 12, e4 = 28, e6 = 44, e7 = 52, e8 = 60;
const move = (over: Partial<DramaMove>): DramaMove => ({ by: 1, yours: false, piece: 'rook', from: e8, to: e6, captured: [], cast: null, check: null, ...over });
const fits = (over: Partial<DramaMove>) => (['Flame', 'Frost', 'Mud', 'Stratus', 'Spirit', 'Shadow'] as KingName[]).filter(king => hisKind(king, move(over)));

it('gives each king the move that he is known for', () => {
  expect(fits({ captured: [{ piece: 'pawn', side: 0, square: e6 }] })).toEqual(['Flame']);
  expect(fits({ piece: 'pawn', from: e7, to: e6 })).toEqual(['Frost', 'Mud']);
  expect(fits({ piece: 'pawn', from: e7, to: e4 + 8 })).toEqual(['Mud']);
  expect(fits({ from: e8, to: e2 })).toEqual(['Stratus']);
  expect(fits({ piece: 'king', from: e8, to: e7 })).toEqual(['Shadow']);
});

it('reads the board from his side, and leaves your moves and the powers alone', () => {
  expect(fits({ by: 0, from: e2, to: e7 })).toEqual(['Stratus']);
  expect(fits({ by: 0, piece: 'pawn', from: e2, to: e2 + 8 })).toEqual(['Frost', 'Mud']);
  expect(fits({ yours: true, from: e8, to: e2 })).toEqual([]);
  expect(fits({ from: e8, to: e2, cast: { kind: 'power', name: 'Strike', via: null } })).toEqual([]);
});

it('knows a copy of your last move', () => {
  const you = move({ by: 0, yours: true, piece: 'pawn', from: e2, to: e4 }), reply = move({ piece: 'pawn', from: e7, to: e2 + 24 });
  expect([hisKind('Spirit', reply, you), hisKind('Spirit', move({ piece: 'pawn', from: e7, to: e6 }), you), hisKind('Spirit', reply, null)]).toEqual([true, false, false]);
});

it('starts and ends each beat at rest, and keeps a pixel figure on its steps', () => {
  for (const king of ['Flame', 'Frost', 'Mud', 'Stratus', 'Spirit', 'Shadow'] as KingName[]) {
    const { frames, options } = beat(king, true);
    expect([frames[0].transform, frames.at(-1)!.transform]).toEqual(['translate(0.00%, 0.00%)', 'translate(0.00%, 0.00%)']);
    expect(frames.every(f => f.easing === 'steps(1, end)')).toBe(true);
    expect(options.duration).toBeLessThanOrEqual(1100);
  }
});
