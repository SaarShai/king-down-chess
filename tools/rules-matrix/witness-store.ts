/**
 * The stored witnesses of the pair composer (SPEC 12 note 6): `tools/rules-matrix/witnesses.json`.
 *
 * The file is compact and byte-stable for one seed:
 * - one rules table: each distinct rule patch once, in the order of first use; a witness names its
 *   patch by index. The keys every patch shares with one value sit once in `base`; a table entry
 *   holds the other keys only, and the patch is `base` plus the entry;
 * - one row per witness, in universe order, with the fields the replay needs: the pair id, the rules
 *   index, the FEN, the moves (canonical objects) and their LAN, the witness ply, the kinds, the
 *   layers, the lab keys, the three clean digests and the meet clause tag (SPEC 13 note 2);
 * - a header with the seed, the frozen valid count and the witness count (`count`: the replay checks it);
 * - canonical key order (`canon`) everywhere and one row per line, so one seed always writes the same
 *   bytes. No time, no engine identity and no setup text enter the file.
 *
 * The derived fields come back on read: the family and the items from the pair id, the scenario id
 * (the pair id), the scenario ply (`state.ply` of the FEN) and the setup text `stored`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Rules } from '../../src/rules/rules';
import type { Pair } from './factors';
import type { PairWitness } from './pairwise';
import { canon, type ActiveKind, type Factor, type ItemRef, type LayerId, type MeetClause, type MoveJson } from './types';

/** The stored witness file of this worktree. */
export const WITNESS_FILE = resolve(dirname(fileURLToPath(import.meta.url)), 'witnesses.json');

/** The format version: a reader refuses any other. */
export const STORE_VERSION = 2;

/** One stored row: [pair, rules index, fen, ply of the FEN, moves, lan, plyIndex, kinds, layers, labKeys, [legalBefore, after, kinds], clause]. */
export type StoredRow = [string, number, string, number, MoveJson[], string[], number, [ActiveKind, ActiveKind], LayerId[], string[], [string, string, string], MeetClause];

export interface StoredFile {
  version: number;
  /** The seed of the search that found the witnesses. */
  seed: number;
  /** The frozen valid set the witnesses cover (count), for a reader's check. */
  valid: number;
  /** The number of witness rows: the replay reports a store whose rows differ from it. */
  count: number;
  /** The rule keys that every patch of the table holds with the same value. */
  base: Partial<Rules>;
  /** The patches less `base`. */
  rules: Partial<Rules>[];
  witnesses: StoredRow[];
}

const FAMILY: Readonly<Record<string, Pair['kind']>> = { 'hook|card': 'HxC', 'hook|power': 'HxP', 'card|power': 'CxP' };

/** The items and the family of a pair id ("hook:shot|card:Strike"). */
export function pairOfId(id: string): { items: [ItemRef, ItemRef]; family: Pair['kind'] } {
  const parts = id.split('|');
  if (parts.length !== 2) throw new Error(`not a pair id: ${id}`);
  const items = parts.map(p => { const i = p.indexOf(':'); return { factor: p.slice(0, i) as Factor, id: p.slice(i + 1) }; }) as [ItemRef, ItemRef];
  const family = FAMILY[`${items[0].factor}|${items[1].factor}`];
  if (!family) throw new Error(`not a pair id: ${id}`);
  return { items, family };
}

/** The compact form of a list of witnesses. */
export function compactWitnesses(witnesses: readonly PairWitness[], meta: { seed: number; valid: number }): StoredFile {
  const table: Partial<Rules>[] = [], index = new Map<string, number>();
  const rows: StoredRow[] = witnesses.map(w => {
    const key = canon(w.scenario.rules);
    if (!index.has(key)) { index.set(key, table.length); table.push(JSON.parse(key) as Partial<Rules>); }
    const d = w.digests;
    if (!w.clause) throw new Error(`${w.pair}: a witness without a clause tag`);
    return [w.pair, index.get(key)!, w.scenario.fen, w.scenario.state?.ply ?? 0, w.scenario.moves.map(m => JSON.parse(canon(m)) as MoveJson), [...w.lan], w.plyIndex, [...w.kinds] as [ActiveKind, ActiveKind], [...w.layers], [...w.labKeys], [d.legalBefore, d.after, d.kinds], w.clause];
  });
  const base: Record<string, unknown> = {};
  if (table.length) for (const [k, v] of Object.entries(table[0])) {
    const key = canon(v);
    if (table.every(t => k in t && canon((t as Record<string, unknown>)[k]) === key)) base[k] = v;
  }
  const rest = table.map(t => Object.fromEntries(Object.entries(t).filter(([k]) => !(k in base))) as Partial<Rules>);
  return { version: STORE_VERSION, seed: meta.seed, valid: meta.valid, count: rows.length, base: base as Partial<Rules>, rules: rest, witnesses: rows };
}

/** The witnesses of a stored file. Throws on a wrong version or a rules index out of range. */
export function expandWitnesses(file: StoredFile): PairWitness[] {
  if (file.version !== STORE_VERSION) throw new Error(`witness store version ${file.version}; this reader wants ${STORE_VERSION}`);
  return file.witnesses.map(([pair, r, fen, ply, moves, lan, plyIndex, kinds, layers, labKeys, [legalBefore, after, kindsDigest], clause]) => {
    const rules = file.rules[r] && { ...file.base, ...file.rules[r] };
    if (!rules) throw new Error(`${pair}: rules index ${r} out of range`);
    const { items, family } = pairOfId(pair);
    return {
      pair, family, items,
      scenario: { id: pair, rules: JSON.parse(JSON.stringify(rules)) as Partial<Rules>, fen, state: { ply }, moves: moves.map(m => ({ ...m })) },
      plyIndex, lan: [...lan], kinds: [...kinds] as [ActiveKind, ActiveKind], layers: [...layers], labKeys: [...labKeys],
      digests: { legalBefore, after, kinds: kindsDigest },
      clause,
      setup: 'stored',
    };
  });
}

/** The text of a stored file: canonical keys, one witness row per line, a final newline. */
export function storeText(file: StoredFile): string {
  const head = canon({ base: file.base, count: file.count, rules: file.rules, seed: file.seed, valid: file.valid, version: file.version });
  return `${head.slice(0, -1)},"witnesses":[\n${file.witnesses.map(w => canon(w)).join(',\n')}\n]}\n`;
}

/** Write the store (default: `WITNESS_FILE`); returns the byte count. */
export function writeStore(file: StoredFile, path: string = WITNESS_FILE): number {
  const text = storeText(file);
  writeFileSync(path, text);
  return Buffer.byteLength(text);
}

/** Read the store (default: `WITNESS_FILE`). */
export function readStore(path: string = WITNESS_FILE): StoredFile {
  const file = JSON.parse(readFileSync(path, 'utf8')) as StoredFile;
  if (!file || !Array.isArray(file.witnesses) || !Array.isArray(file.rules) || typeof file.base !== 'object' || !file.base) throw new Error(`${path}: not a witness store`);
  return file;
}

/** The expanded witnesses of a store file (default: `WITNESS_FILE`). faults.ts and matrix.ts read the store through this. */
export function readWitnesses(path: string = WITNESS_FILE): PairWitness[] {
  return expandWitnesses(readStore(path));
}
