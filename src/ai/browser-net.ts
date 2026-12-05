import { PRODUCT_EVALUATORS, captureEvalState, setEvalParams, shippedEvalParams } from './eval';
import { isNet2 } from './nnue/net-v2';
import { NET2_B64, NET2_KIND } from './nnue/weights-v2';

/**
 * The residual net of the browser Bot. 2 plays net v2 (src/ai/nnue/weights-v2.ts); 1 returns the
 * browser to net v1 (src/ai/nnue/weights.ts). Only browser paths import this module: the worker
 * (src/ai/worker.ts), the inline fallback (src/game.ts) and the coach (src/ai/what-if-coach.ts). The
 * match server, the plugin runtime and the Node tools stay on net v1.
 */
export const BROWSER_NET: 1 | 2 = 2;

let warned = false;

/**
 * Make the browser net active with the browser evaluator; return the net version in use. On a blob
 * that is not a v2 blob, or on any throw while it loads, it plays the v1 residual net and returns 1.
 * It never throws to the page. `b64` is for tests that pass a damaged blob.
 */
export function useBrowserNet(b64: string = NET2_B64): 1 | 2 {
  if (BROWSER_NET === 2) {
    try {
      if (!isNet2(b64)) throw new Error('browser net: the blob is not a net v2 blob');
      // `setEvalParams`, not `loadNet2` + `setEvaluator`: only `setEvalParams` makes v2 the active net.
      setEvalParams({ ...captureEvalState(), evaluator: PRODUCT_EVALUATORS.browser, net: { b64, kind: NET2_KIND } });
      return 2;
    } catch (error) {
      if (!warned) { warned = true; console.warn('browser net: net v2 did not load; the Bot plays net v1', error); }
    }
  }
  try {
    // The shipped v1 blob makes v1 the active net, also when v2 was active before this call.
    setEvalParams({ ...captureEvalState(), evaluator: PRODUCT_EVALUATORS.browser, net: shippedEvalParams().net });
  } catch (error) {
    // The v1 net is checked when src/ai/nnue/net.ts loads, so this is not expected; keep the page alive.
    console.warn('browser net: net v1 did not load', error);
  }
  return 1;
}
