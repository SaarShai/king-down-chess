import { expect, it } from 'vitest';
import { crownFlight, mateCamera, traceCheck, strikeFromRight } from './PaperKingFall';

it('follows the attack across a flipped board and keeps the wider of two lines', () => {
  const a = { x: 10, y: 20 }, h = { x: 710, y: 20 };
  expect(strikeFromRight(a, [h])).toBe(true);
  expect(strikeFromRight(h, [a])).toBe(false);
  expect(strikeFromRight({ x: 110, y: 20 }, [a, h])).toBe(true);
  expect(strikeFromRight(a, [])).toBe(false);
});

it.each([[390, 844, 41], [1280, 800, 72], [844, 390, 36]])('frames every checker at %i by %i, then closes on the king', (w, h, tile) => {
  const king = { x: tile, y: tile * 7.5 };
  const attackers = [{ x: tile * 8, y: king.y, arc: false }, { x: tile, y: tile * .5, arc: false }];
  const { center, line, close } = mateCamera(w, h, tile, king, attackers);
  for (const p of [king, ...attackers]) {
    const x = center.x + (p.x - line.x) * line.scale, y = center.y + (p.y - line.y) * line.scale;
    expect(Math.min(x, w - x, y, h - y)).toBeGreaterThan(.5 * tile * line.scale);
  }
  expect(close).toMatchObject(king);
  expect(close.scale).toBeGreaterThan(line.scale);
});

it('keeps straight and jumping threats on their actual endpoints, in either direction', () => {
  for (const arc of [true, false]) for (const x of [-1, 1]) {
    const from = { x, y: 0, arc }, end = { x: -x, y: 0 };
    expect(traceCheck(from, end, 0)).toEqual({ x, y: 0 });
    expect(traceCheck(from, end, 1)).toEqual(end);
    expect(traceCheck(from, end, .5).y < 0).toBe(arc);
  }
});

it('lifts the crown free before it falls to the floor', () => {
  expect(crownFlight(.15).y).toBeLessThan(crownFlight(0).y);
  expect(crownFlight(.8).y).toBeLessThan(crownFlight(1).y);
  expect(crownFlight(1).y).toBeCloseTo(.36);
});

it('starts on the inclined helmet and lands level at the same point for every king', () => {
  for (const head of [{ x: -.038, y: -.46, angle: -6 }, { x: .012, y: -.41, angle: 9 }]) {
    expect(crownFlight(0, head)).toEqual(head);
    // The band must clear the face before it drops below the visor.
    expect(crownFlight(.41, head).x - head.x).toBeGreaterThan(.18);
    expect(crownFlight(.41, head).y).toBeLessThan(head.y);
    expect(crownFlight(1, head).x).toBeCloseTo(.326);
    expect(crownFlight(1, head).angle).toBeCloseTo(0);
    expect(crownFlight(1, head).y).toBeCloseTo(.36);
  }
});
