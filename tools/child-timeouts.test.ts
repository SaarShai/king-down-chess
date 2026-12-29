import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseSync, Visitor } from 'rolldown/utils';
import { describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 });

function childLimits(text: string) {
  const { program, errors } = parseSync('calls.ts', text, { preserveParens: false });
  if (errors.length) throw new Error(errors[0].message);
  const limits: number[] = [];
  new Visitor({
    CallExpression({ callee, arguments: args }) {
      const key = callee.type === 'MemberExpression' ? callee.property : callee;
      const name = key.type === 'Identifier' ? key.name : key.type === 'Literal' ? key.value
        : key.type === 'TemplateLiteral' && !key.expressions.length ? key.quasis[0].value.cooked : undefined;
      if (name !== 'execFileSync') return;
      const fixed = (args.length === 2 || args.length === 3) && !args.some(arg => arg.type === 'SpreadElement');
      const options = fixed ? args.at(-1) : undefined;
      let ms: unknown;
      for (const prop of options?.type === 'ObjectExpression' ? options.properties : []) {
        // A later spread or computed key can override an earlier timeout.
        if (prop.type === 'SpreadElement' || prop.computed) ms = undefined;
        else if ((prop.key.type === 'Identifier' && prop.key.name === 'timeout') ||
                 (prop.key.type === 'Literal' && prop.key.value === 'timeout')) {
          ms = prop.value.type === 'Literal' ? prop.value.value : undefined;
        }
      }
      limits.push(typeof ms === 'number' && Number.isInteger(ms) ? ms : NaN);
    },
  }).visit(program);
  return limits;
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

  it('reads equivalent timeout literals on both sides of every strict limit', () => {
    for (const bound of [5_000, 60_000, 120_000]) {
      for (const ms of [bound - 1, bound, bound + 1]) {
        const forms = [String(ms), String(ms).replace(/(\d{3})$/, '_$1'), `${ms / 1000}e3`, `0x${ms.toString(16)}`];
        const calls = forms.map(value => `execFileSync(cmd, [], { timeout: ${value} });`);
        expect(childLimits(calls.join('\n')), forms.join(', ')).toEqual(forms.map(() => ms));
      }
    }
  });

  it('requires an explicit numeric timeout on the call itself', () => {
    const unsafe = [
      'timeout: 5 * 1000', 'timeout: 4_999 /* ms */ + 1', 'timeout: "4000"', 'timeout', 'timeout: 0.5',
      'timeout: _4000', 'timeout: 4000n', 'env: { timeout: 1 }', 'timeout: 1, ...options', 'timeout: 1, [key]: 0',
    ];
    const calls = unsafe.map(fields => `execFileSync(cmd, [], { ${fields} });`);
    expect(childLimits(calls.join('\n'))).toEqual(calls.map(() => NaN));
    expect(childLimits([
      'execFileSync(cmd)',
      'execFileSync(cmd, ["timeout: 1"], /* timeout: 1 */ options)',
      'execFileSync(cmd, [], { timeout: 0 })',
      'child.execFileSync (cmd, { ...options, timeout: /* ms */ 4_999 })',
      'execFileSync(cmd, [], { timeout: 1, "timeout": 5e3 })',
      'execFileSync(cmd, ...[[], { timeout: 0 }], { timeout: 1 })',
      'child[`execFileSync`](cmd, [], {})',
    ].join('\n'))).toEqual([NaN, NaN, 0, 4999, 5000, NaN, NaN]);
  });

  it('checks calls inside expressions without treating a quoted call as code', () => {
    const text = [
      "const quote = 'execFileSync(cmd)';",
      'const value = `output: ${execFileSync(cmd, { timeout: 1e3 })}`;',
      'function run() { return child.execFileSync(cmd, [], { timeout: 2_000 }) }',
      "child['execFileSync'](cmd, { timeout: 3_000 })",
    ].join('\n');
    expect(childLimits(text)).toEqual([1000, 2000, 3000]);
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
    // The checks above enforce the real deadlines. Probe termination with a short deadline.
    const timeout = 150;
    let failure: unknown;
    try { execFileSync(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout }); }
    catch (error) { failure = error; }
    expect(failure).toMatchObject({ code: 'ETIMEDOUT', signal: 'SIGTERM' });
  });
});
