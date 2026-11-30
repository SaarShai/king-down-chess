import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab2-test-${process.pid}`; });

import { parseRule } from '../src/rules/rules';
import { handFor, schedule as tournamentSchedule } from '../src/sim/tournament';
import type { Entrant, TournamentSpec } from '../src/sim/tournament';
import { FAIR_BAND, LAB_MODES } from '../src/balance/lab2/types';
import { DEFAULT_REF, LOCAL_CAP, checkCap, emitCommands, main, modeOptions, parseCards, parseShard, planRun, ruleFlags, runId, smokeOptions } from '../src/balance/lab2/index';

/** The run flags after `--` of each Kaggle push line. */
const kaggleRuns = (text: string): string[][] =>
  text.split('\n').filter(l => l.startsWith('node tools/kaggle-tournament.mjs push')).map(l => l.split(' -- ')[1].split(' '));
const flag = (args: readonly string[], name: string): string | undefined => args[args.indexOf(name) + 1];

describe('emitted commands', () => {
  const text = emitCommands();

  it('pushes three Kaggle tournaments at the pinned commit and nothing else', () => {
    const pushes = text.split('\n').filter(l => l.includes('kaggle-tournament.mjs push'));
    expect(pushes).toHaveLength(3);
    for (const l of pushes) expect(l).toContain(`--ref ${DEFAULT_REF}`);
    expect(DEFAULT_REF).toBe('7b086674f');
    for (const args of kaggleRuns(text)) for (const own of ['--id', '--shard', '--workers']) expect(args).not.toContain(own);
  });

  it('passes every balanced power reading as a rule flag that tournament.ts parses', () => {
    const flags = ruleFlags();
    expect(flags).toHaveLength(19);
    for (const fl of flags) expect(() => parseRule(fl.slice('--rule '.length))).not.toThrow();
    for (const args of kaggleRuns(text)) expect(args.filter(a => a === '--rule')).toHaveLength(19);
  });

  it('deals cards4 from the eleven fair-band cards, and the pairs run names all 55 hands', () => {
    const [vsNone, mirror, pairs] = kaggleRuns(text);
    expect(parseRule(`hands=${flag(vsNone, '--cardPool')!.split(',').join('+')}`).hands![0]).toEqual([...FAIR_BAND]);
    expect(flag(vsNone, '--powers')).toBe('cards4,none');
    expect(mirror).toContain('--mirrorOnly');
    const entrants = flag(pairs, '--powers')!.split(',');
    expect(entrants.at(-1)).toBe('none');
    expect(entrants.slice(0, -1)).toHaveLength(55);
    for (const e of entrants.slice(0, -1)) expect(parseRule(`hands=${e.slice(5)}`).hands![0]).toHaveLength(2);
  });

  it('schedules in tournament.ts as intended: cards4 against none only, with hands from the eleven', () => {
    const t: TournamentSpec = {
      id: 't', entrants: ['cards4', 'none'] as Entrant[], pairs: 3, armies: 'perPair', anchor: 'none' as Entrant,
      cardPool: [...FAIR_BAND], depth: 3, seed: 2026, pool: 'QOLRRBBNNAAGMMS', guardNextToKing: true,
      rules: {}, mirror: false, maxPlies: 300, openingRandomPlies: 4,
    };
    const jobs = tournamentSchedule(t);
    expect(jobs).toHaveLength(6);
    for (const j of jobs) {
      expect([j.a, j.b]).toEqual(['cards4', 'none']);
      const hand = handFor(t, 'cards4' as Entrant, j.seed);
      expect(hand).toHaveLength(4);
      for (const c of hand) expect(FAIR_BAND).toContain(c);
    }
  });

  it('gives the lab modes M1 commands that wait for the branch push and lift the cap only there', () => {
    const m1 = text.split('\n').filter(l => l.startsWith('ssh M1'));
    expect(m1[0]).toContain('origin feat/balance-lab-2');
    for (const mode of ['hold-cal', 'powers-x-cards', 'eval-parity']) {
      const line = m1.find(l => l.includes(`--mode ${mode} `));
      expect(line).toBeDefined();
      expect(line).toContain('--machine m1');
      expect(line).toContain('src/balance/lab2/index.ts run');
    }
    expect(text).toMatch(/need feat\/balance-lab-2 pushed first/);
  });

  it('prints the commands from the command line', async () => {
    const out: string[] = [];
    expect(await main(['--emit-commands'], s => out.push(s))).toBe(0);
    expect(out.join('\n')).toBe(text);
  });
});

describe('the local cap', () => {
  it('allows 20 games on 2 workers and refuses more, except on M1 or Kaggle', () => {
    expect(() => checkCap(LOCAL_CAP.games, LOCAL_CAP.workers)).not.toThrow();
    expect(() => checkCap(21, 1)).toThrow(/at most 20 games/);
    expect(() => checkCap(4, 3)).toThrow(/2 workers/);
    expect(() => checkCap(10_000, 8, 'm1')).not.toThrow();
    expect(() => checkCap(1, 1, 'laptop')).toThrow(/m1 or kaggle/);
  });

  it('refuses a full local run before it plays a game', async () => {
    await expect(main(['run', '--mode', 'pairs55', '--depth', '1'], () => {})).rejects.toThrow(/at most 20 games/);
  });

  it('plans the smoke as 4 games for each of the 5 modes, 20 in all', () => {
    const plans = LAB_MODES.map(mode => { const { o, limit } = smokeOptions(mode, {}); return planRun(o, undefined, limit); });
    expect(plans.map(p => p.length)).toEqual([4, 4, 4, 4, 4]);
    expect(plans.flat().every(j => j.search.timeMs === 80)).toBe(true);
    expect(new Set(plans.flat().map(j => j.mode)).size).toBe(5);
  });
});

describe('flags', () => {
  it('reads the mode options, the shard and the cards', () => {
    const o = modeOptions('cards4', { pairs: '3', seed: '5', depth: '2', 'no-multipv': true });
    expect(o).toMatchObject({ pairs: 3, seed: 5, search: { depth: 2 }, multiPv: false, maxPlies: 300, openingRandomPlies: 4 });
    expect(modeOptions('cards4', { 'think-ms': '80' }).search).toEqual({ timeMs: 80 });
    expect(runId(o)).toBe('lab2-cards4-s5-d2');
    expect(parseShard('2/5')).toEqual({ k: 2, n: 5 });
    expect(() => parseShard('5/5')).toThrow();
    expect(parseCards('skylift,FREEZE')).toEqual(['SkyLift', 'Freeze']);
    expect(() => parseCards('Haste')).toThrow(/fair-band/);
  });
});
