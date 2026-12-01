import { digest } from './identity';
import type { Game } from '../game';
import { captureEvalState, effectiveEvaluator as evaluatorFor, evalBoard, evalParams, PRODUCT_EVALUATORS, setDesignValue, setEvalParams, setEvaluator, shippedEvalParams, VALUES } from '../ai/eval';
import { NET_POWERS } from '../ai/nnue/net';
import { HOLD_DEFAULT, MATE, resetSearchState, search, withPowerHold, type SearchOptions } from '../ai/search';
import { skillPlan, type SkillName } from '../ai/skill';
import { MATE_BOUND } from '../ai/feel';
import { G, P, TAG_POWER, cardAt, heldCount, powerOf, powerUses, returnable, tracksLast, type Color, type Move, type Position } from '../rules/engine';
import { RULES, type CardName, type Rules } from '../rules/rules';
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

function withStudyRules<T>(game: Game, run: () => T): T {
  const prior = { ...RULES }, evaluation = captureEvalState();
  try {
    Object.assign(RULES, game.rules);
    setEvalParams();
    setDesignValue(game.rules.design);
    setEvaluator(PRODUCT_EVALUATORS.browser);
    return withPowerHold(HOLD_DEFAULT, run);
  } finally {
    Object.assign(RULES, prior);
    setEvalParams(evaluation);
  }
}

let owner: object | undefined;
export const CHOOSER = 'shipped';
function historyOf(game: Game) {
  return game.history.map(h => game.context.positionKey(h.pos));
}

/** The web Bot's search, then its legal-move roll. Replace its time cap with registered nodes. */
export function chooseBot(game: Game, skill: SkillName, nodes: number, rng: () => number) {
  const { blunder, timeMs, ...plan } = skillPlan(skill, game.pos.ply);
  const budget = Math.max(1, Math.floor(nodes * timeMs / 2500));
  const history = historyOf(game);
  const { found, effectiveEvaluator } = withStudyRules(game, () => {
    if (owner !== game.identity) {
      resetSearchState();
      owner = game.identity;
    }
    const options: SearchOptions = { ...plan, history, nodeBudget: budget, rng };
    return { found: search(game.pos, options), effectiveEvaluator: evaluatorFor(game.pos) };
  });
  if (found.nodes > budget) throw new Error('The search exceeded its node budget');
  const random = rng() < blunder;
  const lan = found.move && game.context.toLan(game.pos, found.move);
  const move = random ? game.legal[Math.floor(rng() * game.legal.length)]
    : game.legal.find(m => game.context.toLan(game.pos, m) === lan);
  if (!move) throw new Error('The Bot did not return a legal move');
  return { move, random, score: found.depth > 0 && !random ? found.score : null,
    depth: found.depth, nodes: found.nodes, budget, incomplete: found.incomplete ?? false,
    effectiveEvaluator };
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
    if (card !== 'Salvation') best = Math.max(best, cp);
  }
  return total + doubles * best;
}

const weightsDigest = digest(shippedEvalParams().net ?? null);

export const GRADER = { formulaVersion: 'turn-minimax-v1', horizonTurns: 2, maxActions: 6, resourceModel: 'side-owned-search-holds' } as const;
type Unknown = 'budget' | 'action-limit' | 'evaluator-change';
export const rareEvents = ['burns', 'passWastes', 'mateHangs'] as const;

export function gradeDecision(game: Game, played: Move, budget: number, cardMargin = 10) {
  return withStudyRules(game, () => {
    const { pos, context } = game, mover = pos.turn, other = (mover ^ 1) as Color;
    const history = historyOf(game), seen = new Map<number, number>();
    for (const key of [...history, context.positionKey(pos)]) seen.set(key, (seen.get(key) ?? 0) + 1);
    const requested = { evaluator: 'residual' } as const;
    const effectiveEvaluator = evaluatorFor(pos, requested);
    setEvaluator(effectiveEvaluator);
    const evaluatorDigest = digest({ ...evalParams(), effectiveEvaluator, weightsDigest: effectiveEvaluator === 'residual' ? weightsDigest : null, hold: HOLD, shares: [0.5, 0.5] });
    const playedLan = context.toLan(pos, played);
    const receipts = game.legal.map(move => {
      let nodes = 0, reason: Unknown | null = null;
      function walk(p: Position, turns: number, actions: number, ancestors: readonly number[]): number | null {
        if (nodes >= budget) { reason = 'budget'; return null; }
        nodes++;
        const key = context.positionKey(p);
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
          const board = evalBoard(p.board, p.turn, row(0), row(1)) * (p.turn === mover ? 1 : -1);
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
      const score = walk(next, GRADER.horizonTurns - Number(next.turn !== mover), GRADER.maxActions - 1, []);
      return {
        lan: context.toLan(pos, move), spend: spentResource(pos, next, move, game.rules), pass: !!move.pass, nodes, reason,
        cp: score !== null && Math.abs(score) < MATE_BOUND ? score : null,
        mate: score === MATE ? 'win' as const : score === -MATE ? 'loss' as const : null,
        score,
      };
    });
    const picked = receipts.find(r => r.lan === playedLan);
    if (!picked || new Set(receipts.map(r => r.lan)).size !== receipts.length) throw new Error('Ambiguous or illegal decision');
    const complete = receipts.every(r => r.score !== null);
    const best = complete ? Math.max(...receipts.map(r => r.score!)) : null;
    const lossCp = best !== null && Math.abs(best) < MATE_BOUND && picked.cp !== null ? best - picked.cp : null;
    const event = (r: typeof picked, key: typeof rareEvents[number]) => {
      if (best === null || r.score === null) return false;
      if (key === 'mateHangs') return (best === MATE && r.score !== MATE) || (r.score === -MATE && best !== -MATE);
      if (key === 'passWastes') return r.pass && r.score < best;
      return !!r.spend && best - r.score > cardMargin;
    };
    return {
      ...GRADER, stateDigest: digest([pos, game.rules]), historyDigest: digest({ history, lans: game.history.map(h => h.lan) }),
      fen: toFen(pos), requestedEvaluator: 'residual' as const, effectiveEvaluator, evaluatorDigest,
      budget, complete, played: playedLan, lossCp,
      alternatives: receipts.map(({ score: _score, ...row }) => row),
      rare: Object.fromEntries(rareEvents.map(key => [key, {
        opportunities: complete ? Number(receipts.some(r => event(r, key))) : 0,
        events: Number(event(picked, key)),
      }])) as Record<typeof rareEvents[number], { opportunities: number; events: number }>,
    };
  });
}
export type DecisionGrade = ReturnType<typeof gradeDecision>;
