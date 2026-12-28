/**
 * Tier-2 computer player: iterative-deepening PVS over one scratch board.
 *
 * Features: Zobrist transposition table (depth + bound + best move), move ordering
 * (TT move → MVV-LVA captures → killers → history), quiescence with stand-pat, delta pruning and
 * check evasions, mate-distance scores and pruning, a capped check extension, repetition and
 * 50-move draw detection, and a soft/hard time budget.
 *
 * Rules never move: every move comes from the engine's own `genPiece`, and legality is still
 * "make it, then look at your king". The only local trick is that make/unmake happens in place on
 * one `Uint8Array`, instead of `makeMove` allocating a fresh Position per node. One routine,
 * `moveSquares`, writes the squares of a move in `makeMove`'s order; `apply` calls it with the key
 * and the net sums, `applyQuiet` (the legality probe) without them. `apply` also mirrors the state
 * `makeMove` keeps beside the board. `apply-parity.test.ts` holds both to `makeMove`.
 *
 * Runs inside a Web Worker (worker.ts).
 */
import {
  legalMoves,
  A, BLACK, C, CardCtx, Color, G, GenMode, HAND_MAX, K, L, Move, P, Position, RULES, S, T, TAG_POWER, WHITE, cardAt, colorOf, drawsOnLost, makeMove, filterFree, filterHeld, filterMarks, followSq, followRing, giftNeighbours, freePass, genGuardDrops,
  KING_RAY, onlyRayAttacksCanOpen, epAfter, epAfterGift, genClassic, genHasteFollowUp, genPiece, genPowerMoves, handOf, heldCount, holdsTurn, takesAsTurn, attackedOnRays, possibleKingAttackRays, isAttacked, isMarkTag, isStill, keepsLost, landed, lapsing, materialDraw, moverOf, overShots, piece,
  beastCaptureGraph, beastLimit, beastRunAfter, filterBeastRun, withBeastChainCache, moveNumber, doubleFirstPending, nextHalfmove, powerOf, powerUses, returnable, rightsAfter, spend, squareOf, tracksLast, typeOf,
} from '../rules/engine';
import { ALL_CARDS, type CardName, type KingName, type PowerName, type Rules } from '../rules/rules';
import { VALUES, changeLinearSquare, copyLinearFrame, finishLinearMove, initLinearFrame, newLinearFrame, type LinearFrame, activeNetB64, captureEvalState, effectiveEvaluator, evalBoardAcc, evalParams, evaluatorName, netVersion, tracingLeaves, setDesignValue, setEvalParams, syncAutoTables, withEvaluatorTrace, type Evaluator } from './eval';
import { HIDDEN, NET_POWERS, nnueRefresh, nnueToggle } from './nnue/net';
import { NET2_CARDS, nnue2Card, nnue2Charges, nnue2Move, nnue2Power, nnue2Refresh, nnue2Toggle, type Net2Ctx } from './nnue/net-v2';
import { newNet3Out, nnue3Card, nnue3Charges, nnue3Out, nnue3Power, type Net3Out } from './nnue/net-v3';
import {
  markLeftIndex, Z_ALL_HI, Z_ALL_LO, Z_CASTLE_HI, Z_CASTLE_LO, Z_DRAWN_HI, Z_DRAWN_LO, Z_FREE_HI, Z_FREE_LO, Z_HASTE_HI, Z_HASTE_LO, Z_HI, Z_LAST_HI, Z_LAST_LO, Z_LEFTB_HI, Z_LEFTB_LO, Z_LEFT_HI, Z_LEFT_LO,
  Z_EP_HI, Z_EP_LO, Z_FIRST_HI, Z_FIRST_LO, Z_LO, Z_LOST_HI, Z_LOST_LO, Z_MARK_HI, Z_MARK_LO, Z_RING_HI, Z_RING_LO, Z_RAGE_HI, Z_RAGE_LO,
  Z_TURN_HI, Z_TURN_LO, Z_USED_HI, Z_USED_LO, Z_WAIT_HI, Z_WAIT_LO, Z_WARD_HI, Z_WARD_LO,
  beastRunIndex, Z_BEAST_LO, Z_BEAST_HI, combine, drawnIndex, epForKey, lastIndex, lostIndex, positionKey, usedIndex, waitIndex, zIndex,
} from '../rules/position-key';
import { ACCESS_SIZE, STOCK_BASE, boardKey128, boardWords, markAccess, readWire, repetitionIdentity, sameAccess, sideAccess, stateFlags, turnOffset, toggleWords, unlockMove, wireKey } from '../rules/repetition';

import { mulberry32 } from '../gauntlet/rng';
import type { BossArchetypeId } from '../gauntlet/types';
import { rootFeatures, rootResource } from './bot-features';
import { BOSS_STYLES, Cue, KING_HOLD_MULTIPLIERS, KING_SIGNATURE, STYLE_BUDGET_CP, STYLE_CP, isKingName, stylePoints } from './bot-policy';
import { likedMoves, OWN_KIND, ownMistakes, ownPower, tasteOf, WHOLE, type Taste } from './tempers';
import { momentOf } from './power-play';
import { eligibleChallenger, FEEL_PROFILES, GENTLE_PROFILE, feelSelect, type FeelProfile, type FeelReason, type ScoredCandidate } from './feel';
import { moveMotif, perceive, threatMotif, type Motif } from './perception';
import type { SkillName } from './skill';

export { VALUES, evaluate, evaluatorName, setEvaluator } from './eval';

export const MATE = 100_000;
/** Scores at or beyond this are mate scores; used to fold ply distance in and out of the TT. */
export const MATE_BOUND = MATE - 1000;
const INF = MATE * 2;
const MAX_PLY = 64;
/** Quiescence plies after the main search runs out of depth. */
const QMAX = 8;
/**
 * The card-capture step of the capture search: this many plies from the search horizon, the side to
 * move may also take with a card or a counted power (`takesAsTurn`), though the power gate is closed.
 * Past ply 2 the search lists no power move, so without this step it cannot see a Burn, a Vault or a
 * Control take a piece. 2: the horizon side's take and the other side's answer in kind. The count
 * starts at the hand-off from `negamax`, so a table entry needs no new key. The step runs only with
 * the card takes on (`cardTakes`); the table context keeps the tables of the two settings apart.
 */
const CARD_Q = 2;
/** A capture has to get within this of alpha to be worth searching in quiescence. */
const DELTA = 120;

// ---------------------------------------------------------------------------------------------
// Scratch state. All of it is module-level and reused between calls: the search allocates nothing
// per node except the Move objects that genPiece itself creates.

const EMPTY_KEY = -1; // Position keys are unsigned.
let board = new Uint8Array(64);
/** Each side's king byte, as `squareOf` looks for it. */
const KING_BYTE = [piece(K, WHITE), piece(K, BLACK)];
/**
 * The square of each side's king, kept through every board write (`put`, `undo`, `undoQuiet`), so a
 * node reads it and does not scan the board. `kingN` counts the king bytes of each side. The kept
 * square answers only while a side has exactly one; else `kingSq` scans, as `squareOf` does.
 */
let kingAt = new Int8Array([-1, -1]), kingN = new Int8Array(2);
/**
 * Leaf scores by position key (`evaluateNode`). The score is a function of what the key holds: the
 * squares, the side to move, and the spent, drawn, lost and waiting counts that the hold terms read.
 * The rules, the weights and the hold prices are fixed inside one search, so `initPosition` clears
 * the cache. A position comes back in the next iteration and by other move orders.
 */
const EVAL_BITS = 16, EVAL_SIZE = 1 << EVAL_BITS, EVAL_MASK = EVAL_SIZE - 1;
let evalKey = new Float64Array(EVAL_SIZE).fill(EMPTY_KEY), evalScore = new Int32Array(EVAL_SIZE);
/** Keep one net accumulator per ply. Undo selects the parent sums. */
let nnFrames = Array.from({ length: MAX_PLY + QMAX + 8 }, () => new Int32Array(2 * HIDDEN));
let nnAcc = nnFrames[0];
let nnOn = false;
/** The sums are a v2 net's (`./nnue/net-v2`, also under v3): they also hold the card, charge and power rows, which only `apply` changes. */
let nn2 = false;
/**
 * A v3 net (`./nnue/net-v3`) is active: the sums are its v2 sums, and `nnOut` holds the output vectors of
 * the context. `apply` stores the parent's vectors in `fOut` and shares them; only a context change
 * (`ctxDelta`) writes the frame's own vectors in `outFrames`. `undo` takes the parent's vectors back.
 */
let nn3 = false;
let outFrames = Array.from({ length: MAX_PLY + QMAX + 8 }, () => newNet3Out());
let nnOut: Net3Out = outFrames[0];
let fOut: Net3Out[] = new Array<Net3Out>(MAX_PLY + QMAX + 8).fill(outFrames[0]);
/** The 52-bit `positionKey`, kept incrementally: the table key and the numeric history (receipts, callers without `historyIds`). */
let hLo = 0, hHi = 0;
let hashOut = new Int32Array(2);
/**
 * Exact repetition state, one frame per ply (`repetitionIdentity`): four 128-bit board words, the state flags, the
 * card-unlock delay and the row of resource access (shared with the parent frame while it does not change).
 */
const ID_FRAMES = MAX_PLY + QMAX + 8;
let words = new Uint32Array(ID_FRAMES * 4);
let rows = Array.from({ length: ID_FRAMES }, () => new Float64Array(ACCESS_SIZE));
let rowAt = new Uint8Array(ID_FRAMES), unlockAt = new Float64Array(ID_FRAMES);
let flagsAt = new Float64Array(ID_FRAMES), delayAt = new Float64Array(ID_FRAMES);
let beastRuns = new Array<Position['beastRun']>(ID_FRAMES);
/** The move from a frame captured, removed or spent for good: no later position repeats one before it. */
let fIrreversible = new Uint8Array(ID_FRAMES);
/** The reserve slots that change the identity: returnable types of a side that draws on its reserve. */
let reserveMask = 0;

/** Undo log: one (square, previous byte) pair per write. */
const UNDO_CAP = MAX_PLY * 32;
let undoSq = new Int32Array(UNDO_CAP);
let undoPc = new Uint8Array(UNDO_CAP);
/**
 * The most squares one move writes (`moveSquares`), and the most reserve changes it logs. A move
 * clears each captured square once: at most 62, since the mover and its own king stand on two other
 * squares. Then a shove (2), from, to, drop2 and a castle (2) make 69 at most; the pushes of an Earth
 * Quake make 16 (8 neighbours). The reserve log needs one entry per capture plus 3 (a self-removed
 * mover, a Sacrifice, a Salvation): 65. `apply` and `applyQuiet` check for this much room before each
 * move, so a full log throws instead of dropping writes (typed arrays ignore a write past the end).
 */
const MOVE_WRITES_MAX = 72;
const STACK_FULL = 'search stack full: the undo log, the reserve log or the frames have no room for one more move';
let sp = 0;

let bufs: Move[][] = Array.from({ length: MAX_PLY + QMAX + 2 }, () => []);
let orderBufs: Int32Array[] = Array.from({ length: MAX_PLY + QMAX + 2 }, () => new Int32Array(96));
/**
 * `pick` on a long list: a heap of the list indexes that are not picked (`heaps`), the heap slot of each index
 * (`heapAt`) and the heap size (`heapLen`; 0 before the node builds its heap). One set for each ply, as `orderBufs`.
 */
let heaps: Int32Array[] = orderBufs.map(() => new Int32Array(0));
let heapAt: Int32Array[] = orderBufs.map(() => new Int32Array(0));
let heapLen = new Int32Array(orderBufs.length);
/** A list of `heapMin` moves or more is picked from the heap after `HEAP_FROM` picks. A short list, and a node that cuts off early, keep the scan. */
let heapMin = 128;
const HEAP_FROM = 4;
/** For the order test only: the list length from which `pick` uses the heap (Infinity: never). */
export function setPickHeap(min = 128): void { heapMin = min; }
const TT_BITS = 17, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const EXACT = 0, LOWER = 1, UPPER = 2;
/** Reverse futility pruning: margin per ply for safe non-PV nodes at depth 1..RFP_MAX_DEPTH. */
const RFP_MAX_DEPTH = 3;
const RFP_MARGIN = 150;
/** Late-move reduction table: `floor(0.75 + ln(depth) * ln(moveIndex) / 2.25)` for depth >= 3, index >= 3. */
const LMR_R: Int8Array[] = Array.from({ length: MAX_PLY }, (_, d) =>
  Int8Array.from({ length: 64 }, (_, i) => (d >= 3 && i >= 3 ? Math.floor(0.75 + Math.log(d) * Math.log(i) / 2.25) : 0)),
);
/** Keys for the power plies left below a node (`gateKeyed`); slot 0 (gate closed) leaves the key as it is. 20-bit high words, as in `combine`. */
const GATE_KEYS = 64;
const GATE_LO = new Int32Array(GATE_KEYS), GATE_HI = new Int32Array(GATE_KEYS);
for (let i = 1, x = 0x9e3779b9; i < GATE_KEYS; i++) {
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) ^ i; GATE_LO[i] = x;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) ^ i; GATE_HI[i] = x & 0xfffff;
}

function newSearchTables() {
  return {
    key: new Float64Array(TT_SIZE).fill(EMPTY_KEY),
    score: new Int32Array(TT_SIZE),
    move: new Int32Array(TT_SIZE),
    meta: new Int32Array(TT_SIZE), // depth << 2 | bound
    killers: new Int32Array((MAX_PLY + 2) * 2),
    history: new Int32Array(64 * 64),
  };
}
let ambientTables = newSearchTables();
let tables = ambientTables;
let spareTables = newSearchTables();

function prepareTables(working: typeof tables, seed?: typeof tables): void {
  if (seed) {
    for (const k of Object.keys(working) as (keyof typeof tables)[]) working[k].set(seed[k]);
  } else {
    // A key miss hides the old score, depth and move. Keep the ordering tables cold too.
    working.key.fill(EMPTY_KEY);
    working.history.fill(0);
    working.killers.fill(0);
  }
}

/**
 * `nodes` is the tick of `timeUp`: it charges the node budget and sets the clock cadence. A node that
 * `negamax` hands to `quiesce` ticks twice, and `twice` counts those, so `nodes - twice` is the number
 * of nodes visited, which a result reports. The tick itself stays: the budgets and the cadence were set in it.
 */
let nodes = 0, twice = 0, stop = false, hardDeadline = 0, rootDepth = 1, nodeBudget = Infinity;
/** Option `workClock`: the moves that `genLegal` listed since the last clock read; over `WORK_READ`, the next node reads the clock. */
let work = 0, workClock = false, clockMask = 127;
const WORK_READ = 4096;
/** Earlier game positions: exact identities by their first board word (`historyIds`), else the numeric keys. */
let gameHistory = new Set<number>();
let historyEntries = new Map<number, ReturnType<typeof readWire>[]>();
let exactHistory = false;

let rankedChains: WeakMap<readonly Move[], Map<string, RankedCapture[]>> | undefined;
let broadRoot = false;
/**
 * The table key holds the power plies left below a node (`gateKey`): the same board with power moves
 * still offered and with the gate closed has two move sets, so the two must not share an entry.
 * Off when no side has a power or a hand, or the gate never closes: then the key is the position key.
 */
let gateKeyed = false;
let recentCaptures: (Move | undefined)[] = [];

// ---------------------------------------------------------------------------------------------
// King powers (docs/RULES.md §4): the position state `Position` carries for them, mirrored here and
// kept in the incremental hash exactly as `positionKey` folds it in. One frame per `apply`.

/** The side to move at each ply. Not `root ^ (ply & 1)`: after a Haste's first move the same side moves again. */
let sideAt = new Uint8Array(MAX_PLY + QMAX + 2);
/** Uses spent per side (`Position.used`); a mutable pair, so `materialDraw` reads it with no allocation. */
let usedPair: [number, number] = [0, 0];
/** A pending free-mark move (`Position.free`), and the pending Haste square (-1 = none). */
let hasteSq = -1;
/** Freeze/Ice Wall marks, one slot per marking side (`Position.marks`): square (-1 = none), turns left (0: ended, for a Rescue), card-mode Ice Wall, Firewall. */
let markSq = new Int32Array([-1, -1]), markLeft = new Float64Array([1, 1]), markWard = new Uint8Array(2), markAll = new Uint8Array(2);
type Ring = readonly number[] | undefined;
let free = false;
/** The pending second move is a Rage's (1), a RageB's (2) or a Rally's (3), else 0 (`Position.rage`). */
let rageKind = 0;
/** Card mode: the card each side played last (`Position.last`, kept while `trackLast`), and the cards each side has drawn (`Position.drawn`). */
let lastName: (CardName | undefined)[] = [undefined, undefined];
let trackLast = false, lapse = false;
let drawnN = new Int32Array(2);
/** The card state handed to `genPowerMoves`, one object reused. */
let ctx: CardCtx = { drawn: 0, last: undefined, rescue: -1, move: 1 };
/** The full-move number (`Position.move`, for `Rules.fromMove`): one more after each of Black's whole turns. Not hashed, as in `positionKey`. */
let moveNo = 1;
/** Sacrifice reserve (`Position.lost`), kept only when `trackLost`. */
let lost = new Int32Array(32);
let trackLost = false;
/** Per side, for this search: is the uses count hashed (a counted power), is the reserve hashed (Sacrifice). */
let usedHashed = [false, false], lostHashed = [false, false];
/** Guards waiting beside the board per side (`Position.waiting`, `Rules.guardReserve`). */
let waitN = new Float64Array(2);
/** Undo log of reserve changes: index and delta. */
const LOST_CAP = MAX_PLY * 64;
let lostLogIdx = new Int32Array(LOST_CAP), lostLogDelta = new Int8Array(LOST_CAP);
let lostTop = 0;
/** One frame per `apply`: what `undo` restores. */
const FRAMES = MAX_PLY + QMAX + 8;
let linearFrames = Array.from({ length: FRAMES }, newLinearFrame);
let linear: LinearFrame | undefined;
let fBase = new Int32Array(FRAMES), fUsed0 = new Int32Array(FRAMES), fUsed1 = new Int32Array(FRAMES);
let rings = new Array<Ring>(2), fRings = new Array<Ring>(FRAMES * 2);
let fMark = new Int32Array(FRAMES), fHaste = new Int32Array(FRAMES), fLostTop = new Int32Array(FRAMES);
let fHLo = new Int32Array(FRAMES), fHHi = new Int32Array(FRAMES);
let fMark1 = new Int32Array(FRAMES), fMarkLeft = new Float64Array(FRAMES), fMarkLeft1 = new Float64Array(FRAMES), fFree = new Uint8Array(FRAMES), fWard = new Uint8Array(FRAMES);
let fWait0 = new Float64Array(FRAMES), fWait1 = new Float64Array(FRAMES);
let fMoveNo = new Float64Array(FRAMES), fRage = new Uint8Array(FRAMES), fDrawn0 = new Int32Array(FRAMES), fDrawn1 = new Int32Array(FRAMES);
let fLast0 = new Array<CardName | undefined>(FRAMES), fLast1 = new Array<CardName | undefined>(FRAMES);
let fCastle = new Uint8Array(FRAMES), fEp = new Int8Array(FRAMES), fEpKey = new Int8Array(FRAMES);
let fsp = 0;
/** A superset is sufficient. Captures can leave a bit set. Drops and promotions must add their type. */
let typesAt = new Uint16Array(FRAMES + 1);
const typesAfter = (m: Move): number => typesAt[fsp] | (1 << (m.promo ?? 0)) | (1 << (m.drop ?? 0));
/** Classic chess (`Position.castle`, `Position.ep`): the castling rights and the en-passant square (-1 = none). */
let castleR = 0, epSq = -1, classic = false;
/** The en-passant square in the key may differ from the stored move right. */
let epKeySq = -1, rootPly = 0;
/** `secondPlayerDoubleFirstTurn`: `Position.doubled`, and `doubleFirstPending` of the current frame (keyed by `Z_FIRST`). */
let dblDone = false, dblPend = false;
let lastGate = 0;
let tableKey = combine;
let fDbl = new Uint8Array(FRAMES);
/**
 * Power moves are offered only at plies 0…`powerPlyMax` (root, reply, own next move by default);
 * below that the search plays the pieces' own moves. A search heuristic, not a rule: Flight alone
 * adds ~200 moves a node while unspent. Marks and a pending Haste bind at every ply.
 */
let powerPlyMax = 2;
/**
 * The card takes of the tree (`SearchOptions.cardTakes`). On: the full search lists the sound card
 * takes past the power gate, and the capture search adds its card step (`CARD_Q`). Off: the tree
 * lists no card move past the gate, as before the card takes. `initPosition` sets it.
 */
let cardTakes = false;

/** The side that hunts the enemy king (`SearchOptions.finish`, `huntTerm`), or -1. `initPosition` clears it. */
let hunter: Color | -1 = -1;

/**
 * What one unspent use is worth to its owner, in centipawns, so the search spends it only for more
 * than that. Without this term the search would burn a one-use power on the first move that scores a
 * centipawn better. Sacrifice is priced by its reserve instead (`powerTerm`). Unlimited powers
 * (0 uses) hold nothing. `setPowerHold` overrides these for an experiment.
 */
export const HOLD_DEFAULT = Object.freeze({
  Freeze: 40, IceWall: 30, Strike: 120, Haste: 150, Flight: 60, March: 15, Leap: 20,
  // Card-only holds. SkyLift: 100 was not better than 60 in the clean gate of 2026-12-07 (2,000 games), so 60 stays.
  // Mimic, Vault and Curse keep their defaults.
  Mimic: 60, Vault: 30, Curse: 40, SkyLift: 60, GiftRing: 40, CrashLanding: 70,
  // The 2014 cards (2026-10-04). The clean gate of 2026-12-07 kept Firewall 90 and Control 100 (each
  // beat 60) and Burn 30 (45 was not better); the others keep guesses beside the measured cards'
  // places. A Mirror holds what the card it would play holds (`powerTerm`), not a number of its own.
  Rage: 180, RageB: 150, Firewall: 90, FirewallB: 40, EarthQuake: 40, EarthQuakeB: 30,
  Burn: 30, FireStarter: 60, Control: 100, Rescue: 20, Growth: 30, GrowthB: 50,
  // Rally (2026-10-05): Haste's value, unmeasured.
  Rally: 150,
  // Morph and MorphB (2026-10-06): starting guesses, unmeasured; MorphB lower (no queen).
  Morph: 150, MorphB: 120,
  // The Spawn cards (2026-10-06): starting guesses, all four unmeasured — about the pawn each adds, a
  // little more next to the king (it may shield it or block a check), and less than two for the pairs.
  Spawn: 100, SpawnK: 110, Spawn2: 180, SpawnK2: 200,
  // MorphP and MorphS (2026-10-06): starting guesses, unmeasured. MorphP about half what a knight or
  // bishop gains over the pawn (Sacrifice's share, `sacrificeHoldShare`); MorphS SkyLift's value
  // (the same move).
  MorphP: 110, MorphS: 60,
  // Each card needs a hold, except the four always-on powers (never dealt) and the cards that `powerTerm` prices.
} satisfies Record<Exclude<CardName, 'HolyLight' | 'Mercy' | 'DeathTouch' | 'Darkness' | 'Sacrifice' | 'Salvation' | 'Mirror' | 'MirrorB'>, number>);
export type PowerHold = Partial<Record<CardName, number>> & { sacrificeShare?: number; salvationShare?: number };

function sideHold({ sacrificeShare = 0.5, salvationShare = 0.5, ...over }: PowerHold = {}) {
  return { values: { ...HOLD_DEFAULT, ...over }, sacrificeShare, salvationShare };
}
let hold = [sideHold(), sideHold()];

export function setPowerHold(over?: PowerHold, sides?: readonly [PowerHold | undefined, PowerHold | undefined]): void {
  hold = [sideHold({ ...over, ...sides?.[WHITE] }), sideHold({ ...over, ...sides?.[BLACK] })];
}
/** The side of a live hold: the hold values of the cards and the two shares. */
export type SideHold = { values: Record<string, number>; sacrificeShare: number; salvationShare: number };
/** The live hold of White and Black, as the search reads it now (`setPowerHold`). Frozen copies. */
export function powerHoldState(): readonly [SideHold, SideHold] {
  const copy = (h: SideHold): SideHold => Object.freeze({ values: Object.freeze({ ...h.values }), sacrificeShare: h.sacrificeShare, salvationShare: h.salvationShare });
  return Object.freeze([copy(hold[WHITE]), copy(hold[BLACK])] as const);
}
export function withPowerHold<T>(values: PowerHold, run: () => T): T {
  const previous = hold;
  try { setPowerHold(values); return run(); }
  finally { hold = previous; }
}

/** Per side for this search: uses allowed (-1 not spendable, 0 unlimited) and the power's name. */
let usesMax = [-1, -1];
/** Per side: uses allowed for the King power itself (separate from `usesMax`, which holds hand length in card mode). */
let kingUsesMax = [-1, -1];
let powerAt: (PowerName | '')[] = ['', ''];
/**
 * Per side: the cards of its hand and pile, as `usedPair` bits, that can take a piece as the turn
 * (`takesAsTurn`; a Mirror may copy one). 0 with no hand, and always 0 with the card takes off (`cardTakes`).
 */
let takerMask = [0, 0];
/** Does side `c` still hold a card or a power that can take a piece as its turn? */
const takerLive = (c: number): boolean => (takerMask[c] & ~usedPair[c]) !== 0;
/** Per side: its card hand (`Rules.hands`); empty outside card mode. */
let handAt: (readonly CardName[])[] = [[], []];
/** Per side: the power's row in the net (`NET_POWERS`), or -1. */
let powerRow = [-1, -1];
/** v2 net: the `NET2_CARDS` row of each held-card slot, `c * HAND_MAX + k` (-1: the card has no row). */
let slotRow = new Int8Array(2 * HAND_MAX);
/** v2 net: card counts of one side before and after a move, for `apply`. Not state: filled and read inside one call. */
const cardsBefore = new Uint8Array(NET2_CARDS.length), cardsAfter = new Uint8Array(NET2_CARDS.length);

function saveScratch() {
  return {
    board, linearFrames, linear, nnFrames, nnAcc, nnOn, nn2, nn3, outFrames, nnOut, fOut, hLo, hHi, hashOut, words, rows, rowAt, unlockAt, flagsAt, delayAt, fIrreversible, reserveMask, undoSq, undoPc, sp,
    bufs, orderBufs, heaps, heapAt, heapLen, beastRuns,
    nodes, twice, stop, hardDeadline, rootDepth, nodeBudget, work, workClock, clockMask, gameHistory, historyEntries, exactHistory, rankedChains, broadRoot, gateKeyed, recentCaptures,
    sideAt, usedPair, hasteSq, markSq, markLeft, markWard, markAll, rings, fRings, free, rageKind, lastName, trackLast, lapse, drawnN, ctx, moveNo,
    lost, trackLost, usedHashed, lostHashed, waitN, lostLogIdx, lostLogDelta, lostTop,
    fBase, fUsed0, fUsed1, fMark, fHaste, fLostTop, fHLo, fHHi, fMark1, fMarkLeft, fMarkLeft1, fFree, fWard, fWait0, fWait1,
    fMoveNo, fRage, fDrawn0, fDrawn1, fLast0, fLast1, fCastle, fEp, fEpKey, fsp, castleR, epSq, classic, epKeySq, rootPly, powerPlyMax, cardTakes,
    usesMax, kingUsesMax, powerAt, takerMask, handAt, powerRow, slotRow, typesAt, kingAt, kingN, evalKey, evalScore, dblDone, dblPend, fDbl, lastGate, hunter,
  };
}

function restoreScratch(saved: ReturnType<typeof saveScratch>): void {
  ({
    board, linearFrames, linear, nnFrames, nnAcc, nnOn, nn2, nn3, outFrames, nnOut, fOut, hLo, hHi, hashOut, words, rows, rowAt, unlockAt, flagsAt, delayAt, fIrreversible, reserveMask, undoSq, undoPc, sp,
    bufs, orderBufs, heaps, heapAt, heapLen, beastRuns,
    nodes, twice, stop, hardDeadline, rootDepth, nodeBudget, work, workClock, clockMask, gameHistory, historyEntries, exactHistory, rankedChains, broadRoot, gateKeyed, recentCaptures,
    sideAt, usedPair, hasteSq, markSq, markLeft, markWard, markAll, rings, fRings, free, rageKind, lastName, trackLast, lapse, drawnN, ctx, moveNo,
    lost, trackLost, usedHashed, lostHashed, waitN, lostLogIdx, lostLogDelta, lostTop,
    fBase, fUsed0, fUsed1, fMark, fHaste, fLostTop, fHLo, fHHi, fMark1, fMarkLeft, fMarkLeft1, fFree, fWard, fWait0, fWait1,
    fMoveNo, fRage, fDrawn0, fDrawn1, fLast0, fLast1, fCastle, fEp, fEpKey, fsp, castleR, epSq, classic, epKeySq, rootPly, powerPlyMax, cardTakes,
    usesMax, kingUsesMax, powerAt, takerMask, handAt, powerRow, slotRow, typesAt, kingAt, kingN, evalKey, evalScore, dblDone, dblPend, fDbl, lastGate, hunter,
  } = saved);
  tableKey = lastGate ? gatedTableKey : combine;
}

const emptyScratch = saveScratch();
const scratchPool: ReturnType<typeof saveScratch>[] = [];
let scratchDepth = 0;

function withScratch<T>(fn: () => T): T {
  const caller = saveScratch();
  const depth = scratchDepth++;
  restoreScratch(scratchPool[depth] ??= structuredClone(emptyScratch));
  try {
    return fn();
  } finally {
    scratchPool[depth] = saveScratch();
    restoreScratch(caller);
    scratchDepth--;
  }
}

function setUsed(c: Color, v: number): void {
  if (usedHashed[c]) {
    const old = usedPair[c];
    if (handAt[c].length) {
      // Card mode: one key per played card (bit k of `used`). `positionKey` indexes them `c * 8 + k`;
      // while `HAND_MAX` is 8 the two give the same indexes. A larger `HAND_MAX` needs new keys there first.
      for (let d = old ^ v, k = 0; d; d >>= 1, k++) if (d & 1) { hLo ^= Z_USED_LO[c * HAND_MAX + k]; hHi ^= Z_USED_HI[c * HAND_MAX + k]; }
    } else {
      if (old > 0) { const i = usedIndex(c, old); hLo ^= Z_USED_LO[i]; hHi ^= Z_USED_HI[i]; }
      if (v > 0) { const i = usedIndex(c, v); hLo ^= Z_USED_LO[i]; hHi ^= Z_USED_HI[i]; }
    }
  }
  usedPair[c] = v;
}
/** The keys of side `by`'s mark on `sq`: square, turns left other than 1 (0: ended), a card-mode Ice Wall, a Firewall. */
function markKey(by: number, sq: number, left: number, ward: boolean, all: boolean, ring?: Ring): void {
  const i = by * 64 + sq;
  hLo ^= Z_MARK_LO[i]; hHi ^= Z_MARK_HI[i];
  if (left !== 1) { const i = markLeftIndex(left); hLo ^= by ? Z_LEFTB_LO[i] : Z_LEFT_LO[i]; hHi ^= by ? Z_LEFTB_HI[i] : Z_LEFT_HI[i]; }
  if (ring) for (const s of ring) { hLo ^= Z_RING_LO[by * 64 + s]; hHi ^= Z_RING_HI[by * 64 + s]; }
  if (ward) { hLo ^= Z_WARD_LO[by]; hHi ^= Z_WARD_HI[by]; }
  if (all) { hLo ^= Z_ALL_LO[by]; hHi ^= Z_ALL_HI[by]; }
}
/** Set side `by`'s mark (-1 clears it), with its keys. */
function setMark(by: number, v: number, left: number, ward = false, all = false, ring?: Ring): void {
  if (markSq[by] >= 0) markKey(by, markSq[by], markLeft[by], markWard[by] === 1, markAll[by] === 1, rings[by]);
  if (v >= 0) markKey(by, v, left, ward, all, ring);
  rings[by] = v >= 0 ? ring : undefined;
  markSq[by] = v; markLeft[by] = left; markWard[by] = v >= 0 && ward ? 1 : 0; markAll[by] = v >= 0 && all ? 1 : 0;
}
function setRage(v: number): void {
  if (rageKind) { hLo ^= Z_RAGE_LO[rageKind - 1]; hHi ^= Z_RAGE_HI[rageKind - 1]; }
  if (v) { hLo ^= Z_RAGE_LO[v - 1]; hHi ^= Z_RAGE_HI[v - 1]; }
  rageKind = v;
}
/** Set the card side `c` played last (Mirror), with its key. */
function setLast(c: number, v: CardName | undefined): void {
  const old = lastName[c];
  if (old) { const i = lastIndex(c, ALL_CARDS.indexOf(old)); hLo ^= Z_LAST_LO[i]; hHi ^= Z_LAST_HI[i]; }
  if (v) { const i = lastIndex(c, ALL_CARDS.indexOf(v)); hLo ^= Z_LAST_LO[i]; hHi ^= Z_LAST_HI[i]; }
  lastName[c] = v;
}
/** Set the cards side `c` has drawn (Growth), with its key. */
function setDrawn(c: number, v: number): void {
  if (drawnN[c] > 0) { const i = drawnIndex(c, drawnN[c]); hLo ^= Z_DRAWN_LO[i]; hHi ^= Z_DRAWN_HI[i]; }
  if (v > 0) { const i = drawnIndex(c, v); hLo ^= Z_DRAWN_LO[i]; hHi ^= Z_DRAWN_HI[i]; }
  drawnN[c] = v;
}
function setFree(v: boolean): void {
  if (v !== free) { hLo ^= Z_FREE_LO[0]; hHi ^= Z_FREE_HI[0]; free = v; }
}
function setCastle(v: number): void {
  for (let d = castleR ^ v, i = 0; d; d >>= 1, i++) if (d & 1) { hLo ^= Z_CASTLE_LO[i]; hHi ^= Z_CASTLE_HI[i]; }
  castleR = v;
}
function setEp(v: number, key: number): void {
  if (epKeySq >= 0) { hLo ^= Z_EP_LO[epKeySq & 7]; hHi ^= Z_EP_HI[epKeySq & 7]; }
  if (key >= 0) { hLo ^= Z_EP_LO[key & 7]; hHi ^= Z_EP_HI[key & 7]; }
  epSq = v;
  epKeySq = key;
}
function setHaste(v: number): void {
  if (hasteSq >= 0) { hLo ^= Z_HASTE_LO[hasteSq]; hHi ^= Z_HASTE_HI[hasteSq]; }
  if (v >= 0) { hLo ^= Z_HASTE_LO[v]; hHi ^= Z_HASTE_HI[v]; }
  hasteSq = v;
}
/** Change one reserve count, with its hash, without logging (the log is `lostAdd`'s job). */
function lostSet(i: number, v: number): void {
  if (lostHashed[i >> 4]) {
    const old = lost[i];
    if (old > 0) { const k = lostIndex(i, old); hLo ^= Z_LOST_LO[k]; hHi ^= Z_LOST_HI[k]; }
    if (v > 0) { const k = lostIndex(i, v); hLo ^= Z_LOST_LO[k]; hHi ^= Z_LOST_HI[k]; }
  }
  lost[i] = v;
}
/** Set side `c`'s waiting guards, with their keys. */
function setWait(c: number, v: number): void {
  if (waitN[c] > 0) { const i = waitIndex(c, waitN[c]); hLo ^= Z_WAIT_LO[i]; hHi ^= Z_WAIT_HI[i]; }
  if (v > 0) { const i = waitIndex(c, v); hLo ^= Z_WAIT_LO[i]; hHi ^= Z_WAIT_HI[i]; }
  waitN[c] = v;
}
function lostAdd(i: number, d: number): void {
  lostSet(i, lost[i] + d);
  lostLogIdx[lostTop] = i;
  lostLogDelta[lostTop] = d;
  lostTop++;
}

/** The unspent-power term for side `c`: what keeping its remaining uses is worth (see `hold`). */
function powerTerm(c: Color): number {
  const hand = handAt[c];
  if (hand.length) {
    // Card mode: each unplayed card holds what one use of its power holds.
    // Two Sacrifice (or Salvation) cards share one reserve, so they hold what one does (as in king mode).
    // Drawn cards count as held ones. A Mirror holds what the opponent's last card holds; a MirrorB
    // what the best other card it may double holds, so it is played before that card, not after.
    let t = 0, sacrifice = false, salvation = false, best = 0, doubles = 0;
    for (let k = 0, n = heldCount(c, drawnN[c]); k < n; k++) {
      if (usedPair[c] >> k & 1) continue;
      const card = cardAt(c, k);
      if (card === 'MirrorB') doubles++;
      else if (card === 'Mirror') t += lastName[c ^ 1] ? cardHold(c, lastName[c ^ 1]!) : 0;
      else if (card === 'Sacrifice') { sacrifice = true; best = Math.max(best, sacrificeTerm(c)); }
      else if (card === 'Salvation') { salvation = true; best = Math.max(best, salvationTerm(c)); }
      else { const v = hold[c].values[card] ?? 0; t += v; best = Math.max(best, v); }
    }
    return t + doubles * best + (sacrifice ? sacrificeTerm(c) : 0) + (salvation ? salvationTerm(c) : 0);
  }
  const n = usesMax[c];
  if (n <= 0) return 0; // no spendable power, or unlimited uses
  const left = n - usedPair[c];
  if (left <= 0) return 0;
  const p = powerAt[c];
  if (p === 'Sacrifice') return sacrificeTerm(c);
  return (p ? hold[c].values[p] ?? 0 : 0) * left;
}
/** What one card holds for side `c` (`hold`; a Sacrifice or Salvation by its reserve). */
const cardHold = (c: Color, card: CardName): number => (card === 'Sacrifice' ? sacrificeTerm(c) : card === 'Salvation' ? salvationTerm(c) : hold[c].values[card] ?? 0);
/** The value of the best piece side `c` may bring back from the reserve (0 when none). */
function bestReturnable(c: Color): number {
  let best = 0;
  for (let t = 1; t < 16; t++) if (lost[c * 16 + t] > 0 && returnable(t)) best = Math.max(best, VALUES[t]);
  return best;
}
/** An unspent Sacrifice: a share of what the best returnable piece gains over the pawn it replaces. */
function sacrificeTerm(c: Color): number {
  const best = bestReturnable(c);
  return best > VALUES[P] ? Math.round(hold[c].sacrificeShare * (best - VALUES[P])) : 0;
}
/** An unplayed Salvation card: a share of the whole piece it can return. */
const salvationTerm = (c: Color): number => Math.round(hold[c].salvationShare * bestReturnable(c));

/**
 * The power side `c` shows the net: its row while the power can still act (always-on, unlimited, or
 * uses left), else -1. A spent one-use power is no longer part of the position.
 */
const livePower = (c: Color): number => livePowerAt(c, usedPair[c]);
/** `livePower` with `used` uses spent. */
function livePowerAt(c: Color, used: number): number {
  const r = powerRow[c];
  if (r < 0) return -1;
  // Card mode: a hand can accompany only an always-on or unlimited King power (`setRules`),
  // while `usesMax` and `usedPair` track played card bits rather than King uses.
  if (handAt[c].length) return kingUsesMax[c] <= 0 ? r : -1;
  const n = usesMax[c];
  return n <= 0 || used < n ? r : -1;
}

/**
 * v2 net: the counts of the cards side `c` holds unplayed (`cards`, by `NET2_CARDS` index) with `used`
 * and `drawn`, and its charges (returned), as `net2CtxOf` reads them. Card mode: each unplayed held
 * card is a charge, also one with no row. Power mode: the uses left of a counted power, else 0.
 */
function heldRows(c: Color, used: number, drawn: number, cards: Uint8Array): number {
  cards.fill(0);
  if (!handAt[c].length) return usesMax[c] > 0 ? Math.max(0, usesMax[c] - used) : 0;
  let n = 0;
  for (let k = 0, held = heldCount(c, drawn); k < held; k++) {
    if (used >> k & 1) continue;
    const r = slotRow[c * HAND_MAX + k];
    if (r >= 0) cards[r]++;
    n++;
  }
  return n;
}

/** v2 net: the `NET2_CARDS` row of each slot of the dealt hand and the pile (`slotRow`), after `initPosition` read the hands. */
function fillSlotRows(): void {
  for (let c = 0; c < 2; c++) for (let k = 0; k < HAND_MAX; k++) slotRow[c * HAND_MAX + k] = k < handAt[c].length + RULES.piles[c].length ? NET2_CARDS.indexOf(cardAt(c as Color, k)) : -1;
}

/** v2 net: the card, charge and power context of the search's state (`net2CtxOf` of the same position). */
function searchCtx(): Net2Ctx {
  const ctx: Net2Ctx = { cards: [new Uint8Array(NET2_CARDS.length), new Uint8Array(NET2_CARDS.length)], charges: [0, 0], power: [-1, -1] };
  for (let c = 0; c < 2; c++) { ctx.charges[c] = heldRows(c as Color, usedPair[c], drawnN[c], ctx.cards[c]); ctx.power[c] = livePower(c as Color); }
  return ctx;
}

/**
 * v2 net: move side `c`'s card, charge and power rows in the sums from the state with `used` and
 * `drawn` to the state now. Only `apply` calls it, after the setters: `undo` selects the parent sums,
 * and the setters it re-runs must not touch them.
 */
function ctxDelta(c: Color, used: number, drawn: number): void {
  const before = heldRows(c, used, drawn, cardsBefore), after = heldRows(c, usedPair[c], drawnN[c], cardsAfter);
  for (let k = 0; k < cardsAfter.length; k++) if (cardsAfter[k] !== cardsBefore[k]) nnue2Card(nnAcc, c, k, cardsAfter[k] - cardsBefore[k]);
  if (after !== before) { nnue2Charges(nnAcc, c, before, -1); nnue2Charges(nnAcc, c, after, 1); }
  const was = livePowerAt(c, used), now = livePower(c);
  if (now !== was) { nnue2Power(nnAcc, c, was, -1); nnue2Power(nnAcc, c, now, 1); }
  if (nn3) {
    // The first change of this move gives the frame its own vectors, a copy of the parent's.
    if (nnOut === fOut[fsp]) { nnOut = outFrames[fsp + 1]; nnOut.set(fOut[fsp]); }
    for (let k = 0; k < cardsAfter.length; k++) if (cardsAfter[k] !== cardsBefore[k]) nnue3Card(nnOut, c, k, cardsAfter[k] - cardsBefore[k]);
    if (after !== before) nnue3Charges(nnOut, c, before, after);
    if (now !== was) { nnue3Power(nnOut, c, was, -1); nnue3Power(nnOut, c, now, 1); }
  }
}

/**
 * The king hunt (`SearchOptions.finish`), in centipawns for the hunter: how little room the enemy king has,
 * how far he stands from the centre and how near the hunter's pieces are. The evaluation knows material and
 * places, not mating nets, so without it a side that is far ahead takes pawns and drifts.
 */
const HUNT = { room: 120, edge: 40, near: 40 };
function huntTerm(c: Color): number {
  const k = kingSq(c ^ 1);
  if (k < 0) return 0;
  const f = k & 7, r = k >> 3;
  let v = (Math.max(3 - f, f - 4) + Math.max(3 - r, r - 4)) * HUNT.edge;
  for (let s = 0; s < 64; s++) {
    const pc = board[s];
    const d = Math.max(Math.abs((s & 7) - f), Math.abs((s >> 3) - r));
    if (d === 1) { if ((pc && colorOf(pc) !== c) || isAttacked(board, s, c)) v += HUNT.room; }
    if (pc && colorOf(pc) === c && typeOf(pc) !== P && typeOf(pc) !== G) v += (7 - d) * HUNT.near;
  }
  return v + (8 - neighbours(f, r)) * HUNT.room;
}
const neighbours = (f: number, r: number): number => (f % 7 ? 3 : 2) * (r % 7 ? 3 : 2) - 1;

/** The leaf score: the board's evaluation plus both sides' unspent powers, from `c`'s point of view. */
function evaluateNode(c: Color): number {
  // The key holds the side to move; `c` joins it, so a caller that asks for the other side gets its own entry.
  const key = combine(hLo, hHi) * 2 + c, idx = (hLo ^ c) & EVAL_MASK;
  // No cache read while a leaf trace runs (`withEvaluatorTrace`): the trace counts every leaf.
  const cacheable = waitN[0] <= 3 && waitN[1] <= 3;
  if (cacheable && evalKey[idx] === key && !tracingLeaves()) return evalScore[idx];
  const score = evalBoardAcc(board, c, livePower(WHITE), livePower(1), nnAcc, nnOut, linear) + powerTerm(c) - powerTerm((c ^ 1) as Color)
    // A waiting guard counts as the material it is, so entering is judged by where it stands, not by the material it adds.
    + (waitN[c] - waitN[c ^ 1]) * VALUES[G]
    + (hunter < 0 ? 0 : hunter === c ? huntTerm(hunter) : -huntTerm(hunter as Color));
  if (cacheable) { evalKey[idx] = key; evalScore[idx] = score; }
  return score;
}

// ---------------------------------------------------------------------------------------------
// Make / unmake on the scratch board, with an incremental hash.

/** Set the double-first-turn state of the frame; the key follows the pending bit (`Z_FIRST`, as `positionKey`). */
function setDouble(done: boolean, pend: boolean): void {
  if (pend !== dblPend) { hLo ^= Z_FIRST_LO[0]; hHi ^= Z_FIRST_HI[0]; }
  dblDone = done; dblPend = pend;
}
/** The first of Black's two opening moves (`doubleFirstPending`): it holds the turn and may not give check. */
const doubleFirstMove = (): boolean => dblPend;
const holdsSearchTurn = (m: Move): boolean => doubleFirstMove() || (m.power !== undefined && holdsTurn(m));
/** A move with no power tag and no pass: it is not still, sets no mark and holds no turn. Most moves are plain. */
const plainMove = (m: Move): boolean => m.power === undefined && m.pass !== true;
/** `nextHalfmove` for the search: a plain move that takes, shoves, pushes, drops or swaps nothing asks only its mover. */
const halfmoveAfter = (m: Move, hm: number): number =>
  plainMove(m) && m.captures.length === 0 && !m.shove && !m.pushes && !m.drop && !m.swap
    ? (typeOf(board[m.from]) === P ? 0 : hm + 1) : nextHalfmove(board, m, hm);

/** Square `s` changes from `old` to `v`: keep the king squares (`kingAt`, `kingN`). */
function trackKing(s: number, old: number, v: number): void {
  if (old === KING_BYTE[0] || old === KING_BYTE[1]) { const c = old === KING_BYTE[0] ? 0 : 1; kingN[c]--; if (kingAt[c] === s) kingAt[c] = -1; }
  if (v === KING_BYTE[0] || v === KING_BYTE[1]) { const c = v === KING_BYTE[0] ? 0 : 1; kingN[c]++; kingAt[c] = s; }
}
/** The square of side `c`'s king, or -1: the answer of `squareOf` for its king byte, from the kept square when it can tell. */
function kingSq(c: number): number {
  const n = kingN[c];
  if (n === 0) return -1;
  const s = kingAt[c];
  if (n === 1 && s >= 0) return s;
  const found = squareOf(board, KING_BYTE[c]);
  if (n === 1) kingAt[c] = found;
  return found;
}

/** Write `v` on square `s` and log the old byte for the undo. With `keyed`, the key and the net sums follow the write. */
function put(s: number, v: number, keyed: boolean, updateNet = nnOn): void {
  const old = board[s];
  undoSq[sp] = s;
  undoPc[sp] = old;
  sp++;
  board[s] = v;
  if ((old & 15) === K || (v & 15) === K) trackKing(s, old, v);
  if (keyed) {
    if (linear) changeLinearSquare(linear, s, old, v);
    const at = (fsp + 1) * 4, before = (old * 64 + s) * 4, after = (v * 64 + s) * 4;
    words[at] ^= boardWords[before] ^ boardWords[after];
    words[at + 1] ^= boardWords[before + 1] ^ boardWords[after + 1];
    words[at + 2] ^= boardWords[before + 2] ^ boardWords[after + 2];
    words[at + 3] ^= boardWords[before + 3] ^ boardWords[after + 3];
    if (old) { const i = zIndex(old, s); hLo ^= Z_LO[i]; hHi ^= Z_HI[i]; }
    if (v) { const i = zIndex(v, s); hLo ^= Z_LO[i]; hHi ^= Z_HI[i]; }
    if (updateNet) {
      if (nn2) { if (old) nnue2Toggle(nnAcc, old, s, -1); if (v) nnue2Toggle(nnAcc, v, s, 1); }
      else { if (old) nnueToggle(nnAcc, old, s, -1); if (v) nnueToggle(nnAcc, v, s, 1); }
    }
  }
}

/**
 * The board writes of a move that changes squares, in `makeMove`'s order: it reads the mover and the
 * piece on `to` before any write, then clears the captures, moves the shoved piece (victim first),
 * then makes the pushes, or the from, to, drop2 and castle writes. `apply` calls it with `keyed` on,
 * `applyQuiet` with it off. A still move (`isStill`) changes no square; the caller skips it.
 */
function moveSquares(m: Move, c: Color, keyed: boolean): void {
  const mover = moverOf(board, m, c), other = board[m.to];
  for (let i = 0; i < m.captures.length; i++) put(m.captures[i], 0, keyed);
  if (m.shove) { put(m.shove.to, board[m.shove.from], keyed); put(m.shove.from, 0, keyed); }
  if (m.pushes) for (const p of m.pushes) { put(p.to, board[p.from], keyed); put(p.from, 0, keyed); }
  else {
    put(m.from, m.swap ? other : 0, keyed); // not `mover`: a drop's square starts empty
    put(m.to, m.selfRemove ? 0 : landed(mover, m), keyed);
    if (m.drop2 !== undefined) put(m.drop2, mover, keyed);
    if (m.castle) { put(m.castle.to, board[m.castle.from], keyed); put(m.castle.from, 0, keyed); }
  }
}

/**
 * Make `m` with the key and the net sums: the board writes of `moveSquares`, then the power, mark,
 * turn and chess state that engine.makeMove updates, in its order. Returns the undo mark. `c` is the
 * side moving: a Freeze names an *enemy* square, so the board cannot say.
 */
function apply(m: Move, c: Color): number {
  if (sp > UNDO_CAP - MOVE_WRITES_MAX || lostTop > LOST_CAP - MOVE_WRITES_MAX || fsp + 1 >= FRAMES) throw new Error(STACK_FULL);
  const simpleNetMove = nn2 && !m.captures.length && board[m.from] !== 0 && !board[m.to] &&
    !m.swap && !m.promo && !m.castle && !m.shove && !m.pushes && !m.drop && !m.selfRemove && !isStill(m);
  if (nnOn) {
    const next = nnFrames[fsp + 1];
    if (simpleNetMove) nnue2Move(nnAcc, next, board[m.from], m.from, m.to);
    else next.set(nnAcc);
    nnAcc = next;
  }
  if (linear) {
    const next = linearFrames[fsp + 1];
    copyLinearFrame(next, linear);
    linear = next;
  }
  fOut[fsp] = nnOut;
  const base = sp;
  const at = fsp * 4;
  words[at + 4] = words[at]; words[at + 5] = words[at + 1]; words[at + 6] = words[at + 2]; words[at + 7] = words[at + 3];
  // Only a power or a drop changes the cards, uses or waiting guards; a mark on the board can change with any move.
  const updateCards = !!m.power || !!m.drop, resources = updateCards || markSq[0] >= 0 || markSq[1] >= 0;
  fHLo[fsp] = hLo; fHHi[fsp] = hHi;
  fBase[fsp] = base; fUsed0[fsp] = usedPair[0]; fUsed1[fsp] = usedPair[1];
  fRings[fsp * 2] = rings[0]; fRings[fsp * 2 + 1] = rings[1];
  fMark[fsp] = markSq[0]; fMark1[fsp] = markSq[1]; fHaste[fsp] = hasteSq; fLostTop[fsp] = lostTop;
  fMarkLeft[fsp] = markLeft[0]; fMarkLeft1[fsp] = markLeft[1]; fFree[fsp] = free ? 1 : 0;
  fWard[fsp] = markWard[0] | markWard[1] << 1 | markAll[0] << 2 | markAll[1] << 3;
  fWait0[fsp] = waitN[0]; fWait1[fsp] = waitN[1];
  fMoveNo[fsp] = moveNo; fRage[fsp] = rageKind; fDrawn0[fsp] = drawnN[0]; fDrawn1[fsp] = drawnN[1];
  fLast0[fsp] = lastName[0]; fLast1[fsp] = lastName[1];
  fCastle[fsp] = castleR; fEp[fsp] = epSq; fEpKey[fsp] = epKeySq; fDbl[fsp] = (dblDone ? 1 : 0) | (dblPend ? 2 : 0);
  const plain = plainMove(m);
  const still = !plain && isStill(m);
  const freeAction = !!m.power && holdsTurn(m), holdTurn = dblPend || freeAction;
  const run = beastRuns[fsp], nextRun = beastRuns[fsp + 1] = holdTurn ? beastRunAfter(board, m, run) : undefined;
  if (run) { const i = beastRunIndex(run); hLo ^= Z_BEAST_LO[i]; hHi ^= Z_BEAST_HI[i]; }
  if (nextRun) { const i = beastRunIndex(nextRun); hLo ^= Z_BEAST_LO[i]; hHi ^= Z_BEAST_HI[i]; }
  if (!still) {
    if (trackLost) {
      // As the engine's `loseInto`: the mover's own pieces go to its owner's reserve, which may not be `c` (a Curse moves an enemy piece).
      const mover = moverOf(board, m, c), own = colorOf(mover) * 16;
      for (let i = 0; i < m.captures.length; i++) { const v = board[m.captures[i]]; lostAdd(colorOf(v) * 16 + typeOf(v), 1); }
      if (m.selfRemove) lostAdd(own + typeOf(mover), 1);
      if (m.power === 'sacrifice' && m.promo) lostAdd(own + m.promo, -1);
      if (m.power === 'salvation' && m.drop) lostAdd(own + m.drop, -1);
    }
    if (m.drop && !m.power && waitN[c] > 0) setWait(c, waitN[c] - 1);
    if (simpleNetMove) {
      const mover = board[m.from];
      put(m.from, 0, true, false);
      put(m.to, mover, true, false);
    } else moveSquares(m, c, true);
    if (linear) finishLinearMove(board, linear);
  }
  if (castleR) setCastle(rightsAfter(castleR, m));
  if (m.power) setUsed(c, spend(c, usedPair[c], m.power, drawnN[c], m.via));
  if (m.power === 'growth' || m.power === 'growthb') setDrawn(c, drawnN[c] + 1);
  if (m.power && trackLast && handAt[c].length) setLast(c, TAG_POWER[m.power]);
  const isMark = !plain && isMarkTag(m.power);
  // Mirror of makeMove: the opponent's mark uses up a turn when this move passes the turn (an ended
  // one stays as `left` 0 while a Rescue may renew it); the mover's own ended mark goes when its turn
  // ends; a new mark replaces only the mover's own slot, and a Rescue renews it. A mark follows its piece.
  if (!still) for (let by = 0; by < 2; by++) {
    const ring = rings[by];
    if (ring) {
      const next = followRing(m, markSq[by], ring);
      setMark(by, next?.sq ?? -1, next ? markLeft[by] : 1, false, false, next?.ring);
      continue;
    }
    const s = markSq[by] >= 0 ? followSq(m, markSq[by]) : -1;
    if (s !== markSq[by]) setMark(by, s, s < 0 ? 1 : markLeft[by], markWard[by] === 1, markAll[by] === 1);
  }
  const o = c ^ 1;
  const mineSq = markSq[c], mineLeft = markLeft[c], mineWard = markWard[c] === 1, mineAll = markAll[c] === 1;
  if (markSq[o] >= 0 && !holdTurn) {
    const left = markLeft[o] - 1, stays = left > 0 || (left === 0 && lapse);
    setMark(o, stays ? markSq[o] : -1, stays ? left : 1, markWard[o] === 1, markAll[o] === 1, rings[o]); // a cleared mark stores 1: the frames are unsigned
  }
  if (mineSq >= 0 && mineLeft === 0 && !holdTurn) setMark(c, -1, 1);
  if (m.power === 'rescue') setMark(c, mineSq, mineLeft === 0 ? 1 : mineLeft + 1, mineWard, mineAll, rings[c]);
  else if (isMark) setMark(c, m.to, RULES.markTurns, (m.power === 'ward' || m.power === 'firewall') && handAt[c].length > 0, m.power === 'firewall');
  else if (m.power === 'giftring') setMark(c, m.to, 1, false, false, giftNeighbours(board, m.to));
  setFree((isMark && RULES.markFree) || m.power === 'growthb' || m.power === 'giftring');
  const rage = m.power === 'rage' || m.power === 'rageb' || m.power === 'rally';
  setHaste(m.power === 'haste' || rage ? m.to : -1);
  setRage(m.power === 'rage' ? 1 : m.power === 'rageb' ? 2 : m.power === 'rally' ? 3 : 0);
  if (!holdTurn) { hLo ^= Z_TURN_LO; hHi ^= Z_TURN_HI; toggleWords(words, at + 4, turnOffset); if (c === BLACK) moveNo++; }
  // As makeMove: `doubled` lasts while Black still moves at full move 1 after its first opening move.
  if (RULES.secondPlayerDoubleFirstTurn) { const done = c === BLACK && holdTurn && (dblDone || (dblPend && !freeAction)); setDouble(done, (holdTurn ? c : c ^ 1) === BLACK && moveNo === 1 && !done); }
  if (classic) {
    // As in makeMove: a still move keeps the right only when the side still has the move (a free
    // mark), not on the doubled first ply. The key below still uses the side that moves next.
    const ep = m.power === 'giftring' ? epAfterGift(board, epSq) : !still ? epAfter(board, m, c) : holdTurn ? epSq : -1;
    const key = ep < 0 ? -1 : epForKey({
      board, turn: (holdTurn ? c : c ^ 1) as Color, halfmove: 0, ply: rootPly + fsp + 1, move: moveNo, ...(dblDone ? { doubled: true as const } : {}),
      ep, free, haste: hasteSq < 0 ? undefined : hasteSq,
      marks: [
        markSq[0] < 0 ? undefined : { sq: markSq[0], left: markLeft[0], ward: !!markWard[0], all: !!markAll[0], ring: rings[0] },
        markSq[1] < 0 ? undefined : { sq: markSq[1], left: markLeft[1], ward: !!markWard[1], all: !!markAll[1], ring: rings[1] },
      ],
    });
    setEp(ep, key);
  }
  // A v2 net keeps the hand and the power in its sums: move those rows for each side whose spent or drawn count changed.
  if (nn2) {
    if (usedPair[0] !== fUsed0[fsp] || drawnN[0] !== fDrawn0[fsp]) ctxDelta(WHITE, fUsed0[fsp], fDrawn0[fsp]);
    if (usedPair[1] !== fUsed1[fsp] || drawnN[1] !== fDrawn1[fsp]) ctxDelta(BLACK, fUsed1[fsp], fDrawn1[fsp]);
  }
  typesAt[fsp + 1] = typesAfter(m);
  const spent = !!m.power && (handAt[c].length > 0 || usesMax[c] > 0) && usedPair[c] !== (c === WHITE ? fUsed0[fsp] : fUsed1[fsp]);
  fIrreversible[fsp] = Number(spent || (!still && (m.drop ? !m.power : m.captures.length > 0 || !!m.selfRemove)));
  fsp++;
  snapshotKey((holdTurn ? c : c ^ 1) as Color, updateCards, resources);
  return base;
}

/**
 * The exact identity of the new frame after `apply` (`repetitionIdentity` of the same position): the row of resource
 * access (recomputed after a power or a drop, else copied with the returnable reserve and the marks), the state flags
 * and the card-unlock delay. The board words are kept by `put`.
 */
function snapshotKey(c: Color, updateCards: boolean, resources: boolean): void {
  const frame = fsp - 1;
  let stock = fLostTop[frame];
  // The reserve log keeps every loss. Only returnable stock of a side that draws on it changes the row.
  while (stock < lostTop && !(reserveMask & (1 << lostLogIdx[stock]))) stock++;
  const changed = resources || stock < lostTop;
  const r = rowAt[fsp] = changed ? fsp : rowAt[frame];
  if (changed) {
    const row = rows[r];
    if (updateCards) {
      for (const side of [WHITE, BLACK] as const) sideAccess(row, side, usedPair[side], drawnN[side], waitN[side], lastName[side], lost);
      unlockAt[r] = unlockMove(row);
    } else {
      const parent = rowAt[frame];
      row.set(rows[parent]);
      unlockAt[r] = unlockAt[parent];
      for (let i = stock; i < lostTop; i++) {
        const slot = lostLogIdx[i];
        if (reserveMask & (1 << slot)) row[STOCK_BASE + slot] = lost[slot];
      }
    }
    markAccess(row, WHITE, markSq[WHITE], markLeft[WHITE], !!markWard[WHITE], !!markAll[WHITE], rings[WHITE]);
    markAccess(row, BLACK, markSq[BLACK], markLeft[BLACK], !!markWard[BLACK], !!markAll[BLACK], rings[BLACK]);
  }
  flagsAt[fsp] = stateFlags(castleR, epKeySq, hasteSq, free, rageKind, RULES.secondPlayerDoubleFirstTurn && moveNo === 1 ? (dblDone ? 2 : 1) : 0, c, beastRuns[fsp]);
  delayAt[fsp] = Math.max(0, unlockAt[r] - moveNo);
}

/** The frame's identity as `repetitionIdentity` writes it (`probeLine`). */
const frameIdentity = (frame: number): string => wireKey(words, frame * 4, flagsAt[frame], delayAt[frame], rows[rowAt[frame]], board);

/** Only squares written since the earlier position can differ from it (or change the root's count of differences). */
function boardMatches(from: number, other?: Uint8Array, differences = 0): boolean {
  let seenLow = 0, seenHigh = 0;
  for (let i = from; i < sp; i++) {
    const sq = undoSq[i], bit = 1 << (sq & 31);
    if (sq < 32) { if (seenLow & bit) continue; seenLow |= bit; }
    else { if (seenHigh & bit) continue; seenHigh |= bit; }
    if (other) differences += Number(board[sq] !== other[sq]) - Number(undoPc[i] !== other[sq]);
    else if (board[sq] !== undoPc[i]) return false;
  }
  return differences === 0;
}

/**
 * The earlier game positions for `repeated`: with `ids` (`historyIds`, the same positions as `keys`) the exact
 * identities, else the numeric keys. Call after `initPosition`: each entry counts its board's differences from the root.
 */
function setGameHistory(keys: readonly number[], ids?: readonly string[]): void {
  if (ids && ids.length !== keys.length) throw new Error('History identity count differs');
  gameHistory = new Set(keys);
  historyEntries = new Map();
  exactHistory = !!ids;
  for (const text of ids ?? []) {
    const entry = readWire(text), list = historyEntries.get(entry.words[0]);
    for (let s = 0; s < 64; s++) if (entry.board[s] !== board[s]) entry.rootDifferences++;
    if (list) list.push(entry); else historyEntries.set(entry.words[0], [entry]);
  }
}

function undo(base: number): void {
  fsp--;
  if (nnOn) nnAcc = nnFrames[fsp];
  nnOut = fOut[fsp];
  if (linear) linear = linearFrames[fsp];
  hLo = fHLo[fsp]; hHi = fHHi[fsp];
  moveNo = fMoveNo[fsp];
  dblDone = !!(fDbl[fsp] & 1); dblPend = !!(fDbl[fsp] & 2);
  castleR = fCastle[fsp]; epSq = fEp[fsp]; epKeySq = fEpKey[fsp];
  hasteSq = fHaste[fsp]; rageKind = fRage[fsp]; free = !!fFree[fsp];
  rings[0] = fRings[fsp * 2]; rings[1] = fRings[fsp * 2 + 1];
  markSq[0] = fMark[fsp]; markSq[1] = fMark1[fsp];
  markLeft[0] = fMarkLeft[fsp]; markLeft[1] = fMarkLeft1[fsp];
  const bits = fWard[fsp];
  markWard[0] = bits & 1; markWard[1] = (bits >> 1) & 1;
  markAll[0] = (bits >> 2) & 1; markAll[1] = (bits >> 3) & 1;
  drawnN[0] = fDrawn0[fsp]; drawnN[1] = fDrawn1[fsp];
  lastName[0] = fLast0[fsp]; lastName[1] = fLast1[fsp];
  usedPair[0] = fUsed0[fsp]; usedPair[1] = fUsed1[fsp];
  waitN[0] = fWait0[fsp]; waitN[1] = fWait1[fsp];
  while (lostTop > fLostTop[fsp]) { lostTop--; lost[lostLogIdx[lostTop]] -= lostLogDelta[lostTop]; }
  undoQuiet(base);
}

/**
 * The board writes of `moveSquares` only, without the key, the net sums or the other state, for the
 * legality probe. That probe runs for every pseudo-legal move at every node — ~40x more often than a
 * real make — and it throws the position away again, so maintaining the key there is pure cost.
 * Measured: it is what made the first in-place version slower than the engine's allocating `makeMove`.
 */
function applyQuiet(m: Move, c: Color): number {
  if (sp > UNDO_CAP - MOVE_WRITES_MAX) throw new Error(STACK_FULL);
  const base = sp;
  if (plainMove(m) || !isStill(m)) moveSquares(m, c, false); // a still move changes no square
  return base;
}

function undoQuiet(base: number): void {
  while (sp > base) {
    sp--;
    const s = undoSq[sp], old = undoPc[sp], cur = board[s];
    board[s] = old;
    if ((old & 15) === K || (cur & 15) === K) trackKing(s, cur, old);
  }
}

/** Off for the cross-check test only: then every move is made and the king looked at. */
let fastLegality = true;
export function setFastLegality(on: boolean): void { fastLegality = on; }

const KING_PAWN_TYPES = 1 | (1 << K) | (1 << P);
// A king or pawn attacks from an adjacent square. Two king powers also reach the next square on a ray.
const kingPawnSources = Array.from({ length: 64 }, (_, target) => {
  const squares: number[] = [];
  for (let sq = 0; sq < 64; sq++) {
    if (KING_RAY[target * 64 + sq] &&
        Math.max(Math.abs((sq & 7) - (target & 7)), Math.abs((sq >> 3) - (target >> 3))) <= 2) squares.push(sq);
  }
  return squares;
});

/**
 * The catapult hint for the engine's attack tests: 0 when `types` proves that no catapult stands on the
 * board, else -1 (look). `setFastLegality(false)` turns the hint off, so the cross-check test covers it.
 */
const lobHint = (types: number): number => (fastLegality && !(types & (1 << C)) ? 0 : -1);

function kingUnderAttack(k: number, by: Color, types: number): boolean {
  if (fastLegality && !(types & ~KING_PAWN_TYPES) && !RULES.design) {
    const squares = kingPawnSources[k];
    for (let i = 0; i < squares.length; i++) {
      const p = board[squares[i]];
      if (p && colorOf(p) === by) return isAttacked(board, k, by, 0);
    }
    return false;
  }
  return isAttacked(board, k, by, lobHint(types));
}

const attacked = (c: Color, types = typesAt[fsp]): boolean => {
  const k = kingSq(c);
  return k >= 0 && kingUnderAttack(k, (c ^ 1) as Color, types);
};

function hasLobber(by: Color): boolean {
  if (linear) return !!(linear.counts[piece(C, by)] || (overShots() && linear.counts[piece(A, by)]));
  const types = typesAt[fsp];
  return !!((types & (1 << C)) && squareOf(board, piece(C, by)) >= 0) ||
    !!((types & (1 << A)) && overShots() && squareOf(board, piece(A, by)) >= 0);
}

/**
 * Legal moves into a reused buffer: pseudo-legal, then make/unmake and look at our own king. The
 * power moves come from the engine's own `genPowerMoves`, offered while `ply <= powerPlyMax`; a
 * pending Haste allows only the hasted piece and `pass`; a mark filters what it forbids.
 */
type BeastPaths = NonNullable<Parameters<typeof genPiece>[4]>;

function genLegal(out: Move[], c: Color, mode: GenMode, ply: number, inCheckKnown?: boolean, beastPaths: BeastPaths = 'successors'): Move[] {
  genCandidates(out, c, mode, ply, beastPaths);
  const noCheck = doubleFirstMove();
  const k = kingSq(c);
  const inChk = k < 0 || (inCheckKnown ?? kingUnderAttack(k, (c ^ 1) as Color, typesAt[fsp]));
  const lob = hasLobber((c ^ 1) as Color);
  const rayOnly = !inChk && !noCheck && fastLegality && !RULES.design && onlyRayAttacksCanOpen(c);
  const rayMask = rayOnly && out.length >= 8 ? possibleKingAttackRays(board, k, (c ^ 1) as Color) : 255;
  const listed = out.length;
  let n = 0;
  for (let i = 0; i < listed; i++) {
    const m = out[i];
    if (legalCandidate(m, c, k, inChk, lob, noCheck, rayOnly, rayMask)) out[n++] = m;
  }
  out.length = n;
  if (listed >= 64 && clockMask === 7 && workClock && performance.now() >= hardDeadline) stop = true;
  return out;
}

/** The pseudo-legal moves of `genLegal`, its mark filters applied, before the legality test. */
function genCandidates(out: Move[], c: Color, mode: GenMode, ply: number, beastPaths: BeastPaths, skipBeast = false): void {
  out.length = 0;
  if (hasteSq >= 0) genHasteFollowUp(board, hasteSq, mode, out, rageKind, beastPaths);
  else {
    if (linear) {
      for (let half = 0; half < 2; half++) {
        let bits = linear.occupied[c * 2 + half];
        while (bits) {
          const s = half * 32 + 31 - Math.clz32(bits & -bits);
          bits &= bits - 1;
          if (!skipBeast || typeOf(board[s]) !== S) genPiece(board, s, mode, out, beastPaths);
        }
      }
    } else for (let s = 0; s < 64; s++) {
      const p = board[s];
      if (p && colorOf(p) === c && !(skipBeast && typeOf(p) === S)) genPiece(board, s, mode, out, beastPaths);
    }
    if (classic) genClassic(board, c, castleR, epSq, mode, out);
    if (mode === 'all' && waitN[c] > 0) genGuardDrops(board, c, out);
    if (free) { filterFree(c, true, out); if (mode === 'all') out.push(freePass(board, c)); }
    else if (mode === 'all' && ply <= powerPlyMax && usesMax[c] >= 0) {
      ctx.drawn = drawnN[c]; ctx.last = lastName[c ^ 1]; ctx.rescue = markSq[c]; ctx.move = moveNo;
      genPowerMoves(board, c, usedPair[c], trackLost ? lost : undefined, out, 0, out.length, ctx, beastPaths);
    } else if (cardTakes && mode === 'all' && ply < MAX_PLY && takerLive(c)) {
      // Past the power gate the full search still lists the takes of the side's cards (`takesAsTurn`):
      // a take is a capture, and the search looks at every capture. `ply < MAX_PLY`: the capture
      // search asks with `MAX_PLY` and adds its own bounded step (`CARD_Q`).
      const listed = out.length;
      ctx.drawn = drawnN[c]; ctx.last = lastName[c ^ 1]; ctx.rescue = markSq[c]; ctx.move = moveNo;
      genPowerMoves(board, c, usedPair[c], trackLost ? lost : undefined, out, 0, listed, ctx, beastPaths, true);
      let kept = listed;
      for (let i = listed; i < out.length; i++) {
        const m = out[i];
        if (m.captures.length && !holdsTurn(m) && gain(m) > 0) out[kept++] = m;
      }
      out.length = kept;
    }
  }
  const run = beastRuns[fsp];
  if (run) filterBeastRun(run, out);
  // Only the opponent's mark binds the side to move; its own Freeze only keeps a Curse off its piece.
  // A mark that has ended (`left` 0, for a Rescue) binds nothing.
  if (markSq[c ^ 1] >= 0 && markLeft[c ^ 1] > 0) filterMarks(c, markSq[c ^ 1], (c ^ 1) as Color, out, 0, markWard[c ^ 1] === 1, markAll[c ^ 1] === 1, board);
  const theirs = rings[c ^ 1], mine = rings[c];
  if (theirs && markLeft[c ^ 1] > 0) for (const s of theirs) filterMarks(c, s, (c ^ 1) as Color, out, 0, false, false, board);
  if (mine && markLeft[c] > 0) for (const s of mine) filterHeld(c, s, false, out, board);
  if (markSq[c] >= 0 && markLeft[c] > 0) filterHeld(c, markSq[c], markWard[c] === 1, out, board);
  // Legality is "make it, then look at our king" — but only a move that could expose the king needs
  // the look: we are in check; the king itself moves (Death Touch, Mercy and the Darkness step
  // included); a swap or a shove moves a second piece (a SkyLift or a MorphS is a swap); the mover leaves a line
  // through the king (a slider's ray opens); a capture removes a piece on such a line; or an enemy
  // catapult could use the arriving piece as its screen. The shelters and the Darkness pawn armour
  // change which pieces may be taken, never the king, so they add nothing here. The two-square
  // reaches (Death Touch's, the Darkness king's take) pass over a square next to our king, and a
  // move that empties it leaves a line through the king, so it is tested.
  // A `plusDiagFwd2Clear` archer shot two squares diagonally is blocked by the square between,
  // which is diagonally next to our king: a move that empties it leaves a line through the king, and
  // one that fills it only blocks. An `overShots` archer shoots only over a piece on the square between, which
  // is next to our king: a move that fills it can open the shot, so, like a catapult's screen, a move
  // arriving on a line through the king is tested while an enemy archer stands on the board. The other archer shots ignore blockers and the leapers are never blocked,
  // and a Morph or a MorphP changes only the type of an own piece that stays on its square (it still
  // blocks, and still screens a catapult), so nothing else can change an attack on the king — except a move
  // of a piece that is not the mover's own, which may arrive attacking it (a Curse), a FirewallB (a swap)
  // that moves an enemy piece, and an Earth Quake, which moves several pieces: those are always tested.
  // The fast branch reads the board for the first: the piece on `from` must be the mover's own (the
  // Curse tag test stays as a second guard). A drop (a waiting guard, a Salvation, a Spawn's pawn, or a
  // Spawn2's two) fills squares and empties none, so only a catapult's or an `overShots` archer's screen
  // can make it expose the king; that holds only for the shape the generators emit (`from === to`, no
  // capture, shove, push, swap, castle or self-removal), and any other drop is tested. A
  // Firewall, a Rescue and a Growth change no square. `setFastLegality(false)` turns this off for
  // the cross-check test. A design (`RULES.design`) is always tested: its Whens read the squares next to it, so any
  // arriving or leaving piece may wake a rule that attacks the king.
  if (workClock && (work += out.length) > WORK_READ && clockMask === 7 && performance.now() >= hardDeadline) {
    stop = true;
    out.length = 0;
  }
}

/**
 * Is the candidate `m` legal for `c`? `k` is c's king square (-1 for none), `inChk` whether `c` is in
 * check (or has no king), `lob` whether an enemy catapult or `overShots` archer stands on the board.
 */
function legalCandidate(m: Move, c: Color, k: number, inChk: boolean, lob: boolean, noCheck: boolean,
  rayOnly = onlyRayAttacksCanOpen(c), rayMask = 255): boolean {
  const lines = k * 64;
  let test = true, rays = 0;
  if (!noCheck && fastLegality && !inChk && !RULES.design) {
    if ((m.power !== undefined || m.pass === true) && isStill(m)) return true;
    const own = board[m.from];
    if (m.drop) {
      // Only the drop shape the generators emit fills squares and empties none; any other drop is tested.
      if (m.from === m.to && m.captures.length === 0 && !m.shove && !m.pushes && !m.swap && !m.castle && !m.selfRemove) {
        if (!lob) return true;
        test = !!(KING_RAY[lines + m.to] || (m.drop2 !== undefined && KING_RAY[lines + m.drop2]));
      }
    } else if (m.power !== 'curse' && m.pushes === undefined && m.from !== k && m.to !== k && !m.castle && !m.swap && !m.shove &&
      own !== 0 && colorOf(own) === c && typeOf(own) !== K) {
      if (!rayMask) return true;
      rays = KING_RAY[lines + m.from] | (lob ? KING_RAY[lines + m.to] : 0);
      for (let j = 0; j < m.captures.length && (rays & rayMask) !== rayMask; j++) rays |= KING_RAY[lines + m.captures[j]];
      rays &= rayMask;
      if (!rays) return true;
      if (!rayOnly) rays = 0;
      else if (!(typesAt[fsp] & ~KING_PAWN_TYPES)) return true;
    }
  }
  if (!test) return true;
  const base = applyQuiet(m, c);
  const types = typesAfter(m);
  const ok = rays ? !attackedOnRays(board, k, (c ^ 1) as Color, rays, K, lobHint(types)) :
    !attacked(c, types) && (!noCheck || !attacked((c ^ 1) as Color, types));
  undoQuiet(base);
  return ok;
}

/**
 * The legal list of a search node. The power gate is a search heuristic, not a rule: when the pieces
 * have no legal move, the list opens the gate, so mate and stalemate follow the rules (`status`).
 */
function genNode(out: Move[], c: Color, ply: number, inCheckKnown?: boolean): Move[] {
  genLegal(out, c, 'all', ply, inCheckKnown);
  // With the card takes on, the list past the gate can hold card takes alone: the pieces still have no
  // legal move then. With the card takes off, the list is empty then.
  if (ply > powerPlyMax && usesMax[c] >= 0 && (cardTakes ? !out.some(m => !m.power) : out.length === 0)) genLegal(out, c, 'all', 0, inCheckKnown);
  return out;
}

/**
 * Test probe: the search's own legal list for `pos`. `ply` 0 is the root (power moves included); a
 * later ply is a node of the tree, past the default power gate when `ply` is above 2 (`genNode`).
 * `takes`: the card takes of the tree (`SearchOptions.cardTakes`).
 */
export function searchLegal(pos: Position, ply = 0, takes = false): Move[] {
  return withScratch(() => {
    initPosition(pos, takes);
    if (!ply) return genLegal([], pos.turn, 'all', 0, undefined, 'paths');
    const gate = powerPlyMax;
    powerPlyMax = 2;
    try { return [...genNode([], pos.turn, ply)]; } finally { powerPlyMax = gate; }
  });
}

/** Legal representatives used at an unrestricted search root. */
export function searchSuccessors(pos: Position): Move[] {
  return withScratch(() => {
    initPosition(pos);
    return genLegal([], pos.turn, 'all', 0);
  });
}

// ---------------------------------------------------------------------------------------------
// Ordering.

/** Material won by a move: every victim, the promotion delta (a pawn's, a Sacrifice's or a Morph's, MorphP's included), minus the paladin's own life. */
function gain(m: Move): number {
  let g = 0;
  for (let i = 0; i < m.captures.length; i++) g += VALUES[typeOf(board[m.captures[i]])];
  if (m.promo) g += VALUES[m.promo] - VALUES[typeOf(board[m.from])];
  if (m.power === 'salvation') g += VALUES[m.drop!];
  if (m.selfRemove) g -= VALUES[typeOf(board[m.from])];
  return g;
}

/**
 * Compact move signature for TT / killer slots. Distinct chains can collide; ordering only. A Spawn2's
 * second square is bits 20…25 (never a1, so 0 is none). A MorphP is a promotion's signature (its
 * square and the new type); a MorphS shares a SkyLift's or a maester swap's on the same two squares,
 * which leave the same board.
 */
const encode = (m: Move): number =>
  (m.from | (m.to << 6) | ((m.promo ?? m.drop ?? 0) << 12) | (Math.min(m.captures.length, 15) << 16) | ((m.drop2 ?? 0) << 20)) + 1;

// Order forcing landings before other quiet moves, including the rival's
// jumps. This is an ordering hint only. Search still sees every legal reply.
function landingOrder(m: Move): number {
  const p = board[m.from], us = colorOf(p), them = (us ^ 1) as Color, king = kingSq(them);
  board[m.from] = 0;
  board[m.to] = p;
  const check = king >= 0 && isAttacked(board, king, us);
  const exposed = typeOf(p) !== G && isAttacked(board, m.to, them);
  board[m.to] = 0;
  board[m.from] = p;
  return (check ? 1 << 22 : 0) + (exposed ? -VALUES[typeOf(p)] : 1 << 20);
}

function score(moves: Move[], ply: number, ttEnc: number, refutation = 0): Int32Array {
  if (orderBufs[ply].length < moves.length) orderBufs[ply] = new Int32Array(moves.length * 2);
  const s = orderBufs[ply];
  heapLen[ply] = 0;
  const k0 = tables.killers[ply * 2], k1 = tables.killers[ply * 2 + 1];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i], enc = encode(m);
    // A Spawn is ordered as a quiet move (killers, history): its pawns about repay the card's hold, so
    // it wins no material, and the capture tier tried its up to 28 pairs first for more nodes
    // (2026-10-06: depth 4 on 12 positions, 172k nodes as quiet moves, 192k–199k as gains).
    if (enc === ttEnc) s[i] = 1 << 28;
    else if (enc === refutation && m.captures.length) s[i] = 1 << 27;
    else if (m.captures.length || m.promo || m.power === 'salvation') s[i] = (1 << 24) + gain(m) * 16 - VALUES[m.drop ?? typeOf(board[m.from])];
    else if (enc === k0) s[i] = (1 << 23) + 1;
    else if (enc === k1) s[i] = 1 << 23;
    else if (m.power === 'crashlanding') s[i] = landingOrder(m);
    else s[i] = Math.min(tables.history[(m.from << 6) | m.to], (1 << 22) - 1);
  }
  return s;
}

/** The heap order of two list indexes: the higher score first, then the lower index (the scan's first maximum). */
const sinks = (s: Int32Array, a: number, b: number): boolean => s[a] < s[b] || (s[a] === s[b] && a > b);
function siftDown(h: Int32Array, at: Int32Array, s: Int32Array, slot: number, size: number): void {
  const x = h[slot];
  for (;;) {
    let child = slot * 2 + 1;
    if (child >= size) break;
    if (child + 1 < size && sinks(s, h[child], h[child + 1])) child++;
    if (!sinks(s, x, h[child])) break;
    h[slot] = h[child]; at[h[slot]] = slot; slot = child;
  }
  h[slot] = x; at[x] = slot;
}

/**
 * Selection sort, one pick per iteration: no allocation, and cutoffs skip the rest of the work.
 * A long list (a beast's chains) changes to a heap after the first picks. The heap gives the scan's order
 * exactly: the first index with the highest score, and the swap that puts the front move on the picked index.
 */
function pick(moves: Move[], s: Int32Array, i: number, ply: number): void {
  const n = moves.length;
  let b = i;
  if (n < heapMin || i < HEAP_FROM) {
    for (let j = i + 1; j < n; j++) if (s[j] > s[b]) b = j;
    if (b === i) return;
  } else {
    if (heaps[ply].length < n) { heaps[ply] = new Int32Array(n * 2); heapAt[ply] = new Int32Array(n * 2); }
    const h = heaps[ply], at = heapAt[ply];
    let size = heapLen[ply];
    if (size === 0) {
      size = n - i;
      for (let j = 0; j < size; j++) { h[j] = i + j; at[i + j] = j; }
      for (let slot = (size >> 1) - 1; slot >= 0; slot--) siftDown(h, at, s, slot, size);
    }
    b = h[0];
    if (b !== i) {
      // The front move goes to index b with its score: its heap slot now names b, and it can only sink.
      const m = moves[i]; moves[i] = moves[b]; moves[b] = m;
      const v = s[i]; s[i] = s[b]; s[b] = v;
      const slot = at[i];
      h[slot] = b; at[b] = slot; siftDown(h, at, s, slot, size);
    }
    // The picked move leaves the heap: the last slot fills the root.
    const last = h[--size];
    if (size > 0) { h[0] = last; at[last] = 0; siftDown(h, at, s, 0, size); }
    heapLen[ply] = size;
    return;
  }
  const m = moves[i]; moves[i] = moves[b]; moves[b] = m;
  const v = s[i]; s[i] = s[b]; s[b] = v;
}
/** For the order test only: the order in which `pick` gives a list with these scores. */
export function pickOrder(scores: ArrayLike<number>): number[] {
  return withScratch(() => {
    const moves = Array.from(scores, (_, from) => ({ from, to: 0, captures: [] }) as Move), s = Int32Array.from(scores);
    heapLen[0] = 0;
    for (let i = 0; i < moves.length; i++) pick(moves, s, i, 0);
    return moves.map(m => m.from);
  });
}

// ---------------------------------------------------------------------------------------------
// Draws and the transposition table.

/**
 * Two-fold inside the search (and against the supplied game history) counts as a draw.
 * Pawn moves reset the halfmove clock but need not be irreversible here: an Ogre
 * can shove a pawn backward (and a Maester can swap it). Scan the whole path — every ply, not every
 * second one: a Haste turn takes two plies, and the key carries the side to move anyway.
 */
function repeated(ply: number): boolean {
  const at = ply * 4, a = words[at];
  // A capture or a spent use is a barrier on this path, even where pawn moves reset the clock.
  for (let p = ply - 1; p >= 0 && !fIrreversible[p]; p--) {
    const i = p * 4;
    if (a === words[i] && words[at + 1] === words[i + 1] && words[at + 2] === words[i + 2] && words[at + 3] === words[i + 3] &&
      flagsAt[ply] === flagsAt[p] && delayAt[ply] === delayAt[p] && sameAccess(rows[rowAt[ply]], rows[rowAt[p]]) && boardMatches(fBase[p])) return true;
  }
  if (!exactHistory) return gameHistory.has(combine(hLo, hHi));
  const past = historyEntries.get(a);
  if (past) for (let i = 0; i < past.length; i++) {
    const k = past[i];
    if (words[at + 1] === k.words[1] && words[at + 2] === k.words[2] && words[at + 3] === k.words[3] && flagsAt[ply] === k.flags &&
      delayAt[ply] === k.delay && sameAccess(rows[rowAt[ply]], k.access) && boardMatches(0, k.board, k.rootDifferences)) return true;
  }
  return false;
}

const toTT = (s: number, ply: number): number => (s >= MATE_BOUND ? s + ply : s <= -MATE_BOUND ? s - ply : s);
const fromTT = (s: number, ply: number): number => (s >= MATE_BOUND ? s - ply : s <= -MATE_BOUND ? s + ply : s);

function ttStore(key: number, idx: number, depth: number, s: number, bound: number, enc: number, ply: number): void {
  const meta = (depth << 2) | bound;
  if (tables.key[idx] === key && (tables.meta[idx] >> 2) > depth && bound !== EXACT) return;
  // Keep the prior ordering hint on a collision, but never after a cold clear.
  tables.move[idx] = enc || (tables.key[idx] === EMPTY_KEY ? 0 : tables.move[idx]);
  tables.key[idx] = key;
  tables.score[idx] = toTT(s, ply);
  tables.meta[idx] = meta;
}

// ---------------------------------------------------------------------------------------------
// Search.

const timeUp = (): boolean => {
  if (stop || nodes >= nodeBudget) return stop = true;
  // A node with king powers can cost 125 µs under load, so 1024 nodes overran the deadline by 130 ms; 128 nodes cost 16 ms.
  if ((++nodes & clockMask) === 0 && performance.now() > hardDeadline) stop = true;
  // A beast's chains can list 54,590 moves in one node (50 ms), so 128 nodes overran an 800 ms budget by 0.8 s (decision 44).
  if (work > WORK_READ) { work = 0; if (performance.now() > hardDeadline) stop = true; }
  return stop;
};

/** Terminal rules shared by root, full search and capture continuations. */
function terminalScore(c: Color, ply: number, hm: number): number | null {
  if (kingSq(c) < 0) return -MATE + ply;
  if (kingSq(c ^ 1) < 0) return MATE - ply;
  if ((RULES.fiftyMove && hm >= 100) || (RULES.threefold && ply > 0 && repeated(ply)) ||
      materialDraw(board, usedPair, trackLost ? lost : undefined, waitN, drawnN, lastName, markSq[0] >= 0 || markSq[1] >= 0)) {
    // Mate ends the game before a draw-clock/history condition can claim it.
    return attacked(c) && genNode(bufs[ply], c, ply).length === 0 ? -MATE + ply : 0;
  }
  return null;
}

interface RankedCapture { move: Move; gain: number; order: number }
const NO_RANKED_CAPTURES: RankedCapture[] = [];
function rankCaptures(moves: readonly Move[]): RankedCapture[] {
  if (!moves.length) return NO_RANKED_CAPTURES;
  return moves.map(move => {
    const value = gain(move);
    return { move, gain: value, order: value * 16 - VALUES[move.drop ?? typeOf(board[move.from])] };
  }).sort((a, b) => b.order - a.order);
}
function rankedBeast(from: number): RankedCapture[] {
  const { moves, victims } = beastCaptureGraph(board, from);
  if (workClock) work += moves.length;
  if (!moves.length) return NO_RANKED_CAPTURES;
  if (!rankedChains) return rankCaptures(moves);
  // Values stay fixed in this search. Only the types on reachable squares affect gain.
  let types = '';
  for (const sq of victims) types += String.fromCharCode(typeOf(board[sq]));
  let byTypes = rankedChains.get(moves);
  if (!byTypes) { byTypes = new Map(); rankedChains.set(moves, byTypes); }
  let ranked = byTypes.get(types);
  if (!ranked) {
    ranked = rankCaptures(moves);
    if (byTypes.size < 4) byTypes.set(types, ranked);
  }
  return ranked;
}

/**
 * One legal piece move suffices to rule out stalemate before evaluating the position. The answer does
 * not depend on the order of the pieces, so the pawns go first: a pawn lists the fewest moves.
 */
function provesLegalMove(moves: Move[], c: Color, k: number, lob: boolean, noCheck: boolean): boolean {
  if (fastLegality && linear && !noCheck && k >= 0 && powerAt[c] !== 'Darkness') {
    for (let half = 0; half < 2; half++) {
      let pawns = linear.pawns[c * 2 + half];
      while (pawns) {
        const from = half * 32 + 31 - Math.clz32(pawns & -pawns), to = from + (c === WHITE ? 8 : -8);
        pawns &= pawns - 1;
        // A single push cannot expose a safe king off its lines. Promotions and designs take the ordinary path.
        if (to >= 8 && to < 56 && !board[to] && !KING_RAY[k * 64 + from] &&
            (!lob || !KING_RAY[k * 64 + to])) return true;
      }
    }
  }
  const pawn = piece(P, c);
  for (let pass = 0; pass < 2; pass++) {
    for (let from = 0; from < 64; from++) {
      const p = board[from];
      if (pass === 0 ? p !== pawn : !p || p === pawn || colorOf(p) !== c) continue;
      moves.length = 0;
      genPiece(board, from, 'all', moves, 'single');
      for (let i = 0; i < moves.length; i++) {
        if (legalCandidate(moves[i], c, k, k < 0, lob, noCheck)) return true;
      }
    }
  }
  return false;
}

/** A promotion that captures nothing. Quiescence searches it with the captures: it wins material too. */
const quietPromotion = (m: Move): boolean => !m.captures.length && m.promo !== undefined && !m.power;
const promoBuf: Move[] = [];
// Count two ranks for the ordinary March and three for its longer trial.
const promotionReach = (c: Color): number => RULES.marchStep === 'three' && powerAt[c] === 'March' ? 24 : 16;

/**
 * Append side `c`'s quiet promotions to a captures-only list. March can advance several ranks
 * and the Darkness pawn steps diagonally, so each pawn that near asks
 * the generator. For a node with no mark, Haste or free move: the caller filters legality.
 */
function addQuietPromotions(out: Move[], c: Color): void {
  const reach = promotionReach(c);
  const lo = c === WHITE ? 56 - reach : 8, hi = c === WHITE ? 56 : 8 + reach;
  for (let s = lo; s < hi; s++) {
    const p = board[s];
    if (!p || typeOf(p) !== P || colorOf(p) !== c) continue;
    promoBuf.length = 0;
    genPiece(board, s, 'all', promoBuf, 'single');
    for (let i = 0; i < promoBuf.length; i++) if (quietPromotion(promoBuf[i])) out.push(promoBuf[i]);
  }
  if (RULES.design) {
    for (let s = 0; s < 64; s++) {
      const p = board[s];
      if (!p || typeOf(p) !== T || colorOf(p) !== c) continue;
      promoBuf.length = 0;
      genPiece(board, s, 'all', promoBuf, 'single');
      for (let i = 0; i < promoBuf.length; i++) if (quietPromotion(promoBuf[i])) out.push(promoBuf[i]);
    }
  }
  promoBuf.length = 0;
}

function quiesce(alpha: number, beta: number, ply: number, qdepth: number, hm: number, checked?: boolean, cards = 0): number {
  if (timeUp()) return 0;
  if (checked !== undefined) twice++; // only `negamax` passes `checked`, and it ticked for this node already
  const c = sideAt[ply] as Color;
  const terminal = checked === undefined ? terminalScore(c, ply, hm) : null;
  if (terminal != null) return terminal;
  if (ply >= MAX_PLY + QMAX) return evaluateNode(c);
  const inChk = checked ?? attacked(c);
  // Stalemate is terminal even at the capture-search horizon, before stand-pat. A power starts here only when no piece can move.
  let moves: Move[];
  let best: number;
  let streams: RankedCapture[][] | undefined;
  let otherCapturesPending = false, maxOtherOrder = Infinity, maxOtherGain = Infinity;
  let lazy = false, king = -1, lobber = false, skipCheck = false;
  if (inChk) {
    moves = genNode(bufs[ply], c, MAX_PLY, inChk);
    if (!moves.length) return -MATE + ply;
    best = -INF; // no stand-pat while in check: every evasion has to be looked at
  } else {
    // Out of check only the captures are searched, so test the others' legality only until one
    // legal move proves this is no stalemate: the same answer as `genLegal`, for far fewer probes.
    moves = bufs[ply];
    const short = beastLimit() > 1 && !!(typesAt[fsp] & (1 << S)) && squareOf(board, piece(S, c)) >= 0;
    const noCheck = doubleFirstMove();
    const k = kingSq(c);
    const lob = hasLobber((c ^ 1) as Color);
    const none = k < 0; // no king: genLegal tests every move, as in check
    // A node with no mark, Haste or free move proves "not stalemate" with its first legal piece move,
    // stands pat, and only then lists its captures: the same tree as the full list, for less work.
    const clean = hasteSq < 0 && !free && markSq[0] < 0 && markSq[1] < 0 && !beastRuns[fsp];
    const proved = clean && provesLegalMove(moves, c, k, lob, noCheck);
    let any = proved;
    if (!proved) {
      genCandidates(moves, c, 'all', MAX_PLY, short ? 'single' : 'successors');
      for (let i = 0; !any && i < moves.length; i++) any = legalCandidate(moves[i], c, k, none, lob, noCheck);
    }
    // A single atomic move proves this is no stalemate. Otherwise check the full list.
    if (!any) {
      moves = genNode(moves, c, MAX_PLY, false);
      if (!moves.length) return 0;
    }
    best = evaluateNode(c);
    // `<= 0`: an evasion in check at depth 0 hands depth -1 on, and that node must stop too.
    if (best >= beta || qdepth <= 0) return best;
    if (best > alpha) alpha = best;
    // The captures-only generator; the power gate is closed here unless it never closes.
    const capturesOnly = powerPlyMax < MAX_PLY;
    // The card-capture step (`CARD_Q`) runs at this node. The delta test: no take can lift the stand-pat
    // to alpha. Not beside a Beast that chains (`short`): the merged Beast streams below list the other
    // captures late and without the Beast's own, which a card's "not its own move" rule reads, so the
    // step would list other takes under `broadRoot` than without it.
    const cardStep = cards > 0 && proved && !short && capturesOnly && takerLive(c) && best + maxVictimValue(typesAt[fsp]) + DELTA >= alpha;
    if (short && any) {
      const merge = broadRoot && capturesOnly && clean;
      if (merge) {
        streams = [];
        // Other pieces capture one victim. A promotion, design or negative removal value can exceed that bound.
        let maxVictim = 0, minAttacker = Infinity, promotionPossible = false;
        for (let from = 0; from < 64; from++) {
          const occupant = board[from];
          if (!occupant) continue;
          const type = typeOf(occupant);
          if (colorOf(occupant) !== c) {
            maxVictim = Math.max(maxVictim, VALUES[type]);
            continue;
          }
          if (type !== S) {
            minAttacker = Math.min(minAttacker, VALUES[type]);
            // A March pawn can promote from farther away than an ordinary pawn.
            if (type === P && (c === WHITE ? 63 - from : from) < 8 + promotionReach(c)) promotionPossible = true;
            continue;
          }
          const ranked = rankedBeast(from);
          if (ranked.length) streams.push(ranked);
        }
        otherCapturesPending = true;
        if (!RULES.design && !classic && !promotionPossible && VALUES[L] >= 0 &&
            Number.isFinite(maxVictim) && Number.isFinite(minAttacker)) {
          maxOtherGain = maxVictim;
          maxOtherOrder = 16 * maxVictim - minAttacker;
        }
        moves.length = 0;
      } else if (capturesOnly && clean) {
        genCandidates(moves, c, 'captures', MAX_PLY, 'successors');
        addQuietPromotions(moves, c);
      } else genCandidates(moves, c, 'all', MAX_PLY, 'successors');
    }
    if (!short && proved) {
      genCandidates(moves, c, capturesOnly ? 'captures' : 'all', MAX_PLY, 'successors');
      if (capturesOnly) addQuietPromotions(moves, c);
    }
    // The card-capture step: the sound takes of the side's cards join the list (`soundTake`). A take
    // after which the same side moves again stays out.
    if (cardStep) {
      const listed = moves.length;
      ctx.drawn = drawnN[c]; ctx.last = lastName[c ^ 1]; ctx.rescue = markSq[c]; ctx.move = moveNo;
      genPowerMoves(board, c, usedPair[c], trackLost ? lost : undefined, moves, 0, listed, ctx, 'successors', true);
      if (workClock) work += moves.length - listed;
      let kept = listed;
      for (let i = listed; i < moves.length; i++) {
        const m = moves[i];
        if (m.captures.length && !holdsTurn(m) && soundTake(m, c)) moves[kept++] = m;
      }
      moves.length = kept;
    }
    lazy = broadRoot && any;
    king = k;
    lobber = lob;
    skipCheck = noCheck;
    let n = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if ((m.captures.length || quietPromotion(m)) && (broadRoot || !any || legalCandidate(m, c, k, none, lob, noCheck))) moves[n++] = m;
    }
    moves.length = n;
  }
  const heads = streams?.map(() => 0);
  const s = streams ? undefined : score(moves, ply, 0);
  const stand = best;
  for (let i = 0; streams || i < moves.length; i++) {
    let m: Move, captured: number;
    if (streams && heads) {
      let pickStream = -1, ranked: RankedCapture | undefined;
      for (let j = 0; j < streams.length; j++) {
        const next = streams[j][heads[j]];
        if (next && (!ranked || next.order > ranked.order)) { pickStream = j; ranked = next; }
      }
      // The Beast lists win ties. Generate other captures only when one can come first.
      // A rising alpha can put every other capture below the same delta test used below.
      if (otherCapturesPending && stand + maxOtherGain + DELTA < alpha) otherCapturesPending = false;
      if (otherCapturesPending && (!ranked || ranked.order < maxOtherOrder)) {
        genCandidates(moves, c, 'captures', MAX_PLY, 'successors', true);
        addQuietPromotions(moves, c);
        let n = 0;
        for (const move of moves) if (move.captures.length || quietPromotion(move)) moves[n++] = move;
        moves.length = n;
        streams.push(rankCaptures(moves));
        heads.push(0);
        otherCapturesPending = false;
        continue;
      }
      if (!ranked) break;
      heads[pickStream]++;
      m = ranked.move;
      captured = ranked.gain;
    } else {
      pick(moves, s!, i, ply);
      m = moves[i];
      captured = inChk ? 0 : gain(m);
    }
    // Delta pruning: even winning this material would not reach alpha. Rifle shots are safe to
    // prune here too — the gain is the whole story, there is no recapture to discover.
    if (!inChk && stand + captured + DELTA < alpha) continue;
    if (lazy && !legalCandidate(m, c, king, king < 0, lobber, skipCheck)) continue;
    const nhm = halfmoveAfter(m, hm);
    const holdTurn = holdsSearchTurn(m);
    const base = apply(m, c);
    sideAt[ply + 1] = holdTurn ? c : c ^ 1;
    const left = cards > 1 ? cards - 1 : 0;
    const v = holdTurn ? quiesce(alpha, beta, ply + 1, qdepth, nhm, undefined, left) : -quiesce(-beta, -alpha, ply + 1, qdepth - 1, nhm, undefined, left);
    undo(base);
    if (stop) break;
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * A card take worth a look at the horizon: it wins material, and the taker is not simply lost for less.
 * The taker is safe when it stays where it stood (a shot), when the opponent attacks its landing
 * square with nothing, or when the victim is worth at least as much as the taker.
 */
function soundTake(m: Move, c: Color): boolean {
  const won = gain(m);
  if (won <= 0) return false;
  if (m.to === m.from || m.selfRemove) return true;
  return won >= VALUES[typeOf(board[m.from])] || !isAttacked(board, m.to, (c ^ 1) as Color, lobHint(typesAt[fsp]));
}

/** The most a single take can win on a board with these piece types (a king is never taken): the delta test of the card-capture step. */
function maxVictimValue(types: number): number {
  let best = 0;
  for (let t = 1; t < 16; t++) if (t !== K && types >> t & 1 && VALUES[t] > best) best = VALUES[t];
  return best;
}

/** Match a saved refutation against captures generated for this board. */
export function matchPreviousCapture(candidates: Move[], prior: Move): Move | undefined {
  return candidates.includes(prior) ? prior : candidates.find(m => m.to === prior.to && m.promo === prior.promo &&
    m.captures.length === prior.captures.length && m.captures.every((sq, i) => sq === prior.captures[i]));
}

/** Try a previous capture only after the current board confirms the move and its king safety. */
function previousCapture(c: Color, ply: number, inCheck: boolean): Move | undefined {
  const prior = recentCaptures[ply * 2 + c];
  if (!prior || prior.power || !board[prior.from] || colorOf(board[prior.from]) !== c ||
      free || hasteSq >= 0 || markSq[0] >= 0 || markSq[1] >= 0) return;
  const candidates = bufs[ply];
  candidates.length = 0;
  genPiece(board, prior.from, 'captures', candidates, 'successors');
  if (workClock) work += candidates.length;
  const move = matchPreviousCapture(candidates, prior);
  if (!move || holdsSearchTurn(move)) return;
  const opponent = (c ^ 1) as Color, king = kingSq(c);
  const lobber = hasLobber(opponent);
  return legalCandidate(move, c, king, inCheck, lobber, doubleFirstMove()) ? move : undefined;
}

// Within one ruleset the delay to its last gate determines every remaining unlock delay.
function gatedTableKey(lo: number, hi: number): number {
  const delay = Math.max(0, lastGate - moveNo);
  return combine(lo ^ Math.imul(delay, 0x9e3779b1),
    hi ^ (Math.imul(delay ^ Math.floor(delay / 0x100000000), 0x85ebca77) & 0xfffff));
}

function negamax(depth: number, alpha: number, beta: number, ply: number, hm: number): number {
  if (timeUp()) return 0;
  const c = sideAt[ply] as Color;
  const terminal = terminalScore(c, ply, hm);
  if (terminal != null) return terminal;
  if (ply >= MAX_PLY) return evaluateNode(c);

  // Mate-distance pruning: a shorter mate already found elsewhere beats anything below here.
  if (alpha < -MATE + ply) alpha = -MATE + ply;
  if (beta > MATE - ply - 1) beta = MATE - ply - 1;
  if (alpha >= beta) return alpha;

  // The table key: the position key and, while powers play, the power plies left below this node.
  const gate = gateKeyed && ply <= powerPlyMax ? Math.min(powerPlyMax + 1 - ply, GATE_KEYS - 1) : 0;
  const tkey = tableKey(hLo ^ GATE_LO[gate], hHi ^ GATE_HI[gate]);
  const idx = tkey & TT_MASK;
  let ttEnc = 0;
  if (tables.key[idx] === tkey) {
    ttEnc = tables.move[idx];
    const meta = tables.meta[idx];
    if ((meta >> 2) >= depth) {
      const s = fromTT(tables.score[idx], ply), bound = meta & 3;
      if (bound === EXACT || (bound === LOWER && s >= beta) || (bound === UPPER && s <= alpha)) return s;
    }
  }

  const inChk = attacked(c);
  if (inChk && ply < rootDepth * 2) depth++; // check extension, capped at twice the nominal depth
  if (depth <= 0 && hasteSq < 0 && !free && !doubleFirstMove()) return quiesce(alpha, beta, ply, QMAX, hm, inChk, cardTakes ? CARD_Q : 0);

  const pvNode = beta - alpha > 1;
  // Safe selective-search context captured before any child `apply` mutates Haste, free-mark or mark state.
  const cleanNode = !inChk && hasteSq < 0 && !free && markSq[0] < 0 && markSq[1] < 0 && !doubleFirstMove();

  // Reverse futility pruning (S4/S5): at shallow non-PV nodes far above beta, stand pat and cut off.
  // Return the conservative lower bound `se - margin` so parent fail-low TT bounds stay sound.
  if (!pvNode && cleanNode && depth <= RFP_MAX_DEPTH && Math.abs(beta) < MATE_BOUND) {
    const bound = evaluateNode(c) - RFP_MARGIN * depth;
    if (bound >= beta) return bound;
  }

  const probe = broadRoot && !pvNode;
  const reply = probe && previousCapture(c, ply, inChk);
  if (reply) {
    const nextClock = nextHalfmove(board, reply, hm);
    const base = apply(reply, c);
    sideAt[ply + 1] = c ^ 1;
    const value = -negamax(depth - 1, -beta, -alpha, ply + 1, nextClock);
    undo(base);
    if (stop) return alpha;
    if (value >= beta) {
      ttStore(tkey, idx, depth, value, LOWER, encode(reply), ply);
      return value;
    }
  }
  const moves = genNode(bufs[ply], c, ply, inChk);
  if (moves.length === 0) return inChk ? -MATE + ply : 0;
  const prior = probe && recentCaptures[ply * 2 + c];
  const s = score(moves, ply, ttEnc, prior ? encode(prior) : 0);

  const canReduce = !pvNode && cleanNode && depth >= 3 && Math.abs(alpha) < MATE_BOUND && Math.abs(beta) < MATE_BOUND;
  let best = -INF, bestEnc = 0, bound = UPPER;
  for (let i = 0; i < moves.length; i++) {
    pick(moves, s, i, ply);
    const m = moves[i];
    const quiet = m.captures.length === 0 && !m.promo;
    const nhm = halfmoveAfter(m, hm);
    const holdTurn = holdsSearchTurn(m);
    const base = apply(m, c);
    let v: number;
    if (holdTurn) {
      // The same side moves again: keep the depth, score sign, and full window.
      sideAt[ply + 1] = c;
      v = negamax(depth, alpha, beta, ply + 1, nhm);
    } else {
      sideAt[ply + 1] = c ^ 1;
      // Late-move reductions (S3): reduce late quiet non-killer, non-power, non-checking moves at
      // safe non-PV nodes, and re-search at full depth whenever a reduced move raises alpha.
      let r = 0;
      if (canReduce && i >= 3 && quiet && !m.power && !m.drop && s[i] < (1 << 23)) {
        r = LMR_R[depth < MAX_PLY ? depth : MAX_PLY - 1][i < 64 ? i : 63];
        if (r > depth - 2) r = depth - 2;
        if (r > 0 && attacked((c ^ 1) as Color)) r = 0; // never reduce a move that gives check
      }
      if (r > 0) {
        v = -negamax(depth - 1 - r, -alpha - 1, -alpha, ply + 1, nhm);
        if (!stop && v > alpha) v = -negamax(depth - 1, -alpha - 1, -alpha, ply + 1, nhm);
      } else {
        v = -negamax(depth - 1, i === 0 ? -beta : -alpha - 1, -alpha, ply + 1, nhm);
      }
      if (!stop && i > 0 && v > alpha && v < beta) v = -negamax(depth - 1, -beta, -alpha, ply + 1, nhm);
    }
    undo(base);
    if (stop) return best === -INF ? alpha : best;
    if (v > best) { best = v; bestEnc = encode(m); }
    if (v > alpha) { alpha = v; bound = EXACT; }
    if (alpha >= beta) {
      bound = LOWER;
      if (broadRoot && m.captures.length) recentCaptures[ply * 2 + c] = m;
      if (quiet) {
        const enc = encode(m);
        if (tables.killers[ply * 2] !== enc) { tables.killers[ply * 2 + 1] = tables.killers[ply * 2]; tables.killers[ply * 2] = enc; }
        tables.history[(m.from << 6) | m.to] += depth * depth;
      }
      break;
    }
  }
  ttStore(tkey, idx, depth, best, bound, bestEnc, ply);
  return best;
}

/**
 * A cash-in: a power or card move that wins material at once (a capture, a Sacrifice's or a Morph's
 * promotion, a Salvation's piece). The root plays one when it scores less than `CASH_IN` centipawns
 * below the best move (`search`).
 */
const cashesIn = (m: Move): boolean => !!m.power && gain(m) > 0;
const CASH_IN = 30;

export type CandidateRequest = Readonly<{
  /** Friendly remembers captures prepared with Gift Ring through his next turn. */
  giftTargets?: readonly number[];
  k: number;
  margin: number;
  skill: SkillName;
  seed: number;
  /** Piece-theme overlay of a Gauntlet boss. */
  archetype?: BossArchetypeId;
  /** The King persona: the style of near-equal choices. It never changes strength. */
  king?: KingName;
  /**
   * The King's signature prior, in centipawns (`KING_PRIOR_CP`; needs `king`). The search itself
   * proves which moves with the King's signature cue lose less than this against its best move, and
   * plays the best of them (`searchCore`). It has no stage of its own after the search: its scouts
   * and its mate proofs run inside the search clock.
   */
  prior?: number;
  /** Friendly on the website plays `GENTLE_PROFILE` (feel.ts). Only with `skill: 'beginner'`. */
  gentle?: true;
  /** With `gentle`: a slip may lose up to this many centipawns, not 350. He then overlooks that a piece of his is attacked. */
  careless?: number;
  /** With `careless`: on this many of 100 quiet turns he may slip, not on 65. */
  often?: number;
  /**
   * Friendly and Focused on the website: the choice after the search ends by its node allowance, the same on every
   * device, and may use what is left of the clock of the level. Without it that stage has 8 or 24 ms, and a slow
   * phone then plays the best move in silence, so the level is strongest where it should be kindest.
   */
  steady?: true;
  /** The Earth King without his taste for quiet pawn steps, for one turn. Needs `king`. */
  calm?: true;
  /** The king plays his own way (`tempers.ts`; needs `king`). Without it nothing here changes. */
  temper?: true;
  /** With `temper`: the one move that this king remembers (`recalled` in `tempers.ts`). */
  last?: Readonly<{ from: number; to: number }>;
}>;
const profileOf = (request: CandidateRequest) => !request.gentle ? FEEL_PROFILES[request.skill]
  : request.careless ? { ...GENTLE_PROFILE, slipMax: request.careless, ...(request.often && { slip: request.often / 100 }) } : GENTLE_PROFILE;

export type ExactRoot = ScoredCandidate<Move> & { bound: 'exact'; depth: number; features: number; cashIn: boolean };
export type BotChoiceReason = FeelReason | 'terminal' | 'noDepth' | 'principalOnly' | 'scoreConflict' | 'cashIn' | 'safetyFallback' | 'kingPrior';

interface Shortlist {
  principalMove: Move | null;
  principalScore: number | null;
  depth: number;
  coreNodes: number;
  rescoreNodes: number;
  safetyNodes: number;
  attempted: number;
  rows: ExactRoot[];
  reason: BotChoiceReason;
  proposedMove?: Move;
  safety?: 'safe' | 'mate' | 'unknown';
  /** Perception of Friendly and Focused, one entry for each challenger row that reached the choice. */
  perception?: { motif: Motif | null; threat: Motif | null; hidden: boolean; trap: boolean }[];
  /** The King's signature prior: the signature moves proved inside the budget, and those the mate proof dropped. */
  prior?: { inBudget: number; unsafe: number };
}

/** Salt of the perception stream: a stream apart from the choice stream, so `feelSelect` stays in step. */
const PERCEPTION_SALT = 0x2545f491;
/** Nominate at most this many slip-band moves for a check of the enemy reply. */
const TRAP_CHECKS = 8;
/** Salt of the stream that draws the slips of a level with `slipSpread`, and how many slips it nominates. */
const SPREAD_SALT = 0x3c6ef372, SPREAD_SLIPS = 2, SPREAD_CHECKS = 12;

export interface SearchOptions {
  candidates?: CandidateRequest;
  /** Measure the optional work after the primary decision in the timing harness. */
  measureCandidateTime?: boolean;
  /** Wall-clock budget. Omit it together with `maxDepth` for a fixed-depth, clock-free search. */
  timeMs?: number;
  maxDepth?: number;
  /** Maximum charged visits across all depths, including quiescence and root grading. */
  nodeBudget?: number;
  /** Zobrist keys of earlier game positions (see `positionKey`) so the search can see repetitions. */
  history?: number[] | bigint[];
  /** Exact identities (`repetitionIdentity`) of the same earlier positions, in order. Repetition decisions use these. */
  historyIds?: string[];
  /**
   * 2 = also report the second-best root move's score (`SearchResult.second`), for the decision-cost
   * metric in docs/SIM-PLAN.md. It searches every root move with a full window, so the root loses
   * its alpha-beta cutoffs and the search costs roughly twice as much. Default 1: off.
   */
  multiPv?: 1 | 2;
  /**
   * Root sampling band in centipawns (docs/research/ai-players.md, stage 1): after the search, pick
   * uniformly among root moves whose score is within `temperature` of the best. Opens vary between
   * games without weakening play by more than the band. 0/undefined is the untouched deterministic
   * choice. Implies the full-window root scan (`multiPv` cost), so use it where that is cheap — the
   * browser uses it for the first few plies only.
   */
  temperature?: number;
  /** Random source for `temperature`; defaults to `Math.random`. Pass a seeded one for tests. */
  rng?: () => number;
  /** King powers are offered at plies 0…`powerPlies` of the tree (default 2); see `powerPlyMax`. */
  powerPlies?: number;
  /**
   * The card takes of the tree. On: the full search lists the sound card takes past the power gate,
   * and the capture search takes with cards in its first `CARD_Q` plies. Default off: the tree of
   * before the card takes. It acts on hands only: a game with no hand (pieces, powers) keeps the same
   * tree in both settings.
   */
  cardTakes?: boolean;
  /** Search only these legal moves at the root (Hint: the moves the board takes now). Default: all. */
  rootMoves?: Move[];
  /**
   * Also read the clock after long move lists, not only each 128 nodes, so one costly node cannot
   * hold the search far past `timeMs` (the new page, decision 44). Default: off.
   */
  workClock?: boolean;
  /** The side to move is far ahead and hunts the enemy king (`huntTerm`). Default off: the plain evaluation. */
  finish?: boolean;
  /** Keep opening Freeze unless all alternatives allow an immediate mate. */
  saveFreeze?: boolean;
  /** What an unspent Flight is worth to its owner in this search, in place of `HOLD_DEFAULT.Flight`. */
  flightHold?: number;
}
export interface SearchResult {
  move: Move | null; score: number; depth: number;
  /** The nodes visited. A node budget and the clock cadence count a node at the search horizon twice; this number counts it once. */
  nodes: number;
  /** What the search charged a node budget: `nodes` plus one more for each horizon node. A caller that turns a result into a budget reads this. */
  charged?: number;
  /** Second-best root score, mover's point of view. Only with `multiPv: 2` and 2+ root moves. */
  second?: number;
  /** The search stopped before it finished its last requested iteration. */
  incomplete?: boolean;
  /** Present and true when the search ran with the card takes on (`SearchOptions.cardTakes`); a harness reads it back. */
  cardTakes?: true;
  alternatives?: SearchAlternative[];
  shortlist?: Shortlist;
  verifyMs?: number;
}

interface SearchAlternative {
  move: Move;
  score: number | null;
  depth: number;
  history: readonly number[];
  position: number;
  halfmove: number;
  ply: number;
  budget: { maxDepth: number; nodeBudget?: number; timeMs?: number; powerPlies: number; cardTakes: boolean };
  requestedEvaluator: Evaluator;
  /** Effective evaluator of the root position. The leaf counts show when a child uses a different path. */
  evaluator: Evaluator;
  leafCalls?: number;
  fallbackLeaves?: number;
}

/**
 * Quiescence score of `pos`, mover's point of view — the static evaluation with every capture
 * sequence played out. The Texel data sampler (`src/sim/tune.ts`) keeps a position only when this
 * agrees with `evaluate()`, which is what "quiet" means here. No clock, no transposition table:
 * same board, same answer.
 */
export function quiesceScore(pos: Position): number {
  return withSearchContext(() => {
    syncAutoTables(); // the leaf reads the tables without a sync
    initPosition(pos);
    setGameHistory([]);
    hardDeadline = Infinity;
    nodeBudget = Infinity;
    powerPlyMax = 2;
    work = 0;
    workClock = false;
    return quiesce(-INF, INF, 0, QMAX, pos.halfmove);
  });
}

/**
 * Test probe: the value `negamax` reads at the search horizon of `pos`, the card-capture step
 * (`CARD_Q`) included. `quiesceScore` is the same search without that step.
 */
export function horizonScore(pos: Position): number {
  return withSearchContext(() => {
    syncAutoTables();
    initPosition(pos, true);
    gameHistory.clear();
    hardDeadline = Infinity;
    nodeBudget = Infinity;
    powerPlyMax = 2;
    work = 0;
    workClock = false;
    return quiesce(-INF, INF, 0, QMAX, pos.halfmove, attacked(pos.turn), CARD_Q);
  });
}

/** Load `pos` into the search state. `takes`: the card takes of the tree (`cardTakes`); off by default. */
function initPosition(pos: Position, takes = false, finish = false): void {
  cardTakes = takes;
  hunter = finish ? pos.turn : -1;
  board.set(pos.board);
  linear = initLinearFrame(board);
  if (linear) linearFrames[0] = linear;
  let types = 0;
  for (const occupant of board) types |= 1 << typeOf(occupant);
  kingN[0] = kingN[1] = 0; kingAt[0] = kingAt[1] = -1;
  evalKey.fill(EMPTY_KEY);
  for (let s = 0; s < 64; s++) if ((board[s] & 15) === K) trackKing(s, 0, board[s]);
  typesAt[0] = types;
  nnOn = evaluatorName() !== 'linear';
  nn2 = nnOn && netVersion() !== 1;
  nn3 = nnOn && netVersion() === 3;
  nnAcc = nnFrames[0];
  nnOut = outFrames[0];
  if (nnOn && !nn2) nnueRefresh(board, nnAcc); // a v2 net's sums are built at the end, from the hand and power state
  sideAt[0] = pos.turn;
  positionKey(pos, hashOut); // fills the search scratch buffer, including the power state
  hLo = hashOut[0];
  hHi = hashOut[1];
  boardKey128(board, pos.turn, words);
  sp = 0;
  fsp = 0;
  lostTop = 0;
  nodes = 0;
  twice = 0;
  stop = false;
  usedPair[0] = pos.used?.[0] ?? 0;
  usedPair[1] = pos.used?.[1] ?? 0;
  for (let by = 0; by < 2; by++) {
    const k = pos.marks?.[by];
    rings[by] = k?.ring;
    markSq[by] = k ? k.sq : -1; markLeft[by] = k?.left ?? 1; markWard[by] = k?.ward ? 1 : 0; markAll[by] = k?.all ? 1 : 0;
  }
  free = !!pos.free;
  hasteSq = pos.haste ?? -1;
  beastRuns[0] = pos.beastRun;
  rageKind = pos.rage ?? 0;
  castleR = pos.castle ?? 0;
  epSq = pos.ep ?? -1;
  epKeySq = epForKey(pos);
  rootPly = pos.ply;
  classic = RULES.classicChess;
  moveNo = moveNumber(pos);
  lastGate = Math.max(0, ...Object.values(RULES.fromMove));
  tableKey = lastGate ? gatedTableKey : combine;
  dblDone = RULES.secondPlayerDoubleFirstTurn && !!pos.doubled; dblPend = doubleFirstPending(pos); // positionKey above already folds Z_FIRST; with the rule off a read `s` has no effect
  trackLast = tracksLast();
  lapse = lapsing();
  lastName[0] = trackLast ? pos.last?.[0] : undefined; lastName[1] = trackLast ? pos.last?.[1] : undefined;
  drawnN[0] = pos.drawn?.[0] ?? 0; drawnN[1] = pos.drawn?.[1] ?? 0;
  trackLost = keepsLost();
  lost.fill(0);
  if (pos.lost) for (let i = 0; i < 32; i++) lost[i] = pos.lost[i] ?? 0;
  waitN[0] = pos.waiting?.[0] ?? 0; waitN[1] = pos.waiting?.[1] ?? 0;
  for (let c = 0; c < 2; c++) {
    handAt[c] = handOf(c as Color);
    if (handAt[c].length > HAND_MAX) throw new Error(`a hand holds at most ${HAND_MAX} cards (one hash key per card)`);
    const kUses = powerUses(c as Color);
    kingUsesMax[c] = kUses;
    usesMax[c] = handAt[c].length || kUses;
    powerAt[c] = powerOf(c as Color);
    takerMask[c] = 0;
    if (takes && usesMax[c] >= 0) {
      // Cards only: a King power with no hand stays behind the power gate, so a powers game keeps one tree.
      [...handAt[c], ...RULES.piles[c]].forEach((card, k) => { if (card === 'Mirror' || card === 'MirrorB' || takesAsTurn(card)) takerMask[c] |= 1 << k; });
    }
    powerRow[c] = powerAt[c] ? NET_POWERS.indexOf(powerAt[c] as PowerName) : -1;
    usedHashed[c] = usesMax[c] > 0;
    lostHashed[c] = drawsOnLost(c as Color);
  }
  if (nn2) {
    fillSlotRows();
    const ctx = searchCtx();
    nnue2Refresh(board, nnAcc, ctx);
    if (nn3) nnue3Out(ctx, nnOut);
  }
  reserveMask = 0;
  for (const side of [WHITE, BLACK] as const) if (drawsOnLost(side)) {
    for (let kind = 1; kind < 16; kind++) if (returnable(kind)) reserveMask |= 1 << (side * 16 + kind);
  }
  // The root frame: the resource row from scratch (`snapshotKey` reads frame 0 as its own parent).
  rowAt[0] = 0; fLostTop[0] = 0; fIrreversible[0] = 0;
  const row = rows[0];
  for (const side of [WHITE, BLACK] as const) {
    sideAccess(row, side, usedPair[side], drawnN[side], waitN[side], lastName[side], pos.lost ? lost : undefined);
  }
  unlockAt[0] = unlockMove(row);
  markAccess(row, WHITE, markSq[WHITE], markLeft[WHITE], !!markWard[WHITE], !!markAll[WHITE], rings[WHITE]);
  markAccess(row, BLACK, markSq[BLACK], markLeft[BLACK], !!markWard[BLACK], !!markAll[BLACK], rings[BLACK]);
  flagsAt[0] = stateFlags(castleR, epKeySq, hasteSq, free, rageKind, RULES.secondPlayerDoubleFirstTurn && moveNo === 1 ? (dblDone ? 2 : 1) : 0, pos.turn, pos.beastRun);
  delayAt[0] = Math.max(0, unlockAt[0] - moveNo);
}

/**
 * For the net's training data (tools/powers-net.ts): the live power rows `[white, black]` the search
 * shows the net in `pos`, and the unspent-power term it adds to the board evaluation there, from the
 * side to move's point of view, under the current rules.
 */
export function leafPowers(pos: Position): { rows: [number, number]; term: number } {
  return withScratch(() => {
    initPosition(pos);
    return { rows: [livePower(WHITE), livePower(BLACK)], term: powerTerm(pos.turn) - powerTerm((pos.turn ^ 1) as Color) };
  });
}

/**
 * Test probe: apply `m` to `pos` the way the search does and return the incremental key after it and
 * after the undo, to compare with `positionKey(makeMove(pos, m))` and `positionKey(pos)`.
 */
/** Test probe: the search's own legal list after it applies `m` to `pos` (the state `apply` keeps, the move number included). */
export function probeLegalAfter(pos: Position, m: Move): Move[] {
  return withScratch(() => {
    initPosition(pos);
    const holdTurn = holdsSearchTurn(m);
    apply(m, pos.turn);
    return genLegal([], (holdTurn ? pos.turn : pos.turn ^ 1) as Color, 'all', 0, undefined, 'paths');
  });
}

export function probeApply(pos: Position, m: Move): { after: number; back: number } {
  return withScratch(() => {
    initPosition(pos);
    const base = apply(m, pos.turn);
    const after = combine(hLo, hHi);
    undo(base);
    return { after, back: combine(hLo, hHi) };
  });
}

/**
 * One level of `probeLine`: the key, a copy of the board, a copy of the net sums (null under the linear
 * evaluator), the leaf value, the side to move and the king square the search keeps for each side. Then the state the search keeps beside the key: the
 * move number, the raw en-passant square (-1 none), the waiting guards, the spent and drawn counts of
 * each side, the reserve counts (null when the search does not track them), and the double first turn
 * (`doubled`: `Position.doubled`; `pending`: `doubleFirstPending`).
 */
export interface ProbeSnapshot {
  /** The uncached board score, before the search prices the remaining powers and reserve. */
  staticEval: number;
  key: number; tableKey: number; board: Uint8Array; acc: Int32Array | null; eval: number; turn: Color; kings: [number, number];
  /** A v3 net: a copy of the output vectors the search keeps (`Net3Out`); else null. */
  out: Int32Array | null;
  moveNo: number; ep: number; wait: [number, number]; used: [number, number]; drawn: [number, number]; lost: number[] | null;
  doubled: boolean; pending: boolean;
  /** The frame's exact identity, to compare with `repetitionIdentity` of the same position. */
  id: string;
}

/** The most moves `probeLine` plays in one call. It stays well inside the frame arrays. */
const PROBE_LINE_MAX = 48;

/**
 * Test probe: play `moves` from `pos` through `apply`, then undo them in reverse. `down[i]` is the
 * state after move `i`; `up[i]` is the state after the undo of move `i`, so it must equal `down[i - 1]`
 * (`root` for `i` = 0). The side to move follows the search's own rule (`holdsSearchTurn`).
 */
export function probeLine(pos: Position, moves: readonly Move[]): { root: ProbeSnapshot; down: ProbeSnapshot[]; up: ProbeSnapshot[] } {
  if (moves.length > PROBE_LINE_MAX) throw new Error(`probeLine plays at most ${PROBE_LINE_MAX} moves`);
  return withScratch(() => {
    syncAutoTables(); // the leaf (`evaluateNode`) reads the tables without a sync, and this probe skips `searchCore`
    initPosition(pos);
    const snap = (turn: Color): ProbeSnapshot =>
      ({
        staticEval: evalBoardAcc(board, turn, livePower(WHITE), livePower(BLACK), nnAcc, nnOut, linear),
        key: combine(hLo, hHi), tableKey: tableKey(hLo, hHi), board: board.slice(), acc: nnOn ? nnAcc.slice() : null, out: nn3 ? nnOut.slice() : null, eval: evaluateNode(turn), turn, kings: [kingSq(0), kingSq(1)],
        moveNo, ep: epSq, wait: [waitN[0], waitN[1]], used: [usedPair[0], usedPair[1]], drawn: [drawnN[0], drawnN[1]], lost: trackLost ? Array.from(lost) : null,
        doubled: dblDone, pending: dblPend, id: frameIdentity(fsp),
      });
    const turns: Color[] = [pos.turn], bases: number[] = [];
    const root = snap(pos.turn), down: ProbeSnapshot[] = [], up: ProbeSnapshot[] = [];
    for (const m of moves) {
      const c = turns[turns.length - 1];
      const next = (holdsSearchTurn(m) ? c : c ^ 1) as Color;
      bases.push(apply(m, c));
      turns.push(next);
      down.push(snap(next));
    }
    for (let i = moves.length - 1; i >= 0; i--) {
      undo(bases[i]);
      up[i] = snap(turns[i]);
    }
    return { root, down, up };
  });
}

/** Test probe: the v2 card, charge and power context the search builds for `pos` (compare with `net2CtxOf(pos)`). */
export function searchNet2Ctx(pos: Position): Net2Ctx {
  return withScratch(() => {
    initPosition(pos);
    fillSlotRows();
    return searchCtx();
  });
}

/** Test probe: copies of the board after `applyQuiet(m)` and after its `undoQuiet`, to compare with `makeMove(pos, m).board` and `pos.board`. */
export function probeQuiet(pos: Position, m: Move): { after: Uint8Array; back: Uint8Array } {
  return withScratch(() => {
    initPosition(pos);
    const base = applyQuiet(m, pos.turn);
    const after = board.slice();
    undoQuiet(base);
    return { after, back: board.slice() };
  });
}

/**
 * Forget the transposition table, killers and history heuristic.
 *
 * The tables are module-level and survive between calls on purpose — inside one game that is free
 * strength. Between games (or between runs of a simulation in the same worker) call this, so game
 * n cannot be shaped by games 1…n-1. `resetSearchState()` plus `search(pos, { maxDepth: n })` with
 * no `timeMs` is fully deterministic: no clock, no randomness, same answer every time.
 */
export function resetSearchState(): void {
  prepareTables(tables);
  if (tables === ambientTables) ambientContext = undefined;
}

interface TableContext {
  base: string;
  net: string | null;
  history: readonly number[];
  rootKey: number;
  /** `historyIds`, or none: a search that reads the numeric keys only must not seed one that reads identities. */
  ids: readonly string[] | null;
  rootId: string;
  ply: number;
  moveNo: number;
  hasFromMove: boolean;
}
let ambientContext: TableContext | undefined;
let owned: (TableContext & { owner: object; tables: typeof tables }) | undefined;

function tableContext(pos: Position, opts: SearchOptions): TableContext {
  return {
    base: JSON.stringify([RULES, evalParams(), hold, opts.powerPlies ?? 2, opts.cardTakes ?? false, ...(opts.finish ? ['finish', pos.turn] : [])]),
    net: activeNetB64(),
    history: opts.history?.map(Number) ?? [],
    rootKey: positionKey(pos),
    ids: opts.historyIds ?? null,
    rootId: repetitionIdentity(pos),
    ply: pos.ply,
    moveNo: moveNumber(pos),
    hasFromMove: Object.keys(RULES.fromMove).length > 0,
  };
}

function sameHistory<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function extendsLine<T>(prev: readonly T[], curr: readonly T[], prevRoot: T): boolean {
  if (prev.length > 0) {
    if (curr.length < prev.length) return false;
    for (let i = 0; i < prev.length; i++) if (curr[i] !== prev[i]) return false;
    return true;
  }
  return curr.length === 0 || curr[0] === prevRoot;
}
function historyExtends(prev: TableContext, curr: TableContext): boolean {
  if (!prev.ids !== !curr.ids) return false;
  return extendsLine(prev.history, curr.history, prev.rootKey) && (!prev.ids || extendsLine(prev.ids, curr.ids!, prev.rootId));
}

const sameTableContext = (a: TableContext | undefined, b: TableContext): boolean => {
  if (!a || a.base !== b.base || a.net !== b.net) return false;
  if (b.hasFromMove && a.moveNo !== b.moveNo) return false;
  if (b.ply === a.ply) return b.rootKey === a.rootKey && b.rootId === a.rootId && sameHistory(a.history, b.history) && (a.ids === b.ids || !!a.ids && !!b.ids && sameHistory(a.ids, b.ids));
  return b.ply > a.ply && historyExtends(a, b);
};

function withSearchContext<T>(run: () => T): T {
  const priorRules = { ...RULES }, priorEval = captureEvalState();
  const priorHold = hold, priorTables = tables, priorMoment = moment;
  const priorHeap = heapMin, priorLegality = fastLegality;
  try {
    return withScratch(run);
  } finally {
    tables = priorTables;
    moment = priorMoment;
    hold = priorHold;
    heapMin = priorHeap;
    fastLegality = priorLegality;
    Object.assign(RULES, priorRules);
    setEvalParams(priorEval);
  }
}

/** `SearchOptions.flightHold`, for both sides: a Bot also counts the Flight that he can still meet. The search context restores the old prices. */
function holdFlight(price: number): void {
  hold = hold.map(side => ({ ...side, values: { ...side.values, Flight: price } }));
}

function applyPersonaHold(turn: Color, king: KingName | undefined): void {
  if (!king || !isKingName(king)) return;
  const entries = Object.entries(KING_HOLD_MULTIPLIERS[king]) as [keyof typeof HOLD_DEFAULT, number][];
  if (!entries.length) return;
  const side = hold[turn];
  const values = { ...side.values };
  let changed = false;
  for (const [power, mult] of entries) {
    if (mult === 1) continue;
    values[power] = Math.round(values[power] * mult);
    changed = true;
  }
  if (!changed) return;
  hold = turn === WHITE ? [{ ...side, values }, hold[BLACK]] : [hold[WHITE], { ...side, values }];
}

/** The page fallback retains warm tables only for the same game and grading context. */
export function searchOwned(owner: object, rules: Rules, pos: Position, opts: Omit<SearchOptions, 'rng'> = {}): SearchResult {
  if ('rng' in opts) throw new Error('Game search does not accept an entropy callback');
  const top = scratchDepth === 0;
  return withSearchContext(() => {
    Object.assign(RULES, rules);
    setDesignValue(rules.design);
    if (opts.flightHold !== undefined) holdFlight(opts.flightHold);
    applyPersonaHold(pos.turn, opts.candidates?.king);
    const context = top ? tableContext(pos, opts) : undefined;
    const seed = context && owned?.owner === owner && sameTableContext(owned, context) ? owned.tables : undefined;
    tables = top ? spareTables : newSearchTables();
    prepareTables(tables, seed);
    const result = withBeastChainCache(() => searchCore(pos, opts));
    if (context && (!result.incomplete || opts.nodeBudget === undefined)) {
      spareTables = owned?.tables ?? newSearchTables();
      owned = { owner, ...context, tables };
    }
    return result;
  });
}

export function search(pos: Position, opts: SearchOptions = {}): SearchResult {
  const top = scratchDepth === 0;
  const result = withSearchContext(() => {
    if (opts.flightHold !== undefined) holdFlight(opts.flightHold);
    applyPersonaHold(pos.turn, opts.candidates?.king);
    const context = top ? tableContext(pos, opts) : undefined;
    tables = top ? spareTables : newSearchTables();
    if (context) prepareTables(tables, sameTableContext(ambientContext, context) ? ambientTables : undefined);
    const result = withBeastChainCache(() => searchCore(pos, opts));
    if (context && (!result.incomplete || opts.nodeBudget === undefined)) {
      spareTables = ambientTables;
      ambientTables = tables;
      ambientContext = context;
    }
    return result;
  });
  if (top) tables = ambientTables;
  return result;
}

type Grade = { move: Move; score: number; leafCalls?: number; fallbackLeaves?: number };

function searchCore(pos: Position, opts: SearchOptions): SearchResult {
  syncAutoTables(); // the rules are in force now; the leaf (`evalBoardAcc`) reads the tables without a sync
  // A fixed-depth search must not depend on how fast the machine is: no budget, no clock.
  const limit = opts.nodeBudget;
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) throw new RangeError('Invalid search node budget');
  const request = opts.candidates;
  moment = undefined;
  if (request !== undefined && (!request || !Number.isInteger(request.k) || request.k < 1 || request.k > 8 ||
    !Number.isFinite(request.margin) || request.margin < 0 ||
    (request.giftTargets !== undefined && (request.skill !== 'beginner' || !Array.isArray(request.giftTargets)
      || request.giftTargets.some(s => !Number.isInteger(s) || s < 0 || s >= 64))) ||
    typeof request.skill !== 'string' || !Object.hasOwn(FEEL_PROFILES, request.skill) ||
    !Number.isInteger(request.seed) || request.seed < 0 || request.seed > 0xffffffff ||
    (request.archetype !== undefined && (typeof request.archetype !== 'string' || !Object.hasOwn(BOSS_STYLES, request.archetype))) ||
    (request.king !== undefined && !isKingName(request.king)) ||
    (request.gentle !== undefined && (request.gentle !== true || request.skill !== 'beginner')) ||
    (request.careless !== undefined && (!request.gentle || !Number.isInteger(request.careless) || request.careless < GENTLE_PROFILE.slipMax || request.careless > 1000)) ||
    (request.often !== undefined && (!request.careless || !Number.isInteger(request.often) || request.often < 1 || request.often > 100)) ||
    (request.steady !== undefined && (request.steady !== true || !FEEL_PROFILES[request.skill].attention)) ||
    (request.calm !== undefined && (request.calm !== true || request.king === undefined)) ||
    (request.temper !== undefined && (request.temper !== true || request.king === undefined)) ||
    (request.last !== undefined && (!request.temper || ![request.last.from, request.last.to].every(s => Number.isInteger(s) && s >= 0 && s < 64))) ||
    (request.prior !== undefined && (!Number.isInteger(request.prior) || request.prior < 1 || request.prior > 200 || request.king === undefined)) ||
    opts.multiPv === 2 || (opts.temperature ?? 0) > 0 || opts.rng !== undefined)) throw new RangeError('Invalid search candidate request');
  nodeBudget = limit ?? Infinity;
  const timeMs = opts.timeMs ?? (opts.maxDepth !== undefined || limit !== undefined ? Infinity : 1000);
  const start = performance.now();
  const maxDepth = Math.min(opts.maxDepth ?? MAX_PLY, MAX_PLY - QMAX);
  hardDeadline = start + timeMs;
  workClock = !!opts.workClock; work = 0; clockMask = 127;

  initPosition(pos, !!opts.cardTakes, !!opts.finish);
  powerPlyMax = opts.powerPlies ?? 2;
  gateKeyed = powerPlyMax < MAX_PLY && (usesMax[0] >= 0 || usesMax[1] >= 0);
  rootDepth = 1;
  const historyKeys = opts.history?.map(Number) ?? [], historyIds = opts.historyIds;
  setGameHistory(historyKeys, historyIds);
  rankedChains = new WeakMap();
  tables.killers.fill(0);
  recentCaptures = [];
  for (let i = 0; i < tables.history.length; i++) tables.history[i] >>= 3; // fade, do not forget
  const rootKey = combine(hLo, hHi);

  const terminal = terminalScore(pos.turn, 0, pos.halfmove);
  if (terminal != null) {
    const result = { move: null, score: terminal, depth: 0, nodes: 0, charged: 0, incomplete: false };
    return request ? { ...result, shortlist: newShortlist(result) } : result;
  }

  const temperature = opts.temperature ?? 0;
  const multi = opts.multiPv === 2 || temperature > 0 || (limit !== undefined && request === undefined);
  let rootMoves = opts.rootMoves ? [...opts.rootMoves] : genLegal(bufs[0], pos.turn, 'all', 0);
  if (opts.saveFreeze) {
    const alternatives = rootMoves.filter(m => m.power !== 'freeze');
    if (alternatives.length && alternatives.length < rootMoves.length) {
      // Both a free mark and the move after it must fit the clock. Unproved danger never forces Freeze.
      const proof = (move: Move) => rootMateProof(pos, move, historyIds, true);
      const saves = alternatives.every(m => proof(m) === 'mate')
        ? rootMoves.filter(m => m.power === 'freeze' && proof(m) === 'safe') : [];
      rootMoves = saves.length ? saves : alternatives;
    }
  }
  // A broad Beast root needs a strong first bound before the bulk of its chains.
  const broad = !opts.rootMoves && rootMoves.length > 128 && rootMoves.some(m => m.captures.length > 1);
  broadRoot = broad && !multi;
  if (broad) {
    const ranked = rootMoves.map(move => ({ move, gain: gain(move) }));
    ranked.sort((a, b) => b.gain - a.gain);
    for (let i = 0; i < ranked.length; i++) rootMoves[i] = ranked[i].move;
  }
  const result: SearchResult = { move: rootMoves[0] ?? null, score: 0, depth: 0, nodes: 0, charged: 0, incomplete: false };
  if (rootMoves.length === 0) {
    result.score = attacked(pos.turn) ? -MATE : 0;
    if (request) result.shortlist = newShortlist(result);
    return result;
  }
  // One legal move under a clock: score depth 1 and return at once instead of burning the budget.
  const forced = rootMoves.length === 1 && Number.isFinite(timeMs) && !opts.rootMoves && opts.multiPv !== 2 && limit === undefined;

  const cash = new Set(rootMoves.filter(cashesIn));
  // The King's signature prior: the root moves with the King's signature cue. Card, power and pass
  // moves never count, so the prior spends nothing.
  const signature = new Set<Move>();
  const taste = request?.temper ? tasteOf(pos, request.king!, request.skill, request.last) : undefined;
  if (request?.temper) {
    // A use of his power counts more or less than its score (`power-play.ts`), here at the root only.
    const add = ownPower(request.king!, powerOf(pos.turn)) && !handAt[pos.turn].length ? momentOf(pos, rootMoves, powerOf(pos.turn), request.skill, request.last) : undefined;
    if (add) for (const m of rootMoves) { const cp = add(m); if (cp) (moment ??= new Map()).set(m, cp); }
  }
  const priorCp = request?.prior && request.king && !(request.calm && KING_SIGNATURE[request.king] === 'pawnMarch') && !multi && !broad && !forced && !opts.rootMoves ? taste?.budget ?? request.prior : 0;
  if (priorCp && taste) for (const m of rootMoves) { if (!m.power && !m.pass && !holdsSearchTurn(m) && taste.points(m) >= OWN_KIND) signature.add(m); }
  else if (priorCp) {
    const cue = Cue[KING_SIGNATURE[request!.king!]], features = rootFeatures(pos);
    for (const m of rootMoves) if (!m.power && !m.pass && !holdsSearchTurn(m) && features(m, false) & cue) signature.add(m);
  }
  const proofs = new Map<Move, MateProof>();
  // Rows of the pass in progress, of the last full pass, and of a stopped pass that gave the result.
  let passRows: PriorRow[] = [], doneRows: PriorRow[] = [], cutRows: PriorRow[] | undefined;
  let doneBest = 0, doneMove: Move | null = null;
  let prevElapsed = 0;
  let principalNodes = 0;
  let lastScores: Grade[] = [], nextScores: Grade[] = [], attemptedScores = lastScores, attemptedDepth = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    rootDepth = depth;
    let bestScore = -INF, secondScore = -INF, bestIdx = -1, bestNodes = 0, alpha = -INF;
    // Keep the last complete iteration intact if this one stops during a root move.
    const scores = nextScores;
    let count = 0;
    attemptedScores = scores;
    attemptedDepth = depth;
    passRows = [];
    for (let i = 0; i < rootMoves.length; i++) {
      if (nodes >= nodeBudget) { stop = true; break; }
      const m = rootMoves[i];
      const before = nodes;
      const styled = depth > 1 && signature.has(m);
      priorLow = -INF;
      const traced = multi ? withEvaluatorTrace(() => scoreRoot(pos, m, depth, -INF, true, true, false)) : undefined;
      const v = traced?.value ?? (styled && i > 0 && Math.abs(alpha) < MATE_BOUND
        ? scorePriorRoot(pos, m, depth, alpha, priorCp) : scoreRoot(pos, m, depth, alpha, false, i === 0, cash.has(m)));
      if (stop) break;
      if (styled && i === 0) priorLow = v; // the first move has the full window: its score is exact
      if (priorLow > -INF && Math.abs(priorLow) < MATE_BOUND) {
        passRows.push({ move: m, low: priorLow });
        if (!proofs.has(m)) proofs.set(m, rootMateProof(pos, m, historyIds ?? (historyKeys.length ? undefined : [])));
      }
      const grade = scores[count++] ??= { move: m, score: v };
      grade.move = m;
      grade.score = v;
      if (traced) { grade.leafCalls = traced.leafCalls; grade.fallbackLeaves = traced.fallbackLeaves; }
      if (v > bestScore) { secondScore = bestScore; bestScore = v; bestIdx = i; bestNodes = nodes - before; }
      else if (v > secondScore) secondScore = v;
      if (v > alpha) alpha = v;
    }
    scores.length = count;
    if (!stop && bestIdx >= 0) {
      result.move = rootMoves[bestIdx];
      result.score = bestScore;
      result.depth = depth;
      principalNodes = bestNodes;
      if (opts.multiPv === 2 && secondScore > -INF) result.second = secondScore;
      nextScores = lastScores;
      lastScores = scores;
      doneRows = passRows; doneBest = bestScore; doneMove = result.move;
      if (broadRoot) {
        // Preserve the current principal first, then try stronger previous grades sooner.
        const oldBest = rootMoves[bestIdx];
        const ranked = scores.filter(g => g.move !== oldBest).sort((a, b) => b.score - a.score);
        rootMoves[0] = oldBest;
        for (let j = 0; j < ranked.length; j++) rootMoves[j + 1] = ranked[j].move;
        // Two completed plies include an answer to a capture. Try the leading exchange on the next pass.
        if (depth >= 2 && !oldBest.captures.length) {
          const exchange = ranked.find(grade => grade.move.captures.length > 1);
          if (exchange && exchange.score >= bestScore - VALUES[P]) {
            rootMoves.splice(rootMoves.indexOf(exchange.move), 1);
            rootMoves.unshift(exchange.move);
          }
        }
      } else if (bestIdx > 0) {
        rootMoves.copyWithin(1, 0, bestIdx);
        rootMoves[0] = result.move;
      }
    } else if (stop && bestIdx >= 0 && (!multi || (result.depth === 0 && limit === undefined))) {
      // Every move up to `scores.length` finished cleanly at `depth`; keep the best finished move
      // rather than throwing away the stopped iteration (rootMoves[0] was the previous best).
      result.move = rootMoves[bestIdx];
      result.score = bestScore;
      if (!multi) lastScores = scores;
      cutRows = passRows;
    }
    if (stop || forced || Math.abs(bestScore) >= MATE_BOUND) break;
    const elapsed = performance.now() - start;
    // Measured iteration growth is ~3.5x. Multi-line roots need a whole next pass to keep complete
    // grades; single-line roots keep a stopped pass once the first move finishes, and a broad Beast
    // root caches its chains on depth 1 so deeper passes grow far slower than 3.5x.
    const nextIter = (elapsed - prevElapsed) * 3.5;
    // A styled signature can need two scouts at the root (scorePriorRoot). Allow half a pass
    // before starting another depth. The hard deadline and the mate proof stay the same.
    const need = multi ? nextIter : broadRoot ? 0 : nextIter * (taste && signature.size ? 0.5 : 0.4);
    const softCap = broadRoot ? 0.92 : 0.75;
    if (depth < maxDepth && (elapsed + need > timeMs || elapsed > timeMs * softCap)) {
      result.incomplete = true;
      break;
    }
    prevElapsed = elapsed;
  }
  if (request) {
    result.nodes = nodes - twice;
    result.charged = nodes;
    if (stop) result.incomplete = true;
    if (cardTakes) result.cardTakes = true;
    const phaseStart = opts.measureCandidateTime ? performance.now() : undefined;
    const prior = priorCp ? priorPick(result, priorCp, signature, proofs, cutRows, cutRows ? lastScores : undefined, doneRows, doneBest, doneMove) : undefined;
    // The candidate stage comes first, as for a Bot with no prior: its cash-in, its mate and its
    // score check keep their rights. The prior acts only when that stage kept the search's own move.
    const principal = result.move;
    finishCandidates(pos, result, request, lastScores, cash, historyKeys, historyIds, timeMs, start, principalNodes, taste);
    const receipt = result.shortlist;
    if (prior && receipt) {
      receipt.prior = { inBudget: prior.inBudget, unsafe: prior.unsafe };
      if (prior.move && result.move === principal && (receipt.reason === 'principalOnly' || receipt.reason === 'best')) {
        // The receipt keeps the search's own best move and score; the result is the King's move.
        receipt.proposedMove = prior.move;
        receipt.safety = 'safe';
        receipt.reason = 'kingPrior';
        result.move = prior.move;
        result.score -= prior.loss;
      }
    }
    if (phaseStart !== undefined) result.verifyMs = performance.now() - phaseStart;
    // The game reads the true score: whether he is beaten, and what the move is worth.
    if (moment && result.move && Math.abs(result.score) < MATE_BOUND) result.score -= moment.get(result.move) ?? 0;
    const first = result.shortlist;
    if (moment && first?.principalMove && first.principalScore !== null && Math.abs(first.principalScore) < MATE_BOUND) first.principalScore -= moment.get(first.principalMove) ?? 0;
    moment = undefined;
    return result;
  }
  // A cash-in that scores less than CASH_IN below the best move is played now, also under a band.
  // Strict: a score of exactly that can be a fail-low bound, not a true score. Without
  // this the search holds a Salvation or a Sacrifice for ever: it can always cash it in two plies
  // later, and a quiet move first scores a few centipawns more, so every turn waits again.
  const mated = Math.abs(result.score) >= MATE_BOUND;
  let cashed: { move: Move; score: number } | undefined;
  if (!mated && cash.size) {
    for (const s of lastScores) if (cash.has(s.move) && s.score > result.score - CASH_IN && (!cashed || s.score > cashed.score)) cashed = s;
    if (cashed) { result.move = cashed.move; result.score = cashed.score; }
  }
  // Root sampling: within the band, pick uniformly. Only after a completed iteration with scores.
  // A found mate is played as found: inside the band a longer mate looks as good, and a chain of
  // longer mates need never end. A power or card move joins the band only as the best move: its
  // hold is smaller than a wide band, and a hand lists many of them (a Freeze for each enemy
  // piece, a Sky Lift for each pair), so the band spent the cards in the first moves.
  if (temperature > 0 && lastScores.length && !mated && !cashed) {
    const cut = result.score - temperature;
    const candidates = lastScores.filter(s => s.score >= cut && (!s.move.power || s.move === result.move));
    const rng = opts.rng ?? Math.random;
    const pick = candidates[Math.min(candidates.length - 1, Math.floor(rng() * candidates.length))];
    result.move = pick.move;
    result.score = pick.score;
  }
  result.nodes = nodes - twice;
  result.charged = nodes;
  if (stop) result.incomplete = true;
  if (cardTakes) result.cardTakes = true;
  if (multi) {
    const grades = new Map(attemptedScores.map(grade => [grade.move, grade]));
    const evidence = {
      history: historyKeys, position: rootKey, halfmove: pos.halfmove, ply: pos.ply,
      budget: { maxDepth, nodeBudget: limit, timeMs: Number.isFinite(timeMs) ? timeMs : undefined, powerPlies: powerPlyMax, cardTakes },
      evaluator: effectiveEvaluator(pos), requestedEvaluator: evaluatorName(),
    };
    result.alternatives = rootMoves.map(move => {
      const grade = grades.get(move);
      return grade ? { ...grade, depth: attemptedDepth, ...evidence } : { move, score: null, depth: 0, ...evidence };
    });
  }
  return result;
}

/** What the moment adds to the score of the root moves that use the power (`power-play.ts`), only with `CandidateRequest.temper`. */
let moment: Map<Move, number> | undefined;

function scoreRoot(pos: Position, m: Move, depth: number, alpha: number, multi: boolean, first: boolean, cash: boolean): number {
  const add = moment?.get(m);
  if (!add) return trueRootScore(pos, m, depth, alpha, multi, first, cash);
  const value = trueRootScore(pos, m, depth, Math.abs(alpha) < MATE_BOUND ? alpha - add : alpha, multi, first, cash);
  return Math.abs(value) < MATE_BOUND ? value + add : value; // a mate stays a mate
}

function trueRootScore(pos: Position, m: Move, depth: number, alpha: number, multi: boolean, first: boolean, cash: boolean): number {
  const hm = nextHalfmove(board, m, pos.halfmove);
  const sameTurn = holdsSearchTurn(m);
  const rootFrame = fsp;
  apply(m, pos.turn);
  try {
    if (sameTurn) {
      sideAt[1] = pos.turn;
      return negamax(depth, cash && alpha !== -INF ? alpha - CASH_IN : alpha, INF, 1, hm);
    }
    sideAt[1] = pos.turn ^ 1;
    if (!first && cash) return -negamax(depth - 1, -INF, CASH_IN - alpha, 1, hm);
    const value = -negamax(depth - 1, first ? -INF : -alpha - 1, multi ? INF : -alpha, 1, hm);
    return !stop && !first && value > alpha ? -negamax(depth - 1, -INF, -alpha, 1, hm) : value;
  } finally {
    while (fsp > rootFrame) undo(fBase[fsp - 1]);
  }
}

type PriorRow = { move: Move; low: number };
/** The lower bound that the last `scorePriorRoot` proved for its move; -INF: none. */
let priorLow = -INF;

/**
 * Score a root move that carries the King's signature cue (`CandidateRequest.prior`). A null-window
 * search first decides whether the move scores more than `alpha - budget`. No: the value is an upper
 * bound, as from a plain scout that fails low. Yes: `priorLow` keeps the proved lower bound, and the
 * move then takes the plain scout at `alpha`, as any other move. So a signature move outside the
 * budget costs one scout, as before, and one inside the budget costs one more.
 */
function scorePriorRoot(pos: Position, m: Move, depth: number, alpha: number, budget: number): number {
  const hm = nextHalfmove(board, m, pos.halfmove);
  const rootFrame = fsp;
  apply(m, pos.turn);
  try {
    sideAt[1] = pos.turn ^ 1;
    const floor = alpha - budget + 1; // the lowest score inside the budget
    let value = -negamax(depth - 1, -floor, 1 - floor, 1, hm);
    if (stop || value < floor) return value;
    priorLow = value;
    if (value <= alpha) {
      value = -negamax(depth - 1, -alpha - 1, -alpha, 1, hm);
      if (stop || value <= alpha) return value;
    }
    value = -negamax(depth - 1, -INF, -alpha, 1, hm);
    if (!stop && value > alpha) priorLow = value;
    return value;
  } finally {
    while (fsp > rootFrame) undo(fBase[fsp - 1]);
  }
}

/**
 * Check one root action against mate inside the search clock. A timeout gives `unknown`.
 * With `completeTurn`, also consider the move after a free mark. Restore the power gate after each proof.
 */
function rootMateProof(pos: Position, m: Move, historyIds: readonly string[] | undefined, completeTurn = false): MateProof {
  const gate = powerPlyMax;
  try {
    return immediateMateProof(pos, m, historyIds, () => performance.now() >= hardDeadline, completeTurn);
  } finally {
    powerPlyMax = gate;
  }
}

/**
 * The move of the King's signature prior, or none. The floor: the search's best move is no card,
 * power or pass move and no mate score; the signature move has a proved score less than `budget`
 * below it; and the immediate-mate proof calls it safe. Rows come from the pass that gave the result.
 * When the clock stopped that pass (`cutRows`), a move it did not score again keeps its row from the
 * last full pass, but only if that pass had the same best move.
 */
function priorPick(result: SearchResult, budget: number, signature: Set<Move>, proofs: Map<Move, MateProof>,
  cutRows: PriorRow[] | undefined, cutScores: Grade[] | undefined, doneRows: PriorRow[], doneBest: number,
  doneMove: Move | null): { move?: Move; loss: number; inBudget: number; unsafe: number } | undefined {
  const principal = result.move;
  if (!principal || result.depth < 2 || principal.power || principal.pass || Math.abs(result.score) >= MATE_BOUND) return;
  const out: { move?: Move; loss: number; inBudget: number; unsafe: number } = { loss: budget, inBudget: 0, unsafe: 0 };
  if (signature.has(principal)) return out;
  const rescored = new Set(cutScores?.map(grade => grade.move));
  const consider = (rows: PriorRow[], best: number, old: boolean) => {
    for (const row of rows) {
      const loss = Math.max(0, best - row.low);
      if (loss >= budget || row.move === principal || (old && rescored.has(row.move))) continue;
      out.inBudget++;
      if (proofs.get(row.move) !== 'safe') { out.unsafe++; continue; }
      if (loss < out.loss) { out.loss = loss; out.move = row.move; }
    }
  };
  if (cutRows) consider(cutRows, result.score, false);
  if (!cutRows || doneMove === principal) consider(doneRows, doneBest, !!cutRows);
  return out;
}

function newShortlist(result: SearchResult): Shortlist {
  return {
    principalMove: result.move, principalScore: result.depth ? result.score : null,
    depth: result.depth, coreNodes: result.nodes, rescoreNodes: 0, safetyNodes: 0,
    attempted: 0, rows: [], reason: !result.move ? 'terminal' : result.depth ? 'principalOnly' : 'noDepth',
  };
}

type Nomination = ScoredCandidate<Move> & { cashIn: boolean; order: number };
const rankNomination = (a: Nomination, b: Nomination): number =>
  b.score - a.score || Number(b.bound === 'exact') - Number(a.bound === 'exact') || a.order - b.order;

/** The level of the Bot. What a move may lose is counted from the best score that holds no bonus and no price of the moment: neither makes a mistake bigger. */
function levelNow(request: CandidateRequest, best: number, grades: readonly Grade[]): FeelProfile {
  const level = profileOf(request);
  if (!moment) return level;
  let top = -INF;
  for (const { move, score } of grades) top = Math.max(top, score - (moment.get(move) ?? 0));
  const add = best - top;
  return add ? { ...level, maxLoss: Math.max(0, level.maxLoss + add), slipMin: Math.max(0, level.slipMin + add), slipMax: level.slipMax + add } : level;
}

function nominate(pos: Position, principal: Move, best: number, request: CandidateRequest, profile: FeelProfile, grades: Grade[],
  cash: Set<Move>, expired: () => boolean, taste?: Taste): Nomination[] {
  const zeroTemp = pos.ply >= profile.openingPlies && profile.temperature === 0;
  const principalResource = rootResource(pos, principal);
  if (!principalResource) return [];
  const pinned: Nomination = {
    move: principal, score: best, order: -1, bound: 'exact', pass: principal.pass,
    cashIn: cash.has(principal), ...principalResource,
  };
  const ordinary: Nomination[] = [], paidRows: Nomination[] = [], groups = new Map<string, Nomination>();
  let bestCash: Nomination | undefined, bestSlip: Nomination | undefined, bestStyled: Nomination | undefined;
  let bestTrap: Nomination | undefined, trapChecks = 0;
  const spread = profile.slipSpread ? mulberry32((request.seed ^ SPREAD_SALT) >>> 0) : undefined;
  const slips: Nomination[] = [];
  const styled = !taste && !zeroTemp && (request.king !== undefined || request.archetype !== undefined);
  let featureFn: ((move: Move, spends?: boolean) => number) | undefined;
  function rank(row: Nomination) {
    const list = row.spends ? paidRows : ordinary;
    const i = list.findIndex(other => rankNomination(row, other) < 0);
    if (i < 0) list.push(row);
    else list.splice(i, 0, row);
    if (list.length > request.k) list.pop();
    if (row.cashIn && (!bestCash || rankNomination(row, bestCash) < 0)) bestCash = row;
    const loss = best - row.score;
    // A king with a temper makes no planned mistake with himself (`ownMistakes`): another move takes that place.
    const inBand = !row.spends && loss > profile.slipMin && loss < profile.slipMax && !(taste && row.move.from === taste.king && !row.move.drop);
    // A king with human mistakes (`Temper.bold`): a silly one is out, a bold one comes first.
    const human = inBand && taste?.human ? taste.human(row.move) : 1, mistake = inBand && human > 0;
    if (mistake) {
      // Friendly draws its slips over the whole band (below); another level takes the mildest one.
      if (spread) slips.push({ ...row, order: spread() - (taste ? taste.points(row.move) + (human === 2 ? taste.dare ?? 0 : 0) : 0) });
      else if (!bestSlip || rankNomination(row, bestSlip) < 0) bestSlip = row;
    }
    // Perception: a slip-band move whose refutation is a hard kind of enemy reply.
    if (profile.attention && !bestTrap && mistake && !row.pass && trapChecks < TRAP_CHECKS) {
      trapChecks++;
      // A slow clock skips the check: nominate() returns no rows once the time is up.
      if (!expired() && threatMotif(pos, row.move)) bestTrap = row;
    }
    // Guarantee at least one near-equal (+2 or +1) styled move enters the shortlist without pulling
    // in deep-losing moves (strictly <= 20 cp fail-soft loss).
    if (styled && !row.spends && loss <= 20) {
      featureFn ??= rootFeatures(pos);
      const pts = stylePoints(featureFn(row.move, false) & (request.calm ? ~Cue.pawnMarch : -1), request.king, request.archetype);
      if (pts > 0 && (!bestStyled || pts > (bestStyled.style ?? 0) || (pts === bestStyled.style && rankNomination(row, bestStyled) < 0))) {
        bestStyled = { ...row, style: pts };
      }
    }
  }
  let alpha = -INF;
  for (let i = 0; i < grades.length; i++) {
    if ((i & 63) === 0 && expired()) return [];
    const { move, score } = grades[i], cashIn = cash.has(move);
    const bound = i === 0 || score > alpha - (cashIn ? CASH_IN : 0) ? 'exact' : 'upperBound';
    alpha = Math.max(alpha, score);
    if (move === principal || move.pass || (zeroTemp && !request.king && !request.archetype && !cashIn)) continue;
    const loss = best - score;
    if (loss > (cashIn ? profile.cardMargin : zeroTemp ? 0 : request.margin)) continue;
    const resource = rootResource(pos, move);
    if (!resource || (resource.spends && loss > profile.cardMargin)) continue;
    const row: Nomination = { move, score, bound, cashIn, order: i, ...resource };
    if (row.group === undefined) {
      rank(row);
      continue;
    }
    if (row.group === pinned.group) continue;
    const old = groups.get(row.group);
    if (!old || (old.score === score && cashIn !== old.cashIn ? cashIn : rankNomination(row, old) < 0)) groups.set(row.group, row);
  }
  for (const row of groups.values()) rank(row);
  /** The moves of his own kind (`tempers.ts`), each with the score of the search. */
  function liked(): Nomination[] {
    const rows = new Map<Move, Nomination>();
    let top = -INF;
    grades.forEach(({ move, score }, i) => {
      if (move !== principal && !move.pass && !move.power) rows.set(move, { move, score, bound: i === 0 || score > top ? 'exact' : 'upperBound', cashIn: false, order: i });
      top = Math.max(top, score);
    });
    return likedMoves(taste!, [...rows.values()].map(row => ({ move: row.move, loss: best - row.score })), 3).map(move => rows.get(move)!);
  }
  const selected = [pinned];
  let paid = Number(!!pinned.spends);
  function add(row?: Nomination) {
    if (!row || selected.length >= request.k || selected.some(s => s.move === row.move) || (row.spends && paid >= 2)) return;
    selected.push(row);
    if (row.spends) paid++;
  }
  add(ordinary[0]);
  if (taste) for (const row of liked()) add(row);
  else add(ordinary[1]);
  add(bestStyled);
  add(bestCash);
  if (profile.slip > 0) add(bestSlip);
  add(bestTrap);
  slips.sort((a, b) => a.order - b.order);
  for (let i = 0, spare = SPREAD_SLIPS; spare && i < slips.length && i < SPREAD_CHECKS && !expired(); i++) {
    if (!walksIntoCapture(pos, slips[i].move, taste)) { add(slips[i]); spare--; }
  }
  for (const row of [...ordinary, ...paidRows].sort(rankNomination)) {
    if (selected.length >= request.k) break;
    add(row);
  }
  return expired() ? [] : selected;
}

/**
 * A clumsy slip: the moved piece (not a pawn) lands where a plain enemy move captures it. A person overlooks
 * a piece that stands attacked, or an Archer or a Beast; he does not put a Bishop beside a pawn.
 * A king with human mistakes (`Temper.bold`) may: for a prize of a whole piece, or when he attacks and no pawn stands ready.
 */
function walksIntoCapture(pos: Position, move: Move, taste?: Taste): boolean {
  if (typeOf(moverOf(pos.board, move, pos.turn)) === P) return false;
  const after = makeMove(pos, move);
  if (after.turn === pos.turn || !isAttacked(after.board, move.to, after.turn) || threatMotif(pos, move)) return false;
  if (taste?.human?.(move) !== 2) return true;
  if (move.captures.some(s => typeOf(pos.board[s]) !== P)) return false;
  return legalMoves(after).some(reply => reply.captures.includes(move.to) && typeOf(moverOf(after.board, reply, after.turn)) === P);
}

let verifierTables: typeof tables | undefined;

function finishCandidates(pos: Position, result: SearchResult, request: CandidateRequest, grades: Grade[],
  cash: Set<Move>, history: number[], historyIds: readonly string[] | undefined, timeMs: number, start: number, principalNodes: number, taste?: Taste): void {
  const receipt = result.shortlist = newShortlist(result);
  const principal = result.move;
  if (!principal || !result.depth) return;
  if (Math.abs(result.score) >= MATE_BOUND) { receipt.reason = 'forcedMate'; return; }
  const allowance = Math.min(8192, nodeBudget - nodes);
  if (request.k === 1 || grades.length < 2 || stop || allowance <= 0) return;
  const rescoreBudget = allowance - Math.floor(allowance / 4);
  let deadline = Infinity, rescoreDeadline = Infinity;
  if (Number.isFinite(timeMs)) {
    const now = performance.now();
    // Deep cold probes (depth >= 4) are less likely to finish. Keep 4 ms slack after rescoring so
    // already-scored exact candidates still reach feelSelect and the immediate-mate guard.
    const cap = result.depth > 3 ? 8 : 24;
    deadline = request.steady ? hardDeadline - 4 : Math.min(hardDeadline - 4, now + Math.min(cap, 0.08 * timeMs));
    if (deadline - now < 2) return;
    // `steady`: a quarter of the time stays for the choice and its mate proof, which are slow on a slow phone too.
    rescoreDeadline = request.steady ? now + 0.75 * (deadline - now) : Math.max(now + 2, deadline - 4);
    // Use primary throughput to screen deep probes before allocating scratch space or clearing tables.
    const projected = (deadline - now) * nodes / (now - start);
    if (result.depth > 3 && 2 * principalNodes > Math.min(rescoreBudget, projected)) return;
  }
  const expired = () => Number.isFinite(deadline) && performance.now() >= deadline;
  const rescoreExpired = () => Number.isFinite(rescoreDeadline) && performance.now() >= rescoreDeadline;
  if (expired()) return;
  const profile = levelNow(request, result.score, grades), nominations = nominate(pos, principal, result.score, request, profile, grades, cash, expired, taste);
  if (nominations.length < 2 || expired()) return;

  const primaryTables = tables, powerPlies = powerPlyMax, takes = cardTakes, finish = hunter >= 0;
  const coreCharged = result.charged ?? 0;
  let stageCharged = 0;
  const verifier = scratchDepth === 1 ? verifierTables ??= newSearchTables() : newSearchTables();
  try {
    withScratch(() => withBeastChainCache(() => {
      tables = verifier;
      initPosition(pos, takes, finish); // the card takes and the king hunt of the primary search
      setGameHistory(history, historyIds);
      rankedChains = new WeakMap();
      recentCaptures = [];
      rootDepth = result.depth;
      powerPlyMax = powerPlies;
      gateKeyed = powerPlyMax < MAX_PLY && (usesMax[0] >= 0 || usesMax[1] >= 0); // as in searchCore, so rows key the tables as the primary search
      broadRoot = false;
      nodeBudget = rescoreBudget;
      clockMask = 7;
      hardDeadline = rescoreDeadline;
      workClock = Number.isFinite(rescoreDeadline);
      work = 0;
      for (const { move, spends, group, pass, cashIn } of nominations) {
        if (nodes >= nodeBudget || rescoreExpired()) break;
        prepareTables(tables);
        if (rescoreExpired()) break;
        receipt.attempted++;
        const score = scoreRoot(pos, move, result.depth, -INF, true, true, false);
        if (stop || expired()) break;
        receipt.rows.push({ move, score, spends, group, pass, cashIn, bound: 'exact', depth: result.depth, features: 0 });
      }
      receipt.rescoreNodes = nodes - twice;
      stageCharged = nodes;
      const rows = receipt.rows;
      const mate = rows.reduce<ExactRoot | undefined>((best, row) =>
        row.score >= MATE_BOUND && (!best || row.score > best.score) ? row : best, undefined);
      if (mate && !expired()) {
        result.move = mate.move; result.score = mate.score; receipt.reason = 'forcedMate';
        return;
      }
      if (rows.length < 2) return;
      if (rows[0].score !== result.score || rows.some(row => row.score > result.score)) {
        receipt.reason = 'scoreConflict';
        return;
      }

      const eligible = rows.filter((row, i) => i === 0 || eligibleChallenger(row, result.score, profile, pos.ply) &&
        !(profile.slipSpread && !row.spends && result.score - row.score > profile.slipMin && walksIntoCapture(pos, row.move, taste)));
      // Perception (Friendly and Focused): roll, for each row, whether the mover sees its own hard move and
      // the hard enemy reply that it allows. Fierce and Sovereign Boss have no attention: no roll, no change.
      let available: ExactRoot[] = eligible;
      if (profile.attention && eligible.length >= 2) {
        // Each motif check runs legalMoves; stop at the time cap. A fixed-node search has no deadline,
        // so expired() is always false there and its choice stays the same.
        const motifs: { motif?: Motif; threat?: Motif }[] = [];
        for (const row of eligible) {
          if (expired()) return;
          motifs.push({ motif: moveMotif(pos, row.move, row.spends), threat: threatMotif(pos, row.move) });
        }
        const seen = perceive(profile.attention, motifs, mulberry32((request.seed ^ PERCEPTION_SALT) >>> 0));
        if (expired()) return;
        const gift = request.giftTargets;
        if (gift) eligible.forEach((row, i) => {
          if (row.move.captures.some(s => gift.includes(s))) seen[i].hidden = false;
        });
        receipt.perception = seen.map(p => ({ motif: p.motif ?? null, threat: p.threat ?? null, hidden: p.hidden, trap: p.trap }));
        available = eligible.map((row, i) => { const hidden = seen[i].hidden && !(taste?.sharp && taste.points(row.move) >= WHOLE); return hidden || seen[i].trap ? { ...row, hidden, trap: seen[i].trap } : row; });
      }
      const cashIn = available.reduce<ExactRoot | undefined>((best, row) => row.cashIn && !row.hidden && row.move !== principal &&
        result.score - row.score <= profile.cardMargin && (!best || row.score > best.score) &&
        (!rows[0].cashIn || row.score > rows[0].score) ? row : best, undefined);

      if ((available.length < 2 && !cashIn) || expired()) return;
      const features = rootFeatures(pos);
      for (const row of rows) {
        if (expired()) return;
        row.features = features(row.move, row.spends);
        row.style = taste ? taste.points(row.move) : stylePoints(row.features & (request.calm ? ~Cue.pawnMarch : -1), request.king, request.archetype);
      }
      if (expired()) return;
      if (taste) available = ownMistakes(taste, available.map(row => ({ ...row, style: taste.points(row.move) })), result.score, profile);
      const choice = feelSelect(available, profile, mulberry32(request.seed), pos.ply, taste?.budget ?? STYLE_BUDGET_CP, taste?.cp ?? STYLE_CP);
      const selected = cashIn ?? choice.candidate;
      if (selected.move !== principal) {
        receipt.proposedMove = selected.move;
        stop = false;
        nodeBudget = allowance;
        hardDeadline = deadline; // the proof runs to `deadline`: a list cut at `rescoreDeadline` would read as no reply
        work = 0;
        receipt.safety = immediateMateProof(pos, selected.move, historyIds ?? (history.length ? undefined : []), expired);
        receipt.safetyNodes = nodes - twice - receipt.rescoreNodes;
        stageCharged = nodes;
        if (receipt.safety !== 'safe' || expired()) { receipt.reason = 'safetyFallback'; return; }
      }
      result.move = selected.move;
      result.score = selected.score;
      receipt.reason = cashIn ? 'cashIn' : choice.reason;
    }));
  } finally {
    tables = primaryTables;
    result.nodes = receipt.coreNodes + receipt.rescoreNodes + receipt.safetyNodes;
    result.charged = coreCharged + stageCharged;
  }
}

type MateProof = 'safe' | 'mate' | 'unknown';

/** Look for an opponent mate before their turn passes. The proof opens the full rule move list. */
function immediateMateProof(pos: Position, move: Move, historyIds: readonly string[] | undefined, expired: () => boolean, completeTurn = false): MateProof {
  const mover = pos.turn, enemy = (mover ^ 1) as Color;
  const priorAction = RULES.secondPlayerDoubleFirstTurn && !!pos.doubled;
  const held = holdsSearchTurn(move);
  if ((RULES.threefold && !historyIds) || pos.free || pos.haste !== undefined || pos.rage || priorAction || (held && !completeTurn)) return 'unknown';
  powerPlyMax = Infinity;
  const seen = new Map<string, number>();
  if (RULES.threefold) {
    for (const id of historyIds ?? []) seen.set(id, (seen.get(id) ?? 0) + 1);
    const root = frameIdentity(0);
    seen.set(root, (seen.get(root) ?? 0) + 1);
  }
  const visit = () => {
    if (nodes >= nodeBudget || expired()) return false;
    nodes++;
    return true;
  };
  function walk(side: Color, hm: number, ply: number, continuing = false): MateProof {
    if (expired()) return 'unknown';
    if (kingSq(mover) < 0) return 'mate';
    if (kingSq(enemy) < 0) return 'safe';
    const check = attacked(side);
    if (side === mover && !continuing) {
      if (!check) return 'safe';
      const escapes = genLegal(bufs[ply], side, 'all', ply, check);
      if (expired()) return 'unknown';
      return escapes.length ? visit() ? 'safe' : 'unknown' : 'mate';
    }
    const key = RULES.threefold ? frameIdentity(fsp) : '';
    const old = seen.get(key) ?? 0;
    if ((RULES.fiftyMove && hm >= 100) || (RULES.threefold && old >= 2) ||
      materialDraw(board, usedPair, trackLost ? lost : undefined, waitN, drawnN, lastName, markSq[0] >= 0 || markSq[1] >= 0)) return 'safe';
    const replies = genLegal(bufs[ply], side, 'all', ply, check);
    if (expired()) return 'unknown';
    if (!replies.length) return continuing && check ? 'mate' : 'safe';
    if (ply > 6) return 'unknown';
    seen.set(key, old + 1);
    let unknown = false;
    try {
      for (const reply of replies) {
        if (!visit()) return 'unknown';
        const next = holdsSearchTurn(reply) ? side : (side ^ 1) as Color;
        const nextHm = nextHalfmove(board, reply, hm);
        const base = apply(reply, side);
        let proof: MateProof;
        try { proof = walk(next, nextHm, ply + 1, continuing && next === mover); }
        finally { undo(base); }
        // The mover needs one safe continuation. The enemy needs one mating reply.
        if (proof === (continuing ? 'safe' : 'mate')) return proof;
        unknown ||= proof === 'unknown';
      }
      return unknown ? 'unknown' : continuing ? 'mate' : 'safe';
    } finally {
      if (old) seen.set(key, old);
      else seen.delete(key);
    }
  }
  if (!visit()) return 'unknown';
  const hm = nextHalfmove(board, move, pos.halfmove);
  const base = apply(move, mover);
  try { return walk(held ? mover : enemy, hm, 1, held); }
  finally { undo(base); }
}

/** Cold fixed-depth oracle for search regression fixtures. */
export function probeRootScore(pos: Position, move: Move, depth: number, opts: Pick<SearchOptions, 'history' | 'historyIds' | 'powerPlies' | 'cardTakes'> = {}): number {
  return withSearchContext(() => {
    moment = undefined;
    syncAutoTables(); // the leaf reads the tables without a sync, and this probe skips `searchCore`
    tables = newSearchTables();
    initPosition(pos, !!opts.cardTakes);
    setGameHistory(opts.history?.map(Number) ?? [], opts.historyIds);
    rootDepth = depth;
    powerPlyMax = opts.powerPlies ?? 2;
    gateKeyed = powerPlyMax < MAX_PLY && (usesMax[0] >= 0 || usesMax[1] >= 0); // as in searchCore
    nodeBudget = hardDeadline = Infinity;
    clockMask = 127;
    broadRoot = workClock = false;
    rankedChains = new WeakMap();
    recentCaptures = [];
    return withBeastChainCache(() => scoreRoot(pos, move, depth, -INF, true, true, false));
  });
}

/** Test the tactical gate with the same successor budget as the chooser. */
export function probeImmediateMate(pos: Position, move: Move, historyIds: readonly string[] = [], budget = 8192): MateProof {
  return withScratch(() => {
    initPosition(pos);
    nodeBudget = budget;
    clockMask = 127;
    workClock = false;
    return withBeastChainCache(() => immediateMateProof(pos, move, historyIds, () => false));
  });
}
