import { afterEach, describe, expect, it } from 'vitest';
import { K, P, genPiece, inCheck, legalMoves, parseSq, piece, type Move } from '../rules/engine';
import { searchLegal } from '../ai/search';
import { PIECES, POWERS_LIST } from '../rules/registry';
import { POWERS_BALANCED, setRules, type KingChoice, type Rules } from '../rules/rules';
import { fromFen } from '../rules/setup';

afterEach(() => setRules());

describe('king power movement', () => {
  it('adds no new links from a king power rule to another piece', () => {
    const existing = [
      'Darkness:pawn:darknessKeep', 'Darkness:pawn:darknessMoves', 'Darkness:pawn:darknessPawnArmor',
      'Darkness:pawn:darknessStepDiag', 'Darkness:pawn:darknessTakeAhead', 'HolyLight:knight:holyLightKnights',
      'HolyLight:pawn:holyLightAura', 'Leap:bishop:leapUses', 'Leap:queen:leapUses', 'Leap:rook:leapUses',
      'March:pawn:marchUses', 'March:pawn:marchStep',
    ];
    const powerKeys = POWERS_LIST.flatMap(power => PIECES.filter(p => p.type !== K).flatMap(p =>
      p.ruleKeys.filter(key => power.ruleKeys.includes(key)).map(key => `${power.id}:${p.id}:${key}`)));
    expect(powerKeys.filter(key => !existing.includes(key))).toEqual([]);
  });

  it.each(POWERS_LIST)('$id adds no new ordinary movement for non-kings', ({ king, id: power }) => {
    const moves = (board: Uint8Array, from: number) => {
      const out: Move[] = [];
      genPiece(board, from, 'all', out);
      return out.map(move => JSON.stringify(move)).sort();
    };
    for (const side of [0, 1] as const) {
      const kings: Rules['kings'] = side === 0 ? [{ king, power }, null] : [null, { king, power }];
      for (const { type, name } of PIECES) {
        if (type === K || type === null) continue;
        const from = parseSq(side === 0 ? 'd4' : 'd5');
        const board = new Uint8Array(64);
        board[from] = piece(type, side);
        setRules(POWERS_BALANCED);
        const ordinary = moves(board, from);
        setRules({ ...POWERS_BALANCED, kings });
        if (type === P && power === 'March') {
          const forward = side === 0 ? 8 : -8;
          expect(moves(board, from)).toEqual([...ordinary, JSON.stringify({ from, to: from + 2 * forward, captures: [] })].sort());
        } else if (type === P && power === 'Darkness') {
          const forward = side === 0 ? 8 : -8;
          const diagonals = [-1, 1].map(file => JSON.stringify({ from, to: from + forward + file, captures: [] }));
          expect(moves(board, from)).toEqual([...ordinary, ...diagonals].sort());
        } else {
          expect(moves(board, from), name).toEqual(ordinary);
        }
      }
    }
  });
});

describe('marks while in check', () => {
  const marks = [['Firewall', 'firewall'], ['Freeze', 'freeze'], ['IceWall', 'ward']] as const;
  const positions = [
    ['white', '7k/4r3/8/8/8/8/P7/4K3 w - - 0 5', '7k/3r4/8/8/8/8/P7/4K3 w - - 0 5'],
    ['black', '4k3/p7/8/8/8/8/4R3/7K b - - 0 5', '4k3/p7/8/8/8/8/3R4/7K b - - 0 5'],
  ] as const;
  describe.each(positions)('%s king', (side, checked, safe) => {
    it.each(marks)('%s cannot be played in check', (card, tag) => {
      const hand: Rules['hands'] = side === 'white' ? [[card], []] : [[], [card]];
      const patches: Partial<Rules>[] = [{ hands: hand }];
      if (card !== 'Firewall') {
        const frost: KingChoice = { king: 'Frost', power: card };
        patches.push({ kings: side === 'white' ? [frost, null] : [null, frost] });
      }
      for (const patch of patches) {
        setRules({ ...POWERS_BALANCED, ...patch });
        const inDanger = fromFen(checked);
        const outOfDanger = fromFen(safe);
        expect(inCheck(inDanger)).toBe(true);
        expect(inCheck(outOfDanger)).toBe(false);
        for (const moves of [legalMoves, searchLegal]) {
          const escapes = moves(inDanger);
          expect(escapes.length).toBeGreaterThan(0);
          expect(escapes.some(move => move.power === tag)).toBe(false);
          expect(moves(outOfDanger).some(move => move.power === tag)).toBe(true);
        }
      }
    });
  });
});
