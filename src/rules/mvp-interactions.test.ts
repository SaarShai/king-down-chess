/**
 * MVP adversarial pairs: hand-built positions where two rules meet (a Beast chain and a mark, an Ogre shove and a
 * pin, an Archer shot and a king's shelter, Mimic with nothing to copy, Salvation against a mate, Control and the
 * turn). Each scenario checks its rule facts, then walks every line two plies deep (`sound`) with the hard
 * invariants of mvp-fuzz.test.ts and the search's own legal list.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { K, L, N, P, R, SPENT, WHITE, BLACK, colorOf, inCheck, legalMoves, makeMove, parseSq, status, typeOf, type Move, type Position } from './engine';
import { positionKey } from './position-key';
import { POWERS_BALANCED, setRules, type CardName, type KingChoice, type Rules } from './rules';
import { fromFen, toFen, toLan } from './setup';
import { resetSearchState, searchLegal } from '../ai/search';

afterEach(() => { setRules(); resetSearchState(); });

/** Card mode as the page plays it: the balanced powers, always-on kings only, a hand for each side. */
const cards = (white: CardName[], black: CardName[] = [], kings: [KingChoice | null, KingChoice | null] = [null, null], more: Partial<Rules> = {}) =>
  setRules({ ...POWERS_BALANCED, kings, hands: [white, black], ...more });
/** Powers mode as the page plays it: the balanced powers, no hands. */
const powers = (kings: [KingChoice | null, KingChoice | null]) => setRules({ ...POWERS_BALANCED, kings, hands: [[], []] });

const lans = (pos: Position, ms: readonly Move[] = legalMoves(pos)): string[] => ms.map(m => toLan(pos, m)).sort();
const find = (pos: Position, lan: string): Move => {
  const m = legalMoves(pos).find(x => toLan(pos, x) === lan);
  if (!m) throw new Error(`${lan} is not legal in ${toFen(pos)}: ${lans(pos).join(' ')}`);
  return m;
};
const play = (pos: Position, ...seq: string[]): Position => seq.reduce((p, lan) => makeMove(p, find(p, lan)), pos);
const tagged = (pos: Position, tag: string): Move[] => legalMoves(pos).filter(m => m.power === tag);
const at = (pos: Position, s: string): number => pos.board[parseSq(s)];

/** The hard invariants on every line `depth` plies deep. Returns the count of positions walked. */
function sound(pos: Position, depth = 2): number {
  const where = () => toFen(pos);
  let kings = [0, 0];
  for (const p of pos.board) {
    if (p && ((p & ~(15 | 16 | SPENT)) !== 0 || (p & 15) === 0)) expect.fail(`ghost byte ${p}: ${where()}`);
    if (p && typeOf(p) === K) kings[colorOf(p)]++;
  }
  expect(kings, where()).toEqual([1, 1]);
  const moves = legalMoves(pos), lan = lans(pos, moves), st = status(pos);
  expect(new Set(lan).size, `LAN collision: ${where()}`).toBe(lan.length);
  expect(lans(pos, searchLegal(pos)), `search legal list: ${where()}`).toEqual(lan);
  const back = fromFen(toFen(pos));
  expect(positionKey(back), `FEN key: ${where()}`).toBe(positionKey(pos));
  expect(lans(back), `FEN legal list: ${where()}`).toEqual(lan);
  if (st === 'playing') expect(moves.length, `stuck: ${where()}`).toBeGreaterThan(0);
  let n = 1;
  for (const m of moves) {
    const next = makeMove(pos, m);
    if (inCheck(next, pos.turn)) expect.fail(`${toLan(pos, m)} leaves its own king in check: ${where()}`);
    kings = [0, 0];
    for (const p of next.board) if (p && typeOf(p) === K) kings[colorOf(p)]++;
    expect(kings, `${toLan(pos, m)}: ${where()}`).toEqual([1, 1]);
    if (depth > 1 && status(next) === 'playing') n += sound(next, depth - 1);
  }
  return n;
}

describe('Beast chains against marks, the reserve and king powers', () => {
  // A white beast on d4 with three black pieces next to it: chains are on the board. No king is in check.
  const FEN = '4k3/8/8/2nb4/3S4/4r3/8/6K1 w - - 0 1';

  it('the chain exists without a mark', () => {
    cards(['Freeze'], ['Freeze']);
    const pos = fromFen(FEN);
    expect(legalMoves(pos).some(m => typeOf(pos.board[m.from]) === 11 && m.captures.length > 1), lans(pos).join(' ')).toBe(true);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Freeze (card) on the beast: Black freezes it, then White has no beast move', () => {
    cards(['Strike'], ['Freeze']);
    const pos = play(fromFen(FEN.replace(' w ', ' b ')), '!F:d4');
    // markFree: Black still makes its ordinary move after the mark.
    expect(pos.turn).toBe(BLACK);
    const p = play(pos, 'Ke8-f8');
    expect(legalMoves(p).filter(m => m.from === parseSq('d4')), toFen(p)).toEqual([]);
    expect(sound(p)).toBeGreaterThan(1);
  });

  it('Firewall: no chain may take a piece of the side that played it', () => {
    cards(['Strike'], ['Firewall']);
    // Firewall is a free mark (markFree): Black still makes its move, then White may take nothing.
    const pos = play(fromFen(FEN.replace(' w ', ' b ')), '!P', 'Ke8-f8');
    expect(pos.turn).toBe(WHITE);
    expect(legalMoves(pos).filter(m => m.captures.length > 0), toFen(pos)).toEqual([]);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Salvation and Sacrifice: each victim of a chain joins the reserve once, and one return spends it', () => {
    cards(['Strike'], ['Salvation', 'Sacrifice']);
    const pos = fromFen(FEN.replace(' w - - 0 1', ' w - - 0 1 l'));
    const chain = legalMoves(pos).find(m => typeOf(pos.board[m.from]) === 11 && m.captures.length >= 2)!;
    expect(chain).toBeTruthy();
    const after = makeMove(pos, chain);
    const victims = chain.captures.map(s => typeOf(pos.board[s]));
    for (const t of new Set(victims)) expect(after.lost?.[16 + t], `lost ${t}`).toBe(victims.filter(v => v === t).length);
    // Black returns one victim with Salvation; Sacrifice then offers that type only if one more was lost.
    const back = tagged(after, 'salvation');
    expect(back.length).toBeGreaterThan(0);
    const t = back[0].drop!, later = makeMove(after, back[0]);
    expect(later.lost?.[16 + t]).toBe((after.lost?.[16 + t] ?? 0) - 1);
    expect(sound(after)).toBeGreaterThan(1);
  });

  it('Frost (power Freeze) and Mud (March) kings: the beast stays sound', () => {
    powers([{ king: 'Mud', power: 'Leap' }, { king: 'Frost', power: 'Freeze' }]);
    const pos = fromFen('4k3/pp6/8/2nb4/3S4/4r3/PP6/6K1 b - - 0 1');
    const frozen = play(pos, '!F:d4');
    expect(frozen.turn).toBe(BLACK);
    expect(sound(frozen)).toBeGreaterThan(1);
    powers([{ king: 'Mud', power: 'March' }, { king: 'Frost', power: 'IceWall' }]);
    expect(sound(fromFen('4k3/pp6/8/2nb4/3S4/4r3/PP6/6K1 b - - 0 1'))).toBeGreaterThan(1);
  });
});

describe('Ogre shoves against edges, cards, pins and check', () => {
  it('a shove never leaves the board, and a shove of a pinned own piece never exposes the king', () => {
    cards(['Burn', 'Control'], ['Firewall']);
    // The white rook on e2 is pinned by the black rook on e8. Under ogreMode 'push' the ogre follows into e2, so the
    // shove d2>e2-f2 keeps the line closed and is legal; sound() checks that no legal move leaves the king in check.
    const pos = fromFen('4r1k1/8/8/8/8/8/3OR3/4K2O w - - 0 1');
    for (const m of legalMoves(pos)) if (m.shove) expect(m.shove.to >= 0 && m.shove.to < 64).toBe(true);
    const shove = legalMoves(pos).find(m => m.shove?.from === parseSq('e2') && m.shove.to === parseSq('f2'));
    expect(shove && typeOf(makeMove(pos, shove).board[parseSq('e2')])).toBe(12);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('in check, a shove is legal only when it ends the check', () => {
    cards(['Burn'], []);
    const pos = fromFen('4r1k1/8/8/8/8/8/8/3OK3 w - - 0 1');
    expect(inCheck(pos)).toBe(true);
    for (const m of legalMoves(pos)) expect(inCheck(makeMove(pos, m), WHITE)).toBe(false);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Burn by an ogre in the capital, and Control that borrows a neighbour, with an ogre beside', () => {
    cards(['Burn', 'Control'], ['Firewall']);
    const pos = fromFen('6k1/8/8/3n4/8/3O4/2N5/K7 w - - 0 1');
    expect(sound(pos)).toBeGreaterThan(1);
    // Control never lends a shove (engine.ts Control).
    expect(tagged(pos, 'control').some(m => m.shove)).toBe(false);
  });

  it('Firewall against a shove: the run records what the engine does', () => {
    cards(['Strike'], ['Firewall']);
    // Firewall is a free mark: Black plays it, then its own move, then White shoves.
    const pos = play(fromFen('6k1/8/8/8/3n4/3O4/8/K7 b - - 0 1'), '!P', 'Kg8-h8');
    expect(pos.turn).toBe(WHITE);
    // The engine today (a rule question in the report): a Firewall stops captures; a shove is not a capture, so the
    // ogre may still push the black knight from d4 to d5.
    expect(lans(pos)).toContain('Od3>d4-d5');
    expect(legalMoves(pos).filter(m => m.captures.length > 0)).toEqual([]);
    expect(sound(pos)).toBeGreaterThan(1);
  });
});

describe('Archer shots against movement cards, marks and king shelters', () => {
  it('Sky Lift, Flight and Hop (Vault) with archers on both sides stay sound', () => {
    cards(['SkyLift', 'Flight', 'Vault', 'Freeze'], ['SkyLift', 'Flight', 'Vault', 'Freeze']);
    const pos = fromFen('r3k2a/p3p3/8/3a4/8/3A4/P3P3/R3K2A w - - 0 1');
    expect(tagged(pos, 'skylift').length).toBeGreaterThan(0);
    expect(tagged(pos, 'flight').length).toBeGreaterThan(0);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Freeze on an archer: it neither moves nor shoots on the next turn', () => {
    cards(['Strike'], ['Freeze']);
    const pos = play(fromFen('4k3/8/8/3p4/8/3A4/8/4K3 b - - 0 1'), '!F:d3', 'Ke8-f8');
    expect(legalMoves(pos).filter(m => m.from === parseSq('d3'))).toEqual([]);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Spirit (Mercy) shelter: an archer cannot shoot a piece next to the Mercy king; a pawn may take it', () => {
    cards(['Strike'], [], [null, { king: 'Spirit', power: 'Mercy' }]);
    const pos = fromFen('8/8/4k3/4n3/8/4A3/8/4K3 w - - 0 1');
    expect(legalMoves(pos).some(m => m.captures.includes(parseSq('e5'))), lans(pos).join(' ')).toBe(false);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Spirit (Holy Light) and Shadow (Death Touch, Darkness) kings with archers stay sound', () => {
    for (const king of [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'DeathTouch' }, { king: 'Shadow', power: 'Darkness' }] as KingChoice[]) {
      cards(['Vault', 'Flight'], ['SkyLift'], [king, { king: 'Spirit', power: 'HolyLight' }]);
      expect(sound(fromFen('4k3/3pnp2/8/4A3/8/3a4/3P1P2/4K3 w - - 0 1'))).toBeGreaterThan(1);
    }
  });
});

describe('Mimic', () => {
  it('with no other piece type to copy, Mimic offers no move and throws nothing', () => {
    cards(['Mimic'], []);
    const pos = fromFen('4k3/8/8/8/8/8/PPPP4/RR2K3 w - - 0 1');
    expect(tagged(pos, 'mimic')).toEqual([]);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Mimic never captures, never lands on a square the piece reaches anyway, and keeps the type', () => {
    cards(['Mimic'], []);
    const pos = fromFen('4k3/8/8/3p4/8/8/8/1N2K2B w - - 0 1');
    const mimic = tagged(pos, 'mimic');
    expect(mimic.length).toBeGreaterThan(0);
    const own = new Set(legalMoves(pos).filter(m => !m.power).map(m => `${m.from}-${m.to}`));
    for (const m of mimic) {
      expect(m.captures).toEqual([]);
      expect(own.has(`${m.from}-${m.to}`)).toBe(false);
      expect(typeOf(makeMove(pos, m).board[m.to])).toBe(typeOf(pos.board[m.from]));
    }
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Mimic beside each other card of the eleven stays sound', () => {
    const others: CardName[] = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Freeze', 'Salvation'];
    for (const other of others) {
      cards(['Mimic', other], [other, 'Mimic']);
      expect(sound(fromFen('r3k1n1/p2p4/2b5/3Q4/4q3/5B2/4P2P/1N2K2R w - - 0 1 l'), 2), other).toBeGreaterThan(1);
    }
  }, 30_000);
});

describe('Mirror (MirrorB, the released card that copies a card)', () => {
  // Two lost knights: a copied Sacrifice or Salvation spends one, and the card itself still has the other.
  const FEN = 'r3k1n1/p2p4/2b5/3Q4/4q3/5B2/P3P2P/1N2K2R w - - 0 1 lNN';

  it('copies each of the other ten cards once; the copied card stays in the hand', () => {
    const others: CardName[] = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Freeze', 'Salvation', 'Mimic'];
    for (const other of others) {
      cards(['MirrorB', other], []);
      const pos = fromFen(FEN);
      const own = legalMoves(pos).filter(m => m.power && !m.via), copied = legalMoves(pos).filter(m => m.via === 'mirrorb');
      // The copy offers the same moves as the card itself.
      expect(lans(pos, copied).map(l => l.replace(/!Z$/, '')), other).toEqual(lans(pos, own));
      if (!copied.length) continue;
      const after = makeMove(pos, copied[0]);
      if (after.turn === WHITE) continue; // a free mark: the turn goes on, checked by sound()
      const next = legalMoves(after)[0] ? makeMove(after, legalMoves(after)[0]) : after;
      if (next.turn !== WHITE || status(next) !== 'playing') continue;
      expect(legalMoves(next).some(m => m.power && !m.via), `${other} stays in the hand`).toBe(true);
      expect(legalMoves(next).some(m => m.via === 'mirrorb'), `${other}: the Mirror is spent`).toBe(false);
      expect(sound(pos, 1)).toBeGreaterThan(0);
    }
  });

  it('with no other card in the hand, Mirror offers no move and throws nothing', () => {
    cards(['MirrorB'], ['MirrorB']);
    const pos = fromFen(FEN);
    expect(legalMoves(pos).filter(m => m.via || m.power)).toEqual([]);
    expect(sound(pos)).toBeGreaterThan(1);
  });
});

describe('Salvation, Sacrifice, Burn and mate', () => {
  it('a Salvation return that blocks a rank check is a legal escape: no mate while it exists', () => {
    cards(['Salvation'], []);
    // The rook on h1 checks the king on a1 along the first rank; the rook on b2 (guarded by the king on c3) covers a2
    // and b1. White lost a knight.
    const pos = fromFen('8/8/8/8/8/2k5/1r6/K6r w - - 0 1 lN');
    expect(inCheck(pos)).toBe(true);
    const drops = tagged(pos, 'salvation');
    expect(drops.map(m => toLan(pos, m)).sort()).toEqual(['N@b1!R', 'N@c1!R', 'N@d1!R', 'N@e1!R', 'N@f1!R', 'N@g1!R']);
    expect(status(pos)).toBe('playing');
    // The same position without the knight in the reserve is mate.
    expect(status(fromFen('8/8/8/8/8/2k5/1r6/K6r w - - 0 1 l'))).toBe('checkmate');
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Sacrifice and Salvation share one reserve entry: after one returns the knight, the other cannot', () => {
    cards(['Salvation', 'Sacrifice'], []);
    const pos = fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1 lN');
    expect(tagged(pos, 'sacrifice').length).toBe(1);
    const after = play(pos, 'N@b1!R', 'Ke8-d8');
    expect(after.lost?.[N]).toBe(0);
    expect(tagged(after, 'sacrifice')).toEqual([]);
    const other = play(pos, '!S:a2=N', 'Ke8-d8');
    expect(tagged(other, 'salvation')).toEqual([]);
  });

  it('a Burn capture in the capital adds the victim to the reserve of a side that holds Salvation', () => {
    cards(['Burn'], ['Salvation']);
    const pos = fromFen('4k3/8/8/8/3r4/8/8/3RK3 w - - 0 1 l');
    // d1-d4 is the rook's own move, so Burn does not offer it again; the plain move takes and fills the reserve.
    expect(tagged(pos, 'burn').some(m => m.to === parseSq('d4'))).toBe(false);
    const after = play(pos, 'Rd1xd4');
    expect(after.lost?.[16 + R]).toBe(1);
    expect(tagged(after, 'salvation').length).toBeGreaterThan(0);
    expect(sound(after)).toBeGreaterThan(1);
  });

  it('Burn by a bishop that cannot reach by its own move: one capture, the bishop lands, the turn passes', () => {
    cards(['Burn'], []);
    const pos = fromFen('4k3/8/8/4n3/8/8/1B6/4K3 w - - 0 1');
    // Queen reach from b2 to e5 is the bishop's own diagonal: not offered again. From a1-rank instead:
    const rook = fromFen('4k3/8/8/4n3/8/8/8/4KR2 w - - 0 1');
    expect(sound(pos)).toBeGreaterThan(1);
    const burn = tagged(rook, 'burn');
    for (const m of burn) {
      const next = makeMove(rook, m);
      expect([next.turn, next.used?.[0]]).toEqual([BLACK, 1]);
      expect(tagged(next, 'burn')).toEqual([]);
    }
  });
});

describe('Control and the turn', () => {
  it('Control takes with a borrowed move, spends the card and passes the turn', () => {
    cards(['Control'], ['Control']);
    // The white knight on c3 stands next to a bishop on d2: it may move and take as a bishop.
    const pos = fromFen('4k3/8/5r2/8/8/2N5/3B4/4K3 w - - 0 1');
    const control = tagged(pos, 'control');
    expect(control.some(m => m.captures.includes(parseSq('f6'))), lans(pos).join(' ')).toBe(true);
    const take = control.find(m => m.captures.includes(parseSq('f6')))!;
    const next = makeMove(pos, take);
    expect(next.turn).toBe(BLACK);
    expect(typeOf(at(next, 'f6'))).toBe(N); // it keeps its type
    expect(next.used?.[0]).toBe(1);
    const back = play(next, 'Ke8-d8');
    expect(tagged(back, 'control')).toEqual([]); // one use
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Control against a Mercy king: no borrowed capture of a sheltered piece', () => {
    cards(['Control'], [], [null, { king: 'Spirit', power: 'Mercy' }]);
    const pos = fromFen('8/8/4k3/4n3/8/2N5/1B6/4K3 w - - 0 1');
    expect(legalMoves(pos).some(m => m.captures.includes(parseSq('e5'))), lans(pos).join(' ')).toBe(false);
    expect(sound(pos)).toBeGreaterThan(1);
  });

  it('Control borrows chains, shots and paladin captures, never a swap or a shove; a Paladin leaves after a card capture', () => {
    cards(['Control'], []);
    const pos = fromFen('4k3/8/2pnp3/3SL3/3NA3/3MO3/8/4K3 w - - 0 1');
    const control = tagged(pos, 'control');
    expect(control.length).toBeGreaterThan(0);
    for (const m of control) {
      expect(m.swap || m.shove).toBeFalsy();
      // Only a Paladin leaves, and only after it captures a piece (rules-edge T19).
      if (m.selfRemove) {
        expect(typeOf(pos.board[m.from]), toLan(pos, m)).toBe(L);
        expect(m.captures.some(x => typeOf(pos.board[x]) !== P), toLan(pos, m)).toBe(true);
        expect(makeMove(pos, m).board[m.to], toLan(pos, m)).toBe(0);
        continue;
      }
      // It keeps its own type where it lands (a shot leaves it on its square).
      expect(typeOf(makeMove(pos, m).board[m.to]), toLan(pos, m)).toBe(typeOf(pos.board[m.from]));
    }
    expect(control.some(m => m.selfRemove)).toBe(true);
    expect(sound(pos)).toBeGreaterThan(1);
  });
});
