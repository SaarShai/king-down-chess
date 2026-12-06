/**
 * The exclusion rules of the pair universe (SPEC 3.5, 12 note 4; runs/tools/rules-matrix-and-fuzzer/exclusions.md).
 *
 * Two lists. `FROZEN`: the rules that existed before the first coverage run, evaluated once more by
 * execution under the commutation test of SPEC 12 note 1 (no new rule). `AMENDED`: each rule added
 * after the first run, with its engine line, a structural argument, a probe, the verdict of an
 * independent refuter, a label and a proof. `excluded()` reads the frozen list; `excludedBy(pair, 'amended')` reads both.
 *
 * `valid = universe - excluded`. A rule names one structural cause, gives the engine lines that make
 * the pair empty, and (for a type gate or a dedup) a probe that runs on the engine and returns null
 * when the claim holds. Four causes are allowed:
 * - `setup`: a set-up hook has no move and no effect in play.
 * - `admission`: `setRules` refuses the card and the power on one side, and neither side's item
 *   changes a legal set or a move result of the other side, so the two are never active on one ply.
 * - `type-gate`: the card never moves, changes or targets a piece of the hook's type, and it has no
 *   standing effect on the hook's moves.
 * - `dedup`: the engine always removes the card move of the hook's piece (SPEC decision 6).
 *
 * The rules read the coverage definition (SPEC 3.3, 3.4) this way: a hook acts through the piece that
 * owns it, and a card or a power acts through the pieces its moves change or bind. A pair is empty
 * when no reachable ply has both items active and meeting under that reading. The pair composer
 * edits neither list. No rule joins either list after the round 3 measurement.
 *
 * Engine-agnostic: every probe takes the engine (`Api`) and restores its rules with `setRules()`.
 */
import type { CardName, KingChoice, PowerName, Rules } from '../../src/rules/rules';
import { pairMeets } from './active';
import { cardDetectors } from './detect-cards';
import { POWER_DETECTORS } from './detect-powers';
import { HOOK_DETECTORS } from './detect-hooks';
import { HOOKS, pairUniverse, type Pair } from './factors';
import { canon, type Api, type Color, type Detector, type Move, type Ply, type Position } from './types';

export type ExclusionCause = 'setup' | 'admission' | 'type-gate' | 'dedup';

export interface ExclusionRule {
  id: string;
  cause: ExclusionCause;
  applies(pair: Pair): boolean;
  reason: string;
  /** Engine `path:line` or `path:from-to`, relative to the checkout. */
  evidence: readonly string[];
  /** Runs on the engine; null when the claim holds, else what failed. */
  probe?: (api: Api) => string | null;
}

// --- Pair access -----------------------------------------------------------------------------------

const itemOf = (pair: Pair, factor: 'hook' | 'card' | 'power'): string | undefined => pair.items.find(i => i.factor === factor)?.id;
const hookOf = (pair: Pair): string | undefined => itemOf(pair, 'hook');
const cardOf = (pair: Pair): string | undefined => itemOf(pair, 'card');
const powerOf = (pair: Pair): string | undefined => itemOf(pair, 'power');

/** A rule over the cells `hooks x cards` of H x C. */
const hookCard = (cells: readonly { hooks: readonly string[]; cards: readonly string[] }[]) => (pair: Pair): boolean => {
  const h = hookOf(pair), c = cardOf(pair);
  return pair.kind === 'HxC' && cells.some(x => x.hooks.includes(h!) && x.cards.includes(c!));
};
/** A rule over `power x cards` of C x P. */
const cardPower = (powers: readonly string[], cards: readonly string[]) => (pair: Pair): boolean =>
  pair.kind === 'CxP' && powers.includes(powerOf(pair)!) && cards.includes(cardOf(pair)!);

// --- Card groups -----------------------------------------------------------------------------------

/**
 * Cards whose presence in a hand changes the opponent's legal set or move results: a mark card
 * (`markKind` reads the marker's hand), Rescue (`lapsing`), Sacrifice and Salvation (`keepsLost`),
 * Growth and GrowthB (a drawn mark card, `markKind` again when the hand empties), and MirrorB (a
 * mark it plays from a mark card is its own, SPEC decision 4). Never excluded by admission.
 */
export const CHANNEL_CARDS: readonly CardName[] = ['Freeze', 'IceWall', 'Firewall', 'Rescue', 'Sacrifice', 'Salvation', 'Growth', 'GrowthB', 'MirrorB'];

/** The powers that `setRules` refuses beside a hand at every uses value (rules.ts:851-852). */
export const SPENDABLE_ONLY: readonly PowerName[] = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice'];

/** Spendable powers that no engine line reads for the side that does not hold them. */
const QUIET_POWERS: readonly string[] = ['Strike', 'Haste', 'Flight'];

const SPAWN: readonly CardName[] = ['Spawn', 'SpawnK', 'Spawn2', 'SpawnK2'];

/**
 * The 18 quiet cards of the exclusion builder's list beside the opponent's Sacrifice power (SPEC 9
 * note 2, 12 note 4). The power acts on the card side's plies only through the reserve, and the
 * reserve is the power's own field: its off switch drops it, so `off(makeMove(before, m))` and
 * `makeMove(off(before), m)` agree on every card-side ply. These cards are no channel card, so they
 * change nothing in the Sacrifice side's game. Before round 3 the result test counted a capture's
 * reserve entry as an effect; the first 7 held then, the other 11 (`SACRIFICE_CAPTURE`) did not.
 */
export const SACRIFICE_QUIET: readonly CardName[] = ['March', 'MorphP', 'Spawn', 'SpawnK', 'Spawn2', 'SpawnK2', 'Mirror'];
/** The 11 cards that capture or move a capturing piece: open before round 3, decided by the repaired test. */
export const SACRIFICE_CAPTURE: readonly CardName[] = ['Flight', 'Mimic', 'Curse', 'SkyLift', 'FirewallB', 'EarthQuake', 'EarthQuakeB', 'Rally', 'Morph', 'MorphB', 'MorphS'];
/** Every card of `admission.sacrifice`. */
export const SACRIFICE_CARDS: readonly CardName[] = [...SACRIFICE_QUIET, ...SACRIFICE_CAPTURE];

/** Cards with no channel and no move bound by a Freeze mark on the opponent's piece. */
const FREEZE_FREE: readonly CardName[] = ['Curse', ...SPAWN, 'Mirror'];
/** Cards with no channel that never capture, Curse or FirewallB-swap: an Ice Wall ward never binds them. */
const WARD_FREE: readonly CardName[] = ['Flight', 'March', 'Mimic', 'SkyLift', ...SPAWN, 'Morph', 'MorphB', 'MorphP', 'MorphS', 'Mirror'];
// --- Probe helpers ----------------------------------------------------------------------------------

/** Apply a patch; false when `setRules` refuses it. */
function tryRules(api: Api, patch: Partial<Rules>): boolean {
  try { api.setRules(patch); return true; } catch { return false; }
}

/** Run `body` and restore the default rules afterwards. */
function withRules<T>(api: Api, body: () => T): T {
  try { return body(); } finally { api.setRules(); }
}

const kingOf = (api: Api, power: string): KingChoice => {
  const row = api.POWERS_LIST.find(p => p.id === power);
  if (!row) throw new Error(`no power ${power}`);
  return { king: row.king, power: row.id } as KingChoice;
};

/** The piece types that own `hook` (registry `PIECES`). */
const typesOf = (api: Api, hook: string): number[] =>
  api.PIECES.filter(p => (p.hooks as readonly string[]).includes(hook) && p.type !== null).map(p => p.type as number);

const tagsOf = (api: Api, card: string): string[] => [...(api.CARDS_LIST.find(c => c.id === card)?.moveTags ?? [])];

interface FamilyOptions {
  turn: Color;
  /** Pieces besides the kings. */
  pieces: number;
  /** Types placed once for each colour before the random ones. */
  must?: readonly number[];
  /** Extra placements: [square, type, colour]. */
  extra?: readonly [number, number, Color][];
}

/**
 * A seeded family of positions with both kings, the given types and random others (every non-king
 * type, the lab pieces C, V and T too). The side not to move is never in check. Call after `setRules`.
 */
function family(api: Api, seed: number, count: number, opts: FamilyOptions): Position[] {
  const rng = api.mulberry32(seed);
  const pick = (n: number): number => Math.floor(rng() * n);
  const out: Position[] = [];
  for (let tries = 0; out.length < count && tries < count * 50; tries++) {
    const board = new Array<number>(64).fill(0), color = new Array<number>(64).fill(-1);
    const put = (s: number, t: number, c: Color): boolean => {
      if (board[s]) return false;
      if (t === api.P && (s < 8 || s >= 56)) return false;
      board[s] = t; color[s] = c; return true;
    };
    const wk = pick(64);
    put(wk, api.K, api.WHITE);
    let bk = pick(64);
    while (bk === wk || Math.max(Math.abs(api.file(bk) - api.file(wk)), Math.abs(api.rank(bk) - api.rank(wk))) < 2) bk = pick(64);
    put(bk, api.K, api.BLACK);
    for (const [s, t, c] of opts.extra ?? []) put(s, t, c);
    for (const t of opts.must ?? []) for (const c of [api.WHITE, api.BLACK] as Color[]) { let n = 0; while (!put(pick(64), t, c) && ++n < 100); }
    const types = [api.P, api.P, api.P, api.N, api.B, api.R, api.Q, api.A, api.L, api.G, api.M, api.S, api.O, api.C, api.V, api.T];
    for (let i = 0; i < opts.pieces; i++) { let n = 0; while (!put(pick(64), types[pick(types.length)], pick(2) as Color) && ++n < 100); }
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) {
        const s = r * 8 + f;
        if (!board[s]) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        const letter = api.LETTERS[board[s]];
        row += color[s] === api.WHITE ? letter : letter.toLowerCase();
      }
      rows.push(row + (empty ? empty : ''));
    }
    const pos = api.fromFen(`${rows.join('/')} ${opts.turn === api.WHITE ? 'w' : 'b'} - - 0 1`);
    if (api.inCheck(pos, (opts.turn ^ 1) as Color)) continue;
    out.push(pos);
  }
  return out;
}

/** The squares whose byte the move changes, with the byte before. */
function changed(api: Api, pos: Position, m: Move): number[] {
  const after = api.makeMove(pos, m);
  const out: number[] = [];
  for (let s = 0; s < 64; s++) if (pos.board[s] !== after.board[s]) out.push(s);
  return out;
}

/** The canonical legal set with each move's result: move text to result text. */
function legalWithResults(api: Api, pos: Position, keep: (m: Move) => boolean = () => true): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of api.legalMoves(pos)) if (keep(m)) out.set(canon(m), canon(api.makeMove(pos, m)));
  return out;
}

/** The first difference of two move maps, or null. */
function diff(a: Map<string, string>, b: Map<string, string>): string | null {
  for (const [k, v] of a) { if (!b.has(k)) return `move ${k} only in the first set`; if (b.get(k) !== v) return `move ${k} has another result`; }
  for (const k of b.keys()) if (!a.has(k)) return `move ${k} only in the second set`;
  return null;
}

const fenOf = (api: Api, pos: Position): string => api.toFen(pos);

// --- Probes -----------------------------------------------------------------------------------------

/** nextToKing: no legal set changes with `guardNextToKing`; the draw of the back rank does change. */
function probeNextToKing(api: Api): string | null {
  return withRules(api, () => {
    const pb = api.POWERS_BALANCED;
    const patches: Partial<Rules>[] = [
      {}, { ...pb }, { ...pb, hands: [['Haste', 'Morph', 'Control', 'Rally'], []] as Rules['hands'] },
      { ...pb, kings: [kingOf(api, 'Strike'), kingOf(api, 'Mercy')] as Rules['kings'] },
    ];
    let compared = 0;
    for (const [i, patch] of patches.entries()) {
      for (const turn of [api.WHITE, api.BLACK] as Color[]) {
        if (!tryRules(api, patch)) return `patch ${i} refused`;
        const fam = family(api, 9100 + i * 7 + turn, 16, { turn, pieces: 10, must: [api.G] });
        for (const pos of fam) {
          api.setRules({ ...patch, guardNextToKing: true });
          const on = legalWithResults(api, pos);
          api.setRules({ ...patch, guardNextToKing: false });
          const off = legalWithResults(api, pos);
          const d = diff(on, off);
          if (d) return `guardNextToKing changes a legal set at ${fenOf(api, pos)}: ${d}`;
          compared++;
        }
      }
    }
    // Non-vacuity: the rule acts on the set-up draw.
    const rng1 = api.mulberry32(5), rng2 = api.mulberry32(5);
    let apart = 0;
    for (let i = 0; i < 200; i++) {
      const on = api.randomBackRank(rng1, api.POOL, { ...api.DEFAULT_RULES, guardNextToKing: true } as Rules);
      const off = api.randomBackRank(rng2, api.POOL, { ...api.DEFAULT_RULES, guardNextToKing: false } as Rules);
      if (on !== off) apart++;
      const g = on.indexOf('G'), k = on.indexOf('K');
      if (g >= 0 && Math.abs(g - k) !== 1) return `a drawn army ${on} keeps the guard apart from the king`;
    }
    if (!apart || !compared) return `vacuous probe: ${compared} positions, ${apart} draws differ`;
    return null;
  });
}

/** onePerArmy: Morph and a MirrorB copy of Morph refuse a second beast; both offer one with no beast. */
function probeOnePerArmy(api: Api): string | null {
  return withRules(api, () => {
    const beastPromo = (fen: string, hand: string[], via?: string): number => {
      api.setRules({ hands: [hand, []] as Rules['hands'] });
      return api.legalMoves(api.fromFen(fen)).filter(m => m.promo === api.S && m.from === m.to && (m.power === 'morph') && m.via === via).length;
    };
    const withBeast = 'k7/8/8/8/8/8/8/KN4S1 w - - 0 1', noBeast = 'k7/8/8/8/8/8/8/KN6 w - - 0 1';
    if (beastPromo(withBeast, ['Morph'])) return 'Morph offers a second beast';
    if (beastPromo(withBeast, ['MirrorB', 'Morph'], 'mirrorb')) return 'a MirrorB copy of Morph offers a second beast';
    if (!beastPromo(noBeast, ['Morph']) || !beastPromo(noBeast, ['MirrorB', 'Morph'], 'mirrorb')) return 'vacuous probe: no Morph to a beast without one';
    return null;
  });
}

/**
 * Admission: (1) `setRules` refuses `power` beside a hand on one side at every uses value; (2) with the
 * power on Black, White's moves of each card (and, when `whole`, every White move) keep the same set
 * and results with the power on and off; (3) Black's legal set and results do not change when the card
 * leaves White's hand.
 */
export function probeAdmission(api: Api, powers: readonly string[], cards: readonly string[], whole: boolean, count: number): string | null {
  return withRules(api, () => {
    const pb = api.POWERS_BALANCED;
    let powerMoves = 0, cardMoves = 0, compared = 0;
    for (const [pi, power] of powers.entries()) {
      const king = kingOf(api, power), usesKey = api.USES_RULE[power as PowerName];
      for (const base of [{}, pb] as Partial<Rules>[]) {
        for (const uses of [undefined, 0, 1, 3]) {
          const patch: Partial<Rules> = { ...base, kings: [king, null] as Rules['kings'], hands: [['Spawn'], []] as Rules['hands'] };
          if (usesKey && uses !== undefined) (patch as Record<string, unknown>)[usesKey] = uses;
          if (tryRules(api, patch)) return `${power} beside a hand on one side is admitted (uses ${uses ?? 'default'})`;
        }
      }
      for (const [ci, card] of cards.entries()) {
        const tags = tagsOf(api, card);
        for (const [bi, base] of ([{}, pb] as Partial<Rules>[]).entries()) {
          const on: Partial<Rules> = { ...base, kings: [null, king] as Rules['kings'], hands: [[card], []] as Rules['hands'] };
          const off: Partial<Rules> = { ...on, kings: [null, null] as Rules['kings'] };
          if (!tryRules(api, on)) return `${card} with a Black ${power} is refused`;
          const seed = 7000 + pi * 997 + ci * 31 + bi;
          // (2) White to move; a Black Freeze binds a White piece, a Black Ice Wall wards a Black piece.
          for (const raw of family(api, seed, count, { turn: api.WHITE, pieces: 12 })) {
            let pos = raw;
            if (power === 'Freeze' || power === 'IceWall') {
              const side = power === 'Freeze' ? api.WHITE : api.BLACK;
              const sq = [...Array(64).keys()].find(s => pos.board[s] && api.colorOf(pos.board[s]) === side && api.typeOf(pos.board[s]) !== api.K);
              if (sq === undefined) continue;
              pos = { ...pos, marks: [undefined, { sq }] };
            }
            const keep = whole ? () => true : (m: Move) => !!m.power && tags.includes(m.power);
            api.setRules(on);
            const a = legalWithResults(api, pos, keep);
            api.setRules(off);
            const b = legalWithResults(api, pos, keep);
            const d = diff(a, b);
            if (d) return `${power} on and off changes White's ${card} moves at ${fenOf(api, pos)}: ${d}`;
            for (const k of a.keys()) if (tags.some(t => k.includes(`"power":"${t}"`))) cardMoves++;
            compared++;
          }
          // (3) Black to move with the power; a reserve lets a Sacrifice play.
          for (const raw of family(api, seed + 13, count, { turn: api.BLACK, pieces: 12, must: [api.P] })) {
            const pos: Position = { ...raw, lost: Array.from({ length: 32 }, (_, i) => (i === 16 + api.N ? 1 : 0)) };
            api.setRules(on);
            const a = legalWithResults(api, pos);
            api.setRules({ ...on, hands: [[], []] as Rules['hands'] });
            const b = legalWithResults(api, pos);
            const d = diff(a, b);
            if (d) return `${card} in White's hand changes Black's ${power} game at ${fenOf(api, pos)}: ${d}`;
            for (const k of a.keys()) if (k.includes('"power":"')) powerMoves++;
            compared++;
          }
        }
      }
    }
    const silent = cards.filter(c => c !== 'Mirror');
    if (!compared || !powerMoves || (silent.length && !cardMoves)) return `vacuous probe: ${compared} positions, ${powerMoves} power moves, ${cardMoves} card moves`;
    return null;
  });
}

/**
 * Admission by the meet clause (SPEC 3.4 with 12 note 1): (1) `setRules` refuses `power` beside a
 * hand on one side at every uses value; (2) with the power on Black and the card in White's hand, no
 * executed ply of a seeded family meets: White to move (every legal move, captures too), and Black to
 * move (with a reserve for Sacrifice, so the power's own moves exist). The positions hold no spent
 * use and no played card. `pairMeets` of active.ts decides each ply, so
 * the comparison is the normal form of active.ts, not a copy. The probe counts the plies where each
 * item is active, so an empty family fails. `pd` replaces the power's detector (a negative control).
 */
export function probeAdmissionMeets(api: Api, power: string, cards: readonly string[], count: number, pd: Detector = POWER_DETECTORS[power as PowerName]): string | null {
  return withRules(api, () => {
    const pb = api.POWERS_BALANCED, king = kingOf(api, power), usesKey = api.USES_RULE[power as PowerName];
    for (const base of [{}, pb] as Partial<Rules>[]) for (const uses of [undefined, 0, 1, 3]) {
      const patch: Partial<Rules> = { ...base, kings: [king, null] as Rules['kings'], hands: [['Spawn'], []] as Rules['hands'] };
      if (usesKey && uses !== undefined) (patch as Record<string, unknown>)[usesKey] = uses;
      if (tryRules(api, patch)) return `${power} beside a hand on one side is admitted (uses ${uses ?? 'default'})`;
    }
    const detectors = cardDetectors(api);
    let plies = 0, powerActive = 0;
    for (const [ci, card] of cards.entries()) {
      const cd = detectors.find(d => d.item.id === card);
      if (!cd) return `no detector for ${card}`;
      let cardActive = 0;
      for (const [bi, base] of ([{}, pb] as Partial<Rules>[]).entries()) {
        const patch: Partial<Rules> = { ...base, kings: [null, king] as Rules['kings'], hands: [[card], []] as Rules['hands'] };
        if (!tryRules(api, patch)) return `${card} with a Black ${power} is refused`;
        const seed = 5100 + ci * 31 + bi;
        const white = family(api, seed, count, { turn: api.WHITE, pieces: 12 });
        // A reserve only where the power draws on it (Sacrifice): elsewhere no reachable position holds one.
        const black = family(api, seed + 13, count, { turn: api.BLACK, pieces: 12, must: [api.P] })
          .map(pos => (power === 'Sacrifice' ? { ...pos, lost: Array.from({ length: 32 }, (_, i) => (i === 16 + api.N ? 1 : 0)) } : pos));
        for (const before of [...white, ...black]) {
          api.setRules(JSON.parse(JSON.stringify(patch)) as Partial<Rules>);
          const legalBefore = api.legalMoves(before);
          for (const move of legalBefore) {
            const ply: Ply = { index: plies++, before, move, after: api.makeMove(before, move), legalBefore };
            const meet = pairMeets(api, ply, cd, pd, { patch });
            if (meet.kinds[0].length) cardActive++;
            if (meet.kinds[1].length) powerActive++;
            if (meet.met) return `${card} x ${power} meets at ${fenOf(api, before)} on ${api.toLan(before, move)}: ${meet.reason}`;
          }
        }
      }
      // A Mirror never plays against a handless side (engine.ts:1284): never active is its claim, not a vacuous family.
      if (!cardActive && card !== 'Mirror') return `vacuous probe: ${card} is never active`;
    }
    if (!plies || !powerActive) return `vacuous probe: ${plies} plies, ${powerActive} with the power active`;
    return null;
  });
}

/**
 * The intercept half of a type gate or a dedup: with `card` in White's hand and with no hand, the
 * ordinary moves of the pieces of `types` keep their set and their results, White or Black to move.
 */
function handOffUnchanged(api: Api, patch: Partial<Rules>, card: string, types: ReadonlySet<number>, seed: number): string | null {
  const keep = (pos: Position) => (m: Move) => !m.power && !m.drop && types.has(api.typeOf(pos.board[m.from]));
  let moves = 0;
  for (const turn of [api.WHITE, api.BLACK] as Color[]) {
    for (const pos of family(api, seed + turn, 8, { turn, pieces: 14, must: [...types] })) {
      if (!tryRules(api, { ...patch, hands: [[card], []] as Rules['hands'] })) return `${card} refused`;
      const a = legalWithResults(api, pos, keep(pos));
      api.setRules({ ...patch, hands: [[], []] as Rules['hands'] });
      const b = legalWithResults(api, pos, keep(pos));
      const d = diff(a, b);
      if (d) return `${card} in the hand changes a hook piece's move at ${fenOf(api, pos)}: ${d}`;
      moves += a.size;
    }
  }
  return moves ? null : `vacuous probe: no move of the hook pieces beside ${card}`;
}

/**
 * Type gate: no move of the card (any tag of it, no `via`) moves, changes or targets a piece of the
 * hook's types, and a type change never makes one. And the card in the hand changes no ordinary move
 * of those pieces, nor its result. Patches: product cards, defaults, and a lab mix.
 */
export function probeTypeGate(api: Api, cells: readonly { hooks: readonly string[]; cards: readonly string[] }[]): string | null {
  return withRules(api, () => {
    const pb = api.POWERS_BALANCED;
    for (const [ci, cell] of cells.entries()) {
      const banned = new Set(cell.hooks.flatMap(h => typesOf(api, h)));
      for (const card of cell.cards) {
        const tags = tagsOf(api, card);
        const hands = [[card], []] as Rules['hands'];
        const patches: Partial<Rules>[] = [
          { ...pb, hands }, { hands },
          { hands, promotionSet: 'anyNonKing', maesterSwapEnemy: true, maesterSwapAny: true, classicChess: true, paladinReturn: true },
        ];
        let moves = 0;
        for (const [pi, patch] of patches.entries()) {
          if (!tryRules(api, patch)) continue;
          const off = handOffUnchanged(api, patch, card, banned, 6000 + ci * 101 + pi * 7 + card.length);
          if (off) return off;
          api.setRules(patch);
          for (const pos of family(api, 3000 + ci * 101 + pi * 7 + card.length, 24, { turn: api.WHITE, pieces: 14, must: [...banned] })) {
            for (const m of api.pseudoMoves(pos)) {
              if (!m.power || !tags.includes(m.power) || m.via) continue;
              moves++;
              const from = m.drop ? 0 : pos.board[m.from];
              const hit = (from && banned.has(api.typeOf(from)) && 'mover')
                || (changed(api, pos, m).some(s => pos.board[s] && banned.has(api.typeOf(pos.board[s]))) && 'changed piece')
                || (m.from === m.to && m.promo !== undefined && banned.has(m.promo) && 'new type')
                || (m.drop !== undefined && banned.has(m.drop) && 'dropped type');
              if (hit) return `${card} move ${api.toLan(pos, m)} touches a ${cell.hooks.join('/')} piece (${hit}) at ${fenOf(api, pos)}`;
            }
          }
        }
        if (!moves) return `vacuous probe: no ${card} move`;
      }
    }
    return null;
  });
}

/**
 * Dedup: under every candidate patch, no Burn or FireStarter move removes its own piece, and outside
 * `paladinReturn` no paladin has one (its own capture reaches the target first).
 */
function probeBurnSelfRemove(api: Api): string | null {
  return withRules(api, () => {
    const bases: Partial<Rules>[] = [api.POWERS_BALANCED, {}, { guardImmune: false, guardCaptures: 'any' }];
    let burns = 0, paladinBurns = 0, ownLeaves = 0, patches = 0;
    for (const card of ['Burn', 'FireStarter']) {
      const tags = tagsOf(api, card);
      const zone = card === 'Burn' ? [27, 28, 35, 36] : [56, 57, 58, 59, 60, 61, 62, 63];
      for (const base of bases) for (const paladinKamikaze of ['always', 'nonPawn', 'never'] as const) for (const paladinReturn of [false, true])
        for (const paladinJumpsFriends of [true, false]) for (const paladinBlockedByEnemies of [true, false])
          for (const capital of [{}, { capitalSanctuary: true }, { capitalNoCapture: true }]) {
            const patch: Partial<Rules> = { ...base, ...capital, paladinKamikaze, paladinReturn, paladinJumpsFriends, paladinBlockedByEnemies, hands: [[card], []] as Rules['hands'] };
            if (!tryRules(api, patch)) continue;
            patches++;
            if (base !== bases[2] && paladinJumpsFriends && paladinBlockedByEnemies && !('capitalSanctuary' in capital) && !('capitalNoCapture' in capital)) {
              const off = handOffUnchanged(api, patch, card, new Set([api.L]), 8800 + patches);
              if (off) return off;
              api.setRules(patch);
            }
            const extra = zone.slice(0, 3).map((s, i) => [s, [api.N, api.R, api.P][i], api.BLACK] as [number, number, Color]);
            for (const pos of family(api, 4400 + patches, 6, { turn: api.WHITE, pieces: 8, must: [api.L, api.L], extra })) {
              for (const m of api.pseudoMoves(pos)) {
                const isPaladin = !m.drop && api.typeOf(pos.board[m.from]) === api.L;
                if (!m.power && isPaladin && m.selfRemove) ownLeaves++;
                if (!m.power || !tags.includes(m.power)) continue;
                burns++;
                if (m.selfRemove) return `${card} move ${api.toLan(pos, m)} removes its own piece at ${fenOf(api, pos)} under ${canon(patch)}`;
                if (isPaladin) { if (!paladinReturn) return `a paladin ${card} move ${api.toLan(pos, m)} at ${fenOf(api, pos)}`; paladinBurns++; }
              }
            }
          }
    }
    if (!burns || !paladinBurns || !ownLeaves) return `vacuous probe: ${patches} patches, ${burns} moves, ${paladinBurns} paladin moves under paladinReturn, ${ownLeaves} own self-removals`;
    return null;
  });
}

// --- The rules -------------------------------------------------------------------------------------

const E = 'src/rules/engine.ts';
const R = 'src/rules/rules.ts';
const S = 'src/rules/setup.ts';

/** Admission evidence shared by the four admission rules. */
const ADMISSION_EVIDENCE = [
  `${R}:851-852`, // a hand beside a spendable power is refused, per side
  `${E}:1535`, // power moves only for a side with no hand
  `${E}:1284`, // `last` is written only for a mover with a hand: a Mirror never plays against a handless side
  `${E}:391-396`, // markKind: the marker's hand or power decides the bind
  `${E}:402-420`, // drawsOnLost, tracksLast, lapsing, keepsLost: the deck readers
  `${E}:513`, `${E}:454-462`, `${E}:1410-1411`, `${E}:2197`, // the other cross-side powerOf readers: always-on powers only
];

const PAWN_HOOKS = ['promotes', 'firstDoubleStep'];
const PAWN_FREE_CARDS = ['Mimic', 'SkyLift', 'Morph', 'MorphB', 'MorphS'];
const QUIET_PAWN_CARDS = ['March', 'MorphP'];
const QUIET_PAWN_HOOKS = ['shot', 'selfRemove', 'kingSwap', 'chain', 'lob', 'afterCaptureStep', 'zoneMode'];
const SPAWN_HOOKS = ['shot', 'jumpsFriends', 'selfRemove', 'swap', 'chain', 'shove', 'lob', 'afterCaptureStep', 'zoneMode'];

const SPAWN_CELLS = [{ hooks: SPAWN_HOOKS, cards: SPAWN }, { hooks: ['kingSwap'], cards: ['Spawn', 'Spawn2'] }];

/** The frozen list: the rules of the first coverage run, membership evaluated again under SPEC 12 note 1. */
export const FROZEN: readonly ExclusionRule[] = Object.freeze([
  {
    id: 'setup.nextToKing',
    cause: 'setup',
    applies: (p: Pair) => hookOf(p) === 'nextToKing',
    reason: 'The guard starts next to its king. Only the back-rank draw reads guardNextToKing; no move generator, filter or makeMove step reads it, so the hook is never active on a ply.',
    evidence: [`${S}:29-43`, `${S}:34`, `${R}:672`],
    probe: probeNextToKing,
  },
  {
    id: 'setup.onePerArmy',
    cause: 'setup',
    applies: (p: Pair) => hookOf(p) === 'onePerArmy' && (p.kind === 'HxP' || !['Morph', 'MorphB', 'Mirror', 'MirrorB'].includes(cardOf(p)!)),
    reason: 'One guard and one beast in a start army. In play only Morph and MorphB refuse a second beast or guard, and Mirror and MirrorB copy them; no power and no other card reads the count (Sacrifice and Salvation return a second beast).',
    evidence: [`${S}:9`, `${S}:29-43`, `${E}:1940-1957`, `${E}:1953`, `${E}:1612-1617`, `${E}:422`],
    probe: probeOnePerArmy,
  },
  {
    id: 'admission.strike-haste-flight',
    cause: 'admission',
    applies: (p: Pair) => p.kind === 'CxP' && QUIET_POWERS.includes(powerOf(p)!) && !CHANNEL_CARDS.includes(cardOf(p) as CardName),
    reason: 'setRules refuses the card beside the power on one side, so the power sits with the handless opponent. Strike, Haste and Flight have no reader outside their own side, so they never change the card side\'s legal set or results; and a card outside the channel cards never changes the handless side\'s legal set or results. So the two are never active on one ply.',
    evidence: [...ADMISSION_EVIDENCE, `${E}:1640-1700`],
    probe: (api: Api) => probeAdmission(api, QUIET_POWERS, api.CARDS_LIST.map(c => c.id).filter(c => !CHANNEL_CARDS.includes(c)), true, 8),
  },
  {
    id: 'admission.freeze',
    cause: 'admission',
    applies: cardPower(['Freeze'], FREEZE_FREE),
    reason: 'The Freeze power sits with the handless opponent. Its mark binds moves from one card-side piece, but it exempts a Curse (which moves only enemy pieces) and every drop (Spawn), and a Mirror has no move against a handless side. These cards have no channel into the opponent\'s game.',
    evidence: [...ADMISSION_EVIDENCE, `${E}:2040-2043`, `${E}:2248`],
    probe: (api: Api) => probeAdmission(api, ['Freeze'], FREEZE_FREE, false, 10),
  },
  {
    id: 'admission.icewall',
    cause: 'admission',
    applies: cardPower(['IceWall'], WARD_FREE),
    reason: 'The Ice Wall power sits with the handless opponent. Its ward binds only a capture, a Curse or a FirewallB swap of the opponent\'s warded piece. These cards are quiet moves of the card side\'s own pieces (or none), and they have no channel into the opponent\'s game.',
    evidence: [...ADMISSION_EVIDENCE, `${E}:2045`, `${E}:2248`],
    probe: (api: Api) => probeAdmission(api, ['IceWall'], WARD_FREE, false, 8),
  },
  {
    id: 'admission.sacrifice',
    cause: 'admission',
    applies: cardPower(['Sacrifice'], SACRIFICE_CARDS),
    reason: 'The Sacrifice power sits with the handless opponent (setRules refuses it beside a hand). On the card side\'s plies it acts only through the reserve: keepsLost writes it after every move. The reserve is the power\'s own field (no card of these decks draws on it), so its off switch drops it on both sides of the commutation test (SPEC 12 note 1), and a capture\'s entry is no effect on that ply. None of these cards is a channel card, so none changes the Sacrifice side\'s legal set or results. No ply has both items active with a meeting effect.',
    evidence: [...ADMISSION_EVIDENCE, `${E}:420`, `${E}:1218`, `${E}:1174-1181`, `${E}:1732-1743`, `${E}:1983-1992`, `${E}:1959-1981`],
    probe: (api: Api) => probeAdmissionMeets(api, 'Sacrifice', SACRIFICE_CARDS, 8),
  },
  {
    id: 'type-gate.pawn-free-cards',
    cause: 'type-gate',
    applies: hookCard([{ hooks: PAWN_HOOKS, cards: PAWN_FREE_CARDS }]),
    reason: 'Mimic, SkyLift, Morph, MorphB and MorphS move or change only own pieces that are neither king nor pawn (Mimic lends no pawn move either, and Morph makes no pawn). They capture nothing and have no standing effect, so a pawn hook never meets them.',
    evidence: [`${E}:1779-1782`, `${E}:1792`, `${E}:1951`, `${E}:1624`, `${E}:2002`, `${E}:2005`],
    probe: (api: Api) => probeTypeGate(api, [{ hooks: PAWN_HOOKS, cards: PAWN_FREE_CARDS }]),
  },
  {
    id: 'type-gate.quiet-pawn-cards',
    cause: 'type-gate',
    applies: hookCard([{ hooks: QUIET_PAWN_HOOKS, cards: QUIET_PAWN_CARDS }]),
    reason: 'March and MorphP move or change only an own pawn, quietly. The hook pieces (archer, paladin, maester and king, beast, catapult, reaver, templar) are never their mover or target, and these hooks touch no own pawn of the card side.',
    evidence: [`${E}:1732-1743`, `${E}:1736`, `${E}:1983-1992`, `${E}:1989`],
    probe: (api: Api) => probeTypeGate(api, [{ hooks: QUIET_PAWN_HOOKS, cards: QUIET_PAWN_CARDS }]),
  },
  {
    id: 'type-gate.spawn-cards',
    cause: 'type-gate',
    applies: hookCard(SPAWN_CELLS),
    reason: 'A Spawn card puts a new own pawn on an empty square and touches no piece that stands. No hook piece is its mover or target. Spawn and Spawn2 also never read the king, so kingSwap never meets them.',
    evidence: [`${E}:1959-1981`, `${E}:1967-1978`],
    probe: (api: Api) => probeTypeGate(api, SPAWN_CELLS),
  },
  {
    id: 'dedup.burn-selfRemove',
    cause: 'dedup',
    applies: hookCard([{ hooks: ['selfRemove'], cards: ['Burn', 'FireStarter'] }]),
    reason: 'Burn and FireStarter take the first piece on a line, and they skip a target that the piece\'s own capture reaches. The paladin\'s own capture always reaches that piece, so it never burns; under paladinReturn it burns but never leaves the board. So no Burn or FireStarter move removes its own piece.',
    evidence: [`${E}:1879-1902`, `${E}:1891-1898`, `${E}:1591-1597`, `${E}:918-941`, `${E}:930-933`, `${E}:1600-1603`, `${E}:1553-1564`],
    probe: probeBurnSelfRemove,
  },
] satisfies ExclusionRule[]);

/**
 * A rule added after the first coverage run (SPEC 12 note 4). Each entry has all of these fields, and
 * section 6 of exclusions.md lists it.
 */
export interface AmendedRule {
  id: string;
  /** The pair ids it excludes (`hook:x|card:y` form, as `pairUniverse` names them). */
  pairs: readonly string[];
  /** Engine `path:line` or `path:from-to`, relative to the checkout. */
  evidence: readonly string[];
  /** The structural argument: a reader checks it from the engine lines, without a search. */
  argument: string;
  /** Runs on the engine; null when the claim holds, else what failed. */
  probe: (api: Api) => string | null;
  /** The verdict of an independent refuter, with the refuter's note. */
  refuter: { verdict: 'upheld' | 'refuted'; note: string };
  /** `no interaction`: the items never act on one ply; `no single-ply meet`: they interact only across plies (SPEC 3.4 asks one ply). */
  label: 'no interaction' | 'no single-ply meet';
  /** The proof file of the prover and the refuter, relative to OUT. */
  proof: string;
}

const RESERVE_CARDS = new Set(['Sacrifice', 'Salvation']);
const GROWTH_CARDS = new Set(['Growth', 'GrowthB']);

/** The detector of one item of a pair. */
function itemDetector(api: Api, factor: 'hook' | 'card' | 'power', id: string): Detector {
  if (factor === 'hook') return HOOK_DETECTORS[id as keyof typeof HOOK_DETECTORS];
  if (factor === 'power') return POWER_DETECTORS[id as PowerName];
  const d = cardDetectors(api).find(x => x.item.id === id);
  if (!d) throw new Error(`no detector for ${id}`);
  return d;
}

/**
 * The patches of a pair for the meet probe: the product patch of its family's mode (`cards`, `powers`,
 * `both`), with the card in White's hand and the power on White and on Black, each where `setRules`
 * admits it. A Growth card gets a pile with a
 * Freeze, because Growth has no move without a pile (engine.ts:1834). A reserve goes to the side whose
 * deck draws on it (exclusions.md section 2).
 */
function meetPatches(api: Api, pair: Pair): { patch: Partial<Rules>; reserve: Color[] }[] {
  const card = cardOf(pair), power = powerOf(pair);
  const mode = pair.kind === 'HxC' ? 'cards' : pair.kind === 'HxP' ? 'powers' : 'both';
  const out: { patch: Partial<Rules>; reserve: Color[] }[] = [];
  const sides: Color[] = power ? [api.WHITE, api.BLACK] : [api.WHITE];
  for (const ps of sides) {
    const kings: Rules['kings'] = power ? (ps === api.WHITE ? [kingOf(api, power), null] : [null, kingOf(api, power)]) as Rules['kings'] : [null, null];
    const hands = (card ? [[card], []] : [[], []]) as Rules['hands'];
    const patch: Partial<Rules> = JSON.parse(JSON.stringify(api.gameConfig('play').rules(mode, kings, hands))) as Partial<Rules>;
    if (card && GROWTH_CARDS.has(card)) patch.piles = [['Freeze'], []] as Rules['piles'];
    if (!tryRules(api, patch)) continue;
    const reserve: Color[] = [];
    if (card && RESERVE_CARDS.has(card)) reserve.push(api.WHITE);
    if (power === 'Sacrifice' && !reserve.includes(ps)) reserve.push(ps);
    out.push({ patch, reserve });
  }
  return out;
}

/**
 * The meet probe of an amended rule: for each pair, `count` seeded positions with each side to move
 * under each patch of `meetPatches`, the hook's piece types placed for both colours. `pairMeets` of
 * active.ts decides every legal move: no ply may meet. Each item must be active on some ply of the
 * rule (else the family is vacuous). The positions seed no mark, `used`, `drawn` or `last`. `place`
 * puts fixed pieces on every position; `extra` adds FEN starts under each patch of the first pair (a
 * negative control).
 */
export function probeNoMeet(api: Api, pairs: readonly string[], count: number, opts: { place?: (api: Api) => [number, number, Color][]; extra?: readonly string[] } = {}): string | null {
  const extra = opts.extra ?? [];
  return withRules(api, () => {
    const byId = new Map(pairUniverse(api).map(p => [p.id, p]));
    const active = new Map<string, number>();
    for (const [pi, id] of pairs.entries()) {
      const pair = byId.get(id);
      if (!pair) return `${id} is not in the universe`;
      const [x, y] = pair.items;
      const dx = itemDetector(api, x.factor as 'hook' | 'card' | 'power', x.id), dy = itemDetector(api, y.factor as 'hook' | 'card' | 'power', y.id);
      const hook = hookOf(pair);
      const must = hook ? typesOf(api, hook) : [];
      const patches = meetPatches(api, pair);
      if (!patches.length) return `${id}: no admitted patch`;
      for (const [k, { patch, reserve }] of patches.entries()) {
        api.setRules(JSON.parse(JSON.stringify(patch)) as Partial<Rules>);
        const starts: Position[] = [];
        for (const turn of [api.WHITE, api.BLACK] as Color[]) starts.push(...family(api, 8300 + pi * 37 + k * 7 + turn, count, { turn, pieces: 12, must, extra: opts.place?.(api) }));
        if (pi === 0) for (const fen of extra) starts.push(api.fromFen(fen));
        for (const raw of starts) {
          const before: Position = reserve.length ? { ...raw, lost: Array.from({ length: 32 }, (_, i) => (reserve.includes((i >= 16 ? api.BLACK : api.WHITE) as Color) && i % 16 === api.N ? 1 : 0)) } : raw;
          api.setRules(JSON.parse(JSON.stringify(patch)) as Partial<Rules>);
          const legalBefore = api.legalMoves(before);
          for (const move of legalBefore) {
            const ply: Ply = { index: 0, before, move, after: api.makeMove(before, move), legalBefore };
            const meet = pairMeets(api, ply, dx, dy, { patch });
            if (meet.kinds[0].length) active.set(`${id} 0`, (active.get(`${id} 0`) ?? 0) + 1);
            if (meet.kinds[1].length) active.set(`${id} 1`, (active.get(`${id} 1`) ?? 0) + 1);
            if (meet.met) return `${id} meets at ${fenOf(api, before)} on ${api.toLan(before, move)}: ${meet.reason}`;
          }
        }
      }
    }
    const items = new Set(pairs.flatMap(id => byId.get(id)!.items.map(i => `${i.factor}:${i.id}`)));
    const seen = new Set<string>();
    for (const id of pairs) for (const [i, item] of byId.get(id)!.items.entries()) if (active.get(`${id} ${i}`)) seen.add(`${item.factor}:${item.id}`);
    const idle = [...items].filter(i => !seen.has(i));
    return idle.length ? `vacuous probe: never active: ${idle.join(', ')}` : null;
  });
}

/** Pawns on their start ranks with a rook behind each, for the double step and a leap over an own pawn. */
const START_PAWNS = (api: Api): [number, number, Color][] => [[12, api.P, api.WHITE], [4, api.R, api.WHITE], [51, api.P, api.BLACK], [59, api.R, api.BLACK]];

const PROOF = (file: string): string => `proofs/${file}`;
const STATE_RULE = 'exclusions.md:55-56 (a FEN seeds no mark for a side that holds no mark card)';

/**
 * The amended list (SPEC 12 note 4): the residual pairs of round 3 that a prover showed empty and an
 * independent refuter upheld. One rule per proof class and label. Pairs that the refuter showed to
 * meet are not here: the composer finds them from the constructors of fixtures-powers.ts `RESIDUAL`.
 */
export const AMENDED: readonly AmendedRule[] = Object.freeze([
  {
    id: 'amended.march-power-cards',
    pairs: ['Burn', 'Control', 'Curse', 'FireStarter', 'Leap', 'Mimic', 'Morph', 'MorphB', 'MorphS', 'Salvation', 'SkyLift', 'Spawn', 'SpawnK', 'Spawn2', 'SpawnK2', 'Vault'].map(c => `card:${c}|power:March`),
    evidence: [`${E}:796`, `${E}:393`, `${E}:1755`, `${E}:1779-1792`, `${E}:1807`, `${E}:1888-1894`, `${E}:1914-1926`, `${E}:1951`, `${E}:1959-1982`, `${E}:2002-2005`, `${E}:422`, `${E}:1721-1731`],
    argument: `March changes only the steps of the mover's own pawns (796). None of these cards moves, changes or targets an own pawn: the movers are not pawns (1755, 1782, 1888, 1914, 2002-2005), the victims are enemies (1764, 1894), the drops land on empty squares (1959-1982, 1721-1731, 422), Curse moves an enemy piece by its own rule (1807), and Morph changes a non-pawn in place (1951). None has a standing effect. The one hand reader that reaches ordinary moves is markKind (393): a removal that empties a dealt hand lets a FEN mark stop binding. The rule rests on the state rule ${STATE_RULE}, which the refuter showed is needed: without it a FEN mark token meets.`,
    probe: (api: Api) => probeNoMeet(api, ['card:Leap|power:March', 'card:Spawn|power:March', 'card:Curse|power:March'], 6, { place: START_PAWNS }),
    refuter: { verdict: 'upheld', note: 'Kept for all 16, but only through the state rule exclusions.md:55-56; the FEN mark-token route meets without it (5 of 5 product, 7 of 7 lab). Sweep of 376,346 plies over 4,737 starts: 0 meets.' },
    label: 'no single-ply meet',
    proof: PROOF('march-power.refute.md'),
  },
  {
    id: 'amended.march-power-hooks',
    pairs: ['afterCaptureStep', 'chain', 'firstDoubleStep', 'jumpsFriends', 'kingSwap', 'lob', 'selfRemove', 'shot', 'zoneMode'].map(h => `hook:${h}|power:March`),
    evidence: [`${E}:796`, `${E}:1010`, `${E}:562`, `${E}:1736`, `${E}:924-935`, `${E}:1077-1082`, `${E}:913`, `${E}:733`, `${E}:1019-1025`, `${E}:1782`, `${E}:1914`],
    argument: 'March changes only the steps of own pawns (796); counted March skips the start rank (1736). These hooks act through archers, paladins, maesters with the own king, beasts, catapults, reavers and templars, whose victims are enemies (562, 913, 924, 1010, 1082, 733); Control and Mimic never lend to a pawn mover (1782, 1914). The firstDoubleStep pawn stands on its start rank, where its double step is legal with March off, so it has no March-changed move. A hook has no off switch. So no ply has both effects on one piece or move.',
    probe: (api: Api) => probeNoMeet(api, ['hook:firstDoubleStep|power:March', 'hook:shot|power:March'], 6),
    refuter: { verdict: 'upheld', note: 'Kept for all 9. Sweeps with lab keys, helpers and promotionSet: 0 meets; the cross-ply lines replay.' },
    label: 'no single-ply meet',
    proof: PROOF('march-power.refute.md'),
  },
  {
    id: 'amended.sacrifice-power-meet',
    pairs: [...['Burn', 'Control', 'FireStarter', 'Haste', 'Leap', 'Rage', 'RageB', 'Strike', 'Vault'].map(c => `card:${c}|power:Sacrifice`), ...['afterCaptureStep', 'chain', 'jumpsFriends', 'kingSwap', 'lob', 'selfRemove', 'shot', 'zoneMode'].map(h => `hook:${h}|power:Sacrifice`)],
    evidence: [`${R}:851-852`, `${E}:393`, `${E}:402-420`, `${E}:1535`, `${E}:1174-1181`, `${E}:1218`, `${E}:1701-1718`, `${E}:562`, `${E}:913`, `${E}:924`, `${E}:1010`, `${E}:1082`],
    argument: `setRules refuses the Sacrifice power beside a hand (rules.ts:852), so the power sits with the handless side. The only readers of the power are the spender's (1535) and the global deck readers (402-420): keepsLost is global, and the power's off switch drops the reserve exactly when the engine stops writing it, so the commutation holds. On the power side's ply only markKind (393) reads the card side's hand, and a mark beside a hand that one removal empties needs a drawn mark card, which needs a played Growth. A !S move starts on an own pawn; the hook moves take enemies only (562, 913, 1010, 1082) and touched() leaves out a jumped friend. It rests on the state rule ${STATE_RULE}.`,
    probe: (api: Api) => probeNoMeet(api, ['card:Haste|power:Sacrifice', 'hook:shot|power:Sacrifice'], 6),
    refuter: { verdict: 'upheld', note: 'Kept for all 17. 211,680 plies with mixed hands and piles, a colour swap and Mirror, MirrorB, Rescue, Rally and Mimic probes: 0 both-active card plies; hook sweeps of 24,061 plies: 0 meets.' },
    label: 'no single-ply meet',
    proof: PROOF('sacrifice-power.refute.md'),
  },
  {
    id: 'amended.sacrifice-power-quiet',
    pairs: ['Growth', 'GrowthB', 'Sacrifice', 'Salvation'].map(c => `card:${c}|power:Sacrifice`),
    evidence: [`${R}:852`, `${E}:393`, `${E}:402-420`, `${E}:1276-1280`, `${E}:1715`, `${E}:1721-1730`, `${E}:1178`],
    argument: 'The power sits with the handless side (rules.ts:852). A played Growth or GrowthB claims the draw, so its off switch clears the draw and keeps the hand, and a mark keeps binding (393, 1280). keepsLost is global (420): Sacrifice and Salvation keep the reserve in both worlds, and Salvation reads only its own side\'s reserve entries (1727). So the two items are never active on one ply.',
    probe: (api: Api) => probeNoMeet(api, ['card:Salvation|power:Sacrifice', 'card:Growth|power:Sacrifice'], 6),
    refuter: { verdict: 'upheld', note: 'Kept for all 4 with the label no interaction. Growth lines under markTurns 2 with IceWall, Firewall and mixed piles: 6 setups, 0 both active; batteries of about 15,000 plies each: 0 both active.' },
    label: 'no interaction',
    proof: PROOF('sacrifice-power.refute.md'),
  },
  {
    id: 'amended.reserve-drop-quiet',
    pairs: ['card:Sacrifice|power:Flight', 'card:Salvation|power:Flight', 'hook:firstDoubleStep|card:Salvation'],
    evidence: [`${R}:849-852`, `${E}:1535`, `${E}:2346`, `${E}:1685-1699`, `${E}:422`, `${E}:1721-1731`],
    argument: 'Flight is spendable, so it sits with the handless side (rules.ts:849-852); it is read at 1535 for its holder and at 2346 for a status only. On the Flight side\'s ply the card\'s off switch changes only the holder\'s own moves, and Flight takes nothing and moves its own pieces only. Salvation drops on empty own first-rank squares (1721-1731, never a pawn: 422), and the double step touches only its pawn square.',
    probe: (api: Api) => probeNoMeet(api, ['card:Salvation|power:Flight', 'hook:firstDoubleStep|card:Salvation'], 6),
    refuter: { verdict: 'upheld', note: 'The claim stands for all 3: Flight is never active on the holder\'s ply.' },
    label: 'no interaction',
    proof: PROOF('reserve-drop-card.refute.md'),
  },
  {
    id: 'amended.reserve-drop-meet',
    pairs: [
      'card:Sacrifice|power:Haste', 'card:Sacrifice|power:Strike', 'card:Salvation|power:Haste', 'card:Salvation|power:Strike',
      ...['afterCaptureStep', 'chain', 'jumpsFriends', 'lob', 'selfRemove', 'shot', 'zoneMode'].flatMap(h => [`hook:${h}|card:Sacrifice`, `hook:${h}|card:Salvation`]),
      'hook:promotes|card:Salvation',
    ],
    evidence: [`${R}:849-852`, `${E}:1535`, `${E}:1176-1177`, `${E}:2270`, `${E}:2375`, `${E}:1701-1719`, `${E}:1721-1731`, `${E}:1834-1836`, `${E}:1914`, `${E}:1782`],
    argument: 'Haste and Strike are spendable, so they sit with the handless side (rules.ts:849-852) and are read only for their holder (1535) or for a status (2375); their cross-ply effects under hasteCaptures and strikeCaptures need two plies. A Sacrifice move changes an own pawn in place (1701-1719); a Salvation move drops on an empty own first-rank square (1721-1731); with a pile, Growth adds a move on the own king square (1834-1836). The hook moves touch an archer, paladin, beast, catapult, reaver or templar (or a Control or Mimic mover, never a pawn or king: 1782, 1914) and enemy victims, never an own pawn, an empty drop square or the own king. Both cards keep the reserve on both sides of the commutation (keepsLost, 420).',
    probe: (api: Api) => probeNoMeet(api, ['hook:shot|card:Sacrifice', 'hook:lob|card:Salvation', 'card:Salvation|power:Haste'], 6),
    refuter: { verdict: 'upheld', note: 'The claim stands for all 19. The refuter added the Growth move on the own king square to the card\'s changed moves; no hook move touches it.' },
    label: 'no single-ply meet',
    proof: PROOF('reserve-drop-card.refute.md'),
  },
  {
    id: 'amended.spawn-pawn-hooks',
    pairs: ['firstDoubleStep', 'promotes'].flatMap(h => ['Spawn', 'Spawn2', 'SpawnK', 'SpawnK2'].map(c => `hook:${h}|card:${c}`)),
    evidence: [`${E}:1959-1980`, `${E}:1973`, `${E}:393`, `${E}:2057`, `${E}:1265-1272`, `${E}:1779`, `${E}:1782`, `${E}:1914`, `${E}:1917`, `${R}:848-852`],
    argument: `A Spawn move has from === to and drops on empty squares (1959-1980); the double step needs |to - from| = 16, and the promotion needs from !== to, so the same move never holds, and touched() leaves the empty drop square out. The only hand reads that change another move are markKind (393) and filterHeld (2057); they change only when the marker's dealt hand empties, and a mark comes only from the marker's own mark-tag move (1265-1272), whose card stays in the hand. It rests on the state rule ${STATE_RULE}: the refuter's FEN-mark route meets and is not a witness.`,
    probe: (api: Api) => probeNoMeet(api, ['hook:firstDoubleStep|card:Spawn', 'hook:promotes|card:Spawn2'], 6, { place: START_PAWNS }),
    refuter: { verdict: 'upheld', note: 'Kept for all 8 with the no-FEN-mark premise. Route probes: 344 cases, 10,712 pair checks; a 587-game walk: 0 meets.' },
    label: 'no single-ply meet',
    proof: PROOF('spawn-pawn-hooks.refute.md'),
  },
  {
    id: 'amended.firstDoubleStep-cards',
    pairs: [...['Burn', 'Control', 'Curse', 'FireStarter', 'Leap', 'March', 'Vault'].map(c => `hook:firstDoubleStep|card:${c}`), 'hook:promotes|card:Burn'],
    evidence: [`${E}:1885-1896`, `${E}:393`, `${E}:1914-1935`, `${E}:1807-1812`, `${E}:1744-1769`, `${E}:1736`, `${E}:1161-1166`],
    argument: `Burn and FireStarter move an own non-pawn and take an enemy in the capital or on the back rank (1885-1896); Leap and Vault move an own slider and take enemies, and the passed pawn is not in touched() (1744-1769); Curse moves an enemy piece (1807-1812); Control lends no promotion and takes enemies only (1914-1935); the March card skips the start rank (1736). None is a carrier of the double step or the promotion. The only hand reader that reaches ordinary moves is markKind (393), and its route needs a mark set by a side whose dealt hand holds only the card: the state rule ${STATE_RULE}.`,
    probe: (api: Api) => probeNoMeet(api, ['hook:firstDoubleStep|card:Curse', 'hook:promotes|card:Burn'], 6, { place: a => [...START_PAWNS(a), [35, a.N, a.BLACK], [21, a.B, a.WHITE], [42, a.B, a.BLACK]] }),
    refuter: { verdict: 'upheld', note: 'Kept for all 8. A 644,005-ply sweep over both sides, carrier mates, piles, played bits, always-on powers and lab keys: 0 meets.' },
    label: 'no single-ply meet',
    proof: PROOF('firstDoubleStep-cards.refute.md'),
  },
  {
    id: 'amended.growth-draw',
    pairs: ['Growth', 'GrowthB'].flatMap(c => ['Strike', 'Haste', 'Flight'].map(p => `card:${c}|power:${p}`)),
    evidence: [`${R}:849-852`, `${E}:393`, `${E}:2243`, `${E}:1276-1280`, `${E}:416`, `${E}:2346`],
    argument: `Strike, Haste and Flight are spendable, so they sit with the handless side (rules.ts:849-852). On the card side's ply nothing reads the other side's power or uses outside status (2243, 2346). On the power side's ply the card deck is read only through markKind (393); a hand of only Growth that holds a mark has a played copy, so the off switch takes the standing branch and keeps the hand. GrowthB's free ply is the card side's own ply (1276, 416). It rests on the state rule ${STATE_RULE}: an orphan-mark FEN meets.`,
    probe: (api: Api) => probeNoMeet(api, ['card:Growth|power:Strike', 'card:GrowthB|power:Haste'], 6),
    refuter: { verdict: 'upheld', note: 'Kept for all 6. Widened sweeps of about 125,000 to 145,000 judged moves each: the card never active on the power side\'s ply, the power never on the card side\'s ply, 0 meets.' },
    label: 'no single-ply meet',
    proof: PROOF('growth-draw.refute.md'),
  },
  {
    id: 'amended.shove-salvation',
    pairs: ['hook:shove|card:Salvation'],
    evidence: [`${E}:1052-1063`, `${E}:1721-1730`, `${E}:1834-1836`, `${E}:1532-1535`, `${E}:391-396`, `${E}:2040-2043`, `${E}:2057`, `${E}:1174-1182`, `${E}:1218`],
    argument: `A shove captures nothing and never moves a king (1052-1063); it touches two occupied non-king squares. Salvation drops on empty own first-rank squares (1721-1730) and Growth names the own king square (1834-1836). No spendable power wakes beside a hand (1532-1535). The one open channel is markKind (391-396, 2040-2043): a removal that empties a hand of only Salvation cards unbinds a frozen ogre, and that needs a mark that such a hand cannot set. It rests on the state rule ${STATE_RULE}.`,
    probe: (api: Api) => probeNoMeet(api, ['hook:shove|card:Salvation'], 6),
    refuter: { verdict: 'upheld', note: 'The claim holds for reachable states: 4,583 reachable plies, 124 with both active, 0 meets. Two FEN-mark cases meet and are unreachable. No invariant enforces the premise yet.' },
    label: 'no single-ply meet',
    proof: PROOF('unexplained.refute.md'),
  },
] satisfies AmendedRule[]);

export type ExclusionList = 'frozen' | 'amended';

/** The first frozen rule that excludes `pair`, or null (the old meaning: the frozen list only). */
export function excluded(pair: Pair): ExclusionRule | null {
  return FROZEN.find(r => r.applies(pair)) ?? null;
}

/** The rule that excludes `pair` under `list`: `frozen` reads FROZEN; `amended` reads FROZEN, then AMENDED. */
export function excludedBy(pair: Pair, list: ExclusionList): ExclusionRule | AmendedRule | null {
  return excluded(pair) ?? (list === 'amended' ? AMENDED.find(r => r.pairs.includes(pair.id)) ?? null : null);
}

/** The valid pairs of `universe` under `list` (SPEC 3.5: valid = universe - excluded). */
export function validPairs(universe: readonly Pair[], list: ExclusionList = 'frozen'): Pair[] {
  return universe.filter(p => !excludedBy(p, list));
}

export interface FamilyCount { raw: number; excluded: number; valid: number }

/** Raw, excluded and valid counts per pair family under `list`, and the excluded pair ids per rule. */
export function exclusionTable(universe: readonly Pair[], list: ExclusionList = 'frozen'): { counts: Record<Pair['kind'] | 'all', FamilyCount>; byRule: Record<string, string[]> } {
  const counts = {} as Record<Pair['kind'] | 'all', FamilyCount>;
  for (const k of ['HxC', 'HxP', 'CxP', 'all'] as const) counts[k] = { raw: 0, excluded: 0, valid: 0 };
  const rules = [...FROZEN.map(r => r.id), ...(list === 'amended' ? AMENDED.map(r => r.id) : [])];
  const byRule: Record<string, string[]> = Object.fromEntries(rules.map(id => [id, [] as string[]]));
  for (const pair of universe) {
    const rule = excludedBy(pair, list);
    for (const k of [pair.kind, 'all'] as const) { counts[k].raw++; if (rule) counts[k].excluded++; else counts[k].valid++; }
    if (rule) byRule[rule.id].push(pair.id);
  }
  return { counts, byRule };
}

/** The hook ids, for a check that every hook a rule names exists. */
export const KNOWN_HOOKS: readonly string[] = HOOKS;

/** A rule that was considered and not adopted. Its probe returns null while the reason still holds. */
export interface RejectedRule {
  id: string;
  /** The pairs the rule would have excluded. */
  pairs: readonly string[];
  reason: string;
  evidence: readonly string[];
  probe: (api: Api) => string | null;
}

/** The moves of `fen` under `patch` with a tag of `card`, and their results. */
function cardResults(api: Api, patch: Partial<Rules>, fen: string, card: string): Map<string, string> {
  api.setRules(patch);
  const tags = tagsOf(api, card);
  return legalWithResults(api, api.fromFen(fen), m => !!m.power && tags.includes(m.power));
}

export const REJECTED: readonly RejectedRule[] = Object.freeze([
  {
    id: 'rejected.strike-selfRemove',
    pairs: ['hook:selfRemove|card:Strike'],
    reason: 'SPEC decision 6 names Strike beside Burn. Under the lab key strikeMode: capture a paladin strikes in place and leaves the board, so the pair fires.',
    evidence: [`${E}:1659-1666`, `${E}:1600-1603`],
    probe: (api: Api) => withRules(api, () => {
      const moves = cardResults(api, { hands: [['Strike'], []] as Rules['hands'], strikeMode: 'capture' }, '4k3/8/8/n7/8/8/8/L3K3 w - - 0 1', 'Strike');
      return [...moves.keys()].some(k => k.includes('"selfRemove":true')) ? null : 'no self-removing Strike move under strikeMode: capture';
    }),
  },
] satisfies RejectedRule[]);
