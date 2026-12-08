/**
 * Card mode (lab): each side holds a hand of one-use cards, each one use of a spendable power or a
 * card no king has (Mimic, Vault, Curse, SkyLift, Salvation), at most one a turn. Generation, the played-card
 * bits in `Position.used`, the Ice Wall flag, FEN, and the search's incremental key.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BLACK, K, Move, N, Position, Q, R, TAG_POWER, WHITE, cardCtx, colorOf, genPiece, genPowerMoves, inCheck, legalMoves, makeMove, materialDraw, parseSq, status, takesAsTurn, typeOf } from './engine';
import { fromFen, legacyStrikeForLan, randomBackRank, toFen, toLan } from './setup';
import { CardName, RULES, parseRule, setRules } from './rules';
import { gameConfig } from './game-config';
import { probeApply, resetSearchState, search, searchLegal } from '../ai/search';
import { positionKey } from './position-key';
import { mulberry32 } from '../sim/rng';
import { replayRecord } from '../sim/replay';
import { Game } from '../game';

const hands = (white: CardName[], black: CardName[], more = {}): void => { setRules({ hands: [white, black], markFree: true, ...more }); };
const lans = (pos: Position, ms: readonly Move[] = legalMoves(pos)): string[] => ms.map(m => toLan(pos, m)).sort();
const play = (pos: Position, lan: string): Position => {
  const m = legalMoves(pos).find(x => toLan(pos, x) === lan);
  if (!m) throw new Error(`${lan} is not legal in ${toFen(pos)}: ${lans(pos).join(' ')}`);
  return makeMove(pos, m);
};
const tags = (pos: Position): string[] => [...new Set(legalMoves(pos).map(m => m.power ?? ''))].filter(Boolean).sort();

afterEach(() => { setRules(); resetSearchState(); });

describe('card mode', () => {
  it('parses hands: one hand for both sides, or one each', () => {
    expect(parseRule('hands=Freeze+haste')).toEqual({ hands: [['Freeze', 'Haste'], ['Freeze', 'Haste']] });
    expect(parseRule('hands=Flight,IceWall+Leap')).toEqual({ hands: [['Flight'], ['IceWall', 'Leap']] });
    expect(() => parseRule('hands=Mercy')).toThrow(/not a one-use power/);
    expect(parseRule('hands=mimic+Vault,curse+SKYLIFT')).toEqual({ hands: [['Mimic', 'Vault'], ['Curse', 'SkyLift']] });
    expect(parseRule('hands=salvation')).toEqual({ hands: [['Salvation'], ['Salvation']] });
  });

  it('offers every unplayed card, one a turn, and each card once', () => {
    hands(['Freeze', 'IceWall', 'Haste'], ['Flight']);
    let p = fromFen('4k3/p7/8/3n4/8/8/P7/4K3 w - - 0 1');
    expect(tags(p)).toEqual(['freeze', 'haste', 'ward']);
    p = play(p, '!F:d5');
    expect(p.used).toEqual([0b001, 0]);
    expect(p.turn).toBe(WHITE);
    expect(tags(p)).toEqual([]); // a free mark, then the ordinary move: no second card
    p = play(p, 'a2-a3');
    expect(lans(p).some(l => l.startsWith('Nd5'))).toBe(false); // frozen for Black's turn
    expect(tags(p)).toEqual(['flight']);
    p = play(p, 'a7-a6');
    expect(tags(p)).toEqual(['haste', 'ward']); // Freeze is played
    p = play(p, '!W:a3');
    expect(p.used).toEqual([0b011, 0]);
    expect(p.marks?.[WHITE]?.ward).toBe(true);
    expect(toFen(p).split(' ')[6]).toBe('p4/u3.0/ma3wi/f');
    expect(fromFen(toFen(p)).marks?.[WHITE]?.ward).toBe(true);
  });

  it('a hand may hold two copies: each is played on its own', () => {
    hands(['Haste', 'Haste'], []);
    let p = fromFen('4k3/8/8/8/8/8/P7/R3K3 w - - 0 1');
    p = play(play(p, 'Ra1-b1!H'), '--');
    expect(p.used).toEqual([0b01, 0]);
    p = play(p, 'Ke8-f8');
    expect(tags(p)).toEqual(['haste']);
    p = play(play(p, 'Rb1-c1!H'), '--');
    expect(p.used).toEqual([0b11, 0]);
    p = play(p, 'Kf8-e8');
    expect(tags(p)).toEqual([]);
  });

  it('a Freeze and an Ice Wall from one hand bind differently', () => {
    hands(['Freeze', 'IceWall'], []);
    const start = fromFen('4k3/8/8/8/R7/8/2b5/4K3 w - - 0 1');
    const warded = play(play(start, '!W:a4'), '--');
    expect(lans(warded)).not.toContain('Bc2xa4');
    const frozen = play(play(start, '!F:c2'), '--');
    expect(lans(frozen).some(l => l.startsWith('Bc2'))).toBe(false);
    expect(positionKey(warded)).not.toBe(positionKey({ ...warded, marks: [{ sq: warded.marks![WHITE]!.sq }, undefined] }));
  });

  it('a side bound by a mark cannot lift it by marking back', () => {
    hands(['Freeze'], ['Freeze']);
    let p = play(play(fromFen('4k3/8/8/3n4/8/8/P6P/4K3 w - - 0 1'), '!F:d5'), 'a2-a3');
    p = play(p, '!F:a3'); // Black freezes White's pawn: the knight stays frozen this turn
    expect(lans(p).some(l => l.startsWith('Nd5'))).toBe(false);
    expect(toFen(p).split(' ')[6]).toBe('p3/u1.1/md5w/ma3b/f');
    p = play(p, 'Ke8-f8');
    expect(lans(p).some(l => l.startsWith('a3'))).toBe(false); // and White's pawn is frozen now
    hands(['IceWall'], ['IceWall']);
    let q = play(play(fromFen('4k3/8/8/3n4/8/2R5/P7/4K3 w - - 0 1'), '!W:c3'), 'a2-a3');
    q = play(q, '!W:d5');
    expect(lans(q)).not.toContain('Nd5xc3');
  });

  it('a Curse may move the enemy piece that stands on its own Freeze square', () => {
    hands(['Freeze'], ['Curse']);
    // White freezes the rook on f6 and, the mark being free, takes it there: the bishop now stands
    // on the square White's mark binds, but it is White's own piece, so Black may curse it.
    const p = play(play(fromFen('k7/8/5r2/8/8/8/1B6/K7 w - - 0 1'), '!F:f6'), 'Bb2xf6');
    expect(lans(p).some(l => l.startsWith('!C:f6-'))).toBe(true);
  });

  it('a Vault capture obeys the capital lab rules like any capture', () => {
    hands(['Vault'], [], { capitalSanctuary: true });
    expect(lans(fromFen('4k3/8/8/R1P1n3/8/8/8/4K3 w - - 0 1'))).not.toContain('Ra5xe5!V');
    hands(['Vault'], []);
    expect(lans(fromFen('4k3/8/8/R1P1n3/8/8/8/4K3 w - - 0 1'))).toContain('Ra5xe5!V');
    hands(['Vault'], [], { capitalNoCapture: true });
    expect(lans(fromFen('4k3/3n4/8/3p4/3R4/8/8/4K3 w - - 0 1')).some(l => l.includes('x'))).toBe(false);
  });

  it('refuses a hand beside a spendable king power on the same side', () => {
    expect(() => setRules({ hands: [['Haste'], []], kings: [{ king: 'Flame', power: 'Strike' }, null] })).toThrow(/card mode/);
    expect(() => setRules({ hands: [['Haste'], []], kings: [{ king: 'Spirit', power: 'Mercy' }, null] })).not.toThrow();
  });

  it('two Sacrifice cards hold what one does, so the search still cashes one in', () => {
    hands(['Sacrifice', 'Sacrifice'], []);
    const pos = fromFen('4k3/8/8/8/8/8/P6P/4K3 w - - 0 1 lQ');
    expect(toLan(pos, search(pos, { maxDepth: 3 }).move!)).toMatch(/^!S:/);
  });

  it('the played cards are part of the position', () => {
    hands(['Freeze', 'IceWall'], []);
    const p = fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1');
    expect(positionKey({ ...p, used: [0b01, 0] })).not.toBe(positionKey({ ...p, used: [0b10, 0] }));
    expect(positionKey({ ...p, used: [0b01, 0] })).not.toBe(positionKey(p));
  });

  it('random games keep the search key, FEN and the played cards in step', () => {
    const pool: CardName[] = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap', 'Mimic', 'Vault', 'Curse', 'SkyLift', 'Salvation'];
    const played = new Set<string>();
    let seed = 7;
    const rng = (): number => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let g = 0; g < 24; g++) {
      const hand = pool.filter((_, i) => (g * 37 + i * 11) % 3 !== 0).slice(-8); // a hand holds at most 8
      hands(hand, [...hand].reverse(), { hasteCaptures: false, strikeCaptures: false });
      // Every other game on a fairy army, so Mimic borrows the fairy pieces' moves too.
      const rank = g % 2 ? randomBackRank(mulberry32(g)) : 'RNBQKBNR';
      let pos = fromFen(`${rank.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${rank} w - - 0 1`);
      for (let ply = 0; ply < 60 && status(pos) === 'playing'; ply++) {
        const moves = legalMoves(pos);
        const all = moves.map(m => toLan(pos, m));
        expect(new Set(all).size, toFen(pos)).toBe(all.length); // a move is found again by its notation
        const powered = moves.filter(m => m.power || m.pass);
        const m = powered.length && rng() < 0.4 ? powered[Math.floor(rng() * powered.length)] : moves[Math.floor(rng() * moves.length)];
        if (m.power) played.add(m.power);
        const { after, back } = probeApply(pos, m);
        const next = makeMove(pos, m);
        expect(after, `${toFen(pos)} ${toLan(pos, m)}`).toBe(positionKey(next));
        expect(back).toBe(positionKey(pos));
        expect(fromFen(toFen(next)).used ?? [0, 0], toFen(next)).toEqual(next.used ?? [0, 0]);
        expect(fromFen(toFen(next)).lost, toFen(next)).toEqual(next.lost); // the reserve a Salvation returns from
        // Only the bits of cards a side holds are ever set.
        for (const c of [WHITE, BLACK]) expect((next.used?.[c] ?? 0) >> hand.length).toBe(0);
        pos = next;
      }
    }
    expect(played).toContain('salvation');
  });

  it('the search plays a card when it wins material', () => {
    hands(['Strike'], [], { strikeCaptures: true });
    // The rook cannot reach d4 by its own move; a Strike moves it as a queen and takes the knight.
    const pos = fromFen('4k3/8/8/8/3n4/8/8/R3K3 w - - 0 1');
    const best = search(pos, { maxDepth: 2 }).move!;
    expect(toLan(pos, best)).toMatch(/!$/);
  });
});

describe('the card-only cards', () => {
  const card = (pos: Position, suffix: string): string[] => lans(pos).filter(l => l.includes(suffix));
  const legalSame = (pos: Position): void => { expect(lans(pos, searchLegal(pos))).toEqual(lans(pos)); };

  it('Mimic: a piece moves to an empty square the way another of its own types moves', () => {
    hands(['Mimic'], []);
    const pos = fromFen('4k3/8/8/1n6/8/8/8/RN2K3 w - - 0 1');
    // The knight moves as the rook, blocked by the enemy knight it may not take; the rook as the knight.
    expect(card(pos, '!X').filter(l => l.startsWith('N'))).toEqual(['Nb1-b2!X', 'Nb1-b3!X', 'Nb1-b4!X', 'Nb1-c1!X', 'Nb1-d1!X']);
    expect(card(pos, '!X').filter(l => l.startsWith('R'))).toEqual(['Ra1-b3!X', 'Ra1-c2!X']);
    const next = play(pos, 'Nb1-b4!X');
    expect([typeOf(next.board[parseSq('b4')]), next.used, next.turn]).toEqual([N, [1, 0], BLACK]);
    legalSame(pos);
  });

  it('Mimic: no captures, no square its own moves reach, one move per square, never a king or pawn shape', () => {
    hands(['Mimic'], []);
    // The rook borrows only the queen's diagonal (its own file and rank are its moves); the queen gets
    // nothing from the rook; the king and the pawn lend nothing and borrow nothing.
    const pos = fromFen('4k3/8/8/8/8/8/P7/R2QK3 w - - 0 1');
    expect(card(pos, '!X')).toEqual(['Ra1-b2!X', 'Ra1-c3!X', 'Ra1-d4!X', 'Ra1-e5!X', 'Ra1-f6!X', 'Ra1-g7!X', 'Ra1-h8!X']);
    expect(card(fromFen('4k3/8/8/8/8/8/P7/1N2K3 w - - 0 1'), '!X')).toEqual([]);
    // The rook borrows the knight's jump to b3, not its capture on c2.
    expect(card(fromFen('4k3/8/8/8/8/8/2b5/RN2K3 w - - 0 1'), '!X').filter(l => l.startsWith('R'))).toEqual(['Ra1-b3!X']);
  });

  it('Mimic: a frozen piece cannot use it', () => {
    hands(['Mimic'], ['Freeze']);
    const pos = play(play(fromFen('4k3/8/8/8/8/8/8/RN2K3 b - - 0 1'), '!F:b1'), 'Ke8-f8');
    expect(lans(pos).filter(l => l.startsWith('Nb1'))).toEqual([]);
    expect(card(pos, '!X')).toEqual(['Ra1-b3!X', 'Ra1-c2!X']);
    legalSame(pos);
  });

  it('Vault: a slider passes exactly one piece, of either side, and takes the first beyond it', () => {
    hands(['Vault'], []);
    const pos = fromFen('4k3/8/r7/8/8/n7/8/R3K3 w - - 0 1');
    expect(card(pos, '!V')).toEqual(['Ra1-a4!V', 'Ra1-a5!V', 'Ra1-f1!V', 'Ra1-g1!V', 'Ra1-h1!V', 'Ra1xa6!V']); // over a3, or over its own king
    expect(lans(pos)).toContain('Ra1-a2');
    expect(lans(pos)).toContain('Ra1xa3');
    expect(lans(pos)).not.toContain('Ra1-a2!V'); // its own move
    expect(lans(pos).some(l => l.startsWith('Ra1') && l.includes('a7'))).toBe(false); // a second piece stops it
    legalSame(pos);
  });

  it('Vault: never takes a king, a guard or a warded piece; it may land giving ordinary check', () => {
    hands(['Vault'], []);
    const file = (pos: Position): string[] => card(pos, '!V').filter(l => /^Ra1[-x]a/.test(l)); // up the a-file
    const king = fromFen('k7/8/p7/8/8/8/8/R5K1 w - - 0 1');
    expect(file(king)).toEqual(['Ra1-a7!V']);
    expect(inCheck(play(king, 'Ra1-a7!V'))).toBe(true);
    expect(file(fromFen('k7/8/g7/p7/8/8/8/R5K1 w - - 0 1'))).toEqual([]);
    hands(['Vault'], ['IceWall']);
    const warded = play(play(fromFen('4k3/8/r7/8/8/n7/8/R3K3 b - - 0 1'), '!W:a6'), 'Ke8-f8');
    expect(file(warded)).toEqual(['Ra1-a4!V', 'Ra1-a5!V']);
    legalSame(warded);
  });

  it('Vault and Leap in one hand: the same move twice, told apart by its notation', () => {
    hands(['Leap', 'Vault'], []);
    const pos = fromFen('4k3/8/8/8/8/8/P7/R3K3 w - - 0 1');
    expect(lans(pos)).toEqual(expect.arrayContaining(['Ra1-a3!L', 'Ra1-a3!V']));
    expect(play(pos, 'Ra1-a3!V').used).toEqual([0b10, 0]);
    expect(play(pos, 'Ra1-a3!L').used).toEqual([0b01, 0]);
  });

  it('Curse: an enemy piece steps one square onto an empty square; never a king, never into check on us', () => {
    hands(['Curse'], []);
    const pos = fromFen('4k3/8/8/3n4/8/8/P7/4K3 w - - 0 1');
    expect(card(pos, '!C:')).toEqual(['c4', 'c5', 'c6', 'd4', 'd6', 'e4', 'e5', 'e6'].map(s => `!C:d5-${s}`));
    const next = play(pos, '!C:d5-e5');
    expect([next.board[parseSq('e5')], next.turn, next.used, next.halfmove]).toEqual([pos.board[parseSq('d5')], BLACK, [1, 0], 1]);
    // From e4 the knight would check White's king from d3 or f3: those Curses are not legal.
    const near = fromFen('4k3/8/8/8/4n3/8/8/4K3 w - - 0 1');
    expect(card(near, '!C:')).toEqual(['d4', 'd5', 'e3', 'e5', 'f4', 'f5'].map(s => `!C:e4-${s}`));
    legalSame(near);
  });

  it('Curse: a pawn stays on ranks 2-7, its step resets the clock, and a Curse may answer a check', () => {
    hands(['Curse'], []);
    const pos = fromFen('4k3/6p1/8/8/8/8/1p6/4K3 w - - 7 20');
    expect(card(pos, '!C:').filter(l => /[18]$/.test(l))).toEqual([]);
    expect(card(pos, '!C:').filter(l => l.startsWith('!C:b2'))).toEqual(['!C:b2-a2', '!C:b2-a3', '!C:b2-b3', '!C:b2-c2', '!C:b2-c3']);
    expect(play(pos, '!C:b2-b3').halfmove).toBe(0);
    const check = fromFen('4k3/8/8/8/8/8/8/r3K3 w - - 0 1');
    expect(card(check, '!C:')).toEqual(['!C:a1-a2', '!C:a1-b2']);
    legalSame(check);
  });

  it('Curse: not a warded piece, nor one our own Freeze still holds', () => {
    hands(['Curse'], ['IceWall']);
    const warded = play(play(fromFen('4k3/7p/8/3n4/8/8/P7/4K3 b - - 0 1'), '!W:d5'), 'Ke8-f8');
    expect(card(warded, '!C:').some(l => l.startsWith('!C:d5'))).toBe(false);
    expect(card(warded, '!C:').some(l => l.startsWith('!C:h7'))).toBe(true);
    legalSame(warded);
    hands(['Freeze', 'Curse'], [], { markTurns: 2 });
    const held = play(play(play(fromFen('4k3/7p/8/3n4/8/8/P7/4K3 w - - 0 1'), '!F:d5'), 'a2-a3'), 'Ke8-f8');
    expect(held.marks?.[WHITE]?.sq).toBe(parseSq('d5'));
    expect(card(held, '!C:').some(l => l.startsWith('!C:d5'))).toBe(false);
    expect(card(held, '!C:').some(l => l.startsWith('!C:h7'))).toBe(true);
    legalSame(held);
  });

  it('SkyLift: two own pieces trade squares; no king, no pawn, not two of one type', () => {
    hands(['SkyLift'], []);
    const pos = fromFen('4k3/8/8/8/8/8/P7/RNB1K1N1 w - - 0 1');
    expect(card(pos, '!K:')).toEqual(['!K:a1<>b1', '!K:a1<>c1', '!K:a1<>g1', '!K:b1<>c1', '!K:c1<>g1']);
    const next = play(pos, '!K:a1<>g1');
    expect(toFen(next)).toBe('4k3/8/8/8/8/8/P7/NNB1K1R1 b - - 1 1 u1.0');
    expect(fromFen(toFen(next)).used).toEqual([1, 0]);
    legalSame(pos);
  });

  it('SkyLift: it moves no frozen piece, cannot answer a check, and lands a guard only where it may stand', () => {
    hands(['SkyLift'], ['Freeze']);
    const frozen = play(play(fromFen('4k3/8/8/8/8/8/8/RNB1K3 b - - 0 1'), '!F:b1'), 'Ke8-f8');
    expect(card(frozen, '!K:')).toEqual(['!K:a1<>c1']);
    legalSame(frozen);
    hands(['SkyLift'], []);
    // A swap empties no square, so it never opens a line: in check, no SkyLift is legal.
    expect(card(fromFen('4k3/4r3/8/8/8/8/8/RN2K3 w - - 0 1'), '!K:')).toEqual([]);
    expect(card(fromFen('4k3/8/8/8/8/8/1N6/G3K3 w - - 0 1'), '!K:')).toEqual(['!K:a1<>b2']);
    hands(['SkyLift'], [], { guardNoSecondRank: true });
    expect(card(fromFen('4k3/8/8/8/8/8/1N6/G3K3 w - - 0 1'), '!K:')).toEqual([]);
  });

  it('the cards leave the material draw alone and never touch a king', () => {
    hands(['Mimic', 'Vault', 'Curse', 'SkyLift'], ['Mimic', 'Vault', 'Curse', 'SkyLift']);
    const dead = fromFen('4k3/8/8/8/8/8/8/1N2K3 w - - 0 1');
    expect(materialDraw(dead.board, dead.used)).toBe(true);
    hands(['Strike'], []);
    expect(materialDraw(dead.board, dead.used)).toBe(false); // a live Strike is the one card that keeps it open
    // Every card has moves here, and a Vault may pass a king (Rh1 over e1), but no card moves or takes one.
    hands(['Mimic', 'Vault', 'Curse', 'SkyLift'], ['Mimic', 'Vault', 'Curse', 'SkyLift']);
    const pos = fromFen('r3k3/8/8/8/8/8/8/RN2K2R w - - 0 1');
    const cards = legalMoves(pos).filter(m => m.power);
    expect(new Set(cards.map(m => m.power))).toEqual(new Set(['mimic', 'vault', 'curse', 'skylift']));
    expect(lans(pos, cards)).toContain('Rh1-d1!V');
    for (const m of cards) {
      expect([m.from, ...(m.swap ? [m.to] : [])].some(s => typeOf(pos.board[s]) === K)).toBe(false);
      expect(m.captures.some(s => typeOf(pos.board[s]) === K)).toBe(false);
    }
  });

  it('the search plays a Vault when it wins material', () => {
    hands(['Vault'], []);
    // Taking the knight on a3 loses the rook to the rook on a6; vaulting over the knight takes that rook.
    const pos = fromFen('4k3/8/r7/8/8/n7/8/R3K3 w - - 0 1');
    expect(toLan(pos, search(pos, { maxDepth: 2 }).move!)).toBe('Ra1xa6!V');
  });
});

describe('the Salvation card', () => {
  const returns = (pos: Position): string[] => lans(pos).filter(l => l.endsWith('!R'));
  const legalSame = (pos: Position): void => { expect(lans(pos, searchLegal(pos))).toEqual(lans(pos)); };

  it('a captured piece returns to an empty square of the own first rank, as the turn', () => {
    hands(['Salvation'], []);
    // White lost a queen, a rook, a guard and a pawn: the queen and the rook may return, to b1-d1 or f1-h1.
    const pos = fromFen('4k3/8/8/8/8/8/P7/N3K3 w - - 3 9 lQRGP');
    const empty = ['b1', 'c1', 'd1', 'f1', 'g1', 'h1'];
    expect(returns(pos)).toEqual([...empty.map(s => `Q@${s}!R`), ...empty.map(s => `R@${s}!R`)].sort());
    const next = play(pos, 'R@h1!R');
    expect([typeOf(next.board[parseSq('h1')]), next.board[parseSq('h1')] >> 4, next.turn, next.used, next.halfmove]).toEqual([R, WHITE, BLACK, [1, 0], 4]);
    expect(toFen(next)).toBe('4k3/8/8/8/8/8/P7/N3K2R b - - 4 9 u1.0/lPQG');
    expect(fromFen(toFen(next))).toEqual(next);
    const { after, back } = probeApply(pos, legalMoves(pos).find(m => toLan(pos, m) === 'R@h1!R')!);
    expect([after, back]).toEqual([positionKey(next), positionKey(pos)]);
    expect(returns(next)).toEqual([]); // Black holds no Salvation
    expect(returns(play(next, 'Ke8-f8'))).toEqual([]); // and White's card is spent
    legalSame(pos);
  });

  it('Black returns to its own first rank, from its own captured pieces only', () => {
    hands(['Salvation'], ['Salvation']);
    // White lost a queen and a rook, Black only a knight; h8 is Black's one empty square.
    expect(returns(fromFen('rnbqkbn1/8/8/8/8/8/8/4K3 b - - 0 1 lQRn'))).toEqual(['N@h8!R']);
    const black = fromFen('rnbqkb2/8/8/8/8/8/8/4K3 b - - 0 1 lQRn');
    expect(returns(black)).toEqual(['N@g8!R', 'N@h8!R']);
    expect(play(black, 'N@g8!R').board[parseSq('g8')]).toBe(N | BLACK << 4);
  });

  it('nothing returns without a lost piece, an empty first-rank square or the card: pawns and guards never', () => {
    hands(['Salvation'], []);
    expect(returns(fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'))).toEqual([]); // no reserve kept yet
    expect(returns(fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1 lPPGq'))).toEqual([]);
    expect(returns(fromFen('4k3/8/8/8/8/8/8/RNBQKBNR w - - 0 1 lQ'))).toEqual([]);
    hands([], ['Salvation']);
    expect(returns(fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1 lQ'))).toEqual([]);
  });

  it('may answer a check by blocking, never leaves its king in check, and may give check', () => {
    hands(['Salvation'], []);
    // The rook on a1 checks along the first rank: only a return between them answers it.
    const checked = fromFen('4k3/8/8/8/8/8/8/r3K3 w - - 0 1 lN');
    expect(returns(checked)).toEqual(['N@b1!R', 'N@c1!R', 'N@d1!R']);
    legalSame(checked);
    // A piece put between an enemy catapult and the king is its screen: not legal.
    const screen = fromFen('4k3/8/8/8/8/8/8/K6c w - - 0 1 lN');
    expect(returns(screen)).toEqual([]);
    legalSame(screen);
    // A rook returned to the open a-file checks the king on a8.
    const open = fromFen('k7/8/8/8/8/8/8/4K3 w - - 0 1 lR');
    expect(inCheck(play(open, 'R@a1!R'))).toBe(true);
    legalSame(open);
  });

  it('a mark ends with its taken piece, so it does not bar a return there', () => {
    hands(['Salvation'], ['Freeze']);
    // Black freezes the knight on b1 and, the mark being free, its archer shoots it: the mark ends
    // with the knight, and the returned knight is a new piece.
    const pos = play(play(fromFen('4k3/8/8/8/8/1a6/8/1N2K3 b - - 0 1 l'), '!F:b1'), 'Ab3*b1');
    expect(pos.marks).toBeUndefined();
    expect(returns(pos)).toContain('N@b1!R');
    legalSame(pos);
  });

  it('keeps a dead draw open while a returnable piece waits; the search plays it', () => {
    hands(['Salvation'], []);
    const dead = fromFen('4k3/8/8/8/8/8/8/1N2K3 w - - 0 1 lQ');
    expect(materialDraw(dead.board, dead.used, dead.lost)).toBe(false);
    expect(status(dead)).toBe('playing');
    expect(materialDraw(dead.board, dead.used, [0])).toBe(true); // nothing to return
    expect(status(fromFen('4k3/8/8/8/8/8/8/1N2K3 w - - 0 1 lG'))).toBe('drawMaterial'); // a guard never returns
    expect(status({ ...dead, used: [1, 0] })).toBe('drawMaterial'); // the card is spent
    hands([], []);
    expect(status(dead)).toBe('drawMaterial');
    hands(['Salvation'], []);
    const pos = fromFen('4k3/8/8/8/8/8/P7/1N2K3 w - - 0 1 lQ');
    expect(toLan(pos, search(pos, { maxDepth: 3 }).move!)).toMatch(/^Q@[a-h]1!R$/);
  });

  it('a recorded Salvation replays by its notation', () => {
    hands(['Salvation'], []);
    const startFen = '4k3/8/8/8/8/8/P7/N3K3 w - - 0 1 lQ';
    const { end, events } = replayRecord({ gameId: 1, startFen, moves: ['Q@d1!R', 'Ke8-f8', 'Qd1-d7'].map(lan => ({ lan })) });
    expect(typeOf(end.board[parseSq('d7')])).toBe(Q);
    expect(events.powers.salvation).toEqual([1, 0]);
    expect(() => replayRecord({ gameId: 2, startFen, moves: [{ lan: 'R@d1!R' }] })).toThrow(/parsed nothing/);
  });
});

describe('the March card beside an always-on March king (Play and Match)', () => {
  // A pool of 4 keeps March in the deal (withoutMarch), and the March king reads marchUses 0 (POWERS_BALANCED).
  const POOL: CardName[] = ['March', 'Freeze', 'Haste', 'Strike'];
  const MUD = { king: 'Mud', power: 'March' } as const;
  // a3, b4, c5 and g6 stand off the start rank with both squares ahead empty; h2 stands on it.
  const FEN = '4k3/8/6P1/2P5/1P6/P7/7P/4K3 w - - 0 1';
  const DOUBLE = ['a3-a5', 'b4-b6', 'c5-c7', 'g6-g8=Q', 'g6-g8=R', 'g6-g8=B', 'g6-g8=N', 'h2-h4'];
  const cases = [
    ['play', (cfg: ReturnType<typeof gameConfig>, hand: CardName[]) => cfg.rules('both', [MUD, { king: 'Spirit', power: 'Mercy' }], [hand, [...hand]])],
    ['match', (cfg: ReturnType<typeof gameConfig>, hand: CardName[]) => cfg.baseRules([MUD, null], hand)],
  ] as const;

  it.each(cases)('%s: the deal holds March, no move is a March card move, and each plain double step is legal', (surface, rulesOf) => {
    const cfg = gameConfig(surface);
    const hand = cfg.dealHand(POOL, surface === 'play' ? { kings: [MUD, null] } : { powers: true }, mulberry32(1));
    expect(hand).toContain('March');
    setRules(rulesOf(cfg, hand));
    expect(RULES.marchUses).toBe(0);
    expect(RULES.kings[0]?.power).toBe('March');
    expect(RULES.hands[0]).toContain('March');
    const pos = fromFen(FEN);
    const legal = legalMoves(pos);
    expect(legal.filter(m => m.power === 'march').map(m => toLan(pos, m))).toEqual([]);
    const plain = legal.filter(m => !m.power).map(m => toLan(pos, m));
    for (const lan of DOUBLE) expect(plain, lan).toContain(lan);
  });
});

describe('an old save with a March card move beside an always-on March king', () => {
  // Before 2026-12-08 the engine also offered the March card's twin of the March king's double step (`e3-e5!M`, and through a
  // Mirror card `!M!Y` or `!M!Z`). The live list no longer does; the replay readers still accept the saved move. The FENs are
  // the ones the engine before that change gave for each line.
  const MUD = { king: 'Mud', power: 'March' } as const;
  const HAND: CardName[] = ['March', 'Freeze', 'Haste', 'Strike'];
  const BACK = 'RNBQKBNR';
  const MAIN = gameConfig('play').rules('both', [MUD, null], [HAND, [...HAND]]);
  const OPEN = ['rnbqkbnr/pppppppp/8/8/8/4P3/PPPP1PPP/RNBQKBNR b - - 0 1', 'rnbqkbnr/pppp1ppp/4p3/8/8/4P3/PPPP1PPP/RNBQKBNR w - - 0 2'];
  const cases: [string, Partial<typeof RULES>, string[], string[]][] = [
    ['the March card', MAIN, ['e2-e3', 'e7-e6', 'e3-e5!M', 'd7-d6'], [...OPEN,
      'rnbqkbnr/pppp1ppp/4p3/4P3/8/8/PPPP1PPP/RNBQKBNR b - - 0 2 u1.0', 'rnbqkbnr/ppp2ppp/3pp3/4P3/8/8/PPPP1PPP/RNBQKBNR w - - 0 3 u1.0']],
    ['a MirrorB copy of the March card', { ...MAIN, hands: [['Freeze', 'MirrorB', 'March', 'Haste'], [...HAND]] }, ['e2-e3', 'e7-e6', 'e3-e5!M!Z', 'd7-d6'], [...OPEN,
      'rnbqkbnr/pppp1ppp/4p3/4P3/8/8/PPPP1PPP/RNBQKBNR b - - 0 2 u2.0', 'rnbqkbnr/ppp2ppp/3pp3/4P3/8/8/PPPP1PPP/RNBQKBNR w - - 0 3 u2.0']],
    ['a Mirror copy of the March card Black played', { ...MAIN, hands: [['Mirror', 'Freeze', 'Haste', 'Strike'], [...HAND]] }, ['d2-d3', 'e7-e6', 'a2-a3', 'e6-e4!M', 'd3-d5!M!Y', 'b7-b6'], [
      'rnbqkbnr/pppppppp/8/8/8/3P4/PPP1PPPP/RNBQKBNR b - - 0 1', 'rnbqkbnr/pppp1ppp/4p3/8/8/3P4/PPP1PPPP/RNBQKBNR w - - 0 2',
      'rnbqkbnr/pppp1ppp/4p3/8/8/P2P4/1PP1PPPP/RNBQKBNR b - - 0 2', 'rnbqkbnr/pppp1ppp/8/8/4p3/P2P4/1PP1PPPP/RNBQKBNR w - - 0 3 u0.1/y.March',
      'rnbqkbnr/pppp1ppp/8/3P4/4p3/P7/1PP1PPPP/RNBQKBNR b - - 0 3 u1.1/yMarch.March', 'rnbqkbnr/p1pp1ppp/1p6/3P4/4p3/P7/1PP1PPPP/RNBQKBNR w - - 0 4 u1.1/yMarch.March']],
  ];

  it.each(cases)('%s: Game.playLan and replayRecord replay the whole line to the old positions', (_, rules, moves, fens) => {
    expect(new Game(BACK, rules).playLan(moves)).toBe(moves.length);
    const g = new Game(BACK, rules), seen: string[] = [];
    for (const lan of moves) {
      // The live list never offers the old move of the March king's side (White): only the replay reader does.
      if (g.pos.turn === WHITE && lan.includes('!M')) expect(g.legal.map(m => g.context.toLan(g.pos, m))).not.toContain(lan);
      if (g.playLan([lan]) !== 1) break;
      seen.push(toFen(g.pos));
    }
    expect(seen).toEqual(fens);
    setRules(rules);
    const startFen = toFen(new Game(BACK, rules).pos);
    expect(() => replayRecord({ gameId: 1, startFen, moves: moves.map(lan => ({ lan })) })).not.toThrow();
  });

  it('the live list and the search still offer no March card move there, and the reader serves only the always-on side', () => {
    setRules(MAIN);
    const pos = fromFen(OPEN[1]);
    const noMarch = (p: Position): void => {
      expect(lans(p).filter(l => l.endsWith('!M'))).toEqual([]);
      expect(lans(p, searchLegal(p))).toEqual(lans(p));
    };
    noMarch(pos);
    const legal = legalMoves(pos);
    // The exact move the old engine generated, so makeMove spends the card as it did.
    expect(legacyStrikeForLan(pos, 'e3-e5!M', legal)).toEqual({ from: parseSq('e3'), to: parseSq('e5'), captures: [], power: 'march' });
    noMarch(pos);
    // The old engine never offered the card from the start rank either.
    expect(legacyStrikeForLan(pos, 'd2-d4!M', legal)).toBeNull();
    noMarch(pos);
    // Black has no March king: its plain e7-e5 twin does not make an old card move, and its counted March card stays in the live list.
    const black = fromFen(OPEN[0]);
    expect(legacyStrikeForLan(black, 'e7-e5!M', legalMoves(black))).toBeNull();
    const counted = fromFen('rnbqkbnr/pppp1ppp/4p3/8/8/P2P4/1PP1PPPP/RNBQKBNR b - - 0 2');
    expect(lans(counted)).toContain('e6-e4!M');
    expect(legacyStrikeForLan(counted, 'e6-e4!M', legalMoves(counted))).toBeNull();
  });
});

describe('takers-only power list (the search past its power gate)', () => {
  it('lists exactly the takes of the full power list', () => {
    const canon = (m: Move): string => JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1))));
    const decks: [CardName[], Record<string, unknown>][] = [
      [['Burn', 'Vault', 'Control', 'Strike'], {}],
      [['Burn', 'Vault', 'Control', 'Strike'], { strikeCaptures: false }],
      [['FireStarter', 'Leap', 'Mirror', 'Haste'], {}],
      [['MirrorB', 'Vault', 'Rage', 'Freeze'], {}],
      [['Mimic', 'Flight', 'Freeze', 'Salvation'], {}],
    ];
    let takes = 0, positions = 0;
    decks.forEach(([deck, more], d) => {
      for (let game = 0; game < 6; game++) {
        const r = mulberry32(9100 + d * 31 + game);
        hands(deck, deck, more);
        let pos = fromFen(`${randomBackRank(r).toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${randomBackRank(r)} w - - 0 1`);
        for (let ply = 0; ply < 50; ply++) {
          const legal = legalMoves(pos);
          if (!legal.length || status(pos) !== 'playing') break;
          const c = pos.turn, used = pos.used?.[c] ?? 0;
          if (pos.haste === undefined && !pos.free) {
            const full: Move[] = [];
            for (let s = 0; s < 64; s++) if (pos.board[s] && colorOf(pos.board[s]) === c) genPiece(pos.board, s, 'all', full);
            const n1 = full.length, only = full.slice();
            genPowerMoves(pos.board, c, used, pos.lost, full, 0, n1, cardCtx(pos, c));
            genPowerMoves(pos.board, c, used, pos.lost, only, 0, n1, cardCtx(pos, c), 'paths', true);
            const want = full.slice(n1).filter(m => m.captures.length > 0 && takesAsTurn(TAG_POWER[m.power!])).map(canon).sort();
            const got = only.slice(n1).filter(m => m.captures.length > 0).map(canon).sort();
            expect(got, `deck ${d} game ${game} ply ${ply} ${toFen(pos)}`).toEqual(want);
            takes += want.length;
            positions++;
          }
          // Prefer a capture or a card now and then, so hands and boards change.
          const lively = legal.filter(m => m.captures.length > 0 || m.power);
          pos = makeMove(pos, lively.length && r() < 0.35 ? lively[Math.floor(r() * lively.length)] : legal[Math.floor(r() * legal.length)]);
        }
      }
    });
    expect(positions).toBeGreaterThan(800);
    expect(takes).toBeGreaterThan(300);
  });
});
