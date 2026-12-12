import { execFileSync } from 'node:child_process';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { receiptBytes, sha256 } from './study-receipts.mjs';

export const repoUrl = 'https://github.com/SaarShai/king-down-chess.git';
const repoPath = repoUrl.slice('https://github.com/'.length);
const trustedOrigins = [repoUrl, `git@github.com:${repoPath}`, `ssh://git@github.com/${repoPath}`]
  .map(url => url.toLowerCase().replace(/\.git$/, ''));
export const sourcePaths = ['package.json', 'package-lock.json', '.npmrc', 'tsconfig.json', 'src',
  'tools/check-linked-install.mjs', 'tools/lib/results-root.mjs', 'sim/probes'];
export const git = (...args) => execFileSync('git', args, {
  stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' },
});
export const jobId = gameId => `game-${gameId}`;
const digest = value => sha256(receiptBytes(value));
const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const cuts = ['plyCap', 'adjudicatedDraw', 'adjudicatedResign'];
const ends = ['checkmate', 'stalemate', 'draw50', 'drawRepetition', 'drawMaterial', ...cuts];

export function withTemp(prefix, work, root = tmpdir()) {
  const dir = mkdtempSync(join(root, prefix));
  try { return work(dir); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

export function pinnedStudy(id, ref, args, shards) {
  let commit;
  try { commit = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).toString().trim(); }
  catch { throw new Error('Pinned commit is unavailable locally; fetch it before pushing'); }
  let origin;
  try { origin = git('remote', 'get-url', 'origin').toString().trim().toLowerCase().replace(/\.git$/, ''); }
  catch { throw new Error('A trusted origin for the public King Down repository is required'); }
  if (!trustedOrigins.includes(origin)) throw new Error('A trusted origin for the public King Down repository is required');
  if (!git('branch', '-r', '--list', 'origin/*', '--contains', commit).toString().trim()) {
    throw new Error('Pinned commit is not reachable from a fetched origin branch');
  }
  return withTemp('kd-kaggle-pin-', dir => {
    const entries = git('ls-tree', '-rz', '--full-tree', commit, '--', ...sourcePaths).toString().split('\0').filter(Boolean);
    if (entries.some(entry => !/^100(?:644|755) blob /.test(entry))) throw new Error('Pinned source contains a non-regular file');
    const paths = entries.map(entry => entry.slice(entry.indexOf('\t') + 1));
    const included = sourcePaths.filter(path => paths.some(name => name === path || name.startsWith(`${path}/`)));
    const archive = join(dir, 'source.tar');
    git('archive', `--output=${archive}`, commit, '--', ...included);
    execFileSync('tar', ['-xf', archive, '-C', dir]);
    if (!readFileSync(join(dir, 'package-lock.json')).equals(readFileSync('package-lock.json'))) {
      throw new Error('Pinned package lock differs; use a checkout with that lock and run npm ci');
    }
    for (let i = 0; i < args.length; i++) {
      const match = /^--(evalParams|fens)(?:=(.*))?$/.exec(args[i]);
      if (!match) continue;
      const value = match[2] ?? args[++i];
      if (!value || value.startsWith('--')) throw new Error(`--${match[1]} needs a value`);
      for (const name of (match[1] === 'fens' ? [value] : value.split(',').map(file => file.trim())).filter(Boolean)) {
        if (!name.startsWith('sim/probes/') || !paths.includes(name)) {
          throw new Error(`--${match[1]} files must be committed under sim/probes/ at the pin`);
        }
      }
    }
    const contentSha256 = sha256(Buffer.concat(paths.map(path =>
      Buffer.from(`${path}\0${sha256(readFileSync(join(dir, path)))}\n`))));
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
    const { spec, games } = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      import { tournamentSpecOf, schedule, gameRules } from './src/sim/tournament.ts';
      import { DEFAULT_RULES } from './src/rules/rules.ts';
      const spec = tournamentSpecOf(process.argv.slice(1));
      if (spec.mirrorOnly) throw new Error('--mirrorOnly cannot be recorded as a colour-paired study');
      if (![spec.pairs, spec.depth, spec.seed, spec.maxPlies, spec.openingRandomPlies].every(Number.isSafeInteger) ||
        spec.pairs < 1 || spec.depth < 1 || spec.maxPlies < 0 || spec.openingRandomPlies < 0) {
        throw new Error('Invalid tournament seed, pair count or budget');
      }
      const games = schedule(spec).map(game => ({
        ...game, beastChainMax: gameRules(spec, game.white, game.black).beastChainMax ?? DEFAULT_RULES.beastChainMax,
      }));
      console.log(JSON.stringify({ spec, games }));
    `, '--', 'run', '--id', id, ...args], {
      cwd: dir, env: { HOME: dir, TMPDIR: dir, KING_DOWN_RESULTS_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    }));
    const pairs = Map.groupBy(games, game => game.pairId);
    if (shards > pairs.size) throw new Error('More shards than scheduled colour pairs');
    if (games.some((game, index) => game.gameId !== index || game.pairId !== Math.floor(index / 2))) {
      throw new Error('Pinned tournament schedule has unsupported job or pair IDs');
    }
    const schedule = [...pairs].flatMap(([pairId, pair]) => {
      const [first, second] = pair;
      if (pair.length !== 2 || first.white !== second.black || first.black !== second.white ||
          first.seed !== second.seed || first.backRank !== second.backRank) {
        throw new Error('Pinned tournament schedule is not colour-paired');
      }
      const startSha256 = digest(first.fen ? { fen: first.fen } : { backRank: first.backRank });
      return pair.map((game, i) => ({ jobId: jobId(game.gameId), pairId: `pair-${pairId}`,
        seed: game.seed, color: i ? 'black' : 'white', startSha256 }));
    });
    return {
      id, kind: 'comparison', question: 'How do the tournament entrants score in colour-swapped games?',
      source: { commit, contentSha256 }, rules: { base: spec.ruleBase ?? 'defaults', patch: spec.rules, variants: spec.variants ?? {} },
      setup: { type: 'kaggle-tournament', args, shards, spec, games },
      bot: { depth: spec.depth, evalParams: spec.evalParams ?? {}, powerHold: spec.powerHold ?? {} },
      budget: { maxPlies: spec.maxPlies, openingRandomPlies: spec.openingRandomPlies, powerPlies: spec.powerPlies ?? null },
      seeds: [...new Set(games.map(game => game.seed))], schedule,
      metric: 'White score', stoppingRule: 'Finish each scheduled game at its rules ending or tournament cutoff',
    };
  });
}

export const outputNames = (id, shard, n) => [
  'status.json', `${id}.tournament.json`, `${id}.shard${shard}of${n}.jsonl`, `${id}.shard${shard}of${n}.log`,
];

export function readOutput(dir, names) {
  const files = new Map();
  for (const name of names) {
    const path = join(dir, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) continue;
    if (!stat.isFile()) throw new Error(`Returned ${name} is not a regular file`);
    files.set(name, readFileSync(path));
  }
  return files;
}

export function keepOutput(root, id, attemptId, files, observation) {
  const hashes = Object.fromEntries([...files].map(([name, bytes]) => [name, sha256(bytes)]));
  const index = receiptBytes({ ...observation, files: hashes });
  const parent = join(root, 'kaggle-downloads', id, attemptId);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const target = join(parent, sha256(index));
  withTemp('.download-', dir => {
    for (const [name, bytes] of files) writeFileSync(join(dir, name), bytes, { mode: 0o600 });
    writeFileSync(join(dir, 'import.json'), index, { mode: 0o600 });
    try { renameSync(dir, target); }
    catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code) || !existsSync(target)) throw error;
      if (!readFileSync(join(target, 'import.json')).equals(index) ||
          [...files].some(([name, bytes]) => !readFileSync(join(target, name)).equals(bytes))) {
        throw new Error('Existing Kaggle download differs from its recorded hash');
      }
    }
  }, parent);
}

function finishedRow(line, games, budget) {
  const game = JSON.parse(line);
  const { record: expected, receipt } = games.get(jobId(game?.gameId)) ?? {};
  const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
  const sides = (value, valid) => Array.isArray(value) && value.length === 2 && value.every(valid);
  if (!expected || ['gameId', 'pairId', 'a', 'b', 'white', 'black', 'backRank', 'seed', 'fen', 'tag', 'beastChainMax']
    .some(key => game[key] !== (key === 'tag' ? expected[key] || undefined : expected[key]))) {
    throw new Error('Returned game identity differs from its scheduled shard');
  }
  if (!ends.includes(game.reason) ||
      !(['checkmate', 'adjudicatedResign'].includes(game.reason) ? [0, 1].includes(game.result) : game.result === 0.5) ||
      !nonnegative(game.plies) || game.plies > budget || (game.reason === 'plyCap' && game.plies !== budget) ||
      !nonnegative(game.ms) || !Array.isArray(game.lans) || game.lans.length !== game.plies ||
      !game.lans.every(lan => typeof lan === 'string' && lan.length > 0) ||
      !sides(game.uses, value => nonnegative(value) && value <= game.plies) ||
      !sides(game.checks, value => nonnegative(value) && value <= game.plies) ||
      !sides(game.firstUse, (value) => value === null || (nonnegative(value) && value < game.plies)) ||
      game.firstUse.some((value, i) => (value === null) !== (game.uses[i] === 0))) {
    throw new Error('Returned game result, ending or metrics are invalid');
  }
  const { result, reason, plies, lans, uses, firstUse, checks } = game;
  return { ...receipt, status: 'finished', result, endReason: reason, metrics: { plies, lans, uses, firstUse, checks },
    ...(cuts.includes(reason) ? { cutoff: { reason, ply: plies, result } } : {}) };
}

export function readReturn(study, attempt, ref, shard, files, providerStatus) {
  const { id, source, setup: { spec, games, shards }, schedule } = study.record;
  const [statusName, specName, gamesName] = outputNames(id, shard, shards);
  const base = { version: 1, studyId: id, studySha256: study.sha256, attemptId: attempt.record.id, attemptSha256: attempt.sha256,
    source, providerJobId: ref };
  const failure = (reason, rows = [], corroborated = false) => ({
    report: { ...base, status: 'failed', reason, rows }, corroborated,
  });
  if (!files.has(statusName)) {
    if (['error', 'failed', 'canceled', 'cancelled'].includes(providerStatus)) {
      return failure('Provider reported a terminal failure without verified output');
    }
    return null;
  }
  const status = JSON.parse(decode(files.get(statusName)));
  if (!status || status.id !== id || status.shard !== `${shard}/${shards}` || status.providerJobId !== ref ||
      status.studySha256 !== study.sha256 || status.attemptId !== attempt.record.id || status.attemptSha256 !== attempt.sha256) {
    throw new Error('Notebook status identity differs from the pinned study or attempt');
  }
  const hashes = Object.fromEntries([...files].filter(([name]) => name !== statusName).map(([name, bytes]) => [name, sha256(bytes)]));
  if (!receiptBytes(hashes).equals(receiptBytes(status.files ?? null))) throw new Error('Notebook output file hashes differ');
  if (!Number.isSafeInteger(status.exit)) throw new Error('Invalid notebook exit status');
  if (status.source === null && status.exit !== 0 && !files.has(specName) && !files.has(gamesName)) {
    return failure('Notebook failed before verifying the pinned source');
  }
  if (status.source?.commit !== source.commit || status.source?.contentSha256 !== source.contentSha256) {
    throw new Error('Notebook source differs from the pin');
  }
  if ((files.has(gamesName) || status.exit === 0) && !files.has(specName)) throw new Error('Missing tournament spec');
  if (files.has(specName) && !receiptBytes(JSON.parse(decode(files.get(specName)))).equals(receiptBytes(spec))) {
    throw new Error('Returned tournament spec differs from the pin');
  }
  const lookup = new Map(attempt.record.jobIds.map(id => {
    const i = Number(id.slice('game-'.length));
    return [id, { record: games[i], receipt: schedule[i] }];
  }));
  const rows = files.has(gamesName)
    ? decode(files.get(gamesName)).split('\n').filter(Boolean).map(line => finishedRow(line, lookup, spec.maxPlies)) : [];
  if (status.exit !== 0) return failure(`Notebook exited with code ${status.exit}`, rows, true);
  if (new Set(rows.map(row => row.jobId)).size !== lookup.size) {
    return { report: { ...base, status: 'partial', rows, reason: 'Notebook did not return all scheduled games' }, corroborated: true };
  }
  return { report: { ...base, status: 'complete', rows }, corroborated: true };
}
