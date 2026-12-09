// tempRepo(): a temporary git repository for tests of hooks and git scripts.
//
// It makes, in one new system temp folder (`root`):
//   - `work/`: the work tree (`dir`), branch main, a local identity, remote `origin`;
//   - `remote.git`: a bare repository (`remote`), branch main;
//   - `gitconfig`: an empty file that git uses as the global and system config.
//   - `home/`: an empty HOME, so hooks read no key from the caller's home folder.
// With hooks on (the default), it copies the tracked `.githooks/` folder, the modules that the hooks
// import (`hookModules`: for commit-msg the model-name module, the assertion counter, the runner's
// registry and the shared check module that the counter reads; for pre-push the changed-files module)
// and the fixture package (`tools/git-hooks/fixtures/package/`: `typecheck`, `test` and `gate`
// scripts) into the work tree, makes an empty `node_modules/`, and sets `core.hooksPath` to
// `.githooks`. These files are in `.git/info/exclude`, so `git status` is clean and `git add -A`
// does not stage them (use `git add -f`).
// With `{ hooks: false }`, it copies nothing and sets no hooks path.
//
// Git gets no GIT_ variable from the caller (a test that runs inside a git hook would else
// point git at the outer repository). GIT_CONFIG_GLOBAL and GIT_CONFIG_SYSTEM select the empty
// file, including for an explicit `git config --system` read. GIT_CONFIG_NOSYSTEM also blocks
// Apple's extra system file, which can hold a credential helper.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const hooksFolder = join(repoRoot, '.githooks');
const fixturePackage = join(repoRoot, 'tools', 'git-hooks', 'fixtures', 'package');
// The modules outside `.githooks/` that a hook imports, as paths in the repository.
const hookModules = ['tools/lib/model-names.mjs', 'tools/lib/removed-checks.mjs', 'tools/lib/registry.mjs', 'tools/lib/checks.mjs', 'tools/lib/changed-files.mjs'];
const excluded = ['/.githooks/', '/node_modules/', '/package.json', '/fixture.mjs', '/.fixture/', ...hookModules.map(path => `/${path}`)];

const templates = new Map();

/** A clean, independent copy of an empty or seeded Git fixture. */
export function tempRepo({ hooks = true, template = '' } = {}) {
  let source = template || templates.get(hooks);
  if (!source) {
    const seed = repoAtNewRoot();
    try { initialize(seed, hooks); } catch (error) { seed.cleanup(); throw error; }
    source = seed.root;
    templates.set(hooks, source);
    process.once('exit', seed.cleanup);
  }
  const repo = repoAtNewRoot();
  try {
    cpSync(source, repo.root, { recursive: true, verbatimSymlinks: true });
    // Git stores the absolute local push URL. Never let a test push into the template.
    const config = join(repo.dir, '.git/config');
    writeFileSync(config, readFileSync(config, 'utf8').replaceAll(join(source, 'remote.git'), repo.remote));
    return repo;
  } catch (error) { repo.cleanup(); throw error; }
}

function repoAtNewRoot() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'temp-repo-'));
  const dir = join(root, 'work');
  const remote = join(root, 'remote.git');
  const globalConfig = join(root, 'gitconfig');
  const home = join(root, 'home');

  /** @type {Record<string, string>} */
  const env = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !key.startsWith('GIT_')) env[key] = value;
  env.GIT_CONFIG_GLOBAL = globalConfig;
  env.GIT_CONFIG_SYSTEM = globalConfig;
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.HOME = home;

  /**
   * Runs a command with the harness environment; it never throws on a non-zero exit.
   * @param {string} command
   * @param {string[]} args
   * @param {{ cwd?: string, env?: Record<string, string | undefined>, input?: string }} [options]
   */
  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, { cwd: options.cwd ?? dir, env: { ...env, ...options.env }, input: options.input, encoding: 'utf8' });
    if (result.error) throw result.error;
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  /** @param {string[]} args */
  const git = (...args) => run('git', args);
  return {
    root, dir, remote, env, run, git,
    /** @param {string} path relative to the work tree */
    exists: path => existsSync(join(dir, path)),
    /** @param {string} path relative to the work tree */
    read: path => readFileSync(join(dir, path), 'utf8'),
    /** @param {string} path relative to the work tree @param {string} text */
    write: (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); },
    /** @param {string} path relative to the work tree */
    remove: path => rmSync(join(dir, path), { recursive: true, force: true }),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function initialize(repo, hooks) {
  const { root, dir, remote, env, run, git } = repo;
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  mkdirSync(env.HOME);
  const must = (/** @type {ReturnType<typeof run>} */ result) => {
    if (result.status !== 0) throw new Error(`tempRepo: git failed: ${result.stderr}`);
    return result;
  };

  must(run('git', ['init', '-q', '--template=', '--bare', '-b', 'main', remote], { cwd: root }));
  must(run('git', ['init', '-q', '--template=', '-b', 'main', dir], { cwd: root }));
  must(git('config', 'user.name', 'Temp Repo'));
  must(git('config', 'user.email', 'temp-repo@example.invalid'));
  must(git('remote', 'add', 'origin', remote));
  if (hooks) {
    cpSync(hooksFolder, join(dir, '.githooks'), { recursive: true });
    cpSync(fixturePackage, dir, { recursive: true });
    for (const path of hookModules) cpSync(join(repoRoot, path), join(dir, path));
    mkdirSync(join(dir, 'node_modules'));
    mkdirSync(join(dir, '.git/info'), { recursive: true });
    writeFileSync(join(dir, '.git/info/exclude'), excluded.join('\n') + '\n', { flag: 'a' });
    must(git('config', 'core.hooksPath', '.githooks'));
  }
}
