/**
 * Causal set-ups of the CARD x POWER family (SPEC 14, 432 pairs "card:<c>|power:<p>").
 *
 * The store `causal-store-cp.json` holds one causal witness per covered pair. Two sources feed it:
 * 1. Stored witnesses (witnesses.json) that the causal verdict covers: converted with `fromWitness`.
 * 2. Built set-ups (`SETUPS`): a rule patch, a board-only start and a LAN line (at most 6 prefix plies,
 *    then the test ply). Each row names its mechanism (`mech`: the deciding hit when it was found).
 *    Most rows were found by random search rounds (earlier versions of `searchPair`, with fewer rule
 *    variants and no mechanism starts); about 30 are hand-built mechanism lines (a power promotes or
 *    sacrifices and a card meets the new type; a card promotes or morphs and a power captures it; a
 *    card adds a piece so that a `sacrificeBehind` Sacrifice becomes legal). All are kept as literal
 *    lines, so the rebuild runs no search; a row that stops covering its pair fails the rebuild.
 * The rows rest on the verdict alone (the mark-slot guard of the first build is gone: see `soundHits`).
 *
 * The guided search (`searchPair`) is deterministic for a seed. Per pair it draws a rule patch from
 * `configs` (the card in one side's hand; the power on the other side, or on the same side or both
 * sides when it is always on; a few rule variants), a random board-only start (`randomStart`), and a
 * line of up to 6 prefix plies that prefers tagged moves (a card or a power). At each position it
 * tries the tagged moves and one plain move as the test ply under `causalVerdict`. The first covered
 * scenario wins. Nothing here weakens the verdict: a row counts only when `causalVerdict` covers it.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/causal-setups-cp.ts --write    rebuild the store file
 *   node_modules/.bin/tsx tools/rules-matrix/causal-setups-cp.ts --search <pairs.json> <tries> <seed>
 *                                                                        print found set-ups as JSON lines
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CardName, KingChoice, PowerName, Rules } from '../../src/rules/rules';
import { loadEngine } from './bundle';
import { causalVerdict, fromWitness, type CausalScenario, type CausalVerdict, type Hit } from './causal';
import { buildScenario } from './causal-probes';
import { KING_OF } from './detect-powers';
import { pairUniverse } from './factors';
import { readWitnesses } from './witness-store';
import { canon, moveToJson, type Api, type ItemRef, type Move, type Position } from './types';

/** The store file of this family. */
export const CP_STORE_FILE = join(dirname(fileURLToPath(import.meta.url)), 'causal-store-cp.json');

/** The balanced power readings that the stored witnesses share (their `base`), the patch every set-up starts from. */
export const CP_BASE: Partial<Rules> = Object.freeze({
  darknessKingStep2: true, darknessMoves: true, deathTouchReach: true, deathTouchReachOrtho: true, deathTouchReachForwardBack: true,
  freezeUses: 1, hasteCaptures: false, holyLightShelter: true, holyLightShelterOrtho: true, holyLightTakesPawns: true, marchUses: 0,
  markFree: true, mercyAura: true, mercyAuraPawnsTake: true, mercyTakesPawns: true, strikeCaptures: false, strikePawns: false,
});

/** The powers that may sit beside a hand: always on, or March and Leap at 0 uses. */
const ALWAYS_ON: readonly string[] = ['HolyLight', 'Mercy', 'DeathTouch', 'Darkness', 'March', 'Leap'];
/** Helper cards: a second card in a MirrorB or Rescue hand, the opponent's card for Mirror, a pile card for Growth. */
const HELPERS: readonly CardName[] = ['Haste', 'Strike', 'Flight', 'Freeze', 'Rage', 'Sacrifice', 'IceWall', 'Curse', 'FirewallB', 'Control', 'Burn', 'SpawnK', 'MorphP'];
/** Rule variants laid over each patch: captures for Strike and Haste, a two-turn mark, guard and promotion readings, a kept reserve. */
const VARIANTS: readonly Partial<Rules>[] = [
  {}, { strikeCaptures: true, hasteCaptures: true }, { markTurns: 2 },
  { strikeCaptures: true, hasteCaptures: true, guardCaptures: 'any', guardCaptureLimit: 1, promotionSet: 'anyNonKing', strikePawns: true },
  { strikeCaptures: true, hasteCaptures: true, sacrificeBehind: true, promotionSet: 'anyNonKing' },
  // A Salvation copy in both piles (never in a hand) keeps the reserve (engine.ts `keepsLost`): a capture then writes the victim's type.
  { strikeCaptures: true, hasteCaptures: true, deathTouchReachPieces: true, promotionSet: 'anyNonKing', piles: [['Salvation'], ['Salvation']] as Rules['piles'] },
];

const king = (p: string): KingChoice => ({ king: KING_OF[p as PowerName], power: p as PowerName });

/** One set-up row. `rules` is the patch less `CP_BASE`, with `kings` as power names (null for no power). */
export interface CpSetup {
  pair: string;
  /** The deciding hit when the row was found: class, direction, path and tags. */
  mech: string;
  rules: Omit<Partial<Rules>, 'kings'> & { kings: [string | null, string | null] };
  fen: string;
  lans: string[];
}

/** The full patch of a set-up row. */
export function setupRules(r: CpSetup['rules']): Partial<Rules> {
  const { kings, ...rest } = r;
  return { ...CP_BASE, ...rest, kings: [kings[0] ? king(kings[0]) : null, kings[1] ? king(kings[1]) : null] } as Partial<Rules>;
}

// --- The guided search ------------------------------------------------------------------------------

/** The rule patches the search draws from for one pair (only patches that `setRules` admits). */
export function configs(api: Api, card: string, power: string): Partial<Rules>[] {
  const out: Partial<Rules>[] = [];
  const hands = (s: number, h: CardName[]): Rules['hands'] => (s === 0 ? [h, []] : [[], h]) as Rules['hands'];
  const handsOf = (s: number): Rules['hands'][] => {
    if (card === 'MirrorB') return HELPERS.map(x => hands(s, ['MirrorB', x]));
    if (card === 'Rescue') return [hands(s, ['Rescue', 'Freeze']), hands(s, ['Rescue', 'IceWall'])];
    if (card === 'Mirror') return HELPERS.map(x => { const h = [[], []] as CardName[][]; h[s] = ['Mirror']; h[1 - s] = [x]; return h as unknown as Rules['hands']; });
    return [hands(s, [card as CardName])];
  };
  const piles: Partial<Rules>[] = card === 'Growth' || card === 'GrowthB' ? HELPERS.map(x => ({ piles: [[x], [x]] as Rules['piles'] })) : [{}];
  const k = king(power);
  for (const pl of piles) for (const s of [0, 1]) for (const h of handsOf(s)) {
    const opp: Rules['kings'] = s === 0 ? [null, k] : [k, null];
    const own: Rules['kings'] = s === 0 ? [k, null] : [null, k];
    const r = { ...CP_BASE, ...pl, hands: h };
    if (power === 'Leap' || power === 'March') {
      const key = power === 'Leap' ? 'leapUses' : 'marchUses';
      out.push({ ...r, kings: opp, [key]: 0 }, { ...r, kings: opp, [key]: 1 }, { ...r, kings: own, [key]: 0 }, { ...r, kings: [k, k], [key]: 0 });
    } else {
      out.push({ ...r, kings: opp });
      if (ALWAYS_ON.includes(power)) out.push({ ...r, kings: own }, { ...r, kings: [k, k] });
    }
  }
  const all = out.flatMap(r => VARIANTS.map(v => ({ ...r, ...v })));
  return all.filter(r => { try { api.setRules(JSON.parse(JSON.stringify(r))); return true; } catch { return false; } });
}

const POOLS = ['PPPNNBBRRQALGMSO', 'PPPPPPNBRQ', 'NBRQALMO'];

/** A random board-only start: two kings apart, one to five pieces a side, at most one guard and one beast a side. */
export function randomStart(rng: () => number): string {
  const pool = POOLS[Math.floor(rng() * POOLS.length)];
  const b: string[] = Array(64).fill('');
  const put = (ch: string, ok: (s: number) => boolean): number => {
    for (let t = 0; t < 50; t++) { const s = Math.floor(rng() * 64); if (!b[s] && ok(s)) { b[s] = ch; return s; } }
    return -1;
  };
  const wk = put('K', () => true);
  put('k', s => Math.max(Math.abs((s & 7) - (wk & 7)), Math.abs((s >> 3) - (wk >> 3))) > 1);
  for (const side of [0, 1]) {
    const n = 1 + Math.floor(rng() * 5), seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      let ch = pool[Math.floor(rng() * pool.length)];
      if ((ch === 'G' || ch === 'S') && seen.has(ch)) ch = 'N';
      seen.add(ch);
      put(side ? ch.toLowerCase() : ch, s => ch !== 'P' || ((s >> 3) > 0 && (s >> 3) < 7));
    }
  }
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', e = 0;
    for (let f = 0; f < 8; f++) { const c = b[r * 8 + f]; if (!c) e++; else { if (e) row += e; e = 0; row += c; } }
    if (e) row += e;
    rows.push(row);
  }
  return `${rows.join('/')} ${rng() < 0.5 ? 'w' : 'b'} - - 0 1`;
}

/**
 * Mechanism starts (the card side White, the power side Black; the search also plays them mirrored):
 * a Black pawn one step from promotion beside White capturers (a power promotes, then a card meets the
 * new type); a White capture that fills Black's reserve, then a Black pawn that a Sacrifice may turn
 * into that piece in the capital (a card then meets the new type or the reserve count).
 */
export const TEMPLATE_STARTS: readonly string[] = [
  '7k/8/8/8/K7/2N5/1p6/8 b - - 0 1', '7k/8/8/8/K7/3L4/1p6/8 b - - 0 1', '7k/8/8/8/K7/1R6/1p6/8 b - - 0 1', '7k/8/8/8/K7/8/1p6/2G5 b - - 0 1',
  '7k/8/8/8/K7/8/1p1P4/2N5 b - - 0 1', '7k/1p6/8/8/K7/2N5/1p6/8 b - - 0 1',
  '7k/8/8/3n4/2P1p3/8/8/K3R3 w - - 0 1', '7k/8/8/3n4/2P1p3/8/8/K3L3 w - - 0 1', '7k/8/8/3n4/2P1p3/8/3P4/K3R3 w - - 0 1',
  '7k/8/8/3b4/2P1p3/2N5/8/K7 w - - 0 1', '7k/8/8/3r4/2P1p3/8/1P6/K2B4 w - - 0 1',
];

/** A start with the colours swapped: ranks flipped, case swapped, the other side to move. */
export function mirrorFen(fen: string): string {
  const [board, turn, ...rest] = fen.split(' ');
  const rows = board.split('/').reverse().map(r => r.replace(/[a-zA-Z]/g, ch => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())));
  return [rows.join('/'), turn === 'w' ? 'b' : 'w', ...rest].join(' ');
}

const pick = <X>(rng: () => number, xs: readonly X[]): X => xs[Math.floor(rng() * xs.length)];
const json = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

/** One random line from `fen`: at each position the tagged moves (at most 5) and one plain move are tried as the test ply. */
function tryLine(api: Api, rules: Partial<Rules>, fen: string, rng: () => number, items: readonly [ItemRef, ItemRef]): { sc: CausalScenario; v: CausalVerdict } | null {
  api.setRules(json(rules));
  let pos: Position;
  try { pos = api.fromFen(fen); } catch { return null; }
  if (api.inCheck(pos, (pos.turn ^ 1) as 0 | 1)) return null;
  const line: Move[] = [];
  for (let k = 0; k <= 6; k++) {
    api.setRules(json(rules));
    const legal = api.legalMoves(pos);
    if (!legal.length) return null;
    const tagged = legal.filter(m => m.power);
    const cands = tagged.length > 5 ? Array.from({ length: 5 }, () => pick(rng, tagged)) : tagged.slice();
    cands.push(pick(rng, legal));
    for (const t of cands) {
      const sc: CausalScenario = { rules, fen, prefix: line.map(moveToJson), test: moveToJson(t) };
      const v = causalVerdict(api, sc, items[0], items[1]);
      if (soundHits(api, sc, v).length) return { sc, v };
    }
    api.setRules(json(rules));
    const next = tagged.length && rng() < 0.5 ? pick(rng, tagged) : pick(rng, legal);
    line.push(next);
    pos = api.makeMove(pos, next);
  }
  return null;
}

/** The guided search of one pair: `tries` random lines from `seed`. */
export function searchPair(api: Api, items: readonly [ItemRef, ItemRef], tries: number, seed: number): { sc: CausalScenario; v: CausalVerdict } | null {
  const cfgs = configs(api, items[0].id, items[1].id);
  const rng = api.mulberry32(seed);
  for (let t = 0; t < tries; t++) {
    const start = rng() < 0.4 ? (rng() < 0.5 ? (f: string) => f : mirrorFen)(pick(rng, TEMPLATE_STARTS)) : randomStart(rng);
    const r = tryLine(api, pick(rng, cfgs), start, rng, items);
    if (r) return r;
  }
  return null;
}

/** A found scenario as a set-up row (LAN replayed under its patch). */
export function toSetup(api: Api, pair: string, sc: CausalScenario, v: CausalVerdict): CpSetup {
  const h = soundHits(api, sc, v)[0];
  const rules: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(sc.rules)) if (key !== 'kings' && canon(val) !== canon((CP_BASE as Record<string, unknown>)[key])) rules[key] = val;
  for (const key of Object.keys(CP_BASE)) if (!(key in sc.rules)) throw new Error(`${pair}: the patch drops ${key}`);
  const kings = (sc.rules.kings ?? [null, null]).map(k => k?.power ?? null) as [string | null, string | null];
  api.setRules(json(sc.rules));
  let pos = api.fromFen(sc.fen);
  const lans: string[] = [];
  for (const m of [...sc.prefix, sc.test]) {
    const legal = api.legalMoves(pos), mv = legal.find(x => canon(x) === canon(m))!;
    lans.push(api.toLan(pos, mv));
    pos = api.makeMove(pos, mv);
  }
  return { pair, mech: `${h.class} ${h.direction} ${h.path}${h.tags.length ? ` [${h.tags.join(', ')}]` : ''}`, rules: { ...rules, kings } as CpSetup['rules'], fen: sc.fen, lans };
}

// --- The set-ups ------------------------------------------------------------------------------------

// SETUPS-BEGIN (generated from the search; one row per pair, sorted by pair id)
export const SETUPS: readonly CpSetup[] = [
  {"pair": "card:Burn|power:HolyLight", "mech": "intercept power:HolyLight -> card:Burn only-off", "rules": {"hands": [[], ["Burn"]], "markTurns": 2, "kings": ["HolyLight", "HolyLight"]}, "fen": "1B6/4KB2/6n1/5l2/4k3/8/6n1/m2L4 w - - 0 1", "lans": ["Ke7-e6", "Lf5-f2", "Bb8-e5", "Ng6-e7"]},
  {"pair": "card:Burn|power:March", "mech": "sequence power:March -> card:Burn executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["Burn"]], "kings": ["March", "March"]}, "fen": "6k1/2P5/8/8/3P2P1/2KQ2p1/8/8 b - - 0 1", "lans": ["g3-g1=R", "Qd3-f5", "Rg1xd4!N"]},
  {"pair": "card:Burn|power:Mercy", "mech": "intercept power:Mercy -> card:Burn only-off", "rules": {"hands": [["Burn"], []], "kings": ["Mercy", "Mercy"]}, "fen": "4N3/8/4k2K/N2q4/8/2rA4/8/5G2 w - - 0 1", "lans": ["Kh6-g6", "Rc3-c7", "Ad3-e3"]},
  {"pair": "card:Burn|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Burn result-differs [creates-or-changes]", "rules": {"hands": [["Burn"], []], "kings": [null, "Sacrifice"]}, "fen": "7k/8/8/3n4/2P1p3/8/3P4/K3R3 w - - 0 1", "lans": ["c4xd5", "Kh8-h7", "Re1-b1", "Kh7-h6", "d2-d4", "!S:e4=N", "Rb1xe4!N"]},
  {"pair": "card:Control|power:Darkness", "mech": "sequence power:Darkness -> card:Control executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["Control"]], "kings": [null, "Darkness"]}, "fen": "7K/8/8/S7/3P4/3L4/7p/5s1k w - - 0 1", "lans": ["Ld3-d8", "h2-g1=B", "Ld8-e7", "Sf1-a6!O"]},
  {"pair": "card:Control|power:Haste", "mech": "sequence power:Haste -> card:Control result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["Control"], []], "kings": [null, "Haste"]}, "fen": "7k/8/8/8/K7/8/1p6/2NR4 b - - 0 1", "lans": ["b2-b1=Q!H", "--", "Nc1xb1!O"]},
  {"pair": "card:Control|power:IceWall", "mech": "intercept power:IceWall -> card:Control only-off [standing]", "rules": {"hands": [["Control"], []], "kings": [null, "IceWall"]}, "fen": "5N2/5N2/2M5/5Ak1/2p5/7n/1K6/8 b - - 0 1", "lans": ["Kg5-h4", "Nf8-h7", "Nh3-f4", "Af5-e6", "!W:f4", "Kh4-g4", "Nf7-e7!O"]},
  {"pair": "card:Control|power:Leap", "mech": "co-move both co-move", "rules": {"hands": [["Control"], []], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "7K/r7/1p2P3/7R/4B3/4k3/b1l5/5b1L b - - 0 1", "lans": ["Lc2-c5", "Rh5-g5", "Ra7-e7", "Rg5-d5", "Ba2-b3", "Rd5-g8!O"]},
  {"pair": "card:Control|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Control result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Control"], []], "kings": [null, "Sacrifice"]}, "fen": "7k/8/8/3n4/2P1p3/8/3RN3/K7 w - - 0 1", "lans": ["c4xd5", "!S:e4=N", "Ne2xe4!O"]},
  {"pair": "card:Curse|power:Darkness", "mech": "sequence power:Darkness -> card:Curse executed-illegal [creates-or-changes]", "rules": {"hands": [["Curse"], []], "kings": ["Darkness", "Darkness"]}, "fen": "7k/8/8/8/K7/3L4/1p6/8 b - - 0 1", "lans": ["b2-c1=N", "!C:c1-d1"]},
  {"pair": "card:Curse|power:Haste", "mech": "sequence power:Haste -> card:Curse only-on [creates-or-changes]", "rules": {"hands": [[], ["Curse"]], "kings": ["Haste", null]}, "fen": "3N4/P1pQ3p/4r2q/2p5/7N/8/5kPK/8 w - - 0 1", "lans": ["a7-a8=N!H", "--", "!C:h4-h5"]},
  {"pair": "card:Curse|power:March", "mech": "sequence power:March -> card:Curse executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["Curse"]], "kings": ["March", "March"]}, "fen": "2k5/5p2/4P3/3K4/8/8/8/8 w - - 0 1", "lans": ["e6-e8=N", "!C:e8-f8"]},
  {"pair": "card:Curse|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Curse result-differs [creates-or-changes]", "rules": {"hands": [[], ["Curse"]], "kings": ["Sacrifice", null]}, "fen": "8/2o5/8/1P2RN2/3k4/2P5/8/1K6 b - - 0 1", "lans": ["Kd4xe5", "!S:b5=R", "!C:b5-c6"]},
  {"pair": "card:EarthQuakeB|power:Darkness", "mech": "sequence power:Darkness -> card:EarthQuakeB only-on [creates-or-changes]", "rules": {"hands": [["EarthQuakeB"], []], "kings": [null, "Darkness"]}, "fen": "1k6/8/8/3R4/8/8/3p2K1/8 b - - 0 1", "lans": ["d2-e1=R", "!U:e5"]},
  {"pair": "card:EarthQuakeB|power:Haste", "mech": "sequence power:Haste -> card:EarthQuakeB only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["EarthQuakeB"], []], "kings": [null, "Haste"]}, "fen": "7k/8/8/8/K7/8/1p1P4/2N5 b - - 0 1", "lans": ["b2-b1=R!H", "--", "!U:b1"]},
  {"pair": "card:EarthQuakeB|power:March", "mech": "sequence power:March -> card:EarthQuakeB only-on [creates-or-changes]", "rules": {"marchUses": 1, "hands": [["EarthQuakeB"], []], "kings": [null, "March"]}, "fen": "3K4/8/8/3S4/P7/3p3k/1R5n/8 b - - 0 1", "lans": ["d3-d1=R!M", "!U:a3"]},
  {"pair": "card:EarthQuakeB|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:EarthQuakeB result-differs [creates-or-changes]", "rules": {"hands": [["EarthQuakeB"], []], "kings": [null, "Sacrifice"]}, "fen": "7a/8/3l4/7N/2k5/5p2/7r/A6K w - - 0 1", "lans": ["Kh1xh2", "!S:f3=R", "!U:g2"]},
  {"pair": "card:EarthQuake|power:Darkness", "mech": "sequence power:Darkness -> card:EarthQuake only-on [creates-or-changes]", "rules": {"hands": [["EarthQuake"], []], "kings": ["Darkness", null]}, "fen": "8/1P5s/1p4k1/8/8/6p1/1S6/4Kb2 w - - 0 1", "lans": ["b7-c8=R", "Bf1-c4", "!Q:b7"]},
  {"pair": "card:EarthQuake|power:Haste", "mech": "sequence power:Haste -> card:EarthQuake only-on [creates-or-changes]", "rules": {"hands": [["EarthQuake"], []], "kings": [null, "Haste"]}, "fen": "7k/3K4/P5p1/1Q5P/1P6/8/6p1/8 b - - 0 1", "lans": ["g2-g1=N!H", "--", "!Q:h5"]},
  {"pair": "card:EarthQuake|power:March", "mech": "sequence power:March -> card:EarthQuake only-on [creates-or-changes]", "rules": {"hands": [["EarthQuake"], []], "kings": [null, "March"]}, "fen": "K7/8/1M6/8/6L1/3p4/1P6/7k b - - 0 1", "lans": ["d3-d1=N", "!Q:g3"]},
  {"pair": "card:EarthQuake|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:EarthQuake only-on [creates-or-changes]", "rules": {"hands": [["EarthQuake"], []], "markTurns": 2, "kings": [null, "Sacrifice"]}, "fen": "8/3p4/8/8/4BPK1/Bp2P3/3b3q/1qkN4 b - - 0 1", "lans": ["b3-b2", "Be4xb1", "!S:b2=Q", "!Q:d8"]},
  {"pair": "card:FireStarter|power:Darkness", "mech": "sequence power:Darkness -> card:FireStarter only-on [creates-or-changes]", "rules": {"hands": [["FireStarter"], []], "kings": ["Darkness", null]}, "fen": "2a5/7P/1K6/8/2k5/3m3N/8/5a2 b - - 0 1", "lans": ["Md3-e2", "Kb6-a5", "Kc4-d4", "h7-g8=B", "Kd4-e3", "Nh3xc8!T"]},
  {"pair": "card:FireStarter|power:HolyLight", "mech": "intercept power:HolyLight -> card:FireStarter only-off", "rules": {"hands": [["FireStarter"], []], "kings": ["HolyLight", "HolyLight"]}, "fen": "5lk1/Q3l3/1Q3A2/8/4A3/K2Q4/8/7m b - - 0 1", "lans": ["Mh1-g1", "Af6-e6"]},
  {"pair": "card:FireStarter|power:IceWall", "mech": "intercept power:IceWall -> card:FireStarter only-off [standing]", "rules": {"hands": [["FireStarter"], []], "kings": [null, "IceWall"]}, "fen": "3k4/5mR1/2K5/3B4/2m5/1G6/8/8 w - - 0 1", "lans": ["Rg7-g2", "!W:c4", "Mf7-f8", "Gb3-c3", "!W:f8", "Mf8<>d8", "Rg2-g3"]},
  {"pair": "card:FireStarter|power:March", "mech": "sequence power:March -> card:FireStarter executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["FireStarter"]], "kings": [null, "March"]}, "fen": "8/3K4/8/p5k1/5p2/3p1p2/8/3N4 w - - 0 1", "lans": ["Kd7-e7", "f3-f1=B", "Ke7-e8", "Bf1xd1!T"]},
  {"pair": "card:FireStarter|power:Mercy", "mech": "intercept power:Mercy -> card:FireStarter only-off", "rules": {"hands": [["FireStarter"], []], "kings": ["Mercy", "Mercy"]}, "fen": "5lk1/Q3l3/1Q3A2/8/4A3/K2Q4/8/7m b - - 0 1", "lans": ["Mh1-g1", "Af6-g6"]},
  {"pair": "card:FirewallB|power:Darkness", "mech": "sequence power:Darkness -> card:FirewallB executed-illegal [creates-or-changes]", "rules": {"hands": [["FirewallB"], []], "kings": [null, "Darkness"]}, "fen": "gR6/3Q4/8/8/6K1/R6o/r1kB2p1/8 w - - 0 1", "lans": ["Kg4-h5", "g2-f1=N", "Bd2-e1", "Kc2-c1", "!E:e1<>f1"]},
  {"pair": "card:FirewallB|power:Haste", "mech": "sequence power:Haste -> card:FirewallB executed-illegal [creates-or-changes]", "rules": {"hands": [["FirewallB"], []], "kings": [null, "Haste"]}, "fen": "3G4/1o4P1/2S4m/8/8/5K2/2p2n2/1R2k3 b - - 0 1", "lans": ["c2-c1=N!H", "--", "!E:b1<>c1"]},
  {"pair": "card:FirewallB|power:March", "mech": "sequence power:March -> card:FirewallB executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "marchUses": 1, "strikeCaptures": true, "hands": [["FirewallB"], []], "kings": [null, "March"]}, "fen": "8/1p4N1/6P1/B5K1/8/P3p3/3k4/3r1N2 b - - 0 1", "lans": ["Kd2-d3", "Ng7-e6", "e3-e1=B!M", "!E:f1<>e1"]},
  {"pair": "card:FirewallB|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:FirewallB result-differs [creates-or-changes]", "rules": {"hands": [[], ["FirewallB"]], "kings": ["Sacrifice", null]}, "fen": "LGN1K2l/8/o7/k6r/5l2/6P1/8/8 w - - 0 1", "lans": ["La8xh8", "Ka5-b4", "!S:g3=L", "!E:f4<>g3"]},
  {"pair": "card:Firewall|power:Darkness", "mech": "intercept card:Firewall -> power:Darkness only-off [standing]", "rules": {"hands": [["Firewall"], []], "kings": ["Darkness", "Darkness"]}, "fen": "8/2s5/4np2/5L2/6B1/G7/6K1/k7 w - - 0 1", "lans": ["!P", "Kg2-g3", "f6-e5"]},
  {"pair": "card:Firewall|power:DeathTouch", "mech": "intercept card:Firewall -> power:DeathTouch only-off [standing]", "rules": {"hands": [["Firewall"], []], "kings": [null, "DeathTouch"]}, "fen": "6N1/n7/O7/8/k7/8/8/1K2LG2 w - - 0 1", "lans": ["!P", "Le1-g3", "Ka4-b4"]},
  {"pair": "card:Firewall|power:Haste", "mech": "intercept card:Firewall -> power:Haste only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Firewall"], []], "kings": [null, "Haste"]}, "fen": "8/7p/3Q4/3P3K/8/7P/3P2Pp/5k2 w - - 0 1", "lans": ["!P", "Kh5-h6", "h2-h1=R!H"]},
  {"pair": "card:Firewall|power:Leap", "mech": "intercept card:Firewall -> power:Leap only-off [standing]", "rules": {"hands": [[], ["Firewall"]], "leapUses": 0, "markTurns": 2, "kings": ["Leap", "Leap"]}, "fen": "8/1pp1K1p1/8/2p2BP1/Q2P4/8/3k4/8 w - - 0 1", "lans": ["Qa4-g4", "Kd2-c1", "Bf5-d7", "!P", "g7-g6", "Qg4-a4"]},
  {"pair": "card:Firewall|power:Strike", "mech": "intercept card:Firewall -> power:Strike only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Firewall"]], "kings": ["Strike", null]}, "fen": "4Aa1N/2Q3l1/8/8/4o3/8/2O1k3/Kb2N3 w - - 0 1", "lans": ["Qc7-d6", "!P", "Lg7-b2", "Nh8-f6!"]},
  {"pair": "card:Flight|power:Darkness", "mech": "sequence power:Darkness -> card:Flight result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Flight"], []], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": ["Darkness", "Darkness"]}, "fen": "2n5/1P1p4/8/k7/8/8/8/7K w - - 0 1", "lans": ["b7-a8=Q", "Ka5-b5", "Qa8~f2"]},
  {"pair": "card:Flight|power:March", "mech": "sequence power:March -> card:Flight result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [["Flight"], []], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": ["March", "March"]}, "fen": "5r2/8/1kP5/8/6Kb/2A5/8/8 b - - 0 1", "lans": ["Bh4-e7", "c6-c8=Q", "Rf8-f3", "Qc8~f4"]},
  {"pair": "card:Freeze|power:Darkness", "mech": "intercept card:Freeze -> power:Darkness only-off [standing]", "rules": {"hands": [["Freeze"], []], "kings": ["Darkness", "Darkness"]}, "fen": "6k1/4pL2/1K6/7p/4R3/8/8/8 b - - 0 1", "lans": ["Kg8-f8", "!F:e7", "Lf7-d5", "Kf8-f6"]},
  {"pair": "card:Freeze|power:Leap", "mech": "intercept card:Freeze -> power:Leap only-off [standing]", "rules": {"hands": [[], ["Freeze"]], "leapUses": 0, "kings": ["Leap", null]}, "fen": "6G1/k7/2n5/8/4B1K1/3P4/7r/8 w - - 0 1", "lans": ["Kg4-g5", "!F:e4", "--", "Kg5-f5"]},
  {"pair": "card:Freeze|power:March", "mech": "intercept card:Freeze -> power:March only-off [standing]", "rules": {"marchUses": 1, "hands": [["Freeze"], []], "kings": [null, "March"]}, "fen": "8/8/3K1R2/4R3/7p/8/8/2k5 b - - 0 1", "lans": ["Kc1-b1", "Rf6-g6", "Kb1-b2", "!F:h4", "Kd6-d5", "Kb2-a3"]},
  {"pair": "card:Freeze|power:Sacrifice", "mech": "intercept card:Freeze -> power:Sacrifice only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Freeze"]], "kings": ["Sacrifice", null]}, "fen": "8/1oP5/A7/8/1B2K3/8/1p2k3/B7 w - - 0 1", "lans": ["Aa6-a7", "!F:c7", "b2xa1=N", "Bb4-a5"]},
  {"pair": "card:Haste|power:Darkness", "mech": "co-move both co-move", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["Haste"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-g6!H"]},
  {"pair": "card:Haste|power:DeathTouch", "mech": "intercept power:DeathTouch -> card:Haste only-off", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Haste"], []], "kings": ["DeathTouch", "DeathTouch"]}, "fen": "8/8/8/8/1pK4k/4R1p1/3P4/R4R2 b - - 0 1", "lans": ["Kh4-h5", "Rf1-f6!H"]},
  {"pair": "card:Haste|power:Haste", "mech": "sequence power:Haste -> card:Haste only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Haste"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": ["Haste", null]}, "fen": "8/1P6/2n5/k7/8/8/1P6/7K w - - 0 1", "lans": ["b7-b8=G!H", "--", "Nc6-e5!H"]},
  {"pair": "card:Haste|power:HolyLight", "mech": "intercept power:HolyLight -> card:Haste only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Haste"]], "deathTouchReachPieces": true, "promotionSet": "anyNonKing", "piles": [["Salvation"], ["Salvation"]], "kings": ["HolyLight", null]}, "fen": "8/8/P7/7k/1p6/8/8/1NK5 b - - 0 1", "lans": ["b4-b3", "Kc1-c2", "Kh5-h4!H"]},
  {"pair": "card:Haste|power:IceWall", "mech": "intercept power:IceWall -> card:Haste only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Haste"], []], "kings": [null, "IceWall"]}, "fen": "3R4/5n2/PB6/5K1k/8/2P5/6P1/8 b - - 0 1", "lans": ["!W:f7", "Nf7-h8", "Bb6-d4!H"]},
  {"pair": "card:Haste|power:Leap", "mech": "co-move both co-move", "rules": {"hands": [["Haste"], []], "leapUses": 0, "kings": ["Leap", null]}, "fen": "2K5/8/2s1SB2/4P3/8/8/k7/8 b - - 0 1", "lans": ["Sc6-d5", "Bf6-b2!H"]},
  {"pair": "card:Haste|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Haste result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Haste"], []], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Sacrifice"]}, "fen": "2n5/1P1p4/8/k7/8/8/8/7K w - - 0 1", "lans": ["b7xc8=M", "!S:d7=N", "Mc8xd7!H"]},
  {"pair": "card:Haste|power:Strike", "mech": "sequence card:Haste -> power:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["Haste"], []], "kings": [null, "Strike"]}, "fen": "8/5P2/8/2n5/8/8/8/K6k w - - 0 1", "lans": ["f7-f8=Q!H", "--", "Nc5xf8!"]},
  {"pair": "card:IceWall|power:Darkness", "mech": "intercept card:IceWall -> power:Darkness only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["IceWall"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": ["Darkness", "Darkness"]}, "fen": "2q5/2Q2p2/P7/2k5/1R6/1P5p/7P/K7 b - - 0 1", "lans": ["Kc5-e3", "Ka1-a2", "!W:h3", "Qc8-h8", "Ka2-b1"]},
  {"pair": "card:IceWall|power:Haste", "mech": "intercept card:IceWall -> power:Haste only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["IceWall"]], "kings": ["Haste", null]}, "fen": "B7/7P/1Gr2k2/8/4K3/2M5/8/8 b - - 0 1", "lans": ["!W:c6", "Kf6-e7", "h7-h8=N!H"]},
  {"pair": "card:IceWall|power:Leap", "mech": "intercept card:IceWall -> power:Leap only-off [standing]", "rules": {"hands": [[], ["IceWall"]], "leapUses": 0, "markTurns": 2, "kings": ["Leap", null]}, "fen": "8/2P1Pb2/8/5Q2/1p6/1b6/3K2kp/8 w - - 0 1", "lans": ["Qf5-d7", "!W:f7", "Bb3-a4", "Qd7-f5"]},
  {"pair": "card:IceWall|power:Strike", "mech": "intercept card:IceWall -> power:Strike only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["IceWall"]], "kings": ["Strike", null]}, "fen": "8/7p/3P1p2/p2N4/8/7k/Kp6/3n4 b - - 0 1", "lans": ["!W:a5", "b2-b1=R", "Nd5-h1!"]},
  {"pair": "card:Leap|power:IceWall", "mech": "intercept power:IceWall -> card:Leap only-off [standing]", "rules": {"hands": [["Leap"], []], "markTurns": 2, "kings": [null, "IceWall"]}, "fen": "5Bk1/5p2/8/7p/K1p5/1Q2RP2/2n5/8 w - - 0 1", "lans": ["Re3-c3", "!W:f7", "h5-h4", "Qb3-b1", "!W:h4", "h4-h3", "Rc3-g3!L"]},
  {"pair": "card:Leap|power:March", "mech": "sequence power:March -> card:Leap only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Leap"], []], "kings": ["March", "March"]}, "fen": "8/1r5P/5P2/8/7N/1P6/2k3K1/1N6 w - - 0 1", "lans": ["f6-f8=B", "Kc2-b2", "h7-h8=R", "Rb7-a7", "Nb1-c3"]},
  {"pair": "card:Leap|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Leap result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Leap"], []], "kings": [null, "Sacrifice"]}, "fen": "7k/8/8/3n4/2P1p3/8/4P3/K3R3 w - - 0 1", "lans": ["c4xd5", "!S:e4=N", "Re1xe4!L"]},
  {"pair": "card:March|power:DeathTouch", "mech": "sequence card:March -> power:DeathTouch result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["March"], []], "kings": [null, "DeathTouch"]}, "fen": "8/6k1/5P2/8/8/8/8/K7 w - - 0 1", "lans": ["f6-f8=Q!M", "Kg7*f8"]},
  {"pair": "card:March|power:Haste", "mech": "sequence card:March -> power:Haste result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["March"], []], "kings": [null, "Haste"]}, "fen": "8/8/4nP2/8/8/8/8/K6k w - - 0 1", "lans": ["f6-f8=Q!M", "Ne6xf8!H"]},
  {"pair": "card:March|power:Leap", "mech": "sequence card:March -> power:Leap only-on [creates-or-changes]", "rules": {"hands": [["March"], []], "leapUses": 0, "kings": ["Leap", null]}, "fen": "2K1n3/2a5/3P1P2/1k3pp1/8/8/8/8 b - - 0 1", "lans": ["Kb5-b6", "d6-d8=B!M", "Ne8-d6", "Kc8-d7", "Kb6-a5", "Kd7xd6"]},
  {"pair": "card:March|power:Sacrifice", "mech": "sequence card:March -> power:Sacrifice executed-illegal [creates-or-changes]", "rules": {"hands": [["March"], []], "sacrificeBehind": true, "kings": [null, "Sacrifice"]}, "fen": "k7/8/5P2/7p/2n5/3P4/8/K7 w - - 0 1", "lans": ["d3xc4", "Ka8-b7", "f6-f8=Q!M", "!S:h5=N"]},
  {"pair": "card:March|power:Strike", "mech": "sequence card:March -> power:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["March"], []], "kings": [null, "Strike"]}, "fen": "8/8/5P2/2n5/8/8/8/K6k w - - 0 1", "lans": ["f6-f8=Q!M", "Nc5xf8!"]},
  {"pair": "card:Mimic|power:Darkness", "mech": "sequence power:Darkness -> card:Mimic executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Mimic"], []], "deathTouchReachPieces": true, "promotionSet": "anyNonKing", "piles": [["Salvation"], ["Salvation"]], "kings": ["Darkness", null]}, "fen": "8/1NP5/7P/8/3K4/3p4/6B1/7k b - - 0 1", "lans": ["Kh1xg2", "c7-d8=R", "Kg2-h1", "Nb7-b8!X"]},
  {"pair": "card:Mimic|power:Leap", "mech": "co-move both co-move", "rules": {"hands": [["Mimic"], []], "leapUses": 0, "kings": ["Leap", null]}, "fen": "8/1p3P2/5B1p/Npp5/1P6/P4K2/1q5k/8 w - - 0 1", "lans": ["Na5-c3!X"]},
  {"pair": "card:Mimic|power:March", "mech": "sequence power:March -> card:Mimic executed-illegal [creates-or-changes]", "rules": {"hands": [["Mimic"], []], "kings": ["March", null]}, "fen": "8/8/2PkP1p1/5p2/3K4/8/4P2n/7Q b - - 0 1", "lans": ["g6-g5", "c6-c8=N", "Kd6xe6", "Nc8-d7!X"]},
  {"pair": "card:MirrorB|power:Darkness", "mech": "co-move both co-move", "rules": {"hands": [["MirrorB", "Haste"], []], "markTurns": 2, "kings": ["Darkness", null]}, "fen": "8/8/p4k2/7P/K7/8/2p4n/8 b - - 0 1", "lans": ["c2-c1=Q", "h5-g6!H!Z"]},
  {"pair": "card:MirrorB|power:DeathTouch", "mech": "intercept power:DeathTouch -> card:MirrorB only-off", "rules": {"hands": [[], ["MirrorB", "Rage"]], "kings": [null, "DeathTouch"]}, "fen": "1N3G2/8/4k3/8/4B3/8/6K1/1r6 w - - 0 1", "lans": ["Gf8-f7", "Rb1-b7!A"]},
  {"pair": "card:MirrorB|power:Haste", "mech": "sequence power:Haste -> card:MirrorB executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["MirrorB", "Curse"]], "markTurns": 2, "kings": ["Haste", null]}, "fen": "2n5/1P1p4/8/k7/8/8/8/7K w - - 0 1", "lans": ["b7-b8=B!H", "--", "!C:b8-a8!Z"]},
  {"pair": "card:MirrorB|power:HolyLight", "mech": "intercept power:HolyLight -> card:MirrorB only-off", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["MirrorB", "Rage"]], "deathTouchReachPieces": true, "promotionSet": "anyNonKing", "piles": [["Salvation"], ["Salvation"]], "kings": ["HolyLight", null]}, "fen": "3N4/6M1/5o2/7q/8/3b1mM1/8/L1n1k1KO b - - 0 1", "lans": ["Qh5-h7!A!Z"]},
  {"pair": "card:MirrorB|power:IceWall", "mech": "intercept power:IceWall -> card:MirrorB only-off [standing]", "rules": {"hands": [["MirrorB", "Rage"], []], "kings": [null, "IceWall"]}, "fen": "8/p1r3k1/8/6K1/8/B2G3b/8/7A b - - 0 1", "lans": ["!W:h3", "Kg7-h8", "Gd3-c3!A!Z"]},
  {"pair": "card:MirrorB|power:Leap", "mech": "co-move both co-move", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["MirrorB", "Rage"]], "leapUses": 0, "kings": [null, "Leap"]}, "fen": "8/2P1p3/p1k5/1b6/1K3p2/P3q3/8/6QR w - - 0 1", "lans": ["a3-a4", "a6-a5", "Kb4xa5", "Qe3-e8!A!Z"]},
  {"pair": "card:MirrorB|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:MirrorB result-differs [creates-or-changes]", "rules": {"hands": [["MirrorB", "Curse"], []], "kings": [null, "Sacrifice"]}, "fen": "7k/8/8/3n4/2P1p3/8/8/K3L3 w - - 0 1", "lans": ["Le1-f2", "Nd5-f6", "Lf2xf6", "!S:e4=N", "!C:e4-e5!Z"]},
  {"pair": "card:Mirror|power:Darkness", "mech": "intercept power:Darkness -> card:Mirror only-off", "rules": {"hands": [["Rage"], ["Mirror"]], "kings": [null, "Darkness"]}, "fen": "8/8/1K4k1/8/8/7m/2p5/r2N4 b - - 0 1", "lans": ["Kg6-g7", "Kb6-b5!A", "Kb5-c5", "Ra1-a4!A!Y"]},
  {"pair": "card:Mirror|power:DeathTouch", "mech": "intercept power:DeathTouch -> card:Mirror only-off", "rules": {"hands": [["Mirror"], ["Rage"]], "kings": ["DeathTouch", "DeathTouch"]}, "fen": "A1r5/r3R3/3K4/2An4/6sk/8/7P/8 b - - 0 1", "lans": ["Ra7-a3", "Ac5-b6", "Ra3xa8!A", "Ra8-a4", "Re7-b7!A!Y"]},
  {"pair": "card:Mirror|power:Leap", "mech": "co-move both co-move", "rules": {"hands": [["Mirror"], ["Haste"]], "leapUses": 0, "kings": ["Leap", null]}, "fen": "8/4k3/2A5/6P1/7p/N3K1R1/8/8 b - - 0 1", "lans": ["Ke7-d7!H", "Kd7-e7", "Rg3-g7!H!Y"]},
  {"pair": "card:Mirror|power:March", "mech": "co-move both co-move", "rules": {"hands": [["Mirror"], ["Haste"]], "kings": ["March", null]}, "fen": "8/4k3/2A5/6P1/7p/N3K1R1/8/8 b - - 0 1", "lans": ["Ke7-d7!H", "Kd7-e7", "g5-g7!H!Y"]},
  {"pair": "card:Mirror|power:Mercy", "mech": "co-move both co-move", "rules": {"hands": [["Rage"], ["Mirror"]], "kings": [null, "Mercy"]}, "fen": "8/8/1K4k1/8/8/7m/2p5/r2N4 b - - 0 1", "lans": ["Kg6-g7", "Kb6-b5!A", "Kb5-c5", "Kg7-e5!A!Y"]},
  {"pair": "card:MorphB|power:Darkness", "mech": "sequence power:Darkness -> card:MorphB executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["MorphB"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "7k/8/8/8/K7/2N5/1p6/8 b - - 0 1", "lans": ["b2-a1=S", "Ka4-a3", "!I+:a1=R"]},
  {"pair": "card:MorphB|power:DeathTouch", "mech": "sequence card:MorphB -> power:DeathTouch result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["MorphB"], []], "kings": [null, "DeathTouch"]}, "fen": "8/8/8/4k3/3N4/8/8/K7 w - - 0 1", "lans": ["!I+:d4=R", "Ke5*d4"]},
  {"pair": "card:MorphB|power:Haste", "mech": "sequence card:MorphB -> power:Haste only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["MorphB"]], "kings": ["Haste", null]}, "fen": "4nS2/7K/8/8/7k/8/8/8 w - - 0 1", "lans": ["Sf8-f7", "!I+:e8=G", "Sf7-g8!H"]},
  {"pair": "card:MorphB|power:Leap", "mech": "sequence card:MorphB -> power:Leap only-off [creates-or-changes]", "rules": {"hands": [[], ["MorphB"]], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "8/3n4/8/8/4p2r/3R1k2/3K1s2/8 b - - 0 1", "lans": ["Sf2-e3", "Kd2-c1", "!I+:h4=B", "Rd3-b3", "Kf3-f2"]},
  {"pair": "card:MorphB|power:March", "mech": "sequence power:March -> card:MorphB executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["MorphB"]], "kings": ["March", "March"]}, "fen": "8/8/8/6P1/2K5/2p5/8/4k3 w - - 0 1", "lans": ["Kc4-d4", "c3-c1=Q", "Kd4-e5", "!I+:c1=R"]},
  {"pair": "card:MorphB|power:Strike", "mech": "sequence card:MorphB -> power:Strike only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["MorphB"], []], "kings": [null, "Strike"]}, "fen": "8/B2G4/r7/2k2a2/5sq1/8/7K/4O3 b - - 0 1", "lans": ["Ra6-b6", "!I+:d7=O", "Sf4-f2!"]},
  {"pair": "card:MorphP|power:Darkness", "mech": "sequence power:Darkness -> card:MorphP only-off [creates-or-changes]", "rules": {"hands": [["MorphP"], []], "kings": ["Darkness", "Darkness"]}, "fen": "8/1P6/8/4B3/K4k2/5o2/8/8 b - - 0 1", "lans": ["Kf4-g4", "b7-a8=B", "Of3-f4", "Ka4-b5"]},
  {"pair": "card:MorphP|power:DeathTouch", "mech": "sequence card:MorphP -> power:DeathTouch result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["MorphP"], []], "kings": [null, "DeathTouch"]}, "fen": "8/8/8/4k3/3P4/8/8/K7 w - - 0 1", "lans": ["!IP:d4=N", "Ke5*d4"]},
  {"pair": "card:MorphP|power:Haste", "mech": "sequence card:MorphP -> power:Haste result-differs [creates-or-changes]", "rules": {"hands": [[], ["MorphP"]], "markTurns": 2, "kings": ["Haste", null]}, "fen": "2k5/8/p7/O5b1/5R1l/M7/5Q2/4K3 b - - 0 1", "lans": ["!IP:a6=N", "Oa5>a6-a7!H"]},
  {"pair": "card:MorphP|power:Leap", "mech": "sequence card:MorphP -> power:Leap only-off [creates-or-changes]", "rules": {"hands": [[], ["MorphP"]], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "3B4/1p6/8/r7/7b/8/3K2k1/8 b - - 0 1", "lans": ["Ra5-d5", "Kd2-c3", "b7-b5", "Bd8xh4", "!IP:b5=B", "Bh4-e1", "Kg2-f1"]},
  {"pair": "card:MorphP|power:March", "mech": "sequence card:MorphP -> power:March only-off [creates-or-changes]", "rules": {"hands": [["MorphP"], []], "kings": ["March", "March"]}, "fen": "8/3P4/3gK3/8/3k1P1G/A7/8/8 b - - 0 1", "lans": ["Gd6-e7", "d7-d8=R", "Kd4-c4", "!IP:f4=N", "Kc4-b4", "Ke6-f7"]},
  {"pair": "card:MorphP|power:Sacrifice", "mech": "sequence card:MorphP -> power:Sacrifice executed-illegal [creates-or-changes]", "rules": {"hands": [["MorphP"], []], "sacrificeBehind": true, "kings": [null, "Sacrifice"]}, "fen": "k7/5P2/8/7p/2n5/3P4/8/K7 w - - 0 1", "lans": ["d3xc4", "Ka8-b7", "!IP:f7=N", "!S:h5=N"]},
  {"pair": "card:MorphP|power:Strike", "mech": "sequence card:MorphP -> power:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["MorphP"], []], "kings": [null, "Strike"]}, "fen": "7k/n7/8/8/3P4/8/8/K7 w - - 0 1", "lans": ["!IP:d4=N", "Na7xd4!"]},
  {"pair": "card:MorphS|power:Darkness", "mech": "sequence power:Darkness -> card:MorphS executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [["MorphS"], []], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": ["Darkness", "Darkness"]}, "fen": "5B2/K1p2P2/8/3q4/4P3/P7/8/4k3 w - - 0 1", "lans": ["f7-e8=A", "c7-c6", "!IS:e8<>f8"]},
  {"pair": "card:MorphS|power:March", "mech": "sequence power:March -> card:MorphS executed-illegal [creates-or-changes]", "rules": {"hands": [["MorphS"], []], "kings": ["March", "March"]}, "fen": "8/3K4/2P2k2/5N2/3P4/8/3p4/8 w - - 0 1", "lans": ["c6-c8=Q", "d2-d1=R", "!IS:f5<>c8"]},
  {"pair": "card:Morph|power:Darkness", "mech": "sequence power:Darkness -> card:Morph executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Morph"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "7k/8/8/8/K7/2N5/1p6/8 b - - 0 1", "lans": ["b2-a1=S", "Ka4-a3", "!I:a1=L"]},
  {"pair": "card:Morph|power:DeathTouch", "mech": "sequence card:Morph -> power:DeathTouch result-differs [creates-or-changes]", "rules": {"hands": [["Morph"], []], "piles": [["Salvation"], ["Salvation"]], "kings": [null, "DeathTouch"]}, "fen": "8/8/8/4k3/3N4/8/8/K7 w - - 0 1", "lans": ["!I:d4=R", "Ke5*d4"]},
  {"pair": "card:Morph|power:Haste", "mech": "sequence card:Morph -> power:Haste only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Morph"]], "kings": ["Haste", null]}, "fen": "8/PNp5/k2gP3/6P1/2K1R1p1/8/5q2/8 b - - 0 1", "lans": ["!I:d6=Q", "Re4-d4!H"]},
  {"pair": "card:Morph|power:Leap", "mech": "sequence card:Morph -> power:Leap only-off [creates-or-changes]", "rules": {"hands": [[], ["Morph"]], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "1r6/8/4k1B1/3p1r2/7b/4G3/8/3K4 b - - 0 1", "lans": ["!I:f5=M", "Ge3-f3", "Rb8-b4"]},
  {"pair": "card:Morph|power:March", "mech": "sequence power:March -> card:Morph executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Morph"]], "kings": ["March", "March"]}, "fen": "8/1kPR4/1Q4p1/8/6K1/6p1/8/8 b - - 0 1", "lans": ["Kb7xb6", "Kg4-h4", "g3-g1=Q", "Rd7-h7", "!I:g1=A"]},
  {"pair": "card:Morph|power:Strike", "mech": "sequence card:Morph -> power:Strike only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Morph"], []], "kings": [null, "Strike"]}, "fen": "8/B2G4/r7/2k2a2/5sq1/8/7K/4O3 b - - 0 1", "lans": ["Ra6-b6", "!I:d7=Q", "Sf4-f2!"]},
  {"pair": "card:RageB|power:Darkness", "mech": "co-move both co-move", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["RageB"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-g6!B"]},
  {"pair": "card:RageB|power:Haste", "mech": "sequence card:RageB -> power:Haste only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["RageB"], []], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Haste"]}, "fen": "8/1P6/3l4/k7/8/8/8/7K w - - 0 1", "lans": ["b7-b8=S!B", "--", "Ld6-d3!H"]},
  {"pair": "card:RageB|power:Leap", "mech": "co-move both co-move", "rules": {"hands": [[], ["RageB"]], "leapUses": 0, "kings": [null, "Leap"]}, "fen": "K7/8/8/8/3O1p1k/6b1/8/8 w - - 0 1", "lans": ["Od4-c4", "Bg3-b8!B"]},
  {"pair": "card:RageB|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:RageB result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["RageB"], []], "kings": [null, "Sacrifice"]}, "fen": "1N6/8/8/6k1/8/8/Ksp5/4r3 w - - 0 1", "lans": ["Ka2xb2", "!S:c2=S", "Kb2xc2!B"]},
  {"pair": "card:Rage|power:Darkness", "mech": "co-move both co-move", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["Rage"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-g6!A"]},
  {"pair": "card:Rage|power:Haste", "mech": "sequence power:Haste -> card:Rage only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Rage"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": ["Haste", null]}, "fen": "8/1P6/2n5/k7/8/8/1P6/7K w - - 0 1", "lans": ["b7-b8=G!H", "--", "Nc6-e5!A"]},
  {"pair": "card:Rage|power:HolyLight", "mech": "intercept power:HolyLight -> card:Rage only-off [standing]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Rage"]], "deathTouchReachPieces": true, "promotionSet": "anyNonKing", "piles": [["Salvation"], ["Salvation"]], "kings": ["HolyLight", null]}, "fen": "8/8/P7/7k/1p6/8/8/1NK5 b - - 0 1", "lans": ["b4-b3", "Kc1-c2", "Kh5-h4!A"]},
  {"pair": "card:Rage|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Rage result-differs [creates-or-changes]", "rules": {"hands": [[], ["Rage"]], "kings": ["Sacrifice", null]}, "fen": "8/5Pk1/3n4/1P4K1/1p2N3/8/3p4/8 w - - 0 1", "lans": ["Kg5-g4", "Nd6xe4", "!S:f7=N", "Kg7xf7!A"]},
  {"pair": "card:Rage|power:Strike", "mech": "sequence card:Rage -> power:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["Rage"], []], "kings": [null, "Strike"]}, "fen": "8/5P2/8/2n5/8/8/8/K6k w - - 0 1", "lans": ["f7-f8=Q!A", "--", "Nc5xf8!"]},
  {"pair": "card:Rally|power:Darkness", "mech": "co-move both co-move", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["Rally"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-g6!J"]},
  {"pair": "card:Rally|power:DeathTouch", "mech": "sequence card:Rally -> power:DeathTouch result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["Rally"], []], "kings": [null, "DeathTouch"]}, "fen": "8/5Pk1/8/8/8/8/8/K7 w - - 0 1", "lans": ["f7-f8=Q!J", "--", "Kg7*f8"]},
  {"pair": "card:Rally|power:Haste", "mech": "sequence card:Rally -> power:Haste only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Rally"], []], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Haste"]}, "fen": "8/1P6/3l4/k7/8/8/8/7K w - - 0 1", "lans": ["b7-b8=S!J", "Kh1-g2", "Ld6-d3!H"]},
  {"pair": "card:Rally|power:Leap", "mech": "co-move both co-move", "rules": {"hands": [["Rally"], []], "leapUses": 0, "kings": ["Leap", null]}, "fen": "8/4k3/8/8/2P3pp/2RK4/7B/8 b - - 0 1", "lans": ["Ke7-e6", "Rc3-c6!J"]},
  {"pair": "card:Rally|power:Sacrifice", "mech": "sequence card:Rally -> power:Sacrifice executed-illegal [creates-or-changes]", "rules": {"hands": [["Rally"], []], "sacrificeBehind": true, "kings": [null, "Sacrifice"]}, "fen": "k7/5P2/8/7p/2n5/3P4/8/K7 w - - 0 1", "lans": ["d3xc4", "Ka8-b7", "f7-f8=Q!J", "--", "!S:h5=N"]},
  {"pair": "card:Rally|power:Strike", "mech": "sequence card:Rally -> power:Strike only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Rally"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": ["Strike", null]}, "fen": "7k/8/8/8/K7/8/1p1P4/2N5 b - - 0 1", "lans": ["b2-b1=G!J", "Kh8-g8", "Nc1-c7!"]},
  {"pair": "card:Sacrifice|power:Darkness", "mech": "sequence card:Sacrifice -> power:Darkness only-off [creates-or-changes]", "rules": {"hands": [["Sacrifice"], []], "kings": ["Darkness", null]}, "fen": "8/P7/k7/3K4/pn6/2pNB1p1/8/8 w - - 0 1", "lans": ["Kd5-d4", "Nb4xd3", "!S:a7=N", "Nd3-e5", "Na7-b5"]},
  {"pair": "card:Sacrifice|power:DeathTouch", "mech": "sequence card:Sacrifice -> power:DeathTouch result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["Sacrifice"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": ["DeathTouch", "DeathTouch"]}, "fen": "8/4r3/2pK2P1/8/8/1r1Pk3/P5P1/b3b3 w - - 0 1", "lans": ["Kd6*e7", "!S:c6=R", "Kd6*c6"]},
  {"pair": "card:Sacrifice|power:Freeze", "mech": "intercept power:Freeze -> card:Sacrifice only-off [standing]", "rules": {"hands": [["Sacrifice"], []], "kings": [null, "Freeze"]}, "fen": "6R1/1bb2P2/8/7K/k1O1p3/G7/5l2/8 w - - 0 1", "lans": ["Rg8-g1", "Lf2-d2", "Oc4-d3", "!F:f7", "e4xd3", "Rg1-g5"]},
  {"pair": "card:Sacrifice|power:Haste", "mech": "sequence card:Sacrifice -> power:Haste result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Sacrifice"], []], "kings": [null, "Haste"]}, "fen": "k7/8/8/8/3P4/1N6/3n4/7K b - - 0 1", "lans": ["Nd2xb3", "!S:d4=N", "Nb3xd4!H"]},
  {"pair": "card:Sacrifice|power:Leap", "mech": "sequence card:Sacrifice -> power:Leap only-off [creates-or-changes]", "rules": {"hands": [[], ["Sacrifice"]], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "2k5/8/4K3/8/1r1p4/8/3O4/q7 b - - 0 1", "lans": ["Qa1-e5", "Ke6xe5", "Kc8-c7", "Od2-c1", "!S:d4=Q", "Ke5-f5", "Qd4-d5"]},
  {"pair": "card:Sacrifice|power:March", "mech": "sequence card:Sacrifice -> power:March only-off [creates-or-changes]", "rules": {"hands": [[], ["Sacrifice"]], "kings": ["March", "March"]}, "fen": "8/2sK4/Rp2P2k/8/4R3/8/1bG5/8 w - - 0 1", "lans": ["Kd7xc7", "!S:b6=S", "Kc7-d8", "Bb2-a3"]},
  {"pair": "card:Sacrifice|power:Strike", "mech": "sequence card:Sacrifice -> power:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Sacrifice"], []], "kings": [null, "Strike"]}, "fen": "k7/8/8/3P4/8/1N6/3n4/7K b - - 0 1", "lans": ["Nd2xb3", "!S:d5=N", "Nb3xd5!"]},
  {"pair": "card:Salvation|power:Darkness", "mech": "sequence card:Salvation -> power:Darkness only-off [creates-or-changes]", "rules": {"hands": [[], ["Salvation"]], "kings": [null, "Darkness"]}, "fen": "3M4/n7/5k2/8/3P3M/8/4p3/3K4 b - - 0 1", "lans": ["e2-e1=R", "Kd1xe1", "R@f8!R", "Ke1-e2", "Rf8-g8"]},
  {"pair": "card:Salvation|power:DeathTouch", "mech": "sequence card:Salvation -> power:DeathTouch only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Salvation"]], "kings": ["DeathTouch", "DeathTouch"]}, "fen": "o1ak4/7K/6l1/3N4/8/6a1/8/3m1B1O w - - 0 1", "lans": ["Bf1-a6", "Md1-e2", "Nd5-c3", "Oa8-b8", "Ba6xe2", "M@h8!R", "Kh7-h6"]},
  {"pair": "card:Salvation|power:Freeze", "mech": "sequence card:Salvation -> power:Freeze executed-illegal [creates-or-changes]", "rules": {"hands": [["Salvation"], []], "kings": [null, "Freeze"]}, "fen": "3B4/8/5P2/8/R1s5/4S3/1p6/1k4K1 w - - 0 1", "lans": ["Ra4-a1", "Kb1xa1", "R@d1!R", "b2-b1=N", "f6-f7", "!F:d1"]},
  {"pair": "card:Salvation|power:Haste", "mech": "sequence card:Salvation -> power:Haste only-off [creates-or-changes]", "rules": {"hands": [[], ["Salvation"]], "kings": ["Haste", null]}, "fen": "4R2o/1r2A3/4K3/3o4/8/8/5k2/5r2 w - - 0 1", "lans": ["Ke6xd5", "O@g8!R", "Re8-b8!H"]},
  {"pair": "card:Salvation|power:Leap", "mech": "sequence card:Salvation -> power:Leap only-on [creates-or-changes]", "rules": {"hands": [[], ["Salvation"]], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "8/4p1k1/4P2N/8/6p1/1B6/2K1p2B/2b5 b - - 0 1", "lans": ["Bc1-f4", "Bh2xf4", "Kg7-f8", "Bf4-e5", "B@d8!R", "Kc2-b1", "Bd8-b6"]},
  {"pair": "card:Salvation|power:March", "mech": "sequence card:Salvation -> power:March only-off [creates-or-changes]", "rules": {"hands": [[], ["Salvation"]], "markTurns": 2, "kings": ["March", "March"]}, "fen": "8/8/2P2p2/3p2kR/K7/2r2P2/8/6Q1 b - - 0 1", "lans": ["Kg5-f4", "Qg1-b1", "Rc3-b3", "Ka4xb3", "R@c8!R", "Rh5-h7"]},
  {"pair": "card:Salvation|power:Mercy", "mech": "sequence card:Salvation -> power:Mercy only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["Salvation"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": ["Mercy", null]}, "fen": "2K5/4B3/1k1b4/q2P4/8/1nP5/7N/8 b - - 0 1", "lans": ["Nb3-d4", "c3xd4", "N@d8!R", "Be7-g5"]},
  {"pair": "card:Salvation|power:Sacrifice", "mech": "sequence card:Salvation -> power:Sacrifice executed-illegal [creates-or-changes]", "rules": {"hands": [["Salvation"], []], "sacrificeBehind": true, "kings": [null, "Sacrifice"]}, "fen": "k7/8/8/7p/8/1N6/P2n4/K7 b - - 0 1", "lans": ["Nd2xb3", "a2xb3", "Ka8-b7", "N@c1!R", "!S:h5=N"]},
  {"pair": "card:Salvation|power:Strike", "mech": "sequence card:Salvation -> power:Strike only-off [creates-or-changes]", "rules": {"hands": [["Salvation"], []], "kings": [null, "Strike"]}, "fen": "8/1b1s4/4M3/K7/8/p4N2/8/4k1OB b - - 0 1", "lans": ["Bb7xf3", "N@d1!R", "Bf3-f8!"]},
  {"pair": "card:SkyLift|power:Darkness", "mech": "sequence power:Darkness -> card:SkyLift executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [["SkyLift"], []], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": ["Darkness", "Darkness"]}, "fen": "5B2/K1p2P2/8/3q4/4P3/P7/8/4k3 w - - 0 1", "lans": ["f7-e8=A", "c7-c6", "!K:e8<>f8"]},
  {"pair": "card:SkyLift|power:March", "mech": "sequence power:March -> card:SkyLift executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["SkyLift"]], "kings": [null, "March"]}, "fen": "7N/8/k2K4/8/1p3p2/4p3/1m6/8 w - - 0 1", "lans": ["Kd6-c6", "Mb2-c3", "Kc6-d5", "e3-e1=B", "Nh8-f7", "!K:e1<>c3"]},
  {"pair": "card:Spawn2|power:Darkness", "mech": "sequence card:Spawn2 -> power:Darkness only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["Spawn2"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-h7", "Ra8-c8", "P@a7,b7!S2", "Rc8-c1", "Re1-e2"]},
  {"pair": "card:Spawn2|power:DeathTouch", "mech": "sequence card:Spawn2 -> power:DeathTouch only-on [creates-or-changes]", "rules": {"hands": [["Spawn2"], []], "kings": ["DeathTouch", "DeathTouch"]}, "fen": "6A1/N7/1p6/8/6Pk/3n4/5K2/7o w - - 0 1", "lans": ["Kf2-f1", "Nd3-e5", "P@f2,h2!S2", "Kh4-h3"]},
  {"pair": "card:Spawn2|power:Freeze", "mech": "sequence card:Spawn2 -> power:Freeze executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["Spawn2"]], "kings": ["Freeze", null]}, "fen": "1k5g/8/8/8/1K2P3/8/8/2S5 b - - 0 1", "lans": ["Gh8-g8", "Sc1-d1", "P@d7,f7!S2", "!F:d7"]},
  {"pair": "card:Spawn2|power:Haste", "mech": "sequence card:Spawn2 -> power:Haste only-off [creates-or-changes]", "rules": {"hands": [[], ["Spawn2"]], "kings": ["Haste", null]}, "fen": "2l2B2/8/8/8/K3k3/7b/8/8 b - - 0 1", "lans": ["P@f7,g7!S2", "Bf8-e7!H"]},
  {"pair": "card:Spawn2|power:Leap", "mech": "sequence card:Spawn2 -> power:Leap act-lost [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Spawn2"], []], "leapUses": 0, "kings": ["Leap", "Leap"]}, "fen": "8/8/m7/4Q3/3n4/8/5k2/K7 b - - 0 1", "lans": ["Ma6-b7", "P@e2,g2!S2", "Kf2-g1", "Qe5-e1", "Kg1-h2", "Qe1-e4"]},
  {"pair": "card:Spawn2|power:March", "mech": "sequence card:Spawn2 -> power:March only-off [creates-or-changes]", "rules": {"marchUses": 1, "hands": [[], ["Spawn2"]], "kings": ["March", null]}, "fen": "2s2S2/4p2p/1P6/1k6/8/4A1Q1/3K1p2/8 b - - 0 1", "lans": ["P@b7,f7!S2", "Sf8-e8"]},
  {"pair": "card:Spawn2|power:Mercy", "mech": "sequence card:Spawn2 -> power:Mercy only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Spawn2"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Mercy"]}, "fen": "5O2/8/8/8/k7/B7/7K/4r3 w - - 0 1", "lans": ["Ba3-b4", "Ka4-b5", "Bb4xe1", "P@b7,e7!S2", "Of8-g7", "Kb5-a6"]},
  {"pair": "card:Spawn2|power:Strike", "mech": "sequence card:Spawn2 -> power:Strike only-off [creates-or-changes]", "rules": {"hands": [[], ["Spawn2"]], "kings": ["Strike", null]}, "fen": "1n6/8/5rb1/6KM/QM4R1/8/4k3/1o6 w - - 0 1", "lans": ["Mb4-b5", "P@a7,b7!S2", "Mb5-e5!"]},
  {"pair": "card:SpawnK2|power:Darkness", "mech": "sequence card:SpawnK2 -> power:Darkness only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["SpawnK2"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-h7", "Ra8-c8", "P@g6,g7!SK2", "Nh5-g3", "Re1-d1"]},
  {"pair": "card:SpawnK2|power:DeathTouch", "mech": "sequence card:SpawnK2 -> power:DeathTouch executed-illegal [creates-or-changes]", "rules": {"hands": [[], ["SpawnK2"]], "kings": ["DeathTouch", null]}, "fen": "1mk5/n6L/3p4/2Kb1P2/8/8/8/8 w - - 0 1", "lans": ["Kc5-b6", "Kc8-d7", "Lh7-h4", "P@c7,e7!SK2", "Kb6*c7"]},
  {"pair": "card:SpawnK2|power:Flight", "mech": "sequence card:SpawnK2 -> power:Flight only-off [creates-or-changes]", "rules": {"hands": [["SpawnK2"], []], "kings": [null, "Flight"]}, "fen": "8/2n1k3/4a3/8/5K2/8/4G3/8 w - - 0 1", "lans": ["P@f3,e5!SK2", "Ae6~a5"]},
  {"pair": "card:SpawnK2|power:Freeze", "mech": "sequence card:SpawnK2 -> power:Freeze only-on [creates-or-changes]", "rules": {"hands": [[], ["SpawnK2"]], "kings": ["Freeze", null]}, "fen": "8/2A5/6k1/A7/6K1/8/5S2/g7 w - - 0 1", "lans": ["Ac7-b8", "P@f7,h7!SK2", "!F:a1"]},
  {"pair": "card:SpawnK2|power:Haste", "mech": "sequence card:SpawnK2 -> power:Haste only-off [creates-or-changes]", "rules": {"hands": [[], ["SpawnK2"]], "kings": ["Haste", null]}, "fen": "8/8/4k2K/a1P5/8/5R2/2M5/8 b - - 0 1", "lans": ["P@f6,e7!SK2", "Rf3-f4!H"]},
  {"pair": "card:SpawnK2|power:Leap", "mech": "sequence card:SpawnK2 -> power:Leap act-lost [creates-or-changes]", "rules": {"hands": [["SpawnK2"], []], "leapUses": 0, "kings": ["Leap", null]}, "fen": "8/4p3/8/8/8/8/R1k1K3/8 b - - 0 1", "lans": ["Kc2-c3", "P@d2,f2!SK2", "Kc3-b3", "Ke2-e3", "e7-e5", "Ra2-e2"]},
  {"pair": "card:SpawnK2|power:March", "mech": "sequence card:SpawnK2 -> power:March only-on [creates-or-changes]", "rules": {"hands": [[], ["SpawnK2"]], "kings": [null, "March"]}, "fen": "8/7m/4P3/3k2n1/1P3G2/8/7S/5K2 w - - 0 1", "lans": ["Kf1-e1", "P@d4,e5!SK2", "Gf4-f5", "Mh7-g6"]},
  {"pair": "card:SpawnK2|power:Mercy", "mech": "sequence card:SpawnK2 -> power:Mercy only-off [creates-or-changes]", "rules": {"hands": [["SpawnK2"], []], "kings": ["Mercy", null]}, "fen": "7n/2n4o/1k6/A7/8/3P4/1K6/7B w - - 0 1", "lans": ["P@a3,c3!SK2", "Oh7-g8", "Bh1-e4", "Nc7-e6", "Kb2-a1", "Ne6-d8", "Aa5-a4"]},
  {"pair": "card:SpawnK2|power:Strike", "mech": "sequence card:SpawnK2 -> power:Strike only-off [creates-or-changes]", "rules": {"hands": [["SpawnK2"], []], "kings": [null, "Strike"]}, "fen": "7K/2M5/4n3/8/2pP1b2/6k1/5L1O/8 b - - 0 1", "lans": ["Kg3-h4", "Oh2-g3", "Bf4xg3", "P@g7,h7!SK2", "Bg3-d3!"]},
  {"pair": "card:SpawnK|power:Darkness", "mech": "sequence card:SpawnK -> power:Darkness only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["SpawnK"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "6k1/8/8/1K5N/3L1O2/8/R6B/4r3 w - - 0 1", "lans": ["Ra2-a8", "Kg8-h7", "Ra8-c8", "P@h6!SK", "Nh5-g3", "Re1-d1"]},
  {"pair": "card:SpawnK|power:DeathTouch", "mech": "sequence card:SpawnK -> power:DeathTouch only-on [creates-or-changes]", "rules": {"hands": [["SpawnK"], []], "kings": [null, "DeathTouch"]}, "fen": "8/7O/5b2/8/8/3pk1K1/6R1/1B6 b - - 0 1", "lans": ["Bf6-d4", "P@f3!SK", "Bd4-h8"]},
  {"pair": "card:SpawnK|power:Flight", "mech": "sequence card:SpawnK -> power:Flight only-off [creates-or-changes]", "rules": {"hands": [[], ["SpawnK"]], "kings": ["Flight", null]}, "fen": "5o2/8/7m/8/r7/b4P2/1RKQP3/6k1 b - - 0 1", "lans": ["P@g2!SK", "Rb2~e1"]},
  {"pair": "card:SpawnK|power:Freeze", "mech": "sequence card:SpawnK -> power:Freeze only-on [creates-or-changes]", "rules": {"hands": [[], ["SpawnK"]], "kings": ["Freeze", null]}, "fen": "7Q/7K/8/2k5/5P2/N4P2/p7/8 b - - 0 1", "lans": ["P@b6!SK", "!F:a2"]},
  {"pair": "card:SpawnK|power:Haste", "mech": "sequence card:SpawnK -> power:Haste only-off [creates-or-changes]", "rules": {"hands": [["SpawnK"], []], "kings": [null, "Haste"]}, "fen": "8/2p3L1/3l4/6K1/8/8/2m5/1k6 w - - 0 1", "lans": ["P@f4!SK", "Mc2-b2!H"]},
  {"pair": "card:SpawnK|power:Leap", "mech": "sequence card:SpawnK -> power:Leap only-on [creates-or-changes]", "rules": {"hands": [["SpawnK"], []], "leapUses": 1, "kings": [null, "Leap"]}, "fen": "7r/5k2/8/8/1p1pA3/4NS2/1K6/8 b - - 0 1", "lans": ["d4xe3", "P@b3!SK", "Rh8-h3", "Sf3-f4", "Rh3-d3!L"]},
  {"pair": "card:SpawnK|power:March", "mech": "sequence card:SpawnK -> power:March only-on [creates-or-changes]", "rules": {"hands": [["SpawnK"], []], "kings": ["March", null]}, "fen": "8/4B3/8/3r3r/8/6K1/8/5k2 w - - 0 1", "lans": ["P@h3!SK", "Rd5-d7", "Kg3-f4", "Rh5-e5", "Kf4-g3"]},
  {"pair": "card:SpawnK|power:Mercy", "mech": "sequence card:SpawnK -> power:Mercy only-off [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "strikePawns": true, "hands": [[], ["SpawnK"]], "guardCaptures": "any", "guardCaptureLimit": 1, "promotionSet": "anyNonKing", "kings": ["Mercy", "Mercy"]}, "fen": "5b2/2l5/1B6/P2K4/4P3/1k2R3/8/8 b - - 0 1", "lans": ["Kb3-c4", "Kd5-d7", "P@d5!SK", "Bb6xc7"]},
  {"pair": "card:SpawnK|power:Strike", "mech": "sequence card:SpawnK -> power:Strike only-off [creates-or-changes]", "rules": {"hands": [["SpawnK"], []], "kings": [null, "Strike"]}, "fen": "8/1q1a4/7B/p6p/4K3/6B1/1O6/5k2 w - - 0 1", "lans": ["P@d5!SK", "Ad7-f7!"]},
  {"pair": "card:Spawn|power:Darkness", "mech": "sequence card:Spawn -> power:Darkness only-on [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Spawn"]], "kings": ["Darkness", "Darkness"]}, "fen": "7k/8/8/3n4/2P1p3/8/8/K3R3 w - - 0 1", "lans": ["c4-c5", "P@f7!S", "c5-d6", "e4-e3"]},
  {"pair": "card:Spawn|power:DeathTouch", "mech": "sequence card:Spawn -> power:DeathTouch executed-illegal [creates-or-changes]", "rules": {"hands": [["Spawn"], []], "kings": [null, "DeathTouch"]}, "fen": "5n2/4M3/5B2/8/2K5/1B6/1k5p/4g3 b - - 0 1", "lans": ["Kb2-b1", "P@b2!S", "Kb1*b2"]},
  {"pair": "card:Spawn|power:Freeze", "mech": "sequence card:Spawn -> power:Freeze only-on [creates-or-changes]", "rules": {"hands": [[], ["Spawn"]], "kings": ["Freeze", null]}, "fen": "7K/8/6R1/8/s4n2/4k3/8/8 b - - 0 1", "lans": ["P@b7!S", "!F:a4"]},
  {"pair": "card:Spawn|power:Haste", "mech": "sequence card:Spawn -> power:Haste only-off [creates-or-changes]", "rules": {"hands": [["Spawn"], []], "kings": [null, "Haste"]}, "fen": "1o2K3/8/R6o/5k2/8/7S/8/mR1o4 w - - 0 1", "lans": ["P@a2!S", "Od1-e2!H"]},
  {"pair": "card:Spawn|power:Leap", "mech": "sequence card:Spawn -> power:Leap only-off [creates-or-changes]", "rules": {"hands": [["Spawn"], []], "leapUses": 1, "kings": [null, "Leap"]}, "fen": "K7/8/4g3/6G1/2k5/2pP4/2r3p1/8 b - - 0 1", "lans": ["Kc4-d5", "P@f2!S", "Rc2-c4!L"]},
  {"pair": "card:Spawn|power:March", "mech": "sequence card:Spawn -> power:March only-off [creates-or-changes]", "rules": {"hands": [[], ["Spawn"]], "kings": ["March", "March"]}, "fen": "5K1k/1O6/R3P3/5R2/5p2/8/8/8 b - - 0 1", "lans": ["P@e7!S", "Ra6-c6"]},
  {"pair": "card:Spawn|power:Mercy", "mech": "sequence card:Spawn -> power:Mercy only-off [creates-or-changes]", "rules": {"hands": [[], ["Spawn"]], "markTurns": 2, "kings": ["Mercy", "Mercy"]}, "fen": "1k6/8/R5p1/5N2/8/8/5K1P/B7 w - - 0 1", "lans": ["Kf2-g1", "P@d7!S", "Kg1-g3", "Kb8-b7", "Nf5-d4", "d7-d5"]},
  {"pair": "card:Spawn|power:Strike", "mech": "sequence card:Spawn -> power:Strike only-off [creates-or-changes]", "rules": {"hands": [[], ["Spawn"]], "kings": ["Strike", null]}, "fen": "7K/8/6R1/8/s4n2/4k3/8/8 b - - 0 1", "lans": ["P@b7!S", "Rg6-c6", "Sa4-b4", "Rc6-d5!"]},
  {"pair": "card:Strike|power:Darkness", "mech": "sequence power:Darkness -> card:Strike executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Strike"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": [null, "Darkness"]}, "fen": "7k/8/8/8/K7/2N5/1p6/8 b - - 0 1", "lans": ["b2-a1=S", "Ka4-a3", "Sa1-e1!"]},
  {"pair": "card:Strike|power:Haste", "mech": "sequence power:Haste -> card:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["Strike"], []], "kings": [null, "Haste"]}, "fen": "7k/8/8/8/K3N3/8/1p6/8 b - - 0 1", "lans": ["b2-b1=Q!H", "--", "Ne4xb1!"]},
  {"pair": "card:Strike|power:HolyLight", "mech": "intercept power:HolyLight -> card:Strike only-off", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Strike"], []], "deathTouchReachPieces": true, "promotionSet": "anyNonKing", "piles": [["Salvation"], ["Salvation"]], "kings": [null, "HolyLight"]}, "fen": "8/1P6/1r6/k7/8/8/8/7K w - - 0 1", "lans": ["b7-b8=A", "Ka5-a6", "Ab8-d8!"]},
  {"pair": "card:Strike|power:March", "mech": "sequence power:March -> card:Strike executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Strike"], []], "kings": ["March", "March"]}, "fen": "8/1n6/KP6/1G4p1/8/6n1/8/4k3 b - - 0 1", "lans": ["Nb7-a5", "b6-b8=B", "Ng3-e4", "Bb8-h8!"]},
  {"pair": "card:Strike|power:Mercy", "mech": "intercept power:Mercy -> card:Strike only-off", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Strike"]], "sacrificeBehind": true, "promotionSet": "anyNonKing", "kings": ["Mercy", null]}, "fen": "G7/B5o1/K6s/8/4m3/7k/5b1p/8 b - - 0 1", "lans": ["Og7-e7!"]},
  {"pair": "card:Strike|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Strike result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Strike"]], "kings": ["Sacrifice", null]}, "fen": "7k/8/8/8/K7/8/1p1P4/2N5 b - - 0 1", "lans": ["b2xc1=R", "!S:d2=N", "Rc1xd2!"]},
  {"pair": "card:Vault|power:Darkness", "mech": "sequence power:Darkness -> card:Vault executed-illegal [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [[], ["Vault"]], "kings": [null, "Darkness"]}, "fen": "7k/8/8/8/K7/2N5/1p6/8 b - - 0 1", "lans": ["Kh8-g7", "Nc3-e4", "b2-a1=B", "Ka4-b3", "Ba1-h8!V"]},
  {"pair": "card:Vault|power:Haste", "mech": "sequence power:Haste -> card:Vault result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "piles": [["Salvation"], ["Salvation"]], "hands": [["Vault"], []], "kings": [null, "Haste"]}, "fen": "7k/8/8/8/K7/8/1p6/3NR3 b - - 0 1", "lans": ["b2-b1=Q!H", "--", "Re1xb1!V"]},
  {"pair": "card:Vault|power:HolyLight", "mech": "intercept power:HolyLight -> card:Vault only-off", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Vault"], []], "kings": [null, "HolyLight"]}, "fen": "a6N/3Q3o/2B5/7K/4Q3/8/4k1o1/2o4n b - - 0 1", "lans": ["Ke2-f2", "Qe4xa8!V"]},
  {"pair": "card:Vault|power:IceWall", "mech": "intercept power:IceWall -> card:Vault only-off [standing]", "rules": {"hands": [[], ["Vault"]], "kings": ["IceWall", null]}, "fen": "8/5K1l/O3B1P1/1a6/N7/rr6/8/1k6 b - - 0 1", "lans": ["Lh7-h8", "!W:a6", "Be6-d7", "Ra3-e3!V"]},
  {"pair": "card:Vault|power:March", "mech": "sequence power:March -> card:Vault executed-illegal [creates-or-changes]", "rules": {"hands": [["Vault"], []], "kings": ["March", null]}, "fen": "K7/8/1P6/1S6/7k/8/1g5P/8 b - - 0 1", "lans": ["Gb2-c1", "b6-b8=Q", "Gc1-b1", "Qb8-b4!V"]},
  {"pair": "card:Vault|power:Sacrifice", "mech": "sequence power:Sacrifice -> card:Vault result-differs [creates-or-changes]", "rules": {"hasteCaptures": true, "strikeCaptures": true, "hands": [["Vault"], []], "kings": [null, "Sacrifice"]}, "fen": "7k/8/8/3n4/2P1p3/8/4P3/K3R3 w - - 0 1", "lans": ["c4xd5", "!S:e4=N", "Re1xe4!V"]},
];
// SETUPS-END

// --- The counting hits ----------------------------------------------------------------------------

/**
 * The counting hits of a verdict (empty when it is not covered). This builder once refused sequence
 * hits that rested on a mark slot X's act did not set (a Flight while a two-turn ward counts down).
 * `sequenceState` in causal.ts now counts a mark slot only for a mark tag in the mover's own slot, so
 * the verdict no longer gives such hits and the guard is gone.
 */
export const soundHits = (_api: Api, _sc: CausalScenario, v: CausalVerdict): Hit[] =>
  v.covered ? v.hits.filter(h => h.counts) : [];

// --- The store --------------------------------------------------------------------------------------

export interface CpRow {
  pair: string;
  /** `witness` (a stored witness, converted) or `setup` (a row of `SETUPS`). */
  source: 'witness' | 'setup';
  scenario: CausalScenario;
  class: string;
  direction: string;
  tags: string[];
}
export interface CpStore { family: 'CxP'; rows: CpRow[] }

/**
 * Rebuild the store: every CxP stored witness that the verdict covers, then every set-up of a pair
 * still open. A set-up that does not cover its pair throws (it never drops out quietly).
 */
export function buildCpStore(api: Api): CpStore {
  const universe = new Map(pairUniverse(api).filter(p => p.kind === 'CxP').map(p => [p.id, p.items] as const));
  const rows = new Map<string, CpRow>();
  const row = (pair: string, source: CpRow['source'], sc: CausalScenario, h: Hit): CpRow =>
    ({ pair, source, scenario: JSON.parse(canon(sc)) as CausalScenario, class: h.class, direction: h.direction, tags: h.tags });
  for (const w of readWitnesses()) {
    if (w.family !== 'CxP' || rows.has(w.pair)) continue;
    const sc = fromWitness(w.scenario, w.plyIndex);
    const h = soundHits(api, sc, causalVerdict(api, sc, w.items[0], w.items[1]))[0];
    if (h) rows.set(w.pair, row(w.pair, 'witness', sc, h));
  }
  for (const s of SETUPS) {
    const items = universe.get(s.pair);
    if (!items) throw new Error(`${s.pair}: not a CxP pair`);
    if (rows.has(s.pair)) throw new Error(`${s.pair}: a set-up for a pair the stored witnesses cover`);
    const sc = buildScenario(api, setupRules(s.rules), s.fen, s.lans);
    if (sc.prefix.length > 6) throw new Error(`${s.pair}: prefix of ${sc.prefix.length} plies`);
    const v = causalVerdict(api, sc, items[0], items[1]);
    const h = soundHits(api, sc, v)[0];
    if (!h) throw new Error(`${s.pair}: the set-up is not covered (${v.reasons.slice(-3).join('; ')})`);
    rows.set(s.pair, row(s.pair, 'setup', sc, h));
  }
  return { family: 'CxP', rows: [...rows.values()].sort((a, b) => (a.pair < b.pair ? -1 : a.pair > b.pair ? 1 : 0)) };
}

/** The store as file text: one row per line, canonical keys. */
export const storeText = (s: CpStore): string =>
  `{"family":"CxP","rows":[\n${s.rows.map(r => canon(r)).join(',\n')}\n]}\n`;

async function main(): Promise<void> {
  const { api } = await loadEngine();
  if (process.argv.includes('--write')) {
    const t0 = performance.now();
    const store = buildCpStore(api);
    writeFileSync(CP_STORE_FILE, storeText(store));
    console.log(`wrote ${store.rows.length} rows in ${((performance.now() - t0) / 1000).toFixed(2)} s`);
    return;
  }
  const i = process.argv.indexOf('--search');
  if (i >= 0) {
    const want = JSON.parse(readFileSync(process.argv[i + 1], 'utf8')) as string[];
    const tries = Number(process.argv[i + 2] ?? 300), seed = Number(process.argv[i + 3] ?? 1);
    const universe = new Map(pairUniverse(api).filter(p => p.kind === 'CxP').map(p => [p.id, p.items] as const));
    for (const pair of want) {
      const r = searchPair(api, universe.get(pair)!, tries, seed);
      console.log(JSON.stringify(r ? toSetup(api, pair, r.sc, r.v) : { pair, found: false }));
    }
  }
}

if (process.argv[1] && /causal-setups-cp\.ts$/.test(process.argv[1])) await main();
