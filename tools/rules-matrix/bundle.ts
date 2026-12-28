/**
 * Load one engine checkout as one isolated bundle (in memory).
 *
 * esbuild builds the names of `API_EXPORTS` from `<checkout>/src` with `write: false`, and the result
 * runs in a new module scope. Each bundle owns its own `RULES`, search tables and evaluator state, so
 * a planted fault never touches the clean engine and never touches a file on disk. Nothing is cached.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { API_EXPORTS, type Api, type EngineIdentity, type SourceMutation } from './types';

/** The worktree that holds this tool. */
export const W = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const ENTRY = Object.entries(API_EXPORTS).map(([file, names]) => `export { ${names.join(', ')} } from './${file}';`).join('\n');

function git(root: string, args: string[]): string {
  const r = spawnSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8', timeout: 20_000 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${root}: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout.trim();
}

/** The number of times `text` occurs in `source`. */
export const countOf = (source: string, text: string): number => source.split(text).length - 1;

/**
 * Build and evaluate one bundle. A mutation must match its text exactly once in its
 * file, and its file must be in the bundle; else this throws.
 */
async function buildApi(root: string, mutations: readonly SourceMutation[], inputs?: Map<string, string>): Promise<Api> {
  // The checkout's own esbuild: a mutant bundle builds with the same compiler as the clean one.
  const require = createRequire(join(root, 'package.json'));
  const { build } = require('esbuild') as typeof import('esbuild');
  const byFile = new Map<string, SourceMutation[]>();
  for (const m of mutations) {
    const path = realpathSync(join(root, m.file));
    byFile.set(path, [...(byFile.get(path) ?? []), m]);
  }
  const applied = new Set<SourceMutation>();
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: root, loader: 'ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', target: 'node20', logLevel: 'silent',
    tsconfigRaw: {}, loader: { '.svg': 'text', '.css': 'empty' },
    define: { 'import.meta.env': 'undefined' },
    plugins: [{
      name: 'engine-source',
      setup(b) {
        b.onLoad({ filter: /\.(?:[cm]?ts|[cm]?js)$/ }, args => {
          if (args.path.includes('/node_modules/')) return undefined;
          let source = readFileSync(args.path, 'utf8');
          for (const m of byFile.get(args.path) ?? []) {
            const n = countOf(source, m.from);
            if (n !== 1) throw new Error(`Mutation text must match once in ${m.file}; it matches ${n} times`);
            source = source.replace(m.from, () => m.to);
            applied.add(m);
          }
          inputs?.set(relative(root, args.path), source);
          // Each module keeps its own file URL, so relative URL arithmetic stays correct.
          if (source.includes('import.meta.url')) source = source.split('import.meta.url').join(JSON.stringify(pathToFileURL(args.path).href));
          return { contents: source, loader: /\.[cm]?ts$/.test(args.path) ? 'ts' : 'js' };
        });
      },
    }],
  });
  const missing = mutations.filter(m => !applied.has(m));
  if (missing.length) throw new Error(`Mutation target not in the bundle: ${missing.map(m => m.file).join(', ')}`);
  // src/sim/spec.ts reads KING_DOWN_RESULTS_DIR at import time; the bundle writes nothing there.
  const previous = process.env.KING_DOWN_RESULTS_DIR;
  process.env.KING_DOWN_RESULTS_DIR = join(tmpdir(), 'kd-rules-matrix-bundle');
  try {
    const module = { exports: {} as Api };
    new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
    return module.exports;
  } finally {
    if (previous === undefined) delete process.env.KING_DOWN_RESULTS_DIR;
    else process.env.KING_DOWN_RESULTS_DIR = previous;
  }
}

/** Extra isolated engines for comparisons that need neither a source digest nor a Git snapshot. */
export async function loadEngineApi(mutations: readonly SourceMutation[] = []): Promise<Api> {
  return buildApi(realpathSync(W), mutations);
}

/** Load an isolated engine and record its source and checkout identity. */
export async function loadEngine(checkout: string = W, options: { mutations?: readonly SourceMutation[] } = {}): Promise<{ api: Api; identity: EngineIdentity }> {
  const root = realpathSync(checkout);
  const inputs = new Map<string, string>();
  const api = await buildApi(root, options.mutations ?? [], inputs);
  const hash = createHash('sha256');
  for (const path of [...inputs.keys()].sort()) hash.update(`${path}\0${inputs.get(path)}\0`);
  const identity: EngineIdentity = {
    commit: git(root, ['rev-parse', '--verify', 'HEAD']),
    dirty: git(root, ['status', '--porcelain', '--untracked-files=normal']) !== '',
    sourceDigest: hash.digest('hex'),
    inputs: inputs.size,
    mutated: (options.mutations ?? []).map(m => m.file),
  };
  return { api, identity };
}
