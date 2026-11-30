// npm run check:browser [-- --gpu | -- --no-gpu | name ...]: builds and serves the site when a selected check needs it. Runs checks
// one at a time in this run (checks-and-hooks/06; after-redesign/01 for the slots and the run folders).
// `npm run check:browser -- --help` prints the names and the settings. The checks are in tools/lib/registry.mjs.
// Exit codes: 0 all passed, 1 a check, the build or the throwaway test database failed, 2 a usage fault (unknown
// name, output root inside the checkout, no PostgreSQL programs for a "(db)" check), 130/143/129 on SIGINT/SIGTERM/SIGHUP.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECK_SITE_ENV, env, isInside, outRoot, STEP } from './lib/checks.mjs';
import { firstFault as faultLine } from './lib/first-fault.mjs';
import { SLOTS, enterMachineLease, machineLeaseStdio, releaseAll, runLockPath, takeAllSlots, takeLock, takeSlot } from './lib/lock.mjs';
import { checks } from './lib/registry.mjs';
import { changedPaths, treeStatus } from './lib/tree-status.mjs';

const root = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
const say = line => console.log(line);

function usage() {
  const rows = checks.map(c => `  ${c.name.padEnd(16)} ${String(c.limit).padStart(4)} s  ${c.script}${c.channel ? `  (channel ${c.channel})` : ''}${c.env ? `  (${Object.entries(c.env).map(([k, v]) => `${k}=${v}`).join(' ')})` : ''}${c.site ? '  (site)' : ''}${c.db ? '  (db)' : ''}${c.ciTestPages ? '  (test pages)' : ''}${c.byName ? '  (by name only)' : ''}${c.exclusive ? '  (exclusive)' : ''}${c.gpu ? '  (gpu)' : ''}`);
  return `Usage: npm run check:browser [-- --gpu | -- --no-gpu | name ...]

Builds and serves the site with Vite's preview on 127.0.0.1 at a free port when a check needs it.
Plugin-only checks build their own artifact; a "(site)" plugin check also opens the site. Runs the named checks one at a time. With no name, it runs all checks that are not "by name only". The "(gpu)" checks assert frame times and need a GPU: --no-gpu runs all but them (the CI job, whose runner has no GPU), and --gpu runs only them (the deploy, when CI ran the others).
A "(test pages)" check makes the build include the test pages (KINGDOWN_TEST_PAGES=1).
A "(db)" check needs the disposable test database in PLUGIN_TEST_DATABASE_URL. When you set it, the check gets it as it is.
Else the runner starts a throwaway PostgreSQL 17 (programs in PG_BIN, default /opt/homebrew/bin) on 127.0.0.1 at a free
port, with its data folder in the system temp folder, prepares the schema, and stops and removes it when the run ends.

Checks (name, time limit, script):
${rows.join('\n')}

Each check gets three settings:
  PLAYABLE_URL      the address of the preview server
  PLAYABLE_OUT      <run folder>/<name>
  PLAYABLE_BROWSER  webkit, firefox, or a Chromium channel; your value wins, else the check's channel, else chromium
                    when CLAUDE_CODE_REMOTE is "true", else chrome. Use webkit for plugin-ui, plugin-ui-http and
                    web-online, and firefox for web-online only: other checks can use CDP or open Chromium
                    directly, and they stop on WebKit and Firefox.
PLAYABLE_CPU_CANVAS=1 makes the widget pages ask for CPU 2D canvases; the WebKit and compiled HTTP CI jobs set it (no GPU there).
PLAYABLE_SOFTWARE_GL=1 makes Chromium draw WebGL with SwiftShader, as on the CI runner: use it to see a CI time-out on a Mac.

Output: one new folder for each run under ${outRoot}, printed at the start, with run.json and one
log per check (<run folder>/<name>.log). The system removes old folders after three days.
One run at a time in a worktree: a second run there waits for the run lock in the worktree's git directory.
Local tests, browser runs, and deploys share one per-user machine lease, across repository copies.
Child commands reuse it. CI keeps its current locks, with no machine lease.
${SLOTS} check slots per clone (SLOTS in tools/lib/lock.mjs): a run takes a slot in git's common
directory for its build and for each check, and prints one line when it waits. An exclusive check takes
every slot, and a run that waits for it goes before new normal checks.
Do not edit or commit in the worktree during a run: a check that finds the checkout changed fails.`;
}

// 1. Names: an unknown name stops the run before the build.
const argv = process.argv.slice(2);
if (argv.some(a => a === '-h' || a === '--help')) { say(usage()); process.exit(0); }
const gpuOnly = argv.includes('--gpu'), noGpu = argv.includes('--no-gpu');
const args = argv.filter(a => a !== '--gpu' && a !== '--no-gpu');
const shard = process.env.KINGDOWN_CI_BROWSER_CHECKS;
if ((gpuOnly || noGpu) && (args.length || gpuOnly && noGpu)) { console.error(`check: --gpu and --no-gpu take no name, and only one of them\n\n${usage()}`); process.exit(2); }
if (shard && (!noGpu || args.length)) { console.error('check: a CI shard requires --no-gpu'); process.exit(2); }
const names = shard ? shard.split(' ') : args;
const unknown = names.filter(a => !checks.some(c => c.name === a));
if (unknown.length) {
  console.error(`check: unknown name: ${unknown.join(', ')}. Known names: ${checks.map(c => c.name).join(', ')}\n\n${usage()}`);
  process.exit(2);
}
const defaults = checks.filter(c => !c.byName);
const left = noGpu ? defaults.filter(c => c.gpu) : [];
const selected = names.length ? [...new Set(names)].map(a => checks.find(c => c.name === a)).filter(c => !noGpu || !c.gpu) : defaults.filter(c => gpuOnly ? c.gpu : !left.includes(c));
if (shard && !selected.length) { console.error('check: a CI shard must run at least one check'); process.exit(2); }
if (left.length && !shard) say(`check: --no-gpu: left out ${left.map(c => c.name).join(', ')} (run them with --gpu on a machine with a GPU)`);

// 2. The output root: never inside the checkout.
if (isInside(root, outRoot)) {
  console.error(`check: the output root ${outRoot} is inside the checkout ${root}; set TMPDIR to a folder outside it`);
  process.exit(2);
}

// The test database: with no PLUGIN_TEST_DATABASE_URL, a "(db)" check gets a throwaway server (step 5b).
const postgres = selected.some(c => c.db) && !process.env.PLUGIN_TEST_DATABASE_URL ? await import('./lib/postgres.mjs') : null;
try { for (const tool of ['initdb', 'pg_ctl', 'createdb']) postgres?.pgTool(tool); } catch {
  console.error(`check: no test database for ${selected.filter(c => c.db).map(c => c.name).join(', ')}: ${postgres.PG_BIN} has no initdb, pg_ctl or createdb. Install PostgreSQL 17 (brew install postgresql@17) and set PG_BIN to its program folder (/opt/homebrew/opt/postgresql@17/bin), or set PLUGIN_TEST_DATABASE_URL`);
  process.exit(2);
}

// 3. The locks, and a clean stop on every exit: the child, the record of a check in progress, the throwaway
// database, every lease.
await enterMachineLease();
let current = null; // the running child process
let active = null; // the record entry of the check in progress
let db = null; // the throwaway database: { dir, pid }
const killGroup = (child, signal) => { try { process.kill(-child.pid, signal); } catch {} };
process.on('exit', () => {
  if (current) killGroup(current, 'SIGKILL');
  if (active && !active.end) {
    Object.assign(active, { end: new Date().toISOString(), ok: false, fault: interrupted ? `stopped by ${interrupted.signal}` : 'the runner exited' });
    writeRecord();
  }
  try { if (db) {
    postgres.stopPostgres(db.dir, db.pid);
    // An exit handler cannot wait: when pg_ctl did not stop the server, stop it now, before its folder goes.
    if (postgres.isAlive(db.pid)) try { process.kill(db.pid, 'SIGKILL'); } catch {}
    rmSync(db.dir, { recursive: true, force: true });
  } } finally { releaseAll(); } // a fault in the cleanup must not keep the leases
});
// A signal stops the running child; the run then ends with the signal's exit code and no report line.
let interrupted = null;
const exitIfInterrupted = () => { if (interrupted) process.exit(interrupted.code); };
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.on(signal, () => {
    if (interrupted) return;
    interrupted = { signal, code };
    say(`check: ${signal}: stopping`);
    if (current) stop(current); else process.exit(code);
  });
}
await takeLock(runLockPath(root), { what: 'this worktree\'s run lock' });

// 4. The run folder and its record.
mkdirSync(outRoot, { recursive: true });
const runDir = mkdtempSync(join(outRoot, `${basename(root)}-`));
say(`check: output folder ${runDir}`);
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, env: gitEnv, encoding: 'utf8' }).stdout?.trim() ?? '';
const record = { pid: process.pid, worktree: root, head, node: process.version, slots: SLOTS, started: new Date().toISOString(), checks: selected.map(c => c.name), left: left.map(c => c.name), results: [] };
function writeRecord() { writeFileSync(join(runDir, 'run.json'), `${JSON.stringify(record, null, 2)}\n`); }
writeRecord();

/** Stops a child and all its processes: SIGTERM, then SIGKILL after 3 s. */
function stop(child) {
  return new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(() => killGroup(child, 'SIGKILL'), 3000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    killGroup(child, 'SIGTERM');
  });
}

/** Runs a command in its own process group, with a log file and a time limit (seconds). */
function run(command, commandArgs, { log, limit, extraEnv = {} }) {
  return new Promise(resolve => {
    const fd = openSync(log, 'w');
    const start = Date.now();
    const child = spawn(command, commandArgs, { cwd: root, env: { ...process.env, ...extraEnv }, stdio: machineLeaseStdio(['ignore', fd, fd]), detached: true });
    current = child;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stop(child); }, limit * 1000);
    const done = (code, error) => {
      clearTimeout(timer);
      closeSync(fd);
      current = null;
      resolve({ code, timedOut, error, limit, seconds: (Date.now() - start) / 1000 });
    };
    child.once('error', error => done(null, error));
    child.once('exit', code => done(code, null));
  });
}

/** Takes a machine slot for one step (the build, or a check: all slots for an exclusive one), runs it, frees the slot. */
async function inSlot(exclusive, step) {
  const release = exclusive ? await takeAllSlots(root, SLOTS) : await takeSlot(root, SLOTS);
  exitIfInterrupted();
  try { return await step(); } finally { release(); }
}

/** The first fault line of a log (tools/lib/first-fault.mjs), cut to 200 characters. */
function firstFault(log, result) {
  if (result.timedOut) return `timed out at the ${result.limit} s limit`;
  if (result.error) return result.error.message;
  const line = faultLine(existsSync(log) ? readFileSync(log, 'utf8') : '') ?? `exit code ${result.code}`;
  return line.length > 200 ? `${line.slice(0, 197)}...` : line;
}

const report = (ok, name, seconds, fault, log) =>
  say(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(16)} ${seconds.toFixed(1).padStart(6)} s  ${fault ? `${fault}  ` : ''}${log}`);

// 5. External checks use the caller's local stack. Plugin checks build their own artifact; the rest need the site.
// The site is the tree that each shipped form builds; its old board is at index.html.
let server;
let url;
if (selected.some(c => !c.external && (c.site || !['tools/plugin-browser-check.mjs', 'tools/web-game-check.mjs'].includes(c.script)))) {
  const buildLog = join(runDir, 'build.log');
  const build = await inSlot(false, () => run('npm', ['run', '--silent', 'build'], { log: buildLog, limit: 600, extraEnv: { ...CHECK_SITE_ENV, ...(selected.some(c => c.ciTestPages) ? { KINGDOWN_TEST_PAGES: '1' } : {}) } }));
  exitIfInterrupted();
  if (build.code !== 0) {
    report(false, 'build', build.seconds, firstFault(buildLog, build), buildLog);
    process.exit(1);
  }
  const { preview } = await import('vite');
  server = await preview({ root, logLevel: 'silent', preview: { host: '127.0.0.1', port: Number(process.env.PLAYABLE_PORT ?? selected.find(check => check.previewPort)?.previewPort ?? 0), strictPort: true, open: false } });
  url = server.resolvedUrls.local[0];
  say(`check: serving the build at ${url}`);
}

// 5b. The throwaway test database: a new cluster, one database, the schema. The exit handler removes it.
if (postgres) {
  const start = Date.now(), log = join(runDir, 'database.log');
  db = { dir: mkdtempSync(join(tmpdir(), 'kingdown-check-pg-')), pid: null };
  const [port] = await postgres.reservePorts(1);
  process.env.PLUGIN_TEST_DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/kingdown_check_test`;
  try {
    db.pid = postgres.startPostgres(db.dir, port, log);
    execFileSync(postgres.pgTool('createdb'), ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', 'kingdown_check_test'], { stdio: 'pipe' });
  } catch (error) {
    await new Promise(resolve => setImmediate(resolve)); // a signal handler runs only when the event loop turns
    exitIfInterrupted(); // an interrupt stops the child too; give the signal's code, not a database fault
    report(false, 'database', (Date.now() - start) / 1000, error.message.split('\n')[0], log);
    process.exit(1);
  }
  exitIfInterrupted();
  const schemaLog = join(runDir, 'schema.log');
  const schema = await run(process.execPath, ['tools/plugin-db/bootstrap-test.mjs'], { log: schemaLog, limit: 120 });
  exitIfInterrupted();
  if (schema.code !== 0) {
    report(false, 'schema', schema.seconds, firstFault(schemaLog, schema), schemaLog);
    process.exit(1);
  }
  say(`check: test database ${process.env.PLUGIN_TEST_DATABASE_URL} (server PID ${db.pid}, data folder ${db.dir})`);
}

// 6. The checks, one at a time, each in a slot; each one must leave the checkout as it found it.
let failed = 0;
for (const c of selected) {
  const log = join(runDir, `${c.name}.log`);
  const entry = { name: c.name, start: null, end: null, ok: null, seconds: null, fault: null, log };
  record.results.push(entry);
  const { result, changed } = await inSlot(Boolean(c.exclusive), async () => {
    entry.start = new Date().toISOString();
    active = entry;
    writeRecord();
    const before = treeStatus(root);
    const result = await run(process.execPath, [c.script, ...(c.args ?? [])], {
      log, limit: c.limit * STEP,
      extraEnv: { ...c.env, ...(url && !c.external ? { PLAYABLE_URL: url } : {}), PLAYABLE_OUT: join(runDir, c.name), PLAYABLE_BROWSER: process.env.PLAYABLE_BROWSER || c.channel || env('PLAYABLE_BROWSER') },
    });
    exitIfInterrupted();
    return { result, changed: changedPaths(before, treeStatus(root)) };
  });
  const ok = result.code === 0 && !result.timedOut && !changed.length;
  const faults = [];
  if (result.code !== 0 || result.timedOut) faults.push(firstFault(log, result));
  if (changed.length) faults.push(`changed in the checkout: ${changed.join(', ')}`);
  Object.assign(entry, { end: new Date().toISOString(), ok, seconds: result.seconds, fault: faults.join('; ') || null });
  active = null;
  writeRecord();
  report(ok, c.name, result.seconds, faults.join('; '), log);
  if (!ok) failed++;
}
await server?.close();
say(failed ? `check: ${failed} of ${selected.length} failed` : `check: all ${selected.length} passed`);
process.exit(failed ? 1 : 0);
