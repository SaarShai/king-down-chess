/**
 * Rules edge cases on cards, king powers and the new pieces: 21 cases, each against docs/RULES.md.
 * T16 holds the stalemate rule with a free card. T17 to T20 hold the pawn limit of the Ogre push and
 * the Maester swap, the Paladin that leaves after a card capture, and the free action that does not
 * count for the 100-action draw. T21 holds a Strike that never repeats a move the piece has.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BLACK, LETTERS, Position, WHITE, colorOf, inCheck, legalMoves, makeMove, parseSq, status, typeOf } from './engine';
import { fromFen, startPosition, toFen, toLan } from './setup';
import { CardName, KingChoice, POWERS_BALANCED, setRules } from './rules';
import { Game } from '../game';

type Kings = [KingChoice | null, KingChoice | null];
const king = (name: string, power: string): KingChoice => ({ king: name, power } as KingChoice);
/** The pieces-only game. */
const plain = (): void => { setRules(); };
/** The official readings for a game with king powers or cards. */
const official = (kings: Kings = [null, null], hands: [CardName[], CardName[]] = [[], []]): void => { setRules({ ...POWERS_BALANCED, kings, hands }); };
const lans = (pos: Position): string[] => legalMoves(pos).map(m => toLan(pos, m)).sort();
const has = (pos: Position, lan: string): boolean => lans(pos).includes(lan);
const play = (pos: Position, lan: string): Position => {
  const m = legalMoves(pos).find(x => toLan(pos, x) === lan);
  if (!m) throw new Error(`${lan} is not legal in ${toFen(pos)}: ${lans(pos).join(' ')}`);
  return makeMove(pos, m);
};
const from = (pos: Position, prefix: string): string[] => lans(pos).filter(l => l.startsWith(prefix));
const marked = (pos: Position, mark: string): string[] => lans(pos).filter(l => l.endsWith(mark));
const captures = (pos: Position): string[] => lans(pos).filter(l => l.includes('x') || l.includes('*'));
const at = (pos: Position, s: string): string => {
  const p = pos.board[parseSq(s)];
  if (!p) return '.';
  return colorOf(p) === BLACK ? LETTERS[typeOf(p)].toLowerCase() : LETTERS[typeOf(p)];
};

afterEach(() => { setRules(); });

describe('rules edge cases: what the engine does and the documents say', () => {
  it('T01 Freeze: a frozen Archer cannot shoot and still gives check', () => {
    official([null, null], [['Freeze'], []]);
    const free = fromFen('4k3/8/8/4a3/8/4P3/8/4K3 b - - 0 1');
    const frozen = fromFen('4k3/8/8/4a3/8/4P3/8/4K3 b - - 0 1 me5w');
    expect(has(free, 'Ae5*e3')).toBe(true);
    expect(from(frozen, 'Ae5')).toEqual([]);
    // The white king cannot step to the square two below the frozen Archer.
    expect(has(fromFen('4k3/8/8/4a3/8/8/4K3/8 w - - 0 1 me5w'), 'Ke2-e3')).toBe(false);
  });

  it('T02 free action: none in check; after it, one move or End turn, no second card', () => {
    official([null, null], [['Freeze', 'IceWall', 'Firewall'], []]);
    expect(lans(fromFen('1n2r1k1/8/8/8/8/8/R7/4K3 w - - 0 1')).filter(l => l.includes('!'))).toEqual([]);
    const p = play(fromFen('1n4k1/8/8/8/8/8/R7/4K3 w - - 0 1'), '!F:b8');
    expect(p.turn).toBe(WHITE);
    expect(has(p, '--')).toBe(true);
    expect(lans(p).filter(l => l.includes('!'))).toEqual([]);
  });

  it('T03 Freeze, then check: the frozen defender cannot capture the piece that gives check', () => {
    official([null, null], [['Freeze'], []]);
    const pos = fromFen('r5k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1');
    expect(status(play(pos, 'Rd1-d8'))).toBe('playing');
    expect(status(play(play(pos, '!F:a8'), 'Rd1-d8'))).toBe('checkmate');
  });

  it('T04 Firewall, then check: no piece can capture the piece that gives check', () => {
    official([null, null], [['Firewall'], []]);
    const pos = fromFen('kr6/8/1Q6/8/8/8/8/4K3 w - - 0 1');
    expect(status(play(pos, 'Qb6-b7'))).toBe('playing');
    expect(status(play(play(pos, '!P'), 'Qb6-b7'))).toBe('checkmate');
  });

  it('T05 Hop: no check through a piece; never onto a Guard or an Ice Wall piece', () => {
    official([null, null], [['Vault'], ['IceWall']]);
    expect(inCheck(fromFen('k7/8/8/8/8/8/P7/R3K3 b - - 0 1'), BLACK)).toBe(false);
    expect(inCheck(play(fromFen('k7/8/8/8/8/8/P7/R3K3 w - - 0 1'), 'Ra1-a7!V'), BLACK)).toBe(true);
    // Over an enemy Guard onto the Knight behind it.
    expect(has(fromFen('4k3/8/n7/8/g7/8/8/R3K3 w - - 0 1'), 'Ra1xa6!V')).toBe(true);
    expect(marked(fromFen('4k3/8/g7/8/n7/8/8/R3K3 w - - 0 1'), '!V').filter(l => l.includes('x'))).toEqual([]);
    expect(marked(fromFen('4k3/8/n7/8/p7/8/8/R3K3 w - - 0 1 ma6bi'), '!V').filter(l => l.includes('x'))).toEqual([]);
    // A Paladin or an Archer has no Hop.
    expect(marked(fromFen('4k3/8/8/8/8/8/PP6/LA2K3 w - - 0 1'), '!V')).toEqual([]);
  });

  it('T06 Control: the borrowed move keeps chains and shots, never a push or a swap', () => {
    official([null, null], [['Control'], []]);
    const lender = (x: string): string[] => marked(fromFen(`4k3/8/8/8/8/2pp4/2p5/${x}N2K3 w - - 0 1`), '!O').filter(l => l.startsWith('N'));
    expect(lender('S').filter(l => l.includes('x'))).toEqual(['Nb1xc2!O', 'Nb1xc2xc3!O', 'Nb1xc2xc3xd3!O', 'Nb1xc2xd3!O', 'Nb1xc2xd3xc3!O']);
    expect(lender('A').filter(l => l.includes('*'))).toEqual(['Nb1*d3!O']);
    expect(lender('O').filter(l => l.includes('>'))).toEqual([]);
    expect(lender('M').filter(l => l.includes('<>'))).toEqual([]);
    // A Guard borrows Rook lines and captures nothing; the own king lends nothing.
    expect(marked(fromFen('4k3/1n6/8/8/8/8/8/RG2K3 w - - 0 1'), '!O').filter(l => l.includes('x'))).toEqual([]);
    expect(marked(fromFen('4k3/8/8/8/8/8/8/3NK3 w - - 0 1'), '!O')).toEqual([]);
  });

  it('T07 Burn: a Guard cannot use it, an Archer lands, a Beast gets no chain', () => {
    official([null, null], [['Burn'], []]);
    const burn = (x: string, black = '3n4'): string[] => marked(fromFen(`4k3/8/8/8/${black}/8/8/${x}3K3 w - - 0 1`), '!N');
    expect(burn('G')).toEqual([]);
    expect(at(play(fromFen('4k3/8/8/8/3n4/8/8/A3K3 w - - 0 1'), 'Aa1xd4!N'), 'd4')).toBe('A');
    expect(marked(fromFen('4k3/8/8/4p3/3n4/8/8/S3K3 w - - 0 1'), '!N')).toEqual(['Sa1xd4!N']);
    expect(burn('R', '3g4')).toEqual([]);
    expect(burn('R', '3p4')).toEqual(['Ra1xd4!N']);
  });

  it('T08 Holy Light: the shelter stops captures and card captures; an Ogre push cannot move the piece out', () => {
    official([null, king('Spirit', 'HolyLight')], [['Burn', 'Vault'], []]);
    const mk = (white: string): Position => fromFen(`3pk3/3bn3/${white} w - - 0 1`);
    expect(captures(mk('8/8/8/8/8/4R2K'))).toEqual([]);
    expect(captures(mk('8/4A3/8/8/8/7K'))).toEqual([]);
    // A Beast captures only the Bishop on the diagonal square: no shelter there.
    expect(captures(mk('4S3/8/8/8/8/7K'))).toEqual(['Se6xd7']);
    expect(marked(fromFen('4k3/4n3/8/8/8/8/4P3/4RN1K w - - 0 1'), '!V').filter(l => l.includes('x'))).toEqual([]);
    expect(marked(fromFen('8/8/8/3nk3/8/8/8/3R3K w - - 0 1'), '!N')).toEqual([]);
    // The Ogre can only push the Knight to a second shelter square. It then stands beside the king.
    const ogre = fromFen('4k3/4n3/3O4/8/8/8/8/7K w - - 0 1');
    expect(from(ogre, 'O').filter(l => l.includes('x') || l.includes('>'))).toEqual(['Od6>e7-f8']);
    expect(lans(play(ogre, 'Od6>e7-f8'))).toEqual(['Ke8xe7']);
    // An enemy pawn gives the Holy Light king no check.
    expect(inCheck(fromFen('4k3/3P4/8/8/8/8/8/4K3 b - - 0 1'), BLACK)).toBe(false);
  });

  it('T09 Mercy: the shelter stops pieces, not pawns; an Ogre can push a piece out', () => {
    official([null, king('Spirit', 'Mercy')]);
    const mk = (white: string): Position => fromFen(`4k3/3n4/${white} w - - 0 1`);
    expect(captures(mk('8/8/8/8/8/3R3K'))).toEqual([]);
    expect(captures(mk('8/3A4/8/8/8/7K'))).toEqual([]);
    expect(captures(mk('3S4/8/8/8/8/7K'))).toEqual([]);
    expect(captures(mk('2P5/8/8/8/8/7K'))).toEqual(['c6xd7']);
    const ogre = fromFen('8/p3O3/3n4/4k3/8/8/8/7K w - - 0 1');
    expect(from(ogre, 'O').filter(l => l.includes('x') || l.includes('>'))).toEqual(['Oe7>d6-c5']);
    expect(captures(play(play(ogre, 'Oe7>d6-c5'), 'Ke5-f4'))).toEqual(['Od6xc5']);
    // A Darkness pawn captures straight ahead into the shelter.
    official([king('Shadow', 'Darkness'), king('Spirit', 'Mercy')]);
    expect(captures(fromFen('4k3/3n4/3P4/8/8/8/8/7K w - - 0 1'))).toEqual(['d6xd7']);
  });

  it('T10 Death Touch: reach, check and limits', () => {
    official([king('Shadow', 'DeathTouch'), null], [['Firewall'], ['Firewall']]);
    // A defended Queen and a Guard beside the king are captured; the king stays.
    expect(captures(fromFen('4k3/8/8/8/8/1n6/3q4/4K3 w - - 0 1'))).toEqual(['Ke1*d2']);
    expect(captures(fromFen('4k3/8/8/8/8/8/4g3/4K3 w - - 0 1'))).toEqual(['Ke1*e2']);
    // Two squares straight ahead over an empty square; never two squares to the side.
    expect(captures(fromFen('4k3/8/8/8/8/4n3/8/4K3 w - - 0 1'))).toEqual(['Ke1*e3']);
    expect(captures(fromFen('4k3/8/8/8/8/8/8/2n1K3 w - - 0 1'))).toEqual([]);
    // The reach gives check. The Death Touch king can step into it; the other king cannot.
    expect(inCheck(fromFen('8/8/8/4k3/8/4K3/8/8 b - - 0 1'), BLACK)).toBe(true);
    expect(inCheck(play(fromFen('8/8/4k3/8/8/4K3/8/8 w - - 0 1'), 'Ke3-e4'), BLACK)).toBe(true);
    expect(has(fromFen('8/8/4k3/8/8/4K3/8/8 b - - 0 1'), 'Ke6-e5')).toBe(false);
    // A Firewall stops the touch.
    expect(captures(fromFen('4k3/8/8/8/8/4n3/8/4K3 w - - 0 1 me8ba'))).toEqual([]);
  });

  it('T11 Sacrifice: types, a frozen pawn, a pinned pawn, check, the count', () => {
    official([null, null], [['Sacrifice'], ['Freeze']]);
    const changes = (pos: Position): string[] => from(pos, '!S');
    expect(changes(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1 lALGMSOQNP'))).toEqual(['!S:a2=A', '!S:a2=L', '!S:a2=M', '!S:a2=N', '!S:a2=O', '!S:a2=Q', '!S:a2=S']);
    expect(changes(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1 lQ/ma2b'))).toEqual([]);
    expect(changes(fromFen('4r1k1/8/8/8/8/8/4P3/4K3 w - - 0 1 lQ'))).toEqual(['!S:e2=Q']);
    // It never ends a check; it can give one; it resets the count.
    expect(changes(fromFen('6k1/8/8/8/8/8/3P1P2/r3K3 w - - 0 1 lQRA'))).toEqual([]);
    expect(inCheck(play(fromFen('4k3/8/8/8/8/8/4P3/3K4 w - - 0 1 lQ'), '!S:e2=Q'), BLACK)).toBe(true);
    expect(play(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 40 1 lQ'), '!S:a2=Q').halfmove).toBe(0);
  });

  it('T12 Salvation: a return blocks a check; a Paladin that left the board returns', () => {
    official([null, null], [['Salvation'], []]);
    expect(marked(fromFen('6k1/8/8/8/8/8/3P1P2/r3K3 w - - 0 1 lQ'), '!R')).toEqual(['Q@b1!R', 'Q@c1!R', 'Q@d1!R']);
    const p = play(fromFen('4k3/8/8/3n4/8/8/L7/4K3 w - - 0 1'), 'La2xd5');
    expect(toFen(p).split(' ')[0]).toBe('4k3/8/8/8/8/8/8/4K3');
    expect(marked(play(p, 'Ke8-d8'), '!R').filter(l => l.startsWith('L'))).toHaveLength(7);
    expect(inCheck(play(fromFen('3k4/8/8/8/8/8/8/4K3 w - - 0 1 lQ'), 'Q@d1!R'), BLACK)).toBe(true);
  });

  it('T13 Maester: the long swap with the king', () => {
    plain();
    expect(has(fromFen('4k3/8/8/8/8/8/8/M2NK3 w - - 0 1'), 'Ma1<>e1')).toBe(true);
    // It can end a check; it never puts the king on an attacked square; it needs the first rank.
    expect(from(fromFen('4r1k1/8/8/8/8/8/8/M3K3 w - - 0 1'), 'M')).toEqual(['Ma1<>e1']);
    expect(has(fromFen('r5k1/8/8/8/8/8/8/M3K3 w - - 0 1'), 'Ma1<>e1')).toBe(false);
    expect(from(fromFen('4k3/8/8/8/8/8/M7/4K3 w - - 0 1'), 'M').filter(l => l.includes('<>'))).toEqual([]);
  });

  it('T14 Haste (king power): an Ogre pushes twice; a pinned piece gets no Haste', () => {
    official([king('Flame', 'Haste'), null]);
    const p = play(fromFen('4k3/8/8/4n3/4O3/8/8/4K3 w - - 0 1'), 'Oe4>e5-e6!H');
    expect(has(p, 'Oe5>e6-e7')).toBe(true);
    expect(has(p, '--')).toBe(true);
    expect(at(play(p, 'Oe5>e6-e7'), 'e7')).toBe('n');
    expect(from(fromFen('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1'), 'N')).toEqual([]);
  });

  it('T15 Sky Lift: pairs of two kinds, no frozen piece, check, the count', () => {
    official([null, null], [['SkyLift'], ['Freeze']]);
    const lifts = (pos: Position): string[] => from(pos, '!K');
    expect(lifts(fromFen('4k3/8/8/8/8/8/8/AGLK1MSO w - - 0 1'))).toHaveLength(15);
    expect(lifts(fromFen('4k3/8/8/8/8/8/8/A2K3A w - - 0 1'))).toEqual([]);
    expect(lifts(fromFen('4k3/8/8/8/8/8/8/R3N1K1 w - - 0 1 ma1b'))).toEqual([]);
    expect(inCheck(play(fromFen('4k3/8/8/8/8/8/8/R3N1K1 w - - 0 1'), '!K:a1<>e1'), BLACK)).toBe(true);
    expect(play(fromFen('4k3/8/8/8/8/8/8/R3N1K1 w - - 10 1'), '!K:a1<>e1').halfmove).toBe(11);
  });
});

describe('rules edge cases: stalemate with a free card', () => {
  it('T16 no legal move, no check, one free card: the game goes on', () => {
    const fen = '7k/8/8/8/8/1q6/8/K7 w - - 0 1';
    plain();
    expect(status(fromFen(fen))).toBe('stalemate');
    official([null, null], [['Firewall'], []]);
    const pos = fromFen(fen);
    expect(status(pos)).toBe('playing');
    expect(lans(pos)).toEqual(['!P']);
    expect(lans(play(pos, '!P'))).toEqual(['--']);
  });
});

describe('rules edge cases: pawn ranks, the Paladin and the draw count', () => {
  it('T17 an Ogre does not push a pawn onto rank 1 or rank 8', () => {
    plain();
    expect(has(fromFen('k7/4P3/4O3/8/8/8/8/K7 w - - 0 1'), 'Oe6>e7-e8')).toBe(false);
    expect(has(fromFen('k7/8/8/8/8/4O3/4p3/K7 w - - 0 1'), 'Oe3>e2-e1')).toBe(false);
    expect(has(fromFen('k7/8/8/8/8/4O3/4P3/K7 w - - 0 1'), 'Oe3>e2-e1')).toBe(false);
    expect(has(fromFen('k7/4p3/4O3/8/8/8/8/K7 w - - 0 1'), 'Oe6>e7-e8')).toBe(false);
  });

  it('T18 a Maester swap does not put a pawn on rank 1 or rank 8', () => {
    plain();
    expect(from(startPosition('RNBMKBNR'), 'Md1').filter(l => l.includes('2'))).toEqual([]);
    expect(has(fromFen('k2M4/3P4/8/8/8/8/8/K7 w - - 0 1'), 'Md8<>d7')).toBe(false);
  });

  it('T19 a Paladin capture of a piece is offered once, also with Burn, Fire Starter or Control', () => {
    official([null, null], [['Burn'], []]);
    expect(lans(fromFen('4k3/8/8/3n4/8/8/L7/4K3 w - - 0 1')).filter(l => l.includes('xd5'))).toEqual(['La2xd5']);
    official([null, null], [['FireStarter'], []]);
    expect(lans(fromFen('3rk3/8/8/8/8/8/8/3LK3 w - - 0 1')).filter(l => l.includes('xd8'))).toEqual(['Ld1xd8']);
    official([null, null], [['Control'], []]);
    expect(lans(fromFen('4k3/1n6/8/8/8/8/8/RL2K3 w - - 0 1')).filter(l => l.includes('xb7'))).toEqual(['Lb1xb7']);
    // A capture that only the card gives: the Paladin leaves the board after it, also after a Beast chain.
    expect(toFen(play(fromFen('4k3/8/8/8/8/2n5/8/NL2K3 w - - 0 1'), 'Lb1xc3!O')).split(' ')[0]).toBe('4k3/8/8/8/8/8/8/N3K3');
    expect(toFen(play(fromFen('4k3/8/8/8/8/8/2nn4/SL2K3 w - - 0 1'), 'Lb1xc2xd2!O')).split(' ')[0]).toBe('4k3/8/8/8/8/8/8/S3K3');
  });

  it('T20 a free action does not end the game by the 100-action count before the move of the turn', () => {
    official([null, null], [['Freeze'], ['Freeze']]);
    const pos = fromFen('1n2k3/8/8/8/8/8/8/R3K3 w - - 99 60');
    expect(status(play(pos, '!F:b8'))).toBe('playing');
    const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null], hands: [['Freeze'], ['Freeze']] });
    official([null, null], [['Freeze'], ['Freeze']]);
    game.load(pos);
    game.play(game.legal.find(m => m.power === 'freeze')!);
    expect(game.status).toBe('playing');
  });
});

describe('rules edge cases: a card move the piece already has', () => {
  it('T21 Strike offers no move that a Queen or a Paladin makes without the card', () => {
    official([null, null], [['Strike'], []]);
    for (const fen of ['4k3/8/8/8/3Q4/8/8/4K3 w - - 0 1', '4k3/8/8/8/3L4/8/8/4K3 w - - 0 1', '4k3/8/1n6/8/3Q4/8/5L2/4K3 w - - 0 1']) {
      const pos = fromFen(fen), all = lans(pos);
      expect(marked(pos, '!').filter(l => all.includes(l.slice(0, -1)))).toEqual([]);
    }
    expect(marked(fromFen('4k3/8/8/8/3Q4/8/8/4K3 w - - 0 1'), '!')).toEqual([]);
    // The filter is per piece and per square: a Knight still gets its queen lines.
    expect(from(fromFen('4k3/8/8/8/3N4/8/8/4K3 w - - 0 1'), 'Nd4').filter(l => l.endsWith('!'))).toContain('Nd4-d8!');
  });
});
