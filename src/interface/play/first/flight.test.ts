import { it, expect } from 'vitest';
import { flightGuides, flightMs } from '../../../render/papercraft/vfx/Arrow';
import { parseSq } from '../../../rules/engine';
import { bendSide, bowFlight, shotCurve } from './flight';

it('meets a moving target without a jump, then lets the victim carry the arrow away from its trail', () => {
  const bow = bowFlight(-1), hand = { x: 0, y: -2 };
  const tip = { x: .14, y: -.55 };
  const spots: number[][] = [];
  const air = { spot(x: number, y: number) { spots.push([x, y]); }, quad() {}, streak() {} };
  bow.trace(air, hand, { x: .1, y: -.1 }, -80, .8, 1);
  const before = bow.trace(air, hand, tip, -.01, 1, 1);
  expect(before.x).toBeCloseTo(tip.x);
  expect(before.y).toBeCloseTo(tip.y);
  const after = bow.trace(air, hand, { x: .6, y: .3 }, 38, 1, 1);
  expect(after).toMatchObject({ x: .6, y: .3 });
  expect(spots.at(-1)![0]).toBeCloseTo(tip.x);
  expect(spots.at(-1)![1]).toBeCloseTo(tip.y);
});

it('hands the dotted path to the moving bow once, only when its dots are visible', () => {
  let dots = 0, handovers = 0;
  const bow = bowFlight(-1, () => handovers++);
  const air = { spot() { dots++; }, quad() {}, streak() {} };
  const frame = (ms: number) => bow.trace(air, { x: 0, y: -2 }, { x: 0, y: 0 }, ms, 0, 1);
  frame(-480);
  expect([dots, handovers]).toEqual([0, 0]);
  frame(-434);
  expect(dots).toBeGreaterThan(0);
  expect(handovers).toBe(0);
  frame(-410);
  frame(-320);
  expect(handovers).toBe(1);
});

it('keeps the match release unchanged and shares the same timing with the lesson bow and its cue', () => {
  const firstFlight = bowFlight(-1);
  const lesson = {} as HTMLCanvasElement, game = {} as HTMLCanvasElement;
  flightGuides.set(lesson, firstFlight);
  expect(flightMs(35, 51, lesson)).toBe(firstFlight.duration);
  expect(flightMs(35, 51, game)).toBe(184);
  flightGuides.delete(lesson);
  expect(flightMs(35, 51, lesson)).toBe(184);
});

it('clears the intervening file and follows the preview on both lines of fire', () => {
  for (const x of [0, 2]) {
    const side = bendSide(parseSq('d5'), parseSq('d7') + x);
    const paper = shotCurve({ x: 0, y: 0 }, { x, y: 2 }, 1, side, true);
    const phone = shotCurve({ x: 0, y: 100 }, { x: 50*x, y: 0 }, 50, side);
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      expect(paper.x(t)*50).toBeCloseTo(phone.x(t));
      expect(100-paper.y(t)*50).toBeCloseTo(phone.y(t));
    }
    if (!x) expect(paper.x(.5)).toBeLessThan(-.5);
    expect(paper.x(1)).toBe(x);
    expect(paper.y(1)).toBe(2);
  }
});

it('keeps the light on one side through the hit, on the side of the painted dots, from either seat', () => {
  // d5 to d7 as measured on the board: the hand stands .8 of a tile beside the file, the chest recoils at 0
  // to more than one tile from the hand, then the hand comes back. One frame has a wider step, of more than a tile.
  // The other target, f7, bends to the other side.
  const frames = [[-300, -.77, 0], [-150, -1.04, 0], [-12, -.8, 0], [0, -.8, .24], [120, -.8, .3], [230, -.73, .5], [314, -.4, .7]];
  for (const [to, file] of [['d7', 0], ['f7', 2]] as const) for (const seat of [1, -1]) {
    const side = bendSide(parseSq('d5'), parseSq(to)), bow = bowFlight(side);
    const dots = shotCurve({ x: 0, y: 0 }, { x: seat*file*50, y: -seat*100 }, 50, side);
    const flat = Math.sign((dots.x(.5) - seat*file*25) * seat);
    const ends = frames.map(([ms, x, recoil]) => {
      const path: number[][] = [];
      const air = { spot(px: number, py: number, w: number) { if (w === .044 || w === .16) path.push([px, py]); }, quad() {}, streak() {} };
      const hand = { x: seat*(x - file), y: -2*seat };
      bow.trace(air, hand, { x: seat*recoil, y: 0 }, ms, Math.min(1, (ms + 304)/304), 1);
      const [ex, ey] = path.at(-1)!, [mx, my] = path[Math.floor(path.length/2)];
      const cross = (ex - hand.x)*(my - hand.y) - (ey - hand.y)*(mx - hand.x);
      expect(Math.sign(cross), to + ' at ' + ms).toBe(-flat);
      return [ex, ey];
    });
    for (const end of ends.slice(3)) expect(end).toEqual(ends[2]);
  }
});
