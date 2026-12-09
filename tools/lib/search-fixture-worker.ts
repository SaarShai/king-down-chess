// The cold table, evaluator and rules belong to this one search fixture.
import { parentPort, workerData } from 'node:worker_threads';
import { setRules } from '../../src/rules/rules';
import { fromFen } from '../../src/rules/setup';
import { setEvaluator } from '../../src/ai/eval';
import { resetSearchState, search, type SearchOptions } from '../../src/ai/search';

const { fen, rules, searches } = workerData as {
  fen: string; rules?: Parameters<typeof setRules>[0]; searches: SearchOptions[];
};
setRules(rules);
setEvaluator('residual');
parentPort!.postMessage(searches.map(options => {
  resetSearchState();
  return search(fromFen(fen), options);
}));
