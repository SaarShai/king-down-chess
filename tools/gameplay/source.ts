import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');
export const SOURCE_ID = /^kd-gameplay-v1:[0-9a-f]{64}$/;
export const COMMIT_ID = /^[0-9a-f]{40}$/;

const scope = ['src', 'tools/rules-matrix', 'package.json', 'package-lock.json'];
const isSource = (file: string) => file.startsWith('tools/rules-matrix/')
  ? /\.ts$|^tools\/rules-matrix\/mode-contract\.json$/.test(file) && !/\.test\.ts$/.test(file)
  : /\.(?:[cm]?[jt]sx?|json)$/.test(file) && !/\.test\.[^.]+$/.test(file);

function git(root: string, ...args: string[]): string {
  const run = spawnSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8', timeout: 20_000 });
  if (run.status !== 0) throw new Error('Cannot read gameplay source identity from Git.');
  return run.stdout;
}

export function sourceStamp() {
  const root = realpathSync(ROOT);
  const commit = git(root, 'rev-parse', '--verify', 'HEAD').trim();
  if (!COMMIT_ID.test(commit)) throw new Error('Expected a full Git commit ID.');
  const dirty = git(root, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', ...scope)
    .split('\0').some(entry => isSource(entry.slice(3)));
  const files = git(root, 'ls-tree', '-r', '--name-only', '-z', commit, '--', ...scope)
    .split('\0').filter(isSource).sort();
  const hash = createHash('sha256').update('kd-gameplay-v1\0');
  for (const file of files) {
    const path = join(root, file);
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info && (!info.isFile() || realpathSync(path) !== path)) throw new Error('Non-regular gameplay source file.');
    const bytes = info && readFileSync(path);
    hash.update(file).update('\0');
    if (bytes) hash.update(`${bytes.length}\0`).update(bytes);
    else hash.update('missing\0');
  }
  return { commit, sourceId: `kd-gameplay-v1:${hash.digest('hex')}`, dirty };
}

export type SourceStamp = ReturnType<typeof sourceStamp>;

export function readOptional(file: string): string | undefined {
  try { return readFileSync(file, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error('Cannot read the requested file.');
  }
}
