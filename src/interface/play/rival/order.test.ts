import { expect, it } from 'vitest';
import { orderFlight } from './order';

it('the command leaves his finger and reaches the attacking piece on either layout', () => {
  for (const [start, end] of [[{ x: 830, y: 120 }, { x: 350, y: 260 }], [{ x: 167, y: 92 }, { x: 153, y: 235 }]]) {
    const line = orderFlight(start, end, 55);
    expect(line[0]).toMatchObject(start);
    expect(line.at(-1)).toMatchObject(end);
    expect(line[6].y).toBeLessThan((start.y + end.y) / 2);
    expect(line.every(p => p.y > 0 && p.x >= end.x && p.x <= start.x)).toBe(true);
    expect(line.at(-1)!.length).toBeCloseTo(0);
    expect(line.slice(1).every((p, i) => Math.abs(p.angle - line[i].angle) < Math.PI / 2)).toBe(true);
  }
});
