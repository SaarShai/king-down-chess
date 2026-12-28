import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStudyReceipts, sha256 } from './lib/study-receipts.mjs';
import { repoUrl } from './lib/kaggle-receipts.mjs';

vi.setConfig({ testTimeout: 60_000 }); // each case runs git and the launcher in child processes, each with its own limit; on a slow machine one case takes more than vitest's 5 s

it('downloads Node 24 with the published checksum before it starts a Kaggle simulation', () => {
  const source = readFileSync(new URL('./kaggle-tournament.mjs', import.meta.url), 'utf8');
  expect(source).toContain("base = 'https://nodejs.org/dist/latest-v24.x/'");
  expect(source).toContain("base + 'SHASUMS256.txt'");
  expect(source).toContain('if hashlib.sha256(data).hexdigest() != digest:');
  expect(source.indexOf('if hashlib.sha256(data).hexdigest() != digest:')).toBeLessThan(source.indexOf("sh('mkdir -p /tmp/node"));
});

const launcher = fileURLToPath(new URL('./kaggle-tournament.mjs', import.meta.url));
const id = 'fixture-study';
let root: string, repo: string, out: string;
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', timeout: 3_000 }).trim();
function pin(commit: string) {
  git('-C', repo, 'update-ref', 'refs/heads/fixture', commit);
  git('-C', repo, 'update-ref', 'refs/remotes/origin/fixture', commit);
}

beforeEach(() => {
  // The isolated scheduler compares HOME with the physical path from process.cwd().
  root = realpathSync(mkdtempSync(join(tmpdir(), 'kd-kaggle-fixture-')));
  repo = join(root, 'repo');
  out = join(root, 'out');
  const objects = git('rev-parse', '--path-format=absolute', '--git-path', 'objects');
  const commit = git('rev-parse', 'HEAD');
  git('init', '--quiet', '-b', 'fixture', repo);
  writeFileSync(join(repo, '.git', 'objects', 'info', 'alternates'), `${objects}\n`);
  writeFileSync(join(repo, '.git', 'shallow'), `${commit}\n`);
  // The CLI extracts its pin on each push. Keep the real scheduler and omit unrelated app and test files.
  git('-C', repo, 'restore', '--staged', '--source', commit, '--', 'package.json', 'package-lock.json', 'tsconfig.json',
    'src', 'sim/probes', 'tools/check-linked-install.mjs', 'tools/lib/results-root.mjs',
    ':!src/interface', ':!src/render', ':!src/plugin', ':!src/**/*.test.ts');
  pin(git('-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree',
    git('-C', repo, 'write-tree'), '-m', 'Schedule fixture'));
  git('-C', repo, 'config', 'remote.origin.url', repoUrl);
  git('-C', repo, 'checkout', 'HEAD', '--', 'src/sim/tournament.ts', 'package-lock.json');
  const tsx = join(repo, 'node_modules', 'tsx');
  mkdirSync(tsx, { recursive: true });
  writeFileSync(join(tsx, 'package.json'), '{"name":"tsx","exports":"./fixture.mjs"}\n');
  const loader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  writeFileSync(join(tsx, 'fixture.mjs'), `
    if (process.env.KAGGLE_API_TOKEN || process.env.FIXTURE_ROOT || process.env.HOME !== process.cwd()) {
      throw new Error('Pinned scheduler inherited the operator environment');
    }
    await import(${JSON.stringify(loader)});
  `);
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'kaggle'), `#!/usr/bin/env node
const { appendFileSync, cpSync, existsSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const [group, command, ref, flag, output] = process.argv.slice(2);
const root = process.env.FIXTURE_ROOT;
if (group !== 'kernels') process.exit(20);
if (command === 'push') {
  const run = readFileSync(join(flag, 'run.py'), 'utf8');
  const cfg = JSON.parse(JSON.parse(/^CFG = json.loads\\((.*)\\)$/m.exec(run)[1]));
  const p = join(process.env.KING_DOWN_RESULTS_DIR, 'study-receipts', cfg.id);
  const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
  if (cfg.studySha256 !== hash(join(p, 'study.json')) ||
      cfg.attemptSha256 !== hash(join(p, 'attempts', cfg.attemptId, 'attempt.json'))) process.exit(21);
  if (JSON.parse(readFileSync(join(flag, 'kernel-metadata.json'))).id !== cfg.providerJobId) process.exit(22);
  const log = join(root, 'pushes.jsonl');
  const i = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\\n').length : 0;
  appendFileSync(log, JSON.stringify(cfg) + '\\n');
  const mode = readFileSync(join(root, 'modes'), 'utf8').split(',')[i];
  if (mode === 'refused') console.log('Push refused: session limit');
  else if (mode === 'lost') { console.log('Connection refused'); process.exitCode = 1; }
  else console.log('Kernel version 1 successfully pushed. Please check progress at https://www.kaggle.com/code/' + cfg.providerJobId);
} else if (command === 'output') {
  const dir = join(root, 'returns', ref);
  if (flag !== '-p' || !existsSync(dir)) process.exit(1);
  cpSync(dir, output, { recursive: true });
} else if (command === 'status') {
  const f = join(root, 'states', ref);
  console.log(ref + ' has status "KernelWorkerStatus.' + (existsSync(f) ? readFileSync(f, 'utf8') : 'RUNNING') + '"');
} else process.exit(20);
`, { mode: 0o700 });
  writeFileSync(join(root, 'modes'), '');
});
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true, maxRetries: 2 }); });

function cli(command: string, ...args: string[]) {
  return spawnSync(process.execPath, [launcher, command, '--id', id, ...args], {
    // Push, including a retry, extracts the pinned tree and starts the scheduler. Keep each case's overall limit.
    cwd: repo, encoding: 'utf8', timeout: command === 'push' ? 6_000 : 4_000,
    env: { ...process.env, HOME: root, TMPDIR: root, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_COUNT: '0', GIT_CONFIG_PARAMETERS: '',
      FIXTURE_ROOT: root, KING_DOWN_RESULTS_DIR: out, KAGGLE_API_TOKEN: 'fixture-only' },
  });
}

const pushes = () => readFileSync(join(root, 'pushes.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
const summary = () => openStudyReceipts(out).reconcileStudy(id);
const runArgs = ['--powers', 'Freeze,none', '--seed', '1', '--pairs', '3', '--maxPlies', '2'];

function packet(cfg, rows: object[], options = {}) {
  const { spec } = summary().study.record.setup;
  const dir = join(root, 'returns', cfg.providerJobId);
  mkdirSync(dir, { recursive: true });
  const [specName, gamesName, logName] = cfg.files;
  const files = {
    [specName]: JSON.stringify(spec),
    [gamesName]: rows.map(row => JSON.stringify(row) + '\n').join(''),
    [logName]: 'fixture output\n',
  };
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
  const identity = Object.fromEntries(['id', 'shard', 'studySha256', 'attemptId', 'attemptSha256', 'providerJobId', 'source']
    .map(key => [key, cfg[key]]));
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ ...identity, exit: 0,
    files: Object.fromEntries(Object.entries(files).map(([name, data]) => [name, sha256(Buffer.from(data))])), ...options }));
  return { dir, gamesName };
}

const syntheticGames = (shard: number) => {
  const { games, shards } = summary().study.record.setup;
  return games.filter(game => game.pairId % shards === shard)
    .map(game => ({ ...game, reason: 'checkmate', result: 1, plies: 2, ms: 1, lans: ['a2a3', 'a7a6'],
      uses: [0, 0], firstUse: [null, null], checks: [0, 0] }));
};

it('never dispatches an unavailable pin or an unsupported unpaired schedule', () => {
  const absent = cli('push', '--ref', 'fixture-no-such-ref', '--user', 'fixture-user', '--', ...runArgs);
  expect(absent.status).toBe(1);
  expect(absent.stderr).toContain('Pinned commit is unavailable');
  const unpaired = cli('push', '--user', 'fixture-user', '--', ...runArgs, '--mirrorOnly');
  expect(unpaired.status, unpaired.error?.message ?? unpaired.signal ?? '').toBe(1);
  expect(unpaired.stderr).toContain('cannot be recorded as a colour-paired study');
  git('-C', repo, 'config', 'remote.origin.url', join(root, 'untrusted'));
  const untrusted = cli('push', '--ref', 'HEAD', '--user', 'fixture-user', '--', ...runArgs);
  expect(untrusted.status).toBe(1);
  expect(untrusted.stderr).toContain('A trusted origin');
  git('-C', repo, 'config', 'remote.origin.url', repoUrl);
  git('-C', repo, 'update-ref', '-d', 'refs/remotes/origin/fixture');
  const unreached = cli('push', '--ref', 'HEAD', '--user', 'fixture-user', '--', ...runArgs);
  expect(unreached.status).toBe(1);
  expect(unreached.stderr).toContain('not reachable from a fetched origin branch');
  git('-C', repo, 'update-ref', 'refs/remotes/origin/fixture', 'HEAD');
  writeFileSync(join(repo, 'package-lock.json'), '{}\n');
  const incompatible = cli('push', '--ref', 'HEAD', '--user', 'fixture-user', '--', ...runArgs);
  expect(incompatible.status).toBe(1);
  expect(incompatible.stderr).toContain('Pinned package lock differs');
  expect(existsSync(join(root, 'pushes.jsonl'))).toBe(false);
  expect(existsSync(out)).toBe(false);
});

it('uses the real schedule at the pin and records acceptance, refusal and lost acknowledgement before retrying', () => {
  pin(git('rev-parse', 'HEAD')); // Exercise the complete published tree against a dirty checkout.
  writeFileSync(join(repo, 'src/sim/tournament.ts'), 'throw new Error("fixture dirty checkout");\n');
  writeFileSync(join(root, 'modes'), 'accepted,refused,lost');
  const pushed = cli('push', '--shards', '3', '--ref', 'HEAD', '--user', 'fixture-user', '--', ...runArgs);
  expect(pushed.status, pushed.stderr).toBe(1);
  const [accepted, refused, lost] = pushes();
  const read = cfg => summary().attempts.find(a => a.attempt.record.id === cfg.attemptId);
  expect(read(accepted)).toMatchObject({ dispatch: { status: 'accepted', providerJobId: accepted.providerJobId },
    returnStatus: 'unknown', missingJobIds: ['game-0', 'game-1'] });
  expect(read(refused)).toMatchObject({ dispatch: { status: 'refused' }, returnStatus: 'notExpected',
    attempt: { record: { jobIds: ['game-2', 'game-3'] } } });
  expect(read(lost)).toMatchObject({ dispatch: { status: 'unknown' }, returnStatus: 'unknown',
    attempt: { record: { jobIds: ['game-4', 'game-5'] } } });
  const retry = cli('push', '--only', '0,1,1', '--user', 'fixture-user');
  expect(retry.status, retry.stderr).toBe(0);
  expect(summary().attempts).toHaveLength(5);
  expect(new Set(pushes().map(cfg => cfg.providerJobId)).size).toBe(5);
  expect(read(accepted).dispatch.providerJobId).toBe(accepted.providerJobId);
  expect(read(refused).dispatch.status).toBe('refused');
}, 20_000);

it('keeps shards skipped by --first in the study without dispatching them', () => {
  const launch = cli('push', '--shards', '3', '--first', '2', '--user', 'fixture-user', '--', ...runArgs);
  expect(launch.status, launch.stderr).toBe(0);
  expect(pushes().map(cfg => cfg.shard)).toEqual(['2/3']);
  expect(summary()).toMatchObject({ missingJobIds: ['game-0', 'game-1', 'game-2', 'game-3', 'game-4', 'game-5'],
    attempts: [{ attempt: { record: { jobIds: ['game-4', 'game-5'] } } }] });
  const status = cli('status');
  expect(status.status, status.stderr).toBe(0);
  expect(status.stdout).toContain('provider running');
  expect(status.stdout).toContain('Not attempted on Kaggle: shard(s) 0, 1');
});

it('returns nonzero before a complete shard and keeps an earlier failed attempt visible after retry', () => {
  const first = cli('push', '--user', 'fixture-user', '--', ...runArgs);
  expect(first.status, first.stderr).toBe(0);
  const [failed] = pushes();
  const missing = cli('pull');
  expect(missing.status).toBe(1);
  expect(missing.stdout).toContain('return unknown');
  expect(missing.stderr).toContain('no validated return');
  const games = syntheticGames(0);
  packet(failed, games, { exit: 2 });
  const runFailed = cli('pull');
  expect(runFailed.status).toBe(1);
  expect(runFailed.stdout).toContain('return failed');
  expect(runFailed.stderr).toContain('Shards without a completed return: 0');
  expect(summary().missingJobIds).toEqual([]);
  expect(summary().completePairs).toHaveLength(3);
  expect(cli('push', '--only', '0', '--user', 'fixture-user').status).toBe(0);
  const [, retry] = pushes();
  expect(cli('pull').status).toBe(1);
  packet(retry, games);
  const complete = cli('pull');
  expect(complete.status, complete.stderr).toBe(0);
  expect(complete.stdout).toContain('return failed');
  expect(complete.stdout).toContain('return complete');
  expect(summary().verified).toHaveLength(games.length);
}, 20_000);

it('keeps legacy metadata readable without importing it as receipt-backed evidence', () => {
  mkdirSync(out);
  const path = join(out, `${id}.kaggle.json`);
  const data = JSON.stringify({ id, kernels: [{ ref: 'fixture-user/legacy-kernel', shard: 0 }] });
  writeFileSync(path, data);
  const status = cli('status');
  expect(status.status, status.stderr).toBe(0);
  expect(status.stdout).toContain('fixture-user/legacy-kernel: provider running');
  expect(cli('pull').status).toBe(1);
  expect(cli('push', '--only', '0', '--user', 'fixture-user').status).toBe(1);
  expect(readFileSync(path, 'utf8')).toBe(data);
  expect(existsSync(join(out, 'study-receipts'))).toBe(false);
});

it('verifies raw files and job fields, keeps misses and failures, and deduplicates or quarantines retries', () => {
  writeFileSync(join(root, 'modes'), 'accepted,accepted,lost');
  const launch = cli('push', '--shards', '3', '--user', 'fixture-user', '--', ...runArgs);
  expect(launch.status, launch.stderr).toBe(1);
  const [zero, one, two] = pushes();
  expect(cli('push', '--only', '0,0,1,2', '--user', 'fixture-user').status).toBe(0);
  const [, , , zeroRetry, oneRetry, twoRetry] = pushes();
  const state = join(root, 'states', twoRetry.providerJobId);
  mkdirSync(resolve(state, '..'), { recursive: true });
  writeFileSync(state, 'ERROR');
  const games = syntheticGames(0);
  packet(zero, [games[0]]);
  packet(zeroRetry, games.map(game => ({ ...game, ms: 3 })));
  packet(one, syntheticGames(1).map(game => ({ ...game, seed: 0 })));
  const corrupt = packet(oneRetry, syntheticGames(1));
  writeFileSync(join(corrupt.dir, corrupt.gamesName), 'fixture byte tampering');
  const local = join(out, zero.files[1]);
  writeFileSync(local, 'fixture local file');
  const initial = cli('pull');
  expect(initial.status).toBe(1);
  expect(initial.stderr).toContain('Returned game identity differs');
  expect(initial.stderr).toContain('Notebook output file hashes differ');
  expect(readFileSync(local, 'utf8')).toBe('fixture local file');
  const read = cfg => summary().attempts.find(a => a.attempt.record.id === cfg.attemptId);
  expect(read(zero).returnStatus).toBe('partial');
  expect(read(two).returnStatus).toBe('unknown');
  expect(read(twoRetry).returnStatus).toBe('failed');
  const evidence = cfg => join(out, 'kaggle-downloads', id, cfg.attemptId);
  const [snapshot] = readdirSync(evidence(two));
  expect(JSON.parse(readFileSync(join(evidence(two), snapshot, 'import.json'), 'utf8'))).toMatchObject({ status: 'missing' });
  expect(summary()).toMatchObject({ completePairs: [{ pairId: 'pair-0' }], conflicts: [],
    verified: [{ sources: [expect.anything(), expect.anything()] }, { sources: [expect.anything()] }] });

  packet(two, syntheticGames(2), { source: { ...two.source, contentSha256: '0'.repeat(64) } });
  expect(cli('pull').status).toBe(1);
  expect(read(two)).toMatchObject({ dispatch: { status: 'unknown' }, returnStatus: 'unknown' });
  packet(zero, [{ ...games[0], result: 0 }, games[1]]);
  packet(one, syntheticGames(1), { attemptSha256: zero.attemptSha256 });
  packet(oneRetry, syntheticGames(1), { exit: 2 });
  packet(two, syntheticGames(2));
  const recovered = cli('pull');
  expect(recovered.status).toBe(1);
  expect(recovered.stderr).toContain('Notebook status identity differs');
  expect(read(two)).toMatchObject({ dispatch: { status: 'accepted', providerJobId: two.providerJobId }, returnStatus: 'complete' });
  expect(read(oneRetry)).toMatchObject({ returnStatus: 'failed', missingJobIds: [] });
  expect(summary()).toMatchObject({ missingJobIds: [], conflicts: [{ jobId: 'game-0' }],
    completePairs: [{ pairId: 'pair-1' }, { pairId: 'pair-2' }] });
  expect(summary().verified).toHaveLength(5);
  expect(readdirSync(evidence(zero))).toHaveLength(2);
  expect(cli('pull').status).toBe(1);
  expect(read(zero).returns).toHaveLength(2);
  expect(readdirSync(evidence(zero))).toHaveLength(2);
}, 20_000);
