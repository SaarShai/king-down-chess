import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../game';
import { probeLine, resetSearchState, searchLegal } from '../ai/search';
import { BLACK, colorOf, legalMoves, makeMove, parseSq, status, type Position } from './engine';
import { positionKey, repetitionIdentity } from './position-key';
import { matchPromotions } from './readings';
import { readWire } from './repetition';
import { setRules, type CardName } from './rules';
import { fromFen, toFen, toLan } from './setup';

const deal = (black: CardName[] = [], white: CardName[] = ['GiftRing']) => setRules({ hands: [white, black], markFree: true });
const moves = (p: Position) => legalMoves(p).map(m => toLan(p, m));
const give = (p: Position) => moves(p).filter(x => x.startsWith('!GR:'));
const line = (start: Position, ...names: string[]) => {
  const states = [start];
  const actions = names.map(name => {
    const p = states.at(-1)!;
    expect(searchLegal(p).map(m => toLan(p, m)).sort()).toEqual(moves(p).sort());
    const m = legalMoves(p).find(x => toLan(p, x) === name);
    if (!m) throw new Error(name + ' missing in ' + toFen(p));
    const next = makeMove(p, m);
    expect(toFen(fromFen(toFen(next)))).toBe(toFen(next));
    states.push(next);
    return m;
  });
  const { down, up, root } = probeLine(start, actions);
  down.forEach((frame, i) => {
    const p = states[i + 1];
    expect(frame.board).toEqual(p.board);
    expect(frame.key).toBe(positionKey(p));
    expect(frame.id).toBe(repetitionIdentity(p));
    expect(up[i]).toEqual(i ? down[i - 1] : root);
  });
  return states.at(-1)!;
};
const trap = '7k/5rpp/4qP2/8/8/8/8/R6K w - - 0 1';

beforeEach(() => { deal(); });
afterEach(() => { setRules(); resetSearchState(); });

describe('Gift Ring', () => {
  it('keeps both promotion masks when a ring is marked, searched, undone or restored mid-turn', () => {
    const setup = matchPromotions({ fen: 'rnbakanr/pppppppp/8/8/8/8/PPPPPPPP/BBNAKQRR w - - 0 1' }, 'lineup');
    setRules({ ...setup, hands: [['GiftRing'], []], markFree: true });
    const start = fromFen('7k/8/8/4p3/4P3/8/8/K7 w - - 0 1');
    const fields = (p: Position) => readWire(repetitionIdentity(p)).access;
    const rights = fields(start).slice(44, 46);
    expect(rights[0]).toBeGreaterThan(0);
    expect(rights[1]).toBeGreaterThan(0);
    expect(rights[0]).not.toBe(rights[1]);
    const held = line(start, '!GR:e4');
    const moved = line(fromFen(toFen(held)), 'Ka1-b1');
    for (const state of [held, moved]) {
      const before = repetitionIdentity(state);
      const restored = fromFen(toFen(state));
      expect(repetitionIdentity(restored)).toBe(before);
      expect(fields(restored).slice(44, 46)).toEqual(rights);
      expect(fields(restored).slice(46, 48).some(Boolean)).toBe(true);
      expect(fields(restored).slice(48, 50).some(Boolean)).toBe(false);
      const plain = { ...state, marks: [{ sq: parseSq('e4') }, undefined] as const };
      expect(fields(plain).slice(44, 46)).toEqual(rights);
      expect(repetitionIdentity(plain)).not.toBe(before);
    }
    const id = repetitionIdentity(held);
    deal();
    expect(repetitionIdentity(held)).not.toBe(id);
  });

  it('changes sides in place and freezes the eight neighbours of the new colour, except kings', () => {
    const p = line(fromFen('8/8/8/2ppp3/2pPp3/2npk3/8/K7 w - - 31 1'), '!GR:d4');
    expect(colorOf(p.board[parseSq('d4')])).toBe(BLACK);
    expect(p.halfmove).toBe(31);
    expect(p.free).toBe(true);
    expect(p.used).toEqual([1, 0]);
    expect(give(p)).toEqual([]);
    expect(moves(line(p, '--')).every(x => x.startsWith('Ke3'))).toBe(true);
    const alone = { ...p, marks: [{ sq: parseSq('d4') }, undefined] as const };
    expect(positionKey(p)).not.toBe(positionKey(alone));
    expect(repetitionIdentity(p)).not.toBe(repetitionIdentity(alone));
    expect(repetitionIdentity(fromFen(toFen(p)))).toBe(repetitionIdentity(p));
  });

  it('cannot give in check, give a king, leave the giver attacked or create a second Guard', () => {
    expect(give(fromFen('k3r3/8/8/8/8/8/P7/4K3 w - - 0 1'))).toEqual([]);
    expect(give(fromFen('k7/8/8/8/8/8/2N5/4K3 w - - 0 1'))).toEqual([]);
    expect(give(fromFen('k6g/8/8/8/8/8/8/G3K3 w - - 0 1'))).toEqual([]);
    setRules({ hands: [['GiftRing'], []], guardNoSecondRank: true });
    expect(give(fromFen('4k3/2G5/8/8/8/8/P7/4K3 w - - 0 1'))).toEqual(['!GR:a2']);
  });

  it('allows an officer on the last row without wrapping the ring across the board', () => {
    const p = line(fromFen('N5kr/8/8/8/8/8/8/K7 w - - 0 1'), '!GR:a8', '--');
    expect(moves(p)).toContain('Rh8-h7');
    expect(moves(p).some(x => x.startsWith('Na8'))).toBe(false);
  });

  it('never promotes a gift and lets the opponent copy the play with a classic Mirror', () => {
    deal(['Mirror']);
    const p = line(fromFen('7k/2p5/8/8/8/8/8/P6K w - - 0 1'), '!GR:a1', '--', '!GR:c7!Y', '--');
    expect(toFen(p).split(' ')[0]).toBe('7k/2P5/8/8/8/8/8/p6K');
    expect(p.used).toEqual([1, 1]);
  });

  it('rejects duplicate squares, kings, empty squares and the wrong colour in a saved ring', () => {
    const fen = '7k/8/8/3p1p2/4p3/8/4R3/7K b - - 0 1 u1.0/me4w.';
    for (const suffix of ['d5d5', 'd5e4', 'h8', 'a4', 'e2', 'f5d5']) {
      expect(() => fromFen(fen + suffix)).toThrow('Invalid Gift Ring');
    }
  });

  it('counts repetitions once the ring expires and stops at the third identical position', () => {
    const g = new Game('RNBQKBNR', { hands: [['GiftRing'], []], markFree: true });
    g.load(g.context.fromFen('7k/8/8/3p1p2/4P3/8/8/7K w - - 0 1'));
    const walk = (...sequence: string[]) => {
      for (const lan of sequence) g.play(g.legal.find(m => g.context.toLan(g.pos, m) === lan)!);
    };
    walk('!GR:e4', '--');
    const cycle = ['Kh8-h7', 'Kh1-h2', 'Kh7-h8', 'Kh2-h1'];
    walk(...cycle, ...cycle);
    expect(g.status).toBe('playing');
    walk(cycle[0]);
    expect(g.status).toBe('drawRepetition');
  });

  it('drops castling rights with a home rook and keeps en passant only for a remaining pawn', () => {
    setRules({ hands: [['GiftRing'], []], classicChess: true });
    const rook = line(fromFen('4k3/8/8/8/8/8/8/4KB1R w K - 0 1'), '!GR:h1');
    expect(rook.castle ?? 0).toBe(0);
    const pawn = line(fromFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2'), '!GR:e5');
    expect(pawn.ep).toBeUndefined();
    const pair = line(fromFen('4k3/8/8/2PpP3/8/8/8/4K3 w - d6 0 2'), '!GR:e5');
    expect(pair.ep).toBe(parseSq('d6'));
    expect(legalMoves(pair).some(m => m.from === parseSq('c5') && m.to === pair.ep)).toBe(true);
  });

  it('ends a Beast run when the Beast changes sides during a double opening turn', () => {
    setRules({ hands: [[], ['GiftRing']], secondPlayerDoubleFirstTurn: true, beastChainMax: 3 });
    const p = line(fromFen('7k/8/8/3s4/3P4/8/P7/K7 b - - 0 1'), 'Sd5xd4', '!GR:d4');
    expect(p.beastRun).toBeUndefined();
  });

  it('lets the follow-up deliver checkmate', () => {
    expect(status(line(fromFen(trap), '!GR:f6', 'Ra1-a8'))).toBe('checkmate');
  });

  it('keeps the other pieces frozen after a capture and through both moves of Haste', () => {
    deal(['MorphP', 'Haste', 'GiftRing']);
    const p = line(fromFen('7k/8/8/3p2r1/4P3/8/8/4R2K w - - 0 1'), '!GR:e4', 'Re1xe4');
    expect(legalMoves(p).some(m => [parseSq('d5'), parseSq('e4')].includes(m.from))).toBe(false);
    expect(p.marks?.[0]?.sq).toBe(parseSq('d5'));
    expect(line(p, 'Rg5-g6!H', '--').marks).toBeUndefined();
  });

  it('spends Mirror instead, and a Firewall stops captures without stopping a gift', () => {
    deal(['Firewall'], ['GiftRing', 'MirrorB']);
    const p = line(fromFen('7k/8/8/3p4/4P3/8/8/3R3K b - - 0 1'), '!P', '--', '!GR:e4!Z');
    expect(p.used).toEqual([2, 1]);
    expect(legalMoves(p).every(m => !m.captures.length)).toBe(true);
    expect(line(p, '--').marks?.[1]).toBeUndefined();
  });
});
