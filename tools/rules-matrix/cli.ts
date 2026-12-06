/**
 * One entry for the rules matrix and fuzzer.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts <command> [--seed n] [--plies n] [--out file] [--engine path] [--lab]
 *
 * Exit codes: 0 PASS, 1 FAIL, 2 INVALID_INPUT, 3 INCOMPLETE. Each command writes one JSON report
 * (default folder: runs/tools/rules-matrix-and-fuzzer/) and prints a short summary.
 */
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { W, loadEngine } from './bundle';
import { OUT, makeReport, summary, writeReport } from './report';
import { EXIT, type Verdict } from './types';
import { walk } from './walk';

export interface CliArgs {
  command: string;
  seed: number;
  plies?: number;
  out?: string;
  engine: string;
  lab: boolean;
  /** The values of `EXTRA_FLAGS`: flags that one command reads (`--name value`). */
  extra: Record<string, string>;
}

/** Flags beyond the common ones, each with a value. A command that reads a new flag adds it here; any other flag is INVALID_INPUT. */
export const EXTRA_FLAGS = new Set(['full-every']);

export class InputError extends Error {}

const DEFAULT_SEED = 20261206;

function int(flag: string, raw: string | undefined, max: number): number {
  if (raw === undefined || !/^\d+$/.test(raw) || Number(raw) > max) throw new InputError(`${flag} wants an integer from 0 to ${max}`);
  return Number(raw);
}

export function parseArgs(argv: readonly string[]): CliArgs {
  const [command, ...rest] = argv;
  if (!command || command.startsWith('--')) throw new InputError(`a command first: ${Object.keys(COMMANDS).join(', ')}`);
  const out: CliArgs = { command, seed: DEFAULT_SEED, engine: W, lab: false, extra: {} };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = (): string => { const v = rest[++i]; if (v === undefined || v.startsWith('--')) throw new InputError(`${flag} wants a value`); return v; };
    if (flag === '--seed') out.seed = int(flag, value(), 0xffffffff);
    else if (flag === '--plies') out.plies = int(flag, value(), 10_000_000);
    else if (flag === '--out') out.out = resolve(value());
    else if (flag === '--engine') out.engine = resolve(value());
    else if (flag === '--lab') out.lab = true;
    else if (flag.startsWith('--') && EXTRA_FLAGS.has(flag.slice(2))) out.extra[flag.slice(2)] = value();
    else throw new InputError(`unknown argument ${flag}`);
  }
  return out;
}

/** One command: it loads what it needs, writes its report and returns its verdict. */
export type Command = (args: CliArgs) => Promise<Verdict>;

async function walkCommand(args: CliArgs): Promise<Verdict> {
  const plies = args.plies ?? 20_000;
  const fullEvery = args.extra['full-every'] !== undefined ? int('--full-every', args.extra['full-every'], 1_000_000) : 4;
  const { api, identity } = await loadEngine(args.engine);
  const r = walk(api, { seed: args.seed, plies, lab: args.lab, fullEvery });
  const failed = Object.values(r.tally).some(t => t.violations > 0);
  const verdict: Verdict = failed ? 'FAIL' : r.error || r.plies < plies ? 'INCOMPLETE' : 'PASS';
  const report = makeReport('walk', identity, { seed: args.seed, plies, lab: args.lab, fullEvery, rules: args.lab ? 'product patch of each mode plus lab variations' : 'product patch of each mode' },
    r.tally, { plies: r.plies, games: r.games, fullPlies: r.fullPlies, seconds: Number(r.seconds.toFixed(2)), pliesPerSecond: r.pliesPerSecond, counters: r.counters, violations: r.violations, ...(r.error ? { error: r.error } : {}) }, verdict);
  const file = args.out ?? `${OUT}/walk-${args.seed}${args.lab ? '-lab' : ''}.json`;
  writeReport(file, report);
  console.log(summary(report, [`plies ${r.plies} in ${r.games} games, ${r.seconds.toFixed(1)} s, ${r.pliesPerSecond} plies/s, full checks on ${r.fullPlies} plies`, ...(r.error ? [`error: ${r.error}`] : []), `report ${file}`]));
  return verdict;
}

/**
 * The dispatch table. Later stages add their commands here: matrix, pairwise, faults, replay,
 * contract and all (SPEC 11). Each entry is a `Command`.
 */
export const COMMANDS: Record<string, Command> = {
  walk: walkCommand,
};

export async function main(argv: readonly string[]): Promise<number> {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
    if (!(args.command in COMMANDS)) throw new InputError(`unknown command ${args.command}: ${Object.keys(COMMANDS).join(', ')}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return EXIT.INVALID_INPUT;
  }
  try {
    return EXIT[await COMMANDS[args.command](args)];
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return error instanceof InputError ? EXIT.INVALID_INPUT : EXIT.INCOMPLETE;
  }
}

const isMain = (): boolean => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(resolve(W, 'tools/rules-matrix/cli.ts')); } catch { return false; } };
if (isMain()) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; });
}
