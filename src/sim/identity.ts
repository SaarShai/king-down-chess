import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RULES, type Rules } from '../rules/rules';
import { resolvedPatch } from './rule-base';
import { adjudication, cutoffThresholds, endProfileOf, usePairs, type RunSpec } from './spec';

const ENTRY_POINTS = [
  'tools/balance-lab-2.ts', 'tools/bot-feel-lab.ts', 'tools/gauntlet-balance.ts',
  'tools/kaggle-tournament.mjs', 'tools/verify-daily-puzzles.mjs',
];
const EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.json']);
const PRIVATE_NAME = /^(?:\.|.*(?:credential|secret|cookie|password|token|api[-_]?key|private[-_]?key|access[-_]?key)s?(?:[._-]|$))/i;

const sourceIds = new Map<string, string>();

/** Frame the relative name and bytes of each input in the registered source domain. */
export function sourceId(root = fileURLToPath(new URL('../../', import.meta.url)), { fresh = false } = {}): string {
  const checkout = realpathSync(root);
  const cached = sourceIds.get(checkout);
  if (cached && !fresh) return cached;
  const files = ENTRY_POINTS.filter(name => lstatSync(join(checkout, name), { throwIfNoEntry: false }));
  function walk(dir: string): void {
    if (!lstatSync(join(checkout, dir)).isDirectory()) throw new Error('Invalid source directory ' + dir);
    for (const entry of readdirSync(join(checkout, dir), { withFileTypes: true })) {
      if (entry.name === 'node_modules' || PRIVATE_NAME.test(entry.name)) continue;
      const name = dir + '/' + entry.name;
      if (entry.isDirectory()) walk(name);
      else if (EXTENSIONS.has(extname(name))) files.push(name);
    }
  }
  walk('src');
  const hash = createHash('sha256').update('kd-source-v1\0');
  for (const name of files.map(name => Buffer.from(name)).sort(Buffer.compare)) {
    const path = join(checkout, name.toString());
    if (!lstatSync(path).isFile()) throw new Error('Invalid source file ' + path);
    const bytes = readFileSync(path);
    hash.update(name.length + ':').update(name).update(bytes.length + ':').update(bytes);
  }
  const id = 'kd-source-v1:' + hash.digest('hex');
  sourceIds.set(checkout, id);
  return id;
}

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);
}

export const digest = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');

function pinnedEval(path?: string): string | null {
  return path ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
}

/** A longer run or a retry reuses the same experiment. Context pins the registered arm and analysis. */
export function specKey(spec: RunSpec, context: object = {}): string {
  const adj = adjudication(spec);
  const profile = endProfileOf(spec);
  // The original v2 tuple encodes natural as a null adjudication. Add the exceptional profile explicitly.
  const end = profile === 'throughput' && !adj ? { endProfile: profile } : {};
  const continuation = spec.continuationKey ? { continuationKey: spec.continuationKey, observe: cutoffThresholds(spec) } : {};
  const rules: Partial<Rules> = { ...DEFAULT_RULES, ...resolvedPatch(spec.rules, spec.ruleBase) };
  if (rules.beastChainMax === 0) delete rules.beastChainMax;
  return digest({
    version: 2, context: { ...context, ...end, ...continuation }, seed: spec.seed, ai: spec.ai,
    backRanks: spec.backRanks ?? null, asymmetric: spec.asymmetric ?? null, commonSeeds: !!spec.commonSeeds,
    rules, baseRules: spec.baseRules ?? null,
    values: spec.values ?? null, baseValues: spec.baseValues ?? null,
    evalParams: [pinnedEval(spec.evalParams?.white), pinnedEval(spec.evalParams?.black)],
    holds: [0, 1].map(side => ({ ...spec.powerHold, ...spec.powerHoldSides?.[side] })),
    multiPv: !!spec.multiPv, openingRandomPlies: spec.openingRandomPlies ?? 0,
    maxPlies: spec.maxPlies ?? 300, pairs: usePairs(spec), adjudicate: adj,
  });
}
