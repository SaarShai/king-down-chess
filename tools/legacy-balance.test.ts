import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('keeps rebuilt historical measurements out of Git and excludes unverified downloads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'legacy-balance-'));
  try {
    const run = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'tools/build-balance.ts', '--source', dir, ...args],
      { env: { ...process.env, KING_DOWN_RESULTS_DIR: dir }, encoding: 'utf8', timeout: 5_000 });
    const alias = join(dir, 'checkout');
    symlinkSync(process.cwd(), alias, 'dir');
    expect(run('--out', join(alias, 'docs/balance')).stderr).toContain('Use a private output directory');
    for (const path of ['study-receipts', 'kaggle-downloads']) {
      mkdirSync(join(dir, path));
      writeFileSync(join(dir, path, 'unverified.jsonl'), 'not a game');
    }
    const dataset = join(dir, 'legacy-balance/measurements.json');
    const target = join(dir, 'untouched');
    writeFileSync(target, 'unchanged');
    mkdirSync(join(dir, 'legacy-balance'));
    symlinkSync(target, dataset);
    expect(run('--source', join(dir, 'kaggle-downloads')).stderr).toContain('Reserved results directory');
    for (let i = 0; i < 2; i++) {
      const build = run();
      expect(build.status, build.stderr).toBe(0);
      expect(readFileSync(target, 'utf8')).toBe('unchanged');
      expect(readFileSync(dataset, 'utf8')).not.toMatch(/unverified\.jsonl|legacy-balance\/measurements\.json/);
      const report = readFileSync(join(dir, 'legacy-balance/FRAMEWORK.md'), 'utf8');
      expect(report).toContain('[criteria](https://github.com/SaarShai/king-down-chess/blob/be3db0818e845cfc0589612e0f73547e4acb84b4/docs/research/piece-balance-criteria-2026-10-03.md#L11)');
      expect(report).toContain('[coverage ledger](coverage.md)');
      expect(report).not.toMatch(/\]\(\.\.\/|\/blob\/\w+\/sim\/out\//);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
