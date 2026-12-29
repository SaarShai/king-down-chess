/**
 * The mode contract equals the product. The groups:
 * 1. Execution rows: each product path resolves to the same full rules as the contract patch, for a spread of kings
 *    and hands. The play rows (gameConfig('play').rules, saved.ts rulesOf) are the reference: the contract is built
 *    from them, so they are equal by construction. The measured rows are the match, lab2, gauntlet, tournament and
 *    sim run rows, the reader and the match builds (createMatch). A path that needs a DOM is pinned by its source text, and
 *    the pinned text runs here. tools/kings-summary.ts and src/plugin/screens/seat.ts are pinned by text, not executed.
 * 2. Product overrides outside the contract: a preset (2017, 2021) and the classic flag sit on top of a mode patch.
 *    Their rows are information only.
 * 3. The ratchet: a text heuristic with one signature per allowed site (see BYPASS).
 * 4. The proof bar: the measured surfaces inside this tree differ from the contract in 0 resolved keys.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CANON, hasCards, hasPowers } from '../../src/rules/game-config';
import { DEFAULT_RULES, POWERS_BALANCED, POWERS_OCTOBER, kingLabel, setRules, type CardName, type Rules } from '../../src/rules/rules';
import { readingOf } from '../../src/rules/readings';
import { previewRules, rulesFor as playRulesFor } from '../../src/interface/play/new-game';
import { gameRules } from '../../src/balance/lab2/contexts';
import { createMatch, type MatchSetup } from '../../src/match/index';
import { mulberry32 } from '../../src/sim/rng';
import { tournamentSpecOf } from '../../src/sim/tournament';
import {
  CONTRACT_MODES, PROBE_HAND, PROBE_KINGS, canonicalJson, contractDigest, contractRules, contractText, differingKeys, digestOf, modeContract,
  resolveRules, sha256, TREE_CONTRACT_FILE, type ContractMode,
} from './mode-contract';

const root = join(import.meta.dirname, '..', '..');
import {
  INPUTS, PATHS, TOURNAMENT_INPUTS, contractOf, declared, diff, impliedMode, kingText, olderTextRules, play, rowsOf, settle, tournamentRun, type Input,
} from './contract-rows';
import { rulesOf } from '../../src/interface/play/saved';
import { guideRules } from '../field-guide/compile';
import { powersRules } from '../../src/powers-ui';

afterEach(() => setRules());

// Each path is deterministic. Its assertions and the summary inspect the same measured rows.
// Compute lazily so either one also works when selected on its own.
const results = new Map<string, ReturnType<typeof rowsOf>>();
function checkedRows(name: string) {
  const previous = results.get(name);
  if (previous) return previous;
  const rows = rowsOf(name);
  results.set(name, rows);
  return rows;
}

it('compares rule values by canonical JSON, including nested and missing values', () => {
  const values = [undefined, null, false, true, 0, -0, 1, '1', '', NaN, Infinity,
    ['Strike', 'Freeze'], ['Freeze', 'Strike'], { b: 1, a: true }, { a: true, b: 1 }];
  for (const a of values) for (const b of values) {
    const left = { before: a, unchanged: b, after: b }, right = { before: b, unchanged: b, after: a };
    expect(differingKeys(left, right)).toEqual(canonicalJson(a) === canonicalJson(b) ? [] : ['after', 'before']);
  }
  expect(differingKeys({ a: undefined, b: false }, { c: 0 })).toEqual(['b', 'c']);
});

// saved.ts loads page assets (an svg import) that only the test runner resolves, so its reference row joins here.
PATHS['interface/play/saved.ts rulesOf'] = { surface: 'reference', run: i => settle(rulesOf(i.mode, structuredClone(i.kings), structuredClone(i.hands))) };
PATHS['field-guide/compile.ts guideRules'] = {
  surface: 'reference', run: i => settle(guideRules(i.mode, structuredClone(i.kings), structuredClone(i.hands))),
};

// The setup reader shows both kinds of rules without changing the current deal.
PATHS['interface/play/new-game.ts previewRules'] = {
  surface: 'reference',
  run: i => i.mode === 'both'
    ? settle(previewRules({ ...DEFAULT_RULES, kings: structuredClone(i.kings), hands: structuredClone(i.hands) }))
    : null,
};

it('selecting a power or a card for inspection keeps each draft and uses the full readings', () => {
  for (const mode of CONTRACT_MODES) {
    const draft = { ...DEFAULT_RULES, ...rulesOf(mode, PROBE_KINGS, [[...PROBE_HAND], [...PROBE_HAND]]) };
    const before = structuredClone(draft);
    expect(previewRules(draft)).toEqual({ ...before, ...POWERS_BALANCED });
    expect(draft).toEqual(before);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Source pins: an expression of a page that needs a DOM. The test finds it once, names its line and runs its text.

function pinned(file: string, pattern: RegExp): { expr: string; line: number } {
  const text = readFileSync(join(root, file), 'utf8'), all = [...text.matchAll(new RegExp(pattern.source, 'gm'))];
  expect(all.length, `${file}: the pinned expression ${pattern} must match once; a change there needs a new pin`).toBe(1);
  return { expr: all[0][1], line: text.slice(0, all[0].index).split('\n').length };
}
const run = (expr: string, names: string[], values: unknown[]): Partial<Rules> =>
  new Function(...names, `return (${expr});`)(...values) as Partial<Rules>;

describe('the contract equals the product', () => {
  it('holds the product patch of each mode and its digests', () => {
    const c = modeContract();
    expect(c.digest).toBe(contractDigest(c));
    expect(c.digests).toEqual({ defaultRules: digestOf(DEFAULT_RULES), powersBalanced: digestOf(POWERS_BALANCED) });
    expect(c.modes.pieces.base).toEqual({});
    for (const mode of ['powers', 'cards', 'both'] as const) expect(c.modes[mode].base).toEqual({ ...POWERS_BALANCED });
    expect(Object.keys(c.modes.powers.base)).toHaveLength(18);
    for (const mode of CONTRACT_MODES) {
      expect(c.modes[mode].kings.from, mode).toBe(hasPowers(mode) ? 'caller' : 'fixed');
      expect(c.modes[mode].hands.from, mode).toBe(hasCards(mode) ? 'caller' : 'fixed');
      // The patch itself, key for key and in order, equals the product patch.
      const kings = structuredClone(c.probe.kings), hands: Rules['hands'] = [[...c.probe.hand], [...c.probe.hand]];
      expect(JSON.stringify(contractRules(mode, kings, hands))).toBe(JSON.stringify(play.rules(mode, kings, hands)));
      expect(c.modes[mode].probe).toEqual(resolveRules(play.rules(mode, kings, hands)));
    }
    expect(c.lab.declared).toEqual({ archerShots: 'far2', guardNextToKing: true });
  });

  // The copy in this tree (TREE_CONTRACT_FILE): `cli.ts contract` writes it beside the copy in OUT that the outside
  // harnesses read, and `cli.ts contract --check` compares both. A missing file fails here.
  it('the emitted contract file (the copy in this tree) equals a fresh emission', () => {
    const stored = existsSync(TREE_CONTRACT_FILE) ? readFileSync(TREE_CONTRACT_FILE, 'utf8') : '';
    expect(stored.length, `${TREE_CONTRACT_FILE} is missing or empty; run: node_modules/.bin/tsx tools/rules-matrix/cli.ts contract`).toBeGreaterThan(0);
    expect(stored, 'the contract file is stale; run: node_modules/.bin/tsx tools/rules-matrix/cli.ts contract').toBe(contractText());
  });

  for (const name of Object.keys(PATHS)) {
    const label = PATHS[name].surface === 'reference' ? `${name} (reference, equal by construction)` : `${name} (measured)`;
    it(`${label} resolves equal to the contract`, () => {
      const rows = checkedRows(name);
      expect(rows.length, `${name} ran on no input`).toBeGreaterThan(0);
      const bad = rows.filter(r => r.keys.length).slice(0, 3).map(r => ({ mode: r.input.mode, kings: r.input.kings, hands: r.input.hands, keys: r.keys }));
      expect(bad, `${name} differs from gameConfig('play').rules`).toEqual([]);
    }, 60_000);
  }

  // A stored text names only the rules that differ from the older powers, so a text without them is an older match.
  it('reads the text of an older match with the powers it began with', () => {
    let read = 0;
    for (const i of INPUTS) {
      const today = contractOf(i);
      if (today instanceof Error || impliedMode(i.kings, i.hands) !== i.mode) continue;
      const want = settle({ ...today, ...(i.mode === 'pieces' ? {} : POWERS_OCTOBER) });
      expect(diff(olderTextRules(i), want), `${i.mode} ${kingText(i.kings[0])} ${kingText(i.kings[1])}`).toEqual([]);
      read++;
    }
    expect(read).toBeGreaterThan(300);
  }, 60_000);

  it('refuses the same mixes as the product', () => {
    let refused = 0;
    for (const input of INPUTS) {
      const want = settle(play.rules(input.mode, structuredClone(input.kings), structuredClone(input.hands)));
      if (want instanceof Error) refused++;
      expect(contractOf(input) instanceof Error, `${input.mode} ${kingText(input.kings[0])} ${kingText(input.kings[1])}`).toBe(want instanceof Error);
    }
    expect(refused).toBeGreaterThan(0);
  }, 60_000);

  it('the Play new-game deal (interface/play/new-game.ts rulesFor; mostly by construction, it checks the dealt kings and hands) resolves equal', () => {
    for (const mode of CONTRACT_MODES) for (let seed = 1; seed <= 60; seed++) {
      const got = playRulesFor(mode, mulberry32(seed));
      expect(diff(settle(got), settle(contractRules(mode, got.kings!, got.hands!))), `${mode} seed ${seed}`).toEqual([]);
    }
  });

  it('the lab differs from the contract only in the declared lab keys', () => {
    expect(declared).toEqual(Object.keys(CANON.labRules).filter(k => !(k in CANON.baseRules)));
    for (const mode of ['powers', 'cards', 'both'] as const) {
      const kings: Rules['kings'] = hasPowers(mode) ? [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'DeathTouch' }] : [null, null];
      const hands: Rules['hands'] = hasCards(mode) ? [['Freeze', 'Burn', 'Vault', 'SkyLift'], ['Freeze', 'Burn', 'Vault', 'SkyLift']] : [[], []];
      const lab = gameRules([kingText(kings[0]), kingText(kings[1])], hands), want = contractRules(mode, kings, hands);
      // The patch: the lab adds exactly the declared keys and changes no contract key.
      expect(Object.keys(lab).filter(k => !(k in want)).sort(), mode).toEqual([...declared].sort());
      expect(differingKeys(lab as Record<string, unknown>, want as Record<string, unknown>).filter(k => !declared.includes(k)), mode).toEqual([]);
      // The resolved rules: the declared values are also the defaults today, so nothing differs at all.
      expect(diff(settle(lab), settle(want)), mode).toEqual([]);
    }
  });

  describe('the pinned sites that need a page', () => {
    const POWERED: Input[] = INPUTS.filter(i => (i.mode === 'pieces' || i.mode === 'powers') && !i.hands[0].length && !i.hands[1].length && impliedMode(i.kings, i.hands) === i.mode);
    it('src/main.ts:63,65 withPowers and initialRules (old page, a ?kings= link)', () => {
      const withPowers = pinned('src/main.ts', /^const withPowers = \(k: Rules\['kings'\]\): Partial<Rules> => (.+);$/);
      const initial = pinned('src/main.ts', /^const initialRules: Partial<Rules> = (.+);$/);
      const wp = (k: Rules['kings']) => run(withPowers.expr, ['k', 'POWERS_BALANCED'], [k, POWERS_BALANCED]);
      for (const i of POWERED) {
        const got = run(initial.expr, ['initialKings', 'withPowers', 'preset', 'link', 'linkDesign'], [structuredClone(i.kings), wp, undefined, null, null]);
        expect(diff(settle(got), contractOf(i)), `main.ts:${withPowers.line},${initial.line}`).toEqual([]);
      }
      // A link with no ?kings= at all plays pieces.
      expect(diff(settle(run(initial.expr, ['initialKings', 'withPowers', 'preset', 'link', 'linkDesign'], [undefined, wp, undefined, null, null])), contractOf({ mode: 'pieces', kings: [null, null], hands: [[], []] }))).toEqual([]);
    });
    it('src/screen/play.ts:710,713 rematch and new game (old page)', () => {
      const rematch = pinned('src/screen/play.ts', /^\s*if \(rematch\) candidate = new Game\(undefined, (.+)\);$/);
      const fresh = pinned('src/screen/play.ts', /^\s*candidate = new Game\(undefined, (\{ \.\.\.withPowers\(k\), \.\.\.preset, kings: k \})\);$/);
      const withPowers = (k: Rules['kings']): Partial<Rules> => (k[0] || k[1] ? POWERS_BALANCED : {});
      for (const i of POWERED) {
        const got = run(fresh.expr, ['withPowers', 'preset', 'k'], [withPowers, undefined, structuredClone(i.kings)]);
        expect(diff(settle(got), contractOf(i)), `screen/play.ts:${fresh.line}`).toEqual([]);
      }
      // A rematch copies the rules of a product game of any mode.
      for (const i of INPUTS.filter((_, n) => n % 7 === 0)) {
        const last = contractOf(i);
        if (last instanceof Error) continue;
        const got = run(rematch.expr, ['game', 'POWERS_BALANCED', 'readingOf'], [{ rules: last }, POWERS_BALANCED, readingOf]);
        expect(diff(settle(got), last), `screen/play.ts:${rematch.line}`).toEqual([]);
      }
    });
    it('src/new-game.ts:204 dialog preview (old page)', () => {
      const preview = pinned('src/new-game.ts', /^\s*const context = new GameRules\((\{ \.\.\.\(powersOn\(draft\) \? POWERS_BALANCED : \{\}\), \.\.\.preset\(\), kings: kingsOf\(draft\) \})\);$/);
      for (const i of POWERED) {
        const got = run(preview.expr, ['powersOn', 'draft', 'POWERS_BALANCED', 'preset', 'kingsOf'],
          [() => i.mode === 'powers', null, POWERS_BALANCED, () => undefined, () => structuredClone(i.kings)]);
        expect(diff(settle(got), contractOf(i)), `new-game.ts:${preview.line}`).toEqual([]);
      }
    });
    // worker.ts:63, launch.ts:27 and saved.ts:40 today: each must hold its text once (pinned() checks it). These are
    // text-presence pins; the match build test below executes the worker's final rules.
    it('the worker and launch paths call the composition that this test runs (text pins)', () => {
      pinned('src/match/worker.ts', /(setRules\(structuredClone\(\{ \.\.\.MATCH\.baseRules\(kings, s\.hand, s\.preset, \{ classic: s\.classic \}\), \.\.\.matchPromotions\(start, s\.promotion \?\? 'standard'\) \}\)\))/);
      pinned('src/plugin/screens/setup.ts', /^export const kingRules = (powersRules\(\));$/);
      expect(powersRules()).toEqual({ ...DEFAULT_RULES, ...POWERS_BALANCED });
      pinned('src/online/launch.ts', /(gameConfig\('match'\)\.baseRules\(kings, setup\.hand, setup\.preset, \{ classic: setup\.classic, defaults: true \}\))/);
      pinned('src/interface/play/saved.ts', /^export const rulesOf = .+ => (PLAY_CONFIG\.rules\(type, kings, hands\));$/);
    });
    // Printed-readings sites, allowlisted in BYPASS: kings-summary.ts runs a study on import, and seat.ts builds a
    // preview board inside a page render. Neither can run here, so each is pinned by its text and not executed.
    it('tools/kings-summary.ts:73 and src/plugin/screens/seat.ts:116 are pinned by text, not executed', () => {
      pinned('tools/kings-summary.ts', /^\s*setRules\((rule \? \{ kings: parseKings\(rule\) \} : \{\})\);$/);
      pinned('src/plugin/screens/seat.ts', /const context = (new GameRules\(\{ kings \}\));/);
    });
  });

  // The match worker by execution: createMatch runs src/match/worker.ts in a worker thread, and its snapshot holds the
  // rules the worker plays (piles aside). One build per mode, with the probe kings and the probe hand.
  const kingsText = (k: Rules['kings']) => `${kingLabel(k[0])},${kingLabel(k[1])}`;
  const matchSetup = (mode: ContractMode): MatchSetup => ({
    ...(hasPowers(mode) ? { kings: kingsText(PROBE_KINGS) } : {}), ...(hasCards(mode) ? { hand: [...PROBE_HAND] } : {}),
  });
  const withoutPiles = (r: Record<string, unknown>) => { const { piles: _p, ...rest } = r; return rest; };
  async function matchKeys(setup: MatchSetup, mode: ContractMode): Promise<string[]> {
    const match = await createMatch(setup);
    try {
      const got = (await match.snapshot()).rules as unknown as Record<string, unknown>;
      // A slot that the mode fixes ignores the caller's value, so the probe kings and hand serve every mode.
      const want = resolveRules(contractRules(mode, structuredClone(PROBE_KINGS), [[...PROBE_HAND], [...PROBE_HAND]])) as unknown as Record<string, unknown>;
      // The worker receives the negotiated rule. An absent declaration always keeps the four choices.
      if (setup.promotion === 'lineup' && (!setup.preset || setup.preset === 'current')) want.promotionSet = 'lineup:RNBQKBNR:RNBQKBNR';
      return differingKeys(withoutPiles(got), withoutPiles(want));
    } finally { await match.close(); }
  }
  it('a match built by createMatch (the worker) plays the contract rules of each mode (measured)', async () => {
    const keys = await Promise.all(CONTRACT_MODES.map(async mode => [mode, await matchKeys(matchSetup(mode), mode)] as const));
    expect(Object.fromEntries(keys), 'the worker rules differ from the contract').toEqual({ pieces: [], powers: [], cards: [], both: [] });
  }, 30_000);
  it('presets and the classic flag are product overrides outside the contract (information only)', async () => {
    const rows: [string, MatchSetup, ContractMode][] = [
      ['powers, preset 2017', { ...matchSetup('powers'), preset: '2017' }, 'powers'], ['powers, preset 2021', { ...matchSetup('powers'), preset: '2021' }, 'powers'],
      ['powers, classic', { ...matchSetup('powers'), classic: true }, 'powers'], ['pieces, classic', { classic: true }, 'pieces'],
    ];
    const keys = await Promise.all(rows.map(async ([name, setup, mode]) => `${name}: ${(await matchKeys(setup, mode)).join(', ') || 'none'}`));
    console.log(`mode contract, product overrides outside the contract (information):\n  ${keys.join('\n  ')}`);
    expect(keys).toHaveLength(rows.length);
  }, 30_000);

  // The command line paths with no lab flag, through the functions that the command lines call (tournamentSpecOf,
  // loadSpec) and the resolver that playGame calls. The PATHS rows hold 0 keys; this test names each mode row and holds
  // the negative control: --ruleBase defaults still plays the 17 printed readings.
  it('tournament.ts with no --rule flag plays the product rules in every mode row; --ruleBase defaults does not', () => {
    const inputs: Input[] = [{ mode: 'pieces', kings: [null, null], hands: [[], []] }, ...TOURNAMENT_INPUTS];
    const keysOf = (flags: string[]) => {
      const out: Record<string, Set<string>> = { pieces: new Set(), powers: new Set(), cards: new Set(), both: new Set() };
      for (const i of inputs) for (const k of diff(settle(tournamentRun(i, flags)!), contractOf(i))) out[i.mode].add(k);
      return Object.fromEntries(Object.entries(out).map(([m, k]) => [m, k.size]));
    };
    expect(keysOf([]), 'tournament.ts run with no --rule flag').toEqual({ pieces: 0, powers: 0, cards: 0, both: 0 });
    expect(keysOf(['--ruleBase', 'defaults']), 'the negative control').toEqual({ pieces: 0, powers: 17, cards: 17, both: 17 });
  });
  it('tournamentSpecOf writes ruleBase product by default and leaves it out for --ruleBase defaults (old rounds resume)', () => {
    expect(tournamentSpecOf(['run', '--powers', 'Freeze,none']).ruleBase).toBe('product');
    const legacy = tournamentSpecOf(['run', '--powers', 'Freeze,none', '--ruleBase', 'defaults']);
    expect('ruleBase' in legacy).toBe(false);
    expect(() => tournamentSpecOf(['run', '--powers', 'Freeze,none', '--ruleBase', 'Product'])).toThrow(/ruleBase/);
  });
  it('run.ts with only king or hand flags plays the product rules in every mode row (measured rows)', () => {
    const rows = checkedRows('sim/run.ts loadSpec --rule kingWhite/kingBlack/hands + playGame');
    const modes = new Set(rows.map(r => r.input.mode));
    expect([...modes].sort()).toEqual(['both', 'cards', 'pieces', 'powers']);
    expect(rows.filter(r => r.keys.length)).toEqual([]);
  });

  // The mvp-fuzz rule patch (src/rules/mvp-fuzz.test.ts) moved from a literal to gameConfig('play').rules. This guard
  // checks one set-up per mode against the old literal, key order included.
  it('gameConfig(\'play\').rules equals the old mvp-fuzz literal patch for one set-up per mode', () => {
    const oldLiteral = (mode: 'pieces' | 'powers' | 'both', kings: Rules['kings'], cards: boolean, hand: CardName[]): Partial<Rules> =>
      mode === 'pieces' ? { kings: [null, null], hands: [[], []] } : { ...POWERS_BALANCED, kings, hands: cards ? [hand, [...hand]] : [[], []] };
    const hand: CardName[] = ['Control', 'Firewall', 'Burn', 'Strike'];
    const setups: ['pieces' | 'powers' | 'both', Rules['kings'], boolean][] = [
      ['pieces', [null, null], false],
      ['powers', [{ king: 'Flame', power: 'Haste' }, { king: 'Frost', power: 'Freeze' }], false],
      ['both', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }], true],
    ];
    for (const [mode, kings, cards] of setups) {
      expect(JSON.stringify(play.rules(mode, structuredClone(kings), cards ? [[...hand], [...hand]] : [[], []])), mode)
        .toBe(JSON.stringify(oldLiteral(mode, structuredClone(kings), cards, [...hand])));
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The ratchet.

/**
 * What the ratchet sees: a text heuristic over src/ and tools/ (comments left out) that flags three shapes of a mode
 * builder that bypasses game-config.ts: a direct spread of POWERS_BALANCED, a rule patch literal with a kings or
 * hands key written inside setRules(...), new Game(...) or new GameRules(...), and a spread of DEFAULT_RULES in an
 * object with a kings or hands key. Each allowed site is pinned by its signature: the kind and the text of its line
 * (whitespace collapsed), hashed. A new site, a changed site (a swap of ...POWERS_BALANCED for ...DEFAULT_RULES) and
 * a gone site all fail, each with its file and line.
 * What it does not see: a patch built in a variable or a helper and passed later, an aliased import (POWERS_BALANCED
 * as PB), a quoted or bracket key, a wrapper such as withRules, a spec.rules field, and anything under runs/. The real
 * guards are the execution rows of this file (PATHS and the match builds) and, for the harnesses outside this tree,
 * the contract digest checks and harness-drift.ts.
 */
const BYPASS: readonly { file: string; sites: readonly string[]; reason: string }[] = [
  { file: 'src/balance/design.ts', sites: ['pb:7b7c8e05dd29', 'pb:d51c9f9de40e'], reason: 'design records and PRESET_VERSIONS.balancedPowers; no game is built' },
  { file: 'src/interface/people/controller.ts', sites: ['lit:69d0e465f8e8'], reason: 'setupGame: the set-up preview board of a people game (one seat king, printed readings); the live rules come from the server; modes.md does not list it' },
  { file: 'src/interface/play/learning-diagrams.ts', sites: ['pb:afab3409d137', 'lit:85eccdd6c7bd'], reason: 'a lesson diagram: product shape over the context rules' },
  { file: 'src/interface/play/say.ts', sites: ['lit:8a528e13d926'], reason: 'a copy of the live rules without one power, to name the reason why a move is legal; no game is built' },
  { file: 'src/interface/play/power-refusal.ts', sites: ['lit:0dc9172dfeef'], reason: 'a copy of the live rules without one power, to name the reason why a square refuses; no game is built' },
  { file: 'src/new-game.ts', sites: ['lit:dd323d41ae65'], reason: 'old dialog preview (:204); the contract test pins and runs it' },
  { file: 'src/plugin/screens/seat.ts', sites: ['lit:27b11a8f7aa2'], reason: 'the seat preview board (:116): one king, printed readings; not the live game (modes.md section 2)' },
  { file: 'src/powers-ui.ts', sites: ['pb:5b793aa9f140'], reason: 'powersRules for text only' },
  { file: 'src/puzzles/index.ts', sites: ['pb:3069bd97a9d9'], reason: 'per-puzzle data with base balanced' },
  { file: 'src/puzzles/trial/boards.ts', sites: ['lit:3670d84f48fb'], reason: 'the nine private playtest trials use the launch reading with two-square Death Touch. The three Guard trials also allow reserve placement. See trial.test.ts.' },
  { file: 'src/render/effects/card-action.ts', sites: ['lit:64c2ab1eedea'], reason: 'a copy of a live context with no kings, to draw the plain moves; no mode is built' },
  { file: 'src/rules/game-config.ts', sites: ['pb:a134a4ab03d7', 'pb:a13bc02829b4'], reason: 'the source itself: LAB_RULES and rules()' },
  { file: 'src/rules/transcript.ts', sites: ['lit:7080d7ecbc53', 'dr:7b159d0215ab'], reason: 'baseOf: the older powers, which a stored text leaves out. The reader (rulesFrom) builds on it and the contract test runs the reader; the writer (setOf) uses it only to pick the extras and checks each set through rulesFrom; transcript.golden.test.ts pins the writer' },
  { file: 'src/screen/play.ts', sites: ['pb:35dc52ac621d', 'lit:4d47e462eb4e'], reason: 'old page rematch (:710) and new game (:713); the contract test pins and runs both' },
  { file: 'src/sim/feel-timing-roots.ts', sites: ['pb:6d46aabc76bd'], reason: 'timing roots; cards roots equal the product, pieces-shaped roots carry the 17 keys (modes.md section 3)' },
  { file: 'src/sim/powers-net.ts', sites: ['pb:47aa8f69f070'], reason: 'rulesFor of the powers net study: pieces and powers equal the product' },
  { file: 'src/workshop/powers.ts', sites: ['pb:00be4ea32697'], reason: 'a workshop power game: product shape' },
  { file: 'tools/bot-feel-lab.ts', sites: ['pb:0d8ea6b59dc8', 'pb:edd5f3e1f72c', 'pb:22d3df21e085', 'lit:eef3187d081d', 'lit:d7a4c8dd9c7d', 'lit:e898a7f8f6b5'], reason: 'cards games of the feel lab: product shape for cards' },
  { file: 'tools/kings-summary.ts', sites: ['lit:3443e1f26eee'], reason: 'a study of printed readings with kings (:73, modes.md section 3); not a benchmark' },
  { file: 'tools/lib/card-detail-check.mjs', sites: ['lit:bde28eeeae6b'], reason: 'a browser check fixture for card detail text under printed readings' },
  { file: 'tools/nnue-v2-export.ts', sites: ['pb:0f88e7285128', 'pb:f5d9ad3bc424', 'pb:dc9521033fb1'], reason: 'net export sample positions: product shape for powers and cards' },
  { file: 'tools/piece-activity.ts', sites: ['lit:7d475166193c'], reason: 'a colour swap of an existing context; no mode is built' },
  { file: 'tools/verify-motion-concepts.mjs', sites: ['lit:0da6ac11c7b4'], reason: 'a copy of baseRules for a browser check' },
  { file: 'tools/verify-next-skylift.mjs', sites: ['pb:796ec96d53c5'], reason: 'a Sky Lift browser fixture: product shape for cards' },
  { file: 'tools/verify-owner-playtest-r2.mjs', sites: ['lit:0afb3b92b065'], reason: 'a browser check template with seat kings under printed readings; it reads only FEN and legal moves; modes.md does not list it' },
  { file: 'tools/verify-search-worker.mjs', sites: ['dr:3fb95f100008', 'dr:02e79d35798d'], reason: 'search worker fixtures that test a capturing Haste and a free Freeze on purpose (modes.md section 3)' },
];
/** Folders the scan skips, with the reason. */
const SKIP_DIRS: Record<string, string> = {
  'tools/rules-matrix': 'the rules matrix builds scenario patches on purpose: each starts from the contract patch of its mode and may add lab keys (SPEC decision 2)',
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (!['node_modules', 'dist', '.git'].includes(entry.name) && !(path in SKIP_DIRS)) out.push(...sourceFiles(path)); }
    else if (/\.(ts|mjs)$/.test(entry.name) && !/\.test\.(ts|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}
const closing = (s: string, at: number, open: string, shut: string): number => {
  let depth = 0;
  for (let i = at; i < s.length; i++) if (s[i] === open) depth++; else if (s[i] === shut && --depth === 0) return i;
  return s.length;
};
function enclosingObject(s: string, at: number): string | null {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    if (s[i] === '}') depth++;
    else if (s[i] === '{') { if (depth === 0) return s.slice(i, closing(s, i, '{', '}') + 1); depth--; }
  }
  return null;
}
const SLOT_KEY = /(?:^|[{,\s])(?:kings|hands)\s*(?::|,|\})/;
const KIND_TAG: Readonly<Record<string, string>> = {
  'spread of POWERS_BALANCED': 'pb', 'patch literal with kings or hands': 'lit', 'spread of DEFAULT_RULES with kings or hands': 'dr',
};
export interface BypassSite { kind: string; line: number; text: string; sig: string }
/** The bypass sites of one source text, with their lines, line texts and signatures; comments do not count. */
export function bypassSites(text: string): BypassSite[] {
  const s = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')), hits: BypassSite[] = [];
  const lines = s.split('\n');
  const hit = (kind: string, i: number) => {
    const line = s.slice(0, i).split('\n').length, lineText = lines[line - 1].replace(/\s+/g, ' ').trim();
    hits.push({ kind, line, text: lineText, sig: `${KIND_TAG[kind]}:${sha256(`${kind}\n${lineText}`).slice(0, 12)}` });
  };
  for (const m of s.matchAll(/\.\.\.\s*(?:[\w$]+\.)?POWERS_BALANCED\b/g)) hit('spread of POWERS_BALANCED', m.index);
  for (const m of s.matchAll(/\b(?:setRules|new\s+Game|new\s+GameRules)\s*\(/g)) {
    const open = m.index + m[0].length - 1, args = s.slice(open, closing(s, open, '(', ')') + 1);
    if (args.includes('{') && SLOT_KEY.test(args)) hit('patch literal with kings or hands', m.index);
  }
  for (const m of s.matchAll(/\.\.\.\s*(?:[\w$]+\.)?DEFAULT_RULES\b/g)) {
    const object = enclosingObject(s, m.index);
    if (object && SLOT_KEY.test(object)) hit('spread of DEFAULT_RULES with kings or hands', m.index);
  }
  return hits;
}

/** The ratchet's problems for the sites found per file, against the allowed signatures (a multiset per file). */
function ratchetProblems(found: ReadonlyMap<string, readonly BypassSite[]>, table: typeof BYPASS = BYPASS): string[] {
  const problems: string[] = [];
  const allowed = new Map(table.map(b => [b.file, b.sites]));
  const short = (t: string) => (t.length > 120 ? `${t.slice(0, 117)}...` : t);
  for (const file of new Set([...found.keys(), ...allowed.keys()])) {
    const left = [...(allowed.get(file) ?? [])];
    for (const site of found.get(file) ?? []) {
      const k = left.indexOf(site.sig);
      if (k >= 0) { left.splice(k, 1); continue; }
      problems.push(`${file}:${site.line}: a mode builder that is not allowed (${site.kind}, signature ${site.sig}): ${short(site.text)}. ` +
        'Build the rules of a game mode with gameConfig(surface).rules(mode, kings, hands) of src/rules/game-config.ts. A fixture that must differ needs its signature in BYPASS with a reason.');
    }
    for (const sig of left) problems.push(`${file}: the allowed site ${sig} is gone. If its code moved or changed, show by execution (a PATHS row) that the new code resolves to the contract, then remove ${sig} from BYPASS.`);
  }
  return problems;
}

function foundSites(read: (file: string) => string = file => readFileSync(join(root, file), 'utf8')): Map<string, BypassSite[]> {
  const found = new Map<string, BypassSite[]>();
  for (const file of [...sourceFiles('src'), ...sourceFiles('tools')]) {
    const sites = bypassSites(read(file));
    if (sites.length) found.set(file, sites);
  }
  return found;
}

describe('the mode builder ratchet', () => {
  it('finds each kind of bypass', () => {
    expect(bypassSites('const r = { ...POWERS_BALANCED, kings };').map(h => h.kind)).toEqual(['spread of POWERS_BALANCED']);
    expect(bypassSites('setRules({ hands: [h, [...h]] });')).toHaveLength(1);
    expect(bypassSites('new GameRules({ kings })')).toHaveLength(1);
    expect(bypassSites("x = { ...DEFAULT_RULES, kings: parseKings('a') }")).toHaveLength(1);
    expect(bypassSites('setRules(gameConfig(\'play\').rules(mode, kings, hands)); // { ...POWERS_BALANCED, hands }')).toHaveLength(0);
    // Whitespace does not change a signature; the text does.
    expect(bypassSites('const r = {  ...POWERS_BALANCED,   kings };')[0].sig).toBe(bypassSites('const r = { ...POWERS_BALANCED, kings };')[0].sig);
    expect(bypassSites('const r = { ...POWERS_BALANCED, hands };')[0].sig).not.toBe(bypassSites('const r = { ...POWERS_BALANCED, kings };')[0].sig);
  });

  it('no new mode builder bypasses game-config.ts', () => {
    expect(ratchetProblems(foundSites())).toEqual([]);
    for (const b of BYPASS) expect(b.reason.length, b.file).toBeGreaterThan(10);
  });

  it('a swap inside a listed file goes red (in memory: ...POWERS_BALANCED for ...DEFAULT_RULES in tools/bot-feel-lab.ts)', () => {
    const file = 'tools/bot-feel-lab.ts', real = readFileSync(join(root, file), 'utf8');
    const swapped = real.replace('...POWERS_BALANCED', '...DEFAULT_RULES');
    expect(swapped).not.toBe(real);
    const problems = ratchetProblems(foundSites(f => (f === file ? swapped : readFileSync(join(root, f), 'utf8'))));
    expect(problems.some(p => p.startsWith(`${file}:`) && p.includes('spread of DEFAULT_RULES'))).toBe(true);
    expect(problems.some(p => p.includes('is gone'))).toBe(true);
    expect(problems.join('\n')).not.toMatch(/lower the count/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The proof bar.

describe('proof bar', () => {
  // The measured surfaces count apart from the reference rows: the play rows are the source of the contract, so
  // their 0 is true by construction. Play drift is caught by the contract file check and the base test above.
  it('divergence count of the measured benchmark surfaces against the contract is 0 (the reference rows apart)', () => {
    const surfaces: Record<string, Set<string>> = { match: new Set(), lab2: new Set(), gauntlet: new Set(), tournament: new Set(), run: new Set() };
    const reference = new Set<string>();
    const rows = { measured: 0, reference: 0 };
    for (const [name, path] of Object.entries(PATHS)) {
      if (path.surface !== 'reference' && !(path.surface in surfaces)) continue;
      for (const row of checkedRows(name)) {
        rows[path.surface === 'reference' ? 'reference' : 'measured']++;
        for (const k of row.keys) (path.surface === 'reference' ? reference : surfaces[path.surface]).add(`${row.input.mode}:${k}`);
      }
    }
    console.log(`mode contract proof bar: ${rows.measured} measured rows, ${rows.reference} reference rows (equal by construction)`);
    const counts = Object.fromEntries(Object.entries(surfaces).map(([s, keys]) => [s, keys.size]));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect({ counts, total, keys: Object.fromEntries(Object.entries(surfaces).map(([s, k]) => [s, [...k]])) }).toEqual({
      counts: { match: 0, lab2: 0, gauntlet: 0, tournament: 0, run: 0 }, total: 0, keys: { match: [], lab2: [], gauntlet: [], tournament: [], run: [] },
    });
    expect(rows.measured).toBeGreaterThan(0);
    expect([...reference], 'the reference rows').toEqual([]);
  }, 60_000);
});
