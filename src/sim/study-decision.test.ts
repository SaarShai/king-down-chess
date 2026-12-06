// The browser surface of the Bot study plays the net of the browser Bot (src/ai/browser-net.ts); the
// match surface does not load it, and each call leaves the evaluation state as it found it.
// src/sim/study-decision.v1.test.ts holds the cases with net v1 as the browser net.
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

// The real src/ai/browser-net.ts with one switch. `mode.fails` makes the load of the browser net fall
// back to net v1: a damaged blob sends the real `useBrowserNet` down its own v1 path.
const mode = vi.hoisted(() => ({ fails: false }));
vi.mock('../ai/browser-net', async importOriginal => {
  const real = await importOriginal<typeof import('../ai/browser-net')>();
  return { BROWSER_NET: real.BROWSER_NET, browserNetBlob: real.browserNetBlob, useBrowserNet: (b64?: string) => real.useBrowserNet(mode.fails ? 'damaged' : b64) };
});

import * as ev from '../ai/eval';
import * as net from '../ai/browser-net';
import { NET2_CARDS } from '../ai/nnue/net-v2';
import { Game } from '../game';
import { digest } from './identity';
import * as study from './study-decision';

const FEN = '4k3/7p/8/8/8/8/P7/4K3 w - - 0 1';
const game = (fen = FEN) => { const g = new Game('RNBQKBNR'); g.load(g.context.fromFen(fen)); return g; };
const state = () => [ev.netVersion(), ev.activeNetB64(), ev.evaluatorName()];
const fails = () => { mode.fails = true; vi.spyOn(console, 'warn').mockImplementation(() => {}); };

afterEach(() => { mode.fails = false; vi.restoreAllMocks(); ev.setEvalParams(); });

// First in the file: no test has changed the state yet.
it('loading the module does not change the active net', () => {
  expect(state()).toEqual([1, ev.shippedEvalParams().net?.b64 ?? null, 'linear']);
});

it('evaluates the browser surface with the browser net, not net v1', () => {
  const pos = game().pos;
  // The position must tell the two nets apart.
  ev.setEvalParams({ ...ev.shippedEvalParams(), evaluator: 'residual' });
  const v1Leaf = ev.evalBoard(pos.board, pos.turn), v1Digest = digest(ev.captureEvalState().net);
  expect(net.useBrowserNet()).toBe(net.BROWSER_NET);
  expect(ev.netVersion()).toBe(net.BROWSER_NET);
  const browserDigest = digest(ev.captureEvalState().net);
  expect(ev.evalBoard(pos.board, pos.turn)).not.toBe(v1Leaf);
  expect(browserDigest).not.toBe(v1Digest);
  ev.setEvalParams();

  const g = game(), grade = study.gradeDecision(g, g.legal[0], 2000);
  const choice = study.chooseBot(game(), 'club', { nodes: 2000 }, 'fixture');
  expect(grade.complete).toBe(true);
  for (const used of [grade.net, choice.net]) expect(used).toEqual({ version: net.BROWSER_NET, weightsDigest: browserDigest });
  expect(study.studyRegistration()).toMatchObject({ weightsDigest: browserDigest, netVersion: net.BROWSER_NET });
  // `browserNetBlob` names the blob that `useBrowserNet` loads; the grader that plays it is turn-minimax-v2.
  expect(digest(net.browserNetBlob())).toBe(browserDigest);
  expect(study.GRADER.formulaVersion).toBe('turn-minimax-v2');
});

it('keeps the match surface off the browser net', () => {
  const pick = ({ move: _m, seed: _s, ...rest }: { move: unknown; seed: unknown }) => rest;
  const a = study.chooseBot(game(), 'club', { nodes: 2000 }, 'fixture', 'match');
  // The match surface plays on, with the same choice, while the load of the browser net fails.
  fails();
  expect(() => study.chooseBot(game(), 'club', { nodes: 500 }, 'fixture')).toThrow('could not load the browser net');
  const b = study.chooseBot(game(), 'club', { nodes: 2000 }, 'fixture', 'match');
  expect(a).toMatchObject({ requestedEvaluator: 'linear', effectiveEvaluator: 'linear', net: null });
  expect(pick(b)).toEqual(pick(a));
});

it('restores the evaluation state on each surface and from each prior net', () => {
  for (const before of [() => ev.setEvalParams(), () => net.useBrowserNet()]) {
    before();
    const prior = state();
    study.chooseBot(game(), 'club', { nodes: 500 }, 'fixture');
    expect(state()).toEqual(prior);
    study.chooseBot(game(), 'club', { nodes: 500 }, 'fixture', 'match');
    expect(state()).toEqual(prior);
    const g = game();
    study.gradeDecision(g, g.legal[0], 500);
    expect(state()).toEqual(prior);
    study.studyRegistration();
    expect(state()).toEqual(prior);
  }
});

it('fails, and restores the state, when the browser net falls back to net v1', () => {
  const prior = state(), g = game();
  fails();
  expect(() => study.chooseBot(game(), 'club', { nodes: 500 }, 'fixture')).toThrow('could not load the browser net');
  expect(() => study.gradeDecision(g, g.legal[0], 500)).toThrow('could not load the browser net');
  expect(() => study.studyRegistration()).toThrow('could not load the browser net');
  expect(state()).toEqual(prior);
});

it('gives the grade leaf the hand and the charges of the position', () => {
  const pos = game().pos;
  const ctx = (card?: string) => ({
    cards: [Uint8Array.from(NET2_CARDS, name => Number(name === card)), new Uint8Array(NET2_CARDS.length)] as [Uint8Array, Uint8Array],
    charges: [card ? 1 : 0, 0] as [number, number], power: [-1, -1] as [number, number],
  });
  expect(net.useBrowserNet()).toBe(net.BROWSER_NET);
  ev.setEvaluator('residual');
  expect(ev.evalBoardCtx(pos.board, pos.turn, ctx())).toBe(ev.evalBoard(pos.board, pos.turn));
  expect(ev.evalBoardCtx(pos.board, pos.turn, ctx('Strike'))).not.toBe(ev.evalBoard(pos.board, pos.turn));
  // Net v1 has no card row: the context changes nothing there.
  ev.setEvalParams({ ...ev.shippedEvalParams(), evaluator: 'residual' });
  expect(ev.evalBoardCtx(pos.board, pos.turn, ctx('Strike'))).toBe(ev.evalBoard(pos.board, pos.turn));
  expect(readFileSync('src/sim/study-decision.ts', 'utf8')).toMatch(/evalBoardCtx\(p\.board, p\.turn, net2CtxOf\(p\)\)/);
});
