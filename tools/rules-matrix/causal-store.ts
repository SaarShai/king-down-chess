/**
 * The three causal stores of the second measurement (SPEC 14): one loader, a replay that re-verifies
 * every row with `causalVerdict`, and a clean digest of each row's line.
 *
 * - `loadCausalStores`: the rows of `causal-store-hc.json`, `causal-store-hp.json` and
 *   `causal-store-cp.json` (HxC, HxP, CxP; 612 + 204 + 432 = 1,248 pairs), each tagged with its family.
 * - `replayCausal`: every row under `causalVerdict` with the real hook switches (hook-off.ts; the
 *   verdict applies the switch limits itself). A row holds when it is covered and its first counting
 *   hit has the stored class, direction and tags.
 * - `lineDigest`: the same clean-digest idea as the first measurement's stored witness replay
 *   (pairwise.ts `replayWitnesses`): the legal set before each ply and every result position of the
 *   row's line (prefix and test ply). `causal-digests.json` holds the clean digests. A mutated engine
 *   that changes any position or legal set on a causal witness line gives a digest mismatch.
 * - `causalCatches(api)`: the rows whose line breaks, whose digest differs from the stored clean one,
 *   or whose plies fail an invariant of invariants.ts (fast level on each ply, full on the test ply;
 *   a known lab finding in a row with lab keys does not count, as in the first measurement). Pass the
 *   clean engine (or register it with findings.ts `useCleanEngine`, as cli.ts does): then a finding is
 *   known only when the clean engine gives the same violation; with none, the finding's shape alone
 *   decides, which could hide a fault in a row with lab keys. It never throws and restores the default
 *   rules afterwards.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/causal-store.ts --write-digests    write causal-digests.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Rules } from '../../src/rules/rules';
import { causalVerdict, type CausalClass, type CausalScenario, type CausalVerdict, type Hit, type HookOffProvider } from './causal';
import { invariantById, runInvariants } from './invariants';
import { FINDINGS, isKnown, registeredCleanEngine } from './findings';
import { aftersDigest, labKeysOf, legalDigest } from './pairwise';
import { pairOfId } from './witness-store';
import { canon, digest, findLegal, moveToJson, scenarioStart, type Api, type Move, type MoveJson, type Ply, type Position, type Violation } from './types';
import type { Pair } from './factors';

const HERE = dirname(fileURLToPath(import.meta.url));

export type CausalFamily = Pair['kind'];

/** The store file of each family. */
export const CAUSAL_STORE_FILES: Readonly<Record<CausalFamily, string>> = Object.freeze({
  HxC: join(HERE, 'causal-store-hc.json'),
  HxP: join(HERE, 'causal-store-hp.json'),
  CxP: join(HERE, 'causal-store-cp.json'),
});

/** The clean digests of every row's line. */
export const CAUSAL_DIGESTS_FILE = join(HERE, 'causal-digests.json');

/** The pair count of each family (SPEC 14.1: 1,248 pairs without the set-up-only hook). */
export const FAMILY_SIZE: Readonly<Record<CausalFamily, number>> = Object.freeze({ HxC: 612, HxP: 204, CxP: 432 });
export const CAUSAL_BASE = 1248;

/** One stored row of a family store. */
export interface CausalRow {
  family: CausalFamily;
  pair: string;
  scenario: CausalScenario;
  class: CausalClass;
  direction: string;
  tags: string[];
  source?: string;
}

/** The rows of the three stores, in family order (HxC, HxP, CxP), each store sorted by pair. */
export function loadCausalStores(files: Readonly<Record<CausalFamily, string>> = CAUSAL_STORE_FILES): CausalRow[] {
  const out: CausalRow[] = [];
  for (const family of Object.keys(files) as CausalFamily[]) {
    const file = JSON.parse(readFileSync(files[family], 'utf8')) as { family: string; rows: Omit<CausalRow, 'family'>[] };
    if (file.family !== family) throw new Error(`${files[family]}: family ${file.family}, expected ${family}`);
    for (const r of file.rows) out.push({ family, ...r });
  }
  return out;
}

// --- Replay -----------------------------------------------------------------------------------------

export interface ReplayedRow {
  family: CausalFamily;
  pair: string;
  /** Covered, and the first counting hit has the stored class, direction and tags. */
  holds: boolean;
  verdict: Pick<CausalVerdict, 'covered' | 'unknown' | 'seeded' | 'class' | 'direction' | 'tags'>;
  /** The first counting hit (absent when none counts): its disclosure facts feed `causalSubCounts`. */
  hit?: Pick<Hit, 'class' | 'path' | 'lan' | 'facts'>;
  /** Why the row does not hold (empty when it holds). */
  why: string;
}

/** Re-verify every row with `causalVerdict` and the given hook switch (the real one: `realHookOff`). */
export function replayCausal(api: Api, hookOff: HookOffProvider, rows: readonly CausalRow[] = loadCausalStores()): ReplayedRow[] {
  const out: ReplayedRow[] = [];
  try {
    for (const r of rows) {
      const [a, b] = pairOfId(r.pair).items;
      let v: CausalVerdict;
      try { v = causalVerdict(api, r.scenario, a, b, { hookOff }); } catch (e) {
        out.push({ family: r.family, pair: r.pair, holds: false, verdict: { covered: false, unknown: true, seeded: false, class: null, direction: null, tags: [] }, why: `the verdict throws: ${e instanceof Error ? e.message : String(e)}` });
        continue;
      }
      const win = v.hits.find(h => h.counts);
      const why = !v.covered ? (v.unknown ? 'unknown' : 'not covered')
        : win && (win.class !== r.class || win.direction !== r.direction || canon(sortedTags(win)) !== canon(sortedTags(r))) ? `the counting hit is ${win.class} ${win.direction} [${win.tags.join(', ')}], stored ${r.class} ${r.direction} [${r.tags.join(', ')}]` : '';
      out.push({ family: r.family, pair: r.pair, holds: !why, verdict: { covered: v.covered, unknown: v.unknown, seeded: v.seeded, class: v.class, direction: v.direction, tags: v.tags }, ...(win ? { hit: { class: win.class, path: win.path, lan: win.lan, ...(win.facts ? { facts: win.facts } : {}) } } : {}), why });
    }
  } finally {
    try { api.setRules(); } catch { /* the default rules always load */ }
  }
  return out;
}

/** A hit's tags with its sequence sub-tag (the HxP store keeps the sub-tag among the tags). */
function sortedTags(h: { tags: readonly string[]; subTag?: string }): string[] {
  return [...new Set([...h.tags, ...(h.subTag ? [h.subTag] : [])])].sort();
}

// --- Digests and invariants -------------------------------------------------------------------------

/** The outcome of one row's line on an engine: its digest, or where the line broke; and the invariant failures. */
export interface LineCheck {
  digest?: string;
  broken?: string;
  /** Invariant failures that are no known lab finding of a row with lab keys. */
  failures: string[];
}

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

/**
 * Play one row's line on `api` and digest it: the legal set before each ply and every result position
 * (pairwise.ts `legalDigest`, `aftersDigest`). With `invariants`, run invariants.ts on each ply (fast;
 * full on the test ply). Never throws: an engine error is a broken line.
 */
export function lineCheck(api: Api, row: Pick<CausalRow, 'family' | 'pair' | 'scenario'>, invariants = true, clean: Api | null = registeredCleanEngine()): LineCheck {
  const sc = row.scenario, failures: string[] = [];
  try {
    try { api.setRules(clone(sc.rules)); } catch (e) { return { broken: `setRules refuses the patch: ${e instanceof Error ? e.message : String(e)}`, failures }; }
    let labKeys: string[] = [];
    try { labKeys = labKeysOf(api, row.family, sc.rules, sc.fen); } catch { labKeys = []; }
    api.setRules(clone(sc.rules));
    const moves: MoveJson[] = [...sc.prefix, sc.test];
    let pos: Position = scenarioStart(api, sc), held = 0;
    const legals: string[] = [], afters: Position[] = [], line: MoveJson[] = [];
    for (const [i, m] of moves.entries()) {
      const legal = api.legalMoves(pos);
      const move: Move | undefined = findLegal(legal, m);
      if (!move) return { broken: `ply ${i} is not legal`, failures };
      const after = api.makeMove(pos, move);
      legals.push(legalDigest(legal));
      afters.push(after);
      line.push(moveToJson(move));
      if (invariants) {
        const ply: Ply = { index: i, before: pos, move, after, legalBefore: legal };
        const failed = runInvariants(api, ply, { patch: sc.rules as Partial<Rules>, legalAfter: api.legalMoves(after), heldBefore: held }, { level: i === moves.length - 1 ? 'full' : 'fast' });
        for (const f of failed) {
          const v: Violation = {
            invariant: f.id, layer: invariantById(f.id)?.layer ?? 'L4', message: f.message,
            scenario: { id: `causal ${row.pair}`, rules: sc.rules, fen: sc.fen, state: { ply: api.fromFen(sc.fen).ply }, moves: [...line] },
            plyIndex: i,
            oneMove: { fen: api.toFen(pos), state: { ply: pos.ply }, move: moveToJson(move), lan: api.toLan(pos, move) },
          };
          if (!knownLab(v, labKeys, clean)) failures.push(`ply ${i}: ${f.id}: ${f.message}`);
        }
      }
      held = after.turn === pos.turn ? held + 1 : 0;
      pos = after;
    }
    return { digest: digest({ legalBefore: legals, after: aftersDigest(afters) }), failures };
  } catch (e) {
    return { broken: `the engine throws: ${e instanceof Error ? e.message : String(e)}`, failures };
  } finally {
    try { api.setRules(); } catch { /* the default rules always load */ }
  }
}

/**
 * pairwise.ts `classify` with an explicit clean engine: a violation is a known lab finding only in a
 * row with lab keys, and, with a clean engine, only when the clean engine gives the same violation on
 * the same case (findings.ts `isKnown`). With no clean engine it matches by the finding's shape alone.
 */
function knownLab(v: Violation, labKeys: readonly string[], clean: Api | null): boolean {
  if (!labKeys.length) return false;
  const id = isKnown(v, clean);
  return !!id && !!FINDINGS.find(f => f.id === id)?.scope.lab;
}

/** The clean digest file: one digest per pair. */
export interface DigestFile { version: 1; count: number; digests: Record<string, string> }

/** The digests of every row on `api` (the clean engine for the stored file). A broken row throws. */
export function causalDigests(api: Api, rows: readonly CausalRow[] = loadCausalStores()): DigestFile {
  const digests: Record<string, string> = {};
  for (const r of rows) {
    const c = lineCheck(api, r, false);
    if (!c.digest) throw new Error(`${r.pair}: ${c.broken}`);
    digests[r.pair] = c.digest;
  }
  return { version: 1, count: rows.length, digests };
}

/** The digest file as text: canonical, one pair per line, sorted. */
export function digestText(d: DigestFile): string {
  const keys = Object.keys(d.digests).sort();
  return `{"version":1,"count":${d.count},"digests":{\n${keys.map(k => `${JSON.stringify(k)}:${JSON.stringify(d.digests[k])}`).join(',\n')}\n}}\n`;
}

export const readDigests = (file: string = CAUSAL_DIGESTS_FILE): DigestFile => JSON.parse(readFileSync(file, 'utf8')) as DigestFile;

/** One row that an engine fails: its line breaks, its digest differs from the clean one, or an invariant fails. */
export interface CausalCatch { family: CausalFamily; pair: string; what: string }

/**
 * The rows whose line, digest or invariants fail under `api` (a planted fault's engine, say). The clean
 * engine gives an empty list. Never throws; restores the default rules.
 */
export function causalCatches(api: Api, rows: readonly CausalRow[] = loadCausalStores(), stored: DigestFile = readDigests(), clean: Api | null = registeredCleanEngine()): CausalCatch[] {
  const out: CausalCatch[] = [];
  for (const r of rows) {
    const c = lineCheck(api, r, true, clean);
    const what: string[] = [];
    if (c.broken) what.push(`line: ${c.broken}`);
    else if (stored.digests[r.pair] === undefined) what.push('no stored clean digest');
    else if (c.digest !== stored.digests[r.pair]) what.push('digest: a legal set or a result position differs');
    if (c.failures.length) what.push(`invariants: ${c.failures.slice(0, 3).join('; ')}${c.failures.length > 3 ? ` (+${c.failures.length - 3})` : ''}`);
    if (what.length) out.push({ family: r.family, pair: r.pair, what: what.join(' | ') });
  }
  return out;
}

// --- The result line (14.1) -------------------------------------------------------------------------

/**
 * The reviewed claims of the three family slices (14.6). `provenEmpty`: group arguments, each naming
 * every pair it covers, that the independent refuter checked pair by pair (306 hold); `refuted` names
 * the pairs that left a group. `unknown`: refuted claims that rest only on the carried-byte defect and
 * were not reviewed again. Written from the final slice records and the refuter verdicts; the causal
 * command reads it, never OUT.
 */
export const CAUSAL_CLAIMS_FILE = join(HERE, 'causal-claims.json');
export interface ClaimGroup { group: string; reviewer: string; pairs: string[]; argument: string; refuted?: string[] }
export interface ClaimsFile {
  note: string;
  provenEmpty: Record<CausalFamily, ClaimGroup[]>;
  unknown: Record<CausalFamily, { pair: string; reason: string }[]>;
}
export const readClaims = (file: string = CAUSAL_CLAIMS_FILE): ClaimsFile => JSON.parse(readFileSync(file, 'utf8')) as ClaimsFile;

/** The proven-empty pairs of a family (every pair of every group). */
export const provenEmptyPairs = (c: ClaimsFile, f: CausalFamily): string[] => c.provenEmpty[f].flatMap(g => g.pairs);

export interface CausalCount {
  base: number;
  covered: number;
  provenEmpty: number;
  unknown: number;
  perFamily: Record<CausalFamily, { size: number; covered: number; provenEmpty: number; unknown: number }>;
  perClass: Record<string, number>;
  /** The tags of the counting hits of covered rows (informative tags only: a blocking tag never counts). */
  perTag: Record<string, number>;
  /** Stored rows that the replay does not hold (they do not count). */
  notHeld: { pair: string; why: string }[];
}

/**
 * The 14.1 counts: covered = rows that the replay holds; proven-empty = the pairs of the reviewed claim
 * groups; unknown = the rest of 1,248. Throws when the stores and claims do not fit the family universes
 * (a row or claim outside its family, a pair claimed twice, a pair both stored and claimed).
 */
export function causalCount(universe: Readonly<Record<CausalFamily, readonly string[]>>, rows: readonly CausalRow[], replayed: readonly ReplayedRow[], claims: ClaimsFile): CausalCount {
  const fams = Object.keys(FAMILY_SIZE) as CausalFamily[];
  const held = new Set(replayed.filter(r => r.holds).map(r => r.pair));
  const perFamily = {} as CausalCount['perFamily'];
  let base = 0, covered = 0, proven = 0;
  for (const f of fams) {
    const all = new Set(universe[f]);
    if (all.size !== FAMILY_SIZE[f]) throw new Error(`${f}: ${all.size} pairs, expected ${FAMILY_SIZE[f]}`);
    const stored = new Set(rows.filter(r => r.family === f).map(r => r.pair));
    const pe = provenEmptyPairs(claims, f);
    if (new Set(pe).size !== pe.length) throw new Error(`${f}: a pair is in two proven-empty groups`);
    for (const p of [...stored, ...pe, ...claims.unknown[f].map(u => u.pair)]) if (!all.has(p)) throw new Error(`${f}: ${p} is not a pair of the family`);
    if (pe.some(p => stored.has(p))) throw new Error(`${f}: a proven-empty pair has a stored row`);
    if (claims.unknown[f].some(u => stored.has(u.pair) || pe.includes(u.pair))) throw new Error(`${f}: an unknown claim is stored or proven empty`);
    const cov = [...stored].filter(p => held.has(p)).length;
    perFamily[f] = { size: all.size, covered: cov, provenEmpty: pe.length, unknown: all.size - cov - pe.length };
    base += all.size; covered += cov; proven += pe.length;
  }
  const perClass: Record<string, number> = {}, perTag: Record<string, number> = {};
  const rowOf = new Map(rows.map(r => [r.pair, r]));
  for (const r of replayed) {
    if (!r.holds) continue;
    const row = rowOf.get(r.pair)!;
    perClass[row.class] = (perClass[row.class] ?? 0) + 1;
    for (const t of row.tags.length ? row.tags : ['(none)']) perTag[t] = (perTag[t] ?? 0) + 1;
  }
  return {
    base, covered, provenEmpty: proven, unknown: base - covered - proven, perFamily, perClass, perTag,
    notHeld: replayed.filter(r => !r.holds).map(r => ({ pair: r.pair, why: r.why })),
  };
}

const n = (x: number): string => x.toLocaleString('en-US');

/** Line 1 of every result (14.1): the three buckets over 1,248, then covered / 1,248. */
export const resultLine = (c: CausalCount): string =>
  `covered ${n(c.covered)} / proven-empty ${n(c.provenEmpty)} / unknown ${n(c.unknown)} over ${n(c.base)}; covered ${n(c.covered)} / ${n(c.base)} (${(100 * c.covered / c.base).toFixed(1)}%)`;

// --- Disclosed sub-counts of the covered rows (they change no bucket) -------------------------------

/** The rule of each sub-count, printed with it. Each reads the first counting hit of a held row. */
export const SUB_COUNT_RULES = {
  'reserve-only': 'the first counting hit is result-differs and the two results differ (after the normal form) only in lost, the reserve',
  'king-capture': 'the deciding move of the first counting hit captures a king, and that move is legal only in the other world (only-off, rejected-on), never in the played line',
  'capture-of-created': 'the first counting hit is a sequence hit whose deciding move (in either world) captures, swaps with, shoves or pushes a piece of S: a created square that still holds X\'s byte at the test position (a row may also hold through another hit, so "covered without these three" is a floor)',
} as const;
export type SubCount = keyof typeof SUB_COUNT_RULES;

export interface SubCounts {
  lists: Record<SubCount, string[]>;
  /** Held rows in none of the three lists. */
  without: number;
}

/** The three disclosed sub-counts of the held rows (`replayCausal` output), by `SUB_COUNT_RULES`. */
export function causalSubCounts(replayed: readonly ReplayedRow[]): SubCounts {
  const lists: Record<SubCount, string[]> = { 'reserve-only': [], 'king-capture': [], 'capture-of-created': [] };
  let without = 0;
  for (const r of replayed) {
    if (!r.holds) continue;
    const h = r.hit, f = h?.facts;
    const inList = {
      'reserve-only': !!h && h.path === 'result-differs' && !!f?.diff && f.diff.length === 1 && f.diff[0] === 'lost',
      'king-capture': !!f && f.takesKing && !f.inHome,
      'capture-of-created': !!h && h.class === 'sequence' && !!f?.hitsCreated,
    };
    for (const k of Object.keys(inList) as SubCount[]) if (inList[k]) lists[k].push(r.pair);
    if (!Object.values(inList).some(Boolean)) without++;
  }
  return { lists, without };
}

async function main(): Promise<void> {
  if (!process.argv.includes('--write-digests')) { console.error('usage: causal-store.ts --write-digests'); process.exitCode = 2; return; }
  const { loadEngine } = await import('./bundle');
  const { api } = await loadEngine();
  const d = causalDigests(api);
  writeFileSync(CAUSAL_DIGESTS_FILE, digestText(d));
  console.log(`wrote ${d.count} digests to causal-digests.json`);
}

if (process.argv[1] && /causal-store\.ts$/.test(process.argv[1])) await main();
