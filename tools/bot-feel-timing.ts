/** Run the registered live depth and deadline gate on the M1. */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { botSearchOptions } from '../src/ai/bot-policy';
import { MATE_BOUND, resetSearchState, search, setEvaluator, type SearchOptions, type SearchResult } from '../src/ai/search';
import { RULES, setRules } from '../src/rules/rules';
import { fromFen, startPosition, toFen, toLan } from '../src/rules/setup';
import { digest, sourceId } from '../src/sim/identity';
import { studyHost } from '../src/sim/study-host';
import { TIMING_ROOTS } from '../src/sim/feel-timing-roots';

const BASE = 'ed8276347395156e5ab150956417bc513230a5e3';
const ARMS = ['feel', 'pvs', 'liveBase'] as const;
const TIME_MS = 800;

async function main() {
  const [base, out] = process.argv.slice(2);
  if (!base || !out || process.argv.length !== 4) throw new Error('Usage: bot-feel-timing.ts <base checkout> <new evidence.json>');
  const host = studyHost('m1', 1, 1);
  const git = (args: string[]) => execFileSync('git', ['-C', base, ...args], { encoding: 'utf8' }).trim();
  if (git(['rev-parse', 'HEAD']) !== BASE || git(['status', '--porcelain'])) throw new Error('A clean registered base checkout is required');
  const load = <T>(file: string): Promise<T> => import(pathToFileURL(resolve(base, file)).href);
  const baseSearch = await load<typeof import('../src/ai/search')>('src/ai/search.ts');
  const baseRules = await load<typeof import('../src/rules/rules')>('src/rules/rules.ts');
  const baseSkill = await load<typeof import('../src/ai/skill')>('src/ai/skill.ts');
  const sample = (arm: typeof ARMS[number], pos: ReturnType<typeof fromFen>, seed: number) => {
    const base = arm === 'liveBase';
    const { blunder: _unused, ...legacy } = baseSkill.skillPlan('club', pos.ply, TIME_MS);
    const plan = botSearchOptions('club', seed, { timeMs: TIME_MS, ply: pos.ply });
    const options: SearchOptions = base ? { ...legacy, rng: () => 0.5 } : {
      ...plan, candidates: { ...plan.candidates!, k: arm === 'pvs' ? 1 : 6 },
    };
    const engine = base ? baseSearch : { search, resetSearchState };
    engine.resetSearchState();
    const start = performance.now();
    const result: SearchResult = engine.search(pos, { ...options, workClock: true });
    const elapsed = performance.now() - start;
    const { shortlist } = result;
    return { arm, elapsed, depth: result.depth, score: result.score,
      lan: result.move && toLan(pos, result.move), coreNodes: shortlist?.coreNodes ?? result.nodes,
      rescoreNodes: shortlist?.rescoreNodes ?? 0, safetyNodes: shortlist?.safetyNodes ?? 0,
      reason: shortlist?.reason };
  };
  const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
  const roots: { index: number; fen: string; rules: typeof RULES; history: number[]; evaluator: 'linear' | 'residual';
    digest: string; repeats: Record<typeof ARMS[number], ReturnType<typeof sample>>[] }[] = [];
  const losses: string[] = [], added: number[] = [], overrun: number[] = [], pvsOverrun: number[] = [];
  for (const evaluator of ['linear', 'residual'] as const) {
    setEvaluator(evaluator); baseSearch.setEvaluator(evaluator);
    for (const [index, root] of TIMING_ROOTS.entries()) {
      setRules(root.rules); baseRules.setRules(root.rules);
      const pos = 'army' in root ? startPosition(root.army) : fromFen(root.fen);
      const fen = toFen(pos), history: number[] = [];
      if (index === 0) ARMS.forEach(arm => sample(arm, pos, 0));
      const repeats = Array.from({ length: 5 }, (_, i) => {
        const shifted = ARMS.map((_, j) => ARMS[(j + i + index) % ARMS.length]);
        const row = Object.fromEntries(shifted.map(arm => [arm, sample(arm, pos, index)])) as Record<typeof ARMS[number], ReturnType<typeof sample>>;
        added.push(row.feel.elapsed - row.pvs.elapsed);
        overrun.push(Math.max(0, row.feel.elapsed - TIME_MS));
        pvsOverrun.push(Math.max(0, row.pvs.elapsed - TIME_MS));
        if (row.feel.rescoreNodes + row.feel.safetyNodes > 8192) losses.push(`Extra nodes ${evaluator} ${fen}`);
        if ((row.liveBase.score >= MATE_BOUND && row.feel.score < row.liveBase.score) ||
            (row.pvs.score >= MATE_BOUND && row.feel.score < row.pvs.score)) losses.push(`Lost mate ${evaluator} ${fen}`);
        return row;
      });
      const depth = (arm: typeof ARMS[number], p: number) => percentile(repeats.map(row => row[arm].depth), p);
      if (depth('feel', 0.5) < Math.max(depth('pvs', 0.5), depth('liveBase', 0.5)) ||
          (depth('liveBase', 1) >= 4 && depth('feel', 1) < 4)) losses.push(`Lost depth ${evaluator} ${fen}`);
      roots.push({ index, fen, rules: { ...RULES }, history, evaluator, digest: digest([fen, RULES, history, evaluator]), repeats });
    }
  }
  const latency = { addedP95: percentile(added, 0.95), overrunP99: percentile(overrun, 0.99), pvsOverrunP99: percentile(pvsOverrun, 0.99) };
  const pass = !losses.length && latency.addedP95 <= 40 && latency.overrunP99 <= Math.max(20, latency.pvsOverrunP99 + 5);
  const result = { base: BASE, source: sourceId(), host, timeMs: TIME_MS, samples: roots.length * 5, pass, latency, losses, roots };
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ pass, latency, losses, out }));
  process.exitCode = pass ? 0 : 1;
}
await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
