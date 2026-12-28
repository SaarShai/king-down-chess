/**
 * The rule set-up of the two outside harnesses equals the product rules. The harnesses live outside this repository:
 * the referee in <root>/runs/week2-rc-vs-main/harness/ and the net gate in <root>/runs/tools/nnue-v2/, where <root> is
 * KINGDOWN_HARNESS_ROOT or two folders above the git common dir (<root>/game/.git).
 *
 * States, never a silent skip:
 * - PRESENT (every harness file exists): the test runs each harness set-up (referee setupFor, the same-search probe
 *   rows, the gate setupFor with the game-config source and with the contract source) for 250 seeds per mode and
 *   compares the full rules, key by key, with gameConfig('play').rules of the same mode row, with slot assertions. The
 *   outside contract file must equal a fresh emission, and the committed record (harness-pass.json) must hold the
 *   sha256 of both set-up files, of the four entry files (referee.ts, same-search-probe.ts, gate_nets.ts, build.mjs) and
 *   the contract digest. So any edit of an entry file fails here until a full PRESENT pass refreshes the record.
 * - BROKEN (<root>/runs/ exists, but a harness file is missing or does not load): fail.
 * - ABSENT (no <root>/runs/, a clone): one line on stderr; the committed record must hold the contract digest of a fresh
 *   emission, so a rule change cannot pass here without a new proof run on a machine with the harnesses.
 * Refresh the record (PRESENT only; it writes after the full check passes):
 *   KINGDOWN_HARNESS_RECORD=write KINGDOWN_TEST_FILE='tools/rules-matrix/harness-rules.test.ts' npm test
 * Not proven here: a built referee bundle (runs/week2-rc-vs-main/build/), the repo that gate_nets.ts --repo names,
 * and the army draw and the deal of each harness (set-up outside the contract). The entry files are not run: the test
 * runs the set-up modules, and an entry file's own wrapper (referee.ts setupFor, for example) is held only by a text
 * pin and its recorded hash. A refresh after an entry-file edit proves the set-up modules again, not the edited wrapper.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../../src/rules/game-config';
import { DEFAULT_RULES, KINGS, POWERS_BALANCED } from '../../src/rules/rules';
import { POOL, randomBackRank } from '../../src/rules/setup';
import { mulberry32 } from '../../src/sim/rng';
import { contractText, differingKeys, modeContract, resolveRules } from './mode-contract';

const here = import.meta.dirname;
const RECORD_FILE = join(here, 'harness-pass.json');
const REFRESH = "KINGDOWN_HARNESS_RECORD=write KINGDOWN_TEST_FILE='tools/rules-matrix/harness-rules.test.ts' npm test";
interface HarnessRecord {
  modeSetup: string; gateSetup: string; referee: string; probe: string; gate: string; build: string; contractDigest: string; provenAt: string;
}

function harnessRoot(): string {
  if (process.env.KINGDOWN_HARNESS_ROOT) return process.env.KINGDOWN_HARNESS_ROOT;
  const common = execFileSync('git', ['-C', here, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', timeout: 10_000 }).trim();
  return dirname(dirname(resolve(here, common)));
}
const filesOf = (root: string) => ({
  modeSetup: join(root, 'runs/week2-rc-vs-main/harness/mode-setup.ts'),
  gateSetup: join(root, 'runs/tools/nnue-v2/gate-setup.ts'),
  referee: join(root, 'runs/week2-rc-vs-main/harness/referee.ts'),
  probe: join(root, 'runs/week2-rc-vs-main/harness/same-search-probe.ts'),
  gate: join(root, 'runs/tools/nnue-v2/gate_nets.ts'),
  build: join(root, 'runs/week2-rc-vs-main/harness/build.mjs'),
  contract: join(root, 'runs/tools/rules-matrix-and-fuzzer/mode-contract.json'),
});
type State = { state: 'PRESENT' } | { state: 'BROKEN'; missing: string[] } | { state: 'ABSENT' };
function harnessState(root: string): State {
  if (!existsSync(join(root, 'runs'))) return { state: 'ABSENT' };
  const missing = Object.values(filesOf(root)).filter(f => !existsSync(f));
  return missing.length ? { state: 'BROKEN', missing } : { state: 'PRESENT' };
}
const sha256File = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const readRecord = (): HarnessRecord | null => existsSync(RECORD_FILE) ? JSON.parse(readFileSync(RECORD_FILE, 'utf8')) : null;

const play = gameConfig('play');
const ROW: Record<string, 'pieces' | 'powers' | 'cards' | 'both'> = { cards: 'cards', combined: 'both', powers: 'powers', pieces: 'pieces' };
const MODES = ['cards', 'combined', 'powers', 'pieces'] as const;
const seedOf = (m: string, p: number) => (0x770000 + MODES.indexOf(m as typeof MODES[number]) * 10007 + p * 73) >>> 0;
type Patch = Record<string, unknown> & { kings: unknown[]; hands: unknown[][] };
/** The keys where a harness patch resolves other than gameConfig('play').rules of the same row, kings and hands. */
type Plain = Readonly<Record<string, unknown>>;
const keysOf = (row: string, p: Patch) =>
  differingKeys(resolveRules(p as never) as unknown as Plain, resolveRules(play.rules(ROW[row] ?? row as never, p.kings as never, p.hands as never)) as unknown as Plain);
/** The key comparison feeds the harness's own kings and hands to play.rules, so it cannot see a wrong slot: assert the shape. */
function slotFault(row: string, p: Patch): string | null {
  const kingsSet = p.kings.length === 2 && p.kings.every(k => !!k && typeof k === 'object' && 'power' in k);
  const kingsNull = p.kings.every(k => k === null);
  const handsFull = p.hands.length === 2 && p.hands.every(h => h.length === 4), handsEmpty = p.hands.every(h => h.length === 0);
  const wantKings = row === 'powers' || row === 'combined', wantHands = row === 'cards' || row === 'combined';
  if (wantKings ? !kingsSet : !kingsNull) return `<slot kings in ${row}>`;
  if (wantHands ? !handsFull : !handsEmpty) return `<slot hands in ${row}>`;
  return null;
}

describe('the outside harness states', () => {
  it('a folder with no runs/ is ABSENT; runs/ without the harness files is BROKEN', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kd-harness-'));
    try {
      expect(harnessState(dir)).toEqual({ state: 'ABSENT' });
      mkdirSync(join(dir, 'runs'));
      const s = harnessState(dir);
      expect(s.state).toBe('BROKEN');
      expect(s.state === 'BROKEN' && s.missing.length).toBe(Object.keys(filesOf(dir)).length);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('the outside harnesses set up the product rules', () => {
  const root = harnessRoot(), state = harnessState(root), files = filesOf(root), fresh = modeContract();

  if (state.state === 'ABSENT') {
    it('ABSENT: the committed record holds the contract digest of this tree', () => {
      const record = readRecord();
      process.stderr.write(`outside harnesses ABSENT under ${root}: the harness rule set-up is not proven on this clone (last local pass ${record?.provenAt ?? 'none'})\n`);
      expect(record, `${RECORD_FILE} is missing; run on a machine with the harnesses: ${REFRESH}`).not.toBeNull();
      expect(record!.contractDigest, `the product rules changed since the last harness proof; run on a machine with the harnesses: ${REFRESH}`).toBe(fresh.digest);
    });
    return;
  }
  if (state.state === 'BROKEN') {
    it('BROKEN: every outside harness file exists', () => { expect(state.missing, `outside harness files missing under ${root}`).toEqual([]); });
    return;
  }

  it('PRESENT: every harness set-up resolves equal to gameConfig(\'play\').rules, with the slots of its mode', async () => {
    const modeSetup = await import(/* @vite-ignore */ files.modeSetup).catch((e: Error) => { throw new Error(`BROKEN: ${files.modeSetup} does not load: ${e.message}`); });
    const gateSetup = await import(/* @vite-ignore */ files.gateSetup).catch((e: Error) => { throw new Error(`BROKEN: ${files.gateSetup} does not load: ${e.message}`); });
    expect([modeSetup.CONTRACT_FILE, gateSetup.CONTRACT_FILE]).toEqual([files.contract, files.contract]);
    const contractFile = readFileSync(files.contract, 'utf8');
    expect(contractFile, `${files.contract} differs from a fresh emission; run: node_modules/.bin/tsx tools/rules-matrix/cli.ts contract`).toBe(contractText());
    const contract = JSON.parse(contractFile);

    const deps = { contract, KINGS, POOL, randomBackRank, mulberry32 };
    const gameCfg = gateSetup.rulesForFromGameConfig(gameConfig, KINGS);
    const fromContract = gateSetup.rulesForFromContract(contract, { DEFAULT_RULES, POWERS_BALANCED, KINGS }, { freshness: false });
    const probeRows = modeSetup.probeSetups(contract, KINGS) as [string, boolean, string, Patch][];
    const probeMode = (n: string) => n.startsWith('combined') ? 'combined' : n.startsWith('cards') ? 'cards' : n.startsWith('powers') ? 'powers' : 'pieces';
    const results: Record<string, string[]> = {};
    const add = (name: string, mode: string, patches: Patch[]) => {
      expect(patches.length, `${name} ${mode}`).toBeGreaterThan(0);
      const keys = new Set<string>();
      for (const p of patches) { for (const k of keysOf(mode, p)) keys.add(k); const s = slotFault(mode, p); if (s) keys.add(s); }
      results[`${name} / ${mode}`] = [...keys].sort();
    };
    const seeds = (m: string, f: (seed: number) => Patch) => Array.from({ length: 250 }, (_, p) => f(seedOf(m, p)));
    for (const m of MODES) {
      add('referee mode-setup.ts setupFor', m, seeds(m, s => modeSetup.setupFor(m, s, deps).rules));
      add('same-search-probe probeSetups', m, probeRows.filter(r => probeMode(r[0]) === m).map(r => r[3]));
      add('gate-setup.ts setupFor, game-config source', m, seeds(m, s => gateSetup.setupFor(m, s, { rulesFor: gameCfg }).rules));
      add('gate-setup.ts setupFor, contract source', m, seeds(m, s => gateSetup.setupFor(m, s, { rulesFor: fromContract }).rules));
    }
    expect(Object.keys(results)).toHaveLength(16);
    expect(Object.fromEntries(Object.entries(results).filter(([, k]) => k.length)), 'harness rows that differ from the product').toEqual({});

    // Controls: one dropped key shows that key; the old cards fault (a hand on DEFAULT_RULES) shows 17; a powers patch
    // with null kings passes the key check, and the slot assertion sees it; a stale contract fails the freshness compare.
    const one = modeSetup.setupFor('cards', seedOf('cards', 0), deps).rules as Patch;
    const mutated = { ...one }; delete mutated.markFree;
    expect(keysOf('cards', mutated)).toEqual(['markFree']);
    expect(keysOf('cards', { kings: [null, null], hands: one.hands })).toHaveLength(17);
    const nullKings = { ...modeSetup.setupFor('powers', seedOf('powers', 0), deps).rules, kings: [null, null] } as Patch;
    expect([keysOf('powers', nullKings), slotFault('powers', nullKings)]).toEqual([[], '<slot kings in powers>']);
    const stale = structuredClone(contract); stale.modes.cards.base = {};
    expect(contractText(stale) === contractText()).toBe(false);

    // Text pins: the entry files call the set-up modules (they run on import, so the test reads them).
    const pins: [string, RegExp][] = [
      [files.referee, /contractSetupFor\(mode, seed, SETUP_DEPS\)/], [files.referee, /contractProblems\(CONTRACT, \{ DEFAULT_RULES, POWERS_BALANCED \}\)/],
      [files.probe, /probeSetups\(CONTRACT, KINGS\)/], [files.gate, /gateSetupFor\(mode, seed, \{ rulesFor \}\)/],
      [files.gate, /loadRulesFor\(args\.repo\)/], [files.build, /__MODE_CONTRACT__: JSON\.stringify\(contract\)/],
    ];
    expect(pins.filter(([f, re]) => !re.test(readFileSync(f, 'utf8'))).map(([f, re]) => `${f} ${re}`), 'broken text pins').toEqual([]);

    // The committed record: the set-up files, the entry files and the contract of the last proof.
    const now: HarnessRecord = {
      modeSetup: sha256File(files.modeSetup), gateSetup: sha256File(files.gateSetup),
      referee: sha256File(files.referee), probe: sha256File(files.probe), gate: sha256File(files.gate), build: sha256File(files.build),
      contractDigest: fresh.digest,
      provenAt: execFileSync('git', ['-C', here, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', timeout: 10_000 }).trim(),
    };
    if (process.env.KINGDOWN_HARNESS_RECORD === 'write') writeFileSync(RECORD_FILE, JSON.stringify(now, null, 2) + '\n');
    const record = readRecord();
    expect(record, `${RECORD_FILE} is missing; run: ${REFRESH}`).not.toBeNull();
    const { provenAt: _p, ...want } = now, { provenAt: _q, ...got } = record!;
    expect(got, `the harness set-up or entry files or the product rules changed since the last proof; run: ${REFRESH}`).toEqual(want);
  }, 120_000);
});
