import { expect, it } from 'vitest';
import { aim, cue, orderFlight } from './order';
import { costume } from './gaze';

it('keeps the star over the moving finger when both sides choose the same king', () => {
  const box = { x: 136, y: 9, width: 118, height: 118 };
  const white = costume({ kings: ['Shadow', 'Shadow'], you: 1 });
  const black = costume({ kings: ['Spirit', 'Spirit'], you: 0 });
  expect(white).toMatchObject({ body: 'guard-w', desk: 'point-w', phone: 'reach-w', deal: 'deal-shadow-w' });
  expect(black).toMatchObject({ body: 'mantle-b', desk: 'summon-b', phone: 'beckon-b', deal: 'deal-spirit-b' });
  for (const suit of [white, black]) for (let i = 0; i < 64; i++) {
    const target = { x: 48 + i % 8 * 42, y: 145 + (i >> 3) * 41 };
    const spirit = suit.king === 'Spirit';
    const { shoulder, tip, tilt, scale, mirror } = aim(box, target, false, spirit, suit.phone);
    const dx = spirit ? 89 - .30 * 288 : 94 - .32 * 288;
    const dy = spirit ? 267 - .37 * 281 : 262 - .37 * 277;
    const x = shoulder.x + (dx * Math.cos(tilt) - dy * Math.sin(tilt)) * scale * box.width / 288 * (mirror ? -1 : 1);
    const y = shoulder.y + (dx * Math.sin(tilt) + dy * Math.cos(tilt)) * scale * box.width / 288;
    expect(Math.hypot(tip.x - x, tip.y - y)).toBeLessThan(1);
  }
});

it('lights long approaches before the attacker leaves, and waits for a stationary shot or a close blow', () => {
  expect(cue(3, 59, 59).end).toBeLessThan(110);
  expect(cue(23, 24, 24).end).toBeLessThan(110);
  expect(cue(3, 3, 59).start).toBeGreaterThan(110);
  expect(cue(43, 34, 34).start).toBeGreaterThan(110);
});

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

it('aims from the shoulder through the painted fingertip at all 64 cells, without clipping it', () => {
  for (const wide of [true, false]) {
    const box = wide ? { x: 929, y: 20, width: 211, height: 211 } : { x: 147, y: 9, width: 95, height: 95 };
    for (let i = 0; i < 64; i++) {
      const file = i % 8, rank = i >> 3;
      const end = wide ? { x: 110 + file * 82, y: 110 + rank * 74 } : { x: 48 + file * 42, y: 145 + rank * 41 };
      const { mirror, shoulder, tip, tilt, scale } = aim(box, end, wide);
      expect(mirror).toBe(!wide && file > 3);
      // Check the actual art pivot and glint, independently of the computed tip.
      const dx = wide ? (24 - 640 * .41) * 1.5 / 640 : (92 - 288 * .32) / 288;
      const dy = wide ? (203 - 427 * .51) * 1.5 / 640 : (263 - 277 * .37) / 288;
      expect(Math.abs(shoulder.x + (dx * Math.cos(tilt) - dy * Math.sin(tilt)) * scale * box.width * (mirror ? -1 : 1) - tip.x)).toBeLessThan(1);
      expect(Math.abs(shoulder.y + (dx * Math.sin(tilt) + dy * Math.cos(tilt)) * scale * box.width - tip.y)).toBeLessThan(1);
      expect(tip.y).toBeLessThan(box.y + box.height);
      expect((tip.x - shoulder.x) * (end.y - shoulder.y)).toBeCloseTo((tip.y - shoulder.y) * (end.x - shoulder.x), 4);
      expect(Math.hypot(tip.x - end.x, tip.y - end.y)).toBeLessThan(Math.hypot(shoulder.x - end.x, shoulder.y - end.y));
    }
  }
});

it('leaves the helmets in a phone file clear and bends back to the attacker', () => {
  const start = { x: 178, y: 95 }, end = { x: 179, y: 231 };
  for (const bend of [-20, 20]) {
    const beam = orderFlight(start, end, 0, bend);
    expect(beam[0]).toMatchObject(start);
    expect(beam.at(-1)).toMatchObject(end);
    expect(beam[6].x).toBe(178.5 + bend);
    expect(beam.slice(1).every((p, i) => p.y > beam[i].y && Math.abs(p.angle - beam[i].angle) < Math.PI / 2)).toBe(true);
  }
});

it('anchors the line to the star on the Spirit King’s glove across all files', () => {
  for (const wide of [true, false]) for (let i = 0; i < 64; i++) {
    const box = wide ? { x: 929, y: 20, width: 211, height: 211 } : { x: 147, y: 9, width: 95, height: 95 };
    const target = wide ? { x: 110 + i % 8 * 82, y: 110 + (i >> 3) * 74 } : { x: 48 + i % 8 * 42, y: 145 + (i >> 3) * 41 };
    const { shoulder, tip, tilt, scale, mirror } = aim(box, target, wide, true);
    const dx = wide ? (26 - .41 * 636) / 424 : (86 - .30 * 288) / 288;
    const dy = wide ? (196 - .51 * 424) / 424 : (266 - .37 * 281) / 288;
    const x = shoulder.x + (dx * Math.cos(tilt) - dy * Math.sin(tilt)) * scale * box.width * (mirror ? -1 : 1);
    const y = shoulder.y + (dx * Math.sin(tilt) + dy * Math.cos(tilt)) * scale * box.width;
    expect(Math.hypot(tip.x - x, tip.y - y)).toBeLessThan(1);
    expect(tip.y).toBeLessThan(box.y + box.height);
  }
});
