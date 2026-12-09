import { runAsync } from './lib/test-process';
// Repo gate test (secrets-and-public-gates/04 to 07): the size, private and secret rules in
// `staged` and `push` mode, and the secret scan of `history` mode. Each commit case drives the
// real pre-commit hook through `git commit`, and each push case drives the real pre-push hook
// through `git push`, in a temporary repository with a bare remote. The package `gate` script starts the real gate.
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000, maxConcurrency: 3 }); // each case runs real git and node processes; under load one takes more than vitest's 5 s
import { tempRepo } from './lib/temp-repo.mjs';

const gatePath = join(import.meta.dirname, 'gate.mjs');
const big = 3 * 1024 * 1024;
type Repo = ReturnType<typeof tempRepo>;

const repos: Repo[] = [];
afterAll(() => { while (repos.length) repos.pop()!.cleanup(); });
/**
 * A temporary repository whose pre-commit hook starts the real gate. Its own checkout and HOME
 * hold the fake sources, so no case reads the real secrets.
 */
function configureGate(repo: Repo) {
  const pkg = JSON.parse(repo.read('package.json'));
  pkg.scripts.gate = `node "${gatePath}"`;
  repo.write('package.json', JSON.stringify(pkg));
}
const make = (template?: string) => {
  const repo = tempRepo({ template });
  repos.push(repo);
  if (!template) configureGate(repo);
  return repo;
};
const commit = (repo: Repo, message: string, ...paths: string[]) => {
  repo.git('add', ...paths);
  return runAsync('git', ['commit', '-q', '-m', message], { cwd: repo.dir, env: repo.env });
};
const lines = (text: string, word: string) => text.split('\n').filter(line => line.includes(word));

describe('size rule through the real pre-commit hook', () => {
  it.concurrent('refuses a commit that adds a 3 MB file, with one line that names the rule and the path', async () => {
    const repo = make();
    repo.write('media/big.bin', 'x'.repeat(big));
    const result = await commit(repo, 'add big', 'media/big.bin');
    expect(result.status).not.toBe(0);
    expect(repo.git('rev-parse', '--verify', '-q', 'HEAD').status).not.toBe(0);
    const faults = lines(result.stderr, 'gate: size:');
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain('media/big.bin');
    expect(faults[0]).toContain('index');
  });
});

describe('size allowlist', () => {
  it.concurrent('lets the same commit pass when the allowlist holds the path and a reason', async () => {
    const repo = make();
    repo.write('tools/gate/size-allowlist.txt', '# comment\n\nmedia/big.bin  a test video, approved\n');
    repo.write('media/big.bin', 'x'.repeat(big));
    const result = await commit(repo, 'add big', 'media/big.bin', 'tools/gate/size-allowlist.txt');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
  });
});

describe('gate faults give exit 2 and one fault line', () => {
  const gate = (repo: Repo, ...args: string[]) => repo.run('node', [gatePath, ...args]);
  const oneFault = (result: { status: number | null, stdout: string, stderr: string }) => {
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toMatch(/^gate: fault: /);
  };

  it('an allowlist line with no reason', () => {
    const repo = make();
    repo.write('tools/gate/size-allowlist.txt', 'media/ok.bin a reason\nmedia/big.bin\n');
    const result = gate(repo, 'staged');
    oneFault(result);
    expect(result.stderr).toContain('line 2');
    expect(result.stderr).toContain('media/big.bin');
  });

  it('an unknown mode, and no mode', () => {
    const repo = make();
    oneFault(gate(repo, 'sideways'));
    expect(gate(repo, 'sideways').stderr).toContain('unknown mode "sideways"');
    oneFault(gate(repo));
  });

  it('a corrupt input: the index names an object that git does not have', () => {
    const repo = make();
    const ghost = 'deadbeef'.repeat(5);
    expect(repo.git('update-index', '--add', '--info-only', '--cacheinfo', `100644,${ghost},ghost.bin`).status).toBe(0);
    const result = gate(repo, 'staged');
    oneFault(result);
    expect(result.stderr).toContain('gate: fault: index: ghost.bin: ');
  });

  it('exit 0 gives no output', () => {
    const repo = make();
    repo.write('a.txt', 'a\n');
    repo.git('add', 'a.txt');
    expect(gate(repo, 'staged')).toEqual({ status: 0, stdout: '', stderr: '' });
  });
});

describe('the gate reads only added and changed files', () => {
  /** Commits a large file past the hooks, as a file that is already on origin. */
  const withBigFile = () => {
    const repo = make();
    repo.write('media/big.bin', 'x'.repeat(big));
    repo.git('add', 'media/big.bin');
    expect(repo.git('commit', '-q', '--no-verify', '-m', 'old big file').status).toBe(0);
    return repo;
  };

  it.concurrent('passes a commit that changes only a small file while a large file stays in the tree', async () => {
    const repo = withBigFile();
    repo.write('notes.txt', 'small\n');
    const result = await commit(repo, 'small change', 'notes.txt');
    expect(result.status, result.stderr).toBe(0);
    expect(repo.git('ls-files', 'media/big.bin').stdout.trim()).toBe('media/big.bin');
  });

  it.concurrent('refuses a commit that changes a large file that is not on the allowlist', async () => {
    const repo = withBigFile();
    repo.write('media/big.bin', 'y'.repeat(big));
    const result = await commit(repo, 'change big', 'media/big.bin');
    expect(result.status).not.toBe(0);
    expect(lines(result.stderr, 'gate: size: index: media/big.bin: ')).toHaveLength(1);
  });
});

describe('the size allowlist of this repository', () => {
  const root = join(import.meta.dirname, '..');
  const text = readFileSync(join(root, 'tools/gate/size-allowlist.txt'), 'utf8');
  const entries = text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
    .map(line => { const [path, ...reason] = line.split(/\s+/); return { path, reason: reason.join(' ') }; });

  it('holds the Workshop media and balance dataset, each with a reason', () => {
    expect(entries.map(e => e.path)).toEqual(expect.arrayContaining([
      'docs/balance/measurements.json',
      'docs/visual-design/workshop/figure-samples-2026-10-06/fast-minimal.png',
      'docs/visual-design/workshop/figure-samples-2026-10-06/mixed-archer-face.png',
      'docs/visual-design/workshop/figure-samples-2026-10-06/mixed-minimal.png',
      'docs/visual-design/workshop/figure-samples-2026-10-06/mixed.png',
      'docs/visual-design/workshop/figure-samples-2026-10-06/strong-minimal.png',
      'docs/visual-design/workshop/motion-desktop.webm',
      'docs/visual-design/workshop/motion-phone.webm',
    ]));
    for (const entry of entries) expect(entry.reason, entry.path).not.toBe('');
  });

  it('has no stale line: each listed path exists in the tree and is over 2,000,000 bytes', () => {
    for (const { path } of entries) {
      expect(existsSync(join(root, path)), `${path} is not in the tree`).toBe(true);
      expect(statSync(join(root, path)).size, path).toBeGreaterThan(2_000_000);
    }
  });
});

/** Commits past the hooks, so that only the push meets the gate. `git add -f` also takes ignored files. */
const commitPast = (repo: Repo, message: string, ...paths: string[]) => {
  if (paths.length) expect(repo.git('add', '-f', ...paths).status).toBe(0);
  const result = repo.git('commit', '-q', '--no-verify', '-m', message);
  expect(result.status, result.stderr).toBe(0);
  return repo.git('rev-parse', 'HEAD').stdout.trim();
};
/** Pushes through the real pre-push hook. GATE_TRACE collects the paths that the gate reads. */
const push = (repo: Repo, ...refspecs: string[]) =>
  runAsync('git', ['push', 'origin', ...refspecs], { cwd: repo.dir, env: { ...repo.env, GATE_TRACE: join(repo.root, 'trace.txt') } });
const traced = (repo: Repo) => {
  const file = join(repo.root, 'trace.txt');
  const paths = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  repo.run('rm', ['-f', file]);
  return paths;
};
const remoteHead = (repo: Repo, branch: string) =>
  repo.git('--git-dir', repo.remote, 'rev-parse', '-q', '--verify', `refs/heads/${branch}`).stdout.trim();
/** The commit id as the gate prints it. */
const short = (sha: string) => sha.slice(0, 12);
/** A temporary repository whose main holds one commit on the remote. */
let seed: Repo;
beforeAll(() => {
  seed = tempRepo();
  configureGate(seed);
  seed.write('README.md', 'seed\n');
  commitPast(seed, 'seed', 'README.md');
  expect(seed.git('push', '-q', '--no-verify', 'origin', 'main').status).toBe(0);
});
afterAll(() => seed?.cleanup());
const seeded = () => make(seed.root);

describe('push mode: the size rule through the real pre-push hook', () => {
  it.concurrent('refuses a push of a 3 MB file without an allowlist line', async () => {
    const repo = seeded();
    repo.write('media/big.bin', 'x'.repeat(big));
    const sha = commitPast(repo, 'add big', 'media/big.bin');
    const result = await push(repo, 'HEAD:refs/heads/feature');
    expect(result.status).not.toBe(0);
    const faults = lines(result.stderr, 'gate: ');
    expect(faults).toHaveLength(1);
    expect(faults[0]).toMatch(new RegExp(`^gate: size: ${short(sha)}: media/big\\.bin: `));
    expect(remoteHead(repo, 'feature')).toBe('');
  });

  it.concurrent('passes the same push when the pushed commit holds the allowlist line', async () => {
    const repo = seeded();
    repo.write('media/big.bin', 'x'.repeat(big));
    repo.write('tools/gate/size-allowlist.txt', 'media/big.bin  a test video, approved\n');
    const sha = commitPast(repo, 'add big', 'media/big.bin', 'tools/gate/size-allowlist.txt');
    const result = await push(repo, 'HEAD:refs/heads/feature');
    expect(result.status, result.stderr).toBe(0);
    expect(lines(result.stderr, 'gate: ')).toEqual([]);
    expect(remoteHead(repo, 'feature')).toBe(sha);
  });
});

describe('private rule', () => {
  it.concurrent('push: a transcript that one commit adds and a later commit deletes refuses the push; the fault names the first commit', async () => {
    const repo = seeded();
    repo.write('docs/claude-recovery/session.md', 'a transcript\n');
    const added = commitPast(repo, 'add transcript', 'docs/claude-recovery/session.md');
    expect(repo.git('rm', '-q', 'docs/claude-recovery/session.md').status).toBe(0);
    const deleted = commitPast(repo, 'delete transcript');
    const result = await push(repo, 'HEAD:refs/heads/feature');
    expect(result.status).not.toBe(0);
    const faults = lines(result.stderr, 'gate: ');
    expect(faults).toHaveLength(1);
    expect(faults[0]).toMatch(new RegExp(`^gate: private: ${short(added)}: docs/claude-recovery/session\\.md: `));
    expect(result.stderr).not.toContain(short(deleted));
    expect(remoteHead(repo, 'feature')).toBe('');
  });

  /** A repository that ignores the art source folder except its manifest, as this repository does. */
  const withIgnores = () => {
    const repo = seeded();
    repo.write('.gitignore', '/.secrets/\n/art-src/*\n!/art-src/MANIFEST.md\n');
    repo.write('art-src/MANIFEST.md', '# Art sources\n');
    commitPast(repo, 'ignore rules and manifest', '.gitignore', 'art-src/MANIFEST.md');
    expect(repo.git('push', '-q', '--no-verify', 'origin', 'main').status).toBe(0);
    repo.write('.secrets/kaggle.json', '{}\n');
    repo.write('art-src/workshop/king.png', 'png\n');
    return repo;
  };

  it('staged: a file in the secrets folder and a forced art source file each refuse the commit', () => {
    const repo = withIgnores();
    expect(repo.git('add', 'art-src/workshop/king.png').status).not.toBe(0);
    for (const path of ['.secrets/kaggle.json', 'art-src/workshop/king.png']) {
      expect(repo.git('add', '-f', path).status).toBe(0);
      const result = repo.git('commit', '-q', '-m', `add ${path}`);
      expect(result.status).not.toBe(0);
      const faults = lines(result.stderr, 'gate: ');
      expect(faults).toHaveLength(1);
      expect(faults[0]).toContain(`gate: private: index: ${path}: `);
      expect(repo.git('rm', '-q', '--cached', path).status).toBe(0);
    }
  });

  it.concurrent('push: a file in the secrets folder and a forced art source file refuse the push', async () => {
    const repo = withIgnores();
    const secret = commitPast(repo, 'add secret', '.secrets/kaggle.json');
    const art = commitPast(repo, 'add art', 'art-src/workshop/king.png');
    const result = await push(repo, 'HEAD:refs/heads/feature');
    expect(result.status).not.toBe(0);
    expect(lines(result.stderr, 'gate: ')).toEqual([
      expect.stringContaining(`gate: private: ${short(secret)}: .secrets/kaggle.json: `),
      expect.stringContaining(`gate: private: ${short(art)}: art-src/workshop/king.png: `),
    ]);
  });

  it.concurrent('passes an edit of the art manifest and a file in a research context-recovery folder, at commit and at push', async () => {
    const repo = withIgnores();
    repo.write('art-src/MANIFEST.md', '# Art sources\n\nOne more line.\n');
    repo.write('docs/research/m1-results/x-context-recovery/notes.md', 'notes\n');
    const result = await commit(repo, 'manifest and research', 'art-src/MANIFEST.md', 'docs/research/m1-results/x-context-recovery/notes.md');
    expect(result.status, result.stderr).toBe(0);
    const pushed = await push(repo, 'HEAD:refs/heads/feature');
    expect(pushed.status, pushed.stderr).toBe(0);
    expect(remoteHead(repo, 'feature')).toBe(repo.git('rev-parse', 'HEAD').stdout.trim());
  });

  it.concurrent('passes a commit and a push that delete transcript files', async () => {
    const repo = seeded();
    repo.write('docs/claude-recovery/a.md', 'a\n');
    repo.write('docs/cursor-recovery/b.md', 'b\n');
    commitPast(repo, 'old transcripts', 'docs/claude-recovery/a.md', 'docs/cursor-recovery/b.md');
    expect(repo.git('push', '-q', '--no-verify', 'origin', 'main').status).toBe(0);
    expect(repo.git('rm', '-q', '-r', 'docs/claude-recovery', 'docs/cursor-recovery').status).toBe(0);
    const result = repo.git('commit', '-q', '-m', 'transcripts leave the tree');
    expect(result.status, result.stderr).toBe(0);
    const pushed = await push(repo, 'HEAD:refs/heads/feature');
    expect(pushed.status, pushed.stderr).toBe(0);
  });
});

describe('push mode reads only what origin does not reach', () => {
  it.concurrent('reads no file of a commit that origin already reaches, and passes a branch deletion in the same push', async () => {
    const repo = seeded();
    repo.write('a.txt', 'a\n');
    commitPast(repo, 'a', 'a.txt');
    expect((await push(repo, 'HEAD:refs/heads/feature')).status).toBe(0);
    expect(traced(repo)).toEqual(['a.txt']);

    expect((await push(repo, 'HEAD:refs/heads/copy')).status).toBe(0);
    expect(traced(repo)).toEqual([]);

    repo.write('b.txt', 'b\n');
    const head = commitPast(repo, 'b', 'b.txt');
    const result = await push(repo, 'HEAD:refs/heads/feature', ':refs/heads/copy');
    expect(result.status, result.stderr).toBe(0);
    expect(traced(repo)).toEqual(['b.txt']);
    expect(remoteHead(repo, 'feature')).toBe(head);
    expect(remoteHead(repo, 'copy')).toBe('');
  });

  it.concurrent('reads no file that a merge takes from a branch that origin holds', async () => {
    const repo = seeded();
    expect(repo.git('switch', '-q', '-c', 'side').status).toBe(0);
    repo.write('c.txt', 'c\n');
    commitPast(repo, 'c', 'c.txt');
    expect(repo.git('push', '-q', '--no-verify', 'origin', 'side').status).toBe(0);
    expect(repo.git('switch', '-q', 'main').status).toBe(0);
    repo.write('d.txt', 'd\n');
    commitPast(repo, 'd', 'd.txt');
    expect(repo.git('merge', '-q', '--no-edit', '--no-verify', 'side').status).toBe(0);
    const result = await push(repo, 'HEAD:refs/heads/feature');
    expect(result.status, result.stderr).toBe(0);
    expect(traced(repo)).toEqual(['d.txt']);
  });

  it('a pushed object that git does not have gives exit 2 and one fault line', () => {
    const repo = seeded();
    const result = repo.run('node', [gatePath, 'push', 'origin', repo.remote],
      { input: `refs/heads/main ${'ab'.repeat(20)} refs/heads/main ${'0'.repeat(40)}\n` });
    expect(result.status).toBe(2);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toMatch(/^gate: fault: /);
  });
});

// A push case runs the fixture hooks and git several times; under load this takes over 5 s.
describe('secret rule', () => {
  /** A fake secret value; each case makes new ones. */
  const fake = () => `fake-${randomUUID()}`;
  /**
   * Writes fake secret sources: `files` go into the temporary checkout's secrets folder,
   * `key` into the Typesafe key file.
   */
  const sources = (repo: Repo, files: Record<string, string>, key?: string) => {
    const folder = join(repo.dir, '.secrets');
    mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    if (key !== undefined) {
      const config = join(repo.env.HOME, '.config', 'typesafe');
      mkdirSync(config, { recursive: true });
      writeFileSync(join(config, 'key'), key);
    }
    return folder;
  };
  /** Asserts that no output holds a value. */
  const silent = (result: { stdout: string, stderr: string }, ...values: string[]) => {
    for (const value of values) {
      expect(result.stdout.includes(value), 'stdout holds the value').toBe(false);
      expect(result.stderr.includes(value), 'stderr holds the value').toBe(false);
    }
  };
  const refused = (repo: Repo, result: { status: number | null, stdout: string, stderr: string }, expected: string[], ...values: string[]) => {
    expect(result.status).not.toBe(0);
    expect(lines(result.stderr, 'gate: ')).toEqual(expected.map(start => expect.stringMatching(new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))));
    expect(remoteHead(repo, 'feature')).toBe('');
    silent(result, ...values);
  };

  describe('source overrides', () => {
    const names = ['GATE_SECRETS_DIR', 'GATE_TYPESAFE_KEY'];
    const fault = (name: string) => `gate: fault: ${name} is not allowed; secret sources are fixed`;

    for (const hook of ['commit', 'push']) {
      it.each([names.slice(0, 1), names.slice(1), names].map(overrides => ({ overrides })))(`${hook}: refuses source overrides $overrides`, ({ overrides }) => {
        const repo = seeded();
        const value = fake();
        sources(repo, overrides.includes(names[0]) ? { token: value } : {}, overrides.includes(names[1]) ? value : undefined);
        const empty = join(repo.root, 'empty-sources');
        mkdirSync(empty);
        const env = Object.fromEntries(overrides.map(name => [name, name === names[0] ? empty : join(empty, 'missing-key')]));
        repo.write('leak.txt', value);
        let result;
        const before = repo.git('rev-parse', 'HEAD').stdout;
        if (hook === 'commit') {
          expect(repo.git('add', 'leak.txt').status).toBe(0);
          result = repo.run('git', ['commit', '-q', '-m', 'synthetic secret'], { env });
        } else {
          commitPast(repo, 'synthetic secret', 'leak.txt');
          result = repo.run('git', ['push', 'origin', 'HEAD:refs/heads/feature'], { env });
        }
        expect(result.status).not.toBe(0);
        if (hook === 'commit') expect(repo.git('rev-parse', 'HEAD').stdout).toBe(before);
        else expect(remoteHead(repo, 'feature')).toBe('');
        expect(lines(result.stderr, 'gate: ')).toEqual([fault(overrides[0])]);
        silent(result, value, ...Object.values(env));
      });
    }

    for (const name of names) {
      it.each(['', 'missing-source'])(`refuses ${name}=%j before it reads a source`, value => {
        const repo = make();
        const token = fake();
        sources(repo, { 'invalid.json': `{"token":"${token}"` });
        repo.write('notes.txt', 'notes\n');
        expect(repo.git('add', 'notes.txt').status).toBe(0);
        const result = repo.run('node', [gatePath, 'staged'], { env: { [name]: value } });
        expect(result.status).toBe(2);
        expect(result.stdout).toBe('');
        expect(result.stderr.trim()).toBe(fault(name));
        silent(result, token);
      });
    }
  });

  it.concurrent('push: a value in a text file, in a binary file and in a commit message each refuse the push', async () => {
    const repo = seeded();
    const token = fake(), key = fake();
    sources(repo, { kaggle_api_token: `${token}\n` }, `  ${key}\n`);
    repo.write('notes.txt', `the token is ${token} here\n`);
    const text = commitPast(repo, 'notes', 'notes.txt');
    mkdirSync(join(repo.dir, 'media'));
    writeFileSync(join(repo.dir, 'media/blob.bin'), Buffer.concat([Buffer.from([0, 0xff, 0xfe, 0x80]), Buffer.from(key), Buffer.from([0xc3, 0x28, 0])]));
    const binary = commitPast(repo, 'binary', 'media/blob.bin');
    repo.write('c.txt', 'c\n');
    const message = commitPast(repo, `a message with ${token}`, 'c.txt');
    const result = await push(repo, 'HEAD:refs/heads/feature');
    refused(repo, result, [
      `gate: secret: ${short(text)}: notes.txt: .secrets/kaggle_api_token`,
      `gate: secret: ${short(binary)}: media/blob.bin: typesafe key`,
      `gate: secret: ${short(message)}: message: .secrets/kaggle_api_token`,
    ], token, key);
  });

  it.concurrent('push: a value that one commit adds and a later commit removes refuses the push; the fault names the first commit', async () => {
    const repo = seeded();
    const token = fake();
    sources(repo, { kaggle_api_token: token });
    repo.write('notes.txt', `${token}\n`);
    const added = commitPast(repo, 'add', 'notes.txt');
    repo.write('notes.txt', 'clean\n');
    const cleaned = commitPast(repo, 'clean', 'notes.txt');
    const result = await push(repo, 'HEAD:refs/heads/feature');
    refused(repo, result, [`gate: secret: ${short(added)}: notes.txt: .secrets/kaggle_api_token`], token);
    expect(result.stderr).not.toContain(short(cleaned));
  });

  it.concurrent('push: a JSON value under a key such as username passes; values under secretapikey and token refuse', async () => {
    const repo = seeded();
    const user = fake(), apikey = fake(), token = fake();
    sources(repo, {
      'porkbun_api.json': JSON.stringify({ username: user, secretapikey: apikey }),
      'oauth.json': JSON.stringify({ app: { Token: token, url: 'https://example.invalid' }, retries: 3 }),
    });
    repo.write('public.txt', `${user}\n`);
    commitPast(repo, 'public', 'public.txt');
    const pass = await push(repo, 'HEAD:refs/heads/feature');
    expect(pass.status, pass.stderr).toBe(0);
    expect(lines(pass.stderr, 'gate: ')).toEqual([]);
    silent(pass, user);

    repo.write('a.txt', `${apikey}\n`);
    const a = commitPast(repo, 'a', 'a.txt');
    repo.write('b.txt', `${token}\n`);
    const b = commitPast(repo, 'b', 'b.txt');
    const result = await push(repo, 'HEAD:refs/heads/feature2');
    expect(result.status).not.toBe(0);
    expect(lines(result.stderr, 'gate: ')).toEqual([
      expect.stringMatching(new RegExp(`^gate: secret: ${short(a)}: a\\.txt: \\.secrets/porkbun_api\\.json: `)),
      expect.stringMatching(new RegExp(`^gate: secret: ${short(b)}: b\\.txt: \\.secrets/oauth\\.json: `)),
    ]);
    silent(result, user, apikey, token);
  });

  it.concurrent('staged: a commit through the real pre-commit hook that stages a value fails', async () => {
    const repo = seeded();
    const key = fake();
    sources(repo, {}, key);
    repo.write('src/config.ts', `export const key = '${key}';\n`);
    const result = await commit(repo, 'config', 'src/config.ts');
    expect(result.status).not.toBe(0);
    expect(lines(result.stderr, 'gate: ')).toEqual([expect.stringMatching(/^gate: secret: index: src\/config\.ts: typesafe key: /)]);
    expect(repo.git('rev-list', '--count', 'HEAD').stdout.trim()).toBe('1');
    silent(result, key);
  });

  it('takes the secrets folder of the main checkout, also in a linked worktree', () => {
    const repo = seeded();
    const token = fake();
    mkdirSync(join(repo.dir, '.secrets'));
    writeFileSync(join(repo.dir, '.secrets/kaggle_api_token'), token);
    const linked = join(repo.root, 'linked');
    expect(repo.git('worktree', 'add', '-q', '-b', 'linked', linked).status).toBe(0);
    writeFileSync(join(linked, 'leak.txt'), token);
    expect(repo.run('git', ['add', 'leak.txt'], { cwd: linked }).status).toBe(0);
    const result = repo.run('node', [gatePath, 'staged'], { cwd: linked });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^gate: secret: index: leak\.txt: \.secrets\/kaggle_api_token: /);
    silent(result, token);
  });

  it.concurrent('passes when both sources are missing', async () => {
    const repo = seeded();
    repo.write('notes.txt', 'notes\n');
    const result = await commit(repo, 'notes', 'notes.txt');
    expect(result.status, result.stderr).toBe(0);
  });

  it('a source folder or a key file with no read access gives exit 2', () => {
    const repo = seeded();
    const folder = sources(repo, { kaggle_api_token: fake() }, fake());
    repo.write('notes.txt', 'notes\n');
    repo.git('add', 'notes.txt');
    const gate = () => repo.run('node', [gatePath, 'staged']);
    chmodSync(folder, 0);
    try {
      const result = gate();
      expect(result.status).toBe(2);
      expect(result.stderr).toMatch(/^gate: fault: secrets: .*cannot read/);
      expect(result.stderr.trim().split('\n')).toHaveLength(1);
    } finally { chmodSync(folder, 0o700); }
    const keyFile = join(repo.env.HOME, '.config', 'typesafe', 'key');
    chmodSync(keyFile, 0);
    const result = gate();
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/^gate: fault: secrets: typesafe key: cannot read/);
    chmodSync(keyFile, 0o600);
  });

  it('a JSON file that does not parse gives exit 2, and the fault line does not quote it', () => {
    const repo = seeded();
    const token = fake();
    sources(repo, { 'oauth.json': `{"token": "${token}"` });
    repo.write('notes.txt', 'notes\n');
    repo.git('add', 'notes.txt');
    const result = repo.run('node', [gatePath, 'staged']);
    expect(result.status).toBe(2);
    expect(result.stderr.trim()).toBe('gate: fault: secrets: .secrets/oauth.json: cannot read (not valid JSON)');
    silent(result, token);
  });

  describe('history mode', () => {
    const history = (repo: Repo) => repo.run('node', [gatePath, 'history']);
    const reported = (result: { stdout: string }) => result.stdout.split('\n').filter(Boolean);
    /** Makes a branch from main with the commits of `steps`, then goes back to main. */
    const branch = (repo: Repo, name: string, steps: [message: string, path: string, text: string][]) => {
      expect(repo.git('switch', '-q', '-c', name).status).toBe(0);
      for (const [message, path, text] of steps) { repo.write(path, text); commitPast(repo, message, path); }
      expect(repo.git('switch', '-q', 'main').status).toBe(0);
    };

    it('finds a value in an old commit and in a message on a remote branch that is not main: exit 1, one line per secret file', () => {
      const repo = seeded();
      const token = fake(), client = fake(), key = fake();
      sources(repo, {
        kaggle_api_token: `${token}\n`,
        'oauth.json': JSON.stringify({ client_secret: client }),
        'porkbun_api.json': JSON.stringify({ username: 'not a secret' }),
      }, key);
      branch(repo, 'side', [['add', 'old.txt', `${token}\n`], ['clean', 'old.txt', 'clean\n'], [`a message with ${key}`, 'c.txt', 'c\n']]);
      expect(repo.git('push', '-q', '--no-verify', 'origin', 'side').status).toBe(0);
      expect(repo.git('branch', '-q', '-D', 'side').status).toBe(0);
      const result = history(repo);
      expect(result.status, result.stderr).toBe(1);
      expect(reported(result)).toEqual([
        '.secrets/kaggle_api_token: found',
        '.secrets/oauth.json: not found',
        '.secrets/porkbun_api.json: not found',
        'typesafe key: found',
      ]);
      expect(result.stderr).toBe('');
      silent(result, token, client, key, 'old.txt', 'c.txt');
    });

    it('a value only in a local branch that no origin ref reaches gives "not found" and exit 0', () => {
      const repo = seeded();
      const token = fake(), key = fake();
      sources(repo, { kaggle_api_token: token }, key);
      branch(repo, 'local', [['add', 'leak.txt', token], [`a message with ${key}`, 'c.txt', 'c\n']]);
      const result = history(repo);
      expect(result.status, result.stderr).toBe(0);
      expect(reported(result)).toEqual(['.secrets/kaggle_api_token: not found', 'typesafe key: not found']);
      expect(result.stderr).toBe('');
      silent(result, token, key);
    });

    it('a corrupt repository input gives exit 2 and one fault line: an object that origin reaches is missing, or no origin ref', () => {
      const repo = seeded();
      const token = fake();
      sources(repo, { kaggle_api_token: token });
      repo.write('data.txt', 'data\n');
      commitPast(repo, 'data', 'data.txt');
      expect(repo.git('push', '-q', '--no-verify', 'origin', 'main').status).toBe(0);
      const blob = repo.git('rev-parse', 'HEAD:data.txt').stdout.trim();
      rmSync(join(repo.dir, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
      const empty = make();
      sources(empty, { kaggle_api_token: token });
      for (const result of [history(repo), history(empty)]) {
        expect(result.status).toBe(2);
        expect(result.stdout).toBe('');
        expect(result.stderr.trim().split('\n')).toHaveLength(1);
        expect(result.stderr).toMatch(/^gate: fault: /);
        silent(result, token);
      }
      expect(history(empty).stderr).toContain('origin');
    });
  });
});
