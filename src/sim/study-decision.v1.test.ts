// The Bot study with net v1 as the browser net (`BROWSER_NET = 1` in src/ai/browser-net.ts, the way back
// from the browser net): the browser surface follows the switch. src/sim/study-decision.test.ts holds the other cases.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// A damaged blob sends the real `useBrowserNet` down its own v1 path.
vi.mock('../ai/browser-net', async importOriginal => {
  const real = await importOriginal<typeof import('../ai/browser-net')>();
  return { BROWSER_NET: 1, useBrowserNet: () => real.useBrowserNet('damaged') };
});

import * as ev from '../ai/eval';
import { Game } from '../game';
import { digest } from './identity';
import * as study from './study-decision';

const game = (fen: string) => { const g = new Game('RNBQKBNR'); g.load(g.context.fromFen(fen)); return g; };
const v1 = () => ({ version: 1, weightsDigest: digest(ev.shippedEvalParams().net ?? null) });

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); ev.setEvalParams(); });

it('plays and grades the browser surface with net v1', () => {
  const g = game('4k3/7p/8/8/8/8/P7/4K3 w - - 0 1'), grade = study.gradeDecision(g, g.legal[0], 2000);
  expect(grade).toMatchObject({ complete: true, effectiveEvaluator: 'residual', net: v1() });
  expect(study.chooseBot(game('4k3/7p/8/8/8/8/P7/4K3 w - - 0 1'), 'club', { nodes: 2000 }, 'fixture').net).toEqual(v1());
  expect(study.studyRegistration()).toMatchObject({ weightsDigest: v1().weightsDigest, netVersion: 1 });
  expect(ev.netVersion()).toBe(1);
});

it('keeps the linear fallback of net v1 on a Catapult board', () => {
  const g = game('4k3/7p/8/8/8/8/P7/1C2K3 w - - 0 1'), grade = study.gradeDecision(g, g.legal[0], 2000);
  expect(grade).toMatchObject({ complete: true, requestedEvaluator: 'residual', effectiveEvaluator: 'linear', net: null });
});
