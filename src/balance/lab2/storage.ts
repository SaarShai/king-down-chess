import { spawn } from 'node:child_process';
import { createReadStream, fdatasyncSync, closeSync, constants, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, renameSync, rmSync, ftruncateSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { effectiveEvaluator } from '../../ai/eval';
import { MATE } from '../../ai/search';
import { Game } from '../../game';
import { TAG_POWER } from '../../rules/engine';
import { toFen } from '../../rules/setup';
import { canonical, digest } from '../../sim/identity';
import { exactKeys, LabError, requireLab, rowKey, same, whole } from './campaign';
import { evaluatorTables, gameRules } from './contexts';
import type { LabJob, LabRecord, ScheduleColor } from './types';

export interface RunFiles { jsonl: string; header: string }
const RESULTS = [0, 0.5, 1];
const ENDS = new Set(['checkmate', 'stalemate', 'draw50', 'drawRepetition', 'drawMaterial']);
const CUTS = new Set(['plyCap', 'adjudicatedDraw', 'adjudicatedResign']);
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function exclusiveJson(path: string, value: unknown, reuse = false): void {
  const dir = mkdtempSync(join(dirname(path), '.lab-json-'));
  try {
    const tmp = join(dir, 'file');
    writeFileSync(tmp, canonical(value) + '\n', { flag: 'wx', mode: 0o600, flush: true });
    try { linkSync(tmp, path); }
    catch (e) {
      if (!reuse || (e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const stat = lstatSync(path);
      requireLab(stat.isFile() && readFileSync(path, 'utf8') === readFileSync(tmp, 'utf8'), 'Header holds another run: ' + path);
    }
  } finally { rmSync(dir, { recursive: true }); }
}

export function safeId(id: string): void {
  requireLab(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id), 'Invalid lab run id');
}

export function runFiles(out: string, id: string, shard?: { k: number; n: number }): RunFiles {
  safeId(id);
  return {
    jsonl: join(out, `${id}${shard ? `.shard${shard.k}of${shard.n}` : ''}.jsonl`),
    header: join(out, `${id}.lab2.json`),
  };
}

function checkCutoff(r: LabRecord, j: LabJob): void {
  requireLab(!!r.rulesStatus && (ENDS.has(r.rulesStatus) && r.reason === r.rulesStatus ||
    r.rulesStatus === 'playing' && CUTS.has(r.reason)), 'Recorded ending differs from the rules');
  requireLab(r.endProfile !== 'natural' || !r.reason.startsWith('adjudicated'), 'Natural game records an adjudicated result');
  if (r.cutoff === null) {
    requireLab(!CUTS.has(r.reason), 'Missing cutoff');
    return;
  }
  requireLab(r.cutoff && whole(r.cutoff.ply) && r.cutoff.ply <= r.plies && CUTS.has(r.cutoff.reason) &&
    RESULTS.includes(r.cutoff.result) && ((r.cutoff.reason === 'adjudicatedResign') === (r.cutoff.result !== 0.5)), 'Invalid cutoff');
  exactKeys(r.cutoff, ['ply', 'reason', 'result'], 'cutoff');
  if (r.cutoff.reason === 'plyCap') requireLab(r.reason === 'plyCap' && r.cutoff.ply === j.maxPlies && r.plies === j.maxPlies, 'Incorrect ply cap');
  else if (r.endProfile === 'throughput') requireLab(r.cutoff.reason === r.reason && r.cutoff.ply === r.plies && r.cutoff.result === r.result, 'Incorrect adjudication');
  else requireLab(r.continuationKey && (r.rulesStatus === 'playing' || r.cutoff.ply < r.plies), 'Cutoff lacks a matched continuation');
}

export function validateRecord(row: unknown, job: LabJob, src: string, replay: boolean): LabRecord {
  const j = job, r = row as LabRecord;
  const common = {
    mode: j.mode, arm: j.arm, gameId: j.gameId, pairId: j.pairId, pair: j.pair, subjectWhite: j.subjectWhite,
    white: j.white, black: j.black, seed: j.seed, backRank: j.backRank, kings: j.kings, hands: j.hands,
    evaluators: j.evaluators, specKey: j.specKey, src, endProfile: j.endProfile, continuationKey: j.continuationKey ?? null,
    ...(j.expected && { ...j.expected, stratum: j.stratum }),
  };
  const grades = j.expected && j.mode === 'cards4' && j.arm === 'four-mirror';
  exactKeys(r, [
    ...Object.keys(common), 'startFen', 'result', 'subjectScore', 'reason', 'rulesStatus', 'cutoff', 'plies', 'turns',
    'ms', 'lead', 'cardPlays', 'moves', ...(grades ? ['gradeWhiteCp'] : []),
  ], 'game record');
  requireLab(Object.entries(common).every(([k, v]) => same(r[k as keyof LabRecord], v)), 'Foreign game row or start tuple');
  requireLab(typeof r.startFen === 'string' && RESULTS.includes(r.result) &&
    r.subjectScore === (j.subjectWhite ? r.result : 1 - r.result) &&
    whole(r.plies) && r.plies <= j.maxPlies && whole(r.turns) && r.turns <= r.plies &&
    finite(r.ms) && r.ms >= 0 && Array.isArray(r.moves) && r.moves.length === r.plies && Array.isArray(r.cardPlays), 'Invalid game record');
  requireLab(r.lead && typeof r.lead === 'object' &&
    Object.values(r.lead).flat().every(finite), 'Invalid lead metrics');
  exactKeys(r.lead, ['drama', 'uncertaintyLate', 'leadChange', 'killerMove', 'permanence', 'decisionCost', 'decisionAsymmetry'], 'lead metrics');
  requireLab(Array.isArray(r.lead.decisionCost) && r.lead.decisionCost.length === 2, 'Invalid decision cost');
  requireLab(!grades || Array.isArray(r.gradeWhiteCp) && r.gradeWhiteCp.length === r.plies && r.gradeWhiteCp.every(finite), 'Missing neutral grades');
  requireLab(r.reason !== 'plyCap' || r.plies === j.maxPlies, 'Incorrect ply cap');
  checkCutoff(r, j);
  for (const [ply, move] of r.moves.entries()) {
    requireLab(move && typeof move.lan === 'string' && [0, 1].includes(move.by!) && whole(move.legal) && move.legal > 0 &&
      finite(move.ms) && move.ms >= 0 && ['cp', 'gap'].every(k => !(k in move) || finite(move[k as 'cp'])) &&
      ['depth', 'nodes'].every(k => !(k in move) || whole(move[k as 'depth'])), 'Invalid move record');
    const optional = ['cp', 'gap', 'depth', 'nodes', 'requestedEvaluator', 'effectiveEvaluator', 'leafCalls', 'fallbackLeaves'];
    exactKeys(move, ['lan', 'by', 'legal', 'ms', ...optional.filter(k => k in move)], 'move record');
    if (j.expected && ply >= j.openingRandomPlies) {
      requireLab(finite(move.cp) && whole(move.depth) && (move.depth === j.search.depth || Math.abs(move.cp) >= MATE - 1000) &&
        whole(move.nodes) && move.requestedEvaluator === j.evaluators[move.by!] &&
        ['residual', 'linear'].includes(move.effectiveEvaluator!) && whole(move.leafCalls) && whole(move.fallbackLeaves) &&
        move.fallbackLeaves <= move.leafCalls && (move.requestedEvaluator !== 'linear' || move.fallbackLeaves === 0),
      'Missing or incomplete registered search trace');
    }
  }
  if (!replay) return r;

  const game = new Game(j.backRank, gameRules(j.kings, j.hands));
  if (j.fen) game.load(game.context.fromFen(j.fen));
  requireLab(toFen(game.pos) === r.startFen, 'Recorded FEN differs from the scheduled start');
  const plays: LabRecord['cardPlays'] = [];
  let turns = 0;
  for (const [ply, move] of r.moves.entries()) {
    requireLab(game.status === 'playing' && move.by === game.pos.turn && move.legal === game.legal.length, 'Replay differs from the move trace');
    if (j.expected && ply >= j.openingRandomPlies) {
      requireLab(move.effectiveEvaluator === effectiveEvaluator(game.pos, evaluatorTables(j.evaluators[move.by])), 'Effective evaluator differs from replay');
    }
    const before = game.pos.used?.[move.by] ?? 0;
    requireLab(game.playLan([move.lan]) === 1, 'Illegal LAN in game record');
    const played = game.history.at(-1)!;
    const fresh = (game.pos.used?.[move.by] ?? 0) & ~before;
    if (ply === 0 || r.moves[ply - 1].by !== move.by) turns++;
    if (fresh && j.hands[move.by].length) {
      for (const [i, card] of j.hands[move.by].entries()) if (fresh >> i & 1) {
        const effect = played.move.via && played.move.power;
        plays.push({ side: move.by, card, ply, ...(effect && { effect: TAG_POWER[effect] }) });
      }
    }
  }
  const result = game.status === 'checkmate' ? (game.pos.turn === 0 ? 0 : 1) : r.reason === 'adjudicatedResign' ? r.cutoff?.result : 0.5;
  requireLab(game.status === r.rulesStatus && r.result === result && r.turns === Math.ceil(turns / 2) && same(r.cardPlays, plays),
    'Game result, turns or card spend differs from replay');
  return r;
}

export const gameKey = (j: LabJob): string => j.expected ? rowKey(j.expected.arm, j.expected.block, j.expected.color) : canonical([j.mode, j.gameId]);

/** Scan only newline-committed rows. An incomplete tail is recoverable only in a partial shard. */
export async function readRows(path: string, jobs: readonly LabJob[], src: string,
  visit: (key: string, row: LabRecord, hash: string) => void, partial = false) {
  const info = lstatSync(path);
  requireLab(info.isFile(), 'Shard must be a regular file');
  const expected = new Map(jobs.map(j => [gameKey(j), j]));
  requireLab(expected.size === jobs.length, 'Duplicate scheduled keys');
  const bytes = createHash('sha256');
  let tail: Buffer = Buffer.alloc(0), offset = 0, line = 0;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  for await (const chunk of createReadStream(path, { fd })) {
    const raw = chunk as Buffer;
    bytes.update(raw);
    tail = tail.length ? Buffer.concat([tail, raw]) : raw;
    let start = 0, nl: number;
    while ((nl = tail.indexOf(10, start)) !== -1) {
      const text = tail.subarray(start, nl).toString('utf8');
      start = nl + 1;
      line++;
      try {
        const row = JSON.parse(text) as LabRecord;
        const key = jobs[0]?.expected ? rowKey(row.arm, row.block!, row.color as ScheduleColor) : canonical([row.mode, row.gameId]);
        const job = expected.get(key);
        requireLab(job, 'Foreign game key');
        visit(key, validateRecord(row, job, src, true), digest(row));
      } catch (e) {
        throw new LabError(`${path} line ${line}. ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    tail = tail.subarray(start);
    offset += start;
  }
  requireLab(partial || tail.length === 0, 'Incomplete line in completed shard: ' + path);
  const after = lstatSync(path);
  requireLab(info.dev === after.dev && info.ino === after.ino && info.size === after.size && info.mtimeMs === after.mtimeMs,
    'Shard changed while it was read: ' + path);
  return { bytes: bytes.digest('hex'), offset };
}

/** The lock drops when the writer exits, even after a forced stop. */
async function withWriter<T>(path: string, fn: () => Promise<T>): Promise<T> {
  const child = spawn('perl', ['-MFcntl=:flock,O_RDWR,O_CREAT,O_NOFOLLOW', '-e',
    'sysopen(my $f, $ARGV[0], O_RDWR|O_CREAT|O_NOFOLLOW, 0600) or exit 2; flock($f, LOCK_EX|LOCK_NB) or exit 2; $|=1; print "ready\n"; <STDIN>;', path],
  { stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdin.on('error', () => {});
  const exit = new Promise<void>(done => {
    child.once('error', () => done());
    child.once('close', () => done());
  });
  let ready = false;
  try {
    for await (const chunk of child.stdout) {
      ready ||= String(chunk).includes('ready');
      if (ready) break;
    }
    requireLab(ready, 'Another writer owns the shard or its lock cannot open');
    return await fn();
  } finally {
    child.stdin.end();
    await exit;
  }
}

/** Resume only this shard. Publish one complete file and leave an interrupted pair in its partial file. */
export async function runShard(f: RunFiles, header: object, jobs: readonly LabJob[], src: string,
  play: (todo: readonly LabJob[], write: (r: LabRecord) => void) => Promise<void>,
  verifySource: () => void = () => {}): Promise<number> {
  requireLab(jobs.length > 0, 'Shard has no games', 3);
  mkdirSync(dirname(f.jsonl), { recursive: true });
  const physical = resolve(f.jsonl), partial = physical + '.part';
  return withWriter(physical + '.lock', async () => {
    exclusiveJson(f.header, header, true);
    const done = new Map<string, string>();
    const visit = (k: string, _r: LabRecord, hash: string): void => {
      requireLab(!done.has(k) || done.get(k) === hash, 'Conflicting retry');
      done.set(k, hash);
    };
    const completed = lstatSync(physical, { throwIfNoEntry: false });
    if (completed) {
      requireLab(!lstatSync(partial, { throwIfNoEntry: false }), 'Completed and partial shard both exist');
      await readRows(physical, jobs, src, visit);
      requireLab(done.size === jobs.length, 'Completed shard has missing games');
      return 0;
    }
    let fd: number;
    if (lstatSync(partial, { throwIfNoEntry: false })) {
      const { offset } = await readRows(partial, jobs, src, visit, true);
      fd = openSync(partial, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
      ftruncateSync(fd, offset);
    } else fd = openSync(partial, 'ax', 0o600);
    const todo = jobs.filter(j => !done.has(gameKey(j)));
    const expected = new Map(todo.map(j => [j.gameId, j]));
    try {
      await play(todo, row => {
        const job = expected.get(row.gameId);
        requireLab(job, 'Worker returned a foreign or duplicate game');
        validateRecord(row, job, src, false);
        writeFileSync(fd, canonical(row) + '\n');
        fdatasyncSync(fd);
        expected.delete(row.gameId);
      });
      requireLab(expected.size === 0, 'Shard has missing games', 3);
      verifySource();
    } finally { closeSync(fd); }
    renameSync(partial, physical);
    return todo.length;
  });
}
