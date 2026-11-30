import { describe, expect, it } from 'vitest';
import { A, B, G, K, L, N, P, Q, R, S } from '../../rules/engine';
import { DEFAULT_INTRO, introOptionOf, introPlays, planIntro, RISE_REST_S, RISE_UPRIGHT_S } from './PaperIntro';

// The King Down start: a Rook, Archer, Paladin, Queen, King, Guard, Knight, Beast court and two pawn lines.
const BACK = [R, A, L, Q, K, G, N, S];
function start(): number[] {
  const board = Array(64).fill(0);
  for (let f = 0; f < 8; f++) { board[f] = BACK[f]; board[8 + f] = P; board[48 + f] = P | 16; board[56 + f] = BACK[f] | 16; }
  return board;
}
const occupied = (board: number[]) => board.flatMap((v, sq) => (v ? [sq] : []));
const max = (m: Map<number, number>) => Math.max(...m.values());
const min = (m: Map<number, number>) => Math.min(...m.values());

describe('the start-of-game pop-up scheduler', () => {
  it('reads ?intro= and falls back to Royal Unfurl, the default', () => {
    expect(DEFAULT_INTRO).toBe('c');
    expect(introOptionOf('?intro=b')).toBe('b');
    expect(introOptionOf('?board=paper&intro=C')).toBe('c');
    expect(introOptionOf('?intro=d&x=1')).toBe('d');
    expect(introOptionOf('?intro=a')).toBe('a');                    // the QA switch: no pop-up
    expect(introOptionOf('?intro=z')).toBe('c');
    expect(introOptionOf('')).toBe('c');
    expect(introOptionOf(undefined)).toBe('c');
  });

  it('plays on a new game only (ply 0): never on a resumed save, for ?intro=a or with motion off', () => {
    expect(introPlays(introOptionOf(''), 0)).toBe(true);
    expect(introPlays('c', 1)).toBe(false);
    expect(introPlays('c', 12)).toBe(false);
    for (const option of ['b', 'd'] as const) { expect(introPlays(option, 0)).toBe(true); expect(introPlays(option, 3)).toBe(false); }
    expect(introPlays('a', 0)).toBe(false);
    expect(introPlays('c', 0, false)).toBe(false);
  });

  it('the default Royal Unfurl stands the start position in 1.23 s and rests by 2.02 s', () => {
    const plan = planIntro(DEFAULT_INTRO, start());
    expect(plan.option).toBe('c');
    expect(plan.uprightS).toBeCloseTo(1.233, 3);
    expect(plan.restS).toBeCloseTo(2.02, 3);
    expect(plan.lifts).toHaveLength(2);
  });

  it('a: no plan at all (every card stands at once)', () => {
    const plan = planIntro('a', start());
    expect(plan.delays.size).toBe(0);
    expect(plan.cues).toEqual([]);
    expect(plan.lifts).toEqual([]);
    expect(plan.uprightS).toBe(0);
    expect(plan.restS).toBe(0);
  });

  it('b, c and d give every card a delay, start at once and stand by their target length', () => {
    const board = start();
    for (const [option, target] of [['b', 0.85], ['c', 1.25], ['d', 1.05]] as const) {
      const plan = planIntro(option, board);
      expect([...plan.delays.keys()].sort((x, y) => x - y)).toEqual(occupied(board));
      expect(min(plan.delays)).toBeLessThanOrEqual(0.05);           // the first card moves at once
      expect(plan.uprightS).toBeCloseTo(max(plan.delays) + RISE_UPRIGHT_S, 3);
      expect(Math.abs(plan.uprightS - target)).toBeLessThan(0.05);
      expect(plan.restS).toBeGreaterThanOrEqual(max(plan.delays) + RISE_REST_S - 1e-6);
      expect(plan.restS).toBeLessThan(2.4);
      for (let i = 1; i < plan.cues.length; i++) expect(plan.cues[i].at).toBeGreaterThan(plan.cues[i - 1].at);
      expect(plan.cues.length).toBeLessThanOrEqual(16);                // one flap a stage, not one a card
      for (const c of plan.cues) { expect(Math.abs(c.pan)).toBeLessThanOrEqual(0.6); expect(c.size).toBeGreaterThan(0); expect(c.size).toBeLessThanOrEqual(1); }
    }
  });

  it('b: Light and Dark mirror, the back ranks rise before the pawns, the centre files before the flanks', () => {
    const plan = planIntro('b', start()), d = plan.delays;
    for (let sq = 0; sq < 16; sq++) expect(d.get(sq)).toBe(d.get(sq ^ 56));
    for (let f = 0; f < 8; f++) for (let g = 0; g < 8; g++) expect(d.get(f)!).toBeLessThan(d.get(8 + g)!);
    expect(d.get(3)).toBe(d.get(4));
    expect(d.get(4)!).toBeLessThan(d.get(5)!);
    expect(d.get(5)!).toBeLessThan(d.get(0)!);
    expect(plan.lifts).toEqual([]);
  });

  it('c: the Kings rise first with a hero lift, the court unfurls outward from them, the pawns rise last', () => {
    const board = start(), plan = planIntro('c', board), d = plan.delays;
    const kings = [4, 60], pawns = occupied(board).filter(sq => (board[sq] & 15) === P);
    const court = occupied(board).filter(sq => !kings.includes(sq) && !pawns.includes(sq));
    for (const k of kings) for (const sq of court) expect(d.get(k)!).toBeLessThan(d.get(sq)!);
    for (const sq of court) for (const p of pawns) expect(d.get(sq)!).toBeLessThan(d.get(p)!);
    expect(d.get(3)).toBe(d.get(5));                     // d1 and f1 flank the King together
    expect(d.get(3)!).toBeLessThan(d.get(1)!);           // then outward to the b-file
    expect(d.get(1)!).toBeLessThan(d.get(0)!);
    expect(plan.lifts.map(l => l.square).sort((x, y) => x - y)).toEqual(kings);
    for (const l of plan.lifts) { expect(l.at).toBeGreaterThan(d.get(l.square)!); expect(l.until).toBeGreaterThan(l.at); expect(l.until).toBeLessThan(plan.restS); }
    expect(plan.cues[0].size).toBeGreaterThan(plan.cues.at(-1)!.size);   // the Kings' flap is the big one
  });

  it('c: finds each King by its type, wherever an arrangement puts it', () => {
    const board = Array(64).fill(0);
    board[1] = K; board[0] = R; board[7] = B; board[9] = P;   // Light King on b1
    board[62] = K | 16; board[61] = Q | 16; board[56] = N | 16;  // Dark King on g8
    const d = planIntro('c', board).delays;
    expect(d.get(1)!).toBeLessThan(d.get(0)!);
    expect(d.get(0)!).toBeLessThan(d.get(7)!);              // a1 is one file from the King, h1 six
    expect(d.get(61)!).toBeLessThan(d.get(56)!);            // f8 next to the King, a8 far
    expect(d.get(9)!).toBeGreaterThan(d.get(7)!);           // the pawn still rises last
  });

  it('d: one diagonal sweep from a1 to h8', () => {
    const board = start(), d = planIntro('d', board).delays;
    const diag = (sq: number) => (sq & 7) + (sq >> 3);
    for (const a of occupied(board)) for (const b of occupied(board)) {
      if (diag(a) < diag(b)) expect(d.get(a)!).toBeLessThan(d.get(b)!);
      if (diag(a) === diag(b)) expect(d.get(a)).toBe(d.get(b));
    }
    expect(d.get(0)).toBe(min(d));
    expect(d.get(63)).toBe(max(d));
  });

  it('the fast pace scales the whole plan; an empty board has none', () => {
    const slow = planIntro('d', start()), fast = planIntro('d', start(), 0.55);
    expect(max(fast.delays)).toBeCloseTo(max(slow.delays) * 0.55, 3);
    expect(fast.uprightS).toBeLessThan(slow.uprightS);
    expect(planIntro('c', Array(64).fill(0)).delays.size).toBe(0);
  });
});
