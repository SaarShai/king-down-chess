import { PRODUCT_EVALUATORS, captureEvalState, setEvalParams, shippedEvalParams } from './eval';
import type { NetKind } from './nnue/net';
import { hasNet3Magic } from './nnue/net-v3';
import { NET3_B64, NET3_KIND } from './nnue/weights-v3';

/**
 * The residual net of the browser Bot. 3 plays net v3 (src/ai/nnue/weights-v3.ts: the v2 rows plus
 * output weights that read the cards of each hand); 1 returns the browser to net v1
 * (src/ai/nnue/weights.ts). A v3 blob holds its own v2 rows, so the browser needs no v2 weights file.
 * Browser paths import this module: the worker (src/ai/worker.ts), the inline fallback (src/game.ts)
 * and the coach (src/ai/what-if-coach.ts). So does the browser surface of the Bot study
 * (src/sim/study-decision.ts). The match server, the plugin runtime and the other Node tools stay on
 * net v1.
 */
export const BROWSER_NET: 1 | 3 = 3;

let warned = false;

/**
 * Make the browser net active with the browser evaluator; return the net version in use. On a blob
 * that is not a v3 blob, or on any throw while it loads, it plays the v1 residual net and returns 1.
 * It never throws to the page. `b64` is for tests that pass a damaged blob.
 */
export function useBrowserNet(b64: string = NET3_B64): 1 | 3 {
  if (BROWSER_NET === 3) {
    try {
      if (!hasNet3Magic(b64)) throw new Error('browser net: the blob is not a net v3 blob');
      // `setEvalParams` makes v3 the active net; the header of the blob selects the version.
      setEvalParams({ ...captureEvalState(), evaluator: PRODUCT_EVALUATORS.browser, net: { b64, kind: NET3_KIND } });
      return 3;
    } catch (error) {
      if (!warned) { warned = true; console.warn('browser net: net v3 did not load; the Bot plays net v1', error); }
    }
  }
  try {
    // The shipped v1 blob makes v1 the active net, also when v3 was active before this call.
    setEvalParams({ ...captureEvalState(), evaluator: PRODUCT_EVALUATORS.browser, net: shippedEvalParams().net });
  } catch (error) {
    // The v1 net is checked when src/ai/nnue/net.ts loads, so this is not expected; keep the page alive.
    console.warn('browser net: net v1 did not load', error);
  }
  return 1;
}

/** The blob and kind of the browser net, for a digest. It is the blob `useBrowserNet` loads, not a second copy. */
export const browserNetBlob = (): { b64: string; kind: NetKind } =>
  BROWSER_NET === 3 ? { b64: NET3_B64, kind: NET3_KIND } : shippedEvalParams().net!;
