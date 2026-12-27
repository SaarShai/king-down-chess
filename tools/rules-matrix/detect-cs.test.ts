/**
 * The gate of the card and status detectors and their fixtures (SPEC 3.3; scout/cards-a.md,
 * cards-b.md, statuses.md part 1).
 */
import { matrixCards } from './factors';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CardName, Rules } from '../../src/rules/rules';
import { loadEngine } from './bundle';
import { cardDetectors, playedCard } from './detect-cards';
import { CONSTANT, DERIVED, STATUS_IDS, statusDetectors } from './detect-status';
import { CARD_SHAPES, cardFixtures, playFixture, productCards, resolveStep, shapeFixture, shapeRules, shapeStart, type Fixture, type Step } from './fixtures-cards';
import { putBases, putStatus, statusFixtures } from './fixtures-status';
import { runInvariants } from './invariants';
import { canon, type Api, type Detector, type Move, type Ply, type Position } from './types';

let api: Api;
let cards: Detector[];
let statuses: Detector[];

beforeAll(async () => {
  ({ api } = await loadEngine());
  cards = cardDetectors(api);
  statuses = statusDetectors();
}, 30_000);

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;
const ctxOf = (patch: Partial<Rules>, p: Ply) => ({ mover: p.before.turn, rules: api.RULES, patch });

/** Run `body` under `rules`, then reset the rules. */
function under<X>(rules: Partial<Rules>, body: () => X): X {
  api.setRules(clone(rules));
  try { return body(); } finally { api.setRules(); }
}

/** The invariant failures of every ply of a fixture at the full level, as "ply id: message". */
function invariantFailures(f: Fixture, plies: Ply[]): string[] {
  return under(f.rules, () => {
    const out: string[] = [];
    let heldBefore = 0, blackTurnsDone = 0;
    for (const p of plies) {
      for (const x of runInvariants(api, p, { patch: f.rules, legalAfter: api.legalMoves(p.after), heldBefore, blackTurnsDone }, { level: 'full' })) out.push(`${p.index} ${x.id}: ${x.message}`);
      if (p.after.turn === p.before.turn) heldBefore++; else heldBefore = 0;
      if (p.before.turn === 1 && p.after.turn !== 1) blackTurnsDone++;
    }
    return out;
  });
}

const firedCards = (f: Fixture, p: Ply): string[] => under(f.rules, () => cards.filter(d => d.direct(api, p, ctxOf(f.rules, p))).map(d => d.item.id));

describe('card detectors and fixtures', () => {
  it('has one detector and two fixtures (White, Black) per card', () => {
    expect(cards.map(d => d.item.id)).toEqual(matrixCards(api).map(c => c.id));
    expect(CARD_SHAPES.map(s => s.card)).toEqual(matrixCards(api).map(c => c.id));
    const fx = cardFixtures(api);
    for (const c of matrixCards(api)) expect(fx.filter(f => f.item.id === c.id)).toHaveLength(2);
  }, 20_000);

  it('reproduces the scout FEN of each constructor', () => {
    for (const s of CARD_SHAPES) if (s.scoutFen) expect(shapeFixture(api, s, 0).fen, s.card).toBe(s.scoutFen);
  });

  it('fires exactly its own card detector on the play ply and passes every invariant on every ply', () => {
    for (const f of cardFixtures(api)) {
      const { plies } = playFixture(api, f);
      expect(firedCards(f, plies[f.fire]), f.id).toEqual([f.item.id]);
      for (const p of plies) if (p.index !== f.fire) expect(firedCards(f, p).filter(x => x === f.item.id), `${f.id} ply ${p.index}`).toEqual([]);
      const fails = invariantFailures(f, plies);
      if (f.finding) expect(fails.length, `${f.id} shows ${f.finding}`).toBeGreaterThan(0);
      else expect(fails, f.id).toEqual([]);
      expect(f.labKeys.length === 0 || f.item.id === 'Growth' || f.item.id === 'GrowthB', `${f.id} lab keys ${f.labKeys}`).toBe(true);
    }
  }, 60_000);

  it('offers no move of the card once off() takes it out of the hand, and the off state stays consistent', () => {
    for (const f of cardFixtures(api)) {
      const { plies } = playFixture(api, f);
      const p = plies[f.fire], det = cards.find(d => d.item.id === f.item.id)!;
      const off = under(f.rules, () => det.off!(api, f.rules, p.before));
      expect(off, f.id).not.toBeNull();
      expect(canon(off!.rules), `${f.id}: the hand path changes the rules`).not.toBe(canon(f.rules));
      under(off!.rules, () => {
        const legal = api.legalMoves(off!.pos);
        expect(legal.filter(m => playedCard(api, m) === f.item.id).map(m => api.toLan(off!.pos, m)), f.id).toEqual([]);
        if (!legal.length) return;
        const q: Ply = { index: 0, before: off!.pos, move: legal[0], after: api.makeMove(off!.pos, legal[0]), legalBefore: legal };
        expect(runInvariants(api, q, { patch: off!.rules, legalAfter: api.legalMoves(q.after) }, { level: 'full' }).map(x => `${x.id}: ${x.message}`), `${f.id} off state`).toEqual([]);
      });
    }
  }, 60_000);

  it('places every allowed type for a role, except the misses the shape names', () => {
    const at = (n: string) => (n.charCodeAt(1) - 49) * 8 + n.charCodeAt(0) - 97;
    for (const s of CARD_SHAPES) {
      if (!s.tag || s.first === 'enemy') continue;
      for (const role of ['mover', 'target'] as const) {
        const spec = s[role], name = role === 'mover' ? s.moverSq : s.targetSq;
        if (!spec || !name) continue;
        const q = at(name), { rules } = shapeRules(api, s, 0);
        // Vault leaves its jumped piece in place: the target role fires on any Vault move of the mover.
        const touches = (m: Move) => (s.card === 'Vault' && role === 'target' ? m.from === at(s.moverSq!) : m.from === q || m.to === q || m.captures.includes(q) || (m.pushes ?? []).some(x => x.from === q));
        const misses = [...spec.types].filter(t => under(rules, () => !api.legalMoves(shapeStart(api, s, 0, { [role]: t })).some(m => m.power === s.tag && touches(m)))).join('');
        expect(misses, `${s.card} ${role}`).toBe(s.misses?.[role] ?? '');
      }
    }
  }, 20_000);

  it('returns null from off() once every copy is played and no effect stands', () => {
    const f = shapeFixture(api, CARD_SHAPES.find(s => s.card === 'Strike')!, 0);
    const { plies } = playFixture(api, f);
    const det = cards.find(d => d.item.id === 'Strike')!;
    expect(under(f.rules, () => det.off!(api, f.rules, plies[0].after))).toBeNull();
  });

  it('clears the standing effect on the bite ply, keeps the rules, and changes the legal set', () => {
    for (const f of cardFixtures(api).filter(x => x.bite !== undefined)) {
      const { plies } = playFixture(api, f);
      const pos = plies[f.bite!].before, det = cards.find(d => d.item.id === f.item.id)!;
      under(f.rules, () => {
        const off = det.off!(api, f.rules, pos)!;
        expect(off, f.id).not.toBeNull();
        expect(canon(off.rules), f.id).toBe(canon(f.rules));
        expect(canon(api.legalMoves(off.pos)), f.id).not.toBe(canon(api.legalMoves(pos)));
      });
    }
  }, 30_000);

  it('restores exactly the moves a Freeze, Ice Wall or Firewall mark removes', () => {
    const removedBy: Record<string, (m: Move, sq: number) => boolean> = {
      Freeze: (m, sq) => m.from === sq || (m.swap === true && m.to === sq && m.power !== 'firewallb') || m.shove?.from === sq || m.castle?.from === sq,
      IceWall: (m, sq) => m.captures.includes(sq),
      Firewall: m => m.captures.length > 0,
    };
    for (const f of cardFixtures(api).filter(x => x.item.id in removedBy)) {
      const { plies } = playFixture(api, f);
      const pos = plies[f.bite!].before, det = cards.find(d => d.item.id === f.item.id)!;
      under(f.rules, () => {
        const marker = (pos.turn ^ 1) as 0 | 1, sq = pos.marks![marker]!.sq;
        const off = det.off!(api, f.rules, pos)!;
        expect(off.pos.marks?.[marker], f.id).toBeUndefined();
        const live = api.legalMoves(pos).map(m => canon(m)), freed = api.legalMoves(off.pos);
        const added = live.filter(m => !freed.some(x => canon(x) === m));
        const removed = freed.filter(m => !live.includes(canon(m)));
        expect(added, `${f.id}: the mark adds no move`).toEqual([]);
        expect(removed.length, f.id).toBeGreaterThan(0);
        expect(removed.map(m => canon(m)), f.id).toEqual(freed.filter(m => removedBy[f.item.id](m, sq)).map(m => canon(m)));
      });
    }
  }, 30_000);
});

describe('card look-alikes', () => {
  interface Case { name: string; hands: CardName[]; lab?: Partial<Rules>; fen: string; moves: [Step, CardName | null][] }
  const CASES: Case[] = [
    { name: 'SkyLift and MorphS share a swap shape; a maester swap is neither', hands: ['SkyLift', 'MorphS', 'FirewallB'], fen: '4k3/8/8/8/8/8/8/MN2K3 w - - 0 1',
      moves: [[{ lan: '!K:a1<>b1' }, 'SkyLift'], [{ lan: '!IS:a1<>b1' }, 'MorphS'], [{ lan: 'Ma1<>b1', power: null }, null]] },
    { name: 'FirewallB swaps with an enemy; a maester swap with an own piece is not it', hands: ['FirewallB'], fen: '4k3/8/8/8/8/8/n7/MN2K3 w - - 0 1',
      moves: [[{ lan: '!E:a1<>a2' }, 'FirewallB'], [{ lan: 'Ma1<>b1', power: null }, null]] },
    { name: 'a guard drop is not Salvation, Spawn or Rally (Rally copies no guard drop)', hands: ['Salvation', 'Spawn', 'Rally'], lab: { guardReserve: 'rank1' }, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 lN/g1.0',
      moves: [[{ lan: 'G@b1', power: null }, null], [{ lan: 'N@b1!R' }, 'Salvation'], [{ lan: 'P@b2!S' }, 'Spawn']] },
    { name: 'Spawn, SpawnK, Spawn2 and SpawnK2 drop pawns apart', hands: ['Spawn', 'SpawnK', 'Spawn2', 'SpawnK2'], fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1',
      moves: [[{ lan: 'P@d2!S' }, 'Spawn'], [{ lan: 'P@d2!SK' }, 'SpawnK'], [{ lan: 'P@d2,e2!S2' }, 'Spawn2'], [{ lan: 'P@d2,e2!SK2' }, 'SpawnK2']] },
    { name: 'a pawn promotion is not Sacrifice, Morph or MorphP', hands: ['Sacrifice', 'MorphP', 'Morph'], fen: '4k3/P7/8/8/8/8/1P6/R3K3 w - - 0 1 lN',
      moves: [[{ lan: 'a7-a8=Q' }, null], [{ lan: '!S:b2=N' }, 'Sacrifice'], [{ lan: '!IP:b2=N' }, 'MorphP'], [{ lan: '!I:a1=N' }, 'Morph']] },
    { name: 'Freeze and Curse both name an enemy piece on from', hands: ['Freeze', 'Curse'], fen: '4k3/8/8/3n4/8/8/8/4K3 w - - 0 1',
      moves: [[{ lan: '!F:d5' }, 'Freeze'], [{ lan: '!C:d5-d4' }, 'Curse']] },
    { name: 'Haste, Rage and Rally copy one ordinary move; the plain move is none', hands: ['Haste', 'Rage', 'RageB', 'Rally'], fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
      moves: [[{ lan: 'Ra1-a4' }, null], [{ lan: 'Ra1-a4!H' }, 'Haste'], [{ lan: 'Ra1-a4!A' }, 'Rage'], [{ lan: 'Ra1-a4!B' }, 'RageB'], [{ lan: 'Ra1-a4!J' }, 'Rally']] },
    { name: 'a Flight onto an ordinary target square is Flight; the plain move is none', hands: ['Flight'], fen: '4k3/8/8/8/8/8/8/N3K3 w - - 0 1',
      moves: [[{ lan: 'Na1-b3' }, null], [{ lan: 'Na1~b3' }, 'Flight']] },
    { name: 'a pawn double step from the start rank is not March', hands: ['March'], fen: '4k3/8/8/8/8/P7/1P6/4K3 w - - 0 1',
      moves: [[{ lan: 'b2-b4' }, null], [{ lan: 'a3-a5!M' }, 'March']] },
    { name: 'a plain archer shot is not a capture-mode Strike', hands: ['Strike'], lab: { strikeMode: 'capture', strikeCaptures: true }, fen: '4k3/8/8/8/2p5/1p6/2A5/4K3 w - - 0 1',
      moves: [[{ lan: 'Ac2*c4', power: null }, null], [{ lan: 'Ac2*b3!' }, 'Strike']] },
    { name: 'EarthQuake and EarthQuakeB push alike', hands: ['EarthQuake', 'EarthQuakeB'], fen: '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1',
      moves: [[{ lan: '!Q:d4' }, 'EarthQuake'], [{ lan: '!U:d4' }, 'EarthQuakeB']] },
    { name: 'Growth and GrowthB sit on the king square alike', hands: ['Growth', 'GrowthB'], lab: { piles: [['Haste'], []] }, fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
      moves: [[{ lan: '!G' }, 'Growth'], [{ lan: '!G+' }, 'GrowthB']] },
    { name: 'Morph and MorphB both change a type in place', hands: ['Morph', 'MorphB'], fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
      moves: [[{ lan: '!I:a1=B' }, 'Morph'], [{ lan: '!I+:a1=B' }, 'MorphB']] },
    { name: 'Burn and FireStarter both take on a line', hands: ['Burn', 'FireStarter'], fen: 'n3k3/8/2R5/3n4/8/8/R7/4K3 w - - 0 1',
      moves: [[{ lan: 'Ra2xd5!N' }, 'Burn'], [{ lan: 'Rc6xa8!T' }, 'FireStarter']] },
    { name: 'a MirrorB copy of Haste is MirrorB, not Haste', hands: ['MirrorB', 'Haste'], fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
      moves: [[{ lan: 'Ra1-a4!H!Z' }, 'MirrorB'], [{ lan: 'Ra1-a4!H' }, 'Haste']] },
    { name: 'Control borrows a lender move; Mimic borrows a quiet one', hands: ['Control', 'Mimic'], fen: '4k3/8/8/8/8/1p6/8/RN2K3 w - - 0 1',
      moves: [[{ lan: 'Ra1xb3!O' }, 'Control'], [{ lan: 'Ra1-c2!X' }, 'Mimic']] },
  ];

  it('fires only the card that a look-alike move plays', () => {
    for (const c of CASES) {
      const rules = { ...productCards(api, [c.hands, []]), ...(c.lab ?? {}) };
      under(rules, () => {
        const pos: Position = api.fromFen(c.fen);
        const legal = api.legalMoves(pos);
        for (const [step, want] of c.moves) {
          const move = resolveStep(api, pos, legal, step);
          const p: Ply = { index: 0, before: pos, move, after: api.makeMove(pos, move), legalBefore: legal };
          const fired = cards.filter(d => d.direct(api, p, ctxOf(rules, p))).map(d => d.item.id);
          expect(fired, `${c.name}: ${step.lan}`).toEqual(want ? [want] : []);
        }
      });
    }
  }, 20_000);
});

describe('card look-alikes by shape', () => {
  /** The first legal move that passes `pick`, under the product patch with `hands` for White. */
  function firstOf(hands: CardName[], fen: string, pick: (m: Move) => boolean): string[] {
    const rules = productCards(api, [hands, []]);
    return under(rules, () => {
      const pos = api.fromFen(fen), legal = api.legalMoves(pos), move = legal.find(pick);
      expect(move, `${fen}: no move of the shape`).toBeDefined();
      const p: Ply = { index: 0, before: pos, move: move!, after: api.makeMove(pos, move!), legalBefore: legal };
      return cards.filter(d => d.direct(api, p, ctxOf(rules, p))).map(d => d.item.id);
    });
  }

  it('fires Control, not Strike, on a lent shot (to === from with a capture)', () => {
    const shot = (m: Move) => m.power === 'control' && m.to === m.from && m.captures.length === 1;
    expect(firstOf(['Control', 'Strike'], '4k3/8/8/8/8/2p5/8/RA2K3 w - - 0 1', shot)).toEqual(['Control']);
    expect(firstOf(['Control', 'Strike'], '4k3/8/8/p1p5/1p1p4/ppp5/8/NC2K3 w - - 0 1', shot)).toEqual(['Control']);
  });

  it('fires Control, not Burn, on a paladin that leaves the board', () => {
    expect(firstOf(['Control', 'Burn'], '4k3/8/8/8/8/1n6/8/LN2K3 w - - 0 1', m => m.power === 'control' && m.selfRemove === true)).toEqual(['Control']);
  });
});

describe('card off() on played and drawn hands', () => {
  const lanOf = (fen: string, m: Move) => api.toLan(api.fromFen(fen), m);

  it('re-indexes the played bits when it removes a lower card', () => {
    const rules = productCards(api, [['Strike', 'Flight', 'Haste'], []]);
    const det = cards.find(d => d.item.id === 'Strike')!;
    under(rules, () => {
      const start = api.fromFen('4k3/8/8/8/8/8/8/N3K3 w - - 0 1');
      const fly = resolveStep(api, start, api.legalMoves(start), { lan: 'Na1~h4' });
      const after = api.makeMove(start, fly), back = api.makeMove(after, api.legalMoves(after).find(m => api.toLan(after, m) === 'Ke8-d7')!);
      expect(back.used).toEqual([2, 0]);
      const off = det.off!(api, rules, back)!;
      expect(off.rules.hands).toEqual([['Flight', 'Haste'], []]);
      expect(off.pos.used).toEqual([1, 0]);
      under(off.rules, () => {
        const legal = api.legalMoves(off.pos);
        expect(legal.some(m => m.power === 'flight')).toBe(false);
        expect(legal.some(m => m.power === 'haste')).toBe(true);
        expect(legal.some(m => m.power === 'strike')).toBe(false);
        const q: Ply = { index: 0, before: off.pos, move: legal[0], after: api.makeMove(off.pos, legal[0]), legalBefore: legal };
        expect(runInvariants(api, q, { patch: off.rules, legalAfter: api.legalMoves(q.after) }, { level: 'full' }).map(x => x.id)).toEqual([]);
      });
    });
    expect(lanOf('4k3/8/8/8/8/8/8/N3K3 w - - 0 1', { from: 0, to: 31, captures: [], power: 'flight' })).toBe('Na1~h4');
  });

  it('removes a drawn card from the pile and lowers drawn', () => {
    const rules = { ...productCards(api, [['Growth'], []]), piles: [['Haste'], []] as Rules['piles'] };
    const det = cards.find(d => d.item.id === 'Haste')!;
    under(rules, () => {
      const start = api.fromFen('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
      const drawn = api.makeMove(start, resolveStep(api, start, api.legalMoves(start), { lan: '!G' }));
      const pos = api.makeMove(drawn, resolveStep(api, drawn, api.legalMoves(drawn), { lan: 'Ke8-d7' }));
      expect(pos.drawn).toEqual([1, 0]);
      const off = det.off!(api, rules, pos)!;
      expect(off.rules.piles).toEqual([[], []]);
      expect(off.pos.drawn).toEqual([0, 0]);
      expect(off.pos.used).toEqual([1, 0]);
    });
  });

  it('gives a MirrorB follow-up to MirrorB, not to Haste (decision 4)', () => {
    const rules = productCards(api, [['MirrorB', 'Haste'], []]);
    under(rules, () => {
      const start = api.fromFen('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
      const pos = api.makeMove(start, resolveStep(api, start, api.legalMoves(start), { lan: 'Ra1-a4!H!Z' }));
      const haste = cards.find(d => d.item.id === 'Haste')!.off!(api, rules, pos)!;
      const mirror = cards.find(d => d.item.id === 'MirrorB')!.off!(api, rules, pos)!;
      expect(haste.pos.haste).toBe(pos.haste);
      expect(canon(haste.rules)).not.toBe(canon(rules));
      expect(mirror.pos.haste).toBeUndefined();
      expect(canon(mirror.rules)).toBe(canon(rules));
    });
  });

  it('leaves a king power mark alone (decision 5)', () => {
    const rules: Partial<Rules> = { ...productCards(api, [[], ['Freeze']]), kings: [{ king: 'Frost', power: 'Freeze' }, null], freezeUses: 1 };
    under(rules, () => {
      const start = api.fromFen('4k3/8/8/3n4/8/8/8/4K3 w - - 0 1');
      let pos = api.makeMove(start, resolveStep(api, start, api.legalMoves(start), { lan: '!F:d5' }));
      pos = api.makeMove(pos, resolveStep(api, pos, api.legalMoves(pos), { lan: '--' }));
      expect(pos.marks?.[0]?.sq).toBe(35);
      const off = cards.find(d => d.item.id === 'Freeze')!.off!(api, rules, pos)!;
      expect(off.pos.marks?.[0]?.sq).toBe(35);
      expect(off.rules.hands).toEqual([[], []]);
    });
  });
});

describe('status detectors and fixtures', () => {
  it('has one detector per status id of the map', () => {
    expect(statuses.map(d => d.item.id)).toEqual([...STATUS_IDS]);
    expect(new Set(STATUS_IDS).size).toBe(STATUS_IDS.length);
  });

  it('flags the four bookkeeping statuses (SPEC 9 note 4) and leaves 21 with a real detector', () => {
    const flagged = statuses.filter(d => d.bookkeeping).map(d => d.item.id).sort();
    expect(flagged).toEqual(['halfmoveClock', 'moveNumber', 'plyCount', 'sideToMove']);
    expect(statuses.filter(d => !d.bookkeeping)).toHaveLength(21);
    for (const d of statuses) expect(typeof d.direct, d.item.id).toBe('function');
  });

  it('fires each status fixture on its ply and passes every invariant on every ply', () => {
    const fx = statusFixtures(api);
    for (const id of STATUS_IDS) expect(fx.some(f => f.item.id === id), id).toBe(true);
    for (const f of fx) {
      const { plies } = playFixture(api, f);
      const det = statuses.find(d => d.item.id === f.item.id)!;
      expect(under(f.rules, () => det.direct(api, plies[f.fire], ctxOf(f.rules, plies[f.fire]))), f.id).toBe(true);
      expect(invariantFailures(f, plies), f.id).toEqual([]);
    }
  }, 60_000);

  it('clears a status field with off() where the ply holds it, keeps the rules, and gives null for derived statuses', () => {
    for (const f of statusFixtures(api)) {
      const { plies } = playFixture(api, f);
      const det = statuses.find(d => d.item.id === f.item.id)!, p = plies[f.fire];
      const [a, b] = under(f.rules, () => [det.off!(api, f.rules, p.before), det.off!(api, f.rules, p.after)]);
      if (DERIVED.includes(f.item.id as never) || f.item.id === 'sideToMove') { expect([a, b], f.id).toEqual([null, null]); continue; }
      expect(canon(a!.rules), f.id).toBe(canon(f.rules));
      // A constant status (every ply writes it) may already hold its cleared value.
      if (CONSTANT.includes(f.item.id as never)) continue;
      expect(canon(a!.pos) !== canon(p.before) || canon(b!.pos) !== canon(p.after), `${f.id}: off changes the position that holds the status`).toBe(true);
    }
  }, 30_000);

  it('puts a consistent status that its detector reads and every invariant accepts', () => {
    for (const b of putBases(api)) {
      under(b.rules, () => {
        const pos = putStatus(api, api.RULES, api.fromFen(b.fen), b.id, b.by);
        expect(pos, b.id).not.toBeNull();
        const legal = api.legalMoves(pos!);
        expect(legal.length, b.id).toBeGreaterThan(0);
        const q: Ply = { index: 0, before: pos!, move: legal[0], after: api.makeMove(pos!, legal[0]), legalBefore: legal };
        const det = statuses.find(d => d.item.id === b.id)!;
        expect(det.direct(api, q, ctxOf(b.rules, q)), b.id).toBe(true);
        expect(runInvariants(api, q, { patch: b.rules, legalAfter: api.legalMoves(q.after) }, { level: 'full' }).map(x => `${x.id}: ${x.message}`), b.id).toEqual([]);
      });
    }
    for (const id of ['inCheck', 'markKind', 'holdsTurn'] as const) expect(putStatus(api, api.RULES, api.fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), id, 0)).toBeNull();
  }, 30_000);
});
