import { Position } from '../rules/engine';
import { Rules, setRules } from '../rules/rules';
import { useBrowserNet } from './browser-net';
import { setDesignValue } from './eval';
import { SearchOptions, search } from './search';

// The browser residual net: net v2 (src/ai/nnue/weights-v2.ts), with net v1 as the fallback
// (src/ai/browser-net.ts). The worker builds its own module graph, so it must set this itself;
// Engine.think (src/game.ts) and the coach (src/ai/what-if-coach.ts) do the same.
useBrowserNet();

/**
 * Engine keeps this module graph for one game lifetime, including each action of a held turn.
 * A new game or cancellation replaces the worker and its search tables. Rules ride on every
 * request so replacement workers use the same game definition as the board.
 */
const ctx = self as unknown as Worker;
ctx.onmessage = (e: MessageEvent<{ id: number; pos: Position; opts: SearchOptions; rules: Rules }>) => {
  const { id, pos, opts, rules } = e.data;
  setRules(rules);
  setDesignValue(rules.design);
  ctx.postMessage({ id, ...search(pos, opts) });
};
// The module graph has loaded: the engine starts its fallback timer from here (decision 44).
ctx.postMessage({ ready: true });
