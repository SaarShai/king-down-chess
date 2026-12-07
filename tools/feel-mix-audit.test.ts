/**
 * The feel mix holds only values that the game reads. tools/feel-mix-audit.ts asks the TypeScript checker for each
 * read of a FEEL_BEATS parameter or a FEEL_PORT leaf; this test fails on an unread value, on a FEEL read that the
 * scan cannot follow, and when the checker API is missing.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEEL_BEATS, FEEL_PORT } from '../src/render/papercraft/feel-mix';

const root = path.join(import.meta.dirname, '..');

type Site = { file: string; line: number; test: boolean; inner: string; text: string };
type Audit = {
  totals: { params: number; ports: number; filesScanned: number; feelBeatAccessSites: number };
  deadParams: string[]; deadPorts: string[]; wholesale: Site[]; computed: Site[]; aliases: (Site & { exported: boolean })[];
};

function audit(...args: string[]): Audit {
  const run = spawnSync(path.join(root, 'node_modules/.bin/tsx'), ['tools/feel-mix-audit.ts', ...args], { cwd: root, encoding: 'utf8', timeout: 50_000 });
  expect(run.status, `feel-mix-audit failed (signal ${run.signal}):\n${run.stderr}`).toBe(0);
  return JSON.parse(run.stdout) as Audit;
}

/** The whole-object reads that a static scan cannot follow and that are safe: the FEEL type and the FEEL builder. */
const ALLOWED_WHOLESALE = [
  'src/render/papercraft/feel-mix.ts: typeof FEEL_BEATS',
  'src/render/papercraft/feel-mix.ts: Object.entries(FEEL_BEATS)',
  'src/render/papercraft/feel-mix.ts: [id, beat.params]',
];

/** Leaves at run time: a FEEL_PORT object is a group, any other value (an array too) is one leaf. */
const portLeaves = (o: object): number =>
  Object.values(o).reduce((n: number, v) => n + (v && typeof v === 'object' && !Array.isArray(v) ? portLeaves(v) : 1), 0);

describe('feel-mix audit', () => {
  it('finds a reader in a non-test file for every parameter and port leaf', () => {
    const result = audit();
    expect(result.totals.filesScanned).toBeGreaterThan(1000);
    expect(result.totals.feelBeatAccessSites).toBeGreaterThan(0);
    expect(result.totals.params).toBe(Object.values(FEEL_BEATS).reduce((n, beat) => n + Object.keys(beat.params).length, 0));
    expect(result.totals.ports).toBe(portLeaves(FEEL_PORT));
    expect({ deadParams: result.deadParams, deadPorts: result.deadPorts },
      'FEEL_BEATS parameters and FEEL_PORT leaves with no reader: remove them (the preset keeps the full mix)').toEqual({ deadParams: [], deadPorts: [] });

    const live = (sites: Site[]) => sites.filter(s => !s.test).map(s => `${s.file}:${s.line} ${s.text}`);
    expect(live(result.computed), 'a computed key on a FEEL object hides which value it reads').toEqual([]);
    expect(live(result.wholesale.filter(s => !ALLOWED_WHOLESALE.includes(`${s.file}: ${s.text}`))),
      'a whole FEEL object leaves its file: the scan cannot follow its reads').toEqual([]);
    expect(live(result.aliases.filter(a => a.exported)), 'an exported alias of a FEEL object').toEqual([]);
  }, 60_000);

  it('reports the Check ports dead when it does not see their only reader', () => {
    const result = audit('--exclude', 'src/render/effects/check.ts');
    const check = ['check.tagDelayMs', 'check.holdMs', 'check.tagPop', 'check.tagDrop', 'check.lineAlpha'];
    expect(result.deadPorts.sort()).toEqual([...check].sort());
    expect(result.deadParams.sort()).toEqual([...check].sort());
  }, 60_000);
});
