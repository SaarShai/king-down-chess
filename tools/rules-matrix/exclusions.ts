/**
 * The frozen exclusion rules of the pair universe (SPEC 3.5; runs/tools/rules-matrix-and-fuzzer/exclusions.md).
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
 * when no reachable ply has both items active and meeting under that reading. The list is frozen
 * before the first coverage run; the pair composer does not edit it.
 *
 * Engine-agnostic: every probe takes the engine (`Api`) and restores its rules with `setRules()`.
 */
import type { CardName, KingChoice, PowerName, Rules } from '../../src/rules/rules';
import { pairMeets } from './active';
import { cardDetectors } from './detect-cards';
import { POWER_DETECTORS } from './detect-powers';
import { HOOKS, type Pair } from './factors';
import { canon, type Api, type Color, type Move, type Ply, type Position } from './types';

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
 * Cards whose pair with the opponent's Sacrifice power never meets (SPEC 3.4 with change note 1).
 * The power acts on the card side's plies only through the reserve: an all-zero reserve is
 * bookkeeping, and a real entry names the victims of a capture and a paladin that leaves the board.
 * March and MorphP move or change only an own pawn, a Spawn card drops on an empty square, and a
 * Mirror never plays against a handless side: none of them touches such a piece.
 */
export const SACRIFICE_QUIET: readonly CardName[] = ['March', 'MorphP', 'Spawn', 'SpawnK', 'Spawn2', 'SpawnK2', 'Mirror'];
/** The other quiet cards of the exclusion builder's list: each one meets the Sacrifice power on a capture ply (same piece). */
export const SACRIFICE_MEETS: readonly CardName[] = ['Flight', 'Mimic', 'Curse', 'SkyLift', 'FirewallB', 'EarthQuake', 'EarthQuakeB', 'Rally', 'Morph', 'MorphB', 'MorphS'];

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
 * Admission by the meet clause (SPEC 3.4 with change note 1): (1) `setRules` refuses `power` beside a
 * hand on one side at every uses value; (2) with the power on Black and the card in White's hand, no
 * executed ply of a seeded family meets: White to move (every legal move, captures too), and Black to
 * move (with a reserve for Sacrifice, so the power's own moves exist). The positions hold no spent
 * use and no played card. `pairMeets` of active.ts decides each ply, so
 * the comparison is the normal form of active.ts, not a copy. The probe counts the plies where each
 * item is active, so an empty family fails.
 */
export function probeAdmissionMeets(api: Api, power: string, cards: readonly string[], count: number): string | null {
  return withRules(api, () => {
    const pb = api.POWERS_BALANCED, king = kingOf(api, power), usesKey = api.USES_RULE[power as PowerName];
    for (const base of [{}, pb] as Partial<Rules>[]) for (const uses of [undefined, 0, 1, 3]) {
      const patch: Partial<Rules> = { ...base, kings: [king, null] as Rules['kings'], hands: [['Spawn'], []] as Rules['hands'] };
      if (usesKey && uses !== undefined) (patch as Record<string, unknown>)[usesKey] = uses;
      if (tryRules(api, patch)) return `${power} beside a hand on one side is admitted (uses ${uses ?? 'default'})`;
    }
    const detectors = cardDetectors(api), pd = POWER_DETECTORS[power as PowerName];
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

export const EXCLUSIONS: readonly ExclusionRule[] = Object.freeze([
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
    applies: cardPower(['Sacrifice'], SACRIFICE_QUIET),
    reason: 'The Sacrifice power sits with the handless opponent (setRules refuses it beside a hand). On the card side\'s plies it acts only through the reserve: keepsLost writes it after every move. After the normal form of SPEC 9 note 1 an all-zero reserve is no reserve, and a real entry names the victims of a capture and a paladin that leaves the board. March and MorphP move only an own pawn, a Spawn card drops on an empty square, and a Mirror never plays against a handless side, so no ply has both items active with a meeting effect.',
    evidence: [...ADMISSION_EVIDENCE, `${E}:420`, `${E}:1218`, `${E}:1174-1181`, `${E}:1732-1743`, `${E}:1983-1992`, `${E}:1959-1981`],
    probe: (api: Api) => probeAdmissionMeets(api, 'Sacrifice', SACRIFICE_QUIET, 10),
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

/** The first rule that excludes `pair`, or null. */
export function excluded(pair: Pair): ExclusionRule | null {
  return EXCLUSIONS.find(r => r.applies(pair)) ?? null;
}

export interface FamilyCount { raw: number; excluded: number; valid: number }

/** Raw, excluded and valid counts per pair family, and the excluded pair ids per rule. */
export function exclusionTable(universe: readonly Pair[]): { counts: Record<Pair['kind'] | 'all', FamilyCount>; byRule: Record<string, string[]> } {
  const counts = {} as Record<Pair['kind'] | 'all', FamilyCount>;
  for (const k of ['HxC', 'HxP', 'CxP', 'all'] as const) counts[k] = { raw: 0, excluded: 0, valid: 0 };
  const byRule: Record<string, string[]> = Object.fromEntries(EXCLUSIONS.map(r => [r.id, [] as string[]]));
  for (const pair of universe) {
    const rule = excluded(pair);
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
  {
    id: 'rejected.sacrifice-capture-cards',
    pairs: SACRIFICE_MEETS.map(c => `card:${c}|power:Sacrifice`),
    reason: 'The exclusion builder kept 18 quiet cards beside the Sacrifice power. After the normal form, 11 of them still meet the power on a capture ply: the reserve names the victim (a Curse, FirewallB or Earth Quake target) or a paladin that leaves the board (a Flight, Mimic, SkyLift, Rally or Morph mover). The pair meets on the same piece, so it stays valid.',
    evidence: [`${E}:420`, `${E}:1218`, `${E}:1174-1181`],
    probe: (api: Api) => {
      for (const c of SACRIFICE_MEETS) if (!/ meets at /.test(probeAdmissionMeets(api, 'Sacrifice', [c], 24) ?? '')) return `${c} x Sacrifice never meets in the probe`;
      return null;
    },
  },
] satisfies RejectedRule[]);
