/**
 * One landing law for every guard that a move displaces. Under `guardNoCapital` a guard never ends a
 * move on d4 e4 d5 e5, and under `guardNoSecondRank` never on its own second rank (docs/RULES.md engine
 * limits). The ban covers the piece that moves and each piece that the move shoves, pushes or swaps.
 * Part 1: one table row per displacement rule and key, a 1-move position where the displaced guard
 * would land on a banned square. The move is absent with the key on and present with the key off.
 * Part 2: a seeded sweep of random lab positions with both keys on; the matrix oracle of the landing
 * law (tools/rules-matrix/oracles.ts guardLanding) names no legal move, and no board after a legal move
 * holds a guard on a banned square where no guard of its colour stood before (a check apart from the Move fields).
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as engine from './engine';
import { legalMoves, makeMove, type Move, type Position } from './engine';
import * as rulesModule from './rules';
import { ALL_CARDS, setRules, type CardName, type Rules } from './rules';
import * as setup from './setup';
import { fromFen } from './setup';
import type { DesignSpec } from './design';
import { guardLanding } from '../../tools/rules-matrix/oracles';
import type { Api } from '../../tools/rules-matrix/types';

afterEach(() => setRules());

type Key = 'guardNoCapital' | 'guardNoSecondRank';
const sq = (name: string): number => engine.parseSq(name);

/** Each piece that ends move `m` on a new square, as [from, to]: the mover, a shoved, pushed or swapped piece. */
function landings(m: Move): [number, number][] {
  if (m.pushes) return m.pushes.map(p => [p.from, p.to]);
  const out: [number, number][] = [];
  if (!m.drop && m.to !== m.from) out.push([m.from, m.to]);
  if (m.shove) out.push([m.shove.from, m.shove.to]);
  if (m.swap) out.push([m.to, m.from]);
  return out;
}

const design = (does: DesignSpec['rules'][number]['does']): DesignSpec => ({ squares: [], lines: ['n'], rules: [{ when: { on: 'always' }, does }], like: null }) as unknown as DesignSpec;
const hand = (card: CardName): Partial<Rules> => ({ hands: [[card], []] });

/** The move kinds of each displacement rule. */
const VIA = {
  ogre: (p: Position, m: Move) => !m.power && !!m.shove && engine.typeOf(p.board[m.from]) === engine.O,
  designPush: (p: Position, m: Move) => !m.power && !!m.shove && engine.typeOf(p.board[m.from]) === engine.T,
  maesterSwap: (p: Position, m: Move) => !m.power && !!m.swap && engine.typeOf(p.board[m.from]) === engine.M,
  designSwap: (p: Position, m: Move) => !m.power && !!m.swap && engine.typeOf(p.board[m.from]) === engine.T,
  power: (tag: string) => (_p: Position, m: Move) => m.power === tag,
};

interface Row { rule: string; key: Key; fen: string; rules: Partial<Rules>; guard: string; banned: string; via: (p: Position, m: Move) => boolean; gap?: true }

/** Every displacement rule under each key. `gap` marks the two sites that the repair closed. */
const ROWS: Row[] = [
  { rule: 'ogre shove, push mode (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/1OG5/8/8/4K3 w - - 0 1', rules: { ogreMode: 'push' }, guard: 'c4', banned: 'd4', via: VIA.ogre, gap: true },
  { rule: 'ogre shove, push mode (own guard)', key: 'guardNoSecondRank', fen: '4k3/8/8/8/2O5/2G5/8/4K3 w - - 0 1', rules: { ogreMode: 'push' }, guard: 'c3', banned: 'c2', via: VIA.ogre, gap: true },
  { rule: 'ogre shove, repel mode (enemy guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/1Og5/8/8/4K3 w - - 0 1', rules: { ogreMode: 'repel' }, guard: 'c4', banned: 'd4', via: VIA.ogre, gap: true },
  { rule: 'ogre shove, repel mode (enemy guard)', key: 'guardNoSecondRank', fen: '4k3/8/2g5/2O5/8/8/8/4K3 w - - 0 1', rules: { ogreMode: 'repel' }, guard: 'c6', banned: 'c7', via: VIA.ogre, gap: true },
  { rule: 'design push, then stay (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/1TG5/8/8/4K3 w - - 0 1', rules: { design: design({ a: 'push', then: 'stay' }) }, guard: 'c4', banned: 'd4', via: VIA.designPush, gap: true },
  { rule: 'design push, then follow (enemy guard)', key: 'guardNoSecondRank', fen: '4k3/8/2g5/2T5/8/8/8/4K3 w - - 0 1', rules: { design: design({ a: 'push', then: 'follow' }) }, guard: 'c6', banned: 'c7', via: VIA.designPush, gap: true },
  { rule: 'Curse (enemy guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/2g5/8/8/4K3 w - - 0 1', rules: hand('Curse'), guard: 'c4', banned: 'd4', via: VIA.power('curse') },
  { rule: 'Curse (enemy guard)', key: 'guardNoSecondRank', fen: '4k3/8/2g5/8/8/8/8/4K3 w - - 0 1', rules: hand('Curse'), guard: 'c6', banned: 'c7', via: VIA.power('curse') },
  { rule: 'Firewall B (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3b4/3G4/8/7K w - - 0 1', rules: hand('FirewallB'), guard: 'd3', banned: 'd4', via: VIA.power('firewallb') },
  { rule: 'Firewall B (enemy guard)', key: 'guardNoSecondRank', fen: '4k3/2B5/2g5/8/8/8/8/4K3 w - - 0 1', rules: hand('FirewallB'), guard: 'c6', banned: 'c7', via: VIA.power('firewallb') },
  { rule: 'Earth Quake (own guard)', key: 'guardNoCapital', fen: '7k/8/8/8/8/2G5/8/7K w - - 0 1', rules: hand('EarthQuake'), guard: 'c3', banned: 'd4', via: VIA.power('quake') },
  { rule: 'Earth Quake (enemy guard)', key: 'guardNoSecondRank', fen: '7k/8/2g5/8/8/8/8/7K w - - 0 1', rules: hand('EarthQuake'), guard: 'c6', banned: 'c7', via: VIA.power('quake') },
  { rule: 'Earth Quake B (own guard)', key: 'guardNoCapital', fen: '7k/8/8/8/8/2G5/8/7K w - - 0 1', rules: hand('EarthQuakeB'), guard: 'c3', banned: 'd4', via: VIA.power('quakeb') },
  { rule: 'Earth Quake B (enemy guard)', key: 'guardNoSecondRank', fen: '7k/8/2g5/8/1K6/8/8/8 w - - 0 1', rules: hand('EarthQuakeB'), guard: 'c6', banned: 'c7', via: VIA.power('quakeb') },
  { rule: 'maester swap (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3M4/2G5/8/4K3 w - - 0 1', rules: {}, guard: 'c3', banned: 'd4', via: VIA.maesterSwap },
  { rule: 'maester swap (own guard)', key: 'guardNoSecondRank', fen: '4k3/8/8/8/8/2G5/2M5/4K3 w - - 0 1', rules: {}, guard: 'c3', banned: 'c2', via: VIA.maesterSwap },
  { rule: 'maester swap, maesterSwapEnemy (enemy guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3M4/2g5/8/4K3 w - - 0 1', rules: { maesterSwapEnemy: true }, guard: 'c3', banned: 'd4', via: VIA.maesterSwap },
  { rule: 'maester swap, maesterSwapEnemy (enemy guard)', key: 'guardNoSecondRank', fen: '4k3/2M5/2g5/8/8/8/8/4K3 w - - 0 1', rules: { maesterSwapEnemy: true }, guard: 'c6', banned: 'c7', via: VIA.maesterSwap },
  { rule: 'maester long swap, maesterSwapAny (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3M4/8/8/4K2G w - - 0 1', rules: { maesterSwapAny: true }, guard: 'h1', banned: 'd4', via: VIA.maesterSwap },
  { rule: 'maester long swap, maesterSwapAny (own guard)', key: 'guardNoSecondRank', fen: '4k3/8/8/5G2/8/8/2M5/4K3 w - - 0 1', rules: { maesterSwapAny: true }, guard: 'f5', banned: 'c2', via: VIA.maesterSwap },
  { rule: 'design swap with a friend (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3T4/2G5/8/4K3 w - - 0 1', rules: { design: design({ a: 'swap', with: 'friend' }) }, guard: 'c3', banned: 'd4', via: VIA.designSwap },
  { rule: 'design swap with an enemy (enemy guard)', key: 'guardNoSecondRank', fen: '4k3/2T5/2g5/8/8/8/8/4K3 w - - 0 1', rules: { design: design({ a: 'swap', with: 'enemy' }) }, guard: 'c6', banned: 'c7', via: VIA.designSwap },
  { rule: 'Sky Lift (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3N4/8/8/G3K3 w - - 0 1', rules: hand('SkyLift'), guard: 'a1', banned: 'd4', via: VIA.power('skylift') },
  { rule: 'Sky Lift (own guard)', key: 'guardNoSecondRank', fen: '4k3/8/8/5G2/8/8/2N5/4K3 w - - 0 1', rules: hand('SkyLift'), guard: 'f5', banned: 'c2', via: VIA.power('skylift') },
  { rule: 'MorphS (own guard)', key: 'guardNoCapital', fen: '4k3/8/8/8/3N4/8/8/G3K3 w - - 0 1', rules: hand('MorphS'), guard: 'a1', banned: 'd4', via: VIA.power('morphs') },
  { rule: 'MorphS (own guard)', key: 'guardNoSecondRank', fen: '4k3/8/8/5G2/8/8/2N5/4K3 w - - 0 1', rules: hand('MorphS'), guard: 'f5', banned: 'c2', via: VIA.power('morphs') },
];

/** The legal moves of `row` under the key on or off that land its guard on its banned square. */
function banned(row: Row, keyOn: boolean): Move[] {
  setRules({ ...JSON.parse(JSON.stringify(row.rules)), [row.key]: keyOn });
  try {
    const pos = fromFen(row.fen), g = sq(row.guard), b = sq(row.banned);
    return legalMoves(pos).filter(m => row.via(pos, m) && landings(m).some(([f, t]) => f === g && t === b));
  } finally { setRules(); }
}

describe('a displaced guard obeys the guard landing rules', () => {
  for (const row of ROWS) {
    it(`${row.rule}: ${row.key} bans the guard on ${row.guard} from ${row.banned}${row.gap ? ' (repaired gap)' : ''}`, () => {
      expect(banned(row, false).length, `without ${row.key} the move lands the guard on ${row.banned}`).toBeGreaterThan(0);
      expect(banned(row, true), `with ${row.key} no legal move lands the guard on ${row.banned}`).toEqual([]);
    });
  }

  it('the table covers both keys for each rule', () => {
    const keys = new Map<string, Set<Key>>();
    for (const r of ROWS) keys.set(r.rule.replace(/ \((own|enemy) guard\)$/, ''), (keys.get(r.rule.replace(/ \((own|enemy) guard\)$/, '')) ?? new Set()).add(r.key));
    for (const [rule, ks] of keys) if (!rule.startsWith('design push') && !rule.startsWith('design swap')) expect([...ks].sort(), rule).toEqual(['guardNoCapital', 'guardNoSecondRank']);
    expect(ROWS.filter(r => r.rule.startsWith('design push')).map(r => r.key).sort()).toEqual(['guardNoCapital', 'guardNoSecondRank']);
    expect(ROWS.filter(r => r.rule.startsWith('design swap')).map(r => r.key).sort()).toEqual(['guardNoCapital', 'guardNoSecondRank']);
  });
});

/** The squares of `after` where a guard stands on a banned square (both keys) and no guard of its colour stood in `before`. */
function bannedArrivals(before: Uint8Array, after: Uint8Array): string[] {
  const out: string[] = [];
  for (let s = 0; s < 64; s++) {
    const a = after[s], b = before[s];
    if (!a || engine.typeOf(a) !== engine.G || (b && engine.typeOf(b) === engine.G && engine.colorOf(b) === engine.colorOf(a))) continue;
    if (engine.CAPITAL.includes(s) || engine.rank(s) === (engine.colorOf(a) === engine.WHITE ? 1 : 6)) out.push(engine.sqName(s));
  }
  return out;
}

/** The engine as the matrix oracle reads it: the live modules, so `RULES` is the one that setRules changes. */
const api = { ...engine, ...rulesModule, ...setup } as unknown as Api;

describe('seeded sweep: no legal move breaks the guard landing law', () => {
  it('random lab positions with both keys on, ogres, maesters, a design and full hands', () => {
    let seed = 20261207;
    const rng = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = <X,>(xs: readonly X[]): X => xs[Math.floor(rng() * xs.length)];
    // Squares next to the capital or next to a second rank: a displacement lands a guard there often.
    const NEAR = [18, 19, 20, 21, 26, 29, 34, 37, 42, 43, 44, 45, 16, 17, 22, 23, 40, 41, 46, 47, 24, 32, 31, 39];
    let positions = 0, moves = 0, displacedOff = 0, arrivalsOff = 0;
    const breaches: string[] = [];
    for (let i = 0; i < 400; i++) {
      const board: string[] = new Array(64).fill('');
      const free = (): number => { for (;;) { const s = Math.floor(rng() * 64); if (!board[s]) return s; } };
      const spent = rng() < 0.3;
      const withDesign = rng() < 0.4;
      board[free()] = 'K'; board[free()] = 'k';
      for (const g of ['G', 'g', 'G', 'g']) {
        const near = pick(NEAR);
        board[!board[near] ? near : free()] = spent && rng() < 0.5 ? (g === 'G' ? 'H' : 'h') : g;
      }
      for (const l of ['O', 'o', 'M', 'm']) if (rng() < 0.7) board[free()] = l;
      if (withDesign) { board[free()] = 'T'; if (rng() < 0.5) board[free()] = 't'; }
      for (let n = 3 + Math.floor(rng() * 5); n > 0; n--) {
        const l = pick(['N', 'B', 'R', 'Q', 'A', 'L', 'S', 'P']), s = free();
        if (l === 'P' && (s < 8 || s >= 56)) continue;
        board[s] = rng() < 0.5 ? l : l.toLowerCase();
      }
      const ranks: string[] = [];
      for (let r = 7; r >= 0; r--) { let row = '', e = 0; for (let f = 0; f < 8; f++) { const x = board[r * 8 + f]; if (!x) e++; else { if (e) row += e; e = 0; row += x; } } if (e) row += e; ranks.push(row); }
      const fen = `${ranks.join('/')} ${rng() < 0.5 ? 'w' : 'b'} - - 0 1`;
      const deal = (): CardName[] => Array.from({ length: 4 }, () => pick(ALL_CARDS));
      const rules: Partial<Rules> = {
        guardNoCapital: true, guardNoSecondRank: true, ogreMode: pick(['push', 'repel'] as const),
        maesterSwapEnemy: rng() < 0.4, maesterSwapAny: rng() < 0.3, guardCaptureLimit: spent ? 1 : 0,
        hands: rng() < 0.85 ? [deal(), deal()] : [[], []],
        ...(withDesign ? { design: design(rng() < 0.6 ? { a: 'push', then: pick(['follow', 'stay'] as const) } : { a: 'swap', with: pick(['friend', 'enemy'] as const) }) } : {}),
      };
      // The same position with both keys off: its displaced guards on banned squares show the sweep reaches the law.
      for (const keysOn of [false, true]) {
        try { setRules({ ...rules, guardNoCapital: keysOn, guardNoSecondRank: keysOn }); } catch { break; }
        try {
          let pos: Position;
          try { pos = fromFen(fen); } catch { break; }
          // The oracle reads `RULES` from its api: with the keys off it judges under the keys on all the same.
          const judge = keysOn ? api : { ...api, RULES: { ...rulesModule.RULES, guardNoCapital: true, guardNoSecondRank: true } } as Api;
          const visit = (p: Position, depth: number): void => {
            for (const m of legalMoves(p)) {
              const next = makeMove(p, m), why = guardLanding(judge, p, m), arrived = bannedArrivals(p.board, next.board);
              if (keysOn) {
                moves++;
                if (why) breaches.push(`${setup.toFen(p)} ${setup.toLan(p, m)}: ${why}`);
                if (arrived.length) breaches.push(`${setup.toFen(p)} ${setup.toLan(p, m)}: board diff, a guard arrives on ${arrived.join(' ')}`);
              } else {
                if (why && (m.shove || m.pushes)) displacedOff++;
                if (arrived.length) arrivalsOff++;
              }
              if (depth === 0 && ['haste', 'rage', 'rageb', 'rally'].includes(m.power ?? '') && !m.pass) visit(next, 1);
            }
          };
          visit(pos, 0);
          if (keysOn) positions++;
        } finally { setRules(); }
      }
    }
    expect(positions, 'positions judged').toBeGreaterThan(300);
    expect(displacedOff, 'with the keys off, shoves and pushes land a guard on a banned square').toBeGreaterThan(0);
    expect(arrivalsOff, 'with the keys off, the board diff sees guards arrive on banned squares').toBeGreaterThan(0);
    expect(breaches.slice(0, 5), `${breaches.length} breaches in ${moves} legal moves`).toEqual([]);
  }, 120_000);
});
