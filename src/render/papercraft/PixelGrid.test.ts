import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { atlasPoint } from './PixelPoints';
import { attackPose, attackSide, attacks, breath, cells, fitRanks, height, pitch, soles, stance, swingFrame, wholeZoom, freeSide, type Beside } from './PixelGrid';

it('keeps all 17 characters of each army inside their own rank when selected', () => {
  for (const team of ['white','black']) {
    const suffix = '-' + team + '-0';
    const stills = Object.keys(cells).filter(k => k.endsWith(suffix) && !k.includes('-attack-') && !k.startsWith('fx-'));
    expect(stills).toHaveLength(17);
    for (const still of stills) {
      expect(cells[still.slice(0,-1) + '1']).toBeDefined();
      const name = still.slice(0, -suffix.length);
      const [,,w,h,pivot] = cells[stance(name,team)];
      expect(Math.max(w-pivot,pivot)).toBeLessThanOrEqual(pitch/2);
      expect(h).toBeLessThanOrEqual(height);
      expect(!!attackPose(name,0,1,0,false,false)).toBe(name !== 'guard');
    }
  }
});

it('turns the left-facing figures and points open hands along the push after a flip', () => {
  for (const side of [-1,1]) {
    expect(attackPose('archer',0,side,0,true,false)?.mirror).toBe(-side);
    expect(attackPose('maester',0,side,0,false,false)?.mirror).toBe(-side);
    expect(attackPose('ogre',0,side,0,false,true)).toMatchObject({ key: 'ogre-side', mirror: side });
    expect(attackPose('ogre',0,0,side,false,true)?.key).toBe(side < 0 ? 'ogre-up' : 'ogre-down');
    expect(attackPose('ogre',0,side,0,false,false)?.key).toBe('ogre');
    expect(attackPose('king-shadow',0,side,0,true,false)?.key).toBe('king-shadow-cast');
    expect(attackPose('king-shadow',0,side,0,false,false)?.key).toBe('king-shadow');
  }
});

it('keeps the tallest figures apart on the foreshortened ranks at one scale', () => {
  const desk = [156,218,282,348,417,488,562,639];
  const phone = [161,234,309,385,464,544,627,712];
  for (const [rows, width, zoom, small] of [
    [desk, 71, 1], [phone, 81, 78/66, true], [desk.map(y => 2*y), 142, 2], [phone.map(y => 1.5*y), 122, 117/66, true],
    // A large window has roomy near squares too, and still keeps whole art pixels.
    [phone.map(y => 2*y), 162, 2],
  ] as const) {
    const grid = fitRanks(rows, width, !!small);
    expect(grid.zoom).toBe(zoom);
    for (let i = 0; i < rows.length; i++) {
      expect(Math.abs(rows[i]-grid.feet[i])).toBeLessThan(width*.12);
      if (i) expect(Math.round(grid.feet[i]) - Math.round(grid.feet[i-1])).toBeGreaterThan(height * grid.zoom);
    }
  }
});

it('keeps the two drawn breathing poses on their staggered four beats', () => {
  expect([0,1,2,3].map(i => breath(i,0))).toEqual([0,0,1,1]);
  expect([0,1,2,3].map(i => breath(i,1))).toEqual([1,0,0,1]);
});

it('keeps sockets in art pixels above the planted pivot through the strike', () => {
  const point = new Vector3();
  for (const name of ['knight','beast']) for (const army of ['white','black']) {
    const { hit, reach, up } = attacks[name];
    const key = name + '-attack-' + army + '-' + hit;
    expect(atlasPoint(key, name, 'tip', point).toArray()).toEqual([reach,up,0]);
    expect(atlasPoint(key, name, 'foot', point).toArray()).toEqual([0,0,0]);
  }
});

it('places separate contacts for the two feet about the original pivot', () => {
  const alpha = new Uint8ClampedArray(40);
  alpha.fill(255,21,24);
  alpha.fill(255,37,40);
  expect(soles(alpha,10,4,4)).toEqual([[-75,0,0],[75,150,0]]);
});

it('uses every drawn frame on both sides of contact and turns inward on the edge', () => {
  for (const key of Object.keys(attacks)) {
    const plan = attacks[key];
    expect(swingFrame(key, 301, 300, false)).toBe(plan.hit - 1);
    expect(swingFrame(key, 0, 295, true)).toBe(plan.hit);
    const frames = new Set<number>();
    for (const landed of [false,true]) for (let t = 0; t <= 300; t++) frames.add(swingFrame(key,t,300,landed));
    expect(frames.size).toBe(plan.ms.length);
    for (const i of frames) for (const army of ['white','black']) expect(cells[`${key}-attack-${army}-${i}`]).toBeDefined();
  }
  expect(attackSide(-1.5,-.5,false)).toBe(1);
  expect(attackSide(.5,-.5,false)).toBe(-1);
  expect(attackSide(-3.5,-3.5,false)).toBe(-1);
  expect(attackSide(3.5,3.5,true)).toBe(1);
});

it('takes a character to the pixel of the board when that is a little larger, and never makes one smaller or the board coarser', () => {
  // 718 x 937, 390 x 844, 360 x 640: measured sizes in those windows.
  for (const now of [1.939, 1.773, 1.636, 2]) expect(wholeZoom(now)).toBe(2);
  for (const now of [2.455, 1.318]) expect(wholeZoom(now)).toBe(now); // 1440 x 900 and 1920 x 1080: the board has the finer pixel
  for (let z = 1; z < 6; z += .01) { const then = wholeZoom(z); expect(then).toBeGreaterThanOrEqual(z - 1e-5); expect(then / z).toBeLessThanOrEqual(1.25 + 1e-6); if (then !== z) expect(then).toBe(Math.round(z)); }
});

it('strikes a painted blow from the side where nobody stands, and never through somebody', () => {
  // The Queen: 44 art pixels before the one she hits, and 30 behind her own foot at the contact.
  const from = (fromX: number, toX: number, left?: Beside, right?: Beside) => freeSide(fromX, toX, false, 44, 30, side => side > 0 ? left : right);
  const pawn: Beside = { toward: 15, away: 15, high: 47, room: 30 }, king: Beside = { toward: 26, away: 26, high: 66, room: 12 };
  // Free squares: as today. To the side she comes over them.
  for (const [a, b] of [[-1.5, -.5], [.5, -.5], [-3.5, -3.5], [3.5, 3.5], [.5, .5]]) expect(from(a, b)).toEqual({ side: attackSide(a, b, false), round: false, aside: 0, low: false });
  // Up and down: the other side. Across: the other side too, past the one she hits.
  expect(from(-.5, -.5, pawn)).toEqual({ side: -1, round: false, aside: 0, low: false });
  expect(from(-.5, -.5, undefined, pawn)).toMatchObject({ side: 1, aside: 0 });
  expect(from(-.5, .5, pawn)).toEqual({ side: -1, round: true, aside: 0, low: false });
  expect(from(.5, -.5, undefined, pawn)).toEqual({ side: 1, round: true, aside: 0, low: false });
  // Both are taken: he steps away, and where nobody can she stands a little lower. The smaller one covers less.
  expect(from(-.5, -.5, pawn, pawn)).toEqual({ side: 1, round: false, aside: 20, low: false });
  expect(from(-.5, -.5, king, pawn)).toEqual({ side: -1, round: false, aside: 20, low: false });
  expect(from(-.5, -.5, king, { ...pawn, room: 0 })).toEqual({ side: -1, round: false, aside: 0, low: true });
  // The first and the last file have one side only.
  expect(from(-3.5, -3.5, undefined, pawn)).toMatchObject({ side: -1, aside: 20 }); expect(from(3.5, 3.5, { ...pawn, room: 0 })).toEqual({ side: 1, round: false, aside: 0, low: true });
});
