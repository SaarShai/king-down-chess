/**
 * The feel mix holds only values that the game reads. tools/feel-mix-audit.ts asks the TypeScript checker for each
 * read of a FEEL_BEATS parameter or a FEEL_PORT leaf; this test fails on an unread value, on a FEEL read that the
 * scan cannot follow, and when the checker API is missing. The untraceable reads are checked before the unread
 * values, so the test never asks to remove a value that such a read may use.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEEL_BEATS, FEEL_PORT } from '../src/render/papercraft/feel-mix';

const root = path.join(import.meta.dirname, '..');

type Site = { file: string; line: number; test: boolean; inner: string; text: string };
type Audit = {
  totals: { params: number; ports: number; filesScanned: number; feelBeatAccessSites: number };
  deadParams: string[]; deadPorts: string[]; wholesale: Site[]; computed: Site[]; aliases: (Site & { exported: boolean })[];
  strayParamReads: Site[];
};

function audit(cwd: string, ...args: string[]): Audit {
  const run = spawnSync(path.join(root, 'node_modules/.bin/tsx'), ['tools/feel-mix-audit.ts', ...args], { cwd, encoding: 'utf8', timeout: 50_000 });
  expect(run.status, `feel-mix-audit failed (signal ${run.signal}):\n${run.stderr}`).toBe(0);
  return JSON.parse(run.stdout) as Audit;
}

/**
 * The whole-object reads that a static scan cannot follow and that are safe, with the exact count of each: the FEEL
 * type and the FEEL builder. A second copy of the builder fails the count.
 */
const ALLOWED_WHOLESALE: Record<string, number> = {
  'src/render/papercraft/feel-mix.ts: typeof FEEL_BEATS': 2,
  'src/render/papercraft/feel-mix.ts: Object.entries(FEEL_BEATS)': 1,
  'src/render/papercraft/feel-mix.ts: [id, beat.params]': 1,
};

const live = (sites: Site[]) => sites.filter(s => !s.test);
const where = (sites: Site[]) => sites.map(s => `${s.file}:${s.line} ${s.text}`);

/** The whole-object reads in non-test files that the allow list does not cover, by site or by count. */
function wholesaleProblems(sites: Site[]): string[] {
  const key = (s: Site) => `${s.file}: ${s.text}`;
  const counts = new Map<string, number>();
  for (const s of live(sites)) counts.set(key(s), (counts.get(key(s)) ?? 0) + 1);
  const problems = where(live(sites).filter(s => !(key(s) in ALLOWED_WHOLESALE)));
  for (const [k, n] of Object.entries(ALLOWED_WHOLESALE)) if ((counts.get(k) ?? 0) !== n) problems.push(`${k} x${counts.get(k) ?? 0}, allowed x${n}`);
  return problems;
}

/** Leaves at run time: a FEEL_PORT object is a group, any other value (an array too) is one leaf. */
const portLeaves = (o: object): number =>
  Object.values(o).reduce((n: number, v) => n + (v && typeof v === 'object' && !Array.isArray(v) ? portLeaves(v) : 1), 0);

/** Replace one anchor that must occur exactly once. */
function patch(text: string, anchor: string, by: string): string {
  expect(text.split(anchor).length - 1, `fixture anchor ${anchor}`).toBe(1);
  return text.replace(anchor, by);
}

/**
 * A small project with a changed copy of feel-mix.ts and the critic's reads that the scan once missed: a second copy
 * of the FEEL builder read by another file, a re-export of an imported root, and parameter reads outside FEEL_PORT.
 */
function fixture(): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'feel-mix-audit-')));
  const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  for (const f of ['tsconfig.json', 'tsconfig.tools.json', 'tools/feel-mix-audit.ts']) put(f, fs.readFileSync(path.join(root, f), 'utf8'));
  fs.symlinkSync(fs.realpathSync(path.join(root, 'node_modules')), path.join(dir, 'node_modules'));
  put('package.json', '{ "type": "module" }\n');
  put('src/render/papercraft/types.ts', 'export const TILE_SIZE = 1;\n');
  let feel = fs.readFileSync(path.join(root, 'src/render/papercraft/feel-mix.ts'), 'utf8');
  feel = patch(feel, 'params: { travelMs: 900,', 'params: { probeA: 1, probeA2: 2, probeDyn: 5, travelMs: 900,');
  feel = patch(feel, 'export const FEEL_PORT = {', [
    'export const PROBE_ALL = Object.entries(FEEL_BEATS).map(([id, beat]) => [id, beat.params]);',
    'const probeHelper = pickup.probeA2;',
    'export const PROBE_A_UNUSED_EXPORT = pickup.probeA;',
    'export const FEEL_PORT = {',
    '  probeDeadLeaf: probeHelper,',
    '  probeWholeOnlyGroup: { probeW1: 1, probeW2: 2 },',
  ].join('\n'));
  put('src/render/papercraft/feel-mix.ts', feel);
  put('src/probe-dyn.ts', "import { PROBE_ALL } from './render/papercraft/feel-mix';\nexport const dyn = PROBE_ALL.map(([, p]) => (p as Record<string, unknown>)['probe' + 'Dyn']);\n");
  put('src/probe-reexport.ts', "import { FEEL_PORT } from './render/papercraft/feel-mix';\nexport { FEEL_PORT };\n");
  put('src/probe-reexport-js.ts', "import { FEEL_PORT as P } from './render/papercraft/feel-mix.js';\nexport { P };\n");
  put('src/probe-direct-js.ts', "export { FEEL_PORT } from './render/papercraft/feel-mix.js';\n");
  put('src/probe-star-js.ts', "export * from './render/papercraft/feel-mix.js';\n");
  put('src/probe-user.ts', [
    "import { FEEL_PORT } from './probe-reexport';",
    "import { P } from './probe-reexport-js';",
    'export const all = [Object.values(FEEL_PORT.probeWholeOnlyGroup), { ...P.probeWholeOnlyGroup }];',
    '',
  ].join('\n'));
  return dir;
}

describe('feel-mix audit', () => {
  it('finds a reader in a non-test file for every parameter and port leaf', () => {
    const result = audit(root);
    expect(result.totals.filesScanned).toBeGreaterThan(1000);
    expect(result.totals.feelBeatAccessSites).toBeGreaterThan(0);
    expect(result.totals.params).toBe(Object.values(FEEL_BEATS).reduce((n, beat) => n + Object.keys(beat.params).length, 0));
    expect(result.totals.ports).toBe(portLeaves(FEEL_PORT));

    expect(where(live(result.computed)), 'a computed key on a FEEL object hides which value it reads').toEqual([]);
    expect(wholesaleProblems(result.wholesale), 'a whole FEEL object leaves its file: the scan cannot follow its reads').toEqual([]);
    expect(where(live(result.aliases.filter(a => a.exported))), 'an exported alias of a FEEL object').toEqual([]);
    expect(where(live(result.strayParamReads)), 'a FEEL_BEATS parameter read in feel-mix.ts outside a FEEL_PORT leaf').toEqual([]);
    expect({ deadParams: result.deadParams, deadPorts: result.deadPorts },
      'FEEL_BEATS parameters and FEEL_PORT leaves with no reader: remove them (the preset keeps the full mix)').toEqual({ deadParams: [], deadPorts: [] });
  }, 60_000);

  it('reports the Check ports dead when it does not see their only reader', () => {
    const result = audit(root, '--exclude', 'src/render/effects/check.ts');
    const check = ['check.tagDelayMs', 'check.holdMs', 'check.tagPop', 'check.tagDrop', 'check.lineAlpha'];
    expect(result.deadPorts.sort()).toEqual([...check].sort());
    expect(result.deadParams.sort()).toEqual([...check].sort());
  }, 60_000);

  it('reports a second builder copy, a re-exported root and a parameter read outside FEEL_PORT', () => {
    const dir = fixture();
    try {
      const result = audit(dir);
      const problems = wholesaleProblems(result.wholesale);
      expect(problems, 'a second copy of the FEEL builder').toContain('src/render/papercraft/feel-mix.ts: Object.entries(FEEL_BEATS) x2, allowed x1');
      expect(problems, 'a re-export of an imported FEEL_PORT').toContain('src/probe-reexport.ts:2 export { FEEL_PORT };');
      expect(problems, 'a renamed re-export of an imported FEEL_PORT').toContain('src/probe-reexport-js.ts:2 export { P };');
      // A module path that ends in .js is the same module.
      expect(problems.filter(x => x.startsWith('src/probe-direct-js.ts:1 ')), 'a direct re-export through a .js path').toHaveLength(1);
      expect(problems.filter(x => x.startsWith('src/probe-star-js.ts:1 ')), 'a star export through a .js path').toHaveLength(1);
      expect(result.strayParamReads.map(s => s.inner).sort(), 'parameter reads outside FEEL_PORT').toEqual(['pickup.probeA', 'pickup.probeA2']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
