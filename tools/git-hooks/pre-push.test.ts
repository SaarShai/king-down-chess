import { runAsync } from '../lib/test-process';
// Git-hook test for pre-push (checks-and-hooks/04). Each case drives the real hook through a real
// `git push` from a temporary repository to its bare remote.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000, maxConcurrency: 3 }); // each case runs real git and node processes; under load one takes more than vitest's 5 s
import { tempRepo } from '../lib/temp-repo.mjs';

type Repo = ReturnType<typeof tempRepo>;
type Call = { name: string; args: string[]; stdin: string; git: string[] };

const repos: Repo[] = [];
afterAll(() => { while (repos.length) repos.pop()!.cleanup(); });

/** A temporary repository whose main holds one commit on the remote (pushed past the hooks). */
let seed: Repo;
beforeAll(() => {
  seed = tempRepo();
  seed.write('README.md', 'seed\n');
  commit(seed, 'seed');
  expect(seed.git('push', '-q', '--no-verify', 'origin', 'main').status).toBe(0);
});
afterAll(() => seed?.cleanup());
const make = () => {
  const repo = tempRepo({ template: seed.root });
  repos.push(repo);
  return repo;
};
/** Commits every change in the work tree; the commit skips the hooks, so that only pre-push logs calls. */
const commit = (repo: Repo, message = 'change') => {
  repo.git('add', '-A');
  const result = repo.git('commit', '-q', '--no-verify', '-m', message);
  expect(result.status, result.stderr).toBe(0);
  return repo.git('rev-parse', 'HEAD').stdout.trim();
};
/** Changes one file and commits it. `git add -f` also takes the files that tempRepo() excludes (the hooks, the package file). */
const change = (repo: Repo, path: string) => {
  repo.write(path, path === 'package.json'
    ? JSON.stringify({ ...JSON.parse(repo.read(path)), description: String(Math.random()) })
    : `${path} ${Math.random()}\n`);
  repo.git('add', '-f', path);
  return commit(repo, `change ${path}`);
};
const calls = (repo: Repo): Call[] =>
  repo.exists('.fixture/calls.jsonl') ? repo.read('.fixture/calls.jsonl').trim().split('\n').map(line => JSON.parse(line)) : [];
const remoteHead = (repo: Repo, branch: string) => repo.git('--git-dir', repo.remote, 'rev-parse', '-q', '--verify', `refs/heads/${branch}`).stdout.trim();

const pushRefs = (repo: Repo, ...args: string[]) => runAsync('git', ['push', ...args], { cwd: repo.dir, env: repo.env });

describe('pre-push', () => {
  it.concurrent('story 3: a push runs only the gate and reaches the remote', async () => {
    const repo = make();
    const head = change(repo, 'docs/a.md');
    const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
    expect(push.status, push.stderr).toBe(0);
    expect(calls(repo).map(c => c.name)).toEqual(['gate']);
    expect(remoteHead(repo, 'feature')).toBe(head);
  });

  it.concurrent('story 3: a failing package test script does not run during a push', async () => {
    const repo = make();
    const head = change(repo, 'docs/a.md');
    repo.write('.fixture/test.fail', 'the suite must not run\n');
    const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
    expect(push.status, push.stderr).toBe(0);
    expect(calls(repo).map(c => c.name)).toEqual(['gate']);
    expect(remoteHead(repo, 'feature')).toBe(head);
  });

  it.concurrent('story 9: the gate gets `push`, the remote name, the URL and git\'s stdin lines', async () => {
    const repo = make();
    const base = repo.git('rev-parse', 'HEAD').stdout.trim();
    const head = change(repo, 'docs/a.md');
    expect((await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature', 'HEAD:refs/heads/main')).status).toBe(0);
    const [gate] = calls(repo);
    expect(calls(repo)).toHaveLength(1);
    expect(gate.args).toEqual(['push', 'origin', repo.remote]);
    expect(gate.stdin.trim().split('\n').sort()).toEqual([
      `HEAD ${head} refs/heads/feature ${'0'.repeat(40)}`,
      `HEAD ${head} refs/heads/main ${base}`,
    ]);
    expect(gate.git).toEqual(expect.arrayContaining(['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_SYSTEM']));
  });

  it.concurrent('story 9: a gate that exits 1 refuses the push, and its stderr shows', async () => {
    const repo = make();
    change(repo, 'docs/a.md');
    repo.write('.fixture/gate.fail', 'gate: secret: the value of KAGGLE_KEY is in docs/a.md\n');
    const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
    expect(push.status).not.toBe(0);
    expect(push.stderr).toContain('gate: secret: the value of KAGGLE_KEY is in docs/a.md');
    expect(push.stderr).toContain('repo gate refused the push');
    expect(remoteHead(repo, 'feature')).toBe('');
  });

  it.concurrent('story 9: a package with no gate script refuses and says that the gate is missing', async () => {
    const repo = make();
    change(repo, 'docs/a.md');
    const pkg = JSON.parse(repo.read('package.json'));
    delete pkg.scripts.gate;
    repo.write('package.json', JSON.stringify(pkg));
    const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
    expect(push.status).not.toBe(0);
    expect(push.stderr).toMatch(/gate is missing/);
  });

  it.concurrent('a branch deletion pushes without a gate run', async () => {
    const repo = make();
    expect((await pushRefs(repo, '-q', '--no-verify', 'origin', 'HEAD:refs/heads/old')).status).toBe(0);
    repo.write('.fixture/test.fail', 'the test must not run\n');
    const push = await pushRefs(repo, 'origin', '--delete', 'old');
    expect(push.status, push.stderr).toBe(0);
    expect(calls(repo)).toEqual([]);
    expect(remoteHead(repo, 'old')).toBe('');
  });

  it.concurrent('a push of a commit that is not HEAD passes through the gate', async () => {
    const repo = make();
    const head = change(repo, 'docs/a.md');
    expect(repo.git('branch', 'other').status).toBe(0);
    change(repo, 'docs/b.md');
    const push = await pushRefs(repo, 'origin', 'other');
    expect(push.status, push.stderr).toBe(0);
    expect(calls(repo).map(c => c.name)).toEqual(['gate']);
    expect(remoteHead(repo, 'other')).toBe(head);
  });

  it.concurrent.each([false, true])('a push with a tracked edit passes through the gate (staged: %s)', async staged => {
    const repo = make();
    const head = change(repo, 'docs/a.md');
    repo.write('README.md', 'changed, not committed\n');
    if (staged) expect(repo.git('add', 'README.md').status).toBe(0);
    const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
    expect(push.status, push.stderr).toBe(0);
    expect(calls(repo).map(c => c.name)).toEqual(['gate']);
    expect(remoteHead(repo, 'feature')).toBe(head);
  });

  it.concurrent('an untracked file does not refuse the push', async () => {
    const repo = make();
    change(repo, 'docs/a.md');
    repo.write('scratch.txt', 'untracked\n');
    const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
    expect(push.status, push.stderr).toBe(0);
  });

  describe('story 4: a direct push to main', () => {
    const protectedFiles = ['src/a.ts', 'public/a.txt', 'index.html', 'package.json', 'package-lock.json',
      'docs/RULES.md', 'docs/MATRIX.md', 'docs/QUEUE.md', 'docs/gameplay/DECISIONS.md', 'docs/balance/evidence/study.json',
      'supabase/migrations/a.sql', '.githooks/a.txt', '.claude/settings.json', 'tools/a.mjs', 'plugin-deploy/runtime-role.sql', 'vercel.json'];

    it.concurrent.each(protectedFiles)('that changes %s is refused, and the output names the path and the fix', async path => {
      const repo = make();
      const base = remoteHead(repo, 'main');
      change(repo, 'docs/a.md');
      change(repo, path);
      const push = await pushRefs(repo, 'origin', 'main');
      expect(push.status).not.toBe(0);
      expect(push.stderr).toContain(`    ${path}\n`);
      expect(push.stderr).not.toContain('docs/a.md');
      expect(push.stderr).toMatch(/git switch -c <branch>/);
      expect(push.stderr).toMatch(/pull request into main/);
      expect(calls(repo)).toEqual([]);
      expect(remoteHead(repo, 'main')).toBe(base);
    });

    it.concurrent('that renames a file out of src/ is refused', async () => {
      const repo = make();
      change(repo, 'src/a.ts');
      expect((await pushRefs(repo, '-q', '--no-verify', 'origin', 'main')).status).toBe(0);
      expect(repo.git('mv', 'src/a.ts', 'a.ts').status).toBe(0);
      commit(repo, 'move');
      const push = await pushRefs(repo, 'origin', 'main');
      expect(push.status).not.toBe(0);
      expect(push.stderr).toContain('    src/a.ts\n');
    });

    it.concurrent('that changes only docs passes, after the gate', async () => {
      const repo = make();
      const head = change(repo, 'docs/a.md');
      change(repo, 'TASKS.md');
      const push = await pushRefs(repo, 'origin', 'main');
      expect(push.status, push.stderr).toBe(0);
      expect(calls(repo).map(c => c.name)).toEqual(['gate']);
      expect(remoteHead(repo, 'main')).not.toBe(head);
      expect(remoteHead(repo, 'main')).toBe(repo.git('rev-parse', 'HEAD').stdout.trim());
    });

    it.concurrent('a push of src/ to a branch passes, after the gate', async () => {
      const repo = make();
      change(repo, 'src/a.ts');
      const push = await pushRefs(repo, 'origin', 'HEAD:refs/heads/feature');
      expect(push.status, push.stderr).toBe(0);
      expect(calls(repo).map(c => c.name)).toEqual(['gate']);
    });
  });

  it.concurrent('story 5: a push to main with no known remote head is refused with "fetch first"', async () => {
    const repo = make();
    const clone = `${repo.root}/clone`;
    expect(repo.git('clone', '-q', repo.remote, clone).status).toBe(0);
    const inClone = (...args: string[]) => repo.run('git', args, { cwd: clone });
    inClone('config', 'user.name', 'Other');
    inClone('config', 'user.email', 'other@example.invalid');
    repo.run('sh', ['-c', 'echo other > other.md'], { cwd: clone });
    inClone('add', 'other.md');
    expect(inClone('commit', '-q', '-m', 'other').status).toBe(0);
    expect(inClone('push', '-q', 'origin', 'main').status).toBe(0);

    change(repo, 'docs/a.md');
    const push = await pushRefs(repo, 'origin', 'main');
    expect(push.status).not.toBe(0);
    expect(push.stderr).toContain('fetch first');
    expect(push.stderr).toContain('git fetch origin');
    expect(calls(repo)).toEqual([]);
  });

  it.concurrent('story 5: a push to a main that the remote does not have is refused with "fetch first"', async () => {
    const repo = tempRepo();
    repos.push(repo);
    change(repo, 'docs/a.md');
    const push = await pushRefs(repo, 'origin', 'main');
    expect(push.status).not.toBe(0);
    expect(push.stderr).toContain('fetch first');
    expect(remoteHead(repo, 'main')).toBe('');
  });
});
