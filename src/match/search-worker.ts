/** One match's Node search state. Enforcement and save replay stay in its stored engine. */
import { parentPort } from 'node:worker_threads';
import { RULES, setRules } from '../rules/rules';
import { fromFen, toLan } from '../rules/setup';
import { resetSearchState, search } from '../ai/search';
import { PRODUCT_EVALUATORS, setDesignValue, setEvaluator } from '../ai/eval';
import { botPersona, botSearchOptions, botSeed, matchSearchOptions } from '../ai/bot-policy';
import { positionKey, repetitionIdentity } from '../rules/position-key';
import type { RuntimeSearch } from './index';

setEvaluator(PRODUCT_EVALUATORS.match);
/** `askedAt` (epoch ms, `performance.timeOrigin` based) is when the caller asked; the cap includes the time since then. */
function choose(context: RuntimeSearch & { askedAt?: number; historyFens?: string[] }): string {
  setRules(context.rules);
  setDesignValue(RULES.design);
  if (context.historyFens && context.historyFens.length !== context.history.length) throw new Error('Mismatched search history');
  const historyIds = context.historyIds ?? context.historyFens?.map((fen, i) => {
    const pos = fromFen(fen);
    // An archived FEN omits the action count (`p<N>`) during and after a held turn.
    pos.ply = context.pos.ply - context.history.length + i;
    return repetitionIdentity(pos);
  });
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
  // No card takes and no King prior here: the gates measured them with the browser evaluators, and a match plays `linear`.
  const result = search(pos, { ...matchSearchOptions(plan), timeMs, history, historyIds });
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
