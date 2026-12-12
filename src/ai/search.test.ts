import { describe, expect, it, vi } from 'vitest';
import {
  BLACK, Color, Move, POWERS_BALANCED, Position, Q, R, WHITE, colorOf, isAttacked, legalMoves, makeMove, parseKings, parseSq, piece, setRules, status, typeOf,
} from '../rules/engine';
import { fromFen, randomBackRank, startPosition, toLan } from '../rules/setup';
import { MATE, VALUES, evaluate, leafPowers, probeApply, probeLegalAfter, probeRootScore, quiesceScore, resetSearchState, search, setEvaluator, setPowerHold } from './search';
import { positionKey } from '../rules/position-key';
import { setDesignValue, setPieceValues, withEvaluatorTrace } from './eval';
import { PRESETS, specOf } from '../workshop/model';

const MID = '1sakg1l1/1p1pppq1/3b4/r1p3p1/p1PPB1Pp/4P2P/PP1GQP2/RSAKL3 w - - 0 13';

it('keeps fixed moves and scores under default rules', () => {
  setRules();
  // Values come from the search before the double first turn fix.
  const cases = [
    [MID, 'Ac1-c2', 30],
    ['k7/8/5p2/3pp3/2nS4/8/8/6K1 w - - 0 1', 'Sd4xc4xd5', 372],
    ['3r3k/8/8/8/8/8/3Q4/4K3 w - - 0 1', 'Qd2xd8', 914],
    ['7k/8/8/8/8/8/7r/K7 b - - 0 1', 'Kh8-g7', 518],
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1', 'Nb1-c3', 46],
  ] as const;
  for (const [fen, move, score] of cases) {
    resetSearchState();
    const pos = fromFen(fen), result = search(pos, { maxDepth: 3 });
    expect(result.move).not.toBeNull();
    expect({ move: toLan(pos, result.move!), score: result.score }, fen).toEqual({ move, score });
  }
});

it('finds rook attacks after a promotion or a drop on a board with only kings and pawns', () => {
  try {
    setRules({ ...POWERS_BALANCED, hands: [['Salvation'], []], kings: [null, null] });
    for (const [fen, square] of [
      ['7k/P7/8/8/8/8/8/K7 w - - 0 20', 'a8'],
      ['7k/8/8/8/8/8/P7/K7 w - - 0 20 lR', 'h1'],
    ]) {
      const pos = fromFen(fen);
      const move = legalMoves(pos).find(m => (m.promo === R || m.drop === R) && m.to === parseSq(square))!;
      expect(move, fen).toBeDefined();
      const next = makeMove(pos, move);
      expect(isAttacked(next.board, parseSq('h8'), WHITE)).toBe(true);
      expect(probeLegalAfter(pos, move)).toEqual(legalMoves(next));
    }
  } finally { setRules(); }
});

it('keeps Reaver capture-and-step replies at the capture horizon', () => {
  setRules();
  try {
    const fen = '7k/6b1/4pN2/3r4/8/2V5/8/K7 b - - 0 20';
    const pos = fromFen(fen);
    const bishop = legalMoves(pos).find(m => toLan(pos, m) === 'Bg7xf6')!;
    expect(bishop).toBeDefined();
    const after = makeMove(pos, bishop);
    const replies = legalMoves(after).map(m => toLan(after, m));
    expect(replies).toEqual(expect.arrayContaining(['Vc3xd5-e5', 'Vc3xd5-d4']));
    // Without the two replies the capture search stands pat at -502 here.
    expect(quiesceScore(after)).toBe(-419);
    resetSearchState();
    const result = search(pos, { maxDepth: 1 });
    // 478 before the merge; the Reaver's Day-0 table (syncAutoTables) adds 1 (with a zero table it is 478 again).
    expect({ move: toLan(pos, result.move!), score: result.score }).toEqual({ move: 'Rd5-a5', score: 479 });
  } finally { setRules(); resetSearchState(); }
});

describe('double first turn', () => {
  it('finds mate across both moves at the root', () => {
    setRules({ secondPlayerDoubleFirstTurn: true });
    try {
      resetSearchState();
      const pos = fromFen('8/8/8/8/8/8/2k4r/K7 b - - 0 1');
      const result = search(pos, { maxDepth: 1 });
      expect(toLan(pos, result.move!)).toBe('Kc2-b3');
      expect(result.score).toBe(MATE - 2);
      const next = makeMove(pos, result.move!);
      expect(next.turn).toBe(BLACK);
      const reply = search(next, { maxDepth: 1 });
      expect(status(makeMove(next, reply.move!))).toBe('checkmate');
    } finally { setRules(); resetSearchState(); }
  });

  it('finds mate across both moves below the root', () => {
    setRules({ secondPlayerDoubleFirstTurn: true });
    try {
      resetSearchState();
      const pos = fromFen('8/8/8/8/8/2k5/7r/K7 w - - 0 1');
      const result = search(pos, { maxDepth: 2 });
      expect(toLan(pos, result.move!)).toBe('Ka1-b1');
      expect(result.score).toBe(-MATE + 3);
    } finally { setRules(); resetSearchState(); }
  });

  it('keeps the opening move at the capture horizon', () => {
    setRules({ secondPlayerDoubleFirstTurn: true });
    try {
      resetSearchState();
      const pos = fromFen('7k/8/8/3Q4/4r3/8/8/K7 w - - 0 1');
      const rootMoves = legalMoves(pos).filter(m => m.from === parseSq('a1') && m.to === parseSq('b1'));
      expect(rootMoves).toHaveLength(1);
      // Black first moves the rook onto the queen's line, then takes the queen.
      expect(search(pos, { maxDepth: 1, rootMoves }).score).toBeLessThan(-400);
    } finally { setRules(); resetSearchState(); }
  });

  it('keeps the score sign across both opening captures', () => {
    setRules({ secondPlayerDoubleFirstTurn: true });
    try {
      const pos = fromFen('7k/8/8/3RQ3/4r3/8/8/K7 b - - 0 1');
      const first = legalMoves(pos).find(m => m.captures.includes(parseSq('e5')))!;
      const next = makeMove(pos, first);
      const second = legalMoves(next).find(m => m.captures.includes(parseSq('d5')))!;
      const after = makeMove(next, second);
      expect(next.turn).toBe(BLACK);
      expect(after.turn).toBe(WHITE);
      expect(quiesceScore(pos)).toBe(-quiesceScore(after));
    } finally { setRules(); resetSearchState(); }
  });
});

const same = (a: Move, b: Move): boolean =>
  a.from === b.from && a.to === b.to && !!a.swap === !!b.swap && !!a.selfRemove === !!b.selfRemove &&
  a.promo === b.promo && a.captures.length === b.captures.length && a.captures.every((c, i) => c === b.captures[i]) &&
  // Under `ogreMode: 'repel'` every shove from one square shares `from` and `to`, so the shove is
  // the only thing that tells two of them apart.
  a.shove?.from === b.shove?.from && a.shove?.to === b.shove?.to;

const best = (fen: string, timeMs = 500) => {
  const pos = fromFen(fen);
  const res = search(pos, { timeMs });
  expect(res.move, `no move for ${fen}`).not.toBeNull();
  expect(legalMoves(pos).some(m => same(m, res.move!)), `illegal move ${toLan(pos, res.move!)}`).toBe(true);
  return { pos, res, after: makeMove(pos, res.move!), lan: toLan(pos, res.move!) };
};

describe('mate finding', () => {
  it('mates in one with a queen', () => {
    const { res, after, lan } = best('7k/8/6K1/8/8/8/8/1Q6 w - - 0 1');
    expect([lan, status(after)]).toEqual(['Qb1-b8', 'checkmate']);
    expect(res.score).toBeGreaterThanOrEqual(MATE - 1);
  });

  it('mates in one with an archer, whose check cannot be blocked', () => {
    const { res, after, lan } = best('7k/5K2/5N2/7A/8/8/8/8 w - - 0 1');
    expect([lan, status(after)]).toEqual(['Ah5-h6', 'checkmate']);
    expect(res.score).toBeGreaterThanOrEqual(MATE - 1);
  });

  it('mates in two and prefers the shorter mate', () => {
    const { res, after } = best('7k/8/6K1/8/8/8/8/6Q1 w - - 0 1');
    // MATE - 3 is "mate on my second move"; anything longer would score lower.
    expect(res.score).toBe(MATE - 3);
    expect(status(after)).toBe('playing');
    const reply = search(after, { timeMs: 300 });
    const mate = search(makeMove(after, reply.move!), { timeMs: 300 });
    expect(status(makeMove(makeMove(after, reply.move!), mate.move!))).toBe('checkmate');
  });

  it('wins a beast chain instead of a single capture', () => {
    const fen = 'k7/8/5p2/3pp3/2nS4/8/8/6K1 w - - 0 1';
    setRules({ beastChainMax: 0 });
    try {
      const { res, lan } = best(fen);
      expect(lan).toBe('Sd4xc4xd5xe5xf6');
      expect(res.move!.captures.length).toBe(4);
      resetSearchState();
      expect(search(fromFen(fen), { maxDepth: 3 }).score).toBe(473);
    } finally { setRules(); }
  });
});

describe('does not hang the queen', () => {
  it('leaves a king-defended pawn alone', () => {
    const { res, after } = best('4k3/3p4/8/8/8/8/3Q4/4K3 w - - 0 1');
    expect(res.move!.captures).not.toContain(parseSq('d7'));
    expect(after.board.indexOf(piece(Q, WHITE))).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeGreaterThan(500);
  });

  it('moves an attacked queen somewhere safe', () => {
    const { after } = best('4k3/8/8/8/8/2n5/8/3QK3 w - - 0 1');
    const q = after.board.indexOf(piece(Q, WHITE));
    expect(q).toBeGreaterThanOrEqual(0);
    expect(isAttacked(after.board, q, BLACK)).toBe(false);
  });

  it('takes a free rook when there is one', () => {
    const { lan } = best('3r3k/8/8/8/8/8/3Q4/4K3 w - - 0 1');
    expect(lan).toBe('Qd2xd8');
  });
});

describe('evaluation', () => {
  it('is mirror-symmetric: the same position with the colours and ranks flipped scores the same', () => {
    const flip = (pos: Position): Position => {
      const board = new Uint8Array(64);
      for (let s = 0; s < 64; s++) {
        const p = pos.board[s];
        if (p) board[s ^ 56] = typeOf(p) | ((colorOf(p) ^ 1) << 4);
      }
      return { board, turn: (pos.turn ^ 1) as Color, halfmove: pos.halfmove, ply: pos.ply };
    };
    const fens = [
      MID,
      'k7/8/5p2/3pp3/2nS4/8/8/6K1 w - - 0 1',
      '4k3/3p4/8/8/8/8/3Q4/4K3 b - - 0 1',
      'r1bq1rk1/pp2ppbp/2np1np1/8/2BNP3/2N1B3/PPP2PPP/R2Q1RK1 w - - 0 1',
    ];
    for (const fen of fens) {
      const pos = fromFen(fen);
      expect([fen, evaluate(flip(pos))]).toEqual([fen, evaluate(pos)]);
    }
  });
});

describe('draw awareness', () => {
  it('avoids a repetition while it is winning', () => {
    const pos = fromFen('7k/8/8/8/8/8/6Q1/K7 w - - 10 1');
    const plain = search(pos, { timeMs: 300 });
    // Tell the search that the position this move reaches has already been on the board.
    const repeat = positionKey(makeMove(pos, plain.move!));
    const avoid = search(pos, { timeMs: 300, history: [repeat] });
    expect(same(avoid.move!, plain.move!)).toBe(false);
    expect(positionKey(makeMove(pos, avoid.move!))).not.toBe(repeat);
    expect(avoid.score).toBeGreaterThan(500); // still playing for the win, not settling for 0
  });
});

describe('fixed depth', () => {
  it('ignores the clock and repeats itself exactly after resetSearchState', () => {
    const pos = fromFen(MID);
    resetSearchState();
    const a = search(pos, { maxDepth: 4 });
    resetSearchState();
    const b = search(pos, { maxDepth: 4 });
    expect([toLan(pos, b.move!), b.score, b.depth, b.nodes]).toEqual([toLan(pos, a.move!), a.score, a.depth, a.nodes]);
    expect(a.depth).toBe(4);
  });
});

describe('self-play', () => {
  it('plays 40 games of up to 120 plies without an illegal move or an exception', () => {
    let seed = 20260913;
    const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    let plies = 0;
    for (let game = 0; game < 40; game++) {
      let pos = startPosition(randomBackRank(rng));
      const seen: number[] = [positionKey(pos)];
      for (let ply = 0; ply < 120 && status(pos) === 'playing'; ply++) {
        const res = search(pos, { maxDepth: 2, nodeBudget: 48, history: seen });
        expect(res.move, `game ${game} ply ${ply}: no move`).not.toBeNull();
        const legal = legalMoves(pos);
        expect(legal.some(m => same(m, res.move!)), `game ${game} ply ${ply}: ${toLan(pos, res.move!)} is not legal`).toBe(true);
        pos = makeMove(pos, res.move!);
        seen.push(positionKey(pos));
        plies++;
      }
    }
    expect(plies).toBeGreaterThan(40 * 20); // games should not be dying instantly
  }, 300_000);
});


describe('MultiPV', () => {
  it('reports a second-best root score without changing the best move', () => {
    const pos = fromFen('7k/8/8/8/8/8/PPP5/K1R4r w - - 0 1');
    resetSearchState();
    const plain = search(pos, { maxDepth: 3 });
    resetSearchState();
    const multi = search(pos, { maxDepth: 3, multiPv: 2 });
    expect(multi.move && toLan(pos, multi.move)).toBe(plain.move && toLan(pos, plain.move));
    expect(multi.score).toBe(plain.score);
    expect(typeof multi.second).toBe('number');
    expect(multi.second!).toBeLessThanOrEqual(multi.score);
    expect(plain.second).toBeUndefined();          // off by default
  });

  it('gives no second score when there is only one legal move', () => {
    resetSearchState();
    const only = search(fromFen('7k/8/8/8/8/8/5PPP/6rK w - - 0 1'), { maxDepth: 2, multiPv: 2 });
    expect(only.second).toBeUndefined();
  });
});


/**
 * The lab pieces (2026-09-14). Both smokes are one-movers for a human and need the search to look
 * past a quiet move, which is what makes them worth running at all.
 */
describe('ogre and catapult', () => {
  it('lobs over the pawn screen to win the queen', () => {
    const { lan, res } = best('7k/8/q7/8/8/p7/8/C6K w - - 0 1');
    expect(lan).toBe('Ca1*a6');
    // A queen up and a pawn down, so the score is positive; the absolute value is mostly king table.
    expect(res.score).toBeGreaterThan(100);
  });

  it('repels its own pawn aside to discover a check and fork the rook with it', () => {
    setRules({ ogreMode: 'repel' });
    try {
    // Od4>e4-f4 opens the e-file onto the black king and the pawn lands attacking g5. Every answer
    // to the check loses the rook, and nothing else in the position wins material at all.
    const { lan, res } = best('4k3/8/8/6r1/3OP3/8/8/4R2K w - - 0 1', 1500);
    expect(lan).toBe('Od4>e4-f4');
    expect(res.score).toBeGreaterThan(300);
    } finally { setRules(); resetSearchState(); }
  });
});

describe('root moves', () => {
  it('searches only the given root moves', () => {
    setRules({ ...POWERS_BALANCED, kings: parseKings('flame:strike,none') });
    try {
      const pos = fromFen('2b4k/2P3pp/2R5/8/8/8/8/K7 w - - 0 1');
      expect(toLan(pos, search(pos, { maxDepth: 2 }).move!)).toBe('Rc6-e8!'); // the Strike mates
      const plain = legalMoves(pos).filter(m => !m.power);
      const res = search(pos, { maxDepth: 2, rootMoves: plain });
      expect(plain.some(m => same(m, res.move!))).toBe(true);
    } finally { setRules(); }
  });
});

describe('root temperature (opening variety)', () => {
  it('changes nothing when off, and samples inside the band when on', () => {
    const pos = fromFen(MID);
    resetSearchState();
    const a = search(pos, { maxDepth: 3 });
    resetSearchState();
    const b = search(pos, { maxDepth: 3 });
    expect(toLan(pos, a.move!)).toBe(toLan(pos, b.move!)); // deterministic without temperature

    // Sampling picks uniformly among the moves within the band, so rng 0 is the first candidate in
    // generation order, not necessarily the best move: the guarantee is the score, not the index.
    for (const r of [0, 0.5, 0.999]) {
      resetSearchState();
      const sampled = search(pos, { maxDepth: 3, temperature: 40, rng: () => r });
      expect(sampled.move).not.toBeNull();
      expect(legalMoves(pos).some(m => toLan(pos, m) === toLan(pos, sampled.move!))).toBe(true);
      expect(sampled.score).toBeGreaterThanOrEqual(a.score - 40); // never leaves the band
      expect(sampled.score).toBeLessThanOrEqual(a.score);
    }
  }, 20_000);
});

describe('self-play with a design (ticket 17)', () => {
  it('plays 6 short games with a design in T, with its judge worth, without an illegal move or an exception', () => {
    const designs = [
      specOf({ ...PRESETS.find(p => p.key === 'bishop')!, rules: [{ when: { on: 'zone', zone: 'capital' }, does: { a: 'movesLike', as: 'queen' } }] }),
      specOf({ ...PRESETS.find(p => p.key === 'knight')!, rules: [{ when: { on: 'near', who: 'king' }, does: { a: 'cannotBeTaken', by: 'pawns' } }, { when: { on: 'takes' }, does: { a: 'chain' } }] }),
      specOf({ ...PRESETS.find(p => p.key === 'maester')!, rules: [{ when: { on: 'afterFirstCapture' }, does: { a: 'movesLike', as: 'rook' } }, { when: { on: 'always' }, does: { a: 'push', then: 'follow' } }] }),
    ];
    let seed = 20261011, plies = 0;
    const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    try {
      for (let game = 0; game < 6; game++) {
        const design = designs[game % designs.length];
        setRules({ design });
        setDesignValue(design);
        const back = randomBackRank(rng), i = back.indexOf('K') ? 0 : 1;
        let pos = startPosition(back.slice(0, i) + 'T' + back.slice(i + 1));
        const seen: number[] = [positionKey(pos)];
        for (let ply = 0; ply < 40 && status(pos) === 'playing'; ply++) {
          const res = search(pos, { maxDepth: 2, nodeBudget: 48, history: seen });
          expect(res.move, `game ${game} ply ${ply}: no move`).not.toBeNull();
          expect(legalMoves(pos).some(m => same(m, res.move!)), `game ${game} ply ${ply}: ${toLan(pos, res.move!)} is not legal`).toBe(true);
          pos = makeMove(pos, res.move!);
          seen.push(positionKey(pos));
          plies++;
        }
      }
    } finally { setRules(); setPieceValues(); }
    expect(plies).toBeGreaterThan(6 * 10);
  }, 120_000);
});

it('stops at one charged node and leaves ungraded root alternatives', () => {
  setRules();
  resetSearchState();
  const pos = fromFen('4k3/7p/8/8/8/8/7P/4K3 w - - 0 1');
  const result = search(pos, { maxDepth: 2, multiPv: 2, nodeBudget: 1, history: [123] });
  expect(result.nodes).toBe(1);
  expect(result.depth).toBe(0);
  expect(result.incomplete).toBe(true);
  expect(result.alternatives?.length).toBe(legalMoves(pos).length);
  expect(result.alternatives?.every(a => a.score === null && a.depth === 0 && a.history[0] === 123)).toBe(true);
});

it.each([WHITE, BLACK] as const)('sets Salvation apart from Sacrifice and the other side for side %i', side => {
  const lost = new Array<number>(32).fill(0);
  lost[R] = lost[16 + R] = 1;
  const pos = { ...fromFen('4k3/7p/8/8/8/8/7P/4K3 w - - 0 1'), turn: side, lost };
  const values = { sacrificeShare: 0.35, salvationShare: 0.5 };
  const higher = { salvationShare: 0.95 };
  const sides = side === WHITE ? [higher, undefined] as const : [undefined, higher] as const;
  try {
    setRules({ ...POWERS_BALANCED, hands: [['Sacrifice'], ['Sacrifice']] });
    setPowerHold(values, sides);
    expect(leafPowers(pos).term).toBe(0);
    setRules({ ...POWERS_BALANCED, hands: [['Sacrifice', 'Salvation'], ['Sacrifice', 'Salvation']] });
    expect(leafPowers(pos).term).toBe(Math.round(0.95 * VALUES[R]) - Math.round(0.5 * VALUES[R]));
    expect(leafPowers({ ...pos, turn: (side ^ 1) as Color }).term).toBe(-leafPowers(pos).term);
  } finally { setPowerHold(); setRules(); }
});

it('keeps the last full depth, stamps the attempted grades and leaves warm tables intact', () => {
  setRules();
  const pos = fromFen('4k3/7p/8/8/8/8/7P/4K3 w - - 0 1');
  const history = [positionKey(makeMove(pos, legalMoves(pos)[0]))];
  const opts = { maxDepth: 1, multiPv: 2, history } as const;
  const before = structuredClone(pos);
  resetSearchState();
  const full = search(pos, opts);
  resetSearchState();
  const capped = search(pos, { ...opts, maxDepth: 2, nodeBudget: full.charged! + 1 });
  expect(capped).toMatchObject({ move: full.move, score: full.score, depth: 1, second: full.second,
    nodes: full.nodes + 1, charged: full.charged! + 1, incomplete: true });
  expect(capped.alternatives?.some(row => row.score === null)).toBe(true);
  for (const row of capped.alternatives ?? []) {
    expect(row).toMatchObject({ history, position: positionKey(pos), halfmove: pos.halfmove,
      ply: pos.ply, budget: { maxDepth: 2, nodeBudget: full.charged! + 1, powerPlies: 2 }, evaluator: 'linear' });
  }
  expect(pos).toEqual(before);
  expect(search(pos, opts)).toEqual(full);
});

it('stamps the effective fallback evaluator for a multi-line root', () => {
  setRules();
  resetSearchState();
  setEvaluator('residual');
  try {
    const pos = fromFen('4k3/7p/8/8/8/8/7P/C3K3 w - - 0 1');
    const trace = withEvaluatorTrace(() => search(pos, { maxDepth: 1, multiPv: 2 }));
    const rows = trace.value.alternatives!;
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.every(row => row.requestedEvaluator === 'residual' && row.evaluator === 'linear' &&
      row.depth === 1 && row.score !== null)).toBe(true);
    expect(trace.fallbackLeaves).toBeGreaterThan(0);
    expect(rows.reduce((sum, row) => sum + (row.fallbackLeaves ?? 0), 0)).toBe(trace.fallbackLeaves);
  } finally { setEvaluator('linear'); }
});

it.each([
  [WHITE, '4k3/7p/8/8/8/8/8/4K3 w - - 0 1', '!F:h7!Z'],
  [BLACK, '4k3/8/8/8/8/8/7P/4K3 b - - 0 1', '!F:h2!Z'],
] as const)('spends MirrorB and applies the copied Freeze on side %i', (side, fen, lan) => {
  const hands: [[], ['MirrorB', 'Freeze']] | [['MirrorB', 'Freeze'], []] =
    side === WHITE ? [['MirrorB', 'Freeze'], []] : [[], ['MirrorB', 'Freeze']];
  setRules({ ...POWERS_BALANCED, hands });
  try {
    const pos = fromFen(fen);
    const move = legalMoves(pos).find(m => toLan(pos, m) === lan)!;
    expect(move).toMatchObject({ power: 'freeze', via: 'mirrorb' });
    const next = makeMove(pos, move);
    expect(next.used?.[side]).toBe(1);
    expect(next.marks?.[side]?.sq).toBe(move.to);
    expect(next.free).toBe(true);
    expect(next.turn).toBe(side);
    expect(probeApply(pos, move)).toEqual({ after: positionKey(next), back: positionKey(pos) });
  } finally { setRules(); }
});

describe('bounded exact roots', () => {
  const candidates = { skill: 'beginner', seed: 16, k: 6, margin: 300 } as const;
  const balanced = { ...POWERS_BALANCED, kings: [null, null], hands: [[], []] } satisfies Partial<import('../rules/rules').Rules>;

  it('does not turn card fail-low bounds into selectable scores', () => {
    const hand = ['Flight', 'Freeze', 'Strike', 'Vault'] as const;
    setRules({ ...balanced, hands: [hand, hand] });
    setEvaluator('linear');
    const pos = startPosition('RNBQKBNR'), legal = legalMoves(pos);
    const lans = ['Nb1-c3', '!F:b8', 'Bf1~h3'];
    const rootMoves = lans.map(lan => legal.find(m => toLan(pos, m) === lan)!);
    expect(legal).toHaveLength(305);
    expect(rootMoves.every(Boolean)).toBe(true);
    resetSearchState();
    const control = search(pos, { maxDepth: 2, candidates: { ...candidates, k: 1 } });
    expect([control.nodes, control.score, toLan(pos, control.move!)]).toEqual([5112, 0, lans[0]]);
    resetSearchState();
    const takes = search(pos, { maxDepth: 2, candidates: { ...candidates, k: 1 }, cardTakes: true });
    expect([takes.nodes, takes.score, toLan(pos, takes.move!)]).toEqual([6294, 0, lans[0]]);
    expect(rootMoves.map(m => probeRootScore(pos, m, 2))).toEqual([0, -40, -112]);
    for (const seed of [0, 1, 10, 99]) {
      resetSearchState();
      const selected = search(pos, { maxDepth: 2, rootMoves, candidates: { ...candidates, seed } });
      expect(selected.shortlist?.rows.map(row => [toLan(pos, row.move), row.score, row.depth])).toEqual(
        [['Nb1-c3', 0, 2], ['!F:b8', -40, 2], ['Bf1~h3', -112, 2]]);
      expect(toLan(pos, selected.move!)).toBe(lans[0]);
    }
    setRules();
    resetSearchState();
  });

  it('rescoring a quiet fail-low at depth two preserves the raw loss', () => {
    setRules(balanced);
    setEvaluator('linear');
    resetSearchState();
    const pos = fromFen('7k/8/8/8/4p3/8/3P4/6K1 w - - 0 1');
    const rootMoves = ['Kg1-f2', 'Kg1-f1'].map(lan => legalMoves(pos).find(m => toLan(pos, m) === lan)!);
    const result = search(pos, { maxDepth: 2, candidates, rootMoves });
    expect(result.shortlist?.rows.map(r => r.score)).toEqual([-12, -30]);
    expect(result.shortlist?.rows[1].score).toBe(probeRootScore(pos, rootMoves[1], 2));
    setRules();
    resetSearchState();
  });

  it.each([0, 1, 45, 100, 300])('uses PVS and charges every phase under a %d-node cap', nodeBudget => {
    setRules(balanced);
    const pos = fromFen('7k/7p/8/8/8/8/P7/1N4K1 w - - 0 20');
    function run(k: number) {
      resetSearchState();
      return search(pos, { maxDepth: 3, nodeBudget, candidates: { ...candidates, k } });
    }
    const control = run(1), result = run(6), receipt = result.shortlist!;
    expect([receipt.principalMove, receipt.principalScore, receipt.depth, receipt.coreNodes, result.incomplete])
      .toEqual([control.move, control.shortlist!.principalScore, control.depth, control.nodes, control.incomplete]);
    expect(result.alternatives).toBeUndefined();
    expect(result.nodes).toBeLessThanOrEqual(nodeBudget);
    expect(result.nodes).toBe(receipt.coreNodes + receipt.rescoreNodes + receipt.safetyNodes);
    expect(receipt.rows.every(r => r.depth === result.depth && r.bound === 'exact')).toBe(true);
    expect(receipt.attempted).toBeLessThanOrEqual(6);
    if (nodeBudget <= 1) expect(receipt).toMatchObject({ principalScore: null, reason: 'noDepth', rows: [], attempted: 0 });
    setRules();
    resetSearchState();
  });

  it('keeps the principal when a cold verifier gives it a different score', () => {
    setRules(balanced);
    setEvaluator('residual');
    resetSearchState();
    const pos = fromFen('4k3/4n2p/8/8/8/8/P7/R5K1 b - - 0 20');
    const result = search(pos, { maxDepth: 3, candidates });
    const receipt = result.shortlist!;
    expect(receipt.reason).toBe('scoreConflict');
    expect(toLan(pos, result.move!)).toBe('Ke8-d7');
    expect(result.score).toBe(-127);
    expect(receipt.rows[0].score).toBe(-130);
    for (const row of receipt.rows) expect(row.score).toBe(probeRootScore(pos, row.move, 3));
    setRules(); setEvaluator('linear'); resetSearchState();
  });

  it('uses a forecast stop with slack, and drops a probe that expires on its return', () => {
    setRules(balanced);
    const pos = fromFen('7k/7p/8/8/8/8/P7/1N4K1 w - - 0 20');
    let polls = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => polls++ ? 600 : 0);
    try {
      resetSearchState();
      const forecast = search(pos, { maxDepth: 3, timeMs: 1000, candidates });
      expect(forecast).toMatchObject({ depth: 1, incomplete: true, shortlist: { attempted: 6 } });
      expect(forecast.shortlist!.rows).toHaveLength(6);
      // Let nomination and the first clear finish; expire when the first grade returns.
      polls = 0;
      clock.mockImplementation(() => ++polls === 1 ? 0 : polls <= 9 ? 600 : 1000);
      resetSearchState();
      const expired = search(pos, { maxDepth: 3, timeMs: 1000, candidates });
      expect(expired).toMatchObject({ depth: 1, incomplete: true, shortlist: { attempted: 1, rows: [], reason: 'principalOnly' } });
      expect(expired.shortlist!.rescoreNodes).toBeGreaterThan(0);
    } finally { clock.mockRestore(); setRules(); resetSearchState(); }
  });

  it('skips deep cold probes when primary throughput leaves too little search work', () => {
    setRules(balanced);
    const pos = fromFen('7k/4p3/8/8/8/8/5P2/4K3 b - - 0 20');
    const options = { maxDepth: 4, candidates };
    resetSearchState();
    const untimed = search(pos, options).shortlist!;
    expect(untimed.attempted).toBeGreaterThan(1);
    let first = true;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => {
      if (first) { first = false; return 0; }
      return 300;
    });
    try {
      resetSearchState();
      const timed = search(pos, { ...options, timeMs: 800 }).shortlist!;
      expect(timed).toMatchObject({ depth: 4, attempted: 0, rescoreNodes: 0, coreNodes: untimed.coreNodes,
        principalMove: untimed.principalMove, principalScore: untimed.principalScore });
    } finally { clock.mockRestore(); setRules(); resetSearchState(); }
  });

  it('validates the request ahead of a terminal return', () => {
    const pos = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 20');
    for (const patch of [{ k: 0 }, { k: 9 }, { k: 2.5 }, { margin: Infinity }, { margin: -1 },
      { seed: -1 }, { seed: 2 ** 32 }, { skill: 'other' }, { archetype: 'other' }, { king: 'other' }]) {
      expect(() => search(pos, { candidates: { ...candidates, ...patch } as typeof candidates })).toThrow('Invalid search candidate request');
    }
    for (const options of [{ temperature: 1 }, { multiPv: 2 as const }, { rng: () => 0 }]) {
      expect(() => search(pos, { ...options, candidates })).toThrow('Invalid search candidate request');
    }
    expect(search(pos, { candidates }).shortlist).toMatchObject({ reason: 'terminal', principalMove: null, principalScore: null });
  });
});
