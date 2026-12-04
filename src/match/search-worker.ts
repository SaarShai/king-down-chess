/** One match's Node search state. Enforcement and save replay stay in its stored engine. */
import { parentPort } from 'node:worker_threads';
import { RULES, setRules } from '../rules/rules';
import { toLan } from '../rules/setup';
import { resetSearchState, search } from '../ai/search';
import { PRODUCT_EVALUATORS, setDesignValue, setEvaluator } from '../ai/eval';
import { botPersona, botSearchOptions, botSeed } from '../ai/bot-policy';
import { positionKey } from '../rules/position-key';
import type { RuntimeSearch } from './index';

setEvaluator(PRODUCT_EVALUATORS.match);
/** `askedAt` (epoch ms, `performance.timeOrigin` based) is when the caller asked; the cap includes the time since then. */
function choose(context: RuntimeSearch & { askedAt?: number }): string {
  setRules(context.rules);
  setDesignValue(RULES.design);
  const { level, maxTimeMs, maxDepth } = context.options;
  const { pos, rules, history, legal } = context;
  const king = level ? botPersona(rules, pos.turn) : null;
  const plan = level
    ? botSearchOptions(level, botSeed(level, pos, rules, history, positionKey(pos), undefined, undefined, king), { timeMs: maxTimeMs, maxDepth, ply: pos.ply }, undefined, king)
    : { timeMs: maxTimeMs ?? 250, maxDepth: maxDepth ?? 4 };
  let timeMs = plan.timeMs;
  // A slow worker start cannot take more than half the search budget.
  if (typeof context.askedAt === 'number') timeMs = Math.max(timeMs / 2, timeMs - (performance.timeOrigin + performance.now() - context.askedAt));
  resetSearchState();
  const result = search(pos, { ...plan, timeMs, history });
  // The stored engine can still have a legal turn when current search rules call it a draw.
  if (!result.move) return legal[0];
  const lan = toLan(pos, result.move);
  if (legal.filter(move => move === lan).length !== 1) throw new Error('Search move must match one legal action');
  return lan;
}
parentPort!.on('message', ({ id, op, input }) => {
  try {
    if (op !== 'search' || input?.kind !== 'runtime-search') throw new Error('Unknown search operation');
    parentPort!.postMessage({ id, value: choose(input) });
  } catch (e) { parentPort!.postMessage({ id, error: (e as Error).message }); }
});
