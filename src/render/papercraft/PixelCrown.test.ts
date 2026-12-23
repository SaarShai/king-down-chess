import { expect, it } from 'vitest';
import atlas from '../pixel/atlas.json';
import { ACT_MS, FALLEN_MS, HELD, crownFall, crownPose, kneelFrame, type CrownAct } from './PixelKneel';

const cells = (atlas as { frames: Record<string, number[]> }).frames, drawn = (frame: string) => frame in cells;
const kings = ['stratus', 'flame', 'frost', 'mud', 'shadow', 'spirit'].map(k => 'king-' + k), acts = Object.keys(ACT_MS) as CrownAct[];

it('shows a drawn frame and a drawn crown at every moment of every scene', () => {
  for (const king of kings) for (const army of ['white', 'black']) for (const act of acts) for (let ms = -40; ms <= ACT_MS[act]; ms += 10) {
    const pose = crownPose(act, king, army, ms, drawn);
    if (!pose) continue;
    expect(drawn(pose.frame), `${act} ${pose.frame}`).toBe(true);
    if (pose.crown) expect(drawn(`${king}-crown-${pose.crown.turn}-${army}`)).toBe(true);
    // One crown: a crowned head never shows with a second crown.
    if (pose.crown) expect(pose.frame).toMatch(/-(bare|buckle|kneel)-/);
  }
});

it('keeps the loser on his knee and gives every other king his standing picture back', () => {
  for (const king of kings) for (const act of acts) {
    const end = crownPose(act, king, 'white', ACT_MS[act], drawn);
    if (HELD.has(act)) expect(end?.frame).toBe(`${king}-kneel-white`); else expect(end).toBeUndefined();
  }
  expect(crownPose('yield', 'king-frost', 'white', ACT_MS.yield, drawn)?.crown).toEqual({ x: 30, y: 0, turn: 0 });
  expect(crownPose('fall', 'king-frost', 'white', FALLEN_MS, drawn)).toMatchObject({ frame: kneelFrame('king-frost', 'white', FALLEN_MS), crown: crownFall('king-frost', FALLEN_MS) });
});

it('takes the crown off, up and back without a jump', () => {
  for (const king of kings) for (const act of ['yield', 'salute', 'crowned'] as const) {
    let last: { x: number; y: number } | undefined;
    for (let ms = 0; ms <= ACT_MS[act]; ms += 8) {
      const at = crownPose(act, king, 'white', ms, drawn)?.crown;
      if (at && last) expect(Math.hypot(at.x - last.x, at.y - last.y), `${king} ${act} ${ms}`).toBeLessThanOrEqual(4);
      last = at;
    }
  }
});
