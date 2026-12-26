// The rule registry (docs/specs/rule-registry/spec.md): each legacy table equals the registry, from both sides; the
// atoms of each piece play as the engine's piece in slot T; and one new descriptor is a whole new piece.
import { existsSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  A, ALL_CARDS, B, BLACK, BUILT, C, CAPITAL, CARD_ONLY, colorOf, DEFAULT_RULES, G, K, KINGS, L, LETTERS, M, MORPH_TYPES, N, NAMES, O, P, PLAIN_KINGS,
  POWERS_BALANCED, PROMOTIONS, Q, R, S, SPENT, T, TAG_POWER, TIER1, USES_RULE, V, WHITE, genPiece, legalMoves, makeMove, nameOf, piece, returnable,
  status, typeOf, type GenMode, type Move, type PieceType, type Position, type Rules,
} from './engine';
import { HISTORY_WHENS, RULES, parseRule, setRules } from './rules';
import { POOL, fromFen, randomBackRank, startPosition, toFen } from './setup';
import { RuleContext } from './rule-context';
import { gameConfig } from './game-config';
import type { Rule } from './design';
import {
  ALWAYS_ON_POWERS, CARDS_LIST, FAIR_BAND, KINGS_LIST, PIECES, POWERS_LIST, POWERS_SHARED_BALANCED, RELEASED_DEAL,
  customPieces, definePiece, designOf, pieceOfId, pieceOfLetter, pieceOfType, registerPiece, rulesWithPiece, slotLetter, unregisterPiece,
  type MoveAtoms, type PieceDescriptor, type PieceInput,
} from './registry';
import { FREE_LETTERS, KNIGHT_JUMP, PRESETS, specOf } from '../workshop/model';
import { FAIR_BAND_CARDS, RELEASED_CARDS } from '../content/cards';
import { ALWAYS_ON as MATCH_ALWAYS_ON } from '../match/setup';
import { ALWAYS_ON as LAB_ALWAYS_ON, FAIR_BAND as LAB_FAIR_BAND } from '../balance/lab2/types';
import { POWER_NAME, POWER_TAG, cardName } from '../powers-ui';
import { kingDisplayName } from '../king-label';
import { ICON_PIECES } from '../piece-icons';
import { SHIPPED_VALUES } from '../ai/piece-values';
import { PST_LETTERS, autoTableOf, evalParams, evaluateBoard } from '../ai/eval';
import { autoPriorOf } from '../ai/auto-priors';
import { resetSearchState, search } from '../ai/search';
import { BOARD_INPUTS, netHasOgre } from '../ai/nnue/net';
import { mulberry32 } from '../sim/rng';

afterEach(() => {
  setRules();
  for (const p of customPieces()) unregisterPiece(p.id);
});

const sorted = <X>(xs: Iterable<X>): X[] => [...xs].sort();
const TYPES = [...Array(15).keys()].map(i => (i + 1) as PieceType);

describe('the registry equals each legacy table', () => {
  it('pieces: letters, names, type constants', () => {
    expect(PIECES.map(p => p.letter).join('')).toBe(LETTERS.slice(1));
    expect(PIECES.map(p => p.name)).toEqual(NAMES.slice(1));
    expect(PIECES.map(p => p.id)).toEqual(NAMES.slice(1));
    expect(PIECES.map(p => p.type)).toEqual(TYPES);
    const constants: Record<string, number> = { P, N, B, R, Q, K, A, L, G, M, S, O, C, V, T };
    expect(Object.keys(constants).join('')).toBe(LETTERS.slice(1));
    for (const [l, t] of Object.entries(constants)) {
      expect(pieceOfLetter(l)?.type, l).toBe(t);
      expect(pieceOfType(t)?.letter, l).toBe(l);
    }
    // The hash slot is the type the engine reads from a board that holds the piece's letter; a custom piece plays as T.
    for (const p of [...PIECES, definePiece(LANCER)]) {
      const b = fromFen(`4k3/8/8/8/3${slotLetter(p)}4/8/8/4K3 w - - 0 1`).board;
      expect(typeOf(b[27]), p.id).toBe(p.canon.hashSlot);
    }
    expect(slotLetter(definePiece(LANCER))).toBe('T');
    expect(pieceOfType(0)).toBeUndefined();
    expect(pieceOfType(16)).toBeUndefined();
  });

  it('pieces: promotion, morph, returnable, pool counts', () => {
    expect(sorted(PIECES.filter(p => p.canon.promotion).map(p => p.type))).toEqual(sorted(PROMOTIONS));
    expect(sorted(PIECES.filter(p => p.canon.morph).map(p => p.type))).toEqual(sorted(MORPH_TYPES));
    for (const t of TYPES) expect(PIECES[t - 1].canon.returnable, NAMES[t]).toBe(returnable(t));
    for (const l of POOL) expect(pieceOfLetter(l), `POOL letter ${l}`).toBeDefined();
    for (const p of PIECES) expect(p.canon.poolCount, p.id).toBe([...POOL].filter(l => l === p.letter).length);
  });

  it('pieces: shipped values and the evaluator tables', () => {
    expect(sorted(Object.keys(SHIPPED_VALUES).map(Number))).toEqual(sorted(TYPES));
    for (const p of PIECES) expect(p.eval.value, p.id).toBe(SHIPPED_VALUES[p.type!]);
    expect(sorted(PIECES.filter(p => p.eval.table === 'fitted').map(p => p.letter))).toEqual(sorted(PST_LETTERS));
    expect(PIECES.filter(p => p.eval.table === 'king').map(p => p.id)).toEqual(['king']);
    expect(PIECES.filter(p => p.eval.table === 'term').map(p => p.id)).toEqual(['templar']);
    expect(PIECES.filter(p => p.eval.table === 'auto').map(p => p.id)).toEqual(['ogre', 'catapult', 'reaver']);
  });

  it('pieces: the net input of each type', () => {
    // The net's board rows: 2 relations x 11 types x 64 squares, then the Ogre's own block.
    expect(BOARD_INPUTS / 128).toBe(11);
    expect(netHasOgre()).toBe(true);
    for (const p of PIECES) expect(p.canon.netInput, p.id).toBe(p.type! <= 12 ? p.type! - 1 : null);
  });

  it('pieces: icons and paintings, from both sides', () => {
    expect(PIECES.filter(p => p.ui.icon).map(p => p.name)).toEqual([...ICON_PIECES]);
    for (const p of PIECES) {
      if (p.ui.icon) expect(p.ui.icon).toBe(`ui/icons/${p.name}.svg`);
      expect(existsSync(`public/ui/icons/${p.name}.svg`), `${p.id} icon`).toBe(!!p.ui.icon);
      if (p.ui.art) expect(p.ui.art).toBe(`ui/pieces/${p.name}-w.webp`);
      expect(existsSync(`public/ui/pieces/${p.name}-w.webp`), `${p.id} art`).toBe(!!p.ui.art);
    }
  });

  it('pieces: the spent letters of toFen and fromFen', () => {
    for (const p of PIECES) {
      if (!p.canon.spentLetter) continue;
      const b = new Uint8Array(64);
      b[27] = piece(p.type!, WHITE) | SPENT;
      const fen = toFen({ board: b, turn: WHITE, halfmove: 0, ply: 0 });
      expect(fen.split(' ')[0], p.id).toBe(`8/8/8/8/3${p.canon.spentLetter}4/8/8/8`);
      expect(fromFen(fen).board[27], p.id).toBe(b[27]);
    }
    // The other side: fromFen reads exactly these letters beyond LETTERS.
    const extra = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(l => !LETTERS.includes(l) && (() => {
      try { fromFen(`8/8/8/8/3${l}4/8/8/8 w - - 0 1`); return true; } catch { return false; }
    })());
    expect(sorted(extra)).toEqual(sorted(PIECES.flatMap(p => p.canon.spentLetter ?? [])));
  });

  it('pieces: every rule key is a Rules field, and each piece holds the fields named after it', () => {
    const fields = Object.keys(DEFAULT_RULES);
    for (const p of PIECES) for (const k of p.ruleKeys) expect(fields, `${p.id} ${k}`).toContain(k);
    for (const name of ['archer', 'paladin', 'guard', 'maester', 'beast', 'ogre', 'catapult', 'reaver']) {
      const own = fields.filter(f => f.startsWith(name));
      expect(own.length, name).toBeGreaterThan(0);
      for (const f of own) expect(pieceOfId(name)!.ruleKeys, name).toContain(f);
    }
  });

  it('kings: KINGS, PLAIN_KINGS and the labels', () => {
    expect(KINGS_LIST.map(k => k.id)).toEqual(Object.keys(KINGS));
    for (const k of KINGS_LIST) {
      expect(k.powers, k.id).toEqual(KINGS[k.id]);
      expect(k.label, k.id).toBe(kingDisplayName(k.id));
      expect(existsSync(`public/${k.art}`), k.art).toBe(true);
    }
    expect([0, 1].map(c => KINGS_LIST.find(k => k.plainSide === c)!.id)).toEqual([...PLAIN_KINGS]);
    expect(KINGS_LIST.filter(k => k.plainSide !== null)).toHaveLength(2);
  });

  it('powers: BUILT, TIER1, USES_RULE, the move tags and the names', () => {
    expect(POWERS_LIST.map(p => p.id)).toEqual([...BUILT]);
    expect(POWERS_LIST.map(p => p.id)).toEqual(Object.values(KINGS).flat());
    expect(sorted(POWERS_LIST.filter(p => p.tier1).map(p => p.id))).toEqual(sorted(TIER1));
    expect(Object.fromEntries(POWERS_LIST.filter(p => p.usesRule).map(p => [p.id, p.usesRule]))).toEqual({ ...USES_RULE });
    for (const p of POWERS_LIST) {
      expect(KINGS[p.king][p.slot], p.id).toBe(p.id);
      expect(p.name, p.id).toBe(POWER_NAME[p.id]);
      expect(p.moveTag, p.id).toBe(POWER_TAG[p.id] ?? null);
      if (p.moveTag) expect(TAG_POWER[p.moveTag], p.id).toBe(p.id);
    }
  });

  it('powers: always on, the balanced fields and the rule keys', () => {
    const balanced = { ...DEFAULT_RULES, ...POWERS_BALANCED } as Rules;
    for (const p of POWERS_LIST) expect(p.alwaysOn, p.id).toBe(!p.usesRule || balanced[p.usesRule] === 0);
    expect(sorted(POWERS_LIST.filter(p => p.alwaysOn).map(p => p.id))).toEqual(sorted(ALWAYS_ON_POWERS));
    expect([...MATCH_ALWAYS_ON]).toEqual([...ALWAYS_ON_POWERS]);
    expect([...LAB_ALWAYS_ON]).toEqual(ALWAYS_ON_POWERS.map(id => `${POWERS_LIST.find(p => p.id === id)!.king}:${id}`));
    // The union of each power's balanced fields and the shared bucket is POWERS_BALANCED, with no field twice.
    const all = [...POWERS_LIST.flatMap(p => p.balanced), ...POWERS_SHARED_BALANCED];
    expect(sorted(all)).toEqual(sorted(Object.keys(POWERS_BALANCED)));
    expect(new Set(all).size).toBe(all.length);
    const fields = Object.keys(DEFAULT_RULES);
    for (const p of POWERS_LIST) {
      for (const k of [...p.ruleKeys, ...p.balanced]) expect(fields, `${p.id} ${k}`).toContain(k);
      for (const k of p.balanced) expect(p.ruleKeys, `${p.id} ${k}`).toContain(k);
      const prefix = p.id[0].toLowerCase() + p.id.slice(1);
      for (const f of fields.filter(f => f.startsWith(prefix))) expect(p.ruleKeys, `${p.id} ${f}`).toContain(f);
    }
    for (const k of POWERS_SHARED_BALANCED) expect(POWERS_LIST.filter(p => p.ruleKeys.includes(k)).length, k).toBeGreaterThan(1);
  });

  it('cards: ALL_CARDS order (the hash slot), CARD_ONLY, TAG_POWER and the names', () => {
    expect(CARDS_LIST.map(c => c.id)).toEqual([...ALL_CARDS]);
    CARDS_LIST.forEach((c, i) => expect(c.hashSlot, c.id).toBe(i));
    expect(CARDS_LIST.filter(c => c.kind === 'card').map(c => c.id)).toEqual([...CARD_ONLY]);
    expect(CARDS_LIST.filter(c => c.kind === 'power').map(c => c.id)).toEqual(Object.keys(USES_RULE));
    expect(Object.fromEntries(CARDS_LIST.flatMap(c => c.moveTags.map(t => [t, c.id])))).toEqual({ ...TAG_POWER });
    for (const c of CARDS_LIST) {
      // Players read "Earthquake". This table is in every stored engine, so its older spelling waits for the next change of the rules.
      expect(c.name, c.id).toBe(c.id === 'EarthQuake' ? 'Earth Quake' : cardName(c.id));
      if (c.parent) expect(ALL_CARDS, `${c.id} parent`).toContain(c.parent);
    }
  });

  it('cards: the released deal, the fair band and the lab', () => {
    expect([...RELEASED_DEAL]).toEqual(RELEASED_CARDS.map(c => c.id));
    expect([...FAIR_BAND]).toEqual([...FAIR_BAND_CARDS]);
    expect([...LAB_FAIR_BAND]).toEqual([...FAIR_BAND]);
    expect(CARDS_LIST.filter(c => c.released).map(c => c.id)).toEqual(ALL_CARDS.filter(id => (RELEASED_DEAL as readonly string[]).includes(id)));
    for (const c of CARDS_LIST) {
      const row = RELEASED_CARDS.find(r => r.id === c.id);
      expect(c.released, c.id).toBe(!!row);
      expect(c.lab, c.id).toBe(!row);
      expect(c.fairBand, c.id).toBe((FAIR_BAND_CARDS as readonly string[]).includes(c.id));
      expect(c.dealOrder, c.id).toBe(row ? RELEASED_CARDS.indexOf(row) : null);
      expect(c.art, c.id).toBe(row?.art ?? null);
      expect(c.fixtureId, c.id).toBe(row?.fixtureId ?? null);
      if (c.art) expect(existsSync(`public/${c.art}`), c.art).toBe(true);
    }
  });

  it('pieces: the Workshop presets are the atoms, not a copy', () => {
    for (const p of PRESETS) {
      const d = pieceOfId(p.key)!;
      expect(d.atoms.squares, p.key).toBe(p.squares);
      expect(d.atoms.lines, p.key).toBe(p.lines);
      expect(d.atoms.rules, p.key).toBe(p.rules);
      expect(d.ui.body, p.key).toBe(p.body);
    }
    // Frozen: no caller can change an engine piece's atoms, and the Workshop works on copies.
    const knight = pieceOfId('knight')!;
    expect(Object.isFrozen(knight.atoms.squares)).toBe(true);
    expect(Object.isFrozen(knight.atoms.squares[0])).toBe(true);
    expect(Object.isFrozen(pieceOfId('paladin')!.atoms.rules[0].does)).toBe(true);
    expect(Object.isFrozen(pieceOfId('king')!.atoms.squares[0])).toBe(true);
    expect(PIECES.filter(p => !PRESETS.some(x => x.key === p.id)).map(p => p.ui.body)).toEqual(['token', 'token', 'token', 'token']);
  });
});

/* ---- atoms against the engine ---- */

const key = (m: Move): string => [m.from, m.to, m.captures.join('.'), m.swap ? 's' : '', m.shove ? `${m.shove.from}>${m.shove.to}` : '', m.selfRemove ? 'x' : '', m.promo ?? ''].join(',');
const gen = (b: Uint8Array, from: number, mode: GenMode): string[] => { const out: Move[] = []; genPiece(b, from, mode, out); return out.map(key).sort(); };
const pick = <X>(r: () => number, xs: readonly X[]): X => xs[Math.floor(r() * xs.length)];
/** The pieces of a random board: pawns weigh more; the guard is there, as are the lab pieces (never T: it is the design). */
const BOARD_TYPES: PieceType[] = [P, P, P, N, B, R, Q, A, L, G, M, S, O, C, V];
function board(r: () => number): { b: Uint8Array; take: () => number } {
  const b = new Uint8Array(64), free = [...Array(64).keys()], take = () => free.splice(Math.floor(r() * free.length), 1)[0];
  b[take()] = piece(K, WHITE); b[take()] = piece(K, BLACK);
  for (let n = 4 + Math.floor(r() * 14); n > 0; n--) {
    const t = pick(r, BOARD_TYPES), s = take();
    if (t === P && (s < 8 || s >= 56)) { free.push(s); continue; }
    b[s] = piece(t, r() < 0.5 ? WHITE : BLACK);
  }
  return { b, take };
}
const parts = (k: string) => { const [from, to, caps, swap] = k.split(','); return { from: +from, to: +to, caps: caps ? caps.split('.').map(Number) : [], swap: swap === 's' }; };
/** Why the engine has a move that the atoms lack: the hook that adds it, checked on the move itself. */
const HOOK_MOVE: Record<string, (b: Uint8Array, k: string) => boolean> = {
  king: (b, k) => parts(k).caps.some(s => (b[s] & 15) === G), // royal: only a king captures a guard
  maester: (b, k) => parts(k).swap && (b[parts(k).to] & 15) === K, // kingSwap
  catapult: (_b, k) => parts(k).caps.length === 1, // lob
  reaver: (_b, k) => { const m = parts(k); return m.caps.length === 1 && m.to !== m.caps[0]; }, // afterCaptureStep
};
const BOARDS = 240;

describe('the atoms play as the engine piece in slot T', () => {
  it('every piece is exact or partial as it says, in all three modes, on seeded random boards', () => {
    const extra: Record<string, number> = {};
    let twice = 0; // templar lists with a quiet step twice
    for (const p of PIECES) {
      const design = designOf(p), r = mulberry32(4100 + p.type!);
      expect(p.atomsCover === 'exact' || HOOK_MOVE[p.id] !== undefined, `${p.id}: a partial piece names its hook`).toBe(true);
      for (let i = 0; i < BOARDS; i++) {
        const { b, take } = board(r);
        // The templar changes on the capital: put it there on half the boards.
        const at = p.id === 'templar' && i % 2 === 0 ? CAPITAL[(i >> 1) % 4] : take(), c = r() < 0.5 ? WHITE : BLACK;
        if ((b[at] & 15) === K) continue;
        for (const mode of ['all', 'captures', 'attacks'] as const) {
          setRules();
          b[at] = piece(p.type!, c);
          const want = gen(b, at, mode);
          setRules({ design });
          b[at] = piece(T, c);
          const got = gen(b, at, mode), where = `${p.id} ${mode} on board ${i}`;
          if (p.id === 'templar') {
            expect([...new Set(got)], where).toEqual([...new Set(want)]); // see its descriptor: a set
            if (got.length !== new Set(got).size) twice++;
          }
          else if (p.atomsCover === 'exact') expect(got, where).toEqual(want);
          else {
            const has = new Set(want), own = new Set(got);
            for (const k of got) expect(has.has(k), `${where}: ${k} is no engine move`).toBe(true);
            for (const k of want) if (!own.has(k)) {
              expect(HOOK_MOVE[p.id](b, k), `${where}: ${k} is not the hook's move`).toBe(true);
              extra[p.id] = (extra[p.id] ?? 0) + 1;
            }
          }
        }
        b[at] = 0;
      }
    }
    // Each partial piece's hook adds moves on these boards; the long swap needs the home rank, which random boards rarely give.
    for (const id of ['king', 'catapult', 'reaver']) expect(extra[id] ?? 0, id).toBeGreaterThan(0);
    // The reason the templar is exact as a set only: on the capital, `genDesigned` lists a quiet king step twice.
    expect(twice).toBeGreaterThan(0);
  });

  it('the maester\'s hook is the long swap with its king', () => {
    const pos = fromFen('4k3/8/8/8/8/8/8/M3K3 w - - 0 1'), a1 = 0;
    const want = gen(pos.board, a1, 'all');
    setRules({ design: designOf(pieceOfId('maester')!) });
    const b = new Uint8Array(pos.board); b[a1] = piece(T, WHITE);
    const got = new Set(gen(b, a1, 'all'));
    expect(want.filter(k => !got.has(k))).toEqual([`${a1},4,,s,,,`]);
  });

  it('each piece\'s design reads back from its share code', () => {
    for (const p of PIECES) {
      const d = designOf(p);
      expect(parseRule(`design=${d.code}`), p.id).toEqual({ design: d });
      const { code: _code, ...spec } = d;
      const plain = JSON.parse(JSON.stringify({ squares: p.atoms.squares, lines: p.atoms.lines, rules: p.atoms.rules })); // -0 as 0
      expect(spec, p.id).toEqual(specOf(plain));
    }
  });
});

/* ---- a new piece in one descriptor ---- */

/** A piece no table knows: knight jumps and a forward line, and in the enemy half no pawn can capture it. */
const LANCER: PieceInput = {
  id: 'lancer', name: 'Lancer',
  atoms: { squares: KNIGHT_JUMP(), lines: ['n'], rules: [{ when: { on: 'zone', zone: 'enemyHalf' }, does: { a: 'cannotBeTaken', by: 'pawns' } }] },
};
const withAtoms = (atoms: Partial<MoveAtoms>, more: Partial<PieceInput> = {}): PieceInput => ({ ...LANCER, ...more, atoms: { ...LANCER.atoms, ...atoms } });
const rule = (r: Rule): Rule => r;

describe('a new piece in one descriptor', () => {
  it('registers once and plays in slot T', () => {
    const ogreCode = designOf(PIECES[O - 1]).code;
    const lancer = registerPiece(LANCER);
    expect(designOf(PIECES[O - 1]).code, 'an engine piece\'s code never depends on the custom pieces').toBe(ogreCode);
    expect(lancer).toMatchObject({ type: null, status: 'custom', atomsCover: 'exact', canon: { hashSlot: T, poolCount: 0, promotion: false, morph: false } });
    expect(FREE_LETTERS).toContain(lancer.letter);
    expect(slotLetter(lancer)).toBe('T');
    expect(pieceOfId('lancer')).toBe(lancer);
    expect(pieceOfLetter(lancer.letter)).toBe(lancer);
    expect(customPieces()).toEqual([lancer]);
    expect(sorted(lancer.ruleKeys)).toEqual(sorted(['design', 'capitalSanctuary', 'capitalNoCapture']));

    setRules(rulesWithPiece(lancer));
    const pos = startPosition('TNBQKBNR');
    expect(nameOf(T)).toBe('Lancer');
    const mine = legalMoves(pos).filter(m => m.from === 0);
    expect(mine.map(m => m.to)).toEqual([17]); // a1-b3: the one free knight jump; the line is blocked by the pawn
    expect(toFen(fromFen(toFen(pos)))).toBe(toFen(pos));
    expect(fromFen(toFen(pos)).board).toEqual(pos.board);
    // In the enemy half a pawn cannot capture it, but a knight can.
    const mid: Position = fromFen('k7/8/3p4/4T3/2n5/8/8/4K3 b - - 0 1');
    expect(legalMoves(mid).filter(m => m.captures.includes(36)).map(m => m.from)).toEqual([26]);
    expect(parseRule(`design=${designOf(lancer).code}`)).toEqual({ design: designOf(lancer) });
    expect(rulesWithPiece(lancer, { ogreStep2: true })).toEqual({ ogreStep2: true, design: designOf(lancer) });
  });

  it('stays out of the pool, the promotions and the released cards', () => {
    const play = gameConfig('play'), SEEDS = [...Array(40).keys()].map(i => 900 + i);
    const hand = (seed: number) => play.dealHand(RELEASED_DEAL, {}, mulberry32(seed));
    const handsBefore = SEEDS.map(hand);
    const lancer = registerPiece(LANCER);
    // The readers that draw an army and deal a hand: no army holds the new piece, and each hand is as before.
    const allowed = new Set([...POOL, 'K']);
    for (const seed of SEEDS) for (const l of play.drawArmy(mulberry32(seed))) expect(allowed.has(l), `seed ${seed}: ${l}`).toBe(true);
    expect(SEEDS.map(hand)).toEqual(handsBefore);
    expect(PROMOTIONS).not.toContain(T);
    expect(PIECES).toHaveLength(15);
    expect(pieceOfType(15)!.id).toBe('templar');
    expect(pieceOfLetter(lancer.letter)).toBe(lancer);
    expect(unregisterPiece('lancer')).toBe(true);
    expect(unregisterPiece('lancer')).toBe(false);
    expect(pieceOfId('lancer')).toBeUndefined();
  });

  it('copies and freezes the input atoms', () => {
    const input: PieceInput = structuredClone(LANCER) as PieceInput;
    const lancer = registerPiece(input), first = designOf(lancer);
    const r = input.atoms.rules[0] as { when: { on: string; zone?: string } };
    r.when.zone = 'ownHalf';
    (input.atoms.squares[0] as { x: number }).x = 3;
    expect(designOf(lancer)).toEqual(first);
    expect(Object.isFrozen(lancer.atoms.rules[0].when)).toBe(true);
    expect(lancer.atoms.rules[0]).not.toBe(input.atoms.rules[0]);
  });

  it('gives each registered piece its own letter, and refuses a letter in use', () => {
    // D is a free letter, and both names start with it.
    expect(FREE_LETTERS).toContain('D');
    const duke = registerPiece({ ...LANCER, id: 'duke', name: 'Duke' }), drake = registerPiece({ ...LANCER, id: 'drake', name: 'Drake' });
    expect(duke.letter).toBe('D');
    expect(drake.letter).not.toBe('D');
    expect(FREE_LETTERS).toContain(drake.letter);
    expect(pieceOfLetter('D')).toBe(duke);
    expect(pieceOfLetter(drake.letter)).toBe(drake);
    expect(() => registerPiece({ ...LANCER, id: 'dodo', name: 'Dodo', letter: 'D' })).toThrow(/"D".*duke/);
    expect(pieceOfId('dodo')).toBeUndefined();
    expect(definePiece({ ...LANCER, id: 'dodo', name: 'Dodo', letter: 'D' }).letter, 'definePiece alone keeps the letter').toBe('D');
  });

  it('refuses a used id, a built-in id and an engine piece removal', () => {
    registerPiece(LANCER);
    expect(() => registerPiece(LANCER)).toThrow(/in use/);
    for (const p of PIECES) expect(() => registerPiece({ ...LANCER, id: p.id }), p.id).toThrow(/in use|engine piece/);
    expect(() => definePiece({ ...LANCER, id: 'ogre' })).toThrow(/engine piece/);
    expect(unregisterPiece('ogre')).toBe(false);
    expect(pieceOfId('ogre')).toBe(PIECES[O - 1]);
  });

  it('refuses each input that a share code or setRules refuses, and names the reason', () => {
    expect(() => definePiece(withAtoms({ squares: [{ x: 4, y: 0, mark: 'both' }] }))).toThrow(/out of range/);
    expect(() => definePiece(withAtoms({ squares: [{ x: 1, y: 1.5, mark: 'both' }] }))).toThrow(/out of range/);
    expect(() => definePiece(withAtoms({ squares: [{ x: 0, y: 0, mark: 'both' }] }))).toThrow(/\(0, 0\)/);
    expect(() => definePiece(withAtoms({ squares: [{ x: 1, y: 1, mark: 'both' }, { x: 1, y: 1, mark: 'move' }] }))).toThrow(/twice/);
    const four = [
      rule({ when: { on: 'always' }, does: { a: 'cannotTake', what: 'king' } }), rule({ when: { on: 'takes' }, does: { a: 'chain' } }),
      rule({ when: { on: 'always' }, does: { a: 'push', then: 'stay' } }), rule({ when: { on: 'zone', zone: 'startRank' }, does: { a: 'step2' } }),
    ];
    expect(() => definePiece(withAtoms({ rules: four }))).toThrow(/more than 3 rules/);
    for (const name of ['Lancer!', ' Lancer', 'A name far beyond 18', '']) expect(() => definePiece({ ...LANCER, name }), name).toThrow(/name/);
    expect(() => definePiece(withAtoms({ squares: [], lines: [], rules: [] }))).toThrow(/neither moves nor takes/);
    for (const on of HISTORY_WHENS) {
      const when = (on === 'afterCard' ? { on, card: 'any' } : { on, n: 10 }) as Rule['when'];
      expect(() => definePiece(withAtoms({ rules: [{ when, does: { a: 'cannotBeTaken', by: 'pawns' } }] })), on).toThrow(/history/);
    }
    expect(() => definePiece(withAtoms({ rules: [rule({ when: { on: 'always' }, does: { a: 'cannotBeTaken', by: 'allButKing' } })] }))).toThrow(/Only a king/);
    expect(() => definePiece(withAtoms({ rules: [rule({ when: { on: 'always' }, does: { a: 'chain' } })] }))).toThrow(/does not fit/);
    expect(() => definePiece({ ...LANCER, id: 'Lancer' })).toThrow(/lower-case/);
    expect(() => definePiece({ ...LANCER, letter: 'Q' })).toThrow(/not free/);
    expect(() => definePiece({ ...LANCER, value: -1 })).toThrow(/value/);
    expect(() => definePiece({ ...LANCER, ruleKeys: ['lancerSpeed' as keyof Rules] })).toThrow(/lancer.*"lancerSpeed"/);
    for (const h of ['royal', 'promotes', 'firstDoubleStep', 'lob', 'afterCaptureStep', 'kingSwap', 'onePerArmy', 'nextToKing'] as const)
      expect(() => definePiece({ ...LANCER, hooks: [h] }), h).toThrow(new RegExp(`lancer.*"${h}"`));
    expect(definePiece({ ...LANCER, hooks: ['chain'], ruleKeys: ['ogreStep2'] }).hooks).toEqual(['chain']);
    // designOf refuses a descriptor built by hand the same way.
    const ok: PieceDescriptor = definePiece(LANCER);
    expect(() => designOf({ ...ok, atoms: { ...ok.atoms, squares: [{ x: -4, y: 1, mark: 'take' }] } })).toThrow(/out of range/);
    expect(() => designOf({ ...ok, name: 'x'.repeat(19) })).toThrow(/name/);
  });

  describe('a new piece from one descriptor plays Bot games', () => {
    // Knight jumps that move and take, a forward line, and a chain after a capture: no built-in piece has this mix.
    // The one call below is the whole setup of the piece: no table row, no engine edit.
    let hussar!: PieceDescriptor;
    beforeAll(() => {
      hussar = registerPiece({ id: 'hussar', name: 'Hussar', atoms: { squares: KNIGHT_JUMP(), lines: ['n'], rules: [{ when: { on: 'takes' }, does: { a: 'chain' } }] } });
    });
    afterAll(() => { unregisterPiece('hussar'); });

    /** Kings far apart on a1 and h8, and one White piece of slot T on `at`: nothing but its table depends on `at`. */
    const lone = (at: number): Uint8Array => { const b = new Uint8Array(64); b[0] = piece(K, WHITE); b[63] = piece(K, BLACK); b[at] = piece(T, WHITE); return b; };
    /** One seeded game: a few random legal plies, then the Bot plays both colours at depth 2 (no clock). */
    function game(seed: number, tally: { moved: [number, number]; took: number; plies: number; powers: number; offered: number }): void {
      const r = mulberry32(seed), back = randomBackRank(r), k = back.indexOf('K'), at = (k + 1 + Math.floor(r() * 7)) % 8;
      let pos = startPosition(back.slice(0, at) + 'T' + back.slice(at + 1));
      expect(nameOf(T)).toBe('Hussar');
      for (let i = 0, n = 2 + Math.floor(r() * 3); i < n && status(pos) === 'playing'; i++) pos = makeMove(pos, pick(r, legalMoves(pos)));
      resetSearchState();
      for (let ply = 0; ply < GAME_PLIES && status(pos) === 'playing'; ply++) {
        const m = search(pos, { maxDepth: 2 }).move, where = `seed ${seed} ply ${ply} ${toFen(pos)}`;
        expect(m, `${where}: no move`).not.toBeNull();
        const legal = legalMoves(pos);
        expect(legal, `${where}: not legal`).toContainEqual(m);
        if (typeOf(pos.board[m!.from]) === T) { tally.moved[colorOf(pos.board[m!.from])]++; if (m!.captures.length) tally.took++; }
        // A Strike by the new piece is on offer: the power and the piece meet in the Bot's own move list.
        if (legal.some(x => x.power && typeOf(pos.board[x.from]) === T)) tally.offered++;
        if (m!.power) tally.powers++;
        pos = makeMove(pos, m!);
        tally.plies++;
      }
    }
    const GAME_PLIES = 60;
    // Seeds 1 to 4 alone, 5 and 6 beside the powers; each draws its own back rank and opening.
    const SEEDS = [[1, 2, 3, 4], [5, 6]] as const;

    it('plays legal Bot games for both colours, alone and beside king powers, and leaves no trace', () => {
      setRules();
      const rulesBefore = structuredClone(RULES), paramsBefore = evalParams();
      const templar = lone(CAPITAL[0]), templarBefore = evaluateBoard(templar, WHITE);
      expect(customPieces()).toEqual([hussar]);

      const contexts = [
        new RuleContext(rulesWithPiece(hussar)),
        new RuleContext(rulesWithPiece(hussar, { ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Strike' }, { king: 'Shadow', power: 'Darkness' }] })),
      ];
      const tally = { moved: [0, 0] as [number, number], took: 0, plies: 0, powers: 0, offered: 0 };
      contexts.forEach((context, i) => context.run(() => {
        expect(nameOf(T)).toBe('Hussar');
        // Two boards that differ only by the piece's square: the Day-0 table is the whole difference, and it is not zero.
        const d4 = 27, h1 = 7, table = autoTableOf(T);
        expect(table.some(v => v !== 0)).toBe(true);
        const diff = evaluateBoard(lone(d4), WHITE) - evaluateBoard(lone(h1), WHITE);
        expect(diff).not.toBe(0);
        expect(diff).toBe(table[d4] - table[h1]);
        if (i === 0) {
          const prior = autoPriorOf(hussar);
          expect(prior.value).toBeGreaterThan(150);
          expect(prior.value).toBeLessThan(1200);
          console.log(`Day-0 prior of the Hussar: ${prior.value} cp; table d4 ${table[d4]}, h1 ${table[h1]}`);
        }
        for (const seed of SEEDS[i]) game(seed, tally);
      }));
      // Not vacuous: the new piece itself moved and captured in these seeded games.
      console.log(`Hussar games: ${tally.plies} Bot plies, the Hussar moved ${tally.moved[0]} times for White and ${tally.moved[1]} for Black and captured ${tally.took} times; ${tally.offered} plies offered the Hussar a Strike, ${tally.powers} power moves played`);
      expect(tally.moved[WHITE], 'moves for White').toBeGreaterThan(0);
      expect(tally.moved[BLACK], 'moves for Black').toBeGreaterThan(0);
      expect(tally.took).toBeGreaterThan(0);
      expect(tally.plies).toBeGreaterThan(6 * 20);
      // Only the second context has a power with a move (Strike). At depth 2 the Bot may never spend it, so the
      // test asserts the offer, and the log gives how many power moves it played.
      expect(tally.offered).toBeGreaterThan(0);

      expect(RULES).toEqual(rulesBefore);
      expect(evalParams()).toEqual(paramsBefore);
      expect(evaluateBoard(templar, WHITE)).toBe(templarBefore);
      expect(unregisterPiece('hussar')).toBe(true);
      expect(customPieces().map(p => p.id)).not.toContain('hussar');
    }, 60_000);
  });
});
