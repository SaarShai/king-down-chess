/**
 * The test emitter: a shrunk 1-move case becomes the text of one vitest file (SPEC 10 decisions 7
 * and 8). The test loads the engine through bundle.ts, sets the rules, reads the FEN (and the ply
 * that FEN drops), finds the move by its object, plays it and runs the named invariant.
 *
 * `clean-must-pass` expects no violation: the regression test of a repaired fault. `known-finding`
 * expects the violation: it documents an open engine defect and must flip when the engine is
 * repaired. The text holds no date and no absolute path, so one case always gives the same bytes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invariantById } from './invariants';
import { resolveCheck, runOneMove, type Outcome, type ShrunkCase } from './shrink';
import { canon, digest, findLegal, scenarioStart, type Api, type Invariant } from './types';

export type EmitEngine = 'clean-must-pass' | 'known-finding';

export interface EmitOptions {
  /** The test name and the file stem: letters, digits, dots and dashes. */
  name: string;
  engine: EmitEngine;
  /** For a known finding: what the header names. */
  finding?: { id: string; title: string; where: readonly string[] };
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
      `Regression test ${options.name}: the clean engine passes ${shrunk.invariant} on this 1-move case.`,
      'A move that the engine does not offer also passes: the engine then does not reach the failure.',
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
      '      if (!move) return;',
      '      expect(result === null || result === NOT_APPLICABLE ? null : result).toBeNull();',
    ];
  const title = options.engine === 'known-finding' ? `${options.finding!.id} still fails ${shrunk.invariant} (flip when repaired)` : `${options.name} passes ${shrunk.invariant}`;
  return [
    comment(header),
    ...imports,
    '',
    `const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = ${JSON.stringify(data, null, 2)};`,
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
