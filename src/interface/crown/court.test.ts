import { describe, expect, it } from 'vitest';
import { opponentPose } from './court';
import { keyPose } from './pose';

describe('the final seat of the Bot king', () => {
  it('shows the losing Shadow bareheaded and restores the correct colour on either side', () => {
    expect(opponentPose(undefined, 1, true)).toMatchObject({ view: 'guard', file: 'at-rest' });
    expect(opponentPose('Shadow', 0, true).file).toBe('bow-shadow-w');
    expect(opponentPose(undefined, 0, true).file).toBe('bow-spirit-w');
  });

  it('uses only the unbroken portrait for a win, and only the kneeling part of a bow for a loss', () => {
    for (const king of ['Shadow', 'Spirit', 'Mud', 'Stratus', 'Flame', 'Frost'] as const) {
      for (const side of [0, 1] as const) {
        const standing = opponentPose(king, side, false);
        const suit = king.toLowerCase() + (side ? '-b' : '-w');
        expect(standing.view).toBe('crowned');
        expect(standing.file).toBe(suit);
        const down = opponentPose(king, side, true);
        if (down.view === 'guard') continue;
        expect(down.file).toBe('bow-' + suit);
        const w = parseFloat(down.crop.width!), x = parseFloat(down.crop.left!);
        expect(-x / w).toBeGreaterThan(keyPose(king, !!side, true).split);
        expect((100 - x) / w).toBeLessThan(1);
      }
    }
  });
});
