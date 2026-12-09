import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 });

function childLimits(text: string) {
  // Skip comments and strings together: Python code and comments can contain calls or quotes.
  const source = text.replace(/\/\/[^\n]*|\/\*.*?\*\/|(['"`])(?:\\.|(?!\1).)*\1/gs, '');
  const calls = source.match(/\bexecFileSync\([\s\S]*?\);/g) ?? [];
  return calls.map(call => Number(call.match(/\btimeout:\s*([\d_]+)/)?.[1].replaceAll('_', '') ?? NaN));
}
const timeouts = (file: string) => childLimits(readFileSync(new URL(file, import.meta.url), 'utf8'));

describe('synchronous child limits', () => {
  it('ignores calls in comments and Python strings, and detects a missing limit', () => {
    expect(childLimits([
      "// A widget's child: execFileSync('node');",
      '/* execFileSync("node", [], { timeout: 1 }); */',
      'execFileSync("python3", ["-c", `print("execFileSync();")`], { timeout: 4_000 });',
      'execFileSync("node", [], {});',
    ].join('\n'))).toEqual([4000, NaN]);
  });

  it('bounds the single build shared by all widget suites', () => {
    const limits = timeouts('test-board-setup.ts');
    expect(limits).toHaveLength(1);
    expect(limits[0]).toBeGreaterThan(0);
    expect(limits[0]).toBeLessThan(60_000);
  });

  // Each consumer must use the bounded shared build.
  it.each(['lib/plugin-board-fixture.ts', ...['ios-size', 'motion', 'preview-size', 'real-host', 'ui-style'].map(name => `plugin-${name}.test.ts`)])('uses the run’s board build in %s', file => {
    expect(timeouts(file)).toEqual([]);
    expect(readFileSync(new URL(file, import.meta.url), 'utf8')).toContain("inject('boardFolder')");
  });

  it('bounds the migration child below the database test limit', () => {
    const limits = timeouts('plugin-db/migrations.db.test.ts');
    expect(limits).toHaveLength(1);
    expect(limits[0]).toBeGreaterThan(0);
    expect(limits[0]).toBeLessThan(120_000);
  });

  it.each([['results-store.test.ts', 2], ['stone-control.test.ts', 1], ['lib/python-modules.ts', 1]] as const)('bounds each Python call in %s (%i) below the default test limit', (file, count) => {
    const limits = timeouts(file);
    expect(limits).toHaveLength(count);
    for (const limit of limits) {
      expect(limit).toBeGreaterThan(0);
      expect(limit).toBeLessThan(5000);
    }
  });

  it('stops a child that does not end at a configured limit', () => {
    const timeout = timeouts('results-store.test.ts')[0];
    const start = Date.now();
    let failure: unknown;
    try { execFileSync(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout }); }
    catch (error) { failure = error; }
    expect(failure).toMatchObject({ code: 'ETIMEDOUT', signal: 'SIGTERM' });
    console.log(`Child probe: ETIMEDOUT at ${timeout} ms; elapsed ${Date.now() - start} ms`);
  });
});
