import { describe, expect, it, onTestFinished, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000 }); // the cases play whole games; under load one takes more than vitest's 5 s
import type { Rules } from '../rules/rules';
import { B, G, LETTERS, M, N, P, Q, R } from '../rules/engine';
import { F, GAME, type StoredGame, addGame, at, countGame, fromRun, fromTournament, median, newTally, reportText, summarise, total, verdict } from '../../tools/piece-activity';
import { playGame } from './game';
import { type TournamentSpec, compress, gameSpec, schedule } from './tournament';

const CLASSIC = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';

/**
 * 86 plies on the classic army: two pawn moves and Qd8xd5 (plies 1–4), then the g1 and b8 knights
 * step out and back, except Qd5xa2 at ply 50 and Ra1xa2 at ply 85.
 */
function knightsGame(openingPlies = 0): StoredGame {
  const lans = ['e2-e4', 'd7-d5', 'e4xd5', 'Qd8xd5'];
  let w = 'g1', b = 'b8';
  for (let i = 4; i < 86; i++) {
    if (i === 49) lans.push('Qd5xa2');
    else if (i === 84) lans.push('Ra1xa2');
    else if (i % 2 === 0) { const to = w === 'g1' ? 'f3' : 'g1'; lans.push(`N${w}-${to}`); w = to; }
    else { const to = b === 'b8' ? 'c6' : 'b8'; lans.push(`N${b}-${to}`); b = to; }
  }
  return { key: 'knights', gameId: 0, startFen: CLASSIC, lans, rules: {}, openingPlies, result: 1, ordinary: true };
}

describe('piece activity counting', () => {
  it('uses the recorded limit when checking a historical 13-capture game', () => {
    const game = { ...knightsGame(), startFen: '7k/ppppppp1/S6p/2nnbbr1/8/8/8/7K w - - 0 1',
      lans: ['Sa6xa7xb7xc7xd7xe7xf7xg7xh6xg5xf5xe5xd5xc5'] };
    expect(() => countGame(game)).not.toThrow();
    expect(() => countGame({ ...game, rules: { beastChainMax: 3 } })).toThrow(/legal/);
  });

  it('counts moves, captures, phases, first moves and never-moved pieces', () => {
    const { row, first } = countGame(knightsGame());
    const v = (t: number, f: number): number => row[at(t, f)];
    expect([Q, R, B, N].map(t => v(t, F.start))).toEqual([2, 4, 4, 4]);
    expect([Q, R, B, N].map(t => [v(t, F.moves), v(t, F.caps)])).toEqual([[2, 2], [1, 1], [0, 0], [80, 0]]);
    // Starting pieces that moved: one queen, one rook, no bishop, two knights.
    expect([Q, R, B, N].map(t => v(t, F.moved))).toEqual([1, 1, 0, 2]);
    expect([first[Q], first[R], first[B], first[N]]).toEqual([[4], [85], [], [5, 6]]);
    // Moves + captures per phase: opening plies 1–30, middle 31–80, end 81+.
    const ev = (t: number): number[] => [0, 1, 2].map(ph => v(t, F.ev + ph));
    expect([ev(Q), ev(R), ev(B), ev(N)]).toEqual([[2, 2, 0], [0, 0, 2], [0, 0, 0], [26, 49, 5]]);
    // Exposure: the mover's pieces of the type at each ply. Black's queen is gone for ply 86.
    const exp = (t: number): number[] => [0, 1, 2].map(ph => v(t, F.exp + ph));
    expect([exp(Q), exp(N)]).toEqual([[30, 50, 5], [60, 100, 12]]);
    expect([row[GAME], row[GAME + 1], row[GAME + 2], row[GAME + 3]]).toEqual([1, 0, 1, 86]);
    expect(median(first[N])).toBe(5.5);

    const st = summarise(row, [Q, R, B, N], new Set()).get(N)!;
    expect(st.movesPer).toBe(20);
    expect(st.movesX).toBeCloseTo(20 / (83 / 14), 9);
    expect(st.instUsed).toBe(0.5);
    expect(st.act).toEqual([26 / 60, 49 / 100, 5 / 12]);
    expect(st.whole).toBeCloseTo(80 / 172, 12);
    expect(summarise(row, [Q, R, B, N], new Set()).get(Q)!.capsX).toBeCloseTo(1 / (3 / 14), 9);
  });

  it('leaves the random opening plies out', () => {
    const { row, first } = countGame(knightsGame(4));
    expect([row[at(Q, F.moves)], row[at(Q, F.caps)]]).toEqual([1, 1]);
    expect(first[Q]).toEqual([50]);
    expect([row[at(N, F.ev)], row[at(N, F.exp)], row[at(Q, F.exp)]]).toEqual([26, 52, 26]);
  });

  it('compares games with and without a piece in the army', () => {
    const tally = newTally();
    addGame(tally, knightsGame());
    addGame(tally, { key: 'maester', gameId: 1, startFen: 'rnbmkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBMKBNR w - - 0 1', lans: ['e2-e4', 'e7-e5'], rules: {}, openingPlies: 0, result: 0.5, ordinary: true });
    addGame(tally, { ...knightsGame(), key: 'powers', ordinary: false });
    expect([tally.rows.length, tally.powers, tally.failed.length]).toEqual([2, 1, 0]);
    const st = summarise(total(tally.rows), [Q, R, B, N, M], new Set());
    const q = st.get(Q)!, m = st.get(M)!;
    expect([q.games, q.without, q.dDraws, q.dWhite, q.dLength]).toEqual([1, 1, -1, 0.5, 42]);
    expect([m.games, m.without, m.dDraws, m.dWhite]).toEqual([1, 1, 1, -0.5]);
    expect(m.dLength).toBeCloseTo(2 / 86 - 1, 12);
    expect(m.instUsed).toBe(0);
    expect(reportText(tally, 20)).toContain('| Q queen | 1 | 2 |');
  });

  it('a promoted pawn is a new piece: its moves count for its new type, but it is not a starting piece', () => {
    const lans = ['a7-a8=Q', 'Ke8-e7', 'Qa8-a1', 'Ke7-e6', 'Qa1-a2', 'Ke6-e7'];
    const { row, first } = countGame({ key: 'promo', gameId: 2, startFen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', lans, rules: {}, openingPlies: 0, result: 0.5, ordinary: true });
    const v = (t: number, f: number): number => row[at(t, f)];
    expect([v(P, F.start), v(P, F.moves), v(P, F.moved)]).toEqual([1, 1, 1]);
    expect([v(Q, F.start), v(Q, F.moves), v(Q, F.moved), v(Q, F.exp)]).toEqual([0, 2, 0, 2]);
    expect(first[Q]).toEqual([]);
  });

  it('exposure is counted once per turn: a Haste turn of two plies is one turn', () => {
    // Flame's Haste for White: Ng1-f3!H holds the turn, and Nf3-g5 ends it.
    const g: StoredGame = {
      key: 'haste', gameId: 3, startFen: CLASSIC, lans: ['e2-e4', 'e7-e5', 'Ng1-f3!H', 'Nf3-g5', 'Nb8-c6', 'Bf1-c4'],
      rules: { kings: [{ king: 'Flame', power: 'Haste' }, null] }, openingPlies: 0, result: 0.5, ordinary: false,
    };
    const { row } = countGame(g);
    // White's knights: 3 turns × 2; Black's: 2 turns × 2. The power move is not counted, its second move is.
    expect([row[at(N, F.exp)], row[at(N, F.moves)], row[at(B, F.exp)]]).toEqual([10, 2, 10]);
  });

  it('guardReserve: a waiting guard starts the game and is exposed while it waits; its entry is its first move', () => {
    const g: StoredGame = {
      key: 'reserve', gameId: 4, startFen: 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w - - 0 1 g1.1',
      lans: ['e2-e4', 'e7-e5', 'G@d1', 'Ng8-f6', 'Gd1-e2', 'Nf6-g8'], rules: { guardReserve: 'rank1' }, openingPlies: 0, result: 0.5, ordinary: true,
    };
    const { row, first } = countGame(g);
    // Two guards start (both waiting); White's enters at ply 3 and moves on at ply 5; Black's never enters.
    expect([row[at(G, F.start)], row[at(G, F.moves)], row[at(G, F.moved)], row[at(G, F.exp)]]).toEqual([2, 2, 1, 6]);
    expect(first[G]).toEqual([3]);
  });

  it('a record that does not replay is counted as failed, not as a game', () => {
    const tally = newTally();
    addGame(tally, { ...knightsGame(), lans: ['e2-e4', 'Qd8-d4'] });
    expect([tally.rows.length, tally.failed.length]).toEqual([0, 1]);
  });

  it('agrees with the counts the games recorded as they were played (run and tournament records)', () => {
    // Depth 1 on fairy armies: archer shots, maester swaps, ogre shoves and beast captures all occur.
    const t: TournamentSpec = {
      id: 'pa', entrants: ['none'], pairs: 3, armies: 'perPair', mirrorOnly: true, depth: 1, seed: 7,
      rules: {}, mirror: true, maxPlies: 160, openingRandomPlies: 4,
    };
    const jobs = schedule(t);
    const extra = ['AOMSKGNB', 'SMAOKRBA'];
    let special = 0;
    for (const [k, job] of [...jobs, ...extra.map((backRank, i) => ({ ...jobs[0], gameId: 10 + i, backRank }))].entries()) {
      const spec = gameSpec(t, job);
      const rec = playGame(spec, { gameId: job.gameId, pairId: job.pairId, colourSwapped: false, configId: job.backRank, seed: job.seed, backRankWhite: job.backRank, backRankBlack: job.backRank });
      special += rec.events.archerShots[0] + rec.events.archerShots[1] + rec.events.maesterSwaps[0] + rec.events.maesterSwaps[1] + rec.events.ogreShoves[0] + rec.events.ogreShoves[1];
      const games = [fromTournament(compress(job, rec), t, 'pa.jsonl'), fromRun(rec, 'pa-run.jsonl', spec.rules)];
      expect(games.map(g => g.rules.beastChainMax)).toEqual([3, 3]);
      expect(fromRun({ ...rec, rules: undefined }, 'old.jsonl').rules.beastChainMax).toBe(0);
      for (const g of games) {
        const { row } = countGame(g, true);
        for (let ty = 1; ty < LETTERS.length; ty++) {
          const l = LETTERS[ty], sum = (r: Record<string, number>[]): number => (r[0][l] ?? 0) + (r[1][l] ?? 0);
          expect([k, l, row[at(ty, F.start)], row[at(ty, F.moves)], row[at(ty, F.caps)]])
            .toEqual([k, l, sum(rec.stats.map(s => s.start)), sum(rec.stats.map(s => s.moves)), sum(rec.stats.map(s => s.captures))]);
        }
      }
    }
    expect(special).toBeGreaterThan(0);
  });

  it('agrees with the recorded counts when the guards wait beside the board (guardReserve)', () => {
    const t: TournamentSpec = {
      id: 'pg', entrants: ['none'], pairs: 2, armies: 'perPair', mirrorOnly: true, depth: 1, seed: 11,
      rules: { guardReserve: 'rank12' }, mirror: true, maxPlies: 120, openingRandomPlies: 4,
    };
    const jobs = schedule(t);
    let entered = 0;
    for (const [k, job] of [...jobs, ...['AOMSKGNB', 'RNBGKBNR'].map((backRank, i) => ({ ...jobs[0], gameId: 10 + i, backRank }))].entries()) {
      const spec = gameSpec(t, job);
      const rec = playGame(spec, { gameId: job.gameId, pairId: job.pairId, colourSwapped: false, configId: job.backRank, seed: job.seed, backRankWhite: job.backRank, backRankBlack: job.backRank });
      entered += rec.moves.filter(m => m.lan.startsWith('G@')).length;
      for (const g of [fromTournament(compress(job, rec), t, 'pg.jsonl'), fromRun(rec, 'pg-run.jsonl', spec.rules)]) {
        const { row } = countGame(g, true);
        for (let ty = 1; ty < LETTERS.length; ty++) {
          const l = LETTERS[ty], sum = (r: Record<string, number>[]): number => (r[0][l] ?? 0) + (r[1][l] ?? 0);
          expect([k, l, row[at(ty, F.start)], row[at(ty, F.moves)], row[at(ty, F.caps)]])
            .toEqual([k, l, sum(rec.stats.map(s => s.start)), sum(rec.stats.map(s => s.moves)), sum(rec.stats.map(s => s.captures))]);
        }
      }
    }
    expect(entered).toBeGreaterThan(0);
  });

  it('verdicts: the whole interval decides PASS and FAIL', () => {
    expect(verdict(0.9, [0.86, 0.94], 0.85)).toBe('PASS');
    expect(verdict(0.9, [0.8, 0.94], 0.85)).toBe('pass?');
    expect(verdict(0.8, [0.7, 0.9], 0.85)).toBe('fail?');
    expect(verdict(0.8, [0.7, 0.84], 0.85)).toBe('FAIL');
    expect(verdict(1.6, [1.4, 1.7], 0.5, 1.5)).toBe('fail?');
    expect(verdict(NaN, undefined, 0.5)).toBe('n/a');
    // No interval (`--boot 0`): the point alone settles nothing.
    expect(verdict(0.9, undefined, 0.85)).toBe('pass?');
    expect(verdict(0.8, undefined, 0.85)).toBe('fail?');
    const tally = newTally();
    addGame(tally, knightsGame());
    expect(reportText(tally, 0)).not.toMatch(/\| (PASS|FAIL) /);
  });
});

it('refuses a trace with a missing random action or a missing power action', async () => {
  const { measureActivity } = await import('../../tools/piece-activity');
  const game: StoredGame = {
    key: 'strata', gameId: 3, startFen: CLASSIC, lans: ['e2-e4', 'e7-e5', 'Ng1-f3!H', 'Nf3-g5'],
    rules: { kings: [{ king: 'Flame', power: 'Haste' }, null] }, openingPlies: 2, result: 0.5, ordinary: false,
  };
  const registration = { ...game, actions: 4, traceDigest: '' };
  expect(measureActivity(registration, { ...game, lans: game.lans.slice(1) }).code).toBe(3);
  expect(measureActivity(registration, { ...game, lans: game.lans.filter(lan => !lan.includes('!')) }).code).toBe(3);
});

it('retains opening actions, spent powers and first use by the starting piece', async () => {
  const { measureActivity } = await import('../../tools/piece-activity');
  const { digest } = await import('./identity');
  const g: StoredGame = {
    key: 'strata', gameId: 3, startFen: CLASSIC, lans: ['e2-e4', 'e7-e5', 'Ng1-f3!H', 'Nf3-g5'],
    rules: { kings: [{ king: 'Flame', power: 'Haste' }, null] }, openingPlies: 2, result: 0.5, ordinary: false,
  };
  const measured = measureActivity({ actions: g.lans.length, traceDigest: digest(g.lans) }, g);
  expect(measured.code).toBe(0);
  if (measured.code !== 0) throw new Error(measured.issue);
  expect(measured.cells.filter(c => c.moves).map(c => [c.source, c.action, c.color, c.piece, c.moves])).toEqual([
    ['random', 'ordinary', 0, 'P', 1], ['random', 'ordinary', 1, 'P', 1],
    ['chosen', 'ordinary', 0, 'N', 1], ['chosen', 'power', 0, 'N', 1],
  ]);
  expect(measured.starts.find(p => p.type === N && p.first !== null)?.first).toBe(3);
  expect(measured.cells.find(c => c.source === 'chosen' && c.action === 'power' && c.piece === 'N' && c.color === 0)).toMatchObject({
    eligibleStarts: 2, usedStarts: 1,
  });
  expect(measured.spends[2]).toMatchObject({ item: 'Haste', effect: 'Haste' });
});

it('pairs each substitution with color, file and pawn odds controls', async () => {
  const { rosterSchedule, measureRoster, measureActivity } = await import('../../tools/piece-activity');
  const { digest } = await import('./identity');
  const plan = { seed: 7, blocks: 8, piece: 'G', reference: 'N', oddsOffset: 2, search: { depth: 2, maxPlies: 120, evaluator: 'residual' as const }, openingPlies: 2, rules: {} };
  const jobs = rosterSchedule(plan);
  expect(jobs).toHaveLength(128);
  for (let block = 0; block < 8; block++) {
    const rows = jobs.filter(j => j.block === block);
    expect(new Set(rows.map(j => j.seed)).size).toBe(1);
    expect(new Set(rows.map(j => j.base)).size).toBe(1);
    for (const mirror of [false, true]) for (const color of [0, 1] as const) {
      const arms = rows.filter(j => j.mirror === mirror && j.color === color);
      expect(arms.map(j => j.arm)).toEqual(['control', 'substitution', 'offset', 'pawn']);
      expect(new Set(arms.map(j => j.file)).size).toBe(1);
      expect(arms[0].pawnFile).toBe(mirror ? 7 - block : block);
      const ranks = arms.map(j => j.startFen.split(' ')[0].split('/'));
      const ownRank = color === 0 ? 7 : 0;
      expect(ranks[1][ownRank][arms[0].file].toUpperCase()).toBe('G');
      expect(ranks[0][ownRank][arms[0].file].toUpperCase()).toBe('N');
      expect(ranks[1].filter((rank, i) => rank !== ranks[2][i])).toHaveLength(1);
    }
  }
  expect(measureRoster(plan, {}, [])).toMatchObject({ code: 3, worth: null, blocks: 0 });
  // The roster builds its rules on DEFAULT_RULES, so a king power or a hand would play the printed readings: refused.
  for (const rules of [{ kings: [{ king: 'Frost', power: 'Freeze' }, null] }, { hands: [['Burn'], []] }] as Partial<Rules>[]) {
    expect(() => rosterSchedule({ ...plan, rules }), JSON.stringify(rules)).toThrow(/pieces only/);
  }
  const guard: StoredGame = { key: 'guard', gameId: 0, rules: {}, openingPlies: 0, ordinary: true,
    startFen: '7k/p7/8/8/4g3/4K3/8/8 w - - 0 1', result: 0.5, lans: ['Ke3xe4'] };
  expect(measureActivity({ actions: 1, traceDigest: digest(guard.lans) }, guard)).toMatchObject({
    code: 0, guard: { kingCanTakeGuard: 1, guardTakenByKing: 1, guardTakenByOther: 0 },
  });
  const knight = { ...guard, startFen: '7k/p7/8/8/4g3/2N1K3/8/8 w - - 0 1', lans: ['Nc3xe4'] };
  expect(measureActivity({ actions: 1, traceDigest: digest(knight.lans) }, knight).code).toBe(2);
});

it('collects and reads all 16 matched starts through the registered CLI', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kingdown-roster-caps-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const plan = { seed: 7, blocks: 1, piece: 'G', reference: 'N', oddsOffset: 2, openingPlies: 1, rules: {},
    search: { depth: 1, maxPlies: 1, evaluator: 'linear' } };
  writeFileSync(`${dir}/plan.json`, JSON.stringify(plan));
  const args = ['--import', 'tsx', 'tools/piece-activity.ts'];
  const collect = spawnSync(process.execPath, [...args, '--collect', `${dir}/plan.json`, `${dir}/collection.json`, 'local'], { encoding: 'utf8', timeout: 8_000 });
  expect(collect.status, collect.stderr).toBe(0);
  const check = spawnSync(process.execPath, [...args, '--registered', `${dir}/collection.json`], { encoding: 'utf8', timeout: 8_000 });
  expect(check.status, check.stderr).toBe(3);
  const report = JSON.parse(check.stdout);
  expect(report).toMatchObject({ code: 3, capped: 16, blocks: 0, worth: null });
  expect(report.rows).toHaveLength(16);
  const collection = JSON.parse(readFileSync(`${dir}/collection.json`, 'utf8'));
  collection.traces[0].lans = [];
  writeFileSync(`${dir}/missing.json`, JSON.stringify(collection));
  const omitted = spawnSync(process.execPath, [...args, '--registered', `${dir}/missing.json`], { encoding: 'utf8', timeout: 8_000 });
  expect(omitted.status, omitted.stderr).toBe(3);
  expect(JSON.parse(omitted.stdout).issues).toContain('0/0/0/control: Missing registered actions');
}, 20_000);
