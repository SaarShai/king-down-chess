/**
 * The mode contract: the rule patch of the four game modes (pieces, powers, cards, both) as data, read from the
 * product source `gameConfig('play').rules` (src/rules/game-config.ts). A harness that cannot import game-config.ts
 * (a tree without it, or a bundle against an older commit) reads the emitted file and checks its digests.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/mode-contract.ts [--out <file>]   writes the contract
 *   node_modules/.bin/tsx tools/rules-matrix/mode-contract.ts --check <file>   exit 1 when the file differs
 *
 * This module reads values from src/rules on purpose: it states what the product does. The match worker does not
 * import it, so it moves no engine fingerprint. The army draw and the deal are set-up, outside the contract.
 */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANON, gameConfig, type GameMode } from '../../src/rules/game-config';
import { DEFAULT_RULES, POWERS_BALANCED, RULES, setRules, type CardName, type Rules } from '../../src/rules/rules';

export type ContractMode = GameMode;
export const CONTRACT_MODES: readonly ContractMode[] = ['pieces', 'powers', 'cards', 'both'];
export const CONTRACT_SCHEMA = 'kingdown-mode-contract/1';
export const DEFAULT_CONTRACT_FILE = '/Users/za/Documents/king down (fresh)/runs/tools/rules-matrix-and-fuzzer/mode-contract.json';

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
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => canonicalJson(a[k]) !== canonicalJson(b[k])).sort();
}

/** The file text of the contract. */
export const contractText = (contract: ModeContract = modeContract()): string => JSON.stringify(contract, null, 2) + '\n';

function main(argv: string[]): number {
  const at = (flag: string) => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1] ?? DEFAULT_CONTRACT_FILE; };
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
