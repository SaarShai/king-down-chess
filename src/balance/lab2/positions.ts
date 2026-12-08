import { captureEvalState, effectiveEvaluator, setEvalParams, withEvaluatorTrace } from '../../ai/eval';
import { MATE, searchOwned, withPowerHold } from '../../ai/search';
import { Game } from '../../game';
import { ALL_CARDS, KINGS, parseKing } from '../../rules/rules';
import { toFen } from '../../rules/setup';
import { digest } from '../../sim/identity';
import { exactKeys, positive, requireLab, same, whole } from './campaign';
import { evaluatorDigests, evaluatorTables, gameRules, REGISTERED_HOLD } from './contexts';
import { ALWAYS_ON } from './types';
import type { CardName } from '../../rules/rules';
import type { EvaluatorName } from './types';

const EVALUATORS = ['linear', 'residual'] as const;
const POWERS = Object.entries(KINGS).flatMap(([king, ps]) => ps.map(p => king + ':' + p));
type BankStratum = 'powers-only' | 'combined';
export interface BankSearch { depth: number; openingRandomPlies: number; maxPlies: number; nodeBudget?: number }
interface BankEntry {
  id: string;
  fen: string;
  history: string[];
  kings: [string, string];
  hands: [CardName[], CardName[]];
  stratum: BankStratum;
}

export interface PositionReading {
  id: string;
  positionDigest: string;
  stateDigest: string;
  startDigest: string;
  stratum: BankStratum;
  fen: string;
  repetitionKeys: number[];
  history: string[];
  rulesDigest: string;
  holdsDigest: string;
  availableCards: [CardName[], CardName[]];
  search: BankSearch;
  requested: EvaluatorName;
  effective: EvaluatorName;
  requestedDigest: string;
  effectiveDigest: string;
  whiteCp: number;
  move: string;
  nodes: number;
  depth: number;
  incomplete: boolean;
  leafCalls: number;
  fallbackLeaves: number;
}

export function validateBank(value: unknown, search: BankSearch) {
  exactKeys(search, ['depth', 'openingRandomPlies', 'maxPlies', ...('nodeBudget' in search ? ['nodeBudget'] : [])], 'bank search');
  requireLab(positive(search.depth) && search.depth <= 32 && search.openingRandomPlies === 0 && positive(search.maxPlies) &&
    (search.nodeBudget === undefined || positive(search.nodeBudget)), 'Invalid bank search');
  exactKeys(value, ['schema', 'positions'], 'position bank');
  const bank = value as { schema: string; positions: BankEntry[] };
  requireLab(bank.schema === 'king-down/position-bank/1' && Array.isArray(bank.positions) && bank.positions.length > 0, 'Empty or invalid position bank');
  const seen = new Set<string>();
  const states = bank.positions.map(row => {
    exactKeys(row, ['id', 'fen', 'history', 'kings', 'hands', 'stratum'], 'bank position');
    requireLab(typeof row.id === 'string' && row.id.length > 0 && !seen.has(row.id) && typeof row.fen === 'string' &&
      Array.isArray(row.history) && row.history.every(x => typeof x === 'string') &&
      Array.isArray(row.kings) && row.kings.length === 2 && Array.isArray(row.hands) && row.hands.length === 2 &&
      row.hands.every(h => Array.isArray(h) && h.every(c => ALL_CARDS.includes(c))), 'Invalid bank position');
    const combined = row.stratum === 'combined';
    const kings: readonly string[] = combined ? ALWAYS_ON : POWERS;
    requireLab((combined || row.stratum === 'powers-only') && row.hands.every(h => h.length === (combined ? 4 : 0)) &&
      row.kings.every(k => kings.includes(k) || k === 'none') && row.kings.every(k => k === 'none' || !!parseKing(k)), 'Invalid bank stratum');
    seen.add(row.id);
    const game = new Game('RNBQKBNR', gameRules(row.kings, row.hands));
    game.load(game.context.fromFen(row.fen));
    requireLab(game.playLan(row.history) === row.history.length, 'Illegal bank history');
    requireLab(game.status === 'playing' && game.legal.length, 'Terminal bank position');
    const { pos } = game;
    // The current position is the last entry, as in the simulation search.
    const repetitionKeys = [...game.history.map(h => game.context.positionKey(h.pos)), game.context.positionKey(pos)];
    const availableCards = row.hands.map((hand, side) => hand.filter((_, k) => !((pos.used?.[side] ?? 0) >> k & 1))) as BankEntry['hands'];
    const fen = toFen(pos), rulesDigest = digest(game.rules), holdsDigest = digest([REGISTERED_HOLD, REGISTERED_HOLD]);
    const stateDigest = digest({ pos, fen, repetitionKeys, availableCards, rulesDigest, holdsDigest, search });
    const stamp = {
      id: row.id, positionDigest: digest(row), stateDigest, startDigest: digest(row.fen.split(' ')[0]),
      stratum: row.stratum, fen, repetitionKeys, history: row.history, rulesDigest, holdsDigest, availableCards, search,
    };
    return { game, stamp, legal: game.legal.map(m => game.context.toLan(pos, m)) };
  });
  requireLab(new Set(states.map(r => r.stamp.stratum)).size === 2, 'Position bank lacks a required stratum');
  return states;
}

export function producePositionReadings(bank: unknown, search: BankSearch): PositionReading[] {
  const states = validateBank(bank, search), evaluatorHashes = evaluatorDigests(), prior = captureEvalState();
  try {
    return withPowerHold(REGISTERED_HOLD, () => states.flatMap(({ game, stamp, legal }) => EVALUATORS.map(requested => {
      const params = evaluatorTables(requested);
      const { pos } = game;
      setEvalParams(params);
      const effective = effectiveEvaluator(pos, params);
      requireLab(effective === 'linear' || effective === 'residual', 'Invalid effective lab evaluator');
      const { value: result, leafCalls, fallbackLeaves } = withEvaluatorTrace(() => searchOwned({}, game.rules, pos, {
        maxDepth: search.depth, nodeBudget: search.nodeBudget, history: stamp.repetitionKeys, multiPv: 2,
        historyIds: [...game.history.map(h => game.context.repetitionIdentity(h.pos)), game.context.repetitionIdentity(pos)],
      }));
      requireLab(result.move, 'Search found no move on a playing bank position');
      const move = game.context.toLan(pos, result.move);
      requireLab(legal.includes(move), 'Bank search returned an illegal LAN');
      return {
        ...stamp, requested, effective, requestedDigest: evaluatorHashes[requested], effectiveDigest: evaluatorHashes[effective],
        whiteCp: result.score * (pos.turn === 0 ? 1 : -1), move, nodes: result.nodes, depth: result.depth, leafCalls, fallbackLeaves,
        incomplete: !!result.incomplete || result.depth < search.depth && Math.abs(result.score) < MATE - 1000,
      };
    })));
  } finally {
    setEvalParams(prior);
  }
}

export type PositionPair = [PositionReading, PositionReading];

/** Join by the independently frozen state, even when score sequences are identical. */
export function pairPositionReadings(bank: unknown, readings: unknown, search: BankSearch): PositionPair[] {
  const states = validateBank(bank, search), hashes = evaluatorDigests();
  const byId = new Map(states.map(state => [state.stamp.id, state]));
  const pairs = new Map<string, Partial<Record<EvaluatorName, PositionReading>>>();
  requireLab(Array.isArray(readings), 'Invalid position readings');
  for (const line of readings) {
    const reading = line as PositionReading;
    requireLab(reading && byId.has(reading.id), 'Foreign bank position');
    const state = byId.get(reading.id)!;
    exactKeys(reading, [...Object.keys(state.stamp), 'requested', 'effective', 'requestedDigest', 'effectiveDigest', 'whiteCp', 'move',
      'nodes', 'depth', 'incomplete', 'leafCalls', 'fallbackLeaves'], 'position reading');
    requireLab(Object.entries(state.stamp).every(([k, v]) => same(reading[k as keyof PositionReading], v)), 'Foreign position, history or search budget');
    const { requested, effective } = reading;
    requireLab(EVALUATORS.includes(requested) && EVALUATORS.includes(effective) &&
      effective === effectiveEvaluator(state.game.pos, evaluatorTables(requested)) &&
      reading.requestedDigest === hashes[requested] && reading.effectiveDigest === hashes[effective], 'Foreign effective evaluator');
    requireLab(Number.isFinite(reading.whiteCp) && state.legal.includes(reading.move) && whole(reading.nodes) &&
      (search.nodeBudget === undefined || reading.nodes <= search.nodeBudget) && whole(reading.depth) && reading.depth <= search.depth &&
      whole(reading.leafCalls) && whole(reading.fallbackLeaves) && reading.fallbackLeaves <= reading.leafCalls &&
      (requested !== 'linear' || reading.fallbackLeaves === 0) &&
      typeof reading.incomplete === 'boolean' &&
      (reading.incomplete || reading.depth === search.depth || Math.abs(reading.whiteCp) >= MATE - 1000), 'Invalid bank search result');
    const row = pairs.get(reading.id) ?? {};
    requireLab(!row[requested], 'Duplicate bank evaluation');
    row[requested] = reading;
    pairs.set(reading.id, row);
  }
  return states.map(({ stamp }) => {
    const pair = pairs.get(stamp.id);
    requireLab(pair?.linear && pair.residual, 'Missing paired position evaluation', 3);
    return [pair.linear, pair.residual];
  });
}

export function eligiblePair([a, b]: PositionPair): boolean {
  return [a, b].every(r => !r.incomplete && r.effective === r.requested && r.fallbackLeaves === 0 && Math.abs(r.whiteCp) < MATE - 1000);
}
