/**
 * A seeded random walk over the four product modes (the port of the rule battery's walk and the
 * legacy fuzzer's random games). Each game draws its rules as the Play page does: kings from
 * `kingChoices(mode)`, one shared hand from `dealHand`, the patch from `gameConfig('play').rules`, an
 * army from `drawArmy`. With `lab`, some games add lab variations (guardReserve, classicChess,
 * secondPlayerDoubleFirstTurn, lab cards in the hands, the lab pieces C V T in the army).
 *
 * Every executed ply runs the invariant registry: the cheap checks on every ply, the costly ones on
 * every `fullEvery`-th ply by ply index (never by the walk rng, so one seed plays one game at any level).
 * The search check runs inside the costly ones on every `searchEvery`-th ply by index. `classify`
 * sees every violation before the sample cut, so the known and unknown counts are exact.
 */
import type { CardName, KingChoice, Rules } from '../../src/rules/rules';
import type { GameMode } from '../../src/rules/game-config';
import { invariantById, runInvariants, type InvariantTally } from './invariants';
import { attackOracle, cardOfMove } from './oracles';
import { moveToJson, type Api, type Color, type Move, type MoveJson, type Position, type Scenario, type Violation } from './types';

export const MODES: readonly GameMode[] = ['pieces', 'powers', 'cards', 'both'];

export interface WalkOptions {
  seed: number;
  plies: number;
  /** Add lab variations to some games. */
  lab?: boolean;
  /** Run the costly checks on every Nth ply (0: never). Default 4. */
  fullEvery?: number;
  /** Violations kept per invariant (the count is always exact). Default 5. */
  keepPerInvariant?: number;
  /** A planted fault needs only its first unclassified witness. */
  stopOnUnknown?: string;
  /** Restrict the modes (default: all four, in turn). */
  modes?: readonly GameMode[];
  /** The search check runs on every Nth ply by index (default SEARCH_EVERY of invariants.ts). */
  searchEvery?: number;
  /**
   * Called on EVERY violation, before the sample cut: the id of the known finding it matches, else
   * null. `labKeys` are the lab variations of its game (empty for a product game). Absent: no
   * violation is known.
   */
  classify?: (v: Violation, labKeys: readonly string[]) => string | null;
}

export interface WalkResult {
  seed: number;
  requestedPlies: number;
  plies: number;
  games: number;
  fullPlies: number;
  seconds: number;
  pliesPerSecond: number;
  tally: Record<string, InvariantTally>;
  /** Samples of the violations that match no known finding (FAIL), up to `keepPerInvariant` per invariant. */
  violations: Violation[];
  /** Exact counts of the violations that match no known finding, by invariant. */
  unknown: Record<string, number>;
  /** Exact counts of the known violations, by finding id. */
  known: Record<string, number>;
  /** Exact counts of the known violations, by invariant. */
  knownByInvariant: Record<string, number>;
  /** One sample per known finding id. */
  knownSamples: (Violation & { finding: string })[];
  counters: Record<string, number>;
  error?: string;
}

const message = (error: unknown): string => error instanceof Error ? `${error.message}${error.stack ? ` @ ${error.stack.split('\n')[1]?.trim()}` : ''}` : String(error);
const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

/** A FEN board from 64 letters ('' = empty), rank 8 first. */
function boardFen(board: string[]): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) { const x = board[r * 8 + f]; if (!x) empty++; else { row += (empty || '') + x; empty = 0; } }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

interface GameSetup { mode: GameMode; patch: Partial<Rules>; labKeys: string[]; start: Position; style: string; cap: number }

export function walk(api: Api, options: WalkOptions): WalkResult {
  const rng = api.mulberry32(options.seed);
  const pick = <X>(list: readonly X[]): X => list[Math.floor(rng() * list.length)];
  const cfg = api.gameConfig('play');
  const modes = options.modes ?? MODES;
  const fullEvery = options.fullEvery ?? 4, keep = options.keepPerInvariant ?? 5;
  const tally: Record<string, InvariantTally> = {};
  const violations: Violation[] = [];
  const unknown: Record<string, number> = {}, known: Record<string, number> = {}, knownByInvariant: Record<string, number> = {};
  const knownSamples: (Violation & { finding: string })[] = [];
  const counters: Record<string, number> = {};
  const count = (k: string, n = 1) => { counters[k] = (counters[k] ?? 0) + n; };
  let plies = 0, games = 0, fullPlies = 0, error: string | undefined;

  /** The product deal of one mode, then the lab variations. Returns null when setRules refuses the patch. */
  function drawRules(mode: GameMode): { patch: Partial<Rules>; labKeys: string[] } | null {
    const kings: [KingChoice | null, KingChoice | null] = cfg.hasPowers(mode) ? [0, 1].map(() => ({ ...pick(cfg.kingChoices(mode)) })) as [KingChoice, KingChoice] : [null, null];
    const pool = rng() < 0.5 ? cfg.canon.fairBand : cfg.canon.releasedDeal;
    let hand: CardName[] = cfg.hasCards(mode) ? cfg.dealHand(pool, { kings }, rng) : [];
    const labKeys: string[] = [];
    const lab: Partial<Rules> = {};
    let hands: [CardName[], CardName[]] = [hand, [...hand]];
    if (options.lab && rng() < 0.8) {
      if (rng() < 0.4) { lab.guardReserve = pick(['rank1', 'rank12', 'any'] as const); labKeys.push('guardReserve'); }
      if (rng() < 0.2) { lab.classicChess = true; labKeys.push('classicChess'); }
      if (rng() < 0.35) { lab.secondPlayerDoubleFirstTurn = true; labKeys.push('secondPlayerDoubleFirstTurn'); }
      if (cfg.hasCards(mode) && rng() < 0.5) { hand = api.shuffle([...api.ALL_CARDS], rng).slice(0, 4); hands = [hand, [...hand]]; labKeys.push('labHand'); }
      // The lab rule space beyond the deal (SPEC 12 note 7): each key alone, so a finding names its key.
      if (rng() < 0.3) { lab.markTurns = 2; labKeys.push('markTurns'); }
      if (rng() < 0.3) { lab.maesterSwapEnemy = true; labKeys.push('maesterSwapEnemy'); }
      if (rng() < 0.3) { lab.strikeMode = 'capture'; labKeys.push('strikeMode'); }
      if (cfg.hasCards(mode) && rng() < 0.3) { hands = [hands[0], api.shuffle([...api.ALL_CARDS], rng).slice(0, 4)]; labKeys.push('labHands2'); }
      if (cfg.hasCards(mode) && rng() < 0.3) {
        // A spendable king power on a handless side against a hand on the other side (setRules admits it).
        const side = rng() < 0.5 ? 0 : 1, all = cfg.kingChoices('powers');
        kings[side] = { ...pick(all) };
        hands[side] = [];
        lab.kings = [kings[0], kings[1]];
        labKeys.push('labKing');
      }
    }
    const patch = clone({ ...cfg.rules(mode, kings, hands), ...lab });
    try { api.setRules(clone(patch)); } catch { return null; }
    return { patch, labKeys };
  }

  function sparseStart(lab: boolean): Position {
    const letters = `P${api.POOL}${lab ? 'CVT' : ''}`;
    for (let attempt = 0; attempt < 50; attempt++) {
      const board = new Array<string>(64).fill('');
      const free = () => { let s: number; do s = Math.floor(rng() * 64); while (board[s]); return s; };
      board[free()] = 'K'; board[free()] = 'k';
      for (const side of [0, 1]) for (let n = Math.floor(rng() * 4); n > 0; n--) {
        const letter = pick([...letters]);
        let s = free();
        while (letter === 'P' && (s < 8 || s >= 56)) s = free();
        board[s] = side === 0 ? letter : letter.toLowerCase();
      }
      const pos = api.fromFen(`${boardFen(board)} ${rng() < 0.5 ? 'w' : 'b'} - - ${Math.floor(rng() * 90)} 30`);
      const k = api.findKing(pos.board, (pos.turn ^ 1) as Color);
      if (!attackOracle(api, pos.board, k, pos.turn)) return pos;
    }
    throw new Error('no sparse start in 50 attempts');
  }

  function newGame(): GameSetup {
    const mode = modes[games % modes.length];
    games++;
    count(`mode.${mode}`);
    let drawn = drawRules(mode);
    for (let i = 0; !drawn && i < 50; i++) drawn = drawRules(mode);
    if (!drawn) throw new Error(`no admitted rules for mode ${mode} in 50 draws`);
    const { patch, labKeys } = drawn;
    for (const k of labKeys) count(`lab.${k}`);
    let army = cfg.drawArmy(rng);
    if (patch.classicChess && rng() < 0.5) army = api.CLASSIC_CHESS;
    if (options.lab && rng() < 0.3) {
      const row = army.split('');
      const slots = row.flatMap((x, i) => (x !== 'K' ? [i] : []));
      row[pick(slots)] = pick(['C', 'V', 'T']);
      army = row.join('');
      labKeys.push('labPieces');
      count('lab.labPieces');
    }
    const roll = rng();
    const style = roll < 0.15 ? 'sparse' : roll < 0.3 ? 'clock' : 'rules';
    let start = style === 'sparse' ? sparseStart(!!options.lab) : api.startPosition(army);
    if (style === 'clock') start = { ...start, halfmove: 94 + Math.floor(rng() * 6) };
    count(`style.${style}`);
    return { mode, patch, labKeys, start, style, cap: style === 'rules' ? 40 + Math.floor(rng() * 80) : 60 };
  }

  /** Prefer moves of a rule path (a power, a capture, a drop, a swap, a shove, a promotion, a castle, a push, a pass). */
  function choose(pos: Position, legal: Move[], g: GameSetup): Move {
    if (g.style === 'sparse' && rng() < 0.5) {
      let best: Move[] = [], fewest = Infinity;
      for (const m of legal) {
        const n = api.legalMoves(api.makeMove(pos, m)).length;
        if (n < fewest) { fewest = n; best = [m]; } else if (n === fewest) best.push(m);
      }
      return pick(best);
    }
    const marked = legal.filter(m => m.power || m.captures.length || m.drop || m.swap || m.shove || m.promo || m.castle || m.pushes || m.pass);
    if (marked.length && rng() < 0.6) return pick(marked);
    return pick(legal);
  }

  const t0 = performance.now();
  try {
    gamesLoop: while (plies < options.plies) {
      const g = newGame();
      const startFen = api.toFen(g.start);
      const line: MoveJson[] = [];
      let pos = g.start, legal = api.legalMoves(pos);
      let heldBefore = 0, blackTurnsDone = 0;
      // The line of the game for the checks that need history (term.threefold): no rng is drawn here.
      const played: Move[] = [], seen = new Map<string, number>([[api.repetitionIdentity(g.start), 1]]);
      for (let n = 0; n < g.cap && plies < options.plies; n++) {
        const st = api.status(pos, () => legal);
        if (st !== 'playing') { count(`status.${st}`); break; }
        const m = choose(pos, legal, g);
        const after = api.makeMove(pos, m);
        const legalAfter = api.legalMoves(after);
        line.push(moveToJson(m));
        const full = fullEvery > 0 && plies % fullEvery === 0;
        if (full) fullPlies++;
        const ply = { index: plies, before: pos, move: m, after, legalBefore: legal };
        const key = api.repetitionIdentity(after), visits = (seen.get(key) ?? 0) + 1;
        seen.set(key, visits);
        const failed = runInvariants(api, ply, { patch: g.patch, legalAfter, heldBefore, blackTurnsDone, searchEvery: options.searchEvery, history: { start: g.start, moves: played }, visits }, { level: full ? 'full' : 'fast', tally });
        for (const f of failed) {
          const scenario: Scenario = { id: `walk-${options.seed}-g${games}`, rules: g.patch, fen: startFen, state: { ply: g.start.ply }, moves: [...line] };
          const v: Violation = {
            invariant: f.id, layer: invariantById(f.id)?.layer ?? 'L4', message: f.message, scenario, plyIndex: line.length - 1,
            oneMove: { fen: api.toFen(pos), state: { ply: pos.ply }, move: moveToJson(m), lan: api.toLan(pos, m) },
          };
          const id = options.classify ? options.classify(v, g.labKeys) : null;
          if (id) {
            if (!known[id]) knownSamples.push({ ...v, finding: id });
            known[id] = (known[id] ?? 0) + 1;
            knownByInvariant[f.id] = (knownByInvariant[f.id] ?? 0) + 1;
            continue;
          }
          unknown[f.id] = (unknown[f.id] ?? 0) + 1;
          if (unknown[f.id] <= keep) violations.push(v);
        }
        if (m.power) {
          count(`power.${api.TAG_POWER[m.power]}`);
          // The same move by its source: a card of a hand (the Mirror card for a copy), or the king power.
          count(api.RULES.hands[pos.turn].length ? `card.${cardOfMove(api, m)}` : `kingPower.${api.TAG_POWER[m.power]}`);
        }
        played.push(m);
        if (after.turn === pos.turn) { heldBefore++; count('heldPlies'); } else heldBefore = 0;
        if (pos.turn === 1 && after.turn !== 1) blackTurnsDone++;
        pos = after;
        legal = legalAfter;
        plies++;
        if (options.stopOnUnknown && unknown[options.stopOnUnknown]) break gamesLoop;
      }
    }
  } catch (e) {
    error = message(e);
  } finally {
    api.setRules();
  }
  const seconds = (performance.now() - t0) / 1000;
  return {
    seed: options.seed, requestedPlies: options.plies, plies, games, fullPlies, seconds,
    pliesPerSecond: seconds > 0 ? Math.round(plies / seconds) : 0, tally, violations, unknown, known, knownByInvariant, knownSamples, counters, ...(error ? { error } : {}),
  };
}

// --- Coverage floors (the rule battery's INCOMPLETE gate) -----------------------------------------------

/** The default walk length: a floor counts per run of this many plies. */
export const DEFAULT_PLIES = 20_000;

/**
 * The coverage floors of a walk, per run of `DEFAULT_PLIES` (rule-battery.ts: a floor scales with the
 * plies, and a run where fewer than half of the floors reach 1 is a short run). A run shorter than the
 * default can miss a scaled floor by chance: only a default-length run is a fair PASS. Each counter is one the clean engine shows
 * on every one of the seeds 20261206, 1, 2, 3 and 4 at the default length: each mode, and each power
 * and card tag that the product deal reaches. `lab` adds the lab keys of the lab walk.
 * The rule of a floor: half the lowest count of the five seeds (at least 1), with the fullEvery 4 run of the
 * fault suite. The table comes from an older engine, so most floors do not equal the rule on today's engine
 * (45 of the 54 lab floors differ); each of them still holds on the seeds 20261206 and 1 to 5. Only `card.Morph`
 * changed in the double first turn repair (2026-12-08): from 4 to 2, the rule on that engine. The repair moves the lab
 * walk onto other games, and seed 5 met only 2 Morph cards, below the old floor 4. The lab card Rescue stays
 * ungated: seeds 20261206 and 4 play it 0 times. With one Ice Wall a match (2026-12-25) `kingPower.IceWall` went from 7
 * to 2 in the product walk, the rule again: seed 2 builds 5 walls.
 */
export const WALK_FLOORS: { product: Readonly<Record<string, number>>; lab: Readonly<Record<string, number>> } = {
  product: {
    'card.Burn': 13, 'card.Control': 21, 'card.Curse': 9, 'card.EarthQuake': 12, 'card.FireStarter': 5,
    'card.Firewall': 33, 'card.Flight': 35, 'card.Freeze': 31, 'card.Haste': 10, 'card.IceWall': 6,
    'card.Leap': 3, 'card.March': 3, 'card.Mimic': 29, 'card.MirrorB': 10, 'card.MorphP': 9,
    'card.Rally': 13, 'card.Sacrifice': 27, 'card.Salvation': 24, 'card.SkyLift': 38, 'card.Strike': 28,
    'card.Vault': 28, 'kingPower.Flight': 5, 'kingPower.Freeze': 3, 'kingPower.Haste': 3,
    'kingPower.IceWall': 2, 'kingPower.Leap': 8, 'kingPower.Sacrifice': 2, 'kingPower.Strike': 5,
    'mode.both': 35, 'mode.cards': 35, 'mode.pieces': 36, 'mode.powers': 36,
  },
  lab: {
    'card.Burn': 8, 'card.Control': 11, 'card.Curse': 8, 'card.EarthQuake': 11, 'card.EarthQuakeB': 2,
    'card.FireStarter': 4, 'card.Firewall': 26, 'card.FirewallB': 3, 'card.Flight': 24, 'card.Freeze': 17,
    'card.Haste': 7, 'card.IceWall': 10, 'card.Leap': 6, 'card.March': 5, 'card.Mimic': 20, 'card.Mirror': 1,
    'card.MirrorB': 6, 'card.Morph': 2, 'card.MorphB': 3, 'card.MorphP': 6, 'card.MorphS': 1, 'card.Rage': 3,
    'card.RageB': 3, 'card.Rally': 10, 'card.Sacrifice': 15, 'card.Salvation': 16, 'card.SkyLift': 16,
    'card.Spawn': 6, 'card.Spawn2': 3, 'card.SpawnK': 2, 'card.SpawnK2': 3, 'card.Strike': 18,
    'card.Vault': 18, 'kingPower.Flight': 4, 'kingPower.Freeze': 4, 'kingPower.Haste': 4,
    'kingPower.IceWall': 10, 'kingPower.Leap': 3, 'kingPower.Sacrifice': 4, 'kingPower.Strike': 4,
    'lab.classicChess': 16, 'lab.guardReserve': 41, 'lab.labHand': 25, 'lab.labHands2': 14,
    'lab.labKing': 14, 'lab.labPieces': 41, 'lab.maesterSwapEnemy': 26, 'lab.markTurns': 33,
    'lab.secondPlayerDoubleFirstTurn': 36, 'lab.strikeMode': 32, 'mode.both': 36, 'mode.cards': 36,
    'mode.pieces': 36, 'mode.powers': 36,
  },
};

export interface FloorCheck {
  /** False for a short run: fewer than half of the floors scale to 1 or more (rule-battery.ts). */
  applied: boolean;
  missing: { counter: string; floor: number; observed: number }[];
}

/** The floors of a walk result: each counter at least its floor, scaled by the plies of the run. */
export function floorCheck(r: Pick<WalkResult, 'counters' | 'requestedPlies'>, lab: boolean): FloorCheck {
  const table = lab ? WALK_FLOORS.lab : WALK_FLOORS.product;
  const scaled = Object.entries(table).map(([k, n]) => [k, Math.floor(n * r.requestedPlies / DEFAULT_PLIES)] as const).filter(([, n]) => n >= 1);
  return { applied: scaled.length * 2 >= Object.keys(table).length, missing: scaled.filter(([k, n]) => (r.counters[k] ?? 0) < n).map(([counter, floor]) => ({ counter, floor, observed: r.counters[counter] ?? 0 })) };
}

/**
 * The verdict of a walk: FAIL when a violation matches no known finding; INCOMPLETE when the walk stops
 * early, the run is short (no floor applies) or a floor is missed; else PASS.
 */
export function walkVerdict(r: Pick<WalkResult, 'unknown' | 'error' | 'plies' | 'requestedPlies' | 'counters'>, lab: boolean): { verdict: 'PASS' | 'FAIL' | 'INCOMPLETE'; floors: FloorCheck } {
  const floors = floorCheck(r, lab);
  if (Object.values(r.unknown).some(n => n > 0)) return { verdict: 'FAIL', floors };
  const complete = !r.error && r.plies >= r.requestedPlies && floors.applied && !floors.missing.length;
  return { verdict: complete ? 'PASS' : 'INCOMPLETE', floors };
}
