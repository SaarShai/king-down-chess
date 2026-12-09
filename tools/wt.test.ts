// Worktree script test (dev-environment/01, 02, 03). Each case runs the real tools/wt.sh in a temporary
// repository: the real .gitignore, a lock file, a fake package folder and a stub `npm` on PATH.
// The stub writes its arguments to a log. For `ci` it deletes each entry of node_modules, as
// real `npm ci` does, also through a link, and then writes its own package folder.
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000, maxConcurrency: 3 }); // each case runs real git and node processes; under load one takes more than vitest's 5 s
import { runAsync } from './lib/test-process';
import { tempRepo } from './lib/temp-repo.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const script = join(repoRoot, 'tools', 'wt.sh');
const packages = ['alpha', 'beta', '.bin'];

type Repo = ReturnType<typeof tempRepo>;
const repos: Repo[] = [];
afterAll(() => { while (repos.length) repos.pop()!.cleanup(); });

/** A main checkout with the real ignore file, a committed lock file and a fake package folder. */
let seed: Repo;
beforeAll(() => {
  seed = tempRepo({ hooks: false });
  cpSync(join(repoRoot, '.gitignore'), join(seed.dir, '.gitignore'));
  seed.write('package-lock.json', '{ "lock": 1 }\n');
  for (const name of packages) mkdirSync(join(seed.dir, 'node_modules', name), { recursive: true });
  seed.git('add', '.gitignore', 'package-lock.json');
  seed.git('commit', '-q', '-m', 'start');
});
afterAll(() => seed?.cleanup());
function setup() {
  const repo = tempRepo({ template: seed.root });
  repos.push(repo);
  const bin = join(repo.root, 'bin');
  const log = join(repo.root, 'npm.log');
  mkdirSync(bin);
  writeFileSync(join(bin, 'npm'), [
    '#!/bin/sh',
    `echo "$*" >> "${log}"`,
    'if [ "$1" = ci ]; then',
    '  if [ -d node_modules ]; then for e in node_modules/* node_modules/.[!.]*; do [ -e "$e" ] && rm -rf "$e"; done; fi',
    '  mkdir -p node_modules && touch node_modules/installed',
    'fi',
    '',
  ].join('\n'));
  chmodSync(join(bin, 'npm'), 0o755);
  const env = { ...repo.env, PATH: `${bin}:${repo.env.PATH}` };
  /** Runs the worktree script; `cwd` defaults to the main checkout. */
  const wt = (args: string[], cwd = repo.dir) => runAsync(script, args, { cwd, env });
  const npmCalls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  const mainPackages = () => readdirSync(join(repo.dir, 'node_modules')).sort();
  const worktrees = join(repo.dir, '.claude', 'worktrees');
  return { repo, wt, npmCalls, mainPackages, worktrees };
}

const isLink = (path: string) => lstatSync(path).isSymbolicLink();

describe.concurrent('wt add <branch>', () => {
  it('makes a worktree on a new branch from main, links the packages, and git status stays empty', async () => {
    const { repo, wt, npmCalls, worktrees } = setup();
    const result = await wt(['add', 'feature/one']);
    expect(result.status, result.stderr).toBe(0);
    const path = join(worktrees, 'one');
    expect(result.stdout).toBe(`${path}\tfeature/one\tlinked\n`);
    expect(isLink(join(path, 'node_modules'))).toBe(true);
    expect(readlinkSync(join(path, 'node_modules'))).toBe(join(repo.dir, 'node_modules'));
    expect(repo.run('git', ['branch', '--show-current'], { cwd: path }).stdout.trim()).toBe('feature/one');
    expect(repo.run('git', ['status', '--porcelain'], { cwd: path }).stdout).toBe('');
    expect(repo.git('status', '--porcelain').stdout).toBe('');
    expect(npmCalls()).toEqual([]);
  });
});

describe.concurrent('wt add with a changed lock file', () => {
  it('warns once when the main checkout is off main or its lock differs from origin/main', async () => {
    const { repo, wt, npmCalls } = setup();
    const original = repo.git('rev-parse', 'HEAD').stdout.trim();
    repo.git('switch', '-q', '-c', 'deps');
    repo.write('package-lock.json', '{ "lock": 2 }\n');
    repo.git('commit', '-q', '-am', 'new dependency');
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD');

    const otherBranch = await wt(['add', 'off-main', 'main']);
    repo.git('switch', '-q', 'main');
    const staleLock = await wt(['add', 'stale-lock', 'origin/main']);
    for (const result of [otherBranch, staleLock]) {
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('\tinstalled\n');
      expect(result.stderr.trim().split('\n')).toEqual([expect.stringMatching(/^wt: warning: main checkout /)]);
    }
    expect(npmCalls()).toEqual(['ci', 'ci']);
    repo.git('update-ref', 'refs/remotes/origin/main', original);
    expect((await wt(['add', 'current-main'])).stderr).toBe('');
  });

  it('installs with npm ci on a branch whose lock file differs, and the main package folder keeps every entry', async () => {
    const { repo, wt, npmCalls, mainPackages, worktrees } = setup();
    const before = mainPackages();
    repo.git('switch', '-q', '-c', 'deps');
    repo.write('package-lock.json', '{ "lock": 2 }\n');
    repo.git('commit', '-q', '-am', 'new dependency');
    repo.git('switch', '-q', 'main');
    const result = await wt(['add', 'deps']);
    expect(result.status, result.stderr).toBe(0);
    const path = join(worktrees, 'deps');
    expect(result.stdout).toBe(`${path}\tdeps\tinstalled\n`);
    expect(npmCalls()).toEqual(['ci']);
    expect(isLink(join(path, 'node_modules'))).toBe(false);
    expect(existsSync(join(path, 'node_modules', 'installed'))).toBe(true);
    expect(mainPackages()).toEqual(before);
  });

  it('removes the link before npm ci when the lock file of a linked worktree changes', async () => {
    const { repo, wt, npmCalls, mainPackages, worktrees } = setup();
    const before = mainPackages();
    expect((await wt(['add', 'feature/two'])).stdout).toContain('\tlinked\n');
    const path = join(worktrees, 'two');
    writeFileSync(join(path, 'package-lock.json'), '{ "lock": 3 }\n');
    const result = await wt(['add', path]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`${path}\tfeature/two\tinstalled\n`);
    expect(npmCalls()).toEqual(['ci']);
    expect(isLink(join(path, 'node_modules'))).toBe(false);
    expect(mainPackages()).toEqual(before);
    expect(repo.git('status', '--porcelain').stdout).toBe('');
  });
});

describe.concurrent('wt add <path>', () => {
  it('sets up the packages of an existing worktree and of a detached worktree', async () => {
    const { repo, wt, npmCalls } = setup();
    const plain = join(repo.root, 'plain');
    const detached = join(repo.root, 'detached');
    repo.git('worktree', 'add', '-q', '-b', 'plain', plain);
    repo.git('worktree', 'add', '-q', '--detach', detached);
    const first = await wt(['add', plain]);
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toBe(`${plain}\tplain\tlinked\n`);
    const second = await wt(['add', detached]);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toBe(`${detached}\t(detached)\tlinked\n`);
    for (const path of [plain, detached]) {
      expect(isLink(join(path, 'node_modules'))).toBe(true);
      expect(repo.run('git', ['status', '--porcelain'], { cwd: path }).stdout).toBe('');
    }
    expect(npmCalls()).toEqual([]);
  });

  it('uses an existing branch, starts a new one from <start>, and finds the main checkout from a worktree', async () => {
    const { repo, wt, worktrees } = setup();
    repo.git('branch', 'old');
    repo.write('a.txt', 'a\n');
    repo.git('add', 'a.txt');
    repo.git('commit', '-q', '-m', 'a');
    const old = await wt(['add', 'old']);
    expect(old.status, old.stderr).toBe(0);
    const oldPath = join(worktrees, 'old');
    expect(existsSync(join(oldPath, 'a.txt'))).toBe(false);
    // From inside a worktree: the new one goes to the main checkout's folder and links its packages.
    const started = await wt(['add', 'team/new', 'old'], oldPath);
    expect(started.status, started.stderr).toBe(0);
    const newPath = join(worktrees, 'new');
    expect(started.stdout).toBe(`${newPath}\tteam/new\tlinked\n`);
    expect(readlinkSync(join(newPath, 'node_modules'))).toBe(join(repo.dir, 'node_modules'));
    expect(repo.git('rev-parse', 'team/new').stdout).toBe(repo.git('rev-parse', 'old').stdout);
  });
});

describe.concurrent('wt prune', () => {
  const guards = ['current', 'locked', 'changed', 'ignored', 'unmerged', 'recent'] as const;

  /**
   * One worktree per prune guard and one safe worktree, each made by `wt add` (so each has a
   * package link), plus one worktree whose folder is gone. The index and HEAD of each worktree
   * but `recent` are two days old.
   */
  async function pruneSetup() {
    const s = setup();
    const { repo, wt, worktrees } = s;
    repo.write('readme.txt', 'one\n');
    repo.git('add', 'readme.txt');
    repo.git('commit', '-q', '-m', 'readme');
    const path: Record<string, string> = {};
    for (const name of [...guards, 'safe', 'gone']) {
      const result = await wt(['add', `prune/${name}`]);
      expect(result.status, result.stderr).toBe(0);
      path[name] = join(worktrees, name);
    }
    repo.git('worktree', 'lock', path.locked);
    writeFileSync(join(path.changed, 'readme.txt'), 'two\n');
    mkdirSync(join(path.ignored, 'sim', 'out'), { recursive: true });
    writeFileSync(join(path.ignored, 'sim', 'out', 'run.jsonl'), '{}\n');
    writeFileSync(join(path.unmerged, 'readme.txt'), 'three\n');
    expect(repo.run('git', ['commit', '-q', '-am', 'not on main'], { cwd: path.unmerged }).status).toBe(0);
    // The ignored files that prune allows.
    mkdirSync(join(path.safe, 'dist'));
    writeFileSync(join(path.safe, 'dist', 'index.html'), '<p>\n');
    writeFileSync(join(path.safe, '.DS_Store'), '');
    rmSync(path.gone, { recursive: true, force: true });
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    for (const name of [...guards, 'safe']) {
      if (name === 'recent') continue;
      const gitDir = join(repo.dir, '.git', 'worktrees', name);
      for (const file of ['index', 'HEAD']) utimesSync(join(gitDir, file), twoDaysAgo, twoDaysAgo);
    }
    const prune = (args: string[] = []) => wt(['prune', ...args], path.current);
    /** Each output line as path -> [verdict, reason]. */
    const verdicts = (stdout: string) =>
      Object.fromEntries(stdout.trim().split('\n').map(line => { const [p, verdict, reason] = line.split('\t'); return [p, [verdict, reason]]; }));
    const listed = () => repo.git('worktree', 'list', '--porcelain').stdout;
    const branches = () => repo.git('branch', '--list').stdout.replace(/^[*+ ] /gm, '').split('\n').sort();
    return { ...s, path, prune, verdicts, listed, branches };
  }

  it('lists each worktree with a verdict and the reason, prunes the gone one, and removes nothing', async () => {
    const { repo, path, prune, verdicts, listed } = await pruneSetup();
    expect(listed()).toContain(path.gone);
    const result = await prune();
    expect(result.status, result.stderr).toBe(0);
    const v = verdicts(result.stdout);
    expect(Object.keys(v).sort()).toEqual([repo.dir, ...guards.map(n => path[n]), path.safe].sort());
    expect(v[repo.dir]).toEqual(['keep', 'main checkout']);
    expect(v[path.current]).toEqual(['keep', 'current worktree']);
    expect(v[path.locked]).toEqual(['keep', 'locked']);
    expect(v[path.changed]).toEqual(['keep', 'changes: readme.txt']);
    expect(v[path.ignored]).toEqual(['keep', 'ignored file: sim/out']);
    expect(v[path.unmerged]).toEqual(['keep', 'commits not on main']);
    expect(v[path.recent]).toEqual(['keep', 'index or HEAD changed in the last 24 hours']);
    expect(v[path.safe][0]).toBe('safe');
    // git worktree prune forgot the gone worktree; nothing else changed.
    expect(listed()).not.toContain(path.gone);
    for (const name of [...guards, 'safe']) expect(existsSync(path[name]), name).toBe(true);
    // A second dry run gives the same verdicts: the first one wrote no index.
    expect(verdicts((await prune()).stdout)).toEqual(v);
  });

  it('compares with origin/main when that ref exists, in both directions', async () => {
    const { repo, path, prune, verdicts } = await pruneSetup();
    // Work that only the local main holds is not on the remote: it stays.
    repo.git('update-ref', 'refs/remotes/origin/main', repo.git('rev-parse', 'main~1').stdout.trim());
    expect(verdicts((await prune()).stdout)[path.safe]).toEqual(['keep', 'commits not on main']);
    const head = repo.run('git', ['rev-parse', 'HEAD'], { cwd: path.unmerged }).stdout.trim();
    repo.git('update-ref', 'refs/remotes/origin/main', head);
    const v = verdicts((await prune()).stdout);
    expect(v[path.unmerged][0]).toBe('safe');
    expect(v[path.safe][0]).toBe('safe');
  });

  it('with --apply removes only the safe worktree and its link, and keeps every branch and the main packages', async () => {
    const { repo, path, prune, verdicts, listed, branches, mainPackages } = await pruneSetup();
    const branchesBefore = branches();
    const packagesBefore = mainPackages();
    const result = await prune(['--apply']);
    expect(result.status, result.stderr).toBe(0);
    const v = verdicts(result.stdout);
    expect(v[path.safe][0]).toBe('removed');
    for (const name of guards) expect(v[path[name]][0], name).toBe('keep');
    expect(existsSync(path.safe)).toBe(false);
    expect(listed()).not.toContain(path.safe);
    for (const name of guards) {
      expect(existsSync(path[name]), name).toBe(true);
      expect(listed()).toContain(path[name]);
    }
    expect(branches()).toEqual(branchesBefore);
    expect(branches()).toContain('prune/safe');
    expect(mainPackages()).toEqual(packagesBefore);
    expect(repo.git('status', '--porcelain').stdout).toBe('');
  });
});

describe.concurrent('installation guard', () => {
  /** Exercise the normal test entry point in a second process with this fixture as its checkout. */
  const guard = (repo: Repo, checkout: string) =>
    runAsync('npm', ['test'], { cwd: repoRoot, env: { ...repo.env, KINGDOWN_TEST_NO_TYPECHECK: '1', INSTALL_GUARD_CHECKOUT: checkout, KINGDOWN_TEST_FILE: 'tools/install-guard.test.ts' } }); // a shard's file filter must not hide the guard

  it('fails in a linked worktree with a changed lock file and names wt add <path>', async () => {
    const { repo, wt, worktrees } = setup();
    await wt(['add', 'feature/three']);
    const path = join(worktrees, 'three');
    writeFileSync(join(path, 'package-lock.json'), '{ "lock": 4 }\n');
    const result = await guard(repo, path);
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain(`wt add ${path}`);
  });

  it('passes in the main checkout and in a linked worktree with an equal lock file', async () => {
    const { repo, wt, worktrees } = setup();
    await wt(['add', 'feature/four']);
    for (const checkout of [repo.dir, join(worktrees, 'four')]) {
      const result = await guard(repo, checkout);
      expect(result.status, result.stdout + result.stderr).toBe(0);
    }
  });
});

describe.concurrent('wt serve', () => {
  const target = (repo: Repo) => join(repo.dir, '.claude', 'preview-target');

  it('stops with a reason when the target file is missing', async () => {
    const { repo, wt } = setup();
    const result = await wt(['serve']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toBe(`wt: no target file: ${target(repo)}\n`);
  });

  /** A stub Vite in the main package folder (so in each linked worktree) that logs its folder and arguments. */
  function stubVite(repo: Repo) {
    const log = join(repo.root, 'vite.log');
    const vite = join(repo.dir, 'node_modules', '.bin', 'vite');
    writeFileSync(vite, `#!/bin/sh\necho "$(pwd -P) $*" >> "${log}"\n`);
    chmodSync(vite, 0o755);
    return () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  }

  it('runs the named worktree\'s own Vite on 127.0.0.1, by name and by absolute path, on PORT', async () => {
    const { repo, wt, worktrees } = setup();
    const viteCalls = stubVite(repo);
    await wt(['add', 'feature/five']);
    const path = join(worktrees, 'five');
    repo.write('.claude/preview-target', 'five\n');
    const byName = repo.run(script, ['serve'], { env: { PATH: `${join(repo.root, 'bin')}:${repo.env.PATH}`, PORT: '' } });
    expect(byName.status, byName.stderr).toBe(0);
    // Paths in this repository hold spaces.
    const spaced = join(repo.root, 'a worktree');
    repo.git('worktree', 'add', '-q', '-b', 'spaced', spaced);
    await wt(['add', spaced]);
    writeFileSync(target(repo), `  ${spaced}  \n`);
    const byPath = repo.run(script, ['serve'], { env: { PATH: `${join(repo.root, 'bin')}:${repo.env.PATH}`, PORT: '5199' } });
    expect(byPath.status, byPath.stderr).toBe(0);
    expect(viteCalls()).toEqual([
      `${path} ${path} --host 127.0.0.1 --port 5177 --strictPort`,
      `${spaced} ${spaced} --host 127.0.0.1 --port 5199 --strictPort`,
    ]);
  });

  it('stops with a reason when the target names no worktree of this repository', async () => {
    const { repo, wt, worktrees } = setup();
    const other = tempRepo({ hooks: false });
    repos.push(other);
    const cases: [string, string][] = [
      ['ghost', `${join(worktrees, 'ghost')} is not a folder`],
      [join(repo.root, 'bin'), `${join(repo.root, 'bin')} is not the top of a worktree`],
      [other.dir, `${other.dir} is a worktree of another repository`],
    ];
    for (const [name, reason] of cases) {
      repo.write('.claude/preview-target', `${name}\n`);
      const result = await wt(['serve']);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toBe(`wt: ${reason}\n`);
    }
  });

  it('stops with a reason when the named worktree has no node_modules', async () => {
    const { repo, wt } = setup();
    const bare = join(repo.root, 'bare');
    repo.git('worktree', 'add', '-q', '-b', 'bare', bare);
    repo.write('.claude/preview-target', `${bare}\n`);
    const result = await wt(['serve']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toBe(`wt: ${bare} has no node_modules; run: wt add "${bare}"\n`);
  });

  it('git ignores the target file and the previews folder', () => {
    const { repo } = setup();
    repo.write('.claude/preview-target', 'five\n');
    repo.write('sim/out/previews/index.html', '<p>preview</p>\n');
    expect(repo.git('status', '--porcelain').stdout).toBe('');
  });
});
