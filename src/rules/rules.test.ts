import { afterEach, describe, expect, it } from 'vitest';
import {
  A, B, BLACK, C, G, K, L, M, N, O, P, Q, R, S, SPENT, T, V, WHITE, colorOf, genPiece, inCheck, insufficientMaterial, isAttacked, legalMoves, makeMove,
  parseSq, perft, piece, status, typeOf, Move, PieceType, Position, file, sqName,
} from './engine';
import { parseLan } from '../sim/tune';
import { positionKey } from './position-key';
import { CLASSIC_CHESS, POOL, fromFen, randomBackRank, startPosition, toFen, toLan } from './setup';
import { DEFAULT_RULES, KINGS, POWERS_BALANCED, RULES, RULES_2017, RULES_2021, Rules, parseKing, parseKings, parseRule, ruleDiff, setRules } from './rules';
import { Game } from '../game';
import { resetSearchState, search, searchLegal } from '../ai/search';

const at = (pos: Position, name: string) => pos.board[parseSq(name)];
const movesFrom = (pos: Position, name: string) => legalMoves(pos).filter(m => m.from === parseSq(name));
const lan = (pos: Position, ms: Move[]) => ms.map(m => toLan(pos, m)).sort();
/** Pseudo-legal moves of one piece, whatever the side to move is (move-generation checks, not legality). */
const genAt = (pos: Position, name: string) => {
  const out: Move[] = [];
  genPiece(pos.board, parseSq(name), 'all', out);
  return lan(pos, out);
};

describe('standard chess sanity', () => {
  it('perft from the classic start position (no castling / en passant reachable at these depths)', () => {
    const pos = startPosition(CLASSIC_CHESS);
    expect(perft(pos, 1)).toBe(20);
    expect(perft(pos, 2)).toBe(400);
    expect(perft(pos, 3)).toBe(8902);
  });
  it('fen round-trips', () => {
    const pos = startPosition(CLASSIC_CHESS);
    expect(toFen(pos)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1');
    expect(toFen(fromFen(toFen(pos)))).toBe(toFen(pos));
  });
  it('detects mate and stalemate', () => {
    expect(status(fromFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'))).toBe('checkmate');
    expect(status(fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toBe('stalemate');
    expect(status(fromFen('7k/8/5K2/8/8/8/8/8 w - - 100 1'))).toBe('draw50');
  });
  it('promotes to any non-king piece but the guard (docs/RULES.md §6.13, lab reading)', () => {
    setRules({ promotionSet: 'anyNonKingNoGuard' }); // the shipped set is the chess one since 2026-09-17
    const pos = fromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1');
    const promos = movesFrom(pos, 'a7');
    expect(promos.map(m => m.promo).sort()).toEqual([Q, R, B, N, A, L, M, S].sort());
    expect(typeOf(at(makeMove(pos, promos.find(m => m.promo === S)!), 'a8'))).toBe(S);
    setRules(); // this describe has no afterEach; the rule is a lab reading now
  });
});

describe('archer', () => {
  const pos = fromFen('7k/8/8/2p5/2Pp4/2A5/8/K7 w - - 0 1');
  it('steps 1 in any direction, shoots 2-away targets through blockers, never a neighbour (far2, 2026-10-09)', () => {
    expect(lan(pos, movesFrom(pos, 'c3')))
      .toEqual(['Ac3*c5', 'Ac3-b2', 'Ac3-b3', 'Ac3-b4', 'Ac3-c2', 'Ac3-d2', 'Ac3-d3']);
    const shot = movesFrom(pos, 'c3').find(m => m.to === m.from)!;
    const after = makeMove(pos, shot);
    expect(typeOf(at(after, 'c3'))).toBe(A);
    expect(at(after, sqName(shot.captures[0]))).toBe(0);
  });
  it('gives check through blockers; the squares next to the archer are safe', () => {
    const p2 = fromFen('8/8/8/4k3/4P3/4A3/8/K7 b - - 0 1');
    expect(inCheck(p2)).toBe(true);
    expect(lan(p2, legalMoves(p2))).toEqual(['Ke5-d4', 'Ke5-d6', 'Ke5-e6', 'Ke5-f4', 'Ke5-f6', 'Ke5xe4']);
  });
});

describe('guard double step from home (lab)', () => {
  afterEach(() => setRules());
  // White guard on d1 behind its pawn on d2, c2 open; Black guard already out on d6.
  const pos = fromFen('4k3/8/3g4/8/8/8/3P4/3G3K w - - 0 1');
  it('off: one step only', () => {
    expect(lan(pos, movesFrom(pos, 'd1'))).toEqual(['Gd1-c1', 'Gd1-c2', 'Gd1-e1', 'Gd1-e2']);
  });
  it('slide: two squares through an empty middle square, only from the home rank', () => {
    setRules({ guardDoubleFirst: 'slide' });
    expect(lan(pos, movesFrom(pos, 'd1'))).toEqual(['Gd1-b1', 'Gd1-b3', 'Gd1-c1', 'Gd1-c2', 'Gd1-e1', 'Gd1-e2', 'Gd1-f1', 'Gd1-f3']);
    const black = { ...pos, turn: BLACK };
    expect(movesFrom(black, 'd6')).toHaveLength(8); // off its home rank: the plain eight neighbours
  });
  it('leap: over the pawn in front, and never a capture', () => {
    setRules({ guardDoubleFirst: 'leap' });
    const ms = movesFrom(pos, 'd1');
    expect(lan(pos, ms)).toContain('Gd1-d3');
    expect(ms.every(m => m.captures.length === 0)).toBe(true);
    expect(isAttacked(pos.board, parseSq('d3'), WHITE)).toBe(false); // move-only: no new attacks
  });
});

describe('paladin', () => {
  const pos = fromFen('7k/8/r7/8/p7/2g5/P7/L6K w - - 0 1');
  it('jumps friendlies, is blocked by enemies, cannot take a guard; survives a pawn, dies on anything bigger', () => {
    const ms = movesFrom(pos, 'a1');
    expect(lan(pos, ms)).toEqual(['La1-a3', 'La1-b1', 'La1-b2', 'La1-c1', 'La1-d1', 'La1-e1', 'La1-f1', 'La1-g1', 'La1xa4']);
    const cap = ms.find(m => m.captures.length)!;
    expect(cap.selfRemove).toBeUndefined(); // a4 is a pawn: the paladin lives (docs/RULES.md §6.15)
    const after = makeMove(pos, cap);
    expect(at(after, 'a1')).toBe(0);
    expect(typeOf(at(after, 'a4'))).toBe(L);
    const rook = fromFen('7k/8/8/8/r7/8/8/L6K w - - 0 1');
    const big = movesFrom(rook, 'a1').find(m => m.captures.length)!;
    expect(big.selfRemove).toBe(true);
    const gone = makeMove(rook, big);
    expect([at(gone, 'a1'), at(gone, 'a4')]).toEqual([0, 0]);
  });
  it('never gives check', () => {
    expect(inCheck(fromFen('4k3/8/8/8/8/8/8/4L2K b - - 0 1'))).toBe(false);
    expect(inCheck(fromFen('4k3/8/8/8/8/8/8/4Q2K b - - 0 1'))).toBe(true);
  });
});

describe('guard', () => {
  const pos = fromFen('3r4/8/8/4k3/3G4/8/8/K7 b - - 0 1');
  it('cannot be captured except by a king, and blocks sliders', () => {
    const ms = legalMoves(pos);
    const onGuard = ms.filter(m => m.captures.includes(parseSq('d4')));
    expect(lan(pos, onGuard)).toEqual(['Ke5xd4']);
    expect(lan(pos, movesFrom(pos, 'd8').filter(m => file(m.to) === 3))).toEqual(['Rd8-d5', 'Rd8-d6', 'Rd8-d7']);
  });
  // The shipped guard is the immortal wall (docs/RULES.md §6.9): it walks one square and takes
  // nothing, so an adjacent enemy is only a blocked square.
  it('never captures: an adjacent enemy pawn is a blocked square, not a target', () => {
    const p2 = fromFen('7k/8/8/8/3p4/3G4/8/K7 w - - 0 1');
    expect(movesFrom(p2, 'd3').every(m => m.captures.length === 0)).toBe(true);
    expect(movesFrom(p2, 'd3')).toHaveLength(7); // the 8 neighbours less the pawn on d4
    expect(isAttacked(p2.board, parseSq('d4'), WHITE)).toBe(false);
    expect(toFen(p2).split(' ')[0]).not.toContain('H'); // no guard can ever be spent
  });

  it('the 2017 preset changes nothing about it', () => {
    setRules(RULES_2017);
    const p2 = fromFen('7k/8/8/8/3p4/3G4/8/K7 w - - 0 1');
    expect(movesFrom(p2, 'd3').every(m => m.captures.length === 0)).toBe(true);
    expect(movesFrom(p2, 'd3')).toHaveLength(7);
    setRules();
  });
});

describe('maester', () => {
  const pos = fromFen('7k/8/8/8/8/8/pN6/M3K3 w - - 0 1');
  it('captures adjacent enemies, swaps with adjacent friends, swaps with the king along the first rank', () => {
    const ms = movesFrom(pos, 'a1');
    expect(lan(pos, ms)).toEqual(['Ma1-b1', 'Ma1<>b2', 'Ma1<>e1', 'Ma1xa2']);
    const kingSwap = makeMove(pos, ms.find(m => m.swap && m.to === parseSq('e1'))!);
    expect(typeOf(at(kingSwap, 'a1'))).toBe(K);
    expect(typeOf(at(kingSwap, 'e1'))).toBe(M);
  });
});

describe('beast', () => {
  afterEach(() => setRules()); // several tests here set the blind-spot or 2017 readings
  it('moves 1 in any direction, captures every neighbour, and may chain', () => {
    setRules({ beastChainMax: 0 });
    const pos = fromFen('7k/8/5p2/3pp3/2nS4/8/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual([
      'Sd4-c3', 'Sd4-c5', 'Sd4-d3', 'Sd4-e3', 'Sd4-e4',
      'Sd4xc4', 'Sd4xc4xd5', 'Sd4xc4xd5xe5', 'Sd4xc4xd5xe5xf6',
      'Sd4xd5', 'Sd4xd5xc4', 'Sd4xd5xe5', 'Sd4xd5xe5xf6',
      'Sd4xe5', 'Sd4xe5xd5', 'Sd4xe5xd5xc4', 'Sd4xe5xf6',
    ]);
    const chain = movesFrom(pos, 'd4').find(m => m.captures.length === 4)!;
    const after = makeMove(pos, chain);
    expect(typeOf(at(after, 'f6'))).toBe(S);
    expect(['d4', 'c4', 'd5', 'e5'].map(s => at(after, s))).toEqual([0, 0, 0, 0]);
  });
  it('attacks every adjacent king; the blind-spot reading spares the one straight ahead', () => {
    expect(inCheck(fromFen('8/8/8/4k3/3S4/8/8/K7 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('8/8/8/3k4/3S4/8/8/K7 b - - 0 1'))).toBe(true);
    setRules({ beastCaptureForward: false });
    expect(inCheck(fromFen('8/8/8/3k4/3S4/8/8/K7 b - - 0 1'))).toBe(false);
  });
});

describe('setup', () => {
  it('random back rank draws 7 from the pool plus a king, bishops on opposite colours', () => {
    let seed = 42;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const row = randomBackRank(rng);
      expect(row).toHaveLength(8);
      expect(row.split('K')).toHaveLength(2);
      const pool = POOL.split('');
      for (const ch of row.replace('K', '')) expect(pool.splice(pool.indexOf(ch), 1)).toEqual([ch]);
      const bishops = [...row].flatMap((p, i) => (p === 'B' ? [i] : []));
      if (bishops.length === 2) expect((bishops[0] + bishops[1]) % 2).toBe(1);
    }
    const pos = startPosition(randomBackRank(rng));
    expect([...pos.board].filter(Boolean)).toHaveLength(32);
    for (let f = 0; f < 8; f++) expect(typeOf(pos.board[f])).toBe(typeOf(pos.board[56 + f]));
  });

  it('guardNextToKing (owner, 2026-10-09): a drawn guard starts next to its king, the other constraints hold', () => {
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let guards = 0, left = 0, paladins = 0;
    for (let i = 0; i < 3000; i++) {
      const row = randomBackRank(rng);
      expect(row).toHaveLength(8);
      const pool = POOL.split('');
      for (const ch of row.replace('K', '')) expect(pool.splice(pool.indexOf(ch), 1)).toEqual([ch]);
      const bishops = [...row].flatMap((p, j) => (p === 'B' ? [j] : []));
      if (bishops.length === 2) expect((bishops[0] + bishops[1]) % 2, row).toBe(1);
      if (row.includes('L')) paladins++;
      const g = row.indexOf('G'), k = row.indexOf('K');
      if (g < 0) continue;
      guards++;
      expect(Math.abs(g - k), row).toBe(1);
      if (g < k) left++;
      // Both sides mirror the one back rank, so Black's guard stands next to Black's king too.
      const pos = startPosition(row);
      for (let f = 0; f < 8; f++) expect(typeOf(pos.board[f])).toBe(typeOf(pos.board[56 + f]));
    }
    expect(guards).toBeGreaterThan(1000);
    expect(left).toBeGreaterThan(guards * 0.35); // both sides of the king occur
    expect(left).toBeLessThan(guards * 0.65);
    expect(paladins).toBeGreaterThan(1000);
    // Off: the guard is drawn like any other piece and is often away from the king.
    setRules({ guardNextToKing: false });
    let away = 0;
    for (let i = 0; i < 500; i++) { const r = randomBackRank(rng), g = r.indexOf('G'); if (g >= 0 && Math.abs(g - r.indexOf('K')) !== 1) away++; }
    setRules();
    expect(away).toBeGreaterThan(100);
  });
});

/**
 * `isAttacked` is a reverse lookup, so it must return exactly what `genPiece('attacks')` generates.
 * Every rule that changes a capture pattern has to keep the two in step; each toggle test below
 * calls this under its own rule set.
 */
function crossCheckAttacks(seed: number, trials = 200): void {
  let checked = 0;
  const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const types: PieceType[] = [P, N, B, R, Q, K, A, L, G, M, S, O, C, V, T];
  for (let trial = 0; trial < trials; trial++) {
    const board = new Uint8Array(64);
    for (let s = 0; s < 64; s++) {
      if (rng() < 0.75) continue;
      const t = types[Math.floor(rng() * types.length)];
      if (t === P && (s < 8 || s >= 56)) continue;
      // Half the guards have spent their one capture, so the flag is exercised on every rule set.
      board[s] = piece(t, rng() < 0.5 ? WHITE : BLACK) | (t === G && rng() < 0.5 ? SPENT : 0);
    }
    for (const by of [WHITE, BLACK]) {
      const attacked = new Set<number>();
      const out: Move[] = [];
      for (let s = 0; s < 64; s++) if (board[s] && colorOf(board[s]) === by) genPiece(board, s, 'attacks', out);
      for (const m of out) attacked.add(m.captures[0]);
      for (let s = 0; s < 64; s++) {
        if (!board[s] || colorOf(board[s]) === by) continue;
        const actual = isAttacked(board, s, by), expected = attacked.has(s);
        // Check every target. Format the square and build a matcher only on a mismatch.
        if (actual !== expected) expect(actual, `trial ${trial} ${sqName(s)} by ${by}`).toBe(expected);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
}

describe('isAttacked agrees with generated captures on random boards', () => {
  it('cross-checks the reverse lookup against genPiece("attacks")', () => { crossCheckAttacks(7, 300); });
});

describe('draws', () => {
  const insuf = (fen: string) => insufficientMaterial(fromFen(fen).board);
  it('counts only material that can mate; guards, paladins and a lone archer never can', () => {
    expect(insuf('7k/8/8/8/8/8/8/K7 w - - 0 1')).toBe(true); // K vs K
    expect(insuf('7k/8/8/8/8/8/8/KN6 w - - 0 1')).toBe(true); // K+N vs K
    expect(insuf('7k/8/8/8/8/8/8/KGL5 w - - 0 1')).toBe(true); // K+G+L vs K
    expect(insuf('7k/8/8/8/8/8/8/KM6 w - - 0 1')).toBe(false);
    expect(insuf('7k/8/8/8/8/8/8/KA6 w - - 0 1')).toBe(true); // K+A vs K
    expect(insuf('7k/8/8/8/8/P7/8/K7 w - - 0 1')).toBe(false);
    expect(insuf('7k/8/8/8/8/8/8/KNN5 w - - 0 1')).toBe(false);
    expect(insuf('7k/8/8/8/8/8/8/KS6 w - - 0 1')).toBe(false);
  });
  it('reports a material draw while legal moves remain', () => {
    expect(status(fromFen('7k/8/8/8/8/8/8/KG6 w - - 0 1'))).toBe('drawMaterial');
  });
  it.each([
    ['k7/n1K5/B7/8/8/8/8/8 w', 'Ba6-b7'],
    ['8/8/8/8/8/b7/N1k5/K7 b', 'Ba3-b2'],
  ])('lets the bishop give mate from %s', (fen, mate) => {
    const game = new Game(CLASSIC_CHESS);
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe('playing');
    expect(game.playLan([mate])).toBe(1);
    expect(game.status).toBe('checkmate');
  });
  it.each([
    ['7k/8/8/8/8/8/8/K7 w', 'drawMaterial'],
    ['7k/8/8/8/8/8/8/KB6 w', 'drawMaterial'],
    ['7k/8/8/8/8/8/8/KN6 w', 'drawMaterial'],
    ['7k/8/8/8/4b3/8/2B5/KB6 w', 'drawMaterial'],
    ['7k/8/8/8/3b4/8/8/KB6 w', 'playing'],
    ['6nk/8/8/8/8/8/8/KN6 w', 'playing'],
    ['6nk/8/8/8/8/8/8/KB6 w', 'playing'],
    ['6nk/8/8/8/8/8/8/KV6 w', 'playing'],
    ['7k/8/8/8/8/8/8/KA6 w', 'drawMaterial'],
    ['7k/8/8/8/8/8/8/KAA5 w', 'playing'],
    ['7k/8/8/8/8/8/8/KAN5 w', 'playing'],
    ['6ak/8/8/8/8/8/8/KA6 w', 'playing'],
    ['6nk/8/8/8/8/8/8/KA6 w', 'playing'],
    ['6bk/8/8/8/8/8/8/KA6 w', 'playing'],
  ])('sets the material result for %s to %s', (fen, result) => {
    const game = new Game(CLASSIC_CHESS);
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe(result);
  });
  // A guard or a paladin never gives check. A mate search finds no mate on these boards, but finds
  // mates for K+N or K+B against K+G: the enemy guard blocks its own king.
  const swapColours = (fen: string) => fen.replace(/[a-z]/gi, ch => ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()).replace(/ W$/, ' b').replace(/ B$/, ' w');
  it.each([
    ['6gk/8/8/8/8/8/8/KG6 w', 'drawMaterial'], // K+G vs K+G
    ['6lk/8/8/8/8/8/8/KG6 w', 'drawMaterial'], // K+G vs K+L
    ['6lk/8/8/8/8/8/8/KL6 w', 'drawMaterial'], // K+L vs K+L
    ['7k/8/8/8/8/8/8/KNG5 w', 'playing'], // K+N+G vs K: an Ice Wall on the guard can make a mate
    ['7k/8/8/8/8/8/8/KBL5 w', 'playing'], // K+B+L vs K
    ['6lk/8/8/8/8/8/8/KN6 w', 'playing'], // K+N vs K+L: a Freeze on the paladin can make a mate
    ['6lk/8/8/8/8/8/8/KB6 w', 'playing'], // K+B vs K+L
    ['6gk/8/8/8/8/8/8/KN6 w', 'playing'], // K+N vs K+G
    ['6gk/8/8/8/8/8/8/KB6 w', 'playing'], // K+B vs K+G
    ['7k/8/8/8/8/8/8/KA6 w', 'drawMaterial'], // K+A vs K
    ['6gk/8/8/8/8/8/8/KA6 w', 'playing'], // K+A vs K+G
    ['6lk/8/8/8/8/8/8/KA6 w', 'playing'], // K+A vs K+L
    ['7k/8/8/8/8/8/8/KAG5 w', 'playing'], // K+A+G vs K: an Ice Wall on the guard can make a mate
  ].flatMap(([fen, result]) => [[fen, result], [swapColours(fen), result]]))('counts guards and paladins for %s as %s', (fen, result) => {
    const game = new Game(CLASSIC_CHESS);
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe(result);
  });
  it.each([
    ['none,spirit:mercy', 'k7/2K5/8/8/8/8/8/8 w', 'Kc7-b7'],
    ['shadow:deathtouch,none', 'k7/2B5/8/K7/8/8/8/8 w', 'Ka5-a6'],
    ['shadow:deathtouch,none', 'k7/8/1A6/K7/8/8/8/8 w', 'Ka5-a6'],
    ['stratus:flight,none', '8/8/8/8/2B5/8/2K5/kB6 w', 'Bb1~b2'],
  ])('lets %s play a mate that needs a king power', (kings, fen, mate) => {
    // Death Touch mates here with the longer reach of a match from before the first update.
    const game = new Game(CLASSIC_CHESS, { ...POWERS_BALANCED, deathTouchReach: true, kings: parseKings(kings) });
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe('playing');
    expect(game.playLan([mate])).toBe(1);
    expect(game.status).toBe('checkmate');
  });
  // The proof behind the archer's draw: every board of king and archer against a king, both sides to move.
  it('finds no board on which a lone archer has given mate', () => {
    const pos = fromFen('8/8/8/3k4/8/8/8/4K3 w - - 0 60'), board = pos.board, squares = [...board.keys()];
    board.fill(0);
    let boards = 0, mates = 0;
    for (const king of squares) for (const lone of squares) for (const archer of squares) {
      if (king === lone || king === archer || lone === archer || Math.max(Math.abs((king & 7) - (lone & 7)), Math.abs((king >> 3) - (lone >> 3))) < 2) continue;
      board[king] = piece(K, WHITE); board[lone] = piece(K, BLACK); board[archer] = piece(A, WHITE);
      boards++;
      const black = { ...pos, turn: BLACK } as Position;
      if (inCheck(black) && !legalMoves(black).length) mates++;
      board[king] = board[lone] = board[archer] = 0;
    }
    expect({ boards, mates }).toEqual({ boards: 223_944, mates: 0 });
  });
  it('plays on when the archer shoots at two squares that touch, because there he can give mate', () => {
    const game = new Game(CLASSIC_CHESS, { archerShots: 'ring2' });
    game.load(game.context.fromFen('8/8/8/8/8/8/2A5/k1K5 b - - 0 1'));
    expect(game.status).toBe('checkmate');
    game.load(game.context.fromFen('7k/8/8/8/8/8/2A5/2K5 w - - 0 1'));
    expect(game.status).toBe('playing');
  });
  it('checks bare kings and a lone archer against every pair of public powers', () => {
    const choices = [null, ...(Object.keys(KINGS) as (keyof typeof KINGS)[]).flatMap(king => KINGS[king].map(power => ({ king, power })))];
    for (const deathTouchReach of [false, true]) for (const white of choices) for (const black of choices) {
      const game = new Game(CLASSIC_CHESS, { ...POWERS_BALANCED, deathTouchReach, kings: [white, black] });
      game.load(game.context.fromFen('7k/8/8/8/8/8/8/KA6 w - - 0 1'));
      const mercyMate = (white?.power === 'Mercy') !== (black?.power === 'Mercy');
      const open = mercyMate || deathTouchReach && white?.power === 'DeathTouch';
      expect([white?.power, black?.power, game.status]).toEqual([white?.power, black?.power, open ? 'playing' : 'drawMaterial']);
      game.load(game.context.fromFen('7k/8/8/8/8/8/8/K7 w - - 0 1'));
      expect([white?.power, black?.power, game.status]).toEqual([white?.power, black?.power, mercyMate ? 'playing' : 'drawMaterial']);
    }
    expect(choices).toHaveLength(13);
  });
  it('draws after a last capture or promotion to Archer, unless a return can still change the ending', () => {
    const hand = ['Strike', 'Salvation', 'MirrorB', 'Sacrifice'] as const;
    const game = new Game('AGKBBNNL', { ...POWERS_BALANCED, hands: [[...hand], [...hand]], promotionSet: 'lineup:AGKBBNNL:AGKBBNNL' });
    game.load(game.context.fromFen('7k/8/8/2p5/8/2A5/8/4K3 w - - 0 1'));
    expect(game.playLan(['Ac3*c5', 'Kh8-h7'])).toBe(1);
    expect(game.status).toBe('drawMaterial');
    game.undo();
    expect(game.status).toBe('playing');
    game.load(game.context.fromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1'));
    expect(game.status).toBe('playing');
    expect(game.playLan(['a7-a8=A'])).toBe(1);
    expect(game.status).toBe('drawMaterial');
    game.undo();
    expect(game.playLan(['a7-a8=N'])).toBe(1);
    game.load(game.context.fromFen('7k/8/8/8/8/8/8/K7 w - - 0 1 lA'));
    expect(game.status).toBe('drawMaterial');
    game.load(game.context.fromFen('7k/8/8/8/8/8/8/K7 w - - 0 1 lAA'));
    expect(game.status).toBe('playing'); // Mirror and Salvation can return both
    for (const row of ['KA6', 'K7']) {
      game.load(game.context.fromFen('7k/8/8/8/8/8/8/' + row + ' w - - 0 1 lQ'));
      expect(game.status).toBe('playing');
      expect(game.playLan(['Q@c1!R'])).toBe(1);
    }
  });
  it('checks what can still mate after the only available return to bare kings', () => {
    const game = new Game(CLASSIC_CHESS, { ...POWERS_BALANCED, hands: [['Salvation'], []], guardReserve: 'rank12', guardCaptures: 'none' });
    const bare = '7k/8/8/8/8/8/8/K7 w - - 0 1 ';
    for (const reserve of ['lN', 'lB', 'lA']) {
      game.load(game.context.fromFen(bare + reserve));
      expect(game.status, reserve).toBe('drawMaterial');
    }
    game.load(game.context.fromFen(bare + 'lA/g0.1'));
    expect(game.status).toBe('playing');
    expect(game.playLan(['A@c1!R'])).toBe(1);
    expect(game.status).toBe('playing');
  });
  it('keeps a Death Touch mate available through Freeze, including the held move', () => {
    const game = new Game(CLASSIC_CHESS, { ...POWERS_BALANCED, deathTouchReach: true, kings: parseKings('none,shadow:deathtouch'), hands: [[], ['Freeze']] });
    game.load(game.context.fromFen('8/8/8/8/k7/8/8/KA6 b - - 0 1'));
    expect(game.status).toBe('playing');
    expect(game.playLan(['!F:b1', 'Ka4-a3'])).toBe(2);
    expect(game.status).toBe('checkmate');
  });
  // A minor with a guard or a paladin plays on: a mark can stop a king that takes or escapes.
  it.each(([
    ['Freeze', '8/8/8/8/8/8/l7/k1K1N3 w', ['!F:a2', 'Ne1-c2']],
    ['Freeze', '5B2/8/8/8/8/8/l7/k1K5 w', ['!F:a2', 'Bf8-g7']],
    ['IceWall', 'k7/G1K5/8/3N4/8/8/8/8 w', ['!W:a7', 'Nd5-b6']],
    ['IceWall', 'k7/L1K5/8/8/8/8/8/5B2 w', ['!W:a7', 'Bf1-g2']],
  ] as const).flatMap(([power, fen, lan]) => [[power, fen, lan], [power, swapColours(fen), lan]] as const))('lets %s mate on %s', (power, fen, lan) => {
    const white = fen.endsWith(' w');
    const king = { king: 'Frost', power } as const;
    const game = new Game(CLASSIC_CHESS, { ...POWERS_BALANCED, kings: white ? [king, null] : [null, king] });
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe('playing');
    expect(game.playLan([...lan])).toBe(2);
    expect(game.status).toBe('checkmate');
  });
  it('lets Curse move a bishop to the other colour in a bishops-only ending', () => {
    const game = new Game(CLASSIC_CHESS, { hands: [['Curse'], []] });
    game.load(game.context.fromFen('k7/6b1/8/8/8/8/1B6/7K w'));
    expect(game.status).toBe('playing');
    expect(game.playLan(['!C:g7-g6'])).toBe(1);
    expect(game.status).toBe('playing');
  });
  it.each([
    ['k7/2K5/B7/8/8/8/8/8 b - - 0 1 g0.1', ['G@a7', 'Ba6-b7']],
    ['8/8/8/8/8/b7/2k5/K7 w - - 0 1 g1.0', ['G@a2', 'Ba3-b2']],
    ['k7/2K5/8/3A4/8/8/8/8 b - - 0 1 g0.1', ['G@a7', 'Ad5-c6']],
    ['8/8/8/8/3a4/8/2k5/K7 w - - 0 1 g1.0', ['G@a2', 'Ad4-c3']],
  ])('lets a waiting Guard block for mate from %s', (fen, lan) => {
    const game = new Game(CLASSIC_CHESS, { guardReserve: 'rank12', guardCaptures: 'none' });
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe('playing');
    expect(game.playLan(lan)).toBe(2);
    expect(game.status).toBe('checkmate');
  });
  it.each(['k7/8/8/8/8/8/8/K7 w - - 0 1 g1.1', 'k7/8/8/8/8/8/8/KG6 b - - 0 1 g0.1'])('keeps the material draw with no minor piece while a Guard waits: %s', fen => {
    const game = new Game(CLASSIC_CHESS, { guardReserve: 'rank12', guardCaptures: 'none' });
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe('drawMaterial');
  });
  it.each([
    ['7k/8/8/8/3P4/3M4/8/K7 w - - 99 50', 'Md3<>d4'],
    ['k7/8/3m4/3p4/8/8/8/7K b - - 99 50', 'Md6<>d5'],
  ])('resets the 50-move count when a Maester swaps a pawn from %s', (fen, swap) => {
    const game = new Game(CLASSIC_CHESS);
    game.load(game.context.fromFen(fen));
    expect(game.playLan([swap])).toBe(1);
    expect({ halfmove: game.pos.halfmove, status: game.status }).toEqual({ halfmove: 0, status: 'playing' });
  });
  it.each([
    ['7k/8/8/8/3p4/3O4/8/4K3 w - - 99 50', 'Od3>d4-d5', 'd5', P, 0, 'playing'],
    ['4k3/8/3o4/3P4/8/8/8/7K b - - 99 50', 'Od6>d5-d4', 'd4', P, 0, 'playing'],
    ['7k/8/3P4/3O4/8/8/8/K7 w - - 99 50', 'Od5>d6-d7', 'd7', P, 0, 'playing'],
    ['7k/8/8/8/3n4/3O4/8/4K3 w - - 99 50', 'Od3>d4-d5', 'd5', N, 100, 'draw50'],
  ])('sets the 50-move count on an Ogre push from %s', (fen, shove, to, pushed, halfmove, status) => {
    const game = new Game(CLASSIC_CHESS);
    game.load(game.context.fromFen(fen));
    expect(game.status).toBe('playing');
    expect(game.playLan([shove])).toBe(1);
    expect(typeOf(at(game.pos, to))).toBe(pushed);
    expect({ halfmove: game.pos.halfmove, status: game.status }).toEqual({ halfmove, status });
  });
  it('draws a game on the third occurrence of the start position', () => {
    const game = new Game(CLASSIC_CHESS);
    const play = (from: string, to: string) => {
      const m = game.legal.find(mv => mv.from === parseSq(from) && mv.to === parseSq(to));
      game.play(m!);
    };
    const outAndBack = () => { play('b1', 'c3'); play('b8', 'c6'); play('c3', 'b1'); play('c6', 'b8'); };
    outAndBack(); // start position seen twice
    play('b1', 'c3'); play('b8', 'c6'); play('c3', 'b1');
    expect(game.status).toBe('playing');
    play('c6', 'b8'); // third time
    expect(game.status).toBe('drawRepetition');
  });
});

it('archer never captures by displacement: an orthogonally adjacent enemy king is neither in check nor capturable', () => {
  // White archer e4, black king e5 (adjacent, orthogonal); black pawn c6 is 2 forward-diagonal → shootable.
  const pos = fromFen('8/8/2p5/4k3/4A3/8/8/4K3 w - - 0 1');
  const moves = legalMoves(pos);
  const kingSq = 4 * 8 + 4, pawnSq = 5 * 8 + 2, archerSq = 3 * 8 + 4;
  expect(moves.some(m => m.captures.includes(kingSq))).toBe(false);
  expect(moves.some(m => m.from === archerSq && m.to === kingSq)).toBe(false);
  expect(moves.some(m => m.from === archerSq && m.to === archerSq && m.captures.includes(pawnSq))).toBe(true);
  expect(isAttacked(pos.board, kingSq, 0)).toBe(false);
  // Black to move next to the archer: the king is not in check, so a quiet king move is legal.
  const black = fromFen('8/8/2p5/4k3/4A3/8/8/4K3 b - - 0 1');
  expect(legalMoves(black).length).toBeGreaterThan(0);
});


// -----------------------------------------------------------------------------------------------
// Rule toggles (src/rules/rules.ts). One consequence per switch; the defaults are today's game.

/** The maximal buff set of research §18: the shipped rules plus the two toggles they left out. */
const BUFFED: Partial<Rules> = { archerShots: 'plusDiag2', beastCaptureForward: true };

/** The 2021 "Chess Expansion Concept" archer and beast, as one rule set. */
const CONCEPT_2021: Partial<Rules> = {
  archerMove: 'fwdBack', archerShots: 'forward3', beastMove: 'diagFwdBack', beastCapture: 'diagForward',
};

describe('rule toggles', () => {
  afterEach(() => { setRules(); });

  it('the presets name the older games, and parseRule rejects nonsense', () => {
    expect(RULES).toEqual(DEFAULT_RULES);
    // The preset is the 2017 rulebook read against today's adopted set (docs/RULES.md §6): the
    // archer/beast movement buffs, the classic shot set and blind spot, the old paladin and the
    // fairy promotion set all come back; the guard keeps its rulebook identity (§6.9).
    expect(ruleDiff(RULES_2017)).toEqual({ guardNextToKing: false, archerMove: 'ortho', archerShots: 'classic', beastMove: 'forward', beastCaptureForward: false, beastChainMax: 0, paladinKamikaze: 'always', promotionSet: 'anyNonKing' });
    expect(DEFAULT_RULES.beastChainMax).toBe(3);
    expect(DEFAULT_RULES.promotionSet).toBe('standard'); // reverted to the chess set 2026-09-17
    expect(DEFAULT_RULES.beastCaptureForward).toBe(true); // the blind spot went 2026-09-17
    expect(DEFAULT_RULES.guardCaptures).toBe('none');
    expect(DEFAULT_RULES.guardStep).toBe(1);
    expect(DEFAULT_RULES.guardCaptureLimit).toBe(0);
    expect(ruleDiff(RULES_2021)).toEqual({
      ...ruleDiff(RULES_2017),
      archerMove: 'fwdBack', archerShots: 'forward3', beastMove: 'diagFwdBack', beastCapture: 'diagForward',
    });
    expect(parseRule('beastChains=false')).toEqual({ beastChains: false });
    expect(parseRule('guardCaptures=pawns')).toEqual({ guardCaptures: 'pawns' });
    expect(parseRule('guardStep=2')).toEqual({ guardStep: 2 });
    expect(DEFAULT_RULES.guardDoubleFirst).toBe('off');
    expect(parseRule('guardDoubleFirst=leap')).toEqual({ guardDoubleFirst: 'leap' });
    expect(() => parseRule('archerShots=lasers')).toThrow(/bad archerShots/);
    expect(() => parseRule('guardStep=3')).toThrow(/bad guardStep/);
    expect(parseRule('promotionSet=standard')).toEqual({ promotionSet: 'standard' });
    expect(parseRule('archerShots=forward3')).toEqual({ archerShots: 'forward3' });
    expect(parseRule('archerMove=fwdBack')).toEqual({ archerMove: 'fwdBack' });
    expect(parseRule('beastCapture=diagForward')).toEqual({ beastCapture: 'diagForward' });
    expect(parseRule('guardCaptureLimit=1')).toEqual({ guardCaptureLimit: 1 });
    expect(parseRule('paladinKamikaze=nonPawn')).toEqual({ paladinKamikaze: 'nonPawn' });
    expect(parseRule('maesterStep=2')).toEqual({ maesterStep: 2 });
    expect(parseRule('paladinReturn')).toEqual({ paladinReturn: true });
    expect(() => parseRule('paladinKamikaze=sometimes')).toThrow(/bad paladinKamikaze/);
    expect(() => parseRule('maesterStep=3')).toThrow(/bad maesterStep/);
    expect(() => parseRule('guardCaptureLimit=2')).toThrow(/bad guardCaptureLimit/);
    expect(() => parseRule('nosuchrule=false')).toThrow(/unknown rule/);
    expect(() => parseRule('beastChains=maybe')).toThrow(/true or false/);
    expect(() => parseRule('promotionSet=everything')).toThrow(/bad promotionSet/);
    setRules({ beastChains: false });
    expect(ruleDiff()).toEqual({ beastChains: false });
  });

  it('archerChecks=false: the archer neither checks nor shoots a king', () => {
    const black = '8/8/8/4k3/4P3/4A3/8/K7 b - - 0 1', white = '8/8/8/4k3/4P3/4A3/8/K7 w - - 0 1';
    expect(inCheck(fromFen(black))).toBe(true);
    expect(movesFrom(fromFen(white), 'e3').some(m => m.captures.includes(parseSq('e5')))).toBe(true);
    setRules({ archerChecks: false });
    expect(inCheck(fromFen(black))).toBe(false);
    expect(movesFrom(fromFen(white), 'e3').some(m => m.captures.includes(parseSq('e5')))).toBe(false);
  });

  it('beastChains=false: a beast captures once per turn', () => {
    const pos = fromFen('7k/8/5p2/3pp3/2nS4/8/8/K7 w - - 0 1');
    expect(movesFrom(pos, 'd4').some(m => m.captures.length > 1)).toBe(true);
    setRules({ beastChains: false });
    expect(lan(pos, movesFrom(pos, 'd4').filter(m => m.captures.length))).toEqual(['Sd4xc4', 'Sd4xd5', 'Sd4xe5']);
  });

  it('guardImmune=false: any piece may capture a guard', () => {
    const pos = fromFen('3r4/8/8/4k3/3G4/8/8/K7 b - - 0 1');
    expect(lan(pos, legalMoves(pos).filter(m => m.captures.includes(parseSq('d4'))))).toEqual(['Ke5xd4']);
    setRules({ guardImmune: false });
    expect(lan(pos, legalMoves(pos).filter(m => m.captures.includes(parseSq('d4'))))).toEqual(['Ke5xd4', 'Rd8xd4']);
  });

  it('guardCaptures=any: the guard becomes a commoner and gives check', () => {
    const pos = fromFen('7k/8/8/8/3n4/3G4/8/K7 w - - 0 1'), chk = '8/8/8/8/8/3k4/3G4/K7 b - - 0 1';
    expect(movesFrom(pos, 'd3').some(m => m.captures.length)).toBe(false); // the default wall takes nothing
    expect(inCheck(fromFen(chk))).toBe(false);
    setRules({ guardCaptures: 'any' });
    expect(movesFrom(pos, 'd3').some(m => m.captures.includes(parseSq('d4')))).toBe(true);
    expect(inCheck(fromFen(chk))).toBe(true);
  });

  it('maesterLongSwap=false: the maester and the king no longer trade places across the rank', () => {
    const pos = fromFen('7k/8/8/8/8/8/pN6/M3K3 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'a1'))).toContain('Ma1<>e1');
    setRules({ maesterLongSwap: false });
    expect(lan(pos, movesFrom(pos, 'a1'))).toEqual(['Ma1-b1', 'Ma1<>b2', 'Ma1xa2']);
  });

  it('paladinKamikaze=never: the paladin survives its own capture', () => {
    const pos = fromFen('7k/8/r7/8/p7/2g5/P7/L6K w - - 0 1');
    setRules({ paladinKamikaze: 'never' });
    const cap = movesFrom(pos, 'a1').find(m => m.captures.length)!;
    expect(cap.selfRemove).toBeUndefined();
    expect(typeOf(at(makeMove(pos, cap), 'a4'))).toBe(L);
    crossCheckAttacks(120);
  });

  it('paladinKamikaze=nonPawn: it survives a pawn and dies on anything else', () => {
    const pos = fromFen('7k/8/8/8/p7/8/8/L2n3K w - - 0 1'); // a pawn on a4, a knight on d1
    const dies = (to: string) => movesFrom(pos, 'a1').find(m => m.captures.includes(parseSq(to)))!.selfRemove === true;
    setRules({ paladinKamikaze: 'always' }); // the 2017 rule
    expect([dies('a4'), dies('d1')]).toEqual([true, true]);
    setRules({ paladinKamikaze: 'nonPawn' }); // shipped since 2026-09-14
    expect([dies('a4'), dies('d1')]).toEqual([false, true]);
    const after = makeMove(pos, movesFrom(pos, 'a1').find(m => m.captures.includes(parseSq('a4')))!);
    expect(typeOf(at(after, 'a4'))).toBe(L);
    crossCheckAttacks(121);
  });

  it('paladinChecks=true: the paladin may take a king, so it checks, mates and is mating material', () => {
    const chk = '4k3/8/8/8/8/8/8/4L2K b - - 0 1';
    expect(inCheck(fromFen(chk))).toBe(false);
    expect(insufficientMaterial(fromFen('7k/8/8/8/8/8/8/KL6 w - - 0 1').board)).toBe(true);
    setRules({ paladinChecks: true });
    expect(inCheck(fromFen(chk))).toBe(true);
    expect(insufficientMaterial(fromFen('7k/8/8/8/8/8/8/KL6 w - - 0 1').board)).toBe(false);
    // It jumps friends, so a pawn in front of the king does not screen it.
    expect(inCheck(fromFen('4k3/4p3/8/8/8/8/8/4L2K b - - 0 1'))).toBe(false); // an *enemy* pawn blocks
    expect(inCheck(fromFen('4k3/8/8/8/8/8/4P3/4L2K b - - 0 1'))).toBe(true);  // its own pawn does not
    crossCheckAttacks(122);
  });

  it('paladinReturn=true: the charge — it comes home instead of dying, and the victim is gone', () => {
    const pos = fromFen('7k/8/r7/8/p7/2g5/P7/L6K w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'a1'))).toContain('La1xa4');
    setRules({ paladinReturn: true });
    const cap = movesFrom(pos, 'a1').find(m => m.captures.length)!;
    expect([lan(pos, [cap])[0], cap.selfRemove, cap.to === cap.from]).toEqual(['La1*a4', undefined, true]);
    const after = makeMove(pos, cap);
    expect([typeOf(at(after, 'a1')), at(after, 'a4')]).toEqual([L, 0]);
    crossCheckAttacks(123);
  });

  it('maesterSwapAny=true: it trades places with any friendly piece, the king excepted', () => {
    const pos = fromFen('7k/8/8/8/8/5R2/pN6/M3K3 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'a1'))).toEqual(['Ma1-b1', 'Ma1<>b2', 'Ma1<>e1', 'Ma1xa2']);
    setRules({ maesterSwapAny: true });
    expect(lan(pos, movesFrom(pos, 'a1'))).toEqual(['Ma1-b1', 'Ma1<>b2', 'Ma1<>e1', 'Ma1<>f3', 'Ma1xa2']);
    const far = makeMove(pos, movesFrom(pos, 'a1').find(m => m.to === parseSq('f3'))!);
    expect([typeOf(at(far, 'f3')), typeOf(at(far, 'a1'))]).toEqual([M, R]);
    // The king is reached only through maesterLongSwap, so turning that off leaves it behind.
    setRules({ maesterSwapAny: true, maesterLongSwap: false });
    expect(lan(pos, movesFrom(pos, 'a1'))).not.toContain('Ma1<>e1');
    crossCheckAttacks(124);
  });

  it('maesterSwapEnemy=true: it trades places with an adjacent enemy, but never with a king', () => {
    const pos = fromFen('7K/8/8/8/8/pk6/M7/8 w - - 0 1'); // The pawn can land on a2.
    const ordinary = ['Ma2-a1', 'Ma2-b1', 'Ma2-b2', 'Ma2xa3', 'Ma2xb3'];
    expect(lan(pos, movesFrom(pos, 'a2'))).toEqual(ordinary);
    setRules({ maesterSwapEnemy: true });
    const moves = movesFrom(pos, 'a2');
    expect(lan(pos, moves.filter(m => !m.swap))).toEqual(ordinary);
    expect(lan(pos, moves.filter(m => m.swap))).toEqual(['Ma2<>a3']);
    const swapped = makeMove(pos, moves.find(m => m.swap)!);
    expect([typeOf(at(swapped, 'a3')), typeOf(at(swapped, 'a2'))]).toEqual([M, P]);
    expect(colorOf(at(swapped, 'a2'))).toBe(BLACK);
    crossCheckAttacks(125);
  });

  it('maesterStep=2: it gains the second square of each ray, move-only', () => {
    const pos = fromFen('7k/8/8/8/3M4/8/8/K7 w - - 0 1');
    expect(movesFrom(pos, 'd4')).toHaveLength(8);
    setRules({ maesterStep: 2 });
    const two = movesFrom(pos, 'd4');
    expect(two).toHaveLength(16);
    expect(lan(pos, two)).toContain('Md4-d6');
    expect(two.every(m => m.captures.length === 0)).toBe(true);
    // A capture stays adjacent, so the attack set does not move.
    const blocked = fromFen('7k/8/8/3p4/3M4/8/8/K7 w - - 0 1');
    expect(lan(blocked, movesFrom(blocked, 'd4'))).not.toContain('Md4-d6');
    expect(isAttacked(blocked.board, parseSq('d6'), WHITE)).toBe(false);
    crossCheckAttacks(126);
  });

  it('maesterKingSwapAnywhere=true: the long swap stops asking for the first rank', () => {
    const pos = fromFen('7k/8/8/8/8/8/M7/4K3 w - - 0 1'); // the maester has left rank 1
    expect(lan(pos, movesFrom(pos, 'a2'))).not.toContain('Ma2<>e1');
    setRules({ maesterKingSwapAnywhere: true });
    expect(lan(pos, movesFrom(pos, 'a2'))).toContain('Ma2<>e1');
    const after = makeMove(pos, movesFrom(pos, 'a2').find(m => m.to === parseSq('e1'))!);
    expect([typeOf(at(after, 'e1')), typeOf(at(after, 'a1'))]).toEqual([M, 0]);
    expect(typeOf(at(after, 'a2'))).toBe(K);
    // Still not a duplicate of the adjacent swap the 8 neighbours already make.
    const near = fromFen('7k/8/8/8/8/8/M7/1K6 w - - 0 1');
    expect(lan(near, movesFrom(near, 'a2')).filter(x => x === 'Ma2<>b1')).toHaveLength(1);
    crossCheckAttacks(127);
  });

  it('paladinJumpsFriends=false: a friendly piece stops the ray, and screens the king it would check', () => {
    const pos = fromFen('7k/8/8/8/8/8/P7/L6K w - - 0 1'); // its own pawn on a2, directly in the way
    expect(lan(pos, movesFrom(pos, 'a1'))).toContain('La1-a3');
    setRules({ paladinJumpsFriends: false });
    expect(lan(pos, movesFrom(pos, 'a1')).filter(x => x.startsWith('La1-a'))).toEqual([]);
    // Both flags off at once: it jumps enemies but not friends, which isAttacked tracks separately.
    setRules({ paladinJumpsFriends: false, paladinBlockedByEnemies: false, paladinChecks: true });
    expect(inCheck(fromFen('4k3/8/8/8/4p3/8/8/4L2K b - - 0 1'))).toBe(true);  // an enemy pawn is jumped
    expect(inCheck(fromFen('4k3/8/8/8/8/8/4P3/4L2K b - - 0 1'))).toBe(false); // its own pawn is not
    crossCheckAttacks(129);
    setRules({ paladinJumpsFriends: false, paladinChecks: true });
    crossCheckAttacks(130);
  });

  it('promotionSet=anyNonKingNoGuard: every non-king piece but the guard', () => {
    const pos = fromFen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    setRules({ promotionSet: 'anyNonKingNoGuard' });
    expect(lan(pos, movesFrom(pos, 'a7')))
      .toEqual(['a7-a8=A', 'a7-a8=B', 'a7-a8=L', 'a7-a8=M', 'a7-a8=N', 'a7-a8=Q', 'a7-a8=R', 'a7-a8=S']);
    expect(movesFrom(pos, 'a7').some(m => m.promo === G)).toBe(false);
    setRules({ promotionSet: 'anyNonKing' });
    expect(movesFrom(pos, 'a7').some(m => m.promo === G)).toBe(true);
    expect(parseRule('promotionSet=anyNonKingNoGuard')).toEqual({ promotionSet: 'anyNonKingNoGuard' });
  });

  it('secondPlayerDoubleFirstTurn=true: Black moves twice to open, and that first move may not check', () => {
    const start = () => startPosition(CLASSIC_CHESS);
    const turns = (): number[] => {
      let pos = start();
      const seen: number[] = [];
      for (let i = 0; i < 5; i++) { seen.push(pos.turn); pos = makeMove(pos, legalMoves(pos)[0]); }
      return seen;
    };
    expect(turns()).toEqual([WHITE, BLACK, WHITE, BLACK, WHITE]);
    setRules({ secondPlayerDoubleFirstTurn: true });
    expect(turns()).toEqual([WHITE, BLACK, BLACK, WHITE, BLACK]);
    // The no-check constraint: a black queen that could check on its first move may not.
    const check = fromFen('3qk3/8/8/8/8/8/8/3K4 b - - 0 1'); // ply 1, Black to move, Qd8xd1+ style checks
    const checks = (pos: Position) => legalMoves(pos).filter(m => inCheck(makeMove(pos, m), WHITE));
    setRules();
    expect(checks(check).length).toBeGreaterThan(0);
    setRules({ secondPlayerDoubleFirstTurn: true });
    expect(checks(check)).toEqual([]);                       // …none of them survive the filter
    expect(legalMoves(check).length).toBeGreaterThan(0);      // …but the queen still has moves
    // The constraint is the first move only: after it, Black's second move may check as usual.
    const second = makeMove(check, legalMoves(check)[0]);
    expect([second.turn, second.ply]).toEqual([BLACK, 2]);
    expect(checks(second).length).toBeGreaterThan(0);
  });

  describe('secondPlayerDoubleFirstTurn: Black gets its two moves after White\'s whole first turn', () => {
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';
    const FLAME = { king: 'Flame', power: 'Haste' } as const, FROST = { king: 'Frost', power: 'Freeze' } as const;
    /** Play the LANs from `fen` and return the side of each mover ('W' or 'B'), then the side to move; a LAN that is not legal ends the list. */
    const movers = (rules: Partial<Rules>, lans: string[], fen = START): string[] => {
      setRules({ secondPlayerDoubleFirstTurn: true, ...rules });
      let pos = fromFen(fen);
      const out: string[] = [];
      for (const lan of lans) {
        const m = legalMoves(pos).find(x => toLan(pos, x) === lan);
        if (!m) { out.push(`${'WB'[pos.turn]} has no ${lan}`); return out; }
        out.push('WB'[pos.turn]);
        pos = makeMove(pos, m);
      }
      out.push('WB'[pos.turn]);
      return out;
    };

    it('a White Haste and its follow-up are one turn: then Black moves twice (T2)', () => {
      expect(movers({ kings: [FLAME, null] }, ['Nb1-a3!H', 'Na3-b1', 'Nb8-a6', 'Na6-b4', 'Nb1-a3'])).toEqual(['W', 'W', 'B', 'B', 'W', 'B']);
    });

    it('a free White mark and the ordinary move are one turn: then Black moves twice (T8)', () => {
      expect(movers({ kings: [FROST, null], markFree: true }, ['!F:a7', 'Nb1-a3', 'Nb8-a6', 'Na6-b4', 'Na3-b1'])).toEqual(['W', 'W', 'B', 'B', 'W', 'B']);
    });

    it('free marks on both sides: White one turn, Black two moves, then normal alternation (T14)', () => {
      expect(movers({ kings: [FROST, FROST], markFree: true }, ['!F:a7', 'Nb1-a3', '!F:a1', 'Nb8-a6', 'Na6-b4', 'Na3-b1', 'Nb4-a6'])).toEqual(['W', 'W', 'B', 'B', 'B', 'W', 'B', 'W']);
    });

    it('Black Haste and its follow-up spend one of the two opening actions (T9)', () => {
      expect(movers({ kings: [null, FLAME] }, ['Nb1-a3', 'Nb8-a6!H', 'Na6-b4', 'Nb4-a6', 'Na3-b1'])).toEqual(['W', 'B', 'B', 'B', 'W', 'B']);
    });

    it('a Haste as Black\'s second move adds its follow-up to the same turn (T11, as before)', () => {
      expect(movers({ kings: [null, FLAME] }, ['Nb1-a3', 'Nb8-a6', 'Na6-b4!H', 'Nb4-a6', 'Na3-b1'])).toEqual(['W', 'B', 'B', 'B', 'W', 'B']);
    });

    it('after a held White turn, Black\'s first move may not give check and its second may', () => {
      setRules({ secondPlayerDoubleFirstTurn: true, kings: [FLAME, null] });
      const at = (pos: Position, lan: string): Move => {
        const m = legalMoves(pos).find(x => toLan(pos, x) === lan);
        expect(m, `${lan} at ${toFen(pos)}`).toBeDefined();
        return m!;
      };
      const checks = (pos: Position) => legalMoves(pos).filter(m => inCheck(makeMove(pos, m), WHITE)).length;
      let pos = fromFen('3qk3/8/8/8/8/8/8/3K4 w - - 0 1');
      pos = makeMove(pos, at(pos, 'Kd1-c2!H'));
      pos = makeMove(pos, at(pos, 'Kc2-b2'));
      expect([pos.turn, pos.ply, pos.doubled]).toEqual([BLACK, 2, undefined]);
      expect(checks(pos), 'checks on Black\'s first move').toBe(0);
      pos = makeMove(pos, at(pos, 'Ke8-f7'));
      expect([pos.turn, pos.doubled]).toEqual([BLACK, true]);
      expect(checks(pos), 'checks on Black\'s second move').toBeGreaterThan(0);
      pos = makeMove(pos, at(pos, 'Kf7-e7'));
      expect([pos.turn, pos.move, pos.doubled]).toEqual([WHITE, 2, undefined]);
    });
  });

  describe('secondPlayerDoubleFirstTurn in FEN: token s', () => {
    const PENDING = '4k3/p7/8/8/8/8/q7/6K1 b - - 0 1', SECOND = `${PENDING} s`;

    it('reads s as Position.doubled and writes it back: toFen(fromFen(x)) is x for each state', () => {
      setRules({ secondPlayerDoubleFirstTurn: true });
      expect(() => fromFen(SECOND)).not.toThrow();
      expect(fromFen(SECOND).doubled).toBe(true);
      expect(fromFen(PENDING).doubled).toBeUndefined();
      for (const fen of [PENDING, SECOND, '4k3/p7/8/8/8/8/q7/6K1 b - - 0 2', '4k3/p7/8/8/8/8/q7/6K1 w - - 0 1']) expect(toFen(fromFen(fen))).toBe(fen);
      // The second move may give check (no filter), so its list is longer than the first move's.
      expect(legalMoves(fromFen(SECOND)).length).toBeGreaterThan(legalMoves(fromFen(PENDING)).length);
    });

    it('writes s after Black\'s first opening move, and the round trip keeps the legal list', () => {
      setRules({ secondPlayerDoubleFirstTurn: true });
      const pending = fromFen(PENDING), m = legalMoves(pending).find(x => toLan(pending, x) === 'a7-a6')!;
      const second = makeMove(pending, m);
      expect(toFen(second)).toBe('4k3/8/p7/8/8/8/q7/6K1 b - - 0 1 p2/s');
      let back: Position | undefined;
      expect(() => { back = fromFen(toFen(second)); }).not.toThrow();
      expect(legalMoves(back!).map(x => toLan(back!, x)).sort()).toEqual(legalMoves(second).map(x => toLan(second, x)).sort());
    });

    it('refuses s for White, after move 1, with an argument, and writes it for Black at move 1 only', () => {
      for (const fen of ['4k3/p7/8/8/8/8/q7/6K1 w - - 0 1 s', '4k3/p7/8/8/8/8/q7/6K1 b - - 0 2 s', `${PENDING} s1`]) expect(() => fromFen(fen), fen).toThrow(/bad power field/);
      setRules({ secondPlayerDoubleFirstTurn: true });
      let second: Position | undefined;
      expect(() => { second = fromFen(SECOND); }).not.toThrow();
      expect(toFen({ ...second!, turn: WHITE })).not.toMatch(/ s$/); // a turn-flipped copy writes no token the reader refuses
    });

    it('play never writes s with the rule off; a read s round-trips and changes neither the key, the legal list nor the turn', () => {
      let pos = startPosition(CLASSIC_CHESS);
      for (let i = 0; i < 6; i++) { expect(toFen(pos)).not.toMatch(/ s$/); pos = makeMove(pos, legalMoves(pos)[0]); }
      let second: Position | undefined;
      expect(() => { second = fromFen(SECOND); }).not.toThrow();
      expect(legalMoves(second!).length).toBe(legalMoves(fromFen(PENDING)).length);
      // The reader takes s whatever the rules (Position.doubled is not always absent with the rule off): the field
      // round-trips and changes neither the key nor the turn order.
      expect(second!.doubled).toBe(true);
      expect(toFen(second!)).toBe(SECOND);
      expect(positionKey(second!)).toBe(positionKey(fromFen(PENDING)));
      const m = legalMoves(second!).find(x => toLan(second!, x) === 'a7-a6')!;
      expect([makeMove(second!, m).turn, makeMove(second!, m).doubled]).toEqual([WHITE, undefined]);
    });
  });

  it('guardNoSecondRank=true: a guard may not finish a move on its own second rank, swaps included', () => {
    const pos = fromFen('7k/8/8/8/8/3G4/8/K7 w - - 0 1'); // a white guard on d3; d2 is its second rank
    expect(lan(pos, movesFrom(pos, 'd3'))).toContain('Gd3-d2');
    setRules({ guardNoSecondRank: true });
    const ms = lan(pos, movesFrom(pos, 'd3'));
    expect(ms.filter(x => x.endsWith('2'))).toEqual([]);   // c2, d2, e2 all gone
    expect(ms).toContain('Gd3-d4');                        // forward is untouched
    // A maester swap may not drop a guard there either: the friend lands on the maester's square.
    const swap = fromFen('7k/8/8/8/8/8/3M4/3G4 w - - 0 1'); // maester d2, guard d1 -> the swap would put G on d2
    setRules();
    expect(lan(swap, movesFrom(swap, 'd2'))).toContain('Md2<>d1');
    setRules({ guardNoSecondRank: true });
    expect(lan(swap, movesFrom(swap, 'd2'))).not.toContain('Md2<>d1');
    setRules({ guardNoSecondRank: true, maesterSwapAny: true });
    expect(lan(swap, movesFrom(swap, 'd2'))).not.toContain('Md2<>d1');
    // With the lab's capturing guard on, a square it may not reach is a square it does not attack.
    const cap = fromFen('7k/8/8/8/8/3G4/3p4/K7 w - - 0 1');
    setRules({ guardCaptures: 'pawns' });
    expect(isAttacked(cap.board, parseSq('d2'), WHITE)).toBe(true);
    setRules({ guardCaptures: 'pawns', guardNoSecondRank: true });
    expect(isAttacked(cap.board, parseSq('d2'), WHITE)).toBe(false);
    crossCheckAttacks(131);
    setRules({ guardCaptures: 'any', guardStep: 2, guardNoSecondRank: true });
    crossCheckAttacks(132);
  });

  it('guardNoCapital=true: a guard may not enter the capital, d4 e4 d5 e5', () => {
    const pos = fromFen('7k/8/8/8/8/3G4/8/K7 w - - 0 1'); // a white guard on d3, beside the capital
    expect(lan(pos, movesFrom(pos, 'd3')))
      .toEqual(['Gd3-c2', 'Gd3-c3', 'Gd3-c4', 'Gd3-d2', 'Gd3-d4', 'Gd3-e2', 'Gd3-e3', 'Gd3-e4']);
    setRules({ guardNoCapital: true });
    expect(lan(pos, movesFrom(pos, 'd3')))
      .toEqual(['Gd3-c2', 'Gd3-c3', 'Gd3-c4', 'Gd3-d2', 'Gd3-e2', 'Gd3-e3']); // d4 and e4 gone, the rest untouched
    // The ban is on landing, not on standing: a guard already inside the capital still moves out.
    const inside = fromFen('7k/8/8/8/3G4/8/8/K7 w - - 0 1');
    expect(lan(inside, movesFrom(inside, 'd4'))).toContain('Gd4-d3');
    expect(lan(inside, movesFrom(inside, 'd4'))).not.toContain('Gd4-d5');
    // With the lab's capturing guard on, a square it may not enter is a square it does not attack.
    setRules({ guardCaptures: 'any', guardNoCapital: true });
    crossCheckAttacks(133);
  });

  it('guardCapitalStep=true (lab): a guard standing in the capital gains the second square of each ray', () => {
    const inside = fromFen('7k/8/8/8/3G4/8/8/K7 w - - 0 1'); // a white guard on d4, a capital square
    expect(lan(inside, movesFrom(inside, 'd4'))).not.toContain('Gd4-b2');
    setRules({ guardCapitalStep: true });
    const ms = movesFrom(inside, 'd4');
    expect(ms).toHaveLength(16); // the 8 neighbours plus the far end of all 8 clear rays
    expect(lan(inside, ms)).toContain('Gd4-b2');
    expect(lan(inside, ms)).toContain('Gd4-f6');
    expect(ms.every(m => m.captures.length === 0)).toBe(true); // move-only
    expect(isAttacked(inside.board, parseSq('d6'), WHITE)).toBe(false); // move-only: no new attack
    // A guard outside the capital gets nothing, rule on: d3 is one step shy of the zone.
    const outside = fromFen('7k/8/8/8/8/3G4/8/K7 w - - 0 1');
    expect(lan(outside, movesFrom(outside, 'd3'))).not.toContain('Gd3-b1');
  });

  it('pawnCapitalCapture=true (lab): a pawn in the capital takes straight ahead, move-only for check', () => {
    // White pawn d4, a capital square, with a black knight directly ahead on d5 and both diagonals
    // empty. Off, the pawn has no move at all; on, the straight capture is the whole difference.
    const pos = fromFen('7k/8/8/3n4/3P4/8/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual([]);
    // A pawn outside the capital is the control: black pawns on b5 and c5, white pawn c4. The
    // ordinary diagonal capture stays whatever the rule says; the straight square is never taken.
    const out = fromFen('7k/8/8/1pp5/2P5/8/8/K7 w - - 0 1');
    expect(lan(out, movesFrom(out, 'c4'))).toEqual(['c4xb5']);
    setRules({ pawnCapitalCapture: true });
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual(['d4xd5']);
    expect(lan(out, movesFrom(out, 'c4'))).toEqual(['c4xb5']);
    expect(isAttacked(pos.board, parseSq('d5'), WHITE)).toBe(false); // a move, not a new attack
    const after = makeMove(pos, movesFrom(pos, 'd4')[0]);
    expect([at(after, 'd4'), typeOf(at(after, 'd5'))]).toEqual([0, P]);
    // Promotion on the last rank is the ordinary push's, rule on: the lab set's eight targets, unchanged.
    setRules({ pawnCapitalCapture: true, promotionSet: 'anyNonKingNoGuard' });
    const promo = fromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1');
    expect(movesFrom(promo, 'a7').map(m => m.promo).sort()).toEqual([Q, R, B, N, A, L, M, S].sort());
    crossCheckAttacks(135);
  });

  it('capitalSanctuary=true (lab): a capture whose victim stands in the capital is not generated', () => {
    // White rook a4 takes the d4 pawn (a capital square) and Rf3 takes the f2 pawn (not one); the
    // archer on b2 shoots d4 (`to === from`), a capture the victim test must catch like any other.
    const pos = fromFen('7k/8/8/8/R2p4/5R2/1A3p2/K7 w - - 0 1');
    const before = lan(pos, legalMoves(pos));
    expect(before).toContain('Ra4xd4');
    expect(before).toContain('Rf3xf2');
    expect(before).toContain('Ab2*d4');
    setRules({ capitalSanctuary: true });
    const after = lan(pos, legalMoves(pos));
    expect(after).not.toContain('Ra4xd4'); // the d4 pawn is inside the capital
    expect(after).not.toContain('Ab2*d4'); // …and a shot at it is a capture too
    expect(after).toContain('Rf3xf2');     // a victim outside the capital is untouched
    // Only captures are banned: moving onto an empty capital square stays legal.
    const open = fromFen('7k/8/8/8/8/8/8/K2R4 w - - 0 1');
    expect(lan(open, legalMoves(open))).toContain('Rd1-d4');
    // 'attacks' mode is not filtered, so the isAttacked mirror keeps working for check and mate.
    crossCheckAttacks(134);
  });

  it('capitalNoCapture=true (lab): a piece in the capital generates no captures but keeps its quiet moves', () => {
    // White rook d4 (a capital square) with a black pawn directly ahead on d5: off, that is one
    // capture among the ordinary rook moves; on, only the quiet moves survive.
    const pos = fromFen('7k/8/8/3p4/3R4/8/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd4'))).toContain('Rd4xd5');
    setRules({ capitalNoCapture: true });
    const quiet = lan(pos, movesFrom(pos, 'd4'));
    expect(quiet).not.toContain('Rd4xd5');
    expect(quiet).toContain('Rd4-d3'); // quiet moves are untouched, down the file…
    expect(quiet).toContain('Rd4-h4'); // …and along the rank
    expect(quiet).toHaveLength(10);    // d1-d3 and a4-h4 less d5 (the pawn blocks the d-file up)
    // A piece outside the capital is unaffected: the same rook shape on a4 still takes a5.
    const out = fromFen('7k/8/8/p7/R7/8/8/K7 w - - 0 1');
    expect(lan(out, movesFrom(out, 'a4'))).toContain('Ra4xa5');
    // 'attacks' mode is not filtered, so the isAttacked mirror keeps working for check and mate.
    crossCheckAttacks(136);
    // Composite with C2: Rd4xd6 is C5 (mover in the capital, victim outside it), Rh4xe4 is C2
    // (victim in it, mover outside). Each rule drops its own move and leaves the other, so both on
    // removes exactly the pair.
    setRules();
    const both = fromFen('7k/8/3p4/8/3Rp2R/8/8/K7 w - - 0 1');
    expect(lan(both, movesFrom(both, 'd4'))).toContain('Rd4xd6');
    expect(lan(both, movesFrom(both, 'h4'))).toContain('Rh4xe4');
    setRules({ capitalSanctuary: true });
    expect(lan(both, movesFrom(both, 'd4'))).toContain('Rd4xd6'); // victim d6 is outside the capital
    expect(lan(both, movesFrom(both, 'h4'))).not.toContain('Rh4xe4');
    setRules({ capitalNoCapture: true });
    expect(lan(both, movesFrom(both, 'd4'))).not.toContain('Rd4xd6');
    expect(lan(both, movesFrom(both, 'h4'))).toContain('Rh4xe4'); // the mover h4 is outside it
    setRules({ capitalSanctuary: true, capitalNoCapture: true });
    expect(lan(both, movesFrom(both, 'd4'))).not.toContain('Rd4xd6');
    expect(lan(both, movesFrom(both, 'h4'))).not.toContain('Rh4xe4');
    crossCheckAttacks(137);
  });

  it('the pool holds one guard and one beast per army', () => {
    expect(POOL).toBe('QOLRRBBNNAAGMMS');
    expect(POOL.split('G')).toHaveLength(2);
    expect(POOL.split('S')).toHaveLength(2);
    expect(POOL.split('L')).toHaveLength(2);
    expect(POOL).toHaveLength(15);
    for (let i = 0; i < 500; i++) expect(randomBackRank().split("S").length).toBeLessThanOrEqual(2);
  });

  it('isAttacked still agrees with genPiece("attacks") under every paladin and maester buff at once', () => {
    setRules({
      paladinKamikaze: 'nonPawn', paladinChecks: true, paladinReturn: true, paladinBlockedByEnemies: false,
      paladinJumpsFriends: false,
      maesterSwapAny: true, maesterSwapEnemy: true, maesterStep: 2, maesterKingSwapAnywhere: true,
    });
    crossCheckAttacks(128);
  });

  it('paladinBlockedByEnemies=false: the paladin jumps enemies too, and checks through them', () => {
    const pos = fromFen('7k/8/r7/8/p7/2g5/P7/L6K w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'a1'))).not.toContain('La1xa6');
    setRules({ paladinBlockedByEnemies: false });
    expect(lan(pos, movesFrom(pos, 'a1'))).toContain('La1xa6');
    // It still cannot take a king, so it still cannot check, blocked or not.
    expect(inCheck(fromFen('4k3/8/8/8/4p3/8/8/4L2K b - - 0 1'))).toBe(false);
  });

  it('bishopsOppositeColours=false: same-colour bishop pairs appear', () => {
    const draw = (n: number) => {
      let seed = 11;
      const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
      return Array.from({ length: n }, () => randomBackRank(rng));
    };
    const sameColour = (rows: string[]) => rows.filter(r => {
      const b = [...r].flatMap((p, i) => (p === 'B' ? [i] : []));
      return b.length === 2 && (b[0] + b[1]) % 2 === 0;
    }).length;
    expect(sameColour(draw(200))).toBe(0);
    setRules({ bishopsOppositeColours: false });
    expect(sameColour(draw(200))).toBeGreaterThan(0);
  });

  it('promotionSet=standard: no fairy promotions', () => {
    const pos = fromFen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    setRules({ promotionSet: 'anyNonKingNoGuard' });
    expect(movesFrom(pos, 'a7')).toHaveLength(8); // the old shipped set bars only the guard
    setRules({ promotionSet: 'standard' });
    expect(lan(pos, movesFrom(pos, 'a7'))).toEqual(['a7-a8=B', 'a7-a8=N', 'a7-a8=Q', 'a7-a8=R']);
    setRules({ promotionSet: 'anyNonKingNoFairy' });
    expect(movesFrom(pos, 'a7')).toHaveLength(4);
  });

  it('fiftyMove=false and insufficientMaterial=false: the game keeps going', () => {
    const fifty = '7k/8/8/8/8/8/P7/K7 w - - 100 60', bare = '7k/8/8/8/8/8/8/KG6 w - - 0 1';
    expect(status(fromFen(fifty))).toBe('draw50');
    expect(status(fromFen(bare))).toBe('drawMaterial');
    setRules({ fiftyMove: false, insufficientMaterial: false });
    expect(status(fromFen(fifty))).toBe('playing');
    expect(status(fromFen(bare))).toBe('playing');
  });

  // ---------------------------------------------------------------------------------------------
  // Buff candidates for the three pieces that measured far below a knight (research §18).

  it('archerMove=ortho (2017): the archer loses the diagonal step, and still never captures by displacement', () => {
    const pos = fromFen('7k/8/8/2p5/2Pp4/2A5/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'c3')))
      .toEqual(['Ac3*c5', 'Ac3-b2', 'Ac3-b3', 'Ac3-b4', 'Ac3-c2', 'Ac3-d2', 'Ac3-d3']);
    setRules({ archerMove: 'ortho' });
    expect(lan(pos, movesFrom(pos, 'c3'))).toEqual(['Ac3*c5', 'Ac3-b3', 'Ac3-c2', 'Ac3-d3']);
    crossCheckAttacks(101);
  });

  it('archerShots: plusDiag2 adds the diagonal-2 squares, ring2 the whole Chebyshev-2 ring', () => {
    const pos = fromFen('7k/8/8/4p3/4p3/2A5/8/K7 w - - 0 1'); // e5 is (+2,+2), e4 is (+2,+1)
    const shots = () => lan(pos, movesFrom(pos, 'c3')).filter(s => s.includes('*'));
    setRules({ archerShots: 'classic' }); // the shipped default widened on 2026-09-17; this test is about the others
    expect(shots()).toEqual([]);
    setRules({ archerShots: 'plusDiag2' });
    expect(shots()).toEqual(['Ac3*e5']);
    crossCheckAttacks(102);
    setRules({ archerShots: 'ring2' });
    expect(shots()).toEqual(['Ac3*e4', 'Ac3*e5']);
    expect(inCheck(fromFen('8/8/8/4k3/8/2A5/8/K7 b - - 0 1'))).toBe(true); // shoots a king at (+2,+2)
    crossCheckAttacks(103);
  });

  it('archerShots: plusDiagFwd2 widens only the forward two-square diagonals, mirrored for Black', () => {
    setRules({ archerShots: 'plusDiagFwd2' });
    const w = fromFen('7k/8/8/p3p3/8/2A5/8/K3p3 w - - 0 1'); // a5 and e5 are forward for White; e1 is not
    expect(lan(w, movesFrom(w, 'c3')).filter(s => s.includes('*'))).toEqual(['Ac3*a5', 'Ac3*e5']);
    const b = fromFen('P6k/8/2a5/8/P3P3/8/8/K7 b - - 0 1'); // a4 and e4 are forward for Black; a8 is not
    expect(lan(b, movesFrom(b, 'c6')).filter(s => s.includes('*'))).toEqual(['Ac6*a4', 'Ac6*e4']);
    crossCheckAttacks(104);
  });

  it('archerShots: the three middle lab sets, for both colours (2026-10-04)', () => {
    // An archer with enemy pawns on its four diagonal neighbours and on the whole ring two away.
    const w = fromFen('k7/8/1ppppp2/1pp1pp2/1p1A1p2/1pp1pp2/1ppppp2/7K w - - 0 1');
    const b = fromFen('7k/1PPPPP2/1PP1PP2/1P1a1P2/1PP1PP2/1PPPPP2/8/K7 b - - 0 1');
    const shots = (pos: Position, from: string) => lan(pos, movesFrom(pos, from)).filter(x => x.includes('*')).map(x => x.slice(4));
    const near = (pos: Position, from: string) => shots(pos, from).filter(t => Math.abs(t.charCodeAt(1) - from.charCodeAt(1)) === 1);
    const WHITE_SHOTS = { // seen from d4, White's forward is up
      plusDiagFwd2: ['b4', 'b6', 'c3', 'c5', 'd2', 'd6', 'e3', 'e5', 'f4', 'f6'],
      plusDiagFwd2Clear: ['b4', 'c3', 'c5', 'd2', 'd6', 'e3', 'e5', 'f4'], // b6 and f6: c5 and e5 are in the way
      fwd2NoBack: ['b4', 'b6', 'c3', 'c5', 'd6', 'e3', 'e5', 'f4', 'f6'],
      fwd2NoSide: ['b6', 'c3', 'c5', 'd2', 'd6', 'e3', 'e5', 'f6'],
    };
    const BLACK_SHOTS = { // seen from d5, Black's forward is down
      plusDiagFwd2: ['b3', 'b5', 'c4', 'c6', 'd3', 'd7', 'e4', 'e6', 'f3', 'f5'],
      plusDiagFwd2Clear: ['b5', 'c4', 'c6', 'd3', 'd7', 'e4', 'e6', 'f5'],
      fwd2NoBack: ['b3', 'b5', 'c4', 'c6', 'd3', 'e4', 'e6', 'f3', 'f5'],
      fwd2NoSide: ['b3', 'c4', 'c6', 'd3', 'd7', 'e4', 'e6', 'f3'],
    };
    (Object.keys(WHITE_SHOTS) as (keyof typeof WHITE_SHOTS)[]).forEach((set, i) => {
      setRules({ archerShots: set });
      expect(shots(w, 'd4'), set).toEqual(WHITE_SHOTS[set]);
      expect(shots(b, 'd5'), set).toEqual(BLACK_SHOTS[set]);
      expect(near(w, 'd4')).toEqual(['c3', 'c5', 'e3', 'e5']); // the diagonal neighbours stay in every set
      crossCheckAttacks(150 + i, 300);
    });
    // plusDiagFwd2Clear: one blocker stops one shot; a blocker of either colour, and only on the forward side.
    setRules({ archerShots: 'plusDiagFwd2Clear' });
    const one = fromFen('k7/8/1p3p2/2P5/3A4/8/8/7K w - - 0 1'); // c5 is White's own pawn, e5 empty
    expect(shots(one, 'd4')).toEqual(['f6']);
    // Check: the archer gives check over an empty square only, and the blocker is pinned.
    const clearKing = '8/8/8/4k3/8/2A5/8/K7 b - - 0 1', blocked = '8/8/8/4k3/3p4/2A5/8/K7 b - - 0 1';
    expect(inCheck(fromFen(clearKing))).toBe(true);
    expect(inCheck(fromFen(blocked))).toBe(false);
    const pinned = fromFen(blocked);
    expect(lan(pinned, movesFrom(pinned, 'd4'))).toEqual(['d4xc3']); // d4-d3 would open the shot
    expect(lan(pinned, searchLegal(pinned).filter(m => m.from === parseSq('d4')))).toEqual(['d4xc3']);
    // Black's archer shoots down the board: f6 to d4 over e5.
    const blackPin = fromFen('8/8/5a2/4P3/3K4/8/8/7k w - - 0 1');
    expect(inCheck(blackPin)).toBe(false);
    expect(lan(blackPin, movesFrom(blackPin, 'e5'))).toEqual(['e5xf6']);
    expect(inCheck(fromFen('8/8/5a2/8/3K4/8/8/7k w - - 0 1'))).toBe(true);
    // The other sets ignore the blocker, as today's default does.
    for (const set of ['plusDiagFwd2', 'fwd2NoBack', 'fwd2NoSide'] as const) { setRules({ archerShots: set }); expect(inCheck(fromFen(blocked)), set).toBe(true); }
  });

  it('archerShots: far2 and over2, two-square shots only, for both colours (2026-10-04)', () => {
    const w = fromFen('k7/8/1ppppp2/1pp1pp2/1p1A1p2/1pp1pp2/1ppppp2/7K w - - 0 1');
    const b = fromFen('7k/1PPPPP2/1PP1PP2/1P1a1P2/1PP1PP2/1PPPPP2/8/K7 b - - 0 1');
    const shots = (pos: Position, from: string) => lan(pos, movesFrom(pos, from)).filter(x => x.includes('*')).map(x => x.slice(4)).sort();
    // far2: no diagonal neighbour, every two-square shot through blockers.
    setRules({ archerShots: 'far2' });
    expect(shots(w, 'd4')).toEqual(['b4', 'b6', 'd2', 'd6', 'f4', 'f6']);
    expect(shots(b, 'd5')).toEqual(['b3', 'b5', 'd3', 'd7', 'f3', 'f5']);
    crossCheckAttacks(160, 300);
    // over2: the same squares, only over a piece; here only the diagonal neighbours are occupied.
    setRules({ archerShots: 'over2' });
    expect(shots(w, 'd4')).toEqual(['b6', 'f6']);
    expect(shots(b, 'd5')).toEqual(['b3', 'f3']);
    crossCheckAttacks(161, 300);
    // Check only over a piece; a piece that would fill the square between cannot go there.
    const open = '8/8/8/4k3/8/2A5/8/K7 b - - 0 1', screened = '8/8/8/4k3/3p4/2A5/8/K7 b - - 0 1';
    expect(inCheck(fromFen(open))).toBe(false);
    expect(inCheck(fromFen(screened))).toBe(true);
    const screen = fromFen('8/8/8/1n2k3/8/2A5/8/K7 b - - 0 1');
    expect(movesFrom(screen, 'b5').some(m => m.to === parseSq('d4'))).toBe(false);
    expect(searchLegal(screen).some(m => m.from === parseSq('b5') && m.to === parseSq('d4'))).toBe(false);
    setRules({ archerShots: 'far2' });
    expect(inCheck(fromFen(open))).toBe(true);
    // nearOver2: over2's shots and the four diagonal neighbours, which need nothing between.
    setRules({ archerShots: 'nearOver2' });
    expect(shots(w, 'd4')).toEqual(['b6', 'c3', 'c5', 'e3', 'e5', 'f6']);
    expect(shots(b, 'd5')).toEqual(['b3', 'c4', 'c6', 'e4', 'e6', 'f3']);
    crossCheckAttacks(162, 300);
    expect(inCheck(fromFen(open))).toBe(false);
    expect(inCheck(fromFen(screened))).toBe(true);
    expect(inCheck(fromFen('8/8/8/4k3/3A4/8/8/K7 b - - 0 1'))).toBe(true);
    expect(searchLegal(screen).some(m => m.from === parseSq('b5') && m.to === parseSq('d4'))).toBe(false);
    // fwdNearOver2: only the two forward diagonal neighbours, and over2's shots.
    setRules({ archerShots: 'fwdNearOver2' });
    expect(shots(w, 'd4')).toEqual(['b6', 'c5', 'e5', 'f6']);
    expect(shots(b, 'd5')).toEqual(['b3', 'c4', 'e4', 'f3']);
    crossCheckAttacks(163, 300);
    expect(inCheck(fromFen('8/8/8/4k3/3A4/8/8/K7 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('8/8/8/8/3A4/4k3/8/K7 b - - 0 1'))).toBe(false);
    expect(inCheck(fromFen(screened))).toBe(true);
    expect(searchLegal(screen).some(m => m.from === parseSq('b5') && m.to === parseSq('d4'))).toBe(false);
  });

  it('guardCaptures=pawns (lab): it clears pawns only, gives no check either way and still cannot mate', () => {
    const pos = fromFen('7k/8/8/8/3pn3/3G4/8/K7 w - - 0 1');
    expect(movesFrom(pos, 'd3').some(m => m.captures.length)).toBe(false); // the shipped wall
    setRules({ guardCaptures: 'pawns' });
    expect(lan(pos, movesFrom(pos, 'd3').filter(m => m.captures.length))).toEqual(['Gd3xd4']); // …not the knight
    expect(inCheck(fromFen('8/8/8/8/8/3k4/3G4/K7 b - - 0 1'))).toBe(false);
    expect(insufficientMaterial(fromFen('7k/8/8/8/8/8/8/KG6 w - - 0 1').board)).toBe(true);
    crossCheckAttacks(104);
  });

  it('guardStep=2 (lab): the guard gains the second square of each ray', () => {
    const pos = fromFen('7k/8/8/3p4/3G4/3P4/8/K7 w - - 0 1');
    const ms = movesFrom(pos, 'd4');
    expect(ms).toHaveLength(6); // the 8 neighbours less the two pawns; neither is a target
    expect(lan(pos, ms)).not.toContain('Gd4-b2');
    setRules({ guardStep: 2 });
    const two = movesFrom(pos, 'd4');
    expect(two).toHaveLength(12); // 6 steps + the second square of the 6 unblocked rays
    expect(lan(pos, two)).toContain('Gd4-b2');
    expect(lan(pos, two)).not.toContain('Gd4-d6'); // the enemy pawn on d5 blocks the ray
    crossCheckAttacks(105);
  });

  it('beastMove=forward (2017): the beast may only step straight ahead', () => {
    setRules({ beastCaptureForward: false }); // the 2017 reading keeps the blind spot
    const pos = fromFen('7k/8/8/3p4/3S4/8/8/K7 w - - 0 1'); // the pawn ahead is the blind spot
    const ms = movesFrom(pos, 'd4');
    expect(ms).toHaveLength(7);
    expect(ms.every(m => m.captures.length === 0)).toBe(true);
    crossCheckAttacks(106);
    setRules({ beastMove: 'forward' });
    // Movement is forward-only now, but the capture rule is separate: the pawn ahead is still a target.
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual(['Sd4xd5']);
  });

  it('beastCaptureForward=false (lab): the blind spot reading spares the square straight ahead', () => {
    const pos = fromFen('7k/8/8/3p4/3S4/8/8/K7 w - - 0 1');
    const kingAhead = '8/8/8/3k4/3S4/8/8/K7 b - - 0 1';
    expect(lan(pos, movesFrom(pos, 'd4').filter(m => m.captures.length))).toEqual(['Sd4xd5']); // shipped reading
    expect(inCheck(fromFen(kingAhead))).toBe(true);
    setRules({ beastCaptureForward: false });
    expect(movesFrom(pos, 'd4').some(m => m.captures.length)).toBe(false);
    expect(inCheck(fromFen(kingAhead))).toBe(false);
    crossCheckAttacks(107);
  });


  // -------------------------------------------------------------------------------------------
  // A guard on a budget (research: the pawn harvester of the buffed set). Lab-only since §6.9:
  // under the defaults `guardCaptures: 'none'` means no guard move ever carries a capture, so no
  // guard can become spent and the SPENT bit never appears in a shipped game.

  it('guardCaptureLimit=1 (lab): one capture per guard for its whole life, and its twin keeps its own', () => {
    // The promoted-guard clause below needs a promotion set that still offers one (§6.13 bars it by default).
    setRules({ guardCaptures: 'pawns', guardCaptureLimit: 1, promotionSet: 'anyNonKing' });
    const pos = fromFen('7k/8/8/8/2pppp2/3G2G1/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd3').filter(m => m.captures.length))).toEqual(['Gd3xc4', 'Gd3xd4', 'Gd3xe4']);
    expect(isAttacked(pos.board, parseSq('d4'), WHITE)).toBe(true);

    const after = makeMove(pos, movesFrom(pos, 'd3').find(m => m.captures.includes(parseSq('d4')))!);
    expect(at(after, 'd4') & SPENT).toBe(SPENT);          // the flag rides in the piece byte
    expect(typeOf(at(after, 'd4'))).toBe(G);              // …and typeOf masks it off
    expect(toFen(after).split(' ')[0]).toContain('H');    // …and a FEN round-trip keeps it
    expect(at(fromFen(toFen(after)), 'd4')).toBe(at(after, 'd4'));
    const spent = { ...after, turn: WHITE } as Position; // let the same side move again
    expect(movesFrom(spent, 'd4').some(m => m.captures.length)).toBe(false);
    expect(isAttacked(spent.board, parseSq('e4'), WHITE)).toBe(false); // the spent guard stops attacking
    expect(isAttacked(spent.board, parseSq('f4'), WHITE)).toBe(true);  // …its twin on g3 does not
    expect(movesFrom(spent, 'd4').length).toBeGreaterThan(0);         // it is still a wall that walks
    expect(lan(spent, movesFrom(spent, 'g3').filter(m => m.captures.length))).toEqual(['Gg3xf4']);

    // A promoted guard is a new guard: the flag is not inherited from anything.
    const promo = fromFen('7k/P7/8/3p4/8/8/8/K7 w - - 0 1');
    const toGuard = movesFrom(promo, 'a7').find(m => m.promo === G)!;
    expect(makeMove(promo, toGuard).board[parseSq('a8')] & SPENT).toBe(0);

    crossCheckAttacks(108); // spent and unspent guards on the same board: isAttacked must follow both
    setRules({ guardCaptures: 'pawns', guardCaptureLimit: 0 });
    expect(movesFrom(spent, 'd4').some(m => m.captures.length)).toBe(true); // the cap off: it eats again
    setRules(); // the shipped wall: the spent flag on the board is inert, because nothing may capture
    expect(movesFrom(spent, 'd4').some(m => m.captures.length)).toBe(false);
  });

  // -------------------------------------------------------------------------------------------
  // The designer's 2021 "Chess Expansion Concept" archer and beast (drive-remaining-folders.md §9).

  it('archerMove=fwdBack (2021): the archer steps 1 ahead or 1 back, and still never captures by displacement', () => {
    const pos = fromFen('7k/8/8/8/2p5/2A5/8/K7 w - - 0 1');
    setRules({ archerMove: 'fwdBack' });
    expect(lan(pos, movesFrom(pos, 'c3'))).toEqual(['Ac3-c2']); // c4 holds the pawn; steps never take
    crossCheckAttacks(109);
  });

  it('archerShots=forward3 (2021): the two forward diagonals and the square two ahead, per side', () => {
    const w = fromFen('k7/8/8/2p5/1p1p4/2A5/1p1p4/2p4K w - - 0 1');
    const shots = (pos: Position, from: string) => lan(pos, movesFrom(pos, from)).filter(x => x.includes('*'));
    expect(shots(w, 'c3')).toEqual(['Ac3*c1', 'Ac3*c5']);
    setRules({ archerShots: 'forward3' });
    expect(shots(w, 'c3')).toEqual(['Ac3*b4', 'Ac3*c5', 'Ac3*d4']);
    // "Forward" is the shooting side's own direction, so Black shoots the other way.
    const b = fromFen('7k/1P1P4/2a5/1P1P4/2P5/8/8/7K b - - 0 1');
    expect(shots(b, 'c6')).toEqual(['Ac6*b5', 'Ac6*c4', 'Ac6*d5']);
    expect(inCheck(fromFen('2K5/8/2a5/8/8/8/8/7k w - - 0 1'))).toBe(false); // c8 is 2 *behind* a black archer on c6
    expect(inCheck(fromFen('7k/8/2a5/8/2K5/8/8/8 w - - 0 1'))).toBe(true); // c4 is 2 ahead of it
    crossCheckAttacks(110);
  });

  it('beastMove=diagFwdBack (2021): the beast steps on the four diagonals', () => {
    const pos = fromFen('7k/8/8/8/3S4/8/8/K7 w - - 0 1');
    expect(movesFrom(pos, 'd4')).toHaveLength(8); // the default steps everywhere
    setRules({ beastMove: 'diagFwdBack' });
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual(['Sd4-c3', 'Sd4-c5', 'Sd4-e3', 'Sd4-e5']);
    crossCheckAttacks(111);
  });

  it('beastCapture=diagForward (2021): the two forward diagonals only, chains along the same two', () => {
    const pos = fromFen('7k/8/3p4/2p1p3/2pSp3/2p1p3/8/K7 w - - 0 1');
    expect(movesFrom(pos, 'd4').filter(m => m.captures.length).length).toBeGreaterThan(4);
    setRules({ beastCapture: 'diagForward' });
    expect(lan(pos, movesFrom(pos, 'd4')))
      .toEqual(['Sd4-d3', 'Sd4-d5', 'Sd4xc5', 'Sd4xc5xd6', 'Sd4xe5', 'Sd4xe5xd6']);
    expect(inCheck(fromFen('7k/8/8/2k5/3S4/8/8/K7 b - - 0 1'))).toBe(true); // forward diagonal
    expect(inCheck(fromFen('7k/8/8/8/3S4/2k5/8/K7 b - - 0 1'))).toBe(false); // the maul is gone
    crossCheckAttacks(112);
  });

  it('beastCapture=diagonal (lab): the four diagonals only, colour-independent, chains from the new square', () => {
    // A beast on d4 with a black pawn on all 8 neighbours, plus b2 behind c3 for a chain step.
    const pos = fromFen('7k/8/8/2ppp3/2pSp3/2ppp3/1p6/7K w - - 0 1');
    const firsts = (ms: Move[]) => lan(pos, ms.filter(m => m.captures.length === 1));
    // Control: the shipped reading takes every neighbour, so 8 first steps.
    expect(firsts(movesFrom(pos, 'd4'))).toEqual(['Sd4xc3', 'Sd4xc4', 'Sd4xc5', 'Sd4xd3', 'Sd4xd5', 'Sd4xe3', 'Sd4xe4', 'Sd4xe5']);
    expect(parseRule('beastCapture=diagonal')).toEqual({ beastCapture: 'diagonal' });
    setRules({ beastCapture: 'diagonal' });
    // Only the four diagonal neighbours, and the chain continues from c3 onto b2. The b2 pawn is
    // not adjacent to d4, so that move exists only as a chain step.
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual(['Sd4xc3', 'Sd4xc3xb2', 'Sd4xc5', 'Sd4xe3', 'Sd4xe5']);
    expect(inCheck(fromFen('8/8/8/3k4/2S5/8/8/7K b - - 0 1'))).toBe(true);  // diagonal = check
    expect(inCheck(fromFen('8/8/8/8/3Sk3/8/8/7K b - - 0 1'))).toBe(false); // orthogonal is not
    crossCheckAttacks(113);
  });

  it('isAttacked still agrees with genPiece("attacks") under the whole 2021 concept set', () => {
    setRules(CONCEPT_2021);
    crossCheckAttacks(31);
  });

  it('isAttacked still agrees with genPiece("attacks") under flipped rules', () => {
    setRules({ guardCaptures: 'any', guardImmune: false, paladinBlockedByEnemies: false, archerChecks: false });
    crossCheckAttacks(13);
  });

  it('isAttacked still agrees with genPiece("attacks") under the whole buff set', () => {
    setRules(BUFFED);
    crossCheckAttacks(23);
  });
});

/**
 * Ogre and Catapult behavior, including historical lab readings. Ogre joined the pool on 2026-09-24; a Catapult is available through `--pool` or
 * an explicit back rank, so nothing below can change the shipped game. Report:
 * `docs/research/sim-new-pieces-2026-09-14.md`.
 */
describe('ogre (lab)', () => {
  afterEach(() => setRules());
  // White ogre c4. b4 and c5 are black pawns (take them or shove them), d4 is a white pawn whose
  // shove square e4 is occupied by a knight.
  const pos = fromFen('k7/8/8/2p5/1pOPn3/8/8/7K w - - 0 1');

  it('steps and captures like a king, and shoves a neighbour one square straight away', () => {
    expect(lan(pos, movesFrom(pos, 'c4'))).toEqual([
      'Oc4-b3', 'Oc4-b5', 'Oc4-c3', 'Oc4-d3', 'Oc4-d5', // the 5 empty neighbours
      'Oc4>b4-a4', 'Oc4>c5-c6',                         // shoves: an enemy either way
      'Oc4xb4', 'Oc4xc5',                               // and the same two as captures
    ]);
    // d4 is a friend and could be shoved, but e4 is occupied, so that shove is not generated.
    expect(lan(pos, movesFrom(pos, 'c4')).some(s => s.includes('d4'))).toBe(false);
  });

  it('push is the default; the explicit repel alternative stays in place', () => {
    expect(DEFAULT_RULES.ogreMode).toBe('push');
    setRules({ ogreMode: 'repel' });
    const shove = () => movesFrom(pos, 'c4').find(m => m.shove && m.shove.from === parseSq('c5'))!;
    const repel = makeMove(pos, shove());
    expect([typeOf(at(repel, 'c4')), at(repel, 'c5'), typeOf(at(repel, 'c6'))]).toEqual([O, 0, P]);
    setRules({ ogreMode: 'push' });
    expect(lan(pos, movesFrom(pos, 'c4'))).toContain('Oc4>c5-c6'); // the notation does not change
    const push = makeMove(pos, shove());
    expect([at(push, 'c4'), typeOf(at(push, 'c5')), typeOf(at(push, 'c6'))]).toEqual([0, O, P]);
  });

  it('shoves a guard — the one piece nothing else can move', () => {
    const g = fromFen('k7/8/8/8/2Og4/8/8/7K w - - 0 1');
    expect(lan(g, movesFrom(g, 'c4'))).toContain('Oc4>d4-e4');
    expect(lan(g, movesFrom(g, 'c4'))).not.toContain('Oc4xd4'); // immortal, as always
    expect(typeOf(at(makeMove(g, movesFrom(g, 'c4').find(m => m.shove)!), 'e4'))).toBe(G);
  });

  it('never shoves a king of either colour, though it may still capture one', () => {
    const k = fromFen('8/8/8/8/1KOk4/8/8/8 w - - 0 1');
    expect(lan(k, movesFrom(k, 'c4')))
      .toEqual(['Oc4-b3', 'Oc4-b5', 'Oc4-c3', 'Oc4-c5', 'Oc4-d3', 'Oc4-d5', 'Oc4xd4']);
  });

  it('refuses a target off the board or already occupied', () => {
    // Ogre b3: a4 would be shoved off the left edge, b4 onto the black pawn already on b5.
    const e = fromFen('k7/8/8/1p6/Pn6/1O6/8/7K w - - 0 1');
    expect(lan(e, movesFrom(e, 'b3')))
      .toEqual(['Ob3-a2', 'Ob3-a3', 'Ob3-b2', 'Ob3-c2', 'Ob3-c3', 'Ob3-c4', 'Ob3xb4']);
  });

  it('a repel obeys ordinary legality, and can unmask a check', () => {
    setRules({ ogreMode: 'repel' });
    // Shoving the e4 pawn aside would open the e-file onto White's own king: illegal.
    const pin = fromFen('4r2k/8/8/8/3OP3/8/8/4K3 w - - 0 1');
    expect(lan(pin, movesFrom(pin, 'd4'))).not.toContain('Od4>e4-f4');
    // The mirror: the same shove opens the file onto the *enemy* king, which is a discovered check.
    const disc = fromFen('4k3/8/8/3Op3/8/8/8/4R2K w - - 0 1');
    const m = movesFrom(disc, 'd5').find(x => x.shove)!;
    expect(toLan(disc, m)).toBe('Od5>e5-f5');
    expect(inCheck(makeMove(disc, m))).toBe(true);
  });

  it('an ogre attacks its 8 neighbours and nothing else; a shove creates no attack', () => {
    expect(inCheck(fromFen('8/8/8/3k4/3O4/8/8/7K b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('8/8/8/4k3/8/3O4/8/7K b - - 0 1'))).toBe(false);
    crossCheckAttacks(140);
    setRules({ ogreMode: 'push' });
    crossCheckAttacks(141);
  });

  it('ogreHop: off, a piece blocks; on, the ogre jumps exactly one and lands beyond it', () => {
    expect(lan(pos, movesFrom(pos, 'c4'))).not.toContain('Oc4-c6');
    setRules({ ogreHop: true });
    const hops = lan(pos, movesFrom(pos, 'c4'));
    expect(hops).toContain('Oc4-a4'); // over the black pawn on b4
    expect(hops).toContain('Oc4-c6'); // over the black pawn on c5
    expect(hops).not.toContain('Oc4-e4'); // over the friend on d4, but e4 is occupied
    // A king may be jumped — a hop displaces nothing — unlike a shove, which never moves one.
    const overKing = fromFen('k7/8/8/8/3K4/3O4/8/8 w - - 0 1'); // white king d4, white ogre d3
    expect(lan(overKing, movesFrom(overKing, 'd3'))).toContain('Od3-d5');
  });

  it('a hop may not land on an occupied square or carry the ogre over two pieces', () => {
    // Ogre a1; friends a2 and b2, enemy c3. Only a2 has an empty square beyond it (a3).
    const wall = fromFen('k7/8/8/8/8/2p5/PP6/O6K w - - 0 1');
    setRules({ ogreHop: true });
    const hops = lan(wall, movesFrom(wall, 'a1'));
    expect(hops).toContain('Oa1-a3'); // over the friend a2 onto the empty a3
    expect(hops).not.toContain('Oa1-c3'); // over the friend b2: the landing square is occupied
    expect(hops).not.toContain('Oa1-d4'); // a hop never carries it over two pieces
  });

  it('ogreStep2: off one step, on the second square through an empty middle', () => {
    expect(lan(pos, movesFrom(pos, 'c4'))).not.toContain('Oc4-a2');
    setRules({ ogreStep2: true });
    const steps = lan(pos, movesFrom(pos, 'c4'));
    expect(steps).toContain('Oc4-a2'); // b3 is empty
    expect(steps).toContain('Oc4-e6'); // d5 is empty
    expect(steps).not.toContain('Oc4-c6'); // the pawn on c5 blocks the ray
    expect(steps).not.toContain('Oc4-e4'); // the friend on d4 blocks the ray
  });

  it('neither reading changes a shove, a capture or the attack set', () => {
    const tips = (ms: string[]) => ms.filter(s => s.includes('>') || s.includes('x'));
    const off = lan(pos, movesFrom(pos, 'c4'));
    setRules({ ogreHop: true, ogreStep2: true });
    const on = lan(pos, movesFrom(pos, 'c4'));
    expect(tips(on)).toEqual(tips(off));
    crossCheckAttacks(149); // move-only either way: isAttacked still sees the 8 neighbours only
  });
});

/**
 * The Ogre taking readings (2026-09-17, `docs/research/sim-ogre-taking-2026-09-17.md`): `ogreNoCapture`
 * (a pure relocator) and `ogreShoveFriends` (who it may shove). Both default off / `both`, so nothing
 * here changes the shipped game or the other ogre readings; both are rules of capture, so
 * `crossCheckAttacks` is the consistency proof.
 */
describe('ogre taking readings (lab)', () => {
  afterEach(() => setRules());
  // Same board as the ogre tests: white ogre c4, black pawns b4 and c5 (a capture and a shove each),
  // a white pawn d4 (the friend shove is blocked by the knight e4, so it is not in the lists).
  const pos = fromFen('k7/8/8/2p5/1pOPn3/8/8/7K w - - 0 1');

  it('ogreNoCapture: every capture goes, every shove stays, and it attacks nothing', () => {
    const captures = () => {
      const out: Move[] = [];
      genPiece(pos.board, parseSq('c4'), 'captures', out);
      return out;
    };
    expect(lan(pos, captures())).toEqual(['Oc4xb4', 'Oc4xc5']); // the control: two captures generated
    expect(lan(pos, movesFrom(pos, 'c4'))).toEqual([
      'Oc4-b3', 'Oc4-b5', 'Oc4-c3', 'Oc4-d3', 'Oc4-d5',
      'Oc4>b4-a4', 'Oc4>c5-c6', 'Oc4xb4', 'Oc4xc5',
    ]);
    setRules({ ogreNoCapture: true });
    expect(captures()).toEqual([]); // not generated at all, not merely filtered from the list
    expect(lan(pos, movesFrom(pos, 'c4'))).toEqual([
      'Oc4-b3', 'Oc4-b5', 'Oc4-c3', 'Oc4-d3', 'Oc4-d5', 'Oc4>b4-a4', 'Oc4>c5-c6',
    ]);
    expect(isAttacked(pos.board, parseSq('b4'), WHITE)).toBe(false); // the capture is gone…
    expect(isAttacked(pos.board, parseSq('a4'), WHITE)).toBe(false); // …and a shove was never an attack
    // Check and mate follow capture: a king beside a no-capture ogre is not in check, and a lone
    // ogre is not mating material, so K+O vs K is a material draw.
    const beside = '8/8/8/8/3Ok3/8/8/7K b - - 0 1';
    const lone = '7k/8/8/8/8/8/8/KO6 w - - 0 1';
    setRules();
    expect(inCheck(fromFen(beside))).toBe(true);                  // controls: the ordinary ogre…
    expect(insufficientMaterial(fromFen(lone).board)).toBe(false); // …checks and is mating material
    setRules({ ogreNoCapture: true });
    expect(inCheck(fromFen(beside))).toBe(false);
    expect(insufficientMaterial(fromFen(lone).board)).toBe(true);
    expect(status(fromFen(lone))).toBe('drawMaterial');
    expect(parseRule('ogreNoCapture=true')).toEqual({ ogreNoCapture: true });
    crossCheckAttacks(150);
  });

  it('ogreShoveFriends: both (default) shoves either side; enemies only enemies; friends only friends', () => {
    // White ogre c4; black pawn c5 (shove to c6) is an enemy, white pawn b4 (shove to a4) a friend.
    const mixed = fromFen('k7/8/8/2p5/1PO5/8/8/7K w - - 0 1');
    const lans = () => lan(mixed, movesFrom(mixed, 'c4'));
    const shoves = () => lans().filter(s => s.includes('>'));
    expect(DEFAULT_RULES.ogreShoveFriends).toBe('both');
    expect(shoves()).toEqual(['Oc4>b4-a4', 'Oc4>c5-c6']); // the shipped reading: either side
    setRules({ ogreShoveFriends: 'enemies' });
    expect(lans()).toEqual([
      'Oc4-b3', 'Oc4-b5', 'Oc4-c3', 'Oc4-d3', 'Oc4-d4', 'Oc4-d5', 'Oc4>c5-c6', 'Oc4xc5',
    ]);
    setRules({ ogreShoveFriends: 'friends' });
    expect(lans()).toEqual([
      'Oc4-b3', 'Oc4-b5', 'Oc4-c3', 'Oc4-d3', 'Oc4-d4', 'Oc4-d5', 'Oc4>b4-a4', 'Oc4xc5',
    ]);
    expect(parseRule('ogreShoveFriends=enemies')).toEqual({ ogreShoveFriends: 'enemies' });
    expect(() => parseRule('ogreShoveFriends=guards')).toThrow(/bad ogreShoveFriends/);
    crossCheckAttacks(151); // the shove is not an attack: isAttacked is the same under every value
  });
});

describe('catapult (lab)', () => {
  afterEach(() => setRules());
  // White catapult c1; black pawn c3 is the screen, black knight c5 the piece behind it.
  const pos = fromFen('7k/8/8/2n5/8/2p5/8/2C4K w - - 0 1');

  it('slides like a rook through empty squares and takes only by lobbing over an enemy screen', () => {
    expect(lan(pos, movesFrom(pos, 'c1'))).toEqual([
      'Cc1*c5',                                                   // the lob, fired from c1
      'Cc1-a1', 'Cc1-b1', 'Cc1-c2', 'Cc1-d1', 'Cc1-e1', 'Cc1-f1', 'Cc1-g1',
    ]);
    const after = makeMove(pos, movesFrom(pos, 'c1').find(m => m.captures.length)!);
    expect([typeOf(at(after, 'c1')), at(after, 'c5'), typeOf(at(after, 'c3'))]).toEqual([C, 0, P]);
  });

  it('land: the same shot, but it moves onto the square it cleared', () => {
    setRules({ catapultCapture: 'land' });
    expect(lan(pos, movesFrom(pos, 'c1'))).toContain('Cc1xc5');
    const after = makeMove(pos, movesFrom(pos, 'c1').find(m => m.captures.length)!);
    expect([at(after, 'c1'), typeOf(at(after, 'c5'))]).toEqual([0, C]);
  });

  it('a friendly screen is no shot, and a friend behind an enemy screen is no target', () => {
    const friendScreen = fromFen('7k/8/8/2n5/8/2P5/8/2C4K w - - 0 1');
    const friendBeyond = fromFen('7k/8/8/2N5/8/2p5/8/2C4K w - - 0 1');
    for (const p of [friendScreen, friendBeyond]) {
      expect(movesFrom(p, 'c1').filter(m => m.captures.length)).toEqual([]);
    }
  });

  it('the target may be any distance beyond the screen, and may never be a guard', () => {
    const far = fromFen('2n4k/8/8/8/8/8/2p5/2C4K w - - 0 1');
    expect(lan(far, movesFrom(far, 'c1'))).toContain('Cc1*c8');
    const guard = fromFen('7k/8/8/2g5/8/2p5/8/2C4K w - - 0 1');
    expect(movesFrom(guard, 'c1').filter(m => m.captures.length)).toEqual([]);
  });

  it('gives check through the screen, and the king may not stay on the lobbed line', () => {
    const chk = fromFen('8/8/8/2k5/8/2p5/8/2C4K b - - 0 1');
    expect(inCheck(chk)).toBe(true);
    // c4 and c6 are still behind the same screen; the pawn's only move keeps the line open too.
    expect(lan(chk, legalMoves(chk)))
      .toEqual(['Kc5-b4', 'Kc5-b5', 'Kc5-b6', 'Kc5-d4', 'Kc5-d5', 'Kc5-d6']);
  });

  it('isAttacked agrees with the generated lobs, in both capture modes', () => {
    crossCheckAttacks(142);
    setRules({ catapultCapture: 'land' });
    crossCheckAttacks(143);
  });
});

describe('ogre and catapult: notation, FEN and the pool', () => {
  afterEach(() => setRules());

  it('FEN round-trips both letters in both colours', () => {
    const fen = 'roc1k3/8/8/8/8/8/8/ROC1K3 w - - 0 1';
    expect(toFen(fromFen(fen))).toBe(fen);
    const board = fromFen(fen).board;
    expect([typeOf(board[parseSq('b8')]), typeOf(board[parseSq('c1')])]).toEqual([O, C]);
  });

  it('Ogre and Paladin are in the pool, Catapult is not, and neither is a standard promotion', () => {
    expect(POOL).toContain('O');
    expect(POOL).toContain('L'); // back beside the Ogre (owner, 2026-10-09)
    expect(POOL).not.toMatch(/C/);
    const promo = fromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1');
    expect(movesFrom(promo, 'a7').map(m => m.promo)).not.toContain(O);
    expect(movesFrom(promo, 'a7').map(m => m.promo)).not.toContain(C);
  });

  it('both pieces count as mating material', () => {
    expect(insufficientMaterial(fromFen('7k/8/8/8/8/8/8/KO6 w - - 0 1').board)).toBe(false);
    expect(insufficientMaterial(fromFen('7k/8/8/8/8/8/8/KC6 w - - 0 1').board)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Tier-1 kings' powers (docs/KINGS-POWERS-PLAN.md §1.7–§1.12, docs/TAKEOVER-PLAN.md §5).
// The choice is a rule, not a square, so every case starts with `setRules({ kings: … })`.

describe('kings powers: parsing and defaults', () => {
  afterEach(() => setRules());

  it('parses symmetric and asymmetric choices', () => {
    expect(parseKings('spirit:mercy')).toEqual([{ king: 'Spirit', power: 'Mercy' }, { king: 'Spirit', power: 'Mercy' }]);
    expect(parseKings('spirit:mercy,mud:march')).toEqual([
      { king: 'Spirit', power: 'Mercy' }, { king: 'Mud', power: 'March' },
    ]);
    expect(parseKings('none')).toEqual([null, null]);
    expect(parseKing('-')).toBeNull();
    expect(parseKing('frost:freeze')).toEqual({ king: 'Frost', power: 'Freeze' }); // all twelve are built
    expect(() => parseKing('frost:nope')).toThrow(/no power/);
    expect(RULES.kings).toEqual([null, null]); // powers stay off by default
  });

  it('an explicit null pair plays exactly the default game', () => {
    setRules();
    const fens = ['7k/8/8/8/8/4P3/8/K7 w - - 0 1', 'r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1', '4k3/8/3P4/3K4/8/8/8/8 w - - 0 1'];
    const before = fens.map(f => lan(fromFen(f), legalMoves(fromFen(f))));
    setRules({ kings: [null, null] });
    const after = fens.map(f => lan(fromFen(f), legalMoves(fromFen(f))));
    expect(after).toEqual(before);
  });
});

describe('Holy Light (Spirit A)', () => {
  afterEach(() => setRules());
  const spirit: Rules['kings'] = [{ king: 'Spirit', power: 'HolyLight' }, null];

  it('a pawn gives this king no check, and this king takes no pawn', () => {
    const fen = '7k/8/8/4p3/3K4/8/8/8 w - - 0 1'; // black pawn e5 attacks d4
    expect(inCheck(fromFen(fen))).toBe(true);
    expect(isAttacked(fromFen(fen).board, parseSq('d4'), BLACK)).toBe(true);
    setRules({ kings: spirit });
    const pos = fromFen(fen);
    expect(inCheck(pos)).toBe(false);
    expect(isAttacked(pos.board, parseSq('d4'), BLACK)).toBe(false);
    expect(lan(pos, movesFrom(pos, 'd4'))).not.toContain('Kd4xe5');
  });

  it('the king still takes a guard', () => {
    setRules({ kings: spirit });
    const pos = fromFen('7k/8/8/8/3Kg3/8/8/8 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd4'))).toContain('Kd4xe4');
  });

  it('is asymmetric: only the protected side\u2019s king is shielded', () => {
    const fen = '8/8/8/3k4/2P5/8/8/K7 b - - 0 1'; // white pawn c4 attacks the black king d5
    setRules({ kings: [{ king: 'Spirit', power: 'HolyLight' }, null] });
    expect(genAt(fromFen(fen), 'c4')).toContain('c4xd5');
    setRules({ kings: [null, { king: 'Spirit', power: 'HolyLight' }] });
    expect(genAt(fromFen(fen), 'c4')).not.toContain('c4xd5');
  });

  it('agrees with the generated attacks', () => {
    setRules({ kings: spirit });
    expect(RULES.kings[WHITE]?.power).toBe('HolyLight');
    crossCheckAttacks(201);
  });
});

describe('Mercy (Spirit B)', () => {
  afterEach(() => setRules());
  const mercy: Rules['kings'] = [{ king: 'Spirit', power: 'Mercy' }, null];

  it('steps 1 or 2, jumps friends, is stopped by enemies and captures nothing but a guard', () => {
    setRules({ kings: mercy });
    const open = fromFen('k7/8/8/3P4/3K4/8/8/8 w - - 0 1'); // black king a8, out of reach
    expect(lan(open, movesFrom(open, 'd4'))).toContain('Kd4-d6'); // over its own pawn
    expect(lan(open, movesFrom(open, 'd4'))).not.toContain('Kd4xd5'); // a friend is jumped, never taken
    const blocked = fromFen('k7/8/8/3p4/3K4/8/8/8 w - - 0 1'); // ENEMY pawn d5 stops the north ray
    expect(lan(blocked, movesFrom(blocked, 'd4'))).not.toContain('Kd4-d6');
    expect(lan(blocked, movesFrom(blocked, 'd4'))).not.toContain('Kd4xd5');
    expect(lan(blocked, movesFrom(blocked, 'd4'))).toContain('Kd4-f6'); // the diagonal e5 is empty
    const guard = fromFen('k7/8/8/8/3Kg3/8/8/8 w - - 0 1');
    expect(lan(guard, movesFrom(guard, 'd4'))).toContain('Kd4xe4'); // decision 15: a guard is not impossible
  });

  it('attacks only an adjacent guard; the two-square reach adds no attacked square', () => {
    setRules({ kings: mercy });
    const guard = fromFen('k7/8/8/8/3Kg3/8/8/8 w - - 0 1').board;
    expect(isAttacked(guard, parseSq('e4'), WHITE)).toBe(true);
    const pawn = fromFen('k7/8/8/8/3Kp3/8/8/8 w - - 0 1').board;
    expect(isAttacked(pawn, parseSq('e4'), WHITE)).toBe(false);
    // The two-square squares are move-only. (An EMPTY adjacent square still counts as attacked, so
    // the two kings may never stand next to each other — plan §1.10 open question (c), answered
    // "no" by the engine; the report lists it as a designer choice.)
    const reach = fromFen('k7/8/8/8/3K4/8/8/8 w - - 0 1').board;
    expect(isAttacked(reach, parseSq('b6'), WHITE)).toBe(false);
  });

  it('agrees with the generated attacks', () => {
    setRules({ kings: mercy });
    expect(RULES.kings[WHITE]?.power).toBe('Mercy');
    crossCheckAttacks(202);
  });
});

describe('Death Touch (Shadow A)', () => {
  afterEach(() => setRules());
  const touch: Rules['kings'] = [{ king: 'Shadow', power: 'DeathTouch' }, null];

  it('shoots without moving and gives up the displacement capture', () => {
    setRules({ kings: touch });
    const pos = fromFen('7k/8/8/3r4/3K4/8/8/8 w - - 0 1');
    const moves = lan(pos, movesFrom(pos, 'd4'));
    expect(moves).toContain('Kd4*d5'); // to === from
    expect(moves).not.toContain('Kd4xd5');
  });

  it('eats a defended piece, which the ordinary king may not', () => {
    const fen = '7k/8/4p3/3r4/3K4/8/8/8 w - - 0 1'; // pawn e6 defends the rook d5
    const plain = fromFen(fen);
    expect(lan(plain, movesFrom(plain, 'd4'))).not.toContain('Kd4xd5');
    setRules({ kings: touch });
    const dt = fromFen(fen);
    expect(lan(dt, movesFrom(dt, 'd4'))).toContain('Kd4*d5');
  });

  it('agrees with the generated attacks', () => {
    setRules({ kings: touch });
    expect(RULES.kings[WHITE]?.power).toBe('DeathTouch');
    crossCheckAttacks(203);
  });
});

describe('Darkness (Shadow B)', () => {
  afterEach(() => setRules());
  const dark: Rules['kings'] = [{ king: 'Shadow', power: 'Darkness' }, null];

  it('swaps the pawn\u2019s verbs and drops the double step', () => {
    setRules({ kings: dark });
    const out = fromFen('7k/8/8/8/3P4/8/8/K7 w - - 0 1');
    const moves = lan(out, movesFrom(out, 'd4'));
    expect(moves).toEqual(['d4-c5', 'd4-e5'].sort());
    const home = fromFen('7k/8/8/8/8/8/3P4/K7 w - - 0 1');
    expect(lan(home, movesFrom(home, 'd2'))).not.toContain('d2-d4');
    expect(lan(home, movesFrom(home, 'd2'))).toContain('d2-e3');
  });

  it('captures straight ahead, promotion included', () => {
    setRules({ kings: dark });
    const cap = fromFen('7k/8/8/3p4/3P4/8/8/K7 w - - 0 1');
    expect(lan(cap, movesFrom(cap, 'd4'))).toContain('d4xd5');
    const promo = fromFen('1r5k/1P6/8/8/8/8/8/K7 w - - 0 1');
    expect(movesFrom(promo, 'b7').some(m => m.captures.length === 1 && m.promo)).toBe(true);
  });

  it('agrees with the generated attacks', () => {
    setRules({ kings: dark });
    expect(RULES.kings[WHITE]?.power).toBe('Darkness');
    crossCheckAttacks(204);
  });
});

describe('March (Mud A), always-on reading (marchUses 0)', () => {
  afterEach(() => setRules());
  const march: Rules['kings'] = [{ king: 'Mud', power: 'March' }, null];

  it('steps two from any rank, both squares empty, promotion included', () => {
    setRules({ kings: march, marchUses: 0 });
    const mid = fromFen('7k/8/8/8/8/4P3/8/K7 w - - 0 1');
    expect(lan(mid, movesFrom(mid, 'e3'))).toContain('e3-e5');
    const blocked = fromFen('7k/8/8/8/4p3/4P3/8/K7 w - - 0 1');
    expect(lan(blocked, movesFrom(blocked, 'e3'))).not.toContain('e3-e5');
    expect(lan(blocked, movesFrom(blocked, 'e3'))).not.toContain('e3xe4');
    const rankSix = fromFen('7k/8/P7/8/8/8/8/K7 w - - 0 1');
    expect(movesFrom(rankSix, 'a6').some(m => m.to === parseSq('a8') && m.promo)).toBe(true);
  });
});

describe('Leap (Mud B), always-on reading (leapUses 0)', () => {
  afterEach(() => setRules());
  const leap: Rules['kings'] = [{ king: 'Mud', power: 'Leap' }, null];

  it('slides over its own pawns, and only those', () => {
    const fen = '7k/8/8/p7/8/8/P7/R6K w - - 0 1'; // own pawn a2, enemy pawn a5
    const plain = fromFen(fen);
    expect(lan(plain, movesFrom(plain, 'a1'))).not.toContain('Ra1-a3'); // the own pawn a2 blocks
    setRules({ kings: leap, leapUses: 0 });
    const leaping = fromFen(fen);
    const moves = lan(leaping, movesFrom(leaping, 'a1'));
    expect(moves).toContain('Ra1-a3');
    expect(moves).toContain('Ra1-a4');
    expect(moves).toContain('Ra1xa5'); // the enemy beyond the jumped pawn is the first blocker again
  });

  it('is asymmetric and changes the attack set, unlike the other powers', () => {
    const fen = 'r7/p7/k7/8/8/8/7P/1K5R w - - 0 1';
    setRules({ kings: [leap[0], null], leapUses: 0 });
    const pos = fromFen(fen);
    expect(lan(pos, movesFrom(pos, 'h1'))).toContain('Rh1-h3');
    expect(lan(pos, movesFrom(pos, 'a8'))).toEqual([]); // Black has no power: its own pawn still blocks
    expect(isAttacked(pos.board, parseSq('h3'), WHITE)).toBe(true);
    expect(isAttacked(pos.board, parseSq('a3'), BLACK)).toBe(false);
  });

  it('agrees with the generated attacks', () => { setRules({ kings: [leap[0], leap[0]], leapUses: 0 }); crossCheckAttacks(205); });
});

describe('kings powers: lifecycle', () => {
  afterEach(() => setRules());

  it('undo restores a Death Touch shot exactly', () => {
    setRules({ kings: [{ king: 'Shadow', power: 'DeathTouch' }, null] });
    const g = new Game(undefined, { kings: [{ king: 'Shadow', power: 'DeathTouch' }, null] });
    g.load(fromFen('7k/8/8/3r4/3K4/8/8/8 w - - 0 1'));
    const before = toFen(g.pos);
    const shot = g.legal.find(m => toLan(g.pos, m) === 'Kd4*d5')!;
    expect(shot).toBeTruthy();
    g.play(shot);
    expect(at(g.pos, 'd5')).toBe(0);
    expect(at(g.pos, 'd4')).not.toBe(0);
    expect(g.undo()).toBe(true);
    expect(toFen(g.pos)).toBe(before);
  });

  it('search plays the shot a plain king cannot play (the worker runs the same search)', () => {
    const fen = '7k/8/4p3/3r4/3K4/8/8/8 w - - 0 1'; // rook d5 defended by pawn e6
    setRules({ kings: [{ king: 'Shadow', power: 'DeathTouch' }, null] });
    resetSearchState();
    const dt = search(fromFen(fen), { maxDepth: 4 });
    expect(dt.move && toLan(fromFen(fen), dt.move)).toBe('Kd4*d5');
    setRules();
    resetSearchState();
    const plain = fromFen(fen);
    expect(legalMoves(plain).some(m => m.captures.includes(parseSq('d5')))).toBe(false);
  }, 30_000);
});


// ---------------------------------------------------------------------------------------------
// The Reaver (V, lab piece; docs/PIECES-PROPOSED.md #5): a knight that may step one square in any
// direction onto an empty square as part of the same move after a capture.

describe('reaver (V, lab)', () => {
  afterEach(() => setRules());

  it('moves and captures like a knight', () => {
    const pos = fromFen('7k/8/8/8/3V4/8/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual(
      ['Vd4-b3', 'Vd4-b5', 'Vd4-c2', 'Vd4-c6', 'Vd4-e2', 'Vd4-e6', 'Vd4-f3', 'Vd4-f5'].sort());
  });

  it('after a capture it may step one square onto an empty square, or stay', () => {
    setRules({ reaverStep: 'any' }); // the full reading: all 8 directions
    const pos = fromFen('7k/8/4p3/8/3V4/8/8/K7 w - - 0 1'); // black pawn e6
    const moves = movesFrom(pos, 'd4');
    const lans = lan(pos, moves);
    expect(lans).toContain('Vd4xe6');            // the plain capture
    expect(lans).toContain('Vd4xe6-d5');         // capture, then step away diagonally
    expect(lans).toContain('Vd4xe6-f6');
    const steps = moves.filter(m => m.captures.includes(parseSq('e6')) && m.to !== parseSq('e6'));
    expect(steps.length).toBeGreaterThan(0);
    for (const m of steps) expect(m.captures).toEqual([parseSq('e6')]); // the step never captures
  });

  it('the shipped lab default is orthogonal-only (the measured reading)', () => {
    expect(RULES.reaverStep).toBe('ortho');
    const pos = fromFen('7k/8/4p3/8/3V4/8/8/K7 w - - 0 1'); // black pawn e6
    const lans = lan(pos, movesFrom(pos, 'd4'));
    expect(lans).toContain('Vd4xe6-d6');  // orthogonal steps stay
    expect(lans).toContain('Vd4xe6-f6');
    expect(lans).not.toContain('Vd4xe6-d5'); // diagonals are gone
    expect(lans).not.toContain('Vd4xe6-f7');
  });

  it('the step never lands on an occupied square', () => {
    const pos = fromFen('7k/8/4p3/3p4/3V4/8/8/K7 w - - 0 1'); // e6 victim, d5 occupied
    const lans = lan(pos, movesFrom(pos, 'd4'));
    expect(lans).toContain('Vd4xe6');
    expect(lans).not.toContain('Vd4xe6-d5');
    for (const l of lans) expect(l).not.toMatch(/x.*x/); // one capture at most, ever
  });

  it('LAN round-trips the capture-and-step notation', () => {
    const pos = fromFen('7k/8/4p3/8/3V4/8/8/K7 w - - 0 1');
    for (const m of movesFrom(pos, 'd4')) {
      const notation = toLan(pos, m);
      const back = parseLan(pos.board, notation);
      expect(toLan(pos, back), notation).toBe(notation);
      expect(back.to).toBe(m.to);
      expect(back.captures).toEqual(m.captures);
    }
  });

  it('attacks like a knight, and agrees with its own generated captures', () => {
    const pos = fromFen('7k/8/4p3/8/3V4/8/8/K7 w - - 0 1');
    expect(isAttacked(pos.board, parseSq('e6'), WHITE)).toBe(true);
    expect(isAttacked(pos.board, parseSq('d5'), WHITE)).toBe(false); // the step is move-only
    crossCheckAttacks(206);
  });

  it('round-trips in FEN, is outside the pool and promotion list, and a lone reaver is a material draw', () => {
    const fen = '7k/8/8/8/3v4/8/8/K7 w - - 0 1';
    expect(toFen(fromFen(fen))).toBe(fen);
    expect(typeOf(fromFen(fen).board[parseSq('d4')])).toBe(V);
    expect(POOL).not.toMatch(/V/);
    const promo = fromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1');
    expect(movesFrom(promo, 'a7').map(m => m.promo)).not.toContain(V);
    expect(insufficientMaterial(fromFen('7k/8/8/8/8/8/8/KV6 w - - 0 1').board)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// The Templar (T, lab piece; docs/PIECES-PROPOSED.md #4): a king-step anywhere, a queen on a
// capital square (d4 e4 d5 e5).

describe('templar (T, lab)', () => {
  afterEach(() => setRules());

  it('steps like a king off the capital and slides like a queen on it', () => {
    const off = fromFen('k7/8/8/8/2T5/8/8/K7 w - - 0 1'); // c4: not a capital
    expect(lan(off, movesFrom(off, 'c4'))).toEqual(
      ['Tc4-b3', 'Tc4-b4', 'Tc4-b5', 'Tc4-c3', 'Tc4-c5', 'Tc4-d3', 'Tc4-d4', 'Tc4-d5'].sort());
    const on = fromFen('k7/8/8/8/3T4/8/8/K7 w - - 0 1'); // d4: capital
    const moves = lan(on, movesFrom(on, 'd4'));
    for (const l of ['Td4-d8', 'Td4-h4', 'Td4-a4', 'Td4-d1', 'Td4-h8', 'Td4-a7']) expect(moves, l).toContain(l);
    expect(moves.length).toBeGreaterThan(20);
  });

  it('attacks like a queen only from a capital', () => {
    const off = fromFen('k7/8/1p6/8/2T5/8/8/K7 w - - 0 1'); // T c4, pawn b6 two diagonal steps away
    expect(isAttacked(off.board, parseSq('b6'), WHITE)).toBe(false);
    expect(isAttacked(off.board, parseSq('b5'), WHITE)).toBe(true); // adjacent is still an attack
    const on = fromFen('k7/8/1p6/8/3T4/8/8/K7 w - - 0 1'); // same pawn, T on the d4 capital
    expect(isAttacked(on.board, parseSq('b6'), WHITE)).toBe(true);
    crossCheckAttacks(207);
  });

  it('round-trips in FEN, is outside the pool and promotion list, and counts as mating material', () => {
    const fen = 'k7/8/8/8/3t4/8/8/K7 w - - 0 1';
    expect(toFen(fromFen(fen))).toBe(fen);
    expect(typeOf(fromFen(fen).board[parseSq('d4')])).toBe(T);
    expect(POOL).not.toMatch(/T/);
    const promo = fromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1');
    expect(movesFrom(promo, 'a7').map(m => m.promo)).not.toContain(T);
    expect(insufficientMaterial(fromFen('k7/8/8/8/8/8/8/KT6 w - - 0 1').board)).toBe(false);
  });
});

describe('Death Touch second reading (lab toggle)', () => {
  afterEach(() => setRules());
  const touch: Rules['kings'] = [{ king: 'Shadow', power: 'DeathTouch' }, null];
  const pos = () => fromFen('7k/8/4p3/3r4/3K4/8/8/8 w - - 0 1'); // rook d5 defended by pawn e6

  it('off (delivered): the shot replaces the displacement capture', () => {
    setRules({ kings: touch });
    const moves = lan(pos(), movesFrom(pos(), 'd4'));
    expect(moves).toContain('Kd4*d5');
    expect(moves).not.toContain('Kd4xd5');
  });

  it('on: the displacement capture is generated as well (the defended case stays a shot)', () => {
    setRules({ kings: touch, deathTouchMoves: true });
    // Generation: both move shapes exist for the defended rook...
    expect(genAt(pos(), 'd4')).toContain('Kd4*d5');
    expect(genAt(pos(), 'd4')).toContain('Kd4xd5');
    // ...but legality keeps only the shot: moving onto d5 walks into the pawn's attack.
    const legal = lan(pos(), movesFrom(pos(), 'd4'));
    expect(legal).toContain('Kd4*d5');
    expect(legal).not.toContain('Kd4xd5');
    // An undefended enemy is taken either way, and both shapes are legal there.
    const loose = fromFen('7k/8/8/3r4/3K4/8/8/8 w - - 0 1');
    setRules({ kings: touch, deathTouchMoves: true });
    const both = lan(loose, movesFrom(loose, 'd4'));
    expect(both).toContain('Kd4*d5');
    expect(both).toContain('Kd4xd5');
  });
});

describe('king power: Strike (Flame A, tier 2)', () => {
  const flame = { kings: [{ king: 'Flame', power: 'Strike' }, { king: 'Flame', power: 'Strike' }] as const };
  afterEach(() => setRules({ kings: [null, null] }));
  const strikes = (pos: Position) => legalMoves(pos).filter(m => m.power === 'strike');

  it('is accepted by parseKing', () => {
    expect(parseKing('flame:strike')).toEqual({ king: 'Flame', power: 'Strike' });
  });

  it('gives each own non-king piece a queen-like action, once', () => {
    setRules(flame);
    const pos = fromFen('4k3/8/8/8/7p/8/3P4/4K3 w - - 0 1');
    const d2 = strikes(pos).filter(m => m.from === parseSq('d2'));
    expect(lan(pos, d2)).toContain('d2-d6!');
    expect(d2.every(m => m.from !== parseSq('e1'))).toBe(true);
    expect(strikes(pos).some(m => m.from === parseSq('e1'))).toBe(false); // the king never strikes

    const after = makeMove(pos, d2.find(m => toLan(pos, m) === 'd2-d6!')!);
    expect(after.used).toEqual([1, 0]);
    expect(strikes(after).length).toBeGreaterThan(0);  // Black's is still live
    expect(strikes(makeMove(after, legalMoves(after)[0]))).toHaveLength(0); // White's is spent
  });

  it('never takes a king and never promotes', () => {
    setRules(flame);
    const rook = fromFen('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1');
    expect(strikes(rook).some(m => m.to === parseSq('e8'))).toBe(false);
    const knight = fromFen('6k1/N7/8/8/8/8/8/4K3 w - - 0 1');
    const s = strikes(knight).find(m => m.from === parseSq('a7') && m.to === parseSq('a8'));
    expect(s).toBeDefined();
    expect(typeOf(at(makeMove(knight, s!), 'a8'))).toBe(N);
  });

  it('never lands a pawn on the first or last rank, quiet or taking', () => {
    setRules(flame);
    // White: c7 could reach c8 or take on b8, c2 could reach c1. Black: f2 could reach f1 or take on g1.
    const fen = '1n5k/2P5/8/8/8/8/2P2p2/K5N1 w - - 0 1', pos = fromFen(fen);
    const white = strikes(pos), edge = (m: Move) => [0, 7].includes(Math.floor(m.to / 8));
    expect(white.filter(m => typeOf(at(pos, sqName(m.from))) === P).some(edge)).toBe(false);
    expect(lan(pos, white)).toContain('c7-c6!');
    const black = strikes(fromFen(fen.replace(' w ', ' b ')));
    expect(black.filter(m => m.from === parseSq('f2')).some(edge)).toBe(false);
    expect(black.some(m => m.from === parseSq('f2'))).toBe(true);
    // The capture reading leaves the pawn where it stands, so it may take a piece on the last rank.
    setRules({ ...flame, strikeMode: 'capture' });
    expect(strikes(pos).some(m => m.from === parseSq('c7') && m.captures[0] === parseSq('b8'))).toBe(true);
  });

  it('can block a check, and its use survives FEN and the LAN parser', () => {
    setRules(flame);
    const pos = fromFen('4r3/8/8/8/8/8/P7/4K3 w - - 0 1');
    const block = legalMoves(pos).find(m => m.power === 'strike' && toLan(pos, m) === 'a2-e2!');
    expect(block).toBeDefined();
    const after = makeMove(pos, block!);
    expect(after.used).toEqual([1, 0]);
    expect(inCheck(after, WHITE)).toBe(false);
    const round = fromFen(toFen(after));
    expect(round.used).toEqual([1, 0]);
    expect(toFen(after).split(' ')).toHaveLength(7);
    expect(parseLan(after.board, 'a2-e2!').power).toBe('strike');
    expect(fromFen('4k3/8/8/8/8/8/8/4K3 b - - 0 1 w').used).toEqual([1, 0]); // the pre-2026-10-02 field
  });
});

describe('Strike, capture reading (strikeMode=capture)', () => {
  const flame = { kings: [{ king: 'Flame', power: 'Strike' }, { king: 'Flame', power: 'Strike' }] as const };
  afterEach(() => setRules({ kings: [null, null], strikeMode: 'move' }));

  it('takes a queen-reach victim without moving, once', () => {
    setRules({ ...flame, strikeMode: 'capture' });
    const pos = fromFen('4k3/8/8/8/8/2r5/8/R3K3 w - - 0 1'); // black rook c3, white rook a1: a1-c3 is empty
    const shot = legalMoves(pos).find(m => m.power === 'strike' && m.from === parseSq('a1') && m.to === parseSq('a1'));
    expect(shot).toBeDefined();
    expect(shot!.captures).toEqual([parseSq('c3')]);
    expect(toLan(pos, shot!)).toBe('Ra1*c3!');
    const after = makeMove(pos, shot!);
    expect(at(after, 'a1')).toBe(piece(R, WHITE));   // never moved
    expect(at(after, 'c3')).toBe(0);                 // victim gone
    expect(after.used).toEqual([1, 0]);
    expect(fromFen(toFen(after)).used).toEqual([1, 0]);
    // A blocked line is not a target: a white pawn on b2 hides everything behind it.
    const blocked = fromFen('4k3/8/8/8/8/2r5/1P6/R3K3 w - - 0 1');
    expect(legalMoves(blocked).some(m => m.power === 'strike' && m.from === parseSq('a1') && m.captures.includes(parseSq('c3')))).toBe(false);
  });
});

describe('beast chain pin and king-adjacent landing', () => {
  it('beast is in the pool', () => {
    expect(POOL.includes('S'), `POOL=${POOL}`).toBe(true);
  });

  it('chain whose first hop alone would expose the king is still legal if the final square is safe', () => {
    // White beast e3 pins under black rook e5; black pawn d4 is the first hop.
    // Se3xd4 alone opens the e-file (king in check); Se3xd4xe5 takes the rook and is safe.
    const pos = fromFen('k7/8/8/4r3/3p4/4S3/8/4K3 w - - 0 1');
    const firstOnly = { from: parseSq('e3'), to: parseSq('d4'), captures: [parseSq('d4')] };
    expect(inCheck(makeMove(pos, firstOnly), WHITE), 'first hop alone must expose the king').toBe(true);

    const chain = legalMoves(pos).find(m => toLan(pos, m) === 'Se3xd4xe5');
    expect(chain, 'Se3xd4xe5 must be legal when only the final square is filtered').toBeDefined();
    expect(inCheck(makeMove(pos, chain!), WHITE)).toBe(false);
  });

  it('a chain may land on a square next to the enemy king', () => {
    // White beast d4 chains Sd4xc4xd5; black king e6 is adjacent to the landing square.
    const pos = fromFen('8/8/4k3/3p4/2nS4/8/8/K7 w - - 0 1');
    const chain = legalMoves(pos).find(m => toLan(pos, m) === 'Sd4xc4xd5');
    expect(chain, 'Sd4xc4xd5 must be legal next to the enemy king').toBeDefined();
    expect(chain!.to).toBe(parseSq('d5'));
    expect(inCheck(makeMove(pos, chain!), BLACK)).toBe(true);
  });
});

describe('ogre shove pin', () => {
  it('may shove aside the sole pawn between an enemy rook and its own king', () => {
    // White king e1, white pawn e2 (only piece on the e-file), white ogre d2,
    // black rook e8, f2 empty for the shove aside.
    const pos = fromFen('4r2k/8/8/8/8/8/3OP3/4K3 w - - 0 1');
    const shove = legalMoves(pos).find(m => toLan(pos, m) === 'Od2>e2-f2');

    expect(shove, 'Od2>e2-f2 must be legal').toBeDefined();
    expect(shove!.shove).toEqual({ from: parseSq('e2'), to: parseSq('f2') });
  });

  it('cannot shove the enemy king', () => {
    // White ogre d4 adjacent to black king e4; f4 empty beyond.
    const pos = fromFen('8/8/8/8/3Ok3/8/8/4K3 w - - 0 1');
    const kingShoves = legalMoves(pos).filter(
      m => m.shove?.from === parseSq('e4'),
    );

    expect(
      kingShoves.map(m => toLan(pos, m)),
      'no shove of the enemy king',
    ).toEqual([]);
  });
});

describe('balance-lab readings of the kings’ powers (2026-10-02)', () => {
  afterEach(() => setRules());
  const k = (king: string, power: string): Rules['kings'] => [{ king, power } as Rules['kings'][0], null];

  it('Holy Light: holyLightTakesPawns lets the king take a pawn', () => {
    const fen = '7k/8/8/8/8/3p4/4K3/8 w - - 0 1';
    setRules({ kings: k('Spirit', 'HolyLight') });
    expect(lan(fromFen(fen), movesFrom(fromFen(fen), 'e2'))).not.toContain('Ke2xd3');
    setRules({ kings: k('Spirit', 'HolyLight'), holyLightTakesPawns: true });
    expect(lan(fromFen(fen), movesFrom(fromFen(fen), 'e2'))).toContain('Ke2xd3');
  });

  it('Holy Light: holyLightAura keeps enemy pawns off the king’s neighbours, and only those', () => {
    // White knights d3 (next to the king e2) and b3 (not); Black pawns c4 and a4 attack both.
    const fen = '7k/8/8/8/p1p5/1N1N4/4K3/8 b - - 0 1';
    setRules({ kings: k('Spirit', 'HolyLight') });
    expect(lan(fromFen(fen), legalMoves(fromFen(fen)))).toEqual(expect.arrayContaining(['c4xd3', 'c4xb3', 'a4xb3']));
    setRules({ kings: k('Spirit', 'HolyLight'), holyLightAura: true });
    const moves = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(moves).not.toContain('c4xd3');
    expect(moves).toEqual(expect.arrayContaining(['c4xb3', 'a4xb3']));
    expect(isAttacked(fromFen(fen).board, parseSq('d3'), BLACK)).toBe(false);
    expect(isAttacked(fromFen(fen).board, parseSq('b3'), BLACK)).toBe(true);
    crossCheckAttacks(301, 60);
    setRules({ kings: [null, { king: 'Spirit', power: 'HolyLight' }], holyLightAura: true });
    crossCheckAttacks(302, 60);
  });

  it('Mercy: mercyAura shelters the pieces next to the king from every capture', () => {
    // White knight d3 stands next to the Mercy king e2, the knight b3 does not; Black rook d8,
    // bishop a4 and pawn c4 attack them.
    const fen = '3r3k/8/8/8/b1p5/1N1N4/4K3/8 b - - 0 1';
    setRules({ kings: k('Spirit', 'Mercy') });
    expect(lan(fromFen(fen), legalMoves(fromFen(fen)))).toEqual(expect.arrayContaining(['Rd8xd3', 'c4xd3', 'c4xb3', 'Ba4xb3']));
    setRules({ kings: k('Spirit', 'Mercy'), mercyAura: true });
    const moves = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(moves).not.toContain('Rd8xd3');
    expect(moves).not.toContain('c4xd3');
    expect(moves).toEqual(expect.arrayContaining(['c4xb3', 'Ba4xb3']));
    expect(isAttacked(fromFen(fen).board, parseSq('d3'), BLACK)).toBe(false);
    expect(isAttacked(fromFen(fen).board, parseSq('e2'), BLACK)).toBe(false); // not checked here
    crossCheckAttacks(304, 60);
    setRules({ kings: [null, { king: 'Spirit', power: 'Mercy' }], mercyAura: true });
    crossCheckAttacks(305, 60);
  });

  it('Darkness: darknessKeep adds the ordinary pawn moves to the swapped ones', () => {
    setRules({ kings: k('Shadow', 'Darkness'), darknessKeep: true });
    const home = fromFen('7k/8/8/8/8/2p1p3/3P4/K7 w - - 0 1');
    expect(lan(home, movesFrom(home, 'd2'))).toEqual(['d2-d3', 'd2-d4', 'd2xc3', 'd2xe3'].sort());
    const open = fromFen('7k/8/8/3p4/3P4/8/8/K7 w - - 0 1');
    expect(lan(open, movesFrom(open, 'd4'))).toEqual(['d4-c5', 'd4-e5', 'd4xd5'].sort());
    crossCheckAttacks(303, 60);
  });

  it('Holy Light: holyLightShelter shelters the king\u2019s neighbours from every capture', () => {
    const fen = '3r3k/8/8/8/b1p5/1N1N4/4K3/8 b - - 0 1';
    setRules({ kings: k('Spirit', 'HolyLight'), holyLightShelter: true });
    const moves = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(moves).not.toContain('Rd8xd3');
    expect(moves).toEqual(expect.arrayContaining(['c4xb3', 'Ba4xb3']));
    crossCheckAttacks(308, 60);
  });

  it('Mercy: the orthogonal and pawns-only shelters', () => {
    // Knights d2 (beside the king e2) and d3 (diagonal); Black rook d8, pawns c3 and c4.
    const fen = '3r3k/8/8/8/2p5/2pN4/3NK3/8 b - - 0 1';
    setRules({ kings: k('Spirit', 'Mercy'), mercyAura: true, mercyAuraOrtho: true });
    let moves = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(moves).toContain('Rd8xd3');   // diagonal neighbour: not sheltered
    expect(moves).not.toContain('c3xd2'); // orthogonal neighbour: sheltered
    crossCheckAttacks(309, 60);
    setRules({ kings: k('Spirit', 'Mercy'), mercyAura: true, mercyAuraPawns: true });
    moves = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(moves).toContain('Rd8xd3');    // a rook may take in the shelter
    expect(moves).not.toContain('c4xd3'); // a pawn may not
    crossCheckAttacks(310, 60);
  });

  it('the 2026-10-03 shelters keep the attack mirror: Mercy pawns take, Mercy takes pawns, Darkness X', () => {
    // The pieces generated from random boards under each shelter (power-fixes.test.ts has the moves).
    const mercy = { king: 'Spirit', power: 'Mercy' } as Rules['kings'][0], dark = { king: 'Shadow', power: 'Darkness' } as Rules['kings'][0];
    const sets: Partial<Rules>[] = [
      { kings: [mercy, mercy], mercyAura: true, mercyAuraPawnsTake: true },
      { kings: [null, mercy], mercyAura: true, mercyAuraPawnsTake: true, mercyTakesPawns: true },
      { kings: [mercy, dark], mercyAura: true, mercyAuraPawnsTake: true, darknessMoves: true, darknessShelter: true },
      { kings: [dark, dark], darknessMoves: true, darknessShelter: true },
      { kings: [dark, null], darknessShelter: true, darknessShelterPawnsTake: true },
      { kings: [null, dark], darknessKeep: true, darknessShelter: true, darknessShelterPawnsTake: true },
    ];
    sets.forEach((r, i) => { setRules(r); crossCheckAttacks(320 + i, 200); });
  });

  it('the round-16 Darkness readings keep the attack mirror: pawn armour, pawn aura, king step', () => {
    const mercy = { king: 'Spirit', power: 'Mercy' } as Rules['kings'][0], dark = { king: 'Shadow', power: 'Darkness' } as Rules['kings'][0];
    const m2 = { mercyAura: true, mercyAuraPawnsTake: true, mercyTakesPawns: true };
    const sets: Partial<Rules>[] = [
      { kings: [dark, dark], darknessMoves: true, darknessPawnArmor: true },
      { kings: [null, dark], darknessPawnArmor: true },
      { kings: [dark, null], darknessMoves: true, darknessAuraPawns: true },
      { kings: [mercy, dark], ...m2, darknessMoves: true, darknessAuraPawns: true, darknessPawnArmor: true },
      { kings: [dark, mercy], ...m2, darknessMoves: true, darknessKingStep2: true },
      { kings: [dark, dark], darknessKeep: true, darknessShelter: true, darknessAuraPawns: true, darknessPawnArmor: true, darknessKingStep2: true },
    ];
    sets.forEach((r, i) => { setRules(r); crossCheckAttacks(330 + i, 200); });
  });

  it('the round-17 king steps keep the attack mirror: the take adds attacks, the safe step none', () => {
    const k2 = (king: string, power: string) => ({ king, power }) as Rules['kings'][0];
    const dark = k2('Shadow', 'Darkness'), mercy = k2('Spirit', 'Mercy'), holy = k2('Spirit', 'HolyLight'), touch = k2('Shadow', 'DeathTouch');
    const takes = { darknessKingStep2: true, darknessKingStepTakes: true };
    const sets: Partial<Rules>[] = [
      { kings: [dark, dark], darknessMoves: true, ...takes },
      { kings: [dark, mercy], mercyAura: true, mercyAuraPawnsTake: true, mercyTakesPawns: true, darknessMoves: true, ...takes },
      { kings: [holy, dark], holyLightShelter: true, holyLightShelterOrtho: true, holyLightTakesPawns: true, ...takes },
      { kings: [dark, touch], darknessShelter: true, deathTouchReach: true, deathTouchReachOrtho: true, ...takes }, // one loop, two powers
      { kings: [null, dark], darknessAuraPawns: true, ...takes, darknessKingStepSafe: true },
      { kings: [dark, null], darknessKingStep2: true, darknessKingStepSafe: true },
      { kings: [dark, dark], darknessKingStepTakes: true, darknessKingStepSafe: true }, // no king step: nothing
    ];
    sets.forEach((r, i) => { setRules(r); crossCheckAttacks(340 + i, 300); });
  });

  it('Darkness: darknessMoves adds the straight steps but no diagonal capture', () => {
    setRules({ kings: k('Shadow', 'Darkness'), darknessMoves: true });
    const home = fromFen('7k/8/8/8/8/2p1p3/3P4/K7 w - - 0 1');
    expect(lan(home, movesFrom(home, 'd2'))).toEqual(['d2-d3', 'd2-d4'].sort());
    const open = fromFen('7k/8/8/3p4/3P4/8/8/K7 w - - 0 1');
    expect(lan(open, movesFrom(open, 'd4'))).toEqual(['d4-c5', 'd4-e5', 'd4xd5'].sort());
    crossCheckAttacks(306, 60);
  });

  it('Darkness: darknessTakeAhead is ordinary pawns that may also take straight ahead', () => {
    setRules({ kings: k('Shadow', 'Darkness'), darknessMoves: true, darknessTakeAhead: true });
    const home = fromFen('7k/8/8/8/8/2p1p3/3P4/K7 w - - 0 1');
    expect(lan(home, movesFrom(home, 'd2'))).toEqual(['d2-d3', 'd2-d4', 'd2xc3', 'd2xe3'].sort());
    const open = fromFen('7k/8/8/2ppp3/3P4/8/8/K7 w - - 0 1');
    expect(lan(open, movesFrom(open, 'd4'))).toEqual(['d4xc5', 'd4xd5', 'd4xe5'].sort());
    crossCheckAttacks(311, 60);
  });

  it('Darkness: darknessStepDiag is ordinary pawns that may also step diagonally', () => {
    setRules({ kings: k('Shadow', 'Darkness'), darknessMoves: true, darknessStepDiag: true });
    const pos = fromFen('7k/8/8/2p5/3P4/8/8/K7 w - - 0 1');
    expect(lan(pos, movesFrom(pos, 'd4'))).toEqual(['d4-d5', 'd4-e5', 'd4xc5'].sort());
    const blocked = fromFen('7k/8/8/3p4/3P4/8/8/K7 w - - 0 1');
    expect(lan(blocked, movesFrom(blocked, 'd4'))).toEqual(['d4-c5', 'd4-e5'].sort()); // no straight capture
    crossCheckAttacks(312, 60);
  });

  it('Death Touch: deathTouchReach touches two squares away over an empty square', () => {
    const touch: Rules['kings'] = [{ king: 'Shadow', power: 'DeathTouch' }, null];
    setRules({ kings: touch, deathTouchReach: true });
    const pos = fromFen('7k/8/5r2/8/1n1K4/8/8/8 w - - 0 1');
    const moves = lan(pos, movesFrom(pos, 'd4'));
    expect(moves).toContain('Kd4*f6'); // over the empty e5
    expect(moves).toContain('Kd4*b4'); // over the empty c4
    const screened = fromFen('7k/8/5r2/4p3/3K4/8/8/8 w - - 0 1');
    expect(lan(screened, movesFrom(screened, 'd4'))).not.toContain('Kd4*f6'); // a piece in between stops it
    expect(isAttacked(pos.board, parseSq('f6'), WHITE)).toBe(true);
    setRules({ kings: touch });
    expect(lan(pos, movesFrom(pos, 'd4'))).not.toContain('Kd4*f6');
    setRules({ kings: [touch[0], touch[0]], deathTouchReach: true });
    crossCheckAttacks(313, 60);
    setRules({ kings: touch, deathTouchReach: true, deathTouchReachOrtho: true });
    const ortho = lan(pos, movesFrom(pos, 'd4'));
    expect(ortho).toContain('Kd4*b4');     // along the rank
    expect(ortho).not.toContain('Kd4*f6'); // not on the diagonal
    expect(isAttacked(pos.board, parseSq('f6'), WHITE)).toBe(false);
    setRules({ kings: [touch[0], touch[0]], deathTouchReach: true, deathTouchReachOrtho: true });
    crossCheckAttacks(314, 60);
  });

  it('Holy Light: holyLightKnights keeps enemy knights off the king too', () => {
    const fen = '4k3/8/8/8/8/3n4/8/4K3 w - - 0 1'; // the knight d3 attacks e1
    setRules({ kings: k('Spirit', 'HolyLight') });
    expect(isAttacked(fromFen(fen).board, parseSq('e1'), BLACK)).toBe(true);
    setRules({ kings: k('Spirit', 'HolyLight'), holyLightKnights: true });
    expect(isAttacked(fromFen(fen).board, parseSq('e1'), BLACK)).toBe(false);
    crossCheckAttacks(307, 60);
  });

  it('Strike: strikePawns=false strikes with pieces only', () => {
    const fen = '4k3/8/8/8/8/8/P7/1N2K3 w - - 0 1';
    setRules({ kings: k('Flame', 'Strike') });
    const all = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(all.some(l => l.startsWith('a2-') && l.endsWith('!'))).toBe(true);
    setRules({ kings: k('Flame', 'Strike'), strikePawns: false });
    const pieces = lan(fromFen(fen), legalMoves(fromFen(fen)));
    expect(pieces.some(l => l.startsWith('a2-') && l.endsWith('!'))).toBe(false);
    expect(pieces.some(l => l.startsWith('Nb1-') && l.endsWith('!'))).toBe(true);
  });

  it('Haste: hasteCaptures=false keeps both moves of the turn quiet', () => {
    const fen = '4k3/8/8/1p6/8/8/8/R3K3 w - - 0 1';
    setRules({ kings: k('Flame', 'Haste') });
    expect(lan(fromFen(fen), legalMoves(fromFen(fen)))).toContain('Ra1-a5!H');
    let pos = makeMove(fromFen(fen), legalMoves(fromFen(fen)).find(m => toLan(fromFen(fen), m) === 'Ra1-a5!H')!);
    expect(lan(pos, legalMoves(pos))).toContain('Ra5xb5');
    setRules({ kings: k('Flame', 'Haste'), hasteCaptures: false });
    const start = fromFen('4k3/8/8/8/p7/8/8/R3K3 w - - 0 1');
    expect(lan(start, legalMoves(start))).toContain('Ra1xa4');
    expect(lan(start, legalMoves(start)).filter(l => l.endsWith('!H') && l.includes('x'))).toEqual([]);
    setRules({ kings: k('Flame', 'Haste') });
    expect(lan(fromFen('4k3/8/8/8/p7/8/8/R3K3 w - - 0 1'), legalMoves(fromFen('4k3/8/8/8/p7/8/8/R3K3 w - - 0 1')))).toContain('Ra1xa4!H');
    setRules({ kings: k('Flame', 'Haste'), hasteCaptures: false });
    pos = makeMove(fromFen(fen), legalMoves(fromFen(fen)).find(m => toLan(fromFen(fen), m) === 'Ra1-a5!H')!);
    expect(lan(pos, legalMoves(pos))).not.toContain('Ra5xb5');
    expect(lan(pos, legalMoves(pos))).toContain('Ra5-a6');
  });

  it('Freeze: freezeQuiet makes the move after a free Freeze a quiet one', () => {
    // The black knight d5 guards the pawn c3; White freezes it, then wants Rc1xc3.
    const fen = '4k3/8/8/3n4/8/2p5/8/2R1K3 w - - 0 1';
    const afterFreeze = (more: Partial<Rules>) => {
      setRules({ kings: k('Frost', 'Freeze'), markFree: true, ...more });
      const pos = fromFen(fen);
      return makeMove(pos, legalMoves(pos).find(m => toLan(pos, m) === '!F:d5')!);
    };
    let pos = afterFreeze({});
    expect(lan(pos, legalMoves(pos))).toContain('Rc1xc3');
    pos = afterFreeze({ freezeQuiet: true });
    expect(lan(pos, legalMoves(pos))).not.toContain('Rc1xc3');
    expect(lan(pos, legalMoves(pos))).toContain('Rc1-c2');
    resetSearchState();
    const best = search(pos, { maxDepth: 2 }).move;
    expect(best && best.captures.length).toBeFalsy();
  });

  it('Sacrifice: sacrificeBehind offers the swap only while the side has fewer pieces', () => {
    setRules({ kings: k('Stratus', 'Sacrifice'), sacrificeBehind: true });
    // A lost rook in the reserve (`lR1`); level on pieces: no swap. One piece down: the swap.
    const level = fromFen('4k2n/8/8/8/8/8/P7/4K2N w - - 0 1 lR');
    expect(lan(level, legalMoves(level)).some(l => l.startsWith('!S:'))).toBe(false);
    const behind = fromFen('4k1nn/8/8/8/8/8/P7/4K2N w - - 0 1 lR');
    expect(lan(behind, legalMoves(behind))).toContain('!S:a2=R');
  });
});
