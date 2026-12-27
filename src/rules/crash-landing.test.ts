import { afterEach, expect, it } from 'vitest';
import { probeLine, resetSearchState, search, searchLegal } from '../ai/search';
import { DEAL_CARDS, DEFAULT_DEAL } from '../content/cards';
import { colorOf, G, K, P, SPENT, typeOf, inCheck, legalMoves, makeMove, parseSq, status, type Position } from './engine';
import { positionKey, repetitionIdentity } from './position-key';
import { POWERS_BALANCED, RULES, setRules, type KingChoice } from './rules';
import { fromFen, startPosition, toFen, toLan } from './setup';

const fork = '6k1/3q4/4a1a1/8/8/8/8/KN6 w - - 13 8';
const jump = 'Nb1-f6!CL';
const trial = () => setRules({ hands: [['CrashLanding'], ['CrashLanding']] });
const lans = (p: Position) => legalMoves(p).map(m => toLan(p, m));
const landings = (p: Position) => legalMoves(p).filter(m => m.power === 'crashlanding');
afterEach(() => { setRules(); resetSearchState(); });

it('keeps both trials outside normal and custom deals', () => {
  expect(DEFAULT_DEAL).toHaveLength(11);
  expect(DEAL_CARDS).toHaveLength(21);
  for (const id of ['GiftRing', 'CrashLanding']) expect(DEAL_CARDS).not.toContain(id);
});

it('flies between two Archers, spends once and restores the search position', () => {
  trial();
  const p = fromFen(fork);
  expect(lans(p)).toContain(jump);
  const m = landings(p).find(x => x.to === parseSq('f6'))!;
  const next = makeMove(p, m);
  expect(next.board[m.to]).toBe(p.board[m.from]);
  expect(next.board[m.from]).toBe(0);
  expect(next.used).toEqual([1, 0]);
  expect(next.halfmove).toBe(14);
  expect(next.turn).toBe(1);
  expect(inCheck(next)).toBe(true);
  expect(lans(next)).toContain('Kg8-h8');
  expect(lans(next).some(x => x.includes('xf6'))).toBe(false);
  expect(toFen(fromFen(toFen(next)))).toBe(toFen(next));
  const { down, up, root } = probeLine(p, [m]);
  expect(down[0].board).toEqual(next.board);
  expect(down[0].key).toBe(positionKey(next));
  expect(down[0].id).toBe(repetitionIdentity(next));
  expect(up[0]).toEqual(root);
  expect(toFen(p)).toBe(fork);
});

it('can stop a check, cannot expose the King and never spends the copied card', () => {
  setRules({ hands: [['CrashLanding', 'MirrorB'], ['Freeze']] });
  const p = fromFen('3r3k/8/8/8/2p1p3/8/8/1N1K4 w - - 0 1');
  expect(inCheck(p)).toBe(true);
  const moves = landings(p);
  expect(moves.map(m => toLan(p, m)).sort()).toEqual(['Nb1-d4!CL', 'Nb1-d4!CL!Z']);
  expect(makeMove(p, moves.find(m => m.via)!).used).toEqual([2, 0]);
  const pinned = fromFen('3r3k/8/8/8/4p1p1/8/3N4/3K4 w - - 0 1');
  expect(landings(pinned)).toEqual([]);
  const frozen = { ...p, used: [0, 1], marks: [undefined, { sq: parseSq('b1') }] } as Position;
  expect(landings(frozen)).toEqual([]);
});

// Enumerate enemy pairs first. The generator instead looks out from empty cells.
// Share only the final board's check detector. Do not call move generation or makeMove here.
function slow(p: Position) {
  const enemies: number[] = [], targets = new Set<number>(), result: number[] = [];
  const { board, turn } = p;
  board.forEach((piece, s) => {
    if (piece && colorOf(piece) !== turn && typeOf(piece) !== K) enemies.push(s);
  });
  for (const a of enemies) for (const b of enemies) {
    const dx = Math.abs(a % 8 - b % 8), dy = Math.abs((a >> 3) - (b >> 3));
    if (a < b && (dx === 0 || dx === 2) && (dy === 0 || dy === 2) && !board[(a + b) / 2]) targets.add((a + b) / 2);
  }
  board.forEach((piece, from) => {
    if (!piece || colorOf(piece) !== turn || [P, K].includes(typeOf(piece))) return;
    for (const to of targets) {
      if (typeOf(piece) === G && ((RULES.guardNoCapital && [27, 28, 35, 36].includes(to)) ||
        (RULES.guardNoSecondRank && (to >> 3) === (turn ? 6 : 1)))) continue;
      const copy = board.slice();
      copy[from] = 0;
      copy[to] = piece;
      if (!inCheck({ ...p, board: copy })) result.push(64 * from + to);
    }
  });
  return result.sort((a, b) => a - b);
}

it('matches the slow counter and search for both seats, edges, crossings and all five passive powers', () => {
  let seed = 2712, checked = 0, count = 0;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 12;
  const kings: (KingChoice | null)[] = [null, { king: 'Mud', power: 'March' }, { king: 'Spirit', power: 'Mercy' },
    { king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'Darkness' }, { king: 'Shadow', power: 'DeathTouch' }];
  for (const king of kings) for (const turn of [0, 1] as const) for (let i = 0; i < 40; i++) {
    setRules({ ...POWERS_BALANCED, kings: [king, king], hands: [['CrashLanding'], ['CrashLanding']],
      guardNoCapital: !!(i & 1), guardNoSecondRank: !!(i & 2) });
    const p = fromFen('7k/8/8/8/8/8/8/K7 w - - 0 1');
    p.turn = turn;
    const pool = fromFen('qbrnamos/pgpl4/8/8/8/8/PGPL4/QBRNAMOS w - - 0 1').board.filter(Boolean);
    for (const piece of pool) {
      let s = next() % 64;
      while (p.board[s] || typeOf(piece) === P && (s < 8 || s > 55)) s = next() % 64;
      p.board[s] = piece;
    }
    const expected = slow(p);
    for (const moves of [legalMoves(p), searchLegal(p)]) {
      const found = moves.filter(m => m.power === 'crashlanding').map(m => m.from * 64 + m.to).sort((a, b) => a - b);
      expect(found, toFen(p)).toEqual(expected);
    }
    checked++;
    count += expected.length;
  }
  expect(checked).toBe(480);
  expect(count).toBeGreaterThan(1000);
});

it('allows a Bishop to change colour while the hand could still make the jump', () => {
  trial();
  const p = fromFen('7k/8/8/8/2b1b3/8/8/KB6 w - - 0 1');
  expect(status(p)).not.toBe('drawMaterial');
  expect(lans(p)).toContain('Bb1-d4!CL');
  expect(status({ ...p, used: [1, 1] })).toBe('drawMaterial');
});

it('has no first landing or first-turn Gift Ring mate on compact starts', () => {
  setRules({ hands: [['CrashLanding', 'GiftRing'], ['CrashLanding', 'GiftRing']] });
  for (const rank of ['QRNAKBBS', 'KNOBAANS', 'RNBQKBNR', 'AGKLSOMR']) {
    const start = startPosition(rank);
    expect(landings(start)).toEqual([]);
    const gifts = legalMoves(start).filter(m => m.power === 'giftring');
    expect(gifts.length).toBeGreaterThan(0);
    for (const gift of gifts) {
      const p = makeMove(start, gift);
      expect(p.free).toBe(true);
      expect(legalMoves(p).some(m => status(makeMove(p, m)) === 'checkmate')).toBe(false);
    }
  }
});

it('the Bot finds the fork and avoids it when the Queen guards the gap', () => {
  trial();
  const best = (fen: string) => {
    resetSearchState();
    const p = fromFen(fen);
    return toLan(p, search(p, { maxDepth: 3 }).move!);
  };
  expect(best(fork)).toBe(jump);
  const defended = fork.replace('3q4', '5q2');
  expect(best(defended)).not.toBe(jump);
  const p = fromFen(defended);
  expect(best(toFen(makeMove(p, landings(p).find(m => m.to === parseSq('f6'))!)))).toBe('Qf7xf6');
});

it('can give mate later when a Knight lands between pawns beside a boxed King', () => {
  trial();
  const p = fromFen('kr6/pp1p4/8/8/8/8/8/1N5K w - - 0 10');
  const m = landings(p).find(m => m.to === parseSq('c7'))!;
  expect(status(makeMove(p, m))).toBe('checkmate');
  expect(search(p, { maxDepth: 2 }).move).toMatchObject({ power: 'crashlanding', to: m.to });
});

it('offers a crossing once, excludes kings, and preserves a spent Guard on a diagonal jump', () => {
  setRules({ hands: [['CrashLanding'], []], guardNoCapital: false });
  const crossing = fromFen('7k/8/8/2p1p3/8/2p1p3/1P6/KG6 w - - 0 1');
  const target = parseSq('d4'), source = parseSq('b1');
  crossing.board[source] |= SPENT;
  const jumps = landings(crossing).filter(m => m.to === target);
  expect(jumps).toHaveLength(1);
  expect(jumps[0].from).toBe(source);
  expect(makeMove(crossing, jumps[0]).board[target]).toBe(crossing.board[source]);
  const guarded = fromFen('8/8/8/2k5/8/4p3/8/KN6 w - - 0 1');
  expect(landings(guarded)).toEqual([]);
  const wrapped = fromFen('7k/8/8/8/1p6/7p/8/KN6 w - - 0 1');
  expect(landings(wrapped)).toEqual([]);
  setRules({ hands: [['CrashLanding'], []], guardNoCapital: true });
  expect(landings(crossing).some(m => m.to === target)).toBe(false);
});
