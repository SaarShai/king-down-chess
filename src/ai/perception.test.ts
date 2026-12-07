import { afterEach, describe, expect, it } from 'vitest';
import { A, M, P, legalMoves, makeMove, typeOf, type Move } from '../rules/engine';
import { POWERS_BALANCED, setRules } from '../rules/rules';
import { fromFen } from '../rules/setup';
import { mulberry32 } from '../gauntlet/rng';
import { FEEL_PROFILES, feelSelect, type ScoredCandidate } from './feel';
import { ATTENTION, LONG_SWAP, MOTIFS, moveMotif, perceive, threatMotif } from './perception';

afterEach(() => setRules());

const motifs = (fen: string) => {
  setRules(POWERS_BALANCED);
  const pos = fromFen(fen);
  return { pos, moves: legalMoves(pos) };
};

describe('hard kinds of move', () => {
  it('names an Archer shot, a Beast bite of two or more and a long Maester swap', () => {
    const shot = motifs('4k3/8/8/8/3p4/8/3A4/4K3 w - - 0 1');
    const shots = shot.moves.filter(m => typeOf(shot.pos.board[m.from]) === A && m.from === m.to && m.captures.length);
    expect(shots.length).toBeGreaterThan(0);
    for (const m of shots) expect(moveMotif(shot.pos, m)).toBe('archerShot');
    expect(shot.moves.filter(m => !m.captures.length).every(m => moveMotif(shot.pos, m) === undefined)).toBe(true);

    const bite = motifs('4k3/8/8/2ppp3/3S4/8/8/4K3 w - - 0 1');
    const chains = bite.moves.filter(m => m.captures.length >= 2);
    expect(chains.length).toBeGreaterThan(0);
    for (const m of chains) expect(moveMotif(bite.pos, m)).toBe('beastBite');

    const swap = motifs('4k3/8/8/8/8/8/8/M2RK3 w - - 0 1');
    const swaps = swap.moves.filter(m => m.swap && typeOf(swap.pos.board[m.from]) === M);
    for (const m of swaps) {
      const far = Math.max(Math.abs((m.from & 7) - (m.to & 7)), Math.abs((m.from >> 3) - (m.to >> 3))) >= LONG_SWAP;
      expect(moveMotif(swap.pos, m)).toBe(far ? 'longSwap' : undefined);
    }
  });

  it('finds a move that hangs a piece to an Archer shot only', () => {
    const { pos, moves } = motifs('4k3/8/8/3a4/8/8/8/1R2K3 w - - 0 1');
    const hangs = moves.filter(m => threatMotif(pos, m) === 'archerShot');
    expect(hangs.length).toBeGreaterThan(0);
    expect(moves.some(m => threatMotif(pos, m) === undefined)).toBe(true);
    for (const m of hangs) {
      const after = makeMove(pos, m), replies = legalMoves(after);
      const shotAt = new Set(replies.filter(r => moveMotif(after, r) === 'archerShot').flatMap(r => r.captures));
      const plainAt = new Set(replies.filter(r => moveMotif(after, r) === undefined).flatMap(r => r.captures));
      expect([...shotAt].some(s => !plainAt.has(s) && typeOf(after.board[s]) !== P)).toBe(true);
    }
  });
});

describe('perception rolls', () => {
  it('reads the stream twice for each row, and a plain row is always seen', () => {
    let reads = 0;
    const rng = () => { reads++; return 0.99; };
    const rows = [{}, { motif: 'archerShot' as const }, { threat: 'beastBite' as const }];
    const seen = perceive(ATTENTION.beginner, rows, rng);
    expect(reads).toBe(6);
    expect(seen.map(s => [s.hidden, s.trap])).toEqual([[false, false], [true, false], [false, true]]);
    expect(perceive(ATTENTION.casual, rows, () => 0).every(s => !s.hidden && !s.trap)).toBe(true);
  });

  it('gives Friendly less attention than Focused on each kind, and none to Fierce or Sovereign Boss', () => {
    for (const m of MOTIFS) {
      expect(ATTENTION.beginner[m]).toBeLessThan(ATTENTION.casual[m]);
      expect(ATTENTION.casual[m]).toBeLessThan(1);
    }
    expect(FEEL_PROFILES.club.attention).toBeUndefined();
    expect(FEEL_PROFILES.strong.attention).toBeUndefined();
    expect(FEEL_PROFILES.beginner.attention).toBe(ATTENTION.beginner);
    expect(FEEL_PROFILES.casual.attention).toBe(ATTENTION.casual);
  });
});

describe('feelSelect with perception', () => {
  const row = (score: number, extra: Partial<ScoredCandidate<string>> = {}): ScoredCandidate<string> =>
    ({ move: `m${score}`, score, bound: 'exact', ...extra });
  const noSlip = { ...FEEL_PROFILES.beginner, slip: 0, temperature: 1, openingTemperature: 1 };

  it('plays the best move it sees when the best move is hidden', () => {
    const rows = [row(300, { hidden: true }), row(100), row(20)];
    const choice = feelSelect(rows, noSlip, mulberry32(1));
    expect(choice.index).toBe(1);
    expect(choice.loss).toBe(200);
    expect(choice.reason).toBe('blindSpot');
  });

  it('keeps the card rule against the true best: a hidden best never makes a card play a burn', () => {
    const rows = [row(300, { hidden: true }), row(100, { spends: true, group: 'card/0/1' }), row(95)];
    for (let seed = 1; seed < 200; seed++) {
      const choice = feelSelect(rows, noSlip, mulberry32(seed));
      expect(choice.candidate.spends).toBeFalsy();
    }
  });

  it('lets a trap look as good as the best, inside the slip band only', () => {
    const trap = row(150, { trap: true }), far = row(-200, { trap: true });
    const picks = new Set<number>();
    for (let seed = 1; seed < 400; seed++) picks.add(feelSelect([row(200), trap, far], { ...FEEL_PROFILES.beginner, slip: 0 }, mulberry32(seed)).index);
    expect(picks.has(1)).toBe(true);
    expect(picks.has(2)).toBe(false);
  });

  it('puts a slip on a trap when one is in the band', () => {
    const always = { ...FEEL_PROFILES.beginner, slip: 1 };
    for (let seed = 1; seed < 100; seed++) {
      const c = feelSelect([row(400), row(300), row(250, { trap: true }), row(200)], always, mulberry32(seed));
      expect(c.index).toBe(2);
      expect(c.reason).toBe('blindSpot');
    }
  });

  it('chooses exactly as before when no row carries a perception flag', () => {
    const before = (rows: ScoredCandidate<string>[], seed: number) => feelSelect(rows, FEEL_PROFILES.beginner, mulberry32(seed));
    const plain = [row(120), row(100, { style: 1 }), row(60), row(-40), row(10, { spends: true, group: 'g' })];
    const flagged = plain.map(r => ({ ...r, hidden: false, trap: false }));
    for (let seed = 1; seed < 300; seed++) {
      const x = before(plain, seed), y = before(flagged, seed);
      expect([y.index, y.loss, y.reason]).toEqual([x.index, x.loss, x.reason]);
    }
  });

  it('never gives up a forced mate, also when it is hidden', () => {
    const c = feelSelect([row(100_000 - 3, { hidden: true }), row(50)], noSlip, mulberry32(3));
    expect(c.reason).toBe('forcedMate');
  });
});

export type { Move };
