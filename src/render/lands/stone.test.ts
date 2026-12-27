import { afterEach, describe, expect, it } from 'vitest';
import { cueInStone, cuesNow, handNow, inTime, layInStone, stoneShift, waitInStone, type StoneMarks } from './stone';

const line = (from: number, to: number) => ({ from, to, arc: false });
const before: StoneMarks = { last: [1, 2], walks: [{ from: 1, to: 2 }], hits: [3], check: 60, lines: [line(4, 60)] };
const after: StoneMarks = { last: [60, 4], walks: [{ from: 60, to: 4 }], hits: [], check: 7, lines: [line(4, 7)] };

describe('the marks while a painted capture ends', () => {
  afterEach(() => { waitInStone(false); layInStone(undefined); cueInStone([]); });
  it('takes the check away that the capture answers, and shows a new one at once', () => {
    layInStone(before); expect(inTime(before)).toEqual(before);
    waitInStone(true); expect(inTime(before)).toMatchObject({ last: [], walks: [], hits: [], check: undefined, lines: [] });
    layInStone(after); expect(inTime(after)).toMatchObject({ last: [], walks: [], hits: [], check: 7, lines: after.lines });
    waitInStone(false); expect(inTime(after)).toEqual(after);
  });
  it('shows a check in a capture that began without one', () => {
    layInStone({ last: [], lines: [] }); waitInStone(true); expect(inTime(after)).toMatchObject({ last: [], check: 7 });
  });
  it('leaves the stone of the figure down, and what you can do away, until he stands', () => {
    cueInStone([{ kind: 'picked', square: 9 }]); expect(stoneShift(9, false)).toBeDefined();
    waitInStone(true); expect([handNow(), cuesNow(), stoneShift(9, false)]).toEqual([undefined, [], undefined]);
    waitInStone(false); expect([handNow(), cuesNow().length]).toEqual([9, 1]);
  });
});
