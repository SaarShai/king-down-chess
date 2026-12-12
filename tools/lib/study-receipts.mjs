import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, mkdirSync, openSync,
  readdirSync, readFileSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resultsRoot } from './results-root.mjs';

const VERSION = 1;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const COLOURS = ['white', 'black'];
const CUTOFFS = ['plyCap', 'adjudicatedDraw', 'adjudicatedResign'];
const ENDS = ['checkmate', 'stalemate', 'draw50', 'drawRepetition', 'drawMaterial', ...CUTOFFS];
const own = Object.hasOwn;
const text = value => typeof value === 'string' && value.trim().length > 0;
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const object = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const nonempty = value => Array.isArray(value) && value.length > 0;
const timestamp = value => {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && new Date(ms).toISOString() === value;
};

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function fields(record, required, optional = []) {
  return object(record) && required.every(key => own(record, key)) &&
    Object.keys(record).every(key => required.includes(key) || optional.includes(key));
}

function canonical(value) {
  if (Array.isArray(value)) return Array.from(value, canonical);
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  check(value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value), 'Receipt data must be JSON');
  return value;
}

export const receiptBytes = value => Buffer.from(JSON.stringify(canonical(value)) + '\n');
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function readBytes(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    check(fstatSync(fd).isFile(), 'Receipt is not a regular file');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readOptional(path) {
  try { return readBytes(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function syncParents(root, dir) {
  for (;;) {
    const fd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY);
    try { fsyncSync(fd); }
    finally { closeSync(fd); }
    if (dir === root) break;
    dir = dirname(dir);
  }
}

function publish(root, path, bytes, reuse = true) {
  check(statSync(root, { throwIfNoEntry: false })?.isDirectory(), 'Provision the results root before writing receipts');
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, `.write-${randomUUID()}`);
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try { linkSync(temp, path); }
    catch (error) {
      if (error.code !== 'EEXIST' || !reuse) throw error;
      check(readBytes(path).equals(bytes), 'Immutable receipt already holds different content');
    }
  } finally {
    unlinkSync(temp);
  }
  syncParents(root, dir);
  return sha256(bytes);
}

function decode(bytes) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

function load(path) {
  const bytes = readOptional(path);
  if (!bytes) return null;
  const record = decode(bytes);
  check(receiptBytes(record).equals(bytes), 'Stored receipt differs from its canonical encoding');
  return { record, sha256: sha256(bytes) };
}

function entries(path, select) {
  try { return readdirSync(path, { withFileTypes: true }).filter(select).map(entry => entry.name).sort(); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return [];
  }
}

function validSource(source) {
  return fields(source, ['commit', 'contentSha256']) &&
    matches(COMMIT, source.commit) && matches(SHA256, source.contentSha256);
}

function studySchedule(study, id) {
  const profiles = ['rules', 'setup', 'bot', 'budget'];
  check(fields(study, ['version', 'id', 'kind', 'question', 'source', ...profiles, 'seeds', 'metric', 'stoppingRule', 'schedule']) &&
    study.version === VERSION && study.id === id && ['comparison', 'training'].includes(study.kind) &&
    validSource(study.source) && [study.question, study.metric, study.stoppingRule].every(text) &&
    profiles.every(key => object(study[key]) && Object.keys(study[key]).length) &&
    nonempty(study.seeds) && nonempty(study.schedule), 'Invalid study');
  const seeds = new Set(study.seeds);
  check(seeds.size === study.seeds.length && [...seeds].every(seed => Number.isSafeInteger(seed) || text(seed)), 'Invalid study seeds');
  const jobs = new Map(), pairs = new Map(), artifacts = new Set();
  const comparison = study.kind === 'comparison';
  for (const job of study.schedule) {
    check(fields(job, ['jobId', 'seed', ...(comparison ? ['pairId', 'color', 'startSha256'] : ['artifactId'])]) &&
      matches(ID, job.jobId) && !jobs.has(job.jobId) && seeds.has(job.seed), 'Invalid or duplicate scheduled job');
    jobs.set(job.jobId, job);
    if (comparison) {
      check(matches(ID, job.pairId) && COLOURS.includes(job.color) && matches(SHA256, job.startSha256), 'Invalid comparison job');
      const pair = pairs.get(job.pairId);
      check(!pair || (pair.length === 1 && pair[0].color !== job.color && pair[0].seed === job.seed &&
        pair[0].startSha256 === job.startSha256), 'Invalid colour pair');
      pairs.set(job.pairId, [...(pair ?? []), job]);
    } else {
      check(matches(ID, job.artifactId) && !artifacts.has(job.artifactId), 'Invalid or duplicate training artifact');
      artifacts.add(job.artifactId);
    }
  }
  check([...pairs.values()].every(pair => pair.length === 2), 'Study schedule has an unpaired colour');
  return { jobs, pairs };
}

function validSelection(jobIds, jobs) {
  return nonempty(jobIds) && jobIds.length === new Set(jobIds).size && jobIds.every(id => jobs.has(id));
}

function validateDispatch(outcome) {
  check((fields(outcome, ['status', 'providerJobId']) && outcome.status === 'accepted' && text(outcome.providerJobId)) ||
    (fields(outcome, ['status', 'reason']) && outcome.status === 'refused' && text(outcome.reason)), 'Invalid dispatch outcome');
}

function scoreMatches(reason, result) {
  return reason === 'checkmate' || reason === 'adjudicatedResign' ? [0, 1].includes(result) : result === 0.5;
}

function validateReturn(report, study, attempt, jobs, dispatch) {
  const plan = study.record, launch = attempt.record;
  check(fields(report, ['version', 'studyId', 'studySha256', 'attemptId', 'attemptSha256', 'source', 'providerJobId', 'status', 'rows'], ['reason']) &&
    report.version === VERSION && report.studyId === plan.id && report.studySha256 === study.sha256 &&
    report.attemptId === launch.id && report.attemptSha256 === attempt.sha256 &&
    validSource(report.source) && report.source.commit === plan.source.commit &&
    report.source.contentSha256 === plan.source.contentSha256, 'Return study, attempt or source identity differs');
  check(text(report.providerJobId) && dispatch?.status !== 'refused' &&
    (!dispatch || dispatch.providerJobId === report.providerJobId), 'Return does not match dispatch');
  check(['complete', 'partial', 'failed'].includes(report.status) && Array.isArray(report.rows) &&
    (own(report, 'reason') ? report.status !== 'complete' && text(report.reason) : report.status !== 'failed'), 'Invalid return status');
  const scheduled = new Set(launch.jobIds), seen = new Set(), artifacts = new Set();
  let failed = false;
  for (const row of report.rows) {
    check(object(row) && scheduled.has(row.jobId), 'Unscheduled job in return');
    seen.add(row.jobId);
    if (row.status === 'failed') {
      check(fields(row, ['jobId', 'status', 'reason']) && text(row.reason), 'Invalid failed job');
      failed = true;
      continue;
    }
    const job = jobs.get(row.jobId);
    check(row.status === 'finished' && row.seed === job.seed, 'Returned job status or seed differs');
    if (own(row, 'metrics')) check(object(row.metrics) && canonical(row.metrics), 'Invalid job metrics');
    if (plan.kind === 'training') {
      check(fields(row, ['jobId', 'status', 'seed', 'artifactId', 'artifactSha256'], ['metrics']) &&
        row.artifactId === job.artifactId && matches(SHA256, row.artifactSha256), 'Training artifact identity differs');
      artifacts.add(row.artifactSha256);
    } else {
      check(fields(row, ['jobId', 'status', 'seed', 'pairId', 'color', 'startSha256', 'endReason', 'result'], ['cutoff', 'metrics']) &&
        row.pairId === job.pairId && row.color === job.color && row.startSha256 === job.startSha256, 'Comparison schedule differs');
      check(ENDS.includes(row.endReason) && scoreMatches(row.endReason, row.result), 'Invalid game end reason or result');
      if (own(row, 'cutoff')) {
        check(fields(row.cutoff, ['reason', 'ply', 'result']) && CUTOFFS.includes(row.cutoff.reason) &&
          Number.isSafeInteger(row.cutoff.ply) && row.cutoff.ply >= 0 && scoreMatches(row.cutoff.reason, row.cutoff.result) &&
          (!row.endReason.startsWith('adjudicated') ||
            (row.endReason === row.cutoff.reason && row.result === row.cutoff.result)), 'Invalid game cutoff');
      }
    }
  }
  check(report.status !== 'complete' || (!failed && seen.size === scheduled.size), 'Complete return is missing successful jobs');
  return artifacts;
}

export function openStudyReceipts(root = resultsRoot()) {
  const results = resolve(root);
  const home = join(results, 'study-receipts');
  const put = (path, bytes, reuse) => publish(results, path, bytes, reuse);
  const studyDir = id => {
    check(matches(ID, id), 'Invalid study ID');
    return join(home, id);
  };
  const attemptDir = (studyId, id) => {
    check(matches(ID, id), 'Invalid attempt ID');
    return join(studyDir(studyId), 'attempts', id);
  };
  const readStudy = id => {
    const study = load(join(studyDir(id), 'study.json'));
    check(study, 'Study is not registered');
    return { study, ...studySchedule(study.record, id) };
  };
  const readAttempt = (study, jobs, id) => {
    const dir = attemptDir(study.record.id, id);
    const attempt = load(join(dir, 'attempt.json'));
    if (!attempt) return null;
    const record = attempt.record;
    check(fields(record, ['version', 'id', 'studyId', 'studySha256', 'host', 'provider', 'jobIds', 'createdAt']) &&
      record.version === VERSION && record.id === id && record.studyId === study.record.id &&
      record.studySha256 === study.sha256 && text(record.host) && text(record.provider) &&
      timestamp(record.createdAt) && validSelection(record.jobIds, jobs), 'Stored attempt differs from study');
    const dispatch = load(join(dir, 'dispatch.json'))?.record;
    if (dispatch !== undefined) validateDispatch(dispatch);
    return { dir, attempt, dispatch };
  };

  function registerStudy(plan) {
    const dir = studyDir(plan?.id);
    check(!own(plan, 'version') || plan.version === VERSION, 'Unsupported study receipt version');
    const record = { ...plan, version: VERSION };
    studySchedule(record, record.id);
    return { record, sha256: put(join(dir, 'study.json'), receiptBytes(record)) };
  }

  function recordDispatch(studyId, attemptId, outcome) {
    const { study, jobs } = readStudy(studyId);
    const entry = readAttempt(study, jobs, attemptId);
    check(entry, 'Attempt is not registered');
    validateDispatch(outcome);
    return put(join(entry.dir, 'dispatch.json'), receiptBytes(outcome));
  }

  async function dispatchAttempt(studyId, target, launch) {
    const { study, jobs } = readStudy(studyId);
    check(fields(target, ['host', 'provider', 'jobIds']) && text(target.host) && text(target.provider) &&
      validSelection(target.jobIds, jobs) && typeof launch === 'function', 'Invalid attempt target');
    const id = randomUUID();
    const record = { ...target, jobIds: [...target.jobIds], version: VERSION, id, studyId, studySha256: study.sha256,
      createdAt: new Date().toISOString() };
    const sha256 = put(join(attemptDir(studyId, id), 'attempt.json'), receiptBytes(record), false);
    const attempt = { record, sha256 };
    const outcome = await launch({ study, attempt });
    recordDispatch(studyId, id, outcome);
    return { ...attempt, outcome };
  }

  function stageReturn(studyId, attemptId, { bytes, sha256: expectedSha256, artifacts = new Map() }) {
    const { study, jobs } = readStudy(studyId);
    const entry = readAttempt(study, jobs, attemptId);
    check(entry, 'Attempt is not registered');
    check(Buffer.isBuffer(bytes) && sha256(bytes) === expectedSha256, 'Return file hash differs');
    const report = decode(bytes);
    const refs = validateReturn(report, study, entry.attempt, jobs, entry.dispatch);
    check(artifacts instanceof Map && [...artifacts.keys()].every(hash => refs.has(hash)), 'Unexpected training artifact');
    for (const hash of refs) {
      const path = join(entry.dir, 'artifacts', hash);
      const blob = artifacts.get(hash);
      if (blob !== undefined) {
        check(Buffer.isBuffer(blob) && sha256(blob) === hash, 'Training artifact hash differs');
        put(path, blob);
      } else {
        const stored = readOptional(path);
        check(stored && sha256(stored) === hash, 'Missing or changed training artifact');
      }
    }
    return put(join(entry.dir, 'returns', `${expectedSha256}.json`), bytes);
  }

  function reconcileStudy(id) {
    const { study, jobs, pairs } = readStudy(id);
    const variants = new Map(), attempts = [];
    for (const attemptId of entries(join(studyDir(id), 'attempts'), entry => entry.isDirectory() && matches(ID, entry.name))) {
      const entry = readAttempt(study, jobs, attemptId);
      if (!entry) continue;
      const { dir, attempt, dispatch } = entry;
      const returns = [], invalidReturns = [], failures = [], claims = [];
      for (const name of entries(join(dir, 'returns'), entry => /^[0-9a-f]{64}\.json$/.test(entry.name))) {
        const hash = name.slice(0, -5);
        try {
          const bytes = readBytes(join(dir, 'returns', name));
          check(sha256(bytes) === hash, 'Staged return hash differs');
          const report = decode(bytes);
          for (const ref of validateReturn(report, study, attempt, jobs, dispatch)) {
            check(sha256(readBytes(join(dir, 'artifacts', ref))) === ref, 'Staged artifact hash differs');
          }
          claims.push({ hash, report });
        } catch (error) {
          invalidReturns.push({ sha256: hash, reason: error.message });
        }
      }
      const disagreement = new Set(claims.map(({ report }) => report.providerJobId)).size > 1;
      const seen = new Set();
      for (const { hash, report } of claims) {
        if (disagreement) {
          invalidReturns.push({ sha256: hash, reason: 'Returns claim different provider job IDs' });
          continue;
        }
        returns.push({ sha256: hash, status: report.status, providerJobId: report.providerJobId, reason: report.reason });
        for (const row of report.rows) {
          if (row.status === 'failed') {
            failures.push({ returnSha256: hash, jobId: row.jobId, reason: row.reason });
            continue;
          }
          seen.add(row.jobId);
          if (!variants.has(row.jobId)) variants.set(row.jobId, new Map());
          const rows = variants.get(row.jobId);
          const digest = sha256(receiptBytes(row));
          if (!rows.has(digest)) rows.set(digest, { row, sources: [] });
          const { sources } = rows.get(digest);
          if (sources.at(-1)?.returnSha256 !== hash) sources.push({ attemptId, returnSha256: hash });
        }
      }
      const returnStatus = ['complete', 'failed', 'partial'].find(status => returns.some(report => report.status === status)) ??
        (dispatch?.status === 'refused' ? 'notExpected' : 'unknown');
      attempts.push({ attempt, dispatch: dispatch ?? { status: 'unknown' }, returnStatus, returns, invalidReturns, failures,
        missingJobIds: attempt.record.jobIds.filter(jobId => !seen.has(jobId)) });
    }
    const verified = new Map(), conflicts = [];
    for (const [jobId] of jobs) {
      const rows = [...(variants.get(jobId)?.values() ?? [])];
      if (rows.length > 1) conflicts.push({ jobId, variants: rows });
      else if (rows.length === 1) verified.set(jobId, rows[0]);
    }
    const completePairs = [], unpairedJobIds = [];
    for (const [pairId, pair] of pairs) {
      const rows = COLOURS.map(color => verified.get(pair.find(job => job.color === color).jobId)?.row);
      if (rows.every(Boolean)) {
        completePairs.push({ pairId, white: rows[0], black: rows[1],
          cutoff: rows.some(row => CUTOFFS.includes(row.endReason) || own(row, 'cutoff')) });
      } else {
        unpairedJobIds.push(...rows.filter(Boolean).map(row => row.jobId));
      }
    }
    const starts = new Map();
    if (pairs.size) {
      for (const [pairId, [job]] of pairs) {
        if (!starts.has(job.startSha256)) starts.set(job.startSha256, []);
        starts.get(job.startSha256).push({ studyId: id, pairId });
      }
      for (const studyId of entries(home, entry => entry.isDirectory() && entry.name !== id && matches(ID, entry.name))) {
        const other = load(join(studyDir(studyId), 'study.json'));
        if (!other) continue;
        for (const [pairId, [job]] of studySchedule(other.record, studyId).pairs) {
          starts.get(job.startSha256)?.push({ studyId, pairId });
        }
      }
    }
    const reusedStarts = [...starts].filter(([, uses]) => uses.length > 1).map(([startSha256, uses]) => ({ startSha256, uses }));
    return { study, attempts, verified: [...verified.values()], conflicts, completePairs, unpairedJobIds, reusedStarts,
      missingJobIds: [...jobs.keys()].filter(jobId => !variants.has(jobId)) };
  }

  return { registerStudy, dispatchAttempt, recordDispatch, stageReturn, reconcileStudy };
}
