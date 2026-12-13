#!/usr/bin/env node
import { resultsRoot } from './lib/results-root.mjs';
/**
 * Play a kings' powers tournament (`src/sim/tournament.ts`) as shards on Kaggle CPU notebooks.
 *
 *   node tools/kaggle-tournament.mjs push   --id kp2-r13 --shards 4 [--first 0] [--ref <commit>] [--user <name>] -- <tournament run flags>
 *   node tools/kaggle-tournament.mjs push   --id kp2-r13 --only 1,3      (push those shards again, as recorded)
 *   node tools/kaggle-tournament.mjs status --id kp2-r13
 *   node tools/kaggle-tournament.mjs pull   --id kp2-r13
 *
 * Each notebook fetches this public repository at one pushed commit (src/ and the package files),
 * installs Node 24 (official build, checksum checked) and the locked packages, and plays
 * `--shard i/n` with one worker per CPU. `push` records the pinned schedule and each launch before
 * dispatch. `pull` keeps downloaded evidence and reconciles validated returns in the results root.
 *
 * Token: KAGGLE_API_TOKEN, else `.secrets/kaggle_api_token` in the main checkout (git-ignored;
 * never print or commit it), else the Kaggle client's own ~/.kaggle files.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStudyReceipts, receiptBytes, sha256 } from './lib/study-receipts.mjs';
import { git, jobId, keepOutput, outputNames, pinnedStudy, readOutput, readReturn, repoUrl, sourcePaths, withTemp } from './lib/kaggle-receipts.mjs';

const OUT = resultsRoot();
const USAGE = 'usage: push|status|pull --id <tournament id> [--shards n] [--first i | --only i,j] [--ref commit] [--user name] [-- run flags]';
const store = openStudyReceipts(OUT);
const [cmd, ...rest] = process.argv.slice(2);
const dd = rest.indexOf('--');
const runArgs = dd < 0 ? [] : rest.slice(dd + 1);
const opts = {};
let id, studyPath;
let kaggleEnv;
function kaggle(...args) {
  if (!kaggleEnv) {
    kaggleEnv = { ...process.env };
    if (!kaggleEnv.KAGGLE_API_TOKEN) {
      const secret = join(resolve(git('rev-parse', '--git-common-dir').toString().trim(), '..'), '.secrets', 'kaggle_api_token');
      if (existsSync(secret)) kaggleEnv.KAGGLE_API_TOKEN = readFileSync(secret, 'utf8').trim();
    }
  }
  const r = spawnSync('kaggle', ['kernels', ...args], { encoding: 'utf8', env: kaggleEnv });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}`, notStarted: ['ENOENT', 'EACCES'].includes(r.error?.code) };
}

function reconcile() {
  const summary = store.reconcileStudy(id);
  if (summary.study.record.setup.type !== 'kaggle-tournament') throw new Error('This ID is not a Kaggle tournament');
  return summary;
}

const kernelRef = attempt => `${attempt.record.host}/kd-${id.slice(0, 12)}-${attempt.record.id.replaceAll('-', '')}`;
const providerState = ref => {
  const { ok, out } = kaggle('status', ref);
  return ok ? (/has status ["']?(?:KernelWorkerStatus\.)?([a-z]+)/i.exec(out)?.[1].toLowerCase() ?? 'unknown') : 'unknown';
};

try {
  for (let i = 0, own = dd < 0 ? rest : rest.slice(0, dd); i < own.length; i++) {
    const m = /^--(id|shards|first|only|ref|user)(?:=(.*))?$/.exec(own[i]);
    if (!m) throw new Error(`unknown argument "${own[i]}" (run flags go after --)\n${USAGE}`);
    const v = m[2] ?? own[++i];
    if (!v || v.startsWith('--') || Object.hasOwn(opts, m[1])) throw new Error(`--${m[1]} needs one value`);
    opts[m[1]] = v;
  }
  id = opts.id;
  if (!['push', 'status', 'pull'].includes(cmd) || !id || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(id)) throw new Error(USAGE);
  if (!existsSync('src/sim/tournament.ts')) throw new Error('run from the repository root');
  studyPath = join(OUT, 'study-receipts', id, 'study.json');
  if (cmd !== 'push' && (runArgs.length || Object.keys(opts).some(key => key !== 'id'))) throw new Error(USAGE);
  const legacyPath = join(OUT, `${id}.kaggle.json`);
  if (!existsSync(studyPath) && existsSync(legacyPath)) {
    if (cmd !== 'status') {
      throw new Error('Legacy manifest retained for status or recovery with the previous launcher; use a new ID for receipt-backed runs');
    }
    showLegacy(legacyPath);
  } else if (cmd === 'push') await push();
  else {
    if (cmd === 'pull') pull(reconcile());
    else show(reconcile(), true);
  }
} catch (error) {
  console.error(`kaggle-tournament: ${error.message}`);
  process.exitCode = 1;
}

async function push() {
  let ref, n, args, shards, first;
  if (opts.only !== undefined) {
    if (opts.shards || opts.first || opts.ref || runArgs.length) throw new Error('--only pushes as recorded: leave out --shards, --first, --ref and run flags');
    const { study } = reconcile();
    ({ source: { commit: ref }, setup: { shards: n, args } } = study.record);
    const selection = opts.only.split(',');
    shards = [...new Set(selection.map(Number))];
    if (!selection.every(i => /^\d+$/.test(i)) || shards.some(i => !Number.isSafeInteger(i) || i >= n)) {
      throw new Error(`--only: shard numbers 0..${n - 1}`);
    }
  } else {
    if (existsSync(studyPath)) throw new Error('This study is registered; pull it or push shards again with --only');
    n = Number(opts.shards ?? '1');
    first = Number(opts.first ?? '0');
    if (!Number.isSafeInteger(n) || n < 1 || !Number.isSafeInteger(first) || first < 0 || first >= n) {
      throw new Error('--shards n (>= 1) and --first i (0 <= i < n)');
    }
    for (const k of ['--id', '--shard', '--workers']) if (runArgs.some(a => a === k || a.startsWith(`${k}=`))) {
      throw new Error(`${k} is set by this tool; leave it out of the run flags`);
    }
    ref = opts.ref ?? 'HEAD';
    args = runArgs;
  }
  const plan = pinnedStudy(id, ref, args, n);
  shards ??= Array.from({ length: n - first }, (_, k) => first + k);
  const user = opts.user ?? process.env.KAGGLE_USERNAME
    ?? (existsSync(join(homedir(), '.kaggle', 'kaggle.json')) ? JSON.parse(readFileSync(join(homedir(), '.kaggle', 'kaggle.json'), 'utf8')).username : undefined);
  if (!user || !/^[a-z0-9_-]+$/i.test(user)) throw new Error('--user needs a Kaggle username (or set KAGGLE_USERNAME)');
  mkdirSync(OUT, { recursive: true, mode: 0o700 });
  store.registerStudy(plan);
  const byShard = Map.groupBy(plan.setup.games, game => game.pairId % n);
  let problems = 0;
  for (const i of shards) {
    let sent = false;
    try {
      const { outcome } = await store.dispatchAttempt(id, { host: user.toLowerCase(), provider: 'kaggle',
        jobIds: byShard.get(i).map(game => jobId(game.gameId)) }, ({ study, attempt }) => withTemp('kd-kaggle-', dir => {
        const providerJobId = kernelRef(attempt);
        writeFileSync(join(dir, 'run.py'), notebook({ repo: repoUrl, id, source: study.record.source, sourcePaths,
          studySha256: study.sha256, attemptId: attempt.record.id, attemptSha256: attempt.sha256, providerJobId,
          shard: `${i}/${n}`, args, files: outputNames(id, i, n).slice(1) }));
        writeFileSync(join(dir, 'kernel-metadata.json'), JSON.stringify({
          id: providerJobId, title: providerJobId.split('/')[1], code_file: 'run.py', language: 'python', kernel_type: 'script',
          is_private: true, enable_gpu: false, enable_tpu: false, enable_internet: true,
          dataset_sources: [], kernel_sources: [], competition_sources: [], model_sources: [],
        }, null, 2));
        sent = true;
        const r = kaggle('push', '-p', dir);
        const url = /successfully pushed/i.test(r.out) && /https:\/\/(?:www\.)?kaggle\.com\/code\/([\w-]+\/[\w-]+)/i.exec(r.out);
        if (r.ok && url && url[1].toLowerCase() === providerJobId) return { status: 'accepted', providerJobId };
        if (r.notStarted) return { status: 'refused', reason: 'Kaggle CLI could not be started' };
        if (!url && /\b(push (?:was )?refused|session limit|too many (?:active|running) (?:sessions|notebooks)|invalid (?:kernel )?(?:title|slug))\b/i.test(r.out)) {
          return { status: 'refused', reason: 'Kaggle declined the notebook push' };
        }
        throw new Error('No matching Kaggle acknowledgement');
      }));
      if (outcome.status === 'refused') problems++;
      console.log(`shard ${i}/${n}: ${outcome.status === 'accepted' ? outcome.providerJobId : outcome.reason}`);
    } catch (error) {
      if (!sent) throw error;
      problems++;
      console.warn(`shard ${i}/${n}: launch unknown (${error.message}); use status or pull before retrying`);
    }
  }
  if (problems) process.exitCode = 1;
}

function shardOf(study, attempt) {
  const { games, shards } = study.record.setup;
  return games[Number(attempt.record.jobIds[0].slice('game-'.length))].pairId % shards;
}

function show(summary, live = false) {
  const { study, attempts, verified, completePairs, missingJobIds, conflicts } = summary;
  const launched = new Set();
  for (const { attempt, dispatch, returnStatus, missingJobIds, invalidReturns } of attempts) {
    const shard = shardOf(study, attempt);
    launched.add(shard);
    const ref = kernelRef(attempt);
    const state = live && dispatch.status !== 'refused' ? `, provider ${providerState(ref)}` : '';
    console.log(`${ref}: shard ${shard}, ${dispatch.status}, return ${returnStatus}${state}, ${missingJobIds.length} missing, ${invalidReturns.length} invalid`);
  }
  const absent = Array.from({ length: study.record.setup.shards }, (_, i) => i).filter(i => !launched.has(i));
  if (absent.length) console.log(`Not attempted on Kaggle: shard(s) ${absent.join(', ')}`);
  console.log(`${verified.length} verified game(s), ${completePairs.length} complete pair(s), ${missingJobIds.length} missing game(s), ${conflicts.length} conflicting game(s)`);
}

function showLegacy(path) {
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  if (manifest.id !== id || !Array.isArray(manifest.kernels) ||
      !manifest.kernels.every(kernel => typeof kernel?.ref === 'string' && /^[\w-]+\/[\w-]+$/.test(kernel.ref))) {
    throw new Error('Invalid legacy Kaggle manifest');
  }
  console.log('Legacy tournament (no attempt receipts):');
  for (const { ref } of manifest.kernels) console.log(`${ref}: provider ${providerState(ref)}`);
}

function pull({ study, attempts }) {
  for (const { attempt, dispatch } of attempts) {
    if (dispatch.status === 'refused') continue;
    const ref = kernelRef(attempt);
    const shard = shardOf(study, attempt);
    withTemp('kd-kaggle-out-', dir => {
      const download = kaggle('output', ref, '-p', dir);
      let files = new Map(), observation, packet, recovered = false;
      try {
        files = readOutput(dir, outputNames(id, shard, study.record.setup.shards));
        const state = download.ok && files.has('status.json') ? null : providerState(ref);
        const returned = readReturn(study, attempt, ref, shard, files, state);
        if (!returned) observation = { status: 'missing', providerStatus: state };
        else if (!download.ok && files.has('status.json')) throw new Error('Kaggle output download did not succeed');
        else {
          const { report, corroborated } = returned;
          const bytes = receiptBytes(report);
          packet = { bytes, sha256: sha256(bytes) };
          observation = { status: report.status, returnSha256: packet.sha256 };
          recovered = corroborated && dispatch.status === 'unknown';
        }
      } catch (error) {
        observation = { status: 'invalid', reason: error instanceof SyntaxError ? 'Invalid output JSON' : error.message };
        console.warn(`${ref}: ${observation.reason}; no games imported`);
        process.exitCode = 1;
      }
      keepOutput(OUT, id, attempt.record.id, files, observation);
      if (packet) store.stageReturn(id, attempt.record.id, packet);
      if (recovered) store.recordDispatch(id, attempt.record.id, { status: 'accepted', providerJobId: ref });
    });
  }
  const summary = reconcile();
  show(summary);
  const completeShards = new Set(summary.attempts.filter(a => a.returnStatus === 'complete' && a.dispatch.status === 'accepted')
    .map(a => shardOf(study, a.attempt)));
  const unfinished = Array.from({ length: study.record.setup.shards }, (_, i) => i).filter(i => !completeShards.has(i));
  const unknown = summary.attempts.filter(a => a.returnStatus === 'unknown').length;
  if (unfinished.length) console.warn(`Shards without a completed return: ${unfinished.join(', ')}`);
  if (unknown) console.warn(`${unknown} attempt(s) still have no validated return`);
  if (unfinished.length || unknown || summary.attempts.some(a => a.invalidReturns.length) ||
      summary.completePairs.length * 2 !== study.record.schedule.length) process.exitCode = 1;
}

/** The notebook: a Python script, since Kaggle runs scripts in its Python image. */
function notebook(cfg) {
  return `# King Down Chess: one shard of a kings' powers tournament.
# Generated by tools/kaggle-tournament.mjs; edit that file, not this one.
import hashlib, json, os, subprocess, time, urllib.request

CFG = json.loads(${JSON.stringify(JSON.stringify(cfg))})
OUT = '/kaggle/working'
R = '/tmp/repo'
t0 = time.time()

def sh(cmd, cwd=None):
    print('+', cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True, cwd=cwd)

def cpus():
    try:
        quota, period = open('/sys/fs/cgroup/cpu.max').read().split()
        if quota != 'max':
            return max(1, int(quota) // int(period))
    except (OSError, ValueError):
        pass
    return len(os.sched_getaffinity(0))

status = {k: CFG[k] for k in ('id', 'shard', 'studySha256', 'attemptId', 'attemptSha256', 'providerJobId')}
status.update(exit=None, cpus=cpus(), source=None, files={})
try:
    sh('nproc; grep -m1 "model name" /proc/cpuinfo; cat /sys/fs/cgroup/cpu.max || true; free -g | head -2; git --version')
    # Node 24, the official build, checked against the published checksum.
    base = 'https://nodejs.org/dist/latest-v24.x/'
    sums = urllib.request.urlopen(base + 'SHASUMS256.txt').read().decode()
    digest, name = next(l.split() for l in sums.splitlines() if l.endswith('-linux-x64.tar.xz'))
    data = urllib.request.urlopen(base + name).read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise RuntimeError('Node download does not match its checksum')
    open('/tmp/node.tar.xz', 'wb').write(data)
    sh('mkdir -p /tmp/node && tar -xJf /tmp/node.tar.xz -C /tmp/node --strip-components=1')
    os.environ['PATH'] = '/tmp/node/bin:' + os.environ['PATH']
    # The pinned commit: the package files, src/ and sim/probes/ (the --evalParams and --fens
    # files) only; the repository holds 370 MB of art.
    sh(f"git init -q {R} && git -C {R} remote add origin {CFG['repo']} && git -C {R} config core.sparseCheckout true")
    open(f'{R}/.git/info/sparse-checkout', 'w').write(''.join('/' + path + '\\n' for path in CFG['sourcePaths']))
    sh(f"git -C {R} fetch -q --depth 1 --filter=blob:none origin {CFG['source']['commit']} && git -C {R} checkout -q FETCH_HEAD")
    commit = subprocess.check_output(['git', '-C', R, 'rev-parse', 'HEAD'], text=True).strip()
    paths = subprocess.check_output(['git', '-C', R, 'ls-tree', '-rz', '--name-only', '--full-tree', commit, '--', *CFG['sourcePaths']])
    content = hashlib.sha256()
    for path in filter(None, paths.split(b'\\x00')):
        with open(os.path.join(os.fsencode(R), path), 'rb') as source_file:
            content.update(path + b'\\x00' + hashlib.sha256(source_file.read()).hexdigest().encode() + b'\\n')
    status['source'] = {'commit': commit, 'contentSha256': content.hexdigest()}
    if status['source'] != CFG['source']:
        raise RuntimeError('Checked-out code differs from the pinned source')
    sh('node --version && npm ci --no-audit --no-fund --loglevel=error', cwd=R)
    # Games, spec and log go straight into the notebook's output.
    os.environ['KING_DOWN_RESULTS_DIR'] = OUT
    i, n = CFG['shard'].split('/')
    log = open(f"{OUT}/{CFG['id']}.shard{i}of{n}.log", 'w')
    cmd = ['node', '--import', 'tsx', 'src/sim/tournament.ts', 'run', '--id', CFG['id'], *CFG['args'], '--shard', CFG['shard'], '--workers', str(status['cpus'])]
    print('+', ' '.join(cmd), flush=True)
    p = subprocess.Popen(cmd, cwd=R, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for line in p.stdout:
        print(line, end='', flush=True)
        log.write(line)
        log.flush()
    status['exit'] = p.wait()
except Exception as e:
    print('failed:', e, flush=True)
    status['exit'] = -1
    status['error'] = str(e)
status['seconds'] = round(time.time() - t0)
for name in CFG['files']:
    path = os.path.join(OUT, name)
    if os.path.isfile(path):
        with open(path, 'rb') as returned:
            digest = hashlib.sha256()
            for block in iter(lambda: returned.read(1024 * 1024), b''):
                digest.update(block)
            status['files'][name] = digest.hexdigest()
with open(f'{OUT}/.status.tmp', 'w') as file:
    json.dump(status, file)
os.replace(f'{OUT}/.status.tmp', f'{OUT}/status.json')
print('status', json.dumps(status), flush=True)
`;
}
