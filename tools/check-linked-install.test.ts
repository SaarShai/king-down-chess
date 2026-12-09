import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const guard = join(import.meta.dirname, 'check-linked-install.mjs');

it('permits a clean or private install and rejects a live or dangling link', () => {
  const directory = mkdtempSync(join(tmpdir(), 'linked-install-'));
  try {
    const modules = join(directory, 'node_modules');
    const shared = join(directory, 'shared');
    const sentinel = join(shared, 'keep');
    const check = () => spawnSync(process.execPath, [guard], { cwd: directory, encoding: 'utf8', timeout: 2_000 });

    expect(check().status).toBe(0);
    mkdirSync(modules);
    expect(check().status).toBe(0);
    rmSync(modules, { recursive: true });

    mkdirSync(shared);
    writeFileSync(sentinel, 'shared package');
    symlinkSync(shared, modules, 'dir');
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('node_modules links to shared packages');
    expect(readFileSync(sentinel, 'utf8')).toBe('shared package');
    expect(lstatSync(modules).isSymbolicLink()).toBe(true);

    rmSync(shared, { recursive: true });
    expect(check().status).toBe(1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
