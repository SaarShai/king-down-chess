/**
 * The rule base of the simulators (src/sim/rule-base.ts):
 * 1. playGame refuses a king power or a hand when the spec declares no ruleBase; with a base it plays.
 * 2. Recorded specs keep their identity: every RunSpec file under sim/specs/ and every tournament fixture resolves to
 *    the rules and keys it resolved to before the field existed.
 * 3. The entry-point guard: every file under src/sim/, src/balance/, sim/ and tools/ (test files and tools/rules-matrix/
 *    apart) that calls setRules( or new GameRules(, names DEFAULT_RULES, POWERS_BALANCED, RULES_2017 or RULES_2021, or
 *    writes a literal ruleBase: 'defaults' is routed through the resolver or playGame, or is listed with a reason. A new
 *    site, a gone site or a lost route fails.
 *    What the guard cannot see: a rule patch that a helper builds and passes on to another file, an aliased import,
 *    new Game( (left out: too broad), and a site that keeps its count but changes its meaning. A route is a token check:
 *    'resolver' proves that the file calls resolvedPatch( and 'playGame' that it calls playGame( somewhere; neither
 *    proves that each listed site's game goes through that call. The reasons say which sites do. The execution rows of
 *    tools/rules-matrix/mode-contract.test.ts and the identity tests below cover the paths that run.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_RULES, POWERS_BALANCED, RULES, setRules, type Rules } from '../rules/rules';
import { runAb } from './experiments';
import { playGame } from './game';
import { specKey } from './identity';
import { recordedRules } from '../rules/recorded';
import { resolvedPatch } from './rule-base';
import { run, stampOf } from './run';
import { loadSpec, paths, type Job, type RunSpec } from './spec';
import { gameSpec, schedule, tournamentSpecOf, type TournamentSpec } from './tournament';

const root = join(import.meta.dirname, '..', '..');
afterEach(() => setRules());

describe('playGame requires a declared rule base for a king power or a hand', () => {
  const job: Job = { gameId: 0, pairId: 0, colourSwapped: false, configId: 'RNBQKBNR', seed: 5, backRankWhite: 'RNBQKBNR', backRankBlack: 'RNBQKBNR' };
  const spec = (rules: Partial<Rules>, ruleBase?: RunSpec['ruleBase']): RunSpec =>
    ({ id: 'rule-base', games: 1, seed: 1, ai: { depth: 1 }, rules, ...(ruleBase ? { ruleBase } : {}), maxPlies: 2, openingRandomPlies: 0 });
  const king: Partial<Rules> = { kings: [{ king: 'Frost', power: 'Freeze' }, null] };
  const hand: Partial<Rules> = { hands: [['Burn'], []] };

  it('refuses a king power or a hand with no ruleBase', () => {
    expect(() => playGame(spec(king), job)).toThrow(/declares no ruleBase/);
    expect(() => playGame(spec(hand), job)).toThrow(/declares no ruleBase/);
  });
  it('negative control: the same specs with a ruleBase play, and product plays the Play rules of the mode', () => {
    expect(playGame(spec(king, 'product'), job).plies).toBeGreaterThan(0);
    expect(RULES.markFree).toBe(POWERS_BALANCED.markFree);
    expect(playGame(spec(king, 'defaults'), job).plies).toBeGreaterThan(0);
    expect(RULES.markFree).toBe(DEFAULT_RULES.markFree);
    expect(playGame(spec(hand, 'product'), job).plies).toBeGreaterThan(0);
    // A pieces spec needs no base: both bases give DEFAULT_RULES.
    expect(playGame(spec({}), job).plies).toBeGreaterThan(0);
  });
  it('a spec key wins over the product base, and an unknown base throws', () => {
    expect(resolvedPatch({ ...king, freezeUses: 3 }, 'product').freezeUses).toBe(3);
    expect(() => resolvedPatch(king, 'Product' as RunSpec['ruleBase'])).toThrow(/ruleBase/);
  });
  it('run.ts writes product with no spec file, keeps a spec file\'s field, and takes --ruleBase defaults', () => {
    expect(loadSpec(['--rule', 'kingWhite=Frost:Freeze']).ruleBase).toBe('product');
    expect(loadSpec(['--ruleBase', 'defaults']).ruleBase).toBe('defaults');
    expect(loadSpec(['--spec', join(root, 'sim/specs/cfg-a-std.json')]).ruleBase).toBeUndefined();
    expect(() => loadSpec(['--ruleBase', 'printed'])).toThrow(/ruleBase/);
  });
  it('a bare --ruleBase (no value, or another flag next) throws in run.ts and tournament.ts', () => {
    for (const argv of [['--ruleBase'], ['--ruleBase', '--games', '2']]) {
      expect(() => loadSpec(argv), argv.join(' ')).toThrow(/--ruleBase needs a value/);
      expect(() => tournamentSpecOf(['--powers', 'none', ...argv]), argv.join(' ')).toThrow(/--ruleBase needs a value/);
    }
    expect(tournamentSpecOf(['--powers', 'none', '--ruleBase', 'defaults']).ruleBase).toBeUndefined();
  });
  // Without the early check a worker throws the same text, so the test that tells them apart is that no output file exists.
  const outputs = (id: string) => [id, `${id}.base`, `${id}.var`].flatMap(i => Object.values(paths(i)));
  it('run() refuses a king with no ruleBase before any output file is made', async () => {
    const id = `rule-base-refusal-run-${process.pid}`, made = outputs(id);
    try {
      await expect(run({ ...spec(king), id, games: 2 }, 1)).rejects.toThrow(/declares no ruleBase/);
      expect(made.filter(f => existsSync(f)), 'run() made an output file before it refused').toEqual([]);
    } finally { for (const f of made) rmSync(f, { force: true }); }
  }, 60_000);
  it('an A/B run refuses a king with no ruleBase before the control arm plays', async () => {
    const id = `rule-base-refusal-ab-${process.pid}`, made = outputs(id);
    try {
      // The control arm has no king: without the early check it plays to the end before the variant arm refuses.
      await expect(runAb({ ...spec({}), id, games: 2 }, 1, king)).rejects.toThrow(/declares no ruleBase/);
      expect(made.filter(f => existsSync(f)), 'runAb made an output file before it refused').toEqual([]);
    } finally { for (const f of made) rmSync(f, { force: true }); }
  }, 60_000);
});

describe('recorded specs keep their identity', () => {
  const specFiles = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? specFiles(`${dir}/${e.name}`) : e.name.endsWith('.json') ? [`${dir}/${e.name}`] : []);
  // The legacy rulesKey of run.ts stampOf, written out here: DEFAULT_RULES under the spec's keys, empty late keys left out.
  const legacyRulesKey = (spec: RunSpec): string => {
    const r: Partial<Rules> = { ...DEFAULT_RULES, ...spec.rules };
    delete r.beastChainMax;
    if (!r.hands![0].length && !r.hands![1].length) delete r.hands;
    if (!r.piles![0].length && !r.piles![1].length) delete r.piles;
    if (!r.kings![0] && !r.kings![1]) delete r.kings;
    if (!Object.keys(r.fromMove!).length) delete r.fromMove;
    if (!r.design) delete r.design;
    return createHash('sha1').update(JSON.stringify(r)).digest('hex').slice(0, 8);
  };

  // sha256 of the [file, rulesKey, specKey] rows of every RunSpec file, sorted by file, read as a file (raw) and through
  // loadSpec (loaded). Computed from proofs/spec-identity.before.json, written at 1884a8d61 before the rule base existed.
  const IDENTITY = { runSpecs: 145, raw: '1bd5929267d8b31833014f4c72042badaeb7d472622347b2d3aa0c0677cae7fc', loaded: 'df477257963939f4e60ceb61a86c0901f3b78d3762d8e1ef8e6accc22ea84f3d' };

  it('every RunSpec file under sim/specs/ keeps its rulesKey and specKey, as a file and as a pieces command line', () => {
    const files = specFiles('sim/specs');
    let runSpecs = 0;
    const rows: Record<'raw' | 'loaded', [string, string, string][]> = { raw: [], loaded: [] };
    for (const file of files) {
      const raw = JSON.parse(readFileSync(join(root, file), 'utf8'));
      if (!('id' in raw && 'ai' in raw)) continue; // a results or sweep file, not a RunSpec
      runSpecs++;
      for (const [form, original] of [['raw', raw as RunSpec], ['loaded', loadSpec(['--spec', join(root, file)])]] as const) {
        const spec = { ...original, rules: recordedRules(original.rules) };
        expect(spec.ruleBase, file).toBeUndefined();
        const stamp = stampOf(spec);
        const fresh = stampOf(original);
        expect(stamp.rules.beastChainMax).toBe(0);
        expect(fresh.rules.beastChainMax).toBe(3);
        expect(fresh.rulesKey).not.toBe(stamp.rulesKey);
        expect(fresh.specKey).not.toBe(stamp.specKey);
        rows[form].push([file, stamp.rulesKey, stamp.specKey]);
        expect(stamp.rulesKey, file).toBe(legacyRulesKey(spec));
        expect(stamp.specKey, file).toBe(specKey({ ...spec, rules: { ...DEFAULT_RULES, ...spec.rules } }));
        // No spec file gives a king or a hand, so the product base keys them the same (the run.ts command line).
        expect(stampOf({ ...spec, ruleBase: 'product' }).rulesKey, file).toBe(stamp.rulesKey);
        expect(specKey({ ...spec, ruleBase: 'product' }), file).toBe(stamp.specKey);
      }
    }
    expect(runSpecs).toBe(IDENTITY.runSpecs);
    // The pin holds the keys recorded before the rule base: a change of the specKey or rulesKey digest body fails here.
    const pinned = (list: [string, string, string][]) => createHash('sha256')
      .update(JSON.stringify([...list].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)))).digest('hex');
    expect({ raw: pinned(rows.raw), loaded: pinned(rows.loaded) }).toEqual({ raw: IDENTITY.raw, loaded: IDENTITY.loaded });
  }, 120_000);

  it('every tournament fixture resolves every scheduled game to the rules it played', () => {
    // sha256 of the full rules of every scheduled game, from proofs/spec-identity.before.json (computed before the field).
    const PLAYED: Record<string, string> = {
      'kp2-base-d2': '0cc2c52d3cbf9a9d', 'kp2-base-d3': '0cc2c52d3cbf9a9d', 'kp2-d4': '25225b652f9ecd8a', 'kp2-r10': 'b866fb1dda0ffca7',
      'kp2-r11': 'c552f6f694d7b26f', 'kp2-r12': 'c552f6f694d7b26f', 'kp2-r2': 'b21957112f609328', 'kp2-r3': '77b77277ca159a19',
      'kp2-r4': '593ee595ff2250ec', 'kp2-r5': 'ae91a8132cb783fe', 'kp2-r6': 'cafd123ce55fe7a9', 'kp2-r7': '90351ff89029d8df',
      'kp2-r8': 'f3e7d482e8e248c5', 'kp2-r9': 'e15080481ded9594',
    };
    const full = (patch: Partial<Rules>) => {
      setRules(structuredClone(patch));
      const { beastChainMax, ...r } = structuredClone({ ...RULES });
      setRules();
      expect(beastChainMax).toBe(0);
      return r;
    };
    for (const [id, want] of Object.entries(PLAYED)) {
      const t = JSON.parse(readFileSync(join(root, `src/sim/fixtures/tournaments/${id}.tournament.json`), 'utf8')) as TournamentSpec;
      expect('ruleBase' in t, id).toBe(false);
      const recorded = { ...t, rules: recordedRules(t.rules) };
      const resolved = schedule(recorded).map(j => { const s = gameSpec(recorded, j); return full(resolvedPatch(s.rules, s.ruleBase)); });
      expect([id, createHash('sha256').update(JSON.stringify(resolved)).digest('hex').slice(0, 16)]).toEqual([id, want]);
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------
// The entry-point guard.

/** `resolver`: the file calls resolvedPatch. `playGame`: the file plays through the choke point. Other sites need a reason. */
type Route = 'resolver' | 'playGame';
const SITES: Record<string, { sites: number; route?: Route; reason: string }> = {
  'src/sim/game.ts': { sites: 1, route: 'resolver', reason: 'playGame: the choke point; it refuses a king or a hand with no ruleBase' },
  'sim/beast-cap-odds.ts': { sites: 2, route: 'playGame', reason: 'Both arms play the product deal. The shared pawn calibration checks the default chain and promotion rules first.' },
  'src/sim/rule-base.ts': { sites: 2, route: 'resolver', reason: 'the resolver itself; both sites are in the text of the shared refusal' },
  'src/sim/run.ts': { sites: 2, route: 'resolver', reason: 'stampOf and the army sampler fold through the resolver' },
  'src/sim/identity.ts': { sites: 1, route: 'resolver', reason: 'specKey folds through the resolver' },
  'src/sim/tournament.ts': { sites: 3, route: 'resolver', reason: 'gameSpec resolves the patch, then declares the base of the resolved game spec (an absent base is defaults); schedule sets the round rules (no kings, no hands) for the army draw; the report keys a repeat on DEFAULT_RULES under the gameSpec rules' },
  'src/sim/powers-net.ts': { sites: 10, route: 'playGame', reason: 'product-equal by construction: rulesFor spreads POWERS_BALANCED; its samplers set the same patch' },
  'src/balance/lab2/runners.ts': { sites: 2, route: 'resolver', reason: 'lab by design: games play through playGame; neutralGrades sets resolvedPatch of the lab gameSpec, the patch that playGame set' },
  'tools/piece-activity.ts': { sites: 5, route: 'playGame', reason: 'roster --collect refuses a plan with a king or a hand, then builds pieces rules on DEFAULT_RULES (new GameRules) and plays them through playGame; the other sites replay a recorded run or tournament gameSpec rules, or compare rule digests' },
  'tools/auto-priors.ts': { sites: 1, route: 'resolver', reason: 'a king power or a hand resolves through the resolver before the priors and the calibration games (--ruleBase defaults opts out); the listed site prints the probed tables under DEFAULT_RULES' },
  'src/ai/auto-priors-calibrate.ts': { sites: 1, reason: 'the calibration games play the rules that the caller gives, inside a RuleContext; tools/auto-priors.ts resolves a king or a hand first' },
  'src/ai/auto-priors.ts': { sites: 6, reason: 'Day-0 priors: probes the reach of a piece under the rules that the caller gives; no game is played; one site reads DEFAULT_RULES for the baked tables' },
  'src/ai/nnue/net-v2.ts': { sites: 2, reason: 'net features: reads the rule keys and their default values; no game is played' },
  'src/ai/worker.ts': { sites: 1, reason: 'the search worker sets the full rules that each request carries; no simulator game' },
  'src/balance/design.ts': { sites: 12, reason: 'design records and the schema of DEFAULT_RULES; no game is played' },
  'src/balance/lab2/contexts.ts': { sites: 1, reason: 'lab by design: checkArm builds GameRules on the lab base rules (17 keys) to refuse a bad arm; no game is played' },
  'src/balance/lab2/campaign.ts': { sites: 1, reason: 'lab by design: registers DEFAULT_RULES under the lab base rules' },
  'src/balance/lab2/index.ts': { sites: 1, reason: 'lab by design: ruleFlags writes the 17 keys as --rule flags' },
  'src/sim/feel-timing-roots.ts': { sites: 1, reason: 'lab by design: timing roots carry the 17 keys (modes.md section 3)' },
  'src/sim/gen.ts': { sites: 4, reason: 'recorded-stamp replay: sets the full stamped rules; bare resets give the pieces row' },
  'src/sim/tune.ts': { sites: 3, reason: 'recorded-stamp replay: sets the full stamped rules; bare resets give the pieces row' },
  'tools/bench-engine.ts': { sites: 2, reason: 'engine microbenchmark harness; reads live rules directly with no simulator game' },
  'tools/bot-feel-lab.ts': { sites: 6, reason: 'product-equal by construction: cards games with POWERS_BALANCED (ratchet BYPASS)' },
  'tools/bot-feel-timing.ts': { sites: 3, reason: 'lab by design: the feel timing roots' },
  'src/interface/play/field-guide/position.ts': { sites: 1, reason: 'Guide uses the play configuration. The mode contract checks guideRules.' },
  'tools/fixtures/invite-38f8aefa/service.ts': { sites: 2, reason: 'a recorded service fixture; no simulator game' },
  'tools/fixtures/shared-mechanics.ts': { sites: 1, reason: 'a fixture check: reads the full rules of a recorded match snapshot; no simulator game' },
  'tools/gameplay/canon-gen.ts': { sites: 4, reason: 'canon snapshot reads default and balanced counts; fixed move probes use defaults or the Play mode builder; no simulator game' },
  'tools/fixtures/search-worker.ts': { sites: 3, reason: 'a search worker fixture; no simulator game' },
  'tools/guard-probes.ts': { sites: 4, reason: 'replays the rules that piece-activity fromTournament resolved' },
  'tools/king-threat-fens.ts': { sites: 3, reason: 'replays the rules that piece-activity fromTournament resolved' },
  'tools/kings-playtest.ts': { sites: 1, reason: 'replays tournament gameSpec rules, which gameSpec resolves' },
  'tools/kings-summary.ts': { sites: 2, reason: 'lab by design: a study of the printed readings (ratchet BYPASS)' },
  'tools/lab2-schedule-reference.ts': { sites: 2, reason: 'independent schedule check only: draws under the registered lab profile and hashes the default rules; never plays a game' },
  'tools/lib/card-detail-check.mjs': { sites: 2, reason: 'a browser check fixture under printed readings' },
  'tools/lib/kaggle-receipts.mjs': { sites: 1, reason: 'reads the pinned default capture limit for returned-row identity; the tournament plays through gameSpec' },
  'tools/lib/shared-mechanics-check.mjs': { sites: 1, reason: 'a browser check: reads the full rules of the live view; no simulator game' },
  'tools/lib/plugin-board-fixture.ts': { sites: 1, reason: 'a plugin board fixture; no simulator game' },
  'tools/lib/search-fixture-worker.ts': { sites: 1, reason: 'an isolated search of one fixed position with the rule patch from the test' },
  'tools/nnue-v2-export.ts': { sites: 9, reason: 'a net export fixture: feature views and sample positions (ratchet BYPASS)' },
  'tools/nnue-v3-parity.ts': { sites: 2, reason: 'a net parity fixture: sets the rules of each exported feature view, then restores them; no simulator game' },
  'tools/plugin-ui-check.mjs': { sites: 11, reason: 'a browser check of the plugin; no simulator game' },
  'tools/q6-audit.ts': { sites: 2, reason: 'recorded-stamp replay of an unstamped legacy run with pinned rules' },
  'tools/skill-ladder.ts': { sites: 1, reason: 'identity check only: reads POWERS_BALANCED to confirm bot-feel-lab games matched it; plays no game directly' },
  'tools/verify-motion-concepts.mjs': { sites: 3, reason: 'a browser check fixture: POWERS_BALANCED when a king or a hand is set (ratchet BYPASS)' },
  'tools/verify-next-rule-text.mjs': { sites: 6, reason: 'rule text under the balanced readings (ratchet BYPASS)' },
  'tools/verify-next-skylift.mjs': { sites: 3, reason: 'a Sky Lift browser fixture (ratchet BYPASS)' },
  'tools/verify-search-worker.mjs': { sites: 17, reason: 'search worker fixtures that test the printed readings on purpose (ratchet BYPASS)' },
};
const SKIP = ['tools/rules-matrix']; // the rules matrix starts each scenario from the contract patch (mode-contract.test.ts)
const SITE = /\bsetRules\s*\(|\bnew GameRules\s*\(|\bnew RuleContext\s*\(|\bwithRules\s*\(|\b(?:DEFAULT_RULES|POWERS_BALANCED|RULES_2017|RULES_2021)\b|\bruleBase\s*:[^,}\n]*(?:'defaults'|"defaults")/g;

/** The code of a file without comments and import or re-export statements. */
const code = (text: string): string => text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*import\s[\s\S]*?from\s*['"][^'"]+['"];?/gm, '').replace(/^\s*export\s*\{[^}]*\}\s*from\s*['"][^'"]+['"];?/gm, '');
function guardFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return ['node_modules', 'dist', '.git', 'out'].includes(e.name) || SKIP.includes(path) ? [] : guardFiles(path);
    return /\.(ts|mts|mjs|js|cjs)$/.test(e.name) && !/\.test\.(ts|mts|mjs)$/.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : [];
  });
}
function guardProblems(read: (file: string) => string = f => readFileSync(join(root, f), 'utf8')): string[] {
  const problems: string[] = [], seen = new Set<string>();
  // The compiler and the interactive Guide share one rules entry point.
  const files = ['src/sim', 'src/balance', 'src/ai', 'sim', 'tools'].flatMap(guardFiles);
  files.push('src/interface/play/field-guide/position.ts');
  for (const file of files) {
    const text = code(read(file)), n = (text.match(SITE) ?? []).length;
    if (!n) continue;
    seen.add(file);
    const entry = SITES[file];
    if (!entry) { problems.push(`${file}: ${n} rule site(s) that are not listed. Route the game through playGame with a ruleBase or resolvedPatch (src/sim/rule-base.ts), or list the file in SITES with a reason.`); continue; }
    if (entry.sites !== n) problems.push(`${file}: ${n} rule site(s), SITES lists ${entry.sites}. Route a new site through the resolver, or update the count and the reason.`);
    if (entry.route === 'resolver' && !/\bresolvedPatch\(/.test(text)) problems.push(`${file}: listed as routed through the resolver, but it does not call resolvedPatch`);
    if (entry.route === 'playGame' && !/\bplayGame\(/.test(text)) problems.push(`${file}: listed as routed through playGame, but it does not call playGame`);
  }
  for (const file of Object.keys(SITES)) if (!seen.has(file)) problems.push(`${file}: listed in SITES, but it has no rule site now; remove the entry`);
  return problems;
}

describe('the entry-point guard of the simulator rules', () => {
  it('every rule site is routed or listed with a reason', () => {
    expect(guardProblems()).toEqual([]);
    for (const [file, e] of Object.entries(SITES)) expect(e.reason.length, file).toBeGreaterThan(10);
  });
  it('a new site, a gone route and a stale entry each fail (in memory)', () => {
    const real = (f: string) => readFileSync(join(root, f), 'utf8');
    const added = guardProblems(f => f === 'src/sim/experiments.ts' ? real(f) + '\nsetRules({ kings });\n' : real(f));
    expect(added.some(p => p.startsWith('src/sim/experiments.ts:') && p.includes('not listed'))).toBe(true);
    for (const line of ['new GameRules({ kings });', 'new RuleContext({ kings });', 'withRules({ kings }, play);', "playGame({ ...spec, ruleBase: 'defaults' }, job);", 'playGame({ ...spec, ruleBase: "defaults" }, job);']) {
      const more = guardProblems(f => f === 'src/sim/experiments.ts' ? `${real(f)}\n${line}\n` : real(f));
      expect(more.some(p => p.startsWith('src/sim/experiments.ts:') && p.includes('not listed')), line).toBe(true);
    }
    const unrouted = guardProblems(f => f === 'src/sim/game.ts' ? real(f).replace(/resolvedPatch\(/g, 'basePatch(') : real(f));
    expect(unrouted.some(p => p.startsWith('src/sim/game.ts:') && p.includes('resolver'))).toBe(true);
    const gone = guardProblems(f => f === 'tools/q6-audit.ts' ? '' : real(f));
    expect(gone.some(p => p.startsWith('tools/q6-audit.ts:') && p.includes('remove the entry'))).toBe(true);
  });
});
