import {
  BOSS_STYLES, KING_STYLES, STYLE_BUDGET_CP, STYLE_CP, botPersona, botSearchOptions, botSeed, legalBotMove, matchSearchOptions, type BotSalt,
} from '../ai/bot-policy';
import type { KingName } from '../rules/rules';
import type { BossArchetypeId } from '../gauntlet/types';
import { digest, sourceId } from './identity';
import { Game } from '../game';
import { activeNetB64, captureEvalState, effectiveEvaluator as evaluatorFor, evalBoard, evalBoardCtx, evalParams, netVersion, PRODUCT_EVALUATORS, setDesignValue, setEvalParams, setEvaluator, VALUES } from '../ai/eval';
import { BROWSER_NET, useBrowserNet } from '../ai/browser-net';
import { NET_POWERS } from '../ai/nnue/net';
import { net2CtxOf } from '../ai/nnue/net-v2';
import { HOLD_DEFAULT, MATE, resetSearchState, search, withPowerHold, type SearchOptions } from '../ai/search';
import type { SkillName } from '../ai/skill';
import { FEEL_PROFILES, MATE_BOUND } from '../ai/feel';
import { G, P, TAG_POWER, cardAt, heldCount, powerOf, powerUses, returnable, tracksLast, type Color, type Move, type Position } from '../rules/engine';
import { RULES, USES_RULE, type CardName, type Rules } from '../rules/rules';
import { toFen } from '../rules/setup';

export function spentResource(pos: Position, next: Position, move: Move, rules: Pick<Rules, 'hands' | 'piles'>) {
  if (!move.power || move.pass) return null;
  const side = pos.turn, before = pos.used?.[side] ?? 0, after = next.used?.[side] ?? 0;
  const effect = TAG_POWER[move.power], hand = rules.hands[side];
  if (!hand.length) {
    if (after !== before + 1) throw new Error('Invalid king power spend');
    return { kind: 'power' as const, item: effect, bit: null, effect };
  }
  const delta = after & ~before, bit = 31 - Math.clz32(delta);
  const item = bit < hand.length ? hand[bit] : rules.piles[side][bit - hand.length];
  const expected = move.via === 'mirror' ? 'Mirror' : move.via === 'mirrorb' ? 'MirrorB' : effect;
  if (!delta || (delta & (delta - 1)) || (before & ~after) || item !== expected) throw new Error('Invalid card spend bit');
  return { kind: 'card' as const, item, bit, effect };
}

function withStudyRules<T>(game: Game, run: () => T, surface: StudySurface = 'browser'): T {
  const prior = { ...RULES }, evaluation = captureEvalState();
  try {
    Object.assign(RULES, game.rules);
    setEvalParams();
    if (surface === 'browser') useStudyNet();
    setDesignValue(game.rules.design);
    setEvaluator(PRODUCT_EVALUATORS[surface]);
    return withPowerHold(HOLD_DEFAULT, run);
  } finally {
    Object.assign(RULES, prior);
    setEvalParams(evaluation);
  }
}

/** Make the net of the browser Bot active (src/ai/browser-net.ts). A fallback to another net fails the study. */
function useStudyNet(): void {
  if (useBrowserNet() !== BROWSER_NET) throw new Error('The study could not load the browser net');
}

let netId: { b64: string | null; id: { version: 1 | 2 | 3; weightsDigest: string } } | undefined;
/** The version and the weights digest of the active net, cached by its blob. */
function activeNet() {
  const b64 = activeNetB64();
  if (!netId || netId.b64 !== b64) netId = { b64, id: { version: netVersion(), weightsDigest: digest(captureEvalState().net ?? null) } };
  return netId.id;
}

/** The net of the browser surface, for the registration. The evaluation state is restored. */
function browserNet() {
  const prior = captureEvalState();
  try {
    useStudyNet();
    return activeNet();
  } finally {
    setEvalParams(prior);
  }
}

let owner: object | undefined;
export const CHOOSER = 'feel/v3-perception';
export type StudySurface = keyof typeof PRODUCT_EVALUATORS;
export interface StudyBudget { nodes?: number; thinkMs?: number }
function historyOf(game: Game) {
  return game.history.map(h => game.context.positionKey(h.pos));
}

/** Use the product policy and the specified surface's evaluator and table lifetime. */
export function chooseBot(game: Game, skill: SkillName, limits: StudyBudget,
  salt: BotSalt, surface: StudySurface = 'browser', archetype?: BossArchetypeId,
  king: KingName | null = archetype ? (game.rules.kings?.[game.pos.turn]?.king ?? null) : botPersona(game.rules, game.pos.turn)) {
  const history = historyOf(game);
  const seed = botSeed(skill, game.pos, game.rules, history, game.context.positionKey(game.pos), salt, archetype, king);
  const plan = botSearchOptions(skill, seed, { timeMs: limits.thinkMs, ply: game.pos.ply }, archetype, king);
  const budget = limits.nodes === undefined ? undefined : Math.max(1, Math.floor(limits.nodes * plan.timeMs / 2500));
  const { found, effectiveEvaluator, net } = withStudyRules(game, () => {
    if (surface === 'match' || owner !== game.identity) {
      resetSearchState();
      owner = surface === 'match' ? undefined : game.identity;
    }
    const options: SearchOptions = {
      ...(surface === 'match' ? matchSearchOptions(plan) : plan), history, historyIds: game.history.map(h => game.context.repetitionIdentity(h.pos)), timeMs: budget === undefined ? plan.timeMs : undefined,
      nodeBudget: budget, workClock: surface === 'browser', // the match surface: as `match/search-worker.ts`
    };
    const found = search(game.pos, options), effectiveEvaluator = evaluatorFor(game.pos);
    return { found, effectiveEvaluator, net: effectiveEvaluator === 'linear' ? null : activeNet() };
  }, surface);
  if (budget !== undefined && (found.charged ?? found.nodes) > budget) throw new Error('The search exceeded its node budget');
  const move = legalBotMove(game, found.move);
  if (!move) throw new Error('The Bot did not return a legal move');
  const lan = (m: Move | null | undefined) => m ? game.context.toLan(game.pos, m) : null;
  const receipt = found.shortlist!;
  return {
    move, random: false, score: found.depth > 0 ? found.score : null, seed, salt, archetype, king, ply: game.pos.ply,
    depth: found.depth, nodes: found.nodes, budget, timeMs: budget === undefined ? plan.timeMs : undefined,
    maxDepth: plan.maxDepth, incomplete: found.incomplete ?? false,
    requestedEvaluator: PRODUCT_EVALUATORS[surface], effectiveEvaluator, net,
    principal: lan(receipt.principalMove), proposed: lan(receipt.proposedMove), principalScore: receipt.principalScore,
    coreNodes: receipt.coreNodes, rescoreNodes: receipt.rescoreNodes, safetyNodes: receipt.safetyNodes,
    attempted: receipt.attempted, safety: receipt.safety, reason: receipt.reason, perception: receipt.perception ?? null,
    rows: receipt.rows.map(({ move: m, ...row }) => ({ lan: lan(m), ...row })),
  };
}

const HOLD: Readonly<Partial<Record<CardName, number>>> = HOLD_DEFAULT;
function resourceCp(pos: Position, side: Color) {
  const used = pos.used?.[side] ?? 0, power = powerOf(side), hand = RULES.hands[side];
  let reserve = 0;
  for (let t = 1; t < 16; t++) {
    if (returnable(t) && (pos.lost?.[side * 16 + t] ?? 0) > 0) reserve = Math.max(reserve, VALUES[t]);
  }
  const value = (card: CardName) => card === 'Sacrifice' ? Math.round(Math.max(0, reserve - VALUES[P]) * 0.5)
    : card === 'Salvation' ? Math.round(reserve * 0.5) : HOLD[card] ?? 0;
  let total = (pos.waiting?.[side] ?? 0) * VALUES[G];
  if (!hand.length) {
    const left = powerUses(side) - used;
    return total + (left <= 0 || !power ? 0 : power === 'Sacrifice' ? value(power) : left * value(power));
  }
  let best = 0, doubles = 0;
  const shared = new Set<CardName>();
  for (let k = 0, n = heldCount(side, pos.drawn?.[side]); k < n; k++) {
    if (used >> k & 1) continue;
    const card = cardAt(side, k);
    if (card === 'MirrorB') { doubles++; continue; }
    if (card === 'Mirror') {
      const last = tracksLast() ? pos.last?.[side ^ 1] : undefined;
      if (last) total += value(last);
      continue;
    }
    const cp = value(card);
    if (!shared.has(card)) total += cp;
    if (card === 'Sacrifice' || card === 'Salvation') shared.add(card);
    best = Math.max(best, cp);
  }
  return total + doubles * best;
}

export const GRADER = { formulaVersion: 'turn-minimax-v1', horizonTurns: 2, maxActions: 6, resourceModel: 'side-owned-search-holds' } as const;
type Unknown = 'budget' | 'action-limit' | 'evaluator-change';
export const rareEvents = ['burns', 'avoidableBurns', 'passWastes', 'mateHangs', 'missedMates'] as const;
export function studyRegistration() {
  const net = browserNet();
  return {
    base: 'ed8276347395156e5ab150956417bc513230a5e3', source: sourceId(), chooser: CHOOSER, grader: GRADER,
    profiles: FEEL_PROFILES, styles: BOSS_STYLES, kingStyles: KING_STYLES, styleCp: STYLE_CP, styleBudgetCp: STYLE_BUDGET_CP, evaluators: PRODUCT_EVALUATORS,
    weightsDigest: net.weightsDigest, netVersion: net.version,
    holds: HOLD, shares: [0.5, 0.5], candidateCap: 6, extraNodes: 8192, extraMs: 40,
  };
}

export function gradeDecision(game: Game, played: Move, budget: number, cardMargin = 10) {
  return withStudyRules(game, () => {
    const { pos, context } = game, mover = pos.turn, other = (mover ^ 1) as Color;
    const history = historyOf(game), seen = new Map<string, number>();
    for (const key of [...game.history.map(h => context.repetitionIdentity(h.pos)), context.repetitionIdentity(pos)]) seen.set(key, (seen.get(key) ?? 0) + 1);
    // One grader for the games of both surfaces: residual with the browser net (`withStudyRules`), not
    // net v1. Without `net` the check reads the v1 tables.
    const requested = { evaluator: 'residual', net: captureEvalState().net } as const;
    const effectiveEvaluator = evaluatorFor(pos, requested);
    setEvaluator(effectiveEvaluator);
    const net = effectiveEvaluator === 'residual' ? activeNet() : null;
    const evaluatorDigest = digest({ ...evalParams(), effectiveEvaluator, weightsDigest: net?.weightsDigest ?? null, hold: HOLD, shares: [0.5, 0.5] });
    const playedLan = context.toLan(pos, played);
    const receipts = game.legal.map(move => {
      let nodes = 0, reason: Unknown | null = null;
      function walk(p: Position, turns: number, actions: number, ancestors: readonly string[]): number | null {
        if (nodes >= budget) { reason = 'budget'; return null; }
        nodes++;
        const key = context.repetitionIdentity(p);
        let legal: Move[] = [];
        const end = context.status(p, () => (legal = context.legalMoves(p)));
        if (end === 'checkmate') return p.turn === mover ? -MATE : MATE;
        if (end !== 'playing' || (game.rules.threefold && (seen.get(key) ?? 0) + ancestors.filter(k => k === key).length >= 2)) return 0;
        if (!turns) {
          if (effectiveEvaluator === 'residual' && evaluatorFor(p, requested) !== effectiveEvaluator) { reason = 'evaluator-change'; return null; }
          const row = (side: Color) => {
            const name = powerOf(side), uses = powerUses(side);
            return game.rules.hands[side].length || (uses > 0 && (p.used?.[side] ?? 0) >= uses)
              ? -1 : NET_POWERS.findIndex(c => c === name);
          };
          // A v2 or v3 net reads the hand and the charges of the position, as the leaf of the search does.
          const leaf = netVersion() === 1 ? evalBoard(p.board, p.turn, row(0), row(1)) : evalBoardCtx(p.board, p.turn, net2CtxOf(p));
          const board = leaf * (p.turn === mover ? 1 : -1);
          return board + resourceCp(p, mover) - resourceCp(p, other);
        }
        if (!actions) { reason = 'action-limit'; return null; }
        let score = p.turn === mover ? -Infinity : Infinity;
        for (const reply of legal) {
          const child = context.makeMove(p, reply);
          const cp = walk(child, turns - Number(child.turn !== p.turn), actions - 1, [...ancestors, key]);
          if (cp === null) return null;
          score = p.turn === mover ? Math.max(score, cp) : Math.min(score, cp);
        }
        return score;
      }
      const next = context.makeMove(pos, move);
      let witnessNodes = 0;
      function witness(p: Position, turns: number, actions: number, ancestors: readonly string[]): 'win' | 'loss' | 'safe' | 'unknown' {
        if (witnessNodes++ >= budget) return 'unknown';
        const key = context.repetitionIdentity(p);
        let legal: Move[] = [];
        const end = context.status(p, () => (legal = context.legalMoves(p)));
        if (end === 'checkmate') return p.turn === mover ? 'loss' : 'win';
        if (end !== 'playing' || (game.rules.threefold && (seen.get(key) ?? 0) + ancestors.filter(k => k === key).length >= 2)) return 'safe';
        if (!turns) return 'safe';
        if (!actions) return 'unknown';
        const acting = p.turn === mover, target = acting ? 'win' : 'loss', opposite = acting ? 'loss' : 'win';
        let unknown = false, allLose = true;
        for (const reply of legal) {
          const child = context.makeMove(p, reply);
          const answer = witness(child, turns - Number(child.turn !== p.turn), actions - 1, [...ancestors, key]);
          if (answer === target) return target;
          unknown ||= answer === 'unknown';
          allLose &&= answer === opposite;
        }
        return allLose ? opposite : unknown ? 'unknown' : 'safe';
      }
      const immediate = witness(next, 2 - Number(next.turn !== mover), GRADER.maxActions - 1, []);
      const score = walk(next, GRADER.horizonTurns - Number(next.turn !== mover), GRADER.maxActions - 1, []);
      return {
        lan: context.toLan(pos, move), spend: spentResource(pos, next, move, game.rules), pass: !!move.pass, nodes, reason, immediate, witnessNodes: Math.min(witnessNodes, budget),
        cp: score !== null && Math.abs(score) < MATE_BOUND ? score : null,
        mate: score === MATE ? 'win' as const : score === -MATE ? 'loss' as const : null,
        score,
      };
    });
    const picked = receipts.find(r => r.lan === playedLan);
    if (!picked || new Set(receipts.map(r => r.lan)).size !== receipts.length) throw new Error('Ambiguous or illegal decision');
    const complete = receipts.every(r => r.score !== null);
    const witnessComplete = receipts.every(r => r.immediate !== 'unknown');
    const best = complete ? Math.max(...receipts.map(r => r.score!)) : null;
    const nonspend = Math.max(-Infinity, ...receipts.filter(r => !r.spend).map(r => r.score ?? -Infinity));
    const escape = receipts.some(r => r.immediate === 'safe' || r.immediate === 'win');
    const winningMate = receipts.some(r => r.immediate === 'win');
    const lossCp = best !== null && Math.abs(best) < MATE_BOUND && picked.cp !== null ? best - picked.cp : null;
    const event = (r: typeof picked, key: typeof rareEvents[number]) => {
      if (key === 'mateHangs') return escape && r.immediate === 'loss';
      if (key === 'missedMates') return winningMate && (r.immediate === 'safe' || r.immediate === 'loss');
      if (best === null || r.score === null) return false;
      if (key === 'avoidableBurns') return !!r.spend && nonspend - r.score > cardMargin;
      if (key === 'passWastes') return r.pass && r.score < best;
      return !!r.spend && best - r.score > cardMargin;
    };
    return {
      ...GRADER, stateDigest: digest([pos, game.rules]), historyDigest: digest({ history, lans: game.history.map(h => h.lan) }),
      fen: toFen(pos), requestedEvaluator: 'residual' as const, effectiveEvaluator, evaluatorDigest, net,
      budget, complete: complete && witnessComplete, best, played: playedLan, spend: picked.spend, lossCp,
      forcedMateLoss: witnessComplete && receipts.every(r => r.immediate === 'loss'),
      alternatives: receipts.map(({ score: _score, ...row }) => row),
      rare: Object.fromEntries(rareEvents.map(key => [key, {
        opportunities: Number(key === 'missedMates' ? winningMate : receipts.some(r => event(r, key))),
        events: Number(event(picked, key)),
      }])) as Record<typeof rareEvents[number], { opportunities: number; events: number }>,
    };
  });
}
export type DecisionGrade = ReturnType<typeof gradeDecision>;

/** Replay the recorded LANs after the timed game. Give every root action the same grade budget. */
export function gradeReplay(game: Game, budget: number, escalate: boolean): DecisionGrade[] {
  if (!game.history.length) return [];
  const replay = new Game('RNBQKBNR', game.rules);
  replay.load(game.history[0].pos);
  return game.history.map(({ lan }) => {
    const legal = replay.legal.filter(m => replay.context.toLan(replay.pos, m) === lan);
    if (legal.length !== 1) throw new Error('The recorded decision cannot replay');
    let grade = gradeDecision(replay, legal[0], budget);
    if (escalate) for (const higher of [16384, 65536]) {
      if (!grade.complete && higher > grade.budget) grade = gradeDecision(replay, legal[0], higher);
    }
    replay.play(legal[0]);
    return grade;
  });
}

/** Decide which resource events the initial rules can expose for a side. */
export function resourceOpportunities(rules: Rules, side: Color) {
  const hand = [...rules.hands[side], ...rules.piles[side]], power = rules.kings[side]?.power;
  const uses = power ? USES_RULE[power] : undefined;
  const finite = uses !== undefined && (rules[uses] as number) > 0;
  const tags = hand.length ? hand : finite && power ? [power] : [];
  const pass = tags.some(tag => ['Haste', 'Rage', 'RageB', 'Rally', 'GrowthB', 'Mirror', 'MirrorB'].includes(tag) ||
    (rules.markFree && ['Freeze', 'IceWall', 'Firewall', 'Rescue'].includes(tag)));
  return { spend: hand.length > 0 || finite, pass };
}
