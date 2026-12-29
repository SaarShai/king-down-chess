/**
 * The search's make / unmake kernel (`apply`, `undo`, `applyQuiet`, `undoQuiet` in ./search.ts) held to
 * the engine's `makeMove`, the rule. Seeded random games under many rule sets are fed, in segments,
 * to `probeLine`. At each ply the kept key, board, turn and net sums must equal fresh values from the
 * engine position, and the undo pass must give back each earlier level exactly. The quiet path and
 * the search's legal list are checked at the positions the games visit.
 */
import { afterEach, expect, it } from 'vitest';
import { ALWAYS_ON, DEFAULT_OPTIONS, draw } from '../match/setup';
import { BLACK, G, K, O, P, WHITE, legalMoves, makeMove, moveNumber, parseSq, piece, status, typeOf, type Move, type Position } from '../rules/engine';
import { positionKey, repetitionIdentity } from '../rules/position-key';
import { KINGS, POWERS_BALANCED, RULES, setRules, type CardName, type KingChoice, type KingName, type Rules } from '../rules/rules';
import { CLASSIC_CHESS, fromFen, startPosition, toFen, toLan } from '../rules/setup';
import { mulberry32 } from '../sim/rng';
import { PRESETS, specOf } from '../workshop/model';
import { activeNetB64, captureEvalState, effectiveEvaluator, evalBoard, evaluateBoard, netLinearBoard, netVersion, setEvalParams, shippedEvalParams, withEvaluatorTrace, type EvalParams } from './eval';
import { HIDDEN, INPUTS, RESIDUAL_MAX, netBlob, nnueRefresh } from './nnue/net';
import {
  CHARGE_BUCKETS, N2_HEADER, N2_WEIGHTS, NET2_CARDS, NET2_MAGIC, NET2_VERSION, ROLES, ROLE_BASIS, RULE_FLAGS, embedV1, net2CtxOf, nnue2Eval, nnue2EvalPos, nnue2Refresh, packNet2, type Net2Ctx,
} from './nnue/net-v2';
import { NF, embedV2, newNet3Out, nnue3EvalAcc, nnue3EvalPos, nnue3Out, packNet3 } from './nnue/net-v3';
import { RuleContext } from '../rules/rule-context';
import { probeApply, probeLegalAfter, probeLine, probeQuiet, resetSearchState, search, searchLegal, searchNet2Ctx, setEvaluator, type ProbeSnapshot } from './search';

afterEach(() => { setRules(); setEvalParams(); resetSearchState(); });

const SEGMENT = 32;
/** Plies a game plays: a power or card game spends its uses early, so it stops after one segment. */
const LONG = 64, SHORT = 32;
const QUIET_PER_POSITION = 8;
const ELEVEN: readonly CardName[] = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Mimic', 'Freeze', 'Salvation'];
const POWERS: KingChoice[] = (Object.entries(KINGS) as [KingName, readonly KingChoice['power'][]][]).flatMap(([king, ps]) => ps.map(power => ({ king, power })));
const PASSIVE = POWERS.filter(k => ALWAYS_ON.includes(k.power));
const PB = POWERS_BALANCED;

/** One canonical string per move: the keys in a fixed order at every level. */
const canon = (m: Move): string => JSON.stringify(m, (_k, v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const isEp = (pos: Position, m: Move): boolean =>
  RULES.classicChess && pos.ep !== undefined && m.to === pos.ep && !m.power && typeOf(pos.board[m.from]) === P && m.captures.length === 1 && m.captures[0] !== m.to;
const hasLabPiece = (b: Uint8Array): boolean => b.some(p => p !== 0 && typeOf(p) >= 12);

interface Setup { rules: Partial<Rules>; army: string }
interface Mode { name: string; group: string; games: number; plies: number; setup: (rng: () => number, game: number) => Setup; prefer?: (m: Move) => boolean }

const army = (rng: () => number): string => draw({ ...DEFAULT_OPTIONS, cards: false }, rng).army;
const eleven = (rng: () => number) => draw({ ...DEFAULT_OPTIONS, cards: true, cardPool: ELEVEN }, rng);
const LAB_HANDS: Partial<Rules>[] = [
  { hands: [['Growth', 'Mirror', 'Rage', 'EarthQuake'], ['GrowthB', 'MirrorB', 'Rally', 'Spawn2']], piles: [['Strike', 'Vault'], ['Freeze', 'Curse']] },
  { hands: [['Rescue', 'Freeze', 'EarthQuakeB', 'Morph'], ['FirewallB', 'Spawn2', 'MorphS', 'IceWall']] },
  { hands: [['Salvation', 'Sacrifice', 'Curse', 'EarthQuake'], ['Sacrifice', 'Salvation', 'MorphP', 'MorphB']] },
  { hands: [['Rescue', 'Firewall', 'Rage', 'SpawnK2'], ['Rescue', 'IceWall', 'RageB', 'EarthQuake']], markTurns: 2 },
];
const OGRE_RULES: Partial<Rules>[] = [{ ogreMode: 'push' }, { ogreMode: 'repel' }, { ogreMode: 'push', ogreStep2: true }, { ogreMode: 'repel', ogreHop: true }];
const OGRE_ARMIES = ['QOLRKGBN', 'RNBOKBNR', 'ONBQKBNO', 'RSBOKAMR'];
const LAB_ARMIES = ['RCVTKBNO', 'CNVQKTBR', 'TVCQKBNR'];

const MODES: Mode[] = [
  { name: 'pieces', group: 'pieces', games: 4, plies: LONG, setup: rng => ({ rules: {}, army: army(rng) }) },
  // Each power of each king: under the balanced readings, and under the rulebook numbers (March and Leap counted there).
  ...POWERS.map((k, i): Mode => ({ name: `${k.power}/balanced`, group: 'powers', games: 2, plies: SHORT, setup: rng => ({ rules: { ...PB, kings: [k, POWERS[(i + 5) % POWERS.length]] }, army: army(rng) }) })),
  ...POWERS.map((k, i): Mode => ({ name: `${k.power}/rulebook`, group: 'powers', games: 2, plies: SHORT, setup: rng => ({ rules: { kings: [POWERS[(i + 7) % POWERS.length], k] }, army: army(rng) }) })),
  { name: 'cards/eleven', group: 'cards', games: 28, plies: SHORT, setup: rng => { const d = eleven(rng); return { rules: { hands: [d.hand, [...d.hand]] }, army: d.army }; } },
  ...LAB_HANDS.map((r, i): Mode => ({ name: `cards/lab${i}`, group: 'cards', games: 8, plies: SHORT, setup: (rng, g) => ({ rules: { ...(g % 2 ? PB : {}), ...r }, army: army(rng) }) })),
  { name: 'powers+cards', group: 'powers+cards', games: 14, plies: SHORT, setup: (rng, g) => { const d = eleven(rng); return { rules: { ...PB, kings: [PASSIVE[g % PASSIVE.length], PASSIVE[(g + 2) % PASSIVE.length]], hands: [d.hand, [...d.hand]] }, army: d.army }; } },
  ...OGRE_RULES.map((r, i): Mode => ({ name: `ogre/${JSON.stringify(r)}`, group: 'lab', games: 2, plies: LONG, setup: (_rng, g) => ({ rules: r, army: OGRE_ARMIES[(i + g) % OGRE_ARMIES.length] }) })),
  { name: 'lab/CVT', group: 'lab', games: 6, plies: LONG, setup: (_rng, g) => ({ rules: g % 3 === 2 ? { ...PB, kings: [{ king: 'Flame', power: 'Strike' }, { king: 'Frost', power: 'Freeze' }] } : {}, army: LAB_ARMIES[g % LAB_ARMIES.length] }) },
  { name: 'design', group: 'lab', games: 6, plies: LONG, setup: (_rng, g) => ({ rules: { design: specOf(PRESETS[(g * 3 + 1) % PRESETS.length]) }, army: g % 2 ? 'RNBTKBNR' : 'TNBQKBNT' }) },
  { name: 'classicChess', group: 'classic', games: 20, plies: LONG, setup: () => ({ rules: { classicChess: true }, army: CLASSIC_CHESS }) },
  { name: 'guardReserve', group: 'guard', games: 6, plies: LONG, setup: (_rng, g) => ({ rules: { guardReserve: (['rank1', 'rank12', 'any'] as const)[g % 3] }, army: g % 2 ? 'QOLRKGBN' : 'RNBGKBNR' }) },
  { name: 'double', group: 'double', games: 2, plies: LONG, setup: rng => ({ rules: { secondPlayerDoubleFirstTurn: true }, army: army(rng) }) },
  { name: 'double/freeze', group: 'double', games: 2, plies: LONG, setup: rng => ({ rules: { secondPlayerDoubleFirstTurn: true, kings: [{ king: 'Frost', power: 'Freeze' }, { king: 'Frost', power: 'IceWall' }] }, army: army(rng) }) },
  { name: 'double/classic', group: 'double', games: 4, plies: LONG, setup: () => ({ rules: { secondPlayerDoubleFirstTurn: true, classicChess: true }, army: CLASSIC_CHESS }) },
  // White often holds its first turn (a Haste, a free mark), so Black's two opening moves come after a held turn.
  { name: 'double/white-haste', group: 'double', games: 4, plies: LONG, setup: rng => ({ rules: { secondPlayerDoubleFirstTurn: true, kings: [{ king: 'Flame', power: 'Haste' }, { king: 'Frost', power: 'Freeze' }], markFree: true }, army: army(rng) }), prefer: m => !!m.power },
];

type Cov = ReturnType<typeof newCov>;
const newCov = () => ({
  plies: 0, games: 0, quiet: 0, lists: 0, powerMoves: 0, labPlies: 0, castles: 0, enPassant: 0, quakes: 0, multiCaptures: 0, draws: 0, cvtPlies: 0,
  endings: {} as Record<string, number>, groups: {} as Record<string, number>, powers: {} as Record<string, number>,
});
const add = (t: Record<string, number>, k: string, n = 1) => { t[k] = (t[k] ?? 0) + n; };
const hasCVT = (b: Uint8Array): boolean => b.some(p => p !== 0 && typeOf(p) >= 13);

/** A move of the list: the mode's own choice when it has one, else often a rare shape when one is legal, else often a power, a pawn double step in classic chess, else any. */
function choose(pos: Position, moves: Move[], rng: () => number, prefer?: (m: Move) => boolean): Move {
  const pick = (xs: Move[]) => xs[Math.floor(rng() * xs.length)];
  const wanted = prefer ? moves.filter(prefer) : [];
  if (wanted.length && rng() < 0.9) return pick(wanted);
  const rare = moves.filter(m => m.castle || isEp(pos, m) || m.pushes || m.captures.length > 1);
  if (rare.length && rng() < 0.6) return pick(rare);
  const powers = moves.filter(m => m.power && !m.pass);
  if (powers.length && rng() < 0.6) return pick(powers);
  if (RULES.classicChess) {
    const doubles = moves.filter(m => !m.power && typeOf(pos.board[m.from]) === P && Math.abs(m.to - m.from) === 16);
    if (doubles.length && rng() < 0.4) return pick(doubles);
  }
  return pick(moves);
}

/** The state the search keeps beside the key, in one comparable text. */
const kept = (s: ProbeSnapshot): string => JSON.stringify({ moveNo: s.moveNo, ep: s.ep, wait: s.wait, used: s.used, drawn: s.drawn, lost: s.lost, doubled: s.doubled, pending: s.pending, kings: s.kings });
/** `secondPlayerDoubleFirstTurn` restated from the rule text: Black to move at full move 1, the first of its two opening moves still to come. */
const pendingOf = (pos: Position): boolean => RULES.secondPlayerDoubleFirstTurn && pos.turn === BLACK && moveNumber(pos) === 1 && !pos.doubled;
/** The first king of each side in board order (-1 none): what a board scan gives, which the kept king squares must equal. */
const kingsOf = (b: Uint8Array): [number, number] => [b.indexOf(piece(K, WHITE)), b.indexOf(piece(K, BLACK))];
/** The same facts of an engine position, in the search's form: -1 for no en-passant square, 0 for an absent count. */
const keptOf = (pos: Position, lost: boolean): string => JSON.stringify({
  moveNo: moveNumber(pos), ep: pos.ep ?? -1, wait: [pos.waiting?.[0] ?? 0, pos.waiting?.[1] ?? 0], used: [pos.used?.[0] ?? 0, pos.used?.[1] ?? 0],
  drawn: [pos.drawn?.[0] ?? 0, pos.drawn?.[1] ?? 0], lost: lost ? Array.from({ length: 32 }, (_, i) => pos.lost?.[i] ?? 0) : null,
  doubled: !!pos.doubled, pending: pendingOf(pos), kings: kingsOf(pos.board),
});

function expectSnap(got: ProbeSnapshot, want: ProbeSnapshot, where: string): void {
  if (got.key !== want.key || got.id !== want.id || got.turn !== want.turn || got.eval !== want.eval || !same(got.board, want.board) || (got.acc === null) !== (want.acc === null) || (got.acc && !same(got.acc, want.acc!)) || kept(got) !== kept(want)) {
    expect({ ...got, board: Array.from(got.board), acc: got.acc && Array.from(got.acc) }, where).toEqual({ ...want, board: Array.from(want.board), acc: want.acc && Array.from(want.acc) });
  }
}

/** Fresh net sums of an engine position: the v1 net's, or the v2 net's with the engine's own context (`net2CtxOf`). */
const freshV1 = (pos: Position, out: Int32Array): void => nnueRefresh(pos.board, out);
const freshV2 = (pos: Position, out: Int32Array): void => nnue2Refresh(pos.board, out, net2CtxOf(pos));

/**
 * One snapshot against the engine position: key, board, turn, the kept state beside the key, sums and
 * the leaf value of a fresh init. `fresh` null: the linear evaluator, which keeps no sums.
 */
function expectEngine(snap: ProbeSnapshot, pos: Position, fresh: ((pos: Position, out: Int32Array) => void) | null, w: string): void {
  if (snap.key !== positionKey(pos)) expect(snap.key, `key ${w}`).toBe(positionKey(pos));
  if (!same(snap.board, pos.board)) expect(Array.from(snap.board), `board ${w}`).toEqual(Array.from(pos.board));
  if (snap.turn !== pos.turn) expect(snap.turn, `turn ${w}`).toBe(pos.turn);
  // The exact repetition identity the search keeps per frame equals the engine's (`repetitionIdentity`).
  const id = repetitionIdentity(pos);
  if (snap.id !== id) expect(snap.id, `identity ${w}`).toBe(id);
  const want = keptOf(pos, snap.lost !== null);
  if (kept(snap) !== want) expect(kept(snap), `kept state ${w}`).toBe(want);
  if (!same(snap.kings, kingsOf(pos.board))) expect(snap.kings, `king squares ${w}`).toEqual(kingsOf(pos.board));
  if (fresh) {
    expect(snap.acc, `net sums kept ${w}`).not.toBeNull();
    const sums = new Int32Array(2 * HIDDEN);
    fresh(pos, sums);
    if (!same(snap.acc!, sums)) expect(Array.from(snap.acc!), `net sums ${w}`).toEqual(Array.from(sums));
  } else if (snap.acc !== null) expect(snap.acc, `no net sums under the linear evaluator ${w}`).toBeNull();
  const leaf = probeLine(pos, []).root.eval;
  if (snap.eval !== leaf) expect(snap.eval, `leaf value ${w}`).toBe(leaf);
}

/**
 * Feed one segment to `probeLine` and check every ply against the engine, then the undo pass: each
 * level must give back the earlier one exactly. With `upToo`, each undo level is also checked
 * against the engine position itself.
 */
function checkSegment(start: Position, moves: Move[], after: Position[], where: (i: number) => string,
  fresh: ((pos: Position, out: Int32Array) => void) | null = freshV1, upToo = false): void {
  const line = probeLine(start, moves);
  if (line.root.id !== repetitionIdentity(start)) expect(line.root.id, `identity ${where(-1)}`).toBe(repetitionIdentity(start));
  if (line.root.key !== positionKey(start) || !same(line.root.board, start.board)) {
    expect({ key: line.root.key, board: Array.from(line.root.board) }, where(-1)).toEqual({ key: positionKey(start), board: Array.from(start.board) });
  }
  for (let i = 0; i < moves.length; i++) expectEngine(line.down[i], after[i], fresh, where(i));
  for (let i = 0; i < moves.length; i++) {
    expectSnap(line.up[i], i ? line.down[i - 1] : line.root, `undo of ${where(i)}`);
    if (upToo) expectEngine(line.up[i], i ? after[i - 1] : start, fresh, `undo of ${where(i)}`);
  }
}

function checkPosition(pos: Position, moves: Move[], ply: number, rng: () => number, where: string, cov: Cov): void {
  const sample = moves.length <= QUIET_PER_POSITION ? moves : Array.from({ length: QUIET_PER_POSITION }, () => moves[Math.floor(rng() * moves.length)]);
  for (const m of sample) {
    const q = probeQuiet(pos, m), want = makeMove(pos, m).board;
    if (!same(q.after, want)) expect(Array.from(q.after), `quiet ${toLan(pos, m)} ${where}`).toEqual(Array.from(want));
    if (!same(q.back, pos.board)) expect(Array.from(q.back), `quiet undo ${toLan(pos, m)} ${where}`).toEqual(Array.from(pos.board));
    cov.quiet++;
  }
  if (ply % 4 === 0) {
    const got = searchLegal(pos).map(canon).sort(), want = moves.map(canon).sort();
    if (got.length !== want.length || got.some((s, i) => s !== want[i])) expect(got, `legal list ${where}`).toEqual(want);
    cov.lists++;
  }
}

/** What a game checks: at each position before its move (optional), and each segment of up to 32 plies. */
interface Check {
  position?: (pos: Position, moves: Move[], ply: number, rng: () => number, where: string) => void;
  segment: (start: Position, moves: Move[], after: Position[], where: (i: number) => string) => void;
}

function playGame(mode: Mode, game: number, index: number, check: Check, cov: Cov): void {
  const seed = (0xa991e5 + Math.imul(index, 7919)) >>> 0, rng = mulberry32(seed);
  const { rules, army: back } = mode.setup(rng, game);
  try { setRules(rules); } catch (e) { throw new Error(`rule set ${mode.name} cannot be built: ${(e as Error).message}`); }
  let pos = startPosition(back), segStart = pos;
  let seg: Move[] = [], after: Position[] = [];
  const at = (p: Position) => `seed=${seed} mode=${mode.name} ply=${p.ply} FEN=${toFen(p)} army=${back}`;
  const flush = () => {
    const s = segStart, ms = seg, as = after;
    if (ms.length) check.segment(s, ms, as, i => `${at(s)} segment ply ${i} move ${i >= 0 ? toLan(i ? as[i - 1] : s, ms[i]) : '(root)'}`);
    segStart = pos; seg = []; after = [];
  };
  let ply = 0;
  for (; ply < mode.plies; ply++) {
    const end = status(pos);
    if (end !== 'playing') { add(cov.endings, end); break; }
    const moves = legalMoves(pos);
    check.position?.(pos, moves, ply, rng, at(pos));
    const m = choose(pos, moves, rng, mode.prefer);
    if (m.castle) cov.castles++;
    if (isEp(pos, m)) cov.enPassant++;
    if (m.pushes) cov.quakes++;
    if (m.captures.length > 1) cov.multiCaptures++;
    if (m.power) { cov.powerMoves++; add(cov.powers, m.via ? `${m.via}:${m.power}` : m.power); }
    const next = makeMove(pos, m);
    if ((next.drawn?.[pos.turn] ?? 0) > (pos.drawn?.[pos.turn] ?? 0)) cov.draws++;
    if (hasLabPiece(next.board) || RULES.design) cov.labPlies++;
    if (hasCVT(next.board)) cov.cvtPlies++;
    seg.push(m); after.push(next);
    pos = next;
    cov.plies++; add(cov.groups, mode.group);
    if (seg.length === SEGMENT) flush();
  }
  if (ply === mode.plies) add(cov.endings, 'plyCap');
  flush();
  cov.games++;
}

const playModes = (modes: readonly Mode[], check: Check, cov: Cov, salt = 0): void =>
  modes.forEach((mode, i) => { for (let g = 0; g < mode.games; g++) playGame(mode, g, salt + i * 16 + g, check, cov); });

it('apply and undo match makeMove ply by ply: key, board, turn, kept state, net sums and leaf value, under every rule set', () => {
  setEvaluator('residual');
  const cov = newCov();
  playModes(MODES, { position: (pos, moves, ply, rng, where) => checkPosition(pos, moves, ply, rng, where, cov), segment: (s, ms, as, w) => checkSegment(s, ms, as, w) }, cov);
  process.stdout.write(`apply-parity coverage ${JSON.stringify(cov)}\n`);
  // A share of the modes again under the linear evaluator: no sums, so the keyed path runs without them.
  setEvaluator('linear');
  const lin = newCov();
  playModes(MODES.filter((_, i) => i % 4 === 0), { segment: (s, ms, as, w) => checkSegment(s, ms, as, w, null, true) }, lin, 500);
  process.stdout.write(`apply-parity linear coverage ${JSON.stringify({ plies: lin.plies, games: lin.games, groups: lin.groups })}\n`);
  expect(lin.plies).toBeGreaterThanOrEqual(500);
  expect(cov.quiet).toBeGreaterThan(0);
  expect(cov.lists).toBeGreaterThan(0);
  expect(cov.plies).toBeGreaterThanOrEqual(5000);
  expect(cov.powerMoves).toBeGreaterThanOrEqual(600);
  expect(cov.labPlies).toBeGreaterThanOrEqual(300);
  expect(cov.castles).toBeGreaterThan(0);
  expect(cov.enPassant).toBeGreaterThan(0);
  expect(cov.castles + cov.enPassant).toBeGreaterThanOrEqual(20);
  expect(cov.quakes + cov.multiCaptures).toBeGreaterThanOrEqual(10);
  for (const group of ['pieces', 'powers', 'cards', 'powers+cards', 'lab', 'classic', 'guard', 'double']) expect(cov.groups[group] ?? 0, group).toBeGreaterThan(0);
}, 300_000);

it('drops the en-passant right after a still move on the doubled first ply, as makeMove does', () => {
  setRules({ classicChess: true, secondPlayerDoubleFirstTurn: true, kings: [null, { king: 'Frost', power: 'Freeze' }] });
  const pos = fromFen('4k3/8/8/8/3pP3/8/1P6/4K3 b - e3 0 1');
  expect(pos.ply).toBe(1);
  expect(pos.ep).toBe(parseSq('e3'));
  const freezes = legalMoves(pos).filter(m => m.power === 'freeze');
  expect(freezes.length).toBeGreaterThan(0);
  for (const m of freezes) {
    const next = makeMove(pos, m);
    expect(probeApply(pos, m).after, toLan(pos, m)).toBe(positionKey(next));
    expect(probeLegalAfter(pos, m).map(canon).sort(), toLan(pos, m)).toEqual(legalMoves(next).map(canon).sort());
    const line = probeLine(pos, [m]);
    expect(line.down[0].key).toBe(positionKey(next));
    expect(line.down[0].turn).toBe(next.turn);
  }
});

it('follows the double first turn after a held White turn: turn, state bits, key and legal list', () => {
  setRules({ secondPlayerDoubleFirstTurn: true, kings: [{ king: 'Flame', power: 'Haste' }, null] });
  setEvaluator('residual');
  const start = fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1');
  const line: Move[] = [], seen: Position[] = [start];
  for (const lan of ['Nb1-a3!H', 'Na3-b1', 'Nb8-a6', 'Na6-b4']) {
    const pos = seen[seen.length - 1], m = legalMoves(pos).find(x => toLan(pos, x) === lan);
    expect(m, `${lan} at ${toFen(pos)}`).toBeDefined();
    line.push(m!); seen.push(makeMove(pos, m!));
  }
  // White's Haste and its follow-up, then Black's two moves: the search keeps the same turns and bits as the engine.
  const probe = probeLine(start, line);
  expect(probe.down.map(s => [s.turn, s.doubled, s.pending])).toEqual([[WHITE, false, false], [BLACK, false, true], [BLACK, true, false], [WHITE, false, false]]);
  for (let i = 0; i < line.length; i++) expectEngine(probe.down[i], seen[i + 1], freshV1, `after ${toLan(seen[i], line[i])}`);
  for (let i = 0; i < line.length; i++) expectSnap(probe.up[i], i ? probe.down[i - 1] : probe.root, `undo of ${toLan(seen[i], line[i])}`);
  // At White's follow-up and at Black's pending first move: each move's key and list after it, and the search's own list.
  for (const pos of [seen[1], seen[2]]) {
    expect(searchLegal(pos).map(canon).sort(), toFen(pos)).toEqual(legalMoves(pos).map(canon).sort());
    for (const m of legalMoves(pos)) {
      const next = makeMove(pos, m);
      expect(probeApply(pos, m), toLan(pos, m)).toEqual({ after: positionKey(next), back: positionKey(pos) });
      expect(probeLegalAfter(pos, m).map(canon).sort(), toLan(pos, m)).toEqual(legalMoves(next).map(canon).sort());
    }
  }
  // At Black's pending first move the search plays a legal Black move.
  resetSearchState();
  setEvaluator('linear');
  const r = search(seen[2], { maxDepth: 2 });
  expect(legalMoves(seen[2]).some(m => canon(m) === canon(r.move!)), 'a legal move at Black\'s first opening move').toBe(true);
});

it('keeps no double-turn bit with the rule off when the root FEN holds s, as makeMove does', () => {
  setRules({});
  setEvaluator('residual');
  const start = fromFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1 s');
  expect(start.doubled).toBe(true);
  const m = legalMoves(start).find(x => toLan(start, x) === 'a7-a6')!;
  const next = makeMove(start, m), probe = probeLine(start, [m]);
  expect([next.turn, next.doubled]).toEqual([WHITE, undefined]);
  expect([probe.root.doubled, probe.root.pending, probe.down[0].doubled, probe.down[0].pending]).toEqual([false, false, false, false]);
  expectEngine(probe.down[0], next, freshV1, 'after a7-a6');
  expectSnap(probe.up[0], probe.root, 'undo of a7-a6');
});

it('books a self-removed mover to its own colour, as the engine does (hand-built move)', () => {
  // Black's paladin on d4, moved by White, captures on e5 and removes itself. Not generated today.
  setRules({ paladinKamikaze: 'always', hands: [['Curse', 'Sacrifice'], ['Curse', 'Sacrifice']] });
  const pos = fromFen('4k3/8/8/4N3/3l4/8/8/4K3 w - - 0 1');
  const m: Move = { from: parseSq('d4'), to: parseSq('e5'), captures: [parseSq('e5')], selfRemove: true, power: 'curse' };
  const next = makeMove(pos, m);
  expect(probeApply(pos, m)).toEqual({ after: positionKey(next), back: positionKey(pos) });
});

it('writes the captures and the shove before the pushes on the quiet path (hand-built move)', () => {
  // An Earth Quake that also captures. Not generated today.
  const pos = fromFen('4k3/3p4/8/8/8/8/4P3/3K4 w - - 0 1');
  const m: Move = { from: parseSq('e1'), to: parseSq('e1'), captures: [parseSq('d7')], pushes: [{ from: parseSq('e2'), to: parseSq('e3') }], power: 'quake' };
  const q = probeQuiet(pos, m);
  expect(Array.from(q.after)).toEqual(Array.from(makeMove(pos, m).board));
  expect(Array.from(q.back)).toEqual(Array.from(pos.board));
});

it('spends a waiting guard only when the side has one (hand-built move)', () => {
  // A guard drop with no guard waiting (the position has no waiting array). The search equals makeMove on every
  // generated move. It differs only for a hand-built drop by a side with no waiting guard while the engine
  // position has a waiting array: makeMove then counts that side down to -1, and the search keeps 0.
  setRules({ guardReserve: 'any' });
  const pos = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  const drop: Move = { from: parseSq('d3'), to: parseSq('d3'), captures: [], drop: G };
  const reply = legalMoves(makeMove(pos, drop))[0];
  const line = probeLine(pos, [drop, reply]);
  const p1 = makeMove(pos, drop), p2 = makeMove(p1, reply);
  expect(line.down[0].eval).toBe(probeLine(p1, []).root.eval);
  expect(line.down[1].eval).toBe(probeLine(p2, []).root.eval);
  expectSnap(line.up[1], line.down[0], 'undo of the reply');
  expectSnap(line.up[0], line.root, 'undo of the drop');
});

it('throws instead of writing past the end of the undo log (hand-built move)', () => {
  // 62 captures of empty squares: 64 writes a move, no square changes. A line of 40 (2,560 writes) passes the 2,048-slot log.
  const pos = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  const empty = [...Array(64).keys()].filter(s => !pos.board[s] && s !== parseSq('d4')).slice(0, 62);
  const m: Move = { from: parseSq('d4'), to: parseSq('d4'), captures: empty };
  expect(() => probeLine(pos, Array.from({ length: 40 }, () => m))).toThrow(/undo log/);
  expect(() => probeLine(pos, Array.from({ length: 49 }, () => m))).toThrow(/at most 48/);
});

// ---------------------------------------------------------------------------------------------
// Net v2 in the search (docs/specs/nnue-v2/spec.md, "Search").

/**
 * A dense random v2 net: every row set, the bias near the middle of the clamp, and an output row
 * small enough that most leaves stay inside ±RESIDUAL_MAX (the test counts them). The guard's stored
 * signature is 1, so its type row is off and rule flag 7 is on.
 */
function denseNet2(seed: number): string {
  const r = mulberry32(seed), w = new Int16Array(N2_WEIGHTS), u = (a: number) => Math.round((r() * 2 - 1) * a);
  for (let i = 0; i < w.length; i++) w[i] = u(400);
  w.set([NET2_MAGIC, NET2_VERSION, HIDDEN, NET2_CARDS.length, CHARGE_BUCKETS, ROLES.length, ROLE_BASIS, RULE_FLAGS], 0);
  for (let t = 0; t < 16; t++) w[8 + t] = t === 9 ? 1 : 0;
  const bias = N2_HEADER + INPUTS * HIDDEN;
  for (let i = 0; i < HIDDEN; i++) w[bias + i] = 8192 + u(2000);
  for (let i = 0; i < 2 * HIDDEN; i++) w[bias + HIDDEN + i] = u(300);
  w[bias + 3 * HIDDEN] = 0;
  return packNet2(w);
}
const DENSE = denseNet2(0x2b0a);
const V1_RESIDUAL = (): EvalParams => ({ ...shippedEvalParams(), evaluator: 'residual' });
const V2_DENSE = (): EvalParams => ({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: DENSE, kind: 'residual' } });

const isDraw = (m: Move): boolean => m.power === 'growth' || m.power === 'growthb';
/** Hands and piles of Growth cards: each Growth draws the next pile card, the next Growth among them. */
const DRAWS: Mode[] = [{
  name: 'cards/growth', group: 'draws', games: 40, plies: SHORT, prefer: isDraw,
  setup: (rng, g) => ({
    rules: {
      ...(g % 2 ? PB : {}), ...(g % 4 === 3 ? { kings: [PASSIVE[g % PASSIVE.length], PASSIVE[(g + 1) % PASSIVE.length]] } : {}),
      hands: [['Growth', 'Growth', 'Growth'], ['GrowthB', 'Growth', 'GrowthB']],
      piles: [['Strike', 'Growth', 'Freeze', 'Growth', 'Vault'], ['Curse', 'GrowthB', 'Flight', 'Growth', 'SkyLift']],
    },
    army: army(rng),
  }),
}];

const ctxJson = (x: Net2Ctx) => JSON.stringify({ cards: x.cards.map(c => Array.from(c)), charges: x.charges, power: x.power });

it('net v2: the kept sums, the context and the leaf match a fresh build from the engine position at every ply, down and up', () => {
  setEvalParams(V2_DENSE());
  expect(netVersion()).toBe(2);
  const cov = newCov(), ctxCov = { cardRows: 0, charges: 0, powerOff: 0, powerOn: 0, leaves: 0, unclamped: 0, ogrePlies: 0, distinct: 0 };
  const values = new Set<number>();
  const segment = (s: Position, ms: Move[], as: Position[], w: (i: number) => string) => {
    checkSegment(s, ms, as, w, freshV2, true);
    let prev = net2CtxOf(s);
    as.forEach((p, i) => {
      const ctx = net2CtxOf(p), mine = searchNet2Ctx(p);
      if (ctxJson(mine) !== ctxJson(ctx)) expect(ctxJson(mine), `context ${w(i)}`).toBe(ctxJson(ctx));
      for (const c of [0, 1] as const) {
        if (!same(prev.cards[c], ctx.cards[c])) ctxCov.cardRows++;
        if (Math.min(prev.charges[c], 3) !== Math.min(ctx.charges[c], 3)) ctxCov.charges++;
        if (prev.power[c] >= 0 && ctx.power[c] < 0) ctxCov.powerOff++;
        if (prev.power[c] < 0 && ctx.power[c] >= 0) ctxCov.powerOn++;
      }
      ctxCov.leaves++;
      const r = nnue2EvalPos(p);
      values.add(r);
      if (Math.abs(r) < RESIDUAL_MAX) ctxCov.unclamped++;
      if (p.board.some(v => typeOf(v) === O)) ctxCov.ogrePlies++;
      prev = ctx;
    });
  };
  playModes([...MODES, ...DRAWS], { segment }, cov, 1000);
  ctxCov.distinct = values.size;
  process.stdout.write(`net-v2 dense coverage ${JSON.stringify({ ...cov, ...ctxCov })}\n`);
  expect(cov.plies).toBeGreaterThanOrEqual(5000);
  expect(cov.powerMoves).toBeGreaterThanOrEqual(400);
  expect(cov.draws).toBeGreaterThanOrEqual(300);
  expect(cov.cvtPlies).toBeGreaterThanOrEqual(300);
  expect(ctxCov.cardRows).toBeGreaterThan(0);
  expect(ctxCov.charges).toBeGreaterThan(0);
  expect(ctxCov.powerOff).toBeGreaterThan(0);
  expect(ctxCov.unclamped / ctxCov.leaves).toBeGreaterThan(0.5);
  expect(ctxCov.distinct).toBeGreaterThan(20);
  expect(ctxCov.ogrePlies).toBeGreaterThan(0);
  for (const group of ['pieces', 'powers', 'cards', 'powers+cards', 'lab', 'classic', 'guard', 'double', 'draws']) expect(cov.groups[group] ?? 0, group).toBeGreaterThan(0);
}, 300_000);

it('net v2: the identity net embedV1(shipped) gives the v1 residual leaf on every board without a Catapult, Reaver or Templar', () => {
  // Only the encoding is reusable. Read the live v1 weights again after each probe.
  let identity: { v1: string; v2: string } | undefined;
  const report: Record<string, { plies: number; compared: number; skipped: number }> = {};
  for (const group of ['pieces', 'powers', 'cards']) {
    const r = report[group] = { plies: 0, compared: 0, skipped: 0 };
    const modes = MODES.filter(m => m.group === group).map(m => (group === 'pieces' ? { ...m, games: 16 } : m));
    const cov = newCov();
    playModes(modes, {
      segment: (s, ms, as, w) => {
        setEvalParams(V1_RESIDUAL());
        const a = probeLine(s, ms);
        const params = shippedEvalParams(), v1 = netBlob()!.b64;
        if (!identity || identity.v1 !== v1) identity = { v1, v2: embedV1(v1) };
        setEvalParams({ ...params, evaluator: 'residual', net: { b64: identity.v2, kind: 'residual' } });
        const b = probeLine(s, ms);
        const rows: [ProbeSnapshot, ProbeSnapshot, Position, string][] = [[a.root, b.root, s, w(-1)]];
        as.forEach((p, i) => { rows.push([a.down[i], b.down[i], p, w(i)], [a.up[i], b.up[i], i ? as[i - 1] : s, `undo of ${w(i)}`]); });
        for (const [x, y, p, where] of rows) {
          if (hasCVT(p.board)) { r.skipped++; continue; }
          if (x.key !== y.key || x.eval !== y.eval) expect({ key: y.key, eval: y.eval }, where).toEqual({ key: x.key, eval: x.eval });
          r.compared++;
        }
      },
    }, cov, 2000);
    r.plies = cov.plies;
    expect(cov.plies, group).toBeGreaterThanOrEqual(1000);
  }
  process.stdout.write(`net-v2 identity coverage ${JSON.stringify(report)}\n`);
}, 300_000);

/**
 * One game, the arms alternating ply by ply as `src/sim/game.ts` swaps them (`setEvalParams`, then
 * `resetSearchState` when `reset`), and each search again from a clean state with only its own arm
 * loaded. The same move, score and node count: no stale sums and no table shared across nets.
 */
function alternate(first: EvalParams, second: EvalParams, reset: boolean): number {
  const rules: Partial<Rules> = { ...PB, kings: [PASSIVE[0], PASSIVE[3]], hands: [['Strike', 'Freeze', 'Vault', 'Flight'], ['Control', 'Mimic', 'SkyLift', 'Burn']] };
  setRules(rules);
  let pos = startPosition('RNBQKBNR');
  const history: number[] = [];
  const played: { pos: Position; history: number[]; second: boolean; got: string }[] = [];
  const fmt = (p: Position, r: { move: Move | null; score: number; nodes: number }) => `${r.move ? toLan(p, r.move) : '-'} ${r.score} ${r.nodes}`;
  for (let ply = 0; ply < 44 && status(pos) === 'playing'; ply++) {
    setEvalParams(ply % 2 ? second : first);
    if (reset) resetSearchState();
    const r = search(pos, { maxDepth: 2, history: [...history] });
    played.push({ pos, history: [...history], second: ply % 2 === 1, got: fmt(pos, r) });
    history.push(positionKey(pos));
    pos = makeMove(pos, r.move!);
  }
  for (const arm of [false, true]) {
    setEvalParams(arm ? second : first);
    for (const p of played.filter(x => x.second === arm)) {
      resetSearchState();
      expect(p.got, `${reset ? 'reset' : 'kept tables'} ply ${p.pos.ply} ${toFen(p.pos)}`).toBe(fmt(p.pos, search(p.pos, { maxDepth: 2, history: p.history })));
    }
  }
  return played.length;
}

it('net v2: two arms alternate ply by ply with the same results as clean searches, in both orders, with and without a table reset', () => {
  for (const reset of [true, false]) {
    expect(alternate(V1_RESIDUAL(), V2_DENSE(), reset)).toBeGreaterThanOrEqual(40);
    expect(alternate(V2_DENSE(), V1_RESIDUAL(), reset)).toBeGreaterThanOrEqual(40);
  }
}, 300_000);

it('net v2: a board with a Catapult, a Reaver and a Templar plays the net (no fallback); v1 falls back as before', () => {
  const pos = startPosition('TVCQKBNR');
  setEvalParams(V2_DENSE());
  expect(effectiveEvaluator(pos)).toBe('residual');
  const v2 = withEvaluatorTrace(() => search(pos, { maxDepth: 2 }));
  expect(v2.leafCalls).toBeGreaterThan(0);
  expect(v2.fallbackLeaves).toBe(0);
  setEvalParams(V1_RESIDUAL());
  resetSearchState();
  expect(effectiveEvaluator(pos)).toBe('linear');
  const v1 = withEvaluatorTrace(() => search(pos, { maxDepth: 2 }));
  expect(v1.fallbackLeaves).toBeGreaterThan(0);
  expect(effectiveEvaluator(pos, V2_DENSE())).toBe('residual');
  expect(effectiveEvaluator(pos, V1_RESIDUAL())).toBe('linear');
  expect(effectiveEvaluator(pos, { evaluator: 'residual' })).toBe('linear');
});

it('net v2: captureEvalState names the active net; setEvalParams() returns to v1; restoring the capture gives the same leaves', () => {
  setRules({ ...PB, kings: [PASSIVE[1], PASSIVE[2]], hands: [['Strike', 'Freeze', 'Vault', 'Flight'], ['Control', 'Mimic', 'SkyLift', 'Burn']] });
  const rng = mulberry32(606), positions: Position[] = [];
  let pos = startPosition('RNBQKBNR');
  while (positions.length < 50 && status(pos) === 'playing') { positions.push(pos); pos = makeMove(pos, choose(pos, legalMoves(pos), rng)); }
  expect(positions.length).toBe(50);
  const leaves = () => positions.map(p => probeLine(p, []).root.eval);
  setEvalParams(V2_DENSE());
  const cap = captureEvalState(), before = leaves();
  expect(cap.net?.b64).toBe(DENSE);
  search(positions[20], { maxDepth: 1 }); // a search restores the arm it found
  expect(netVersion()).toBe(2);
  expect(activeNetB64()).toBe(DENSE);
  setEvalParams();
  expect(netVersion()).toBe(1);
  expect(activeNetB64()).toBe(netBlob()!.b64);
  setEvalParams(V1_RESIDUAL());
  expect(leaves()).not.toEqual(before);
  setEvalParams(cap);
  expect(netVersion()).toBe(2);
  expect(leaves()).toEqual(before);
});

/**
 * A scratch entry runs `initPosition`, which sets `nn2` again, and no callback runs inside a search
 * before its last leaf. So a state variable missing from `restoreScratch` does not show through the
 * exported calls today. This reads the two lists and asks for the same names, the v2 ones among them.
 */
it('net v2: saveScratch and restoreScratch name the same state, the v2 flag and the slot rows among it', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./search.ts', import.meta.url), 'utf8');
  const names = (re: RegExp) => (src.match(re)?.[1] ?? '').split(',').map(x => x.trim()).filter(Boolean).sort();
  const saved = names(/function saveScratch\(\) \{\s*return \{([^}]*)\};/), restored = names(/function restoreScratch\([^)]*\): void \{\s*\(\{([^}]*)\}/);
  expect(saved.length).toBeGreaterThan(40);
  expect(restored).toEqual(saved);
  for (const v of ['nnOn', 'nn2', 'nnAcc', 'nnFrames', 'slotRow', 'powerRow', 'usedPair', 'drawnN']) expect(saved, v).toContain(v);
});

/** A start board with White's first Ogre two ranks up: on the mirrored start the Ogre table terms cancel. */
function liftOgre(start: Uint8Array): Uint8Array {
  const board = new Uint8Array(start);
  const s = board.findIndex((p, i) => i < 8 && p !== 0 && typeOf(p) === O);
  expect(board[s + 16]).toBe(0);
  board[s + 16] = board[s];
  board[s] = 0;
  return board;
}

it('net v2: entering and leaving a RuleContext keeps the v2 net and the leaf of an Ogre board', () => {
  setEvalParams(V2_DENSE());
  const board = liftOgre(startPosition('QOLRKGBN').board);
  expect(board.some(p => p !== 0 && typeOf(p) === O)).toBe(true);
  const before = evalBoard(board, 0);
  new RuleContext().run(() => { expect(netVersion()).toBe(2); });
  expect(netVersion()).toBe(2);
  expect(activeNetB64()).toBe(DENSE);
  expect(evalBoard(board, 0)).toBe(before);
});

it('net v2: netLinearBoard is the linear part of the v2 residual leaf on an Ogre board', () => {
  setEvalParams(V2_DENSE());
  const ctx: Net2Ctx = { cards: [new Uint8Array(NET2_CARDS.length), new Uint8Array(NET2_CARDS.length)], charges: [0, 0], power: [-1, -1] };
  for (const army of OGRE_ARMIES) {
    const board = liftOgre(startPosition(army).board);
    for (const turn of [0, 1] as const) {
      const r = nnue2Eval(board, turn, ctx), clamped = r > RESIDUAL_MAX ? RESIDUAL_MAX : r < -RESIDUAL_MAX ? -RESIDUAL_MAX : r;
      expect(netLinearBoard(board, turn), `${army} ${turn} Ogre table live`).not.toBe(evaluateBoard(board, turn));
      expect(netLinearBoard(board, turn), `${army} ${turn}`).toBe(evalBoard(board, turn) - clamped);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Net v3 in the search (docs/specs/nnue-v3/spec.md): the output vectors kept in the frames.

/** `DENSE` as a v3 blob with OC and OCB random in ±300: each context feature moves the output weights. */
function randomOc(seed: number): string {
  const r = mulberry32(seed), bin = atob(embedV2(DENSE));
  const w = new Int16Array(Uint8Array.from(bin, ch => ch.charCodeAt(0)).buffer);
  for (let i = w.length - 2 * NF * (2 * HIDDEN + 1); i < w.length; i++) w[i] = Math.round((r() * 2 - 1) * 300);
  return packNet3(w);
}
const V3_RANDOM = randomOc(0x3c3c);

it('net v3: the kept output vectors, sums and leaf match a full recompute from the engine position at every ply, down and up', () => {
  setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: V3_RANDOM, kind: 'residual' } });
  expect(netVersion()).toBe(3);
  const cov = newCov(), v3 = { nodes: 0, changes: 0, unclamped: 0 };
  const fresh = newNet3Out();
  const checkOut = (snap: ProbeSnapshot, pos: Position, where: string) => {
    nnue3Out(net2CtxOf(pos), fresh);
    if (!snap.out || !same(snap.out, fresh)) expect(snap.out && Array.from(snap.out), `output vectors ${where}`).toEqual(Array.from(fresh));
    const r = nnue3EvalAcc(snap.acc!, snap.out!, snap.turn), full = nnue3EvalPos(pos);
    if (r !== full) expect(r, `net value ${where}`).toBe(full);
    if (Math.abs(r) < RESIDUAL_MAX) v3.unclamped++;
    v3.nodes++;
  };
  const segment = (s: Position, ms: Move[], as: Position[], w: (i: number) => string) => {
    checkSegment(s, ms, as, w, freshV2, true);
    const line = probeLine(s, ms);
    checkOut(line.root, s, w(-1));
    as.forEach((p, i) => {
      const prev = i ? line.down[i - 1] : line.root;
      if (!same(prev.out!, line.down[i].out!)) v3.changes++;
      checkOut(line.down[i], p, w(i));
      checkOut(line.up[i], i ? as[i - 1] : s, `undo of ${w(i)}`);
    });
  };
  const groups = ['pieces', 'powers', 'cards', 'powers+cards'];
  playModes([...MODES.filter(m => groups.includes(m.group)), ...DRAWS], { segment }, cov, 3000);
  process.stdout.write(`net-v3 random-OC coverage ${JSON.stringify({ plies: cov.plies, powerMoves: cov.powerMoves, draws: cov.draws, groups: cov.groups, ...v3 })}\n`);
  expect(cov.plies).toBeGreaterThanOrEqual(3000);
  expect(cov.powerMoves).toBeGreaterThanOrEqual(400);
  expect(cov.draws).toBeGreaterThanOrEqual(300);
  expect(v3.changes).toBeGreaterThanOrEqual(400);
  expect(v3.unclamped / v3.nodes).toBeGreaterThan(0.3);
  for (const group of [...groups, 'draws']) expect(cov.groups[group] ?? 0, group).toBeGreaterThan(0);
}, 600_000);

it('net v3: saveScratch and restoreScratch name the v3 state', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./search.ts', import.meta.url), 'utf8');
  const names = (re: RegExp) => (src.match(re)?.[1] ?? '').split(',').map(x => x.trim()).filter(Boolean).sort();
  const saved = names(/function saveScratch\(\) \{\s*return \{([^}]*)\};/), restored = names(/function restoreScratch\([^)]*\): void \{\s*\(\{([^}]*)\}/);
  expect(restored).toEqual(saved);
  for (const v of ['nn3', 'nnOut', 'fOut', 'outFrames']) expect(saved, v).toContain(v);
});
