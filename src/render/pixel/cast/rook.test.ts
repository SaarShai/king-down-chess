import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BLACK, piece, Q, R, WHITE, type Move } from '../../../rules/engine';
import { CastPlayer, Reel, paintedMarks } from './clips';
import { castArt } from './load';
import { RookRuns } from './rook';

const { sheet } = await castArt(new Uint8Array(readFileSync(new URL('sheets/painted/rook.png', import.meta.url))));
const white = piece(R, WHITE), black = piece(R, BLACK), move = { from: 27, to: 30, captures: [] };

test('each army starts with a run and counts only its own quiet moves of two squares or more', () => {
  const runs = new RookRuns(), player = new CastPlayer(sheet);
  expect(runs.choose(white, move, player)).toBe(true);
  expect(runs.choose(black, move, player)).toBe(true);
  expect(runs.choose(white, move, player)).toBe(false);
  const other: Partial<Move>[] = [{ to: 28 }, { to: 27 }, { captures: [30] }, { power: 'flight' }, { power: 'control' }, { power: 'curse' },
    { swap: true }, { drop: R }, { castle: { from: 24, to: 26 } }, { pushes: [{ from: 27, to: 28 }] }, { shove: { from: 28, to: 29 } }];
  for (const change of other) expect(runs.choose(white, { ...move, ...change }, player)).toBe(false);
  expect(runs.choose(piece(Q, WHITE), move, player)).toBe(false);
  expect(runs.choose(white, move, undefined)).toBe(false);
  expect(runs.choose(white, move, player)).toBe(true);
  expect(runs.choose(black, move, player)).toBe(false);
  expect(player.walk(.5, 3, 0, true, false, false, true)).toBeUndefined();
});

test('on every line the drawing carries the foot, lands on the square and returns to rest', () => {
  for (const d of [1, 9, 8, 7, -1, -9, -8, -7]) for (const n of [2, 3, 4, 5, 6, 7]) {
    const from = (d < 0 && d !== -7 || d === 7 ? 7 : 0) + (d < -1 ? 56 : 0), to = from + n * d;
    const player = new CastPlayer(sheet), clip = `step-run-${n}`, reel = new Reel(sheet.clips[clip], paintedMarks(sheet, clip));
    const ms = player.paces(n, true)!, up = Math.abs(d) === 8;
    expect(new RookRuns().choose(white, { from, to, captures: [] }, player)).toBe(true);
    expect(ms).not.toBe(player.paces(n));
    let last = 0, plants = 0;
    for (let t = 0; t < ms; t += 1000 / 60) {
      const along = player.walk(t / ms, n, ms, true, false, up, true)!;
      expect(along).toBeGreaterThanOrEqual(last);
      expect(along * 72 * n).toBeCloseTo(reel.foot(t, 1));
      expect(player.pose()).toMatchObject({ cell: reel.cell(t), x: 0, y: reel.foot(t, 2) });
      if (player.stepped) { plants++; expect(along * n).toBeCloseTo(plants); expect(player.pose()!.y).toBe(0); }
      last = along;
    }
    expect(player.walk(1, n, ms, true, false, up, true)).toBe(1);
    if (player.stepped) plants++;
    expect(plants).toBe(n);
    expect(player.settlingMs).toBeGreaterThan(0);
    for (let tick = 0; tick < 30 && player.busy; tick++) { expect(player.pose()).toMatchObject({ x: 0, y: 0 }); player.update(1000 / 60); }
    expect(player.busy).toBe(false);
    expect(player.pose()!.cell).toBe(sheet.rest);
  }
});
