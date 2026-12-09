/** Run the registered live depth and deadline gate on the M1. */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { botSearchOptions } from '../src/ai/bot-policy';
import { rootResource } from '../src/ai/bot-features';
import { FEEL_PROFILES } from '../src/ai/feel';
import { MATE_BOUND, probeImmediateMate, probeRootScore, resetSearchState, search, setEvaluator, type SearchOptions, type SearchResult } from '../src/ai/search';
import { legalMoves } from '../src/rules/engine';
import { RULES, setRules } from '../src/rules/rules';
import { fromFen, startPosition, toFen, toLan } from '../src/rules/setup';
import { digest, sourceId } from '../src/sim/identity';
import { CHOICE_THRESHOLDS, choiceGroupCount, eligibleChoiceRows, passesChoiceCoverage } from '../src/sim/feel-study-report';
import { studyHost } from '../src/sim/study-host';
import { TIMING_ROOTS } from '../src/sim/feel-timing-roots';

const BASE = 'ed8276347395156e5ab150956417bc513230a5e3';
const ARMS = ['feel', 'pvs', 'liveBase', 'pvsSelf'] as const;
type Arm = typeof ARMS[number];
const CONTROLS = ['pvs', 'liveBase'] as const;
// Both controls found a winning mate on each repeat of these roots in the registered bank.
const MATE_ROOTS = new Set([16, 24, 26, 27, 28, 29, 30, 32, 35]);
// Each arm occupies each slot once and follows each other arm once per four orders.
const ORDERS: Arm[][] = [
  ['feel', 'pvs', 'liveBase', 'pvsSelf'], ['pvs', 'pvsSelf', 'feel', 'liveBase'],
  ['pvsSelf', 'liveBase', 'pvs', 'feel'], ['liveBase', 'feel', 'pvsSelf', 'pvs'],
];
const TIME_MS = 800;
const EVALUATORS = ['linear', 'residual'] as const;
const COVERAGE_SKILLS = ['beginner', 'casual', 'club'] as const;
const source = () => ({ source: sourceId(undefined, { fresh: true }), timingTool: digest(readFileSync(new URL(import.meta.url), 'utf8')) });

function choiceCoverage(out: string) {
  const cells = EVALUATORS.flatMap(evaluator => {
    setEvaluator(evaluator);
    return COVERAGE_SKILLS.map(skill => {
      const depth = FEEL_PROFILES[skill].labDepth;
      const roots = TIMING_ROOTS.map((root, seed) => {
        setRules(root.rules);
        const pos = 'army' in root ? startPosition(root.army) : fromFen(root.fen);
        const fen = toFen(pos), key = digest([fen, RULES, [], evaluator]);
        const oracle = legalMoves(pos).flatMap(move => {
          const resource = rootResource(pos, move);
          return resource ? [{ move, lan: toLan(pos, move), ...resource, pass: move.pass,
            bound: 'exact' as const, score: probeRootScore(pos, move, depth) }] : [];
        }).sort((a, b) => b.score - a.score);
        const safe = eligibleChoiceRows(oracle, skill, pos.ply).filter(row => probeImmediateMate(pos, row.move) === 'safe');
        const oracleGroups = choiceGroupCount(safe);
        if (oracleGroups < 2) return { fen, key, oracleGroups, publishedGroups: 0 };
        resetSearchState();
        const plan = botSearchOptions(skill, seed, { maxDepth: depth, ply: pos.ply });
        const { shortlist } = search(pos, { ...plan, timeMs: undefined });
        const receipt = shortlist!;
        const safeLans = new Set(safe.map(row => row.lan));
        const rows = receipt.rows.map(row => ({ ...row, lan: toLan(pos, row.move) }));
        const publishedGroups = ['principalOnly', 'forcedMate', 'scoreConflict'].includes(receipt.reason) ? 0
          : choiceGroupCount(eligibleChoiceRows(rows, skill, pos.ply).filter(row => safeLans.has(row.lan)));
        return { fen, key, oracleGroups, publishedGroups, reason: receipt.reason };
      });
      const total = roots.filter(root => root.oracleGroups >= 2).length;
      const hits = roots.filter(root => root.publishedGroups >= 2).length;
      return { evaluator, skill, depth, hits, total, threshold: CHOICE_THRESHOLDS[skill], pass: passesChoiceCoverage(skill, { hits, total }), roots };
    });
  });
  const pass = cells.every(cell => cell.pass);
  writeFileSync(out, JSON.stringify({ ...source(), pass, cells }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ pass, cells: cells.map(({ roots: _roots, ...cell }) => cell), out }));
  process.exitCode = pass ? 0 : 1;
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
const stats = (values: number[]) => ({
  p50: percentile(values, 0.5), p95: percentile(values, 0.95), p99: percentile(values, 0.99),
});

function hostLoad() {
  const read = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
  // Take the second one-second CPU sample. Never collect a process list.
  const top = read('top', ['-l', '2', '-s', '1', '-n', '0']);
  return { at: new Date().toISOString(), uptime: read('uptime', []),
    cpu: top.split('\n').filter(line => line.startsWith('CPU usage:')).at(-1)?.trim() };
}

async function main() {
  const [base, out] = process.argv.slice(2);
  if (!base || !out || process.argv.length !== 4) throw new Error('Usage: bot-feel-timing.ts <base checkout or --coverage> <new evidence.json>');
  if (base === '--coverage') { choiceCoverage(out); return; }
  const host = studyHost('m1', 1, 1);
  const git = (args: string[]) => execFileSync('git', ['--no-optional-locks', '-C', base, ...args], { encoding: 'utf8' }).trim();
  if (git(['rev-parse', 'HEAD']) !== BASE || git(['status', '--porcelain'])) throw new Error('A clean registered base checkout is required');
  const load = <T>(file: string): Promise<T> => import(pathToFileURL(resolve(base, file)).href);
  const baseSearch = await load<typeof import('../src/ai/search')>('src/ai/search.ts');
  const baseRules = await load<typeof import('../src/rules/rules')>('src/rules/rules.ts');
  const baseSkill = await load<typeof import('../src/ai/skill')>('src/ai/skill.ts');
  const startLoad = hostLoad();
  function sample(arm: Arm, pos: ReturnType<typeof fromFen>, seed: number) {
    const live = arm === 'liveBase';
    const plan = botSearchOptions('club', seed, { timeMs: TIME_MS, ply: pos.ply });
    const { timeMs, temperature } = baseSkill.skillPlan('club', pos.ply, TIME_MS);
    const options: SearchOptions = live ? {
      timeMs, temperature, rng: () => 0.5, workClock: true,
    } : { ...plan, candidates: { ...plan.candidates!, k: arm === 'feel' ? 6 : 1 }, measureCandidateTime: true, workClock: true };
    const engine = live ? baseSearch : { search, resetSearchState };
    engine.resetSearchState();
    const usage = process.threadCpuUsage();
    const start = performance.now();
    const result: SearchResult = engine.search(pos, options);
    const totalMs = performance.now() - start;
    const cpu = process.threadCpuUsage(usage);
    const { shortlist, verifyMs = 0 } = result;
    // Primary time includes outer search setup and cleanup. The cold tables and chooser belong to verification.
    return { arm, elapsed: totalMs, totalMs, primaryMs: totalMs - verifyMs, verifyMs, cpuMs: (cpu.user + cpu.system) / 1000,
      depth: result.depth, score: result.score, lan: result.move && toLan(pos, result.move),
      principalScore: shortlist?.principalScore, principalLan: shortlist?.principalMove && toLan(pos, shortlist.principalMove),
      coreNodes: shortlist?.coreNodes ?? result.nodes, attempted: shortlist?.attempted ?? 0,
      rescoreNodes: shortlist?.rescoreNodes ?? 0, safetyNodes: shortlist?.safetyNodes ?? 0, reason: shortlist?.reason };
  }
  type Repeat = Record<Arm, ReturnType<typeof sample>>;
  const losses: string[] = [];
  const depthComparisons = { pvs: { loss: 0, tie: 0, gain: 0 }, liveBase: { loss: 0, tie: 0, gain: 0 } };
  const roots = EVALUATORS.flatMap(evaluator => {
    setEvaluator(evaluator); baseSearch.setEvaluator(evaluator);
    return TIMING_ROOTS.map((root, index) => {
      setRules(root.rules); baseRules.setRules(root.rules);
      const pos = 'army' in root ? startPosition(root.army) : fromFen(root.fen);
      const fen = toFen(pos), history: number[] = [], key = digest([fen, RULES, history, evaluator]);
      if (index === 0) ARMS.forEach(arm => sample(arm, pos, 0));
      const orders = Array.from({ length: 5 }, (_, i) => ORDERS[(index + i) % ORDERS.length]);
      const loadBefore = loadavg();
      const repeats = orders.map((order, repeat) => {
        const row = Object.fromEntries(order.map(arm => [arm, sample(arm, pos, index)])) as Repeat;
        if (row.feel.rescoreNodes + row.feel.safetyNodes > 8192) losses.push(`Extra nodes ${evaluator} ${fen} repeat ${repeat}`);
        return row;
      });
      const medians = Object.fromEntries(ARMS.map(arm => {
        const median = (field: 'depth' | 'totalMs' | 'primaryMs' | 'verifyMs') => percentile(repeats.map(row => row[arm][field]), 0.5);
        return [arm, { depth: median('depth'), totalMs: median('totalMs'), primaryMs: median('primaryMs'), verifyMs: median('verifyMs'),
          maxDepth: Math.max(...repeats.map(row => row[arm].depth)) }];
      }));
      for (const arm of CONTROLS) {
        const diff = medians.feel.depth - medians[arm].depth;
        depthComparisons[arm][diff < 0 ? 'loss' : diff > 0 ? 'gain' : 'tie']++;
        if (diff < 0) losses.push(`Lost median depth against ${arm} ${evaluator} ${fen}`);
      }
      if (medians.liveBase.maxDepth >= 4 && medians.feel.maxDepth < 4) losses.push(`Lost depth 4 ${evaluator} ${fen}`);
      if ((index + 1) % 12 === 0) console.log(`${evaluator}: ${index + 1}/${TIMING_ROOTS.length} roots`);
      return { index, fen, rules: { ...RULES }, history, evaluator, digest: key, loadBefore, loadAfter: loadavg(), orders, medians, repeats };
    });
  });
  const mateChecks = roots.flatMap(({ index, evaluator, fen, digest, repeats }) => repeats.flatMap((row, repeat) => {
    const controls = CONTROLS.filter(arm => row[arm].score >= MATE_BOUND);
    if (MATE_ROOTS.has(index) && controls.length !== CONTROLS.length) losses.push(`Missing control mate ${evaluator} ${fen} repeat ${repeat}`);
    if (!controls.length) return [];
    const pass = controls.every(arm => row.feel.score >= row[arm].score);
    if (!pass) losses.push(`Lost mate ${evaluator} ${fen} repeat ${repeat}`);
    return [{ index, evaluator, digest, repeat, controls, feel: row.feel.score, pvs: row.pvs.score, liveBase: row.liveBase.score, pass }];
  }));
  const rows = roots.flatMap(root => root.repeats);
  function difference(arm: Arm, control: Arm) {
    const delta = (field: 'primaryMs' | 'verifyMs' | 'totalMs' | 'cpuMs') => stats(rows.map(row => row[arm][field] - row[control][field]));
    return { primaryMs: delta('primaryMs'), verifyMs: delta('verifyMs'), totalMs: delta('totalMs'), cpuMs: delta('cpuMs') };
  }
  const paired = { feelMinusPvs: difference('feel', 'pvs'), feelMinusLive: difference('feel', 'liveBase'), selfMinusPvs: difference('pvsSelf', 'pvs') };
  const overrunP99 = (arm: Arm) => percentile(rows.map(row => Math.max(0, row[arm].totalMs - TIME_MS)), 0.99);
  const latency = { addedP95: paired.feelMinusPvs.totalMs.p95, overrunP99: overrunP99('feel'), pvsOverrunP99: overrunP99('pvs') };
  const overrunLimit = Math.max(20, latency.pvsOverrunP99 + 5);
  const pass = !losses.length && latency.addedP95 <= 40 && latency.overrunP99 <= overrunLimit;
  const result = { base: BASE, ...source(), host, node: process.version, startLoad, endLoad: hostLoad(), timeMs: TIME_MS,
    samples: rows.length, pass, latency, overrunLimit, paired, depthComparisons, mateChecks, losses, roots };
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ pass, latency, overrunLimit, depthComparisons, winningMateRepeats: mateChecks.length, losses, out }));
  process.exitCode = pass ? 0 : 1;
}
await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
