/**
 * The test emitter: a shrunk 1-move case becomes the text of one vitest file (SPEC 10 decisions 7
 * and 8). The test loads the engine through bundle.ts, sets the rules, reads the FEN (and the ply
 * that FEN drops), finds the move by its object, plays it and runs the named invariant.
 *
 * `clean-must-pass` expects no violation: the regression test of a repaired fault. It also expects
 * that the check applies: a NOT_APPLICABLE result fails, so the test cannot pass when its check did
 * not run. `applies` adds witness moves for a check that always runs but can hold on an empty list
 * (state.lan-unique). `known-finding` expects the violation: it documents an open engine defect and
 * must flip when the engine is repaired. The text holds no date and no absolute path, so one case
 * always gives the same bytes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invariantById } from './invariants';
import { resolveCheck, runOneMove, shrinkToOneMove, type Outcome, type ShrinkResult, type ShrunkCase } from './shrink';
import { canon, digest, findLegal, scenarioStart, type Api, type Invariant, type Violation } from './types';

export type EmitEngine = 'clean-must-pass' | 'known-finding';

/** A witness move: the legal list after the case move holds exactly `count` moves with this LAN and this power tag (null: no tag). */
export interface AppliesWitness { lan: string; power: string | null; count: number }

export interface EmitOptions {
  /** The test name and the file stem: letters, digits, dots and dashes. */
  name: string;
  engine: EmitEngine;
  /** For a known finding: what the header names. */
  finding?: { id: string; title: string; where: readonly string[] };
  /** For a clean-must-pass test: where the failure came from and what it gave there (header lines). */
  origin?: readonly string[];
  /** For a clean-must-pass test: the witness moves that prove the check had something to judge. */
  applies?: readonly AppliesWitness[];
}

/** The outcome of a shrunk case on one engine. Resets the rules. */
export function replayOutcome(api: Api, shrunk: Pick<ShrunkCase, 'rules' | 'fen' | 'state' | 'move' | 'invariant'>, extraChecks: readonly Invariant[] = []): Outcome {
  try {
    const check = resolveCheck(shrunk.invariant, extraChecks);
    // fromFen reads the live rules (classicChess keeps the castle field), so the rules come first.
    try { api.setRules(JSON.parse(JSON.stringify(shrunk.rules))); } catch { return { kind: 'unplayable', reason: 'setRules refuses the patch' }; }
    return runOneMove(api, check, shrunk.rules, scenarioStart(api, shrunk), shrunk.move);
  } finally {
    api.setRules();
  }
}

/**
 * Run a shrunk case on one engine (a clean bundle or a mutant bundle). Returns the violation
 * message, or null when the invariant holds or does not apply. It also returns null when the move
 * is not legal or setRules refuses the rules: that engine does not reach the failure. Use
 * `replayOutcome` to tell these apart.
 */
export function replayShrunk(api: Api, shrunk: Pick<ShrunkCase, 'rules' | 'fen' | 'state' | 'move' | 'invariant'>, extraChecks: readonly Invariant[] = []): string | null {
  const r = replayOutcome(api, shrunk, extraChecks);
  return r.kind === 'fails' ? r.message : null;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
/** One comment line per text line, with no comment end inside. */
const comment = (lines: readonly string[]): string => ['/**', ...lines.map(l => ` * ${l.split('*/').join('* /')}`.trimEnd()), ' */'].join('\n');

/** The text of one vitest file for a shrunk case. */
export function emitRegressionTest(shrunk: ShrunkCase, options: EmitOptions): string {
  if (!NAME.test(options.name)) throw new Error(`test name ${options.name}: letters, digits, dots and dashes only`);
  if (options.engine === 'known-finding' && !options.finding) throw new Error('a known-finding test needs its finding');
  if (options.engine === 'known-finding' && options.applies?.length) throw new Error('only a clean-must-pass test takes witness moves');
  const applies = options.applies ?? [];
  const registry = !!invariantById(shrunk.invariant);
  const data = { invariant: shrunk.invariant, rules: shrunk.rules, fen: shrunk.fen, ...(shrunk.state ? { state: shrunk.state } : {}), move: shrunk.move, lan: shrunk.lan };
  const header = options.engine === 'known-finding'
    ? [
      `Known finding ${options.finding!.id}: ${options.finding!.title}.`,
      `Engine defect at ${options.finding!.where.join(', ')}.`,
      `The test expects the violation of ${shrunk.invariant}${registry ? '' : ' (a pending check of findings.ts, not yet a registry entry)'} on the clean engine.`,
      'It must flip when the engine is repaired: then emit the case again as clean-must-pass.',
      'Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.',
    ]
    : [
      `Regression test ${options.name}: it asserts that the engine of this checkout offers the move of this`,
      `1-move case and that the check ${shrunk.invariant} holds on it. A move the engine no longer offers fails the test.`,
      'A check that does not apply (NOT_APPLICABLE) fails the test too.',
      ...(applies.length ? [`The legal list after the move must hold the witness moves ${applies.map(w => `${w.lan} (${w.power ?? 'no tag'}) ${w.count} time${w.count === 1 ? '' : 's'}`).join(', ')}.`] : []),
      ...(options.origin ?? []),
      'It runs from tools/rules-matrix/regressions/ (it imports ../bundle).',
      'Emitted by tools/rules-matrix/emit-test.ts; do not edit by hand.',
    ];
  const imports = [
    "import { describe, expect, it } from 'vitest';",
    "import { loadEngine } from '../bundle';",
    registry ? "import { invariantById } from '../invariants';" : "import { PENDING_CHECKS } from '../findings';",
    "import type { ShrunkCase } from '../shrink';",
    `import { ${options.engine === 'clean-must-pass' ? 'NOT_APPLICABLE, ' : ''}findLegal, scenarioStart } from '../types';`,
  ];
  const lookup = registry ? 'invariantById(CASE.invariant)' : 'PENDING_CHECKS.find(x => x.id === CASE.invariant)';
  const expectation = options.engine === 'known-finding'
    ? [
      '      expect(move, `move ${CASE.lan} is legal`).toBeDefined();',
      '      expect(typeof result, `${CASE.invariant} fails`).toBe(\'string\');',
    ]
    : [
      '      expect(move, `move ${CASE.lan} is legal`).toBeDefined();',
      '      expect(result, `${CASE.invariant} applies`).not.toBe(NOT_APPLICABLE);',
      '      expect(result, `${CASE.invariant} holds`).toBeNull();',
    ];
  const title = options.engine === 'known-finding' ? `${options.finding!.id} still fails ${shrunk.invariant} (flip when repaired)` : `${options.name} passes ${shrunk.invariant}`;
  return [
    comment(header),
    ...imports,
    '',
    `const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = ${JSON.stringify(data, null, 2)};`,
    ...(applies.length ? ['', `const APPLIES: readonly { lan: string; power: string | null; count: number }[] = ${JSON.stringify(applies, null, 2)};`] : []),
    '',
    `describe(${JSON.stringify(`rules matrix regression ${options.name}`)}, () => {`,
    `  it(${JSON.stringify(title)}, async () => {`,
    '    const { api } = await loadEngine();',
    `    const check = ${lookup};`,
    '    expect(check).toBeDefined();',
    '    try {',
    '      api.setRules(JSON.parse(JSON.stringify(CASE.rules)));',
    '      const before = scenarioStart(api, CASE);',
    '      const legal = api.legalMoves(before);',
    '      const move = findLegal(legal, CASE.move);',
    ...(options.engine === 'known-finding' ? [] : expectation.slice(0, 1)),
    '      let result: unknown = null;',
    '      if (move) {',
    '        const after = api.makeMove(before, move);',
    ...(applies.length ? [
      '        const legalAfter = api.legalMoves(after);',
      '        for (const w of APPLIES) expect(legalAfter.filter(x => api.toLan(after, x) === w.lan && (x.power ?? null) === w.power).length, `witness ${w.lan} (${w.power ?? \'no tag\'}) after ${CASE.lan}`).toBe(w.count);',
    ] : []),
    '        const ply = { index: 0, before, move, after, legalBefore: legal };',
    '        try { result = check!.check(api, ply, { patch: CASE.rules, legalAfter: api.legalMoves(after) }); } catch (e) { result = `throws: ${String(e)}`; }',
    '      }',
    ...(options.engine === 'known-finding' ? expectation : expectation.slice(1)),
    '    } finally {',
    '      api.setRules();',
    '    }',
    '  }, 30_000);',
    '});',
    '',
  ].join('\n');
}

// --- Digest cases (SPEC 12 note 7) ---------------------------------------------------------------------

/** What one engine does on a 1-move case: the digests of the legal set before, the result and the legal set after. */
export interface CaseDigests { legalBefore: string; after: string; legalAfter: string }

/**
 * The digests of a 1-move case on one engine, or a reason when the case does not play there (setRules
 * refuses the patch, the move is not legal). The formulas are the pair witness formulas: the sorted
 * canonical legal list, and the canonical result positions. Resets the rules.
 */
export function caseDigests(api: Api, c: Pick<ShrunkCase, 'rules' | 'fen' | 'state' | 'move'>): CaseDigests | { unplayable: string } {
  try {
    try { api.setRules(JSON.parse(JSON.stringify(c.rules))); } catch { return { unplayable: 'setRules refuses the patch' }; }
    const before = scenarioStart(api, c), legal = api.legalMoves(before), m = findLegal(legal, c.move);
    if (!m) return { unplayable: 'the move is not legal' };
    const after = api.makeMove(before, m);
    return { legalBefore: digest(legal.map(x => canon(x)).sort()), after: digest([canon(after)]), legalAfter: digest(api.legalMoves(after).map(x => canon(x)).sort()) };
  } finally {
    api.setRules();
  }
}

/** The fields where two digest sets differ, or an empty list. */
export function digestDiff(want: CaseDigests, got: CaseDigests | { unplayable: string }): string[] {
  if ('unplayable' in got) return [got.unplayable];
  return (['legalBefore', 'after', 'legalAfter'] as const).filter(k => want[k] !== got[k]).map(k => `${k} differs`);
}

/**
 * The text of one vitest file for a digest catch: the 1-move case and the clean engine's digests. It
 * runs as it is: it plays the case on the engine of the checkout and expects the stored digests.
 */
export function emitDigestTest(c: Pick<ShrunkCase, 'rules' | 'fen' | 'state' | 'move' | 'lan'>, clean: CaseDigests, options: { name: string; what: string }): string {
  if (!NAME.test(options.name)) throw new Error(`test name ${options.name}: letters, digits, dots and dashes only`);
  const data = { rules: c.rules, fen: c.fen, ...(c.state ? { state: c.state } : {}), move: c.move, lan: c.lan, clean };
  return [
    comment([
      `Regression test ${options.name}: on this 1-move case the engine gives the clean engine's digests.`,
      `The digests are the sorted canonical legal list before the move, the canonical result position and the legal list after it.`,
      `A planted fault changed them: ${options.what}.`,
      'Emitted by tools/rules-matrix/emit-test.ts; do not edit by hand.',
    ]),
    "import { describe, expect, it } from 'vitest';",
    "import { loadEngine } from '../bundle';",
    "import { canon, digest, findLegal, scenarioStart } from '../types';",
    '',
    `const CASE = ${JSON.stringify(data, null, 2)};`,
    '',
    `describe(${JSON.stringify(`rules matrix regression ${options.name}`)}, () => {`,
    `  it(${JSON.stringify(`${options.name} gives the clean digests`)}, async () => {`,
    '    const { api } = await loadEngine();',
    '    try {',
    '      api.setRules(JSON.parse(JSON.stringify(CASE.rules)));',
    '      const before = scenarioStart(api, CASE);',
    '      const legal = api.legalMoves(before);',
    "      expect(digest(legal.map(x => canon(x)).sort()), 'legal set before').toBe(CASE.clean.legalBefore);",
    '      const move = findLegal(legal, CASE.move);',
    '      expect(move, `move ${CASE.lan} is legal`).toBeDefined();',
    '      const after = api.makeMove(before, move!);',
    "      expect(digest([canon(after)]), 'result position').toBe(CASE.clean.after);",
    "      expect(digest(api.legalMoves(after).map(x => canon(x)).sort()), 'legal set after').toBe(CASE.clean.legalAfter);",
    '    } finally {',
    '      api.setRules();',
    '    }',
    '  }, 30_000);',
    '});',
    '',
  ].join('\n');
}

/** Write the emitted test to `folder/<name>.test.ts` and return its path. */
export function writeRegressionTest(folder: string, shrunk: ShrunkCase, options: EmitOptions): string {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${options.name}.test.ts`);
  writeFileSync(file, emitRegressionTest(shrunk, options));
  return file;
}

// --- Emit on failure (walk, pairwise, all) ---------------------------------------------------------------

/** Where an emitted test must sit to run under npm test: it imports ../bundle. */
export const REGRESSIONS_DIR = 'tools/rules-matrix/regressions';

/** What the emitter did with the first violation of one check. */
export interface EmittedFailure {
  invariant: string;
  /** `emitted`: a 1-move test file; `line`: the failure needs its line, so no 1-move test; `not-confirmed`: the 1-move case does not fail on the engine under test; `error`: the shrinker throws. */
  kind: 'emitted' | 'line' | 'not-confirmed' | 'error';
  /** The outcome of the 1-move case on the engine under test and on the clean engine of the repository. */
  underTest?: string;
  clean?: string;
  file?: string;
  /** The one command that runs the file from the worktree, after a copy into `REGRESSIONS_DIR`. */
  command?: string;
  reason?: string;
}

const outcomeLine = (o: Outcome): string => o.kind === 'fails' ? `fails: ${o.message}` : o.kind === 'unplayable' ? `unplayable: ${o.reason}` : o.kind;

/**
 * Shrink the first violation of each check (SPEC 6, the brief: a shrunk 1-move regression test on any
 * failure), confirm the 1-move case on the engine under test, and write one clean-must-pass vitest file
 * `<check>-<hash>.test.ts` into `dir`. `clean` is a bundle of the repository without a mutation: the
 * header says whether the case holds there (a planted or outside fault) or fails there too (an open
 * engine defect: the test stays red until the engine is repaired). Known findings never reach here.
 */
export function emitFailures(api: Api, clean: Api, violations: readonly Violation[], options: { dir: string; source: string }): EmittedFailure[] {
  const out: EmittedFailure[] = [];
  const done = new Set<string>();
  for (const v of violations) {
    if (done.has(v.invariant)) continue;
    done.add(v.invariant);
    let r: ShrinkResult;
    try {
      r = shrinkToOneMove(api, { scenario: v.scenario, plyIndex: v.plyIndex, invariant: v.invariant }, { clean });
    } catch (e) {
      out.push({ invariant: v.invariant, kind: 'error', reason: e instanceof Error ? e.message : String(e) });
      continue;
    }
    if (r.kind !== 'one-move') { out.push({ invariant: v.invariant, kind: 'line', reason: `${r.plies} plies: ${r.reason}` }); continue; }
    const a = replayOutcome(api, r), b = replayOutcome(clean, r);
    if (a.kind !== 'fails') { out.push({ invariant: v.invariant, kind: 'not-confirmed', underTest: outcomeLine(a), clean: outcomeLine(b) }); continue; }
    const name = `${v.invariant}-${digest({ invariant: r.invariant, rules: r.rules, fen: r.fen, state: r.state ?? null, move: r.move }).slice(0, 10)}`;
    const origin = [
      `Found by ${options.source}; the engine under test gave: ${a.message}`,
      cleanEngineNote(b),
    ];
    mkdirSync(options.dir, { recursive: true });
    const file = join(options.dir, `${name}.test.ts`);
    writeFileSync(file, emitRegressionTest(r, { name, engine: 'clean-must-pass', origin }));
    out.push({
      invariant: v.invariant, kind: 'emitted', underTest: outcomeLine(a), clean: outcomeLine(b), file,
      command: `cp '${file}' ${REGRESSIONS_DIR}/ && KINGDOWN_TEST_NO_TYPECHECK=1 KINGDOWN_TEST_FILE=${REGRESSIONS_DIR}/${name}.test.ts npm test`,
    });
  }
  return out;
}

/** The origin line of an emitted clean-must-pass test: what the clean engine of the repository gave for the case. */
export function cleanEngineNote(b: Outcome): string {
  if (b.kind === 'fails') return 'The clean engine of the repository failed the same case when it was emitted: an open engine defect, so the test stays red until the engine is repaired.';
  if (b.kind === 'not-applicable') return 'The check did not apply on the clean engine of the repository when it was emitted, so the test fails there too: replace the case with one where the check applies.';
  if (b.kind === 'unplayable') return `The clean engine of the repository could not play the case when it was emitted (${b.reason}), so the test fails there as well: replace the case with one that engine plays.`;
  return `The clean engine of the repository gave ${outcomeLine(b)} when it was emitted: the test passes there and fails on the engine under test.`;
}

/** The lines that a command prints for its emitted tests. */
export function emittedLines(list: readonly EmittedFailure[]): string[] {
  return list.map(e => e.kind === 'emitted'
    ? `emitted ${e.invariant}: ${e.file}\n  on the engine under test ${e.underTest}; on the clean engine ${e.clean}\n  run from the worktree: ${e.command}`
    : `not emitted ${e.invariant} (${e.kind}): ${e.reason ?? `on the engine under test ${e.underTest}; on the clean engine ${e.clean}`}`);
}
