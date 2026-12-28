import { describe, expect, it } from 'vitest';
import { anySign, drawSigns, LIFT, type Signs, type Square } from './signs';

const SIZE = 72, W = SIZE * 8 + 40, H = SIZE * 8 + 60, sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
const at = (s: number): Square => { const x = 20 + (s & 7) * SIZE, y = 40 + (7 - (s >> 3)) * SIZE; return { points: [[x, y], [x + SIZE, y], [x + SIZE, y + SIZE], [x, y + SIZE]], foot: [x + SIZE / 2, y + 54] }; };
/** One grey for every stone, light or dark. */
const stone = (tone: number) => { const data = new Uint8Array(W * H * 4); for (let i = 0; i < data.length; i += 4) data.set([tone, tone, tone, 255], i); return { data }; };
function draw(signs: Partial<Signs>, tone: number | null = 130, project = at) {
  const data = new Uint8Array(W * H * 4), ground = tone === null ? undefined : stone(tone);
  drawSigns({ width: W, height: H, data, stone: ground }, { last: [], lines: [], ...signs }, project);
  const seen = (x: number, y: number) => { const i = (y * W + x) * 4, k = data[i + 3] / 255; return [0, 1, 2].map(n => data[i + n] * k + (tone ?? 130) * (1 - k)); };
  /** The dots of a square that change, as grey. */
  const greys = (name: string) => { const [[x0, y0]] = at(sq(name)).points, out: number[] = []; for (let y = y0; y < y0 + SIZE; y++) for (let x = x0; x < x0 + SIZE; x++) { const [r, g, b] = seen(x, y); out.push(.3 * r + .59 * g + .11 * b); } return out; };
  return { data, seen, greys, count: data.filter((_, i) => i % 4 === 3 && data[i] > 0).length };
}
const apart = (a: number[], b: number[]) => a.filter((v, i) => Math.abs(v - b[i]) > 24).length;

describe('the signs in the stone', () => {
  const KINDS: Record<string, Partial<Signs>> = {
    none: {}, check: { check: sq('d4') }, moved: { last: [sq('d4')] }, picked: { chosen: sq('d4') }, capture: { cues: [{ square: sq('d4'), kind: 'capture' }] },
    push: { cues: [{ square: sq('d4'), kind: 'push', to: sq('e4') }] }, both: { cues: [{ square: sq('d4'), kind: 'both', to: sq('e4') }] },
    freeze: { cues: [{ square: sq('d4'), kind: 'freeze' }] }, danger: { cues: [{ square: sq('d4'), kind: 'danger', to: sq('d8') }] },
    target: { cues: [{ square: sq('d4'), kind: 'target' }] },
    reach: { cues: [{ square: sq('d4'), kind: 'reach' }] }, looked: { cues: [{ square: sq('d4'), kind: 'looked' }] }, gives: { lines: [{ from: sq('d4'), to: sq('d8'), arc: false }] }, guards: { guards: [sq('d4')] }, wall: { walls: [sq('d4')] }, shot: { hits: [sq('d4')] },
  };
  // On a painted stone, light and dark, and as thin colour over a board that the page draws (Symbols, a phone).
  for (const [where, tone] of [['light stone', 170], ['dark stone', 80], ['a drawn board', null]] as const)
    it(`tells every sign from every other one without colour on ${where}`, () => {
      const seen = Object.entries(KINDS).map(([name, signs]) => [name, draw(signs, tone).greys('d4')] as const);
      for (const [i, [a, one]] of seen.entries()) for (const [b, two] of seen.slice(i + 1)) expect(apart(one, two), `${a} and ${b}`).toBeGreaterThan(90);
    });
  it('breaks the stone of the king in red and draws the line to the piece that gives check', () => {
    const { seen } = draw({ check: sq('e1'), lines: [{ from: sq('e8'), to: sq('e1'), arc: false }] }), red = ([r, g, b]: number[]) => r > 150 && g < 110 && b < 110;
    let king = 0; const [[x0, y0]] = at(sq('e1')).points; for (let y = y0; y < y0 + SIZE; y++) for (let x = x0; x < x0 + SIZE; x++) if (red(seen(x, y))) king++;
    expect(king).toBeGreaterThan(SIZE * SIZE * .3);
    const x = at(sq('e4')).foot[0]; for (const name of ['e3', 'e5', 'e7']) expect(red(seen(x - 1, at(sq(name)).foot[1] - 30)), name).toBe(true);
  });
  it('tells danger from an offer with rubies on the side of the attacker only', () => {
    const { greys } = draw({ cues: [{ square: sq('d4'), kind: 'danger', to: sq('d8') }] }), grey = greys('d4'), plain = draw({}).greys('d4'), half = SIZE * SIZE / 2;
    expect(apart(grey.slice(0, half), plain.slice(0, half))).toBeGreaterThan(150); expect(apart(grey.slice(half), plain.slice(half))).toBe(0);
  });
  it('keeps the warning in the corner facing the attacker when picked or flipped', () => {
    const square = sq('c4'), cues = [{ square, kind: 'danger' as const, to: sq('a2') }];
    for (const flipped of [false, true]) {
      const project = (s: number) => at(flipped ? 63 - s : s);
      const [[x, y]] = project(square).points;
      const warning = (chosen?: number) => {
        const { seen } = draw({ cues, chosen }, 130, project);
        const red: number[][] = [];
        for (let j = -LIFT; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
          const [r, g, b] = seen(x + i, y + j);
          if (r > 170 && g < 60 && b < 80) red.push([i, j]);
        }
        return red;
      };
      const dots = warning();
      expect(dots.length).toBeGreaterThan(30);
      expect(dots.every(([i, j]) => flipped ? i > 48 && j < 24 : i < 24 && j > 36)).toBe(true);
      expect(warning(square)).toEqual(dots.map(([i, j]) => [i, j - LIFT]));
    }
  });
  it('leaves air between the focus arrow and the gold step and keeps the rival target hollow', () => {
    const from = sq('f3'), to = sq('f4'), [[x, y]] = at(to).points;
    const cues = [{ square: to, kind: 'step' as const }], plain = draw({ chosen: from, cues });
    const aimed = draw({ chosen: from, cues, aim: { from, to } });
    const reach = draw({ cues: [{ square: to, kind: 'reach' }] });
    expect(apart(aimed.greys('f4'), plain.greys('f4'))).toBeGreaterThan(30);
    for (let j = 24; j <= 48; j++) for (let i = 24; i <= 48; i++)
      expect(aimed.seen(x + i, y + j)).toEqual(plain.seen(x + i, y + j));
    expect(aimed.seen(x + 36, y + 36)[0]).toBe(255);
    expect(reach.seen(x + 36, y + 36)).toEqual(reach.seen(x + 36, y + 50));
    expect(reach.seen(x + 45, y + 36)).not.toEqual(reach.seen(x + 36, y + 36));
  });
  it('fits four turquoise corners to the sloping sides and leaves the middle open', () => {
    const project = (): Square => ({ points: [[20, 20], [92, 20], [100, 84], [28, 84]], foot: [60, 68] });
    const { seen } = draw(KINDS.target, 130, project);
    const face = (x: number, y: number) => {
      const [r, g, b] = seen(x, y);
      return g > 190 && b > 160 && r < 100;
    };
    for (const y of [29, 74]) {
      const left = 20 + Math.round((y - 20) / 8);
      const dots = Array.from({ length: 72 }, (_, i) => i).filter(i => face(left + i, y));
      expect([dots[0], dots.at(-1)]).toEqual([5, 66]);
      expect(dots.every(i => i < 15 || i >= 57)).toBe(true);
    }
    expect(seen(60, 52)).toEqual(seen(60, 25));
    expect(seen(20, 74)).toEqual([130, 130, 130]);
  });
  it('places a side warning outside the round token on the 56-dot Symbols sheet', () => {
    const project = (s: number): Square => {
      const x = (s & 7) * 56, y = (7 - (s >> 3)) * 56;
      return { points: [[x, y], [x + 56, y], [x + 56, y + 56], [x, y + 56]], foot: [x + 28, y + 42] };
    };
    const square = sq('d4'), [[x, y]] = project(square).points;
    const { data, count } = draw({ cues: [{ square, kind: 'danger', to: sq('a4') }] }, null, project);
    let clear = 0;
    for (let j = 0; j < 56; j++) for (let i = 0; i < 14; i++)
      if (Math.hypot(i - 28, j - 28) >= 22 && data[((y + j) * W + x + i) * 4 + 3]) clear++;
    expect(clear).toBeGreaterThan(60);
    expect(clear).toBe(count);
  });
  it('skips whole dashes at the intermediate target and leaves the landing ring open in motion', () => {
    const from = sq('b2'), mid = sq('b3'), to = sq('b4');
    const cues = [mid, to].map(square => ({ square, kind: 'step' as const }));
    const plain = draw({ chosen: from, cues }), focus = draw({ chosen: from, cues, aim: { from, to } });
    const [[x, y]] = at(mid).points;
    for (let j = 23; j <= 49; j++) expect(focus.seen(x + 36, y + j)).toEqual(plain.seen(x + 36, y + j));
    const motion = { last: [], lines: [], aim: { from, to: mid, landing: true } };
    expect(anySign(motion)).toBe(true);
    const flight = draw(motion);
    expect(flight.seen(x + 36, y + 36)).toEqual([130, 130, 130]);
    expect(flight.seen(x + 36, y + 15)).not.toEqual([130, 130, 130]);
    expect(apart(flight.greys('b2'), draw({}).greys('b2'))).toBeGreaterThan(40);
    expect(draw({ aim: { from, to } }).count).toBe(0);
  });
  it('walks from the first square to the last, and never prints a boot under a piece', () => {
    const bone = (d: ReturnType<typeof draw>, name: string) => { const [[x0, y0]] = at(sq(name)).points; let n = 0; for (let y = y0; y < y0 + SIZE; y++) for (let x = x0; x < x0 + SIZE; x++) { const [r, g, b] = d.seen(x, y); if (r > 240 && g > 225 && b > 200) n++; } return n; };
    const free = draw({ last: [sq('a4'), sq('d4')], walks: [{ from: sq('a4'), to: sq('d4') }], busy: [sq('d4')] });
    for (const name of ['a4', 'b4', 'c4', 'd4']) expect(bone(free, name), name).toBeGreaterThan(10);
    expect(bone(free, 'e4')).toBe(0);
    expect(bone(draw({ last: [sq('a4'), sq('d4')], walks: [{ from: sq('a4'), to: sq('d4') }], busy: [sq('b4'), sq('d4')] }), 'b4')).toBe(0);
  });
  it('looks up the landing stone once for the whole search for the last print', () => {
    let reads = 0;
    const to = sq('d7'), from = sq('e7');
    draw({ walks: [{ from, to }], busy: [to] }, null, square => {
      if (square === to) reads++;
      return at(square);
    });
    // One for the path, one for the occupied square and one each for search and placement.
    expect(reads).toBeLessThanOrEqual(4);
  });
  it('lifts the chosen stone by the height that its piece stands higher', () => {
    const { data } = draw({ chosen: sq('d4') }), [[x, y]] = at(sq('d4')).points, gold = (row: number) => { const i = (row * W + x + 30) * 4; return data[i] > 240 && data[i + 1] > 190; };
    expect(gold(y + 2 - LIFT)).toBe(true);
  });
  it('closes the ring of ice round a token on every side, and leaves the token free', () => {
    const { seen } = draw({ walls: [sq('d4')] }), [[x0, y0]] = at(sq('d4')).points, x = x0 + SIZE / 2, y = y0 + SIZE / 2, stone = 130;
    for (let turn = 0; turn < 32; turn++) { const a = turn / 16 * Math.PI; let ice = 0; for (let r = SIZE * .3; r < SIZE * .5; r++) if (Math.abs(seen(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r))[1] - stone) > 40) ice++; expect(ice, String(turn)).toBeGreaterThan(3); }
    for (let r = 0; r < SIZE * .3; r++) expect(seen(Math.round(x + r), y)[1]).toBe(stone);
  });
  it('stays on its own square, and draws nothing when there is no sign', () => {
    expect(draw({}).count).toBe(0);
    for (const kind of ['check', 'moved', 'capture', 'freeze', 'danger', 'target', 'wall', 'shot']) expect(apart(draw(KINDS[kind]).greys('c4'), draw({}).greys('c4')), kind).toBe(0);
  });
});
