/**
 * The mode contract: the rule patch of the four game modes (pieces, powers, cards, both) as data, read from the
 * product source `gameConfig('play').rules` (src/rules/game-config.ts). A harness that cannot import game-config.ts
 * (a tree without it, or a bundle against an older commit) reads the emitted file and checks its digests.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/mode-contract.ts [--out <file>]   writes the contract
 *   node_modules/.bin/tsx tools/rules-matrix/mode-contract.ts --check <file>   exit 1 when the file differs
 *   node_modules/.bin/tsx tools/rules-matrix/mode-contract.ts --digest         prints the digest of a fresh emission
 *
 * This module reads values from src/rules on purpose: it states what the product does. The match worker does not
 * import it, so it moves no engine fingerprint. The army draw and the deal are set-up, outside the contract.
 *
 * Scope. The contract is the rule patch of the four modes (SPEC 7, decision 10.11). A preset (2017, 2021) and the
 * classic flag are product overrides on top of a mode patch: the match worker and the launch page pass them through
 * by design, and they stay outside the contract. mode-contract.test.ts shows their keys as information only.
 *
 * What guards the contract (mode-contract.test.ts):
 * - Execution rows: each listed product path resolves to the same full rules as the contract for a spread of kings
 *   and hands. The play rows are the reference (equal by construction); the match, lab2, gauntlet, tournament (with
 *   and without the lab's --rule flags), sim run and match-build rows are measured.
 * - Text pins: a page that needs a DOM is pinned by its text and the pinned text runs. tools/kings-summary.ts and
 *   src/plugin/screens/seat.ts are pinned by text, not executed (printed-readings sites, allowlisted).
 * - The ratchet: a text heuristic over src/ and tools/ with one signature per allowed site. It does not see a patch
 *   built in a variable or a helper, an aliased import or a quoted key, and it does not scan runs/.
 * - The outside harnesses check the contract's own digest and the engine's DEFAULT_RULES and POWERS_BALANCED
 *   digests; they compare the file with a fresh emission (`--digest`) when this source is at hand.
 * The simulator command lines (src/sim/tournament.ts, src/sim/run.ts) resolve through src/sim/rule-base.ts: with no
 * --rule flag they play the product rules; --ruleBase defaults plays the printed readings on purpose.
 */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANON, gameConfig, type GameMode } from '../../src/rules/game-config';
import { DEFAULT_RULES, POWERS_BALANCED, RULES, setRules, type CardName, type Rules } from '../../src/rules/rules';
import { outDir } from './out-dir';

export type ContractMode = GameMode;
export const CONTRACT_MODES: readonly ContractMode[] = ['pieces', 'powers', 'cards', 'both'];
export const CONTRACT_SCHEMA = 'kingdown-mode-contract/1';
/** The emitted contract that the outside harnesses read (OUT of SPEC 1). No test reads it. */
export const DEFAULT_CONTRACT_FILE = resolve(outDir(), 'mode-contract.json');
/** The copy of the emitted contract in this tree: mode-contract.test.ts compares it with a fresh emission. `cli.ts contract` writes both. */
export const TREE_CONTRACT_FILE = resolve(dirname(fileURLToPath(import.meta.url)), 'mode-contract.json');

/** A slot of the patch: the caller's value, or a value the mode fixes whatever the caller passes. */
export type Slot<T> = { readonly from: 'caller' } | { readonly from: 'fixed'; readonly value: T };

export interface ModeEntry {
  /** The exact key/value patch that `gameConfig('play').rules` adds before the kings and the hands. */
  readonly base: Readonly<Record<string, unknown>>;
  readonly kings: Slot<Rules['kings']>;
  readonly hands: Slot<Rules['hands']>;
  /** The full rules after `setRules` of the product patch, for the probe kings and the probe hand. */
  readonly probe: Rules;
}

export interface ModeContract {
  readonly schema: typeof CONTRACT_SCHEMA;
  readonly source: string;
  readonly probe: { readonly kings: Rules['kings']; readonly hand: readonly CardName[] };
  readonly modes: Readonly<Record<ContractMode, ModeEntry>>;
  /** sha256 of the canonical JSON of each object: a harness checks its own engine against these. */
  readonly digests: { readonly defaultRules: string; readonly powersBalanced: string };
  /** The lab's declared differences: the keys of `CANON.labRules` beyond `CANON.baseRules`. */
  readonly lab: { readonly declared: Readonly<Record<string, unknown>> };
  /** sha256 of the canonical JSON of every other field. */
  readonly digest: string;
}

/** One text for one value: object keys sorted at every depth, arrays in order. The harness copies match it exactly. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, (v as Record<string, unknown>)[k]])) : v);
}
export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
export const digestOf = (value: unknown): string => sha256(canonicalJson(value));

/** The probe of the contract: the two seat kings and the first four cards of the fair band. */
export const PROBE_KINGS: Rules['kings'] = [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }];
export const PROBE_HAND: readonly CardName[] = ['Freeze', 'Strike', 'Flight', 'Sacrifice'];

/** The full rules of a patch, as `setRules` gives them; the rules of the caller stay as they were. */
export function resolveRules(patch: Partial<Rules>): Rules {
  const prior = structuredClone({ ...RULES });
  try { return structuredClone({ ...setRules(structuredClone(patch)) }); } finally { setRules(prior); }
}

function slotOf<T>(given: T, got: T): Slot<T> {
  return got === given ? { from: 'caller' } : { from: 'fixed', value: structuredClone(got) };
}

function build(): ModeContract {
  const play = gameConfig('play');
  const modes = {} as Record<ContractMode, ModeEntry>;
  for (const mode of CONTRACT_MODES) {
    // Fresh arrays for each call: an identity test then tells a caller slot from a fixed one.
    const kings = structuredClone(PROBE_KINGS), hands: Rules['hands'] = [[...PROBE_HAND], [...PROBE_HAND]];
    const patch = play.rules(mode, kings, hands);
    const base = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'kings' && k !== 'hands'));
    modes[mode] = { base: structuredClone(base), kings: slotOf(kings, patch.kings!), hands: slotOf(hands, patch.hands!), probe: resolveRules(patch) };
  }
  const labRules = CANON.labRules as Record<string, unknown>, baseRules = CANON.baseRules as Record<string, unknown>;
  const declared = Object.fromEntries(Object.entries(labRules).filter(([k, v]) => !(k in baseRules) || canonicalJson(baseRules[k]) !== canonicalJson(v)));
  const body = {
    schema: CONTRACT_SCHEMA,
    source: "gameConfig('play').rules of src/rules/game-config.ts, resolved by setRules of src/rules/rules.ts",
    probe: { kings: structuredClone(PROBE_KINGS), hand: [...PROBE_HAND] },
    modes,
    digests: { defaultRules: digestOf(DEFAULT_RULES), powersBalanced: digestOf(POWERS_BALANCED) },
    lab: { declared: structuredClone(declared) },
  } as const;
  return { ...body, digest: digestOf(body) };
}

let cached: ModeContract | undefined;
/** The contract of the product source in this tree (a fresh copy for each call). */
export function modeContract(): ModeContract {
  cached ??= build();
  return structuredClone(cached);
}

/** The digest that a contract should carry: the digest of every field but `digest`. */
export function contractDigest(contract: ModeContract): string {
  const { digest: _digest, ...body } = contract;
  return digestOf(body);
}

/** The rule patch of a mode, built from the contract data alone. */
export function contractRules(mode: ContractMode, kings: Rules['kings'], hands: Rules['hands'], contract: ModeContract = cached ?? modeContract()): Partial<Rules> {
  const entry = contract.modes[mode];
  if (!entry) throw new Error(`mode contract: unknown mode ${String(mode)}`);
  return {
    ...structuredClone(entry.base) as Partial<Rules>,
    kings: entry.kings.from === 'caller' ? kings : structuredClone(entry.kings.value),
    hands: entry.hands.from === 'caller' ? hands : structuredClone(entry.hands.value),
  };
}

/** The keys whose resolved values differ between two full rule sets. */
export function differingKeys(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => {
    const left = a[k], right = b[k];
    if (left === right && (typeof left === 'boolean' || typeof left === 'number' || typeof left === 'string')) return false;
    return canonicalJson(left) !== canonicalJson(right);
  }).sort();
}

/** The file text of the contract. */
export const contractText = (contract: ModeContract = modeContract()): string => JSON.stringify(contract, null, 2) + '\n';

function main(argv: string[]): number {
  const at = (flag: string) => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1] ?? DEFAULT_CONTRACT_FILE; };
  if (argv.includes('--digest')) { console.log(modeContract().digest); return 0; }
  const check = at('--check');
  const text = contractText();
  if (check !== undefined) {
    const file = resolve(check);
    let stored = '';
    try { stored = readFileSync(file, 'utf8'); } catch { /* a missing file differs */ }
    if (stored !== text) { console.error(`mode contract: ${file} differs from a fresh emission; run with --out to write it`); return 1; }
    console.log(`mode contract: ${file} equals a fresh emission (digest ${modeContract().digest})`);
    return 0;
  }
  const file = resolve(at('--out') ?? DEFAULT_CONTRACT_FILE);
  writeFileSync(file, text);
  console.log(`mode contract: wrote ${file} (digest ${modeContract().digest})`);
  return 0;
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(self)) process.exitCode = main(process.argv.slice(2));
