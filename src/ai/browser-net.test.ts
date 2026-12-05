import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BROWSER_NET, useBrowserNet } from './browser-net';
import { activeNetB64, evaluatorName, netVersion, setEvalParams, shippedEvalParams } from './eval';
import { NET2_SOURCE_MAX, isNet2, loadNet2, net2Source } from './nnue/net-v2';
import { NET2_B64, NET2_KIND } from './nnue/weights-v2';

const root = resolve(import.meta.dirname, '../..');
const WEIGHTS_V2 = 'src/ai/nnue/weights-v2.ts';
const v1Blob = (): string => shippedEvalParams().net!.b64;

// Each test leaves the shipped state behind: net v1, the linear evaluator.
afterEach(() => setEvalParams());

describe('the net v2 weights file', () => {
  it('holds the trained blob of the release candidate', () => {
    expect(createHash('sha256').update(NET2_B64).digest('hex')).toBe('4f6e85ff5cc4e688087fb4b2d358d1f3734cc9edbf4d86c858533e23e95db5b6');
    expect(isNet2(NET2_B64)).toBe(true);
    expect(NET2_KIND).toBe('residual');
    expect(() => loadNet2(NET2_B64, NET2_KIND)).not.toThrow();
  });

  it('stays under the source cap and is the exporter text', () => {
    const text = readFileSync(resolve(root, WEIGHTS_V2), 'utf8');
    expect(statSync(resolve(root, WEIGHTS_V2)).size).toBeLessThanOrEqual(NET2_SOURCE_MAX);
    const note = /^\/\*\* Net v2 weights \(docs\/specs\/nnue-v2\/spec\.md\)\. (.*) \*\/\n/.exec(text)?.[1];
    expect(note).toBeDefined();
    expect(net2Source(NET2_B64, 'residual', note!)).toBe(text);
  });
});

describe('useBrowserNet', () => {
  it('selects net v2 with the browser evaluator', () => {
    expect(BROWSER_NET).toBe(2);
    expect(useBrowserNet()).toBe(2);
    expect(netVersion()).toBe(2);
    expect(evaluatorName()).toBe('residual');
    expect(activeNetB64()).toBe(NET2_B64);
  });

  // A bad header keeps the v2 length and magic, so it passes `isNet2` and fails in `loadNet2`;
  // a wrong length fails `isNet2`. Each runs once from the shipped state and once with v2 active.
  const badHeader = NET2_B64.slice(0, 8) + (NET2_B64[8] === 'A' ? 'B' : 'A') + NET2_B64.slice(9);
  const damaged: [string, string][] = [['a bad header', badHeader], ['a wrong length', NET2_B64.slice(0, -4)]];
  it.each(damaged)('falls back to the v1 residual net on %s', (_, blob) => {
    expect(isNet2(blob)).toBe(blob === badHeader);
    for (const before of [() => setEvalParams(), () => useBrowserNet()]) {
      before();
      let version: 1 | 2 | undefined;
      expect(() => { version = useBrowserNet(blob); }).not.toThrow();
      expect(version).toBe(1);
      expect(netVersion()).toBe(1);
      expect(evaluatorName()).toBe('residual');
      expect(activeNetB64()).toBe(v1Blob());
    }
  });

  it('leaves a bare setEvalParams() on net v1', () => {
    useBrowserNet();
    setEvalParams();
    expect(netVersion()).toBe(1);
    expect(activeNetB64()).toBe(v1Blob());
  });
});

/** The relative static and dynamic imports of one source file, as project paths. */
function importsOf(file: string): string[] {
  const text = readFileSync(resolve(root, file), 'utf8');
  // Type-only imports and re-exports leave no code in a bundle, so the walk skips them.
  const statics = [...text.matchAll(/\b(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/g)].filter(m => !m[1]).map(m => m[2]);
  const dynamics = [...text.matchAll(/\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(m => m[1]);
  const specs = [...statics, ...dynamics];
  return specs.flatMap(spec => {
    const base = resolve(dirname(resolve(root, file)), spec).replace(/\.(?:[cm]?js|ts)$/, '');
    const hit = [`${base}.ts`, `${base}.mjs`, `${base}.js`, `${base}/index.ts`].find(p => existsSync(p));
    return hit ? [relative(root, hit)] : [];
  });
}
function sourceFiles(dir: string): string[] {
  return readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? sourceFiles(path) : /\.(?:[cm]?ts|[cm]?js)$/.test(path) && !/\.d\.[cm]?ts$/.test(path) && !/\.test\.[cm]?[jt]s$/.test(path) ? [path] : [];
  });
}

describe('the net v2 weights boundary', () => {
  it('only src/ai/browser-net.ts imports the v2 weights', () => {
    const importers = [...sourceFiles('src'), ...sourceFiles('tools')].filter(f => importsOf(f).includes(WEIGHTS_V2));
    expect(importers).toEqual(['src/ai/browser-net.ts']);
  });

  it('the match search worker does not reach the v2 weights', () => {
    const seen = new Set<string>(), todo = ['src/match/search-worker.ts'];
    while (todo.length) {
      const file = todo.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      todo.push(...importsOf(file));
    }
    expect(seen.has('src/ai/eval.ts'), 'the walk follows the imports').toBe(true);
    expect(seen.has('src/ai/nnue/net-v2.ts'), 'the walk follows the imports').toBe(true);
    expect(seen.has(WEIGHTS_V2)).toBe(false);
    expect(seen.has('src/ai/browser-net.ts')).toBe(false);
  });
});
