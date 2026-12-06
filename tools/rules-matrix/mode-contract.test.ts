/**
 * The mode contract equals the product. Three groups:
 * 1. Each product path resolves to the same full rules as the contract patch, for a spread of kings and hands.
 *    A path that needs a DOM or a worker thread is pinned by its source text, and the pinned text runs here.
 * 2. A ratchet: a new mode builder that bypasses game-config.ts fails, with its file and count.
 * 3. The proof bar: the benchmark surfaces inside this tree differ from the contract in 0 resolved keys.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CANON, gameConfig, hasCards, hasPowers, modeOf } from '../../src/rules/game-config';
import { DEFAULT_RULES, KINGS, POWERS_BALANCED, setRules, type CardName, type KingChoice, type KingName, type Rules } from '../../src/rules/rules';
import { FAIR_BAND, RELEASED_DEAL } from '../../src/rules/registry';
import { parseTranscript, replayTranscript } from '../../src/rules/transcript';
import { rulesOf } from '../../src/interface/play/saved';
import { rulesFor as playRulesFor } from '../../src/interface/play/new-game';
import { gameRules, gameSpec } from '../../src/balance/lab2/contexts';
import type { LabJob } from '../../src/balance/lab2/types';
import { battleRules } from '../../src/gauntlet/encounters';
import type { BattleSpec } from '../../src/gauntlet/types';
import { mulberry32 } from '../../src/sim/rng';
import {
  CONTRACT_MODES, DEFAULT_CONTRACT_FILE, contractDigest, contractRules, contractText, differingKeys, digestOf, modeContract, resolveRules,
  type ContractMode,
} from './mode-contract';

const root = join(import.meta.dirname, '..', '..');
const play = gameConfig('play'), match = gameConfig('match');
const declared = Object.keys(modeContract().lab.declared);

afterEach(() => setRules());

// ---------------------------------------------------------------------------------------------------------------
// The spread of inputs.

const ALL_KINGS: KingChoice[] = (Object.keys(KINGS) as KingName[]).flatMap(king => KINGS[king].map(power => ({ king, power })));
const KING_PAIRS: Rules['kings'][] = [
  [null, null],
  ...ALL_KINGS.flatMap(w => ALL_KINGS.map(b => [w, b] as Rules['kings'])),
  ...ALL_KINGS.flatMap(k => [[k, null], [null, k]] as Rules['kings'][]),
];
const windows = (cards: readonly CardName[], step: number): CardName[][] => {
  const out: CardName[][] = [];
  for (let i = 0; i + 4 <= cards.length; i += step) out.push(cards.slice(i, i + 4));
  return out;
};
const HANDS: Rules['hands'][] = [
  [[], []],
  ...windows(FAIR_BAND, 1).map(h => [h, [...h]] as Rules['hands']),
  ...windows(RELEASED_DEAL, 4).map(h => [h, [...h]] as Rules['hands']),
  [['Freeze', 'Strike', 'Flight', 'Sacrifice'], ['Burn', 'Control']],
];
interface Input { mode: ContractMode; kings: Rules['kings']; hands: Rules['hands'] }
const INPUTS: Input[] = CONTRACT_MODES.flatMap(mode => KING_PAIRS.flatMap(kings => HANDS.map(hands => ({ mode, kings, hands }))));

/** The full rules of a patch, or the refusal of `setRules`. */
const settle = (patch: Partial<Rules>): Rules | Error => { try { return resolveRules(patch); } catch (e) { return e as Error; } };
const contractOf = (i: Input) => settle(contractRules(i.mode, structuredClone(i.kings), structuredClone(i.hands)));
/** The mode that the content implies: a path that infers its mode from the kings and the hands only reads this mode. */
const impliedMode = (kings: Rules['kings'], hands: Rules['hands']): ContractMode => modeOf(kings.some(Boolean), hands.some(h => h.length > 0));
const same = (a: readonly CardName[], b: readonly CardName[]) => a.length === b.length && a.every((c, i) => c === b[i]);
const kingText = (k: KingChoice | null) => k ? `${k.king}:${k.power}` : 'none';

/** The keys where `got` differs from the contract of the same input; an Error stands for a refusal. */
function diff(got: Rules | Error, want: Rules | Error, allowed: readonly string[] = []): string[] {
  if (got instanceof Error || want instanceof Error) return got instanceof Error === want instanceof Error ? [] : ['<refusal>'];
  return differingKeys(got as unknown as Record<string, unknown>, want as unknown as Record<string, unknown>).filter(k => !allowed.includes(k));
}

// ---------------------------------------------------------------------------------------------------------------
// The product paths that run in place. Each gives the full rules of one input, or null where it does not apply.

type Path = (i: Input) => Rules | Error | null;
// The lab and the gauntlet have no mode argument: the kings and the hands are the mode, so they run where the content
// implies the mode asked for, as the worker, launch and reader paths do.
const PATHS: Record<string, { surface: 'play' | 'match' | 'lab2' | 'gauntlet' | 'reader'; run: Path; allowed?: readonly string[] }> = {
  "gameConfig('play').rules": { surface: 'play', run: i => settle(play.rules(i.mode, structuredClone(i.kings), structuredClone(i.hands))) },
  "gameConfig('match').rules": { surface: 'match', run: i => settle(match.rules(i.mode, structuredClone(i.kings), structuredClone(i.hands))) },
  'interface/play/saved.ts rulesOf': { surface: 'play', run: i => settle(rulesOf(i.mode, structuredClone(i.kings), structuredClone(i.hands))) },
  // worker.ts:63: the kings of a setup string (undefined with no kings) and one shared hand.
  'match/worker.ts:63 MATCH.baseRules': {
    surface: 'match', run: i => impliedMode(i.kings, i.hands) !== i.mode || !same(i.hands[0], i.hands[1]) ? null
      : settle(match.baseRules(i.kings.some(Boolean) ? structuredClone(i.kings) : undefined, i.hands[0].length ? [...i.hands[0]] : undefined, undefined, { classic: undefined })),
  },
  // online/launch.ts:27: the kings of `parseKings(setup.kings ?? 'none,none')`, over the defaults.
  'online/launch.ts:27 baseRules with defaults': {
    surface: 'match', run: i => impliedMode(i.kings, i.hands) !== i.mode || !same(i.hands[0], i.hands[1]) ? null
      : settle(match.baseRules(structuredClone(i.kings), i.hands[0].length ? [...i.hands[0]] : undefined, undefined, { classic: undefined, defaults: true })),
  },
  'rules/transcript.ts reader': {
    surface: 'reader', run: i => {
      if (impliedMode(i.kings, i.hands) !== i.mode) return null;
      const tags = [['Format', 'KDGN 1'], ['Mode', i.mode], ['WhiteKing', kingText(i.kings[0])], ['BlackKing', kingText(i.kings[1])],
        ...(hasCards(i.mode) ? [['WhiteHand', i.hands[0].join(' ')], ['BlackHand', i.hands[1].join(' ')]] : []),
        ['StartFEN', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1'], ['Result', '*']];
      const text = `${tags.map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n*\n`;
      try { return structuredClone({ ...replayTranscript(parseTranscript(text)).rules }) as Rules; } catch (e) { return e as Error; }
    },
  },
  'balance/lab2/contexts.ts gameRules': {
    surface: 'lab2', allowed: declared,
    run: i => i.mode === 'pieces' || impliedMode(i.kings, i.hands) !== i.mode ? null : settle(gameRules([kingText(i.kings[0]), kingText(i.kings[1])], i.hands)),
  },
  'balance/lab2 runners (gameSpec spec.rules)': {
    surface: 'lab2', allowed: declared,
    run: i => {
      if (i.mode === 'pieces' || impliedMode(i.kings, i.hands) !== i.mode) return null;
      const job = {
        mode: 'cards4', arm: 'contract', gameId: 0, pairId: 0, pair: 0, subjectWhite: true, white: 'a', black: 'b', seed: 1, backRank: 'RNBQKBNR',
        kings: [kingText(i.kings[0]), kingText(i.kings[1])], hands: [[...i.hands[0]], [...i.hands[1]]], holds: [null, null],
        evaluators: ['linear', 'linear'], search: {}, maxPlies: 10, openingRandomPlies: 0, multiPv: false, endProfile: 'natural',
      } as unknown as LabJob;
      return settle(gameSpec(job).spec.rules as Partial<Rules>);
    },
  },
  // The gauntlet always gives the player (White) a king; its battles play powers or both.
  'gauntlet/encounters.ts battleRules': {
    surface: 'gauntlet', run: i => {
      if (!hasPowers(i.mode) || !i.kings[0] || impliedMode(i.kings, i.hands) !== i.mode) return null;
      const battle = { bossKing: i.kings[1], bossHand: i.hands[1] } as unknown as BattleSpec;
      return settle(battleRules({ playerKing: i.kings[0], playerHand: [...i.hands[0]] }, battle));
    },
  },
};

/** Every row of one path: the input and the differing keys. */
function rowsOf(name: string): { input: Input; keys: string[] }[] {
  const path = PATHS[name], rows: { input: Input; keys: string[] }[] = [];
  for (const input of INPUTS) {
    const got = path.run(input);
    if (got === null) continue;
    // The runner and lab paths refuse nothing the product admits; a refused input of a mode-inferring path is skipped.
    const want = contractOf(input);
    if (got instanceof Error && want instanceof Error) continue;
    rows.push({ input, keys: diff(got, want, path.allowed) });
  }
  return rows;
}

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
    expect(Object.keys(c.modes.powers.base)).toHaveLength(17);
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

  it('the emitted contract file equals a fresh emission', () => {
    let stored = '';
    try { stored = readFileSync(DEFAULT_CONTRACT_FILE, 'utf8'); } catch { /* the file lives outside this tree; a fresh checkout may lack it */ }
    if (stored) expect(stored, 'run: node_modules/.bin/tsx tools/rules-matrix/mode-contract.ts').toBe(contractText());
  });

  for (const name of Object.keys(PATHS)) {
    it(`${name} resolves equal to the contract`, () => {
      const rows = rowsOf(name);
      expect(rows.length, `${name} ran on no input`).toBeGreaterThan(0);
      const bad = rows.filter(r => r.keys.length).slice(0, 3).map(r => ({ mode: r.input.mode, kings: r.input.kings, hands: r.input.hands, keys: r.keys }));
      expect(bad, `${name} differs from gameConfig('play').rules`).toEqual([]);
    }, 60_000);
  }

  it('refuses the same mixes as the product', () => {
    let refused = 0;
    for (const input of INPUTS) {
      const want = settle(play.rules(input.mode, structuredClone(input.kings), structuredClone(input.hands)));
      if (want instanceof Error) refused++;
      expect(contractOf(input) instanceof Error, `${input.mode} ${kingText(input.kings[0])} ${kingText(input.kings[1])}`).toBe(want instanceof Error);
    }
    expect(refused).toBeGreaterThan(0);
  }, 60_000);

  it('the Play new-game deal (interface/play/new-game.ts rulesFor) resolves equal for its dealt kings and hands', () => {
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
        const got = run(rematch.expr, ['game', 'POWERS_BALANCED'], [{ rules: last }, POWERS_BALANCED]);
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
    // worker.ts:63, launch.ts:27 and saved.ts:40 today: each must hold its text once (pinned() checks it).
    it('the worker and launch paths call the composition that this test runs', () => {
      pinned('src/match/worker.ts', /(setRules\(structuredClone\(MATCH\.baseRules\(kings, s\.hand, s\.preset, \{ classic: s\.classic \}\)\)\))/);
      pinned('src/online/launch.ts', /(gameConfig\('match'\)\.baseRules\(kings, setup\.hand, setup\.preset, \{ classic: setup\.classic, defaults: true \}\))/);
      pinned('src/interface/play/saved.ts', /^export const rulesOf = .+ => (PLAY_CONFIG\.rules\(type, kings, hands\));$/);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The ratchet.

/**
 * Mode builders that bypass game-config.ts today, per file: a spread of POWERS_BALANCED, a rule patch literal with
 * kings or hands passed to setRules, new Game or new GameRules, and a spread of DEFAULT_RULES beside kings or hands.
 * Each count may go down (then lower it here); it never goes up, and a new file starts at 0.
 */
const BYPASS: readonly { file: string; count: number; reason: string }[] = [
  { file: 'src/balance/design.ts', count: 2, reason: 'design records and PRESET_VERSIONS.balancedPowers; no game is built' },
  { file: 'src/gauntlet/encounters.ts', count: 1, reason: 'battleRules: product shape, the player always has a king; the contract test runs it' },
  { file: 'src/interface/people/controller.ts', count: 1, reason: 'setupGame: the set-up preview board of a people game (one seat king, printed readings); the live rules come from the server; modes.md does not list it' },
  { file: 'src/interface/play/learning-diagrams.ts', count: 2, reason: 'a lesson diagram: product shape over the context rules' },
  { file: 'src/interface/play/setup-table.ts', count: 2, reason: 'the text of a power or a card: overlays the 17 readings on the draft rules' },
  { file: 'src/new-game.ts', count: 1, reason: 'old dialog preview (:204); the contract test pins and runs it' },
  { file: 'src/plugin/screens/seat.ts', count: 1, reason: 'the seat preview board (:116): one king, printed readings; not the live game (modes.md section 2)' },
  { file: 'src/plugin/screens/setup.ts', count: 1, reason: 'kingRules for text only' },
  { file: 'src/powers-ui.ts', count: 1, reason: 'powersRules for text only' },
  { file: 'src/puzzles/index.ts', count: 1, reason: 'per-puzzle data with base balanced' },
  { file: 'src/render/effects/special-overlays.ts', count: 1, reason: 'a copy of a live context with no kings, to draw the plain moves; no mode is built' },
  { file: 'src/rules/game-config.ts', count: 2, reason: 'the source itself: LAB_RULES and rules()' },
  { file: 'src/rules/transcript.ts', count: 3, reason: 'baseOf: a copy of rulesOf for the reader; the contract test runs the reader' },
  { file: 'src/screen/play.ts', count: 2, reason: 'old page rematch (:710) and new game (:713); the contract test pins and runs both' },
  { file: 'src/sim/feel-timing-roots.ts', count: 1, reason: 'timing roots; cards roots equal the product, pieces-shaped roots carry the 17 keys (modes.md section 3)' },
  { file: 'src/sim/powers-net.ts', count: 1, reason: 'rulesFor of the powers net study: pieces and powers equal the product' },
  { file: 'src/workshop/powers.ts', count: 1, reason: 'a workshop power game: product shape' },
  { file: 'tools/bot-feel-lab.ts', count: 6, reason: 'cards games of the feel lab: product shape for cards' },
  { file: 'tools/field-guide/compile.ts', count: 2, reason: 'the field guide context of one power or card: product shape' },
  { file: 'tools/kings-summary.ts', count: 1, reason: 'a study of printed readings with kings (:73, modes.md section 3); not a benchmark' },
  { file: 'tools/lib/card-detail-check.mjs', count: 1, reason: 'a browser check fixture for card detail text under printed readings' },
  { file: 'tools/nnue-v2-export.ts', count: 3, reason: 'net export sample positions: product shape for powers and cards' },
  { file: 'tools/piece-activity.ts', count: 1, reason: 'a colour swap of an existing context; no mode is built' },
  { file: 'tools/verify-motion-concepts.mjs', count: 1, reason: 'a copy of baseRules for a browser check' },
  { file: 'tools/verify-next-rule-text.mjs', count: 1, reason: 'rule text under the balanced readings' },
  { file: 'tools/verify-next-skylift.mjs', count: 1, reason: 'a Sky Lift browser fixture: product shape for cards' },
  { file: 'tools/verify-owner-playtest-r2.mjs', count: 1, reason: 'a browser check template with seat kings under printed readings; it reads only FEN and legal moves; modes.md does not list it' },
  { file: 'tools/verify-search-worker.mjs', count: 2, reason: 'search worker fixtures that test a capturing Haste and a free Freeze on purpose (modes.md section 3)' },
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
/** The bypass sites of one source text, with their lines; comments do not count. */
export function bypassSites(text: string): { kind: string; line: number }[] {
  const s = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')), hits: { kind: string; line: number }[] = [];
  const line = (i: number) => s.slice(0, i).split('\n').length;
  for (const m of s.matchAll(/\.\.\.\s*(?:[\w$]+\.)?POWERS_BALANCED\b/g)) hits.push({ kind: 'spread of POWERS_BALANCED', line: line(m.index) });
  for (const m of s.matchAll(/\b(?:setRules|new\s+Game|new\s+GameRules)\s*\(/g)) {
    const open = m.index + m[0].length - 1, args = s.slice(open, closing(s, open, '(', ')') + 1);
    if (args.includes('{') && SLOT_KEY.test(args)) hits.push({ kind: 'patch literal with kings or hands', line: line(m.index) });
  }
  for (const m of s.matchAll(/\.\.\.\s*(?:[\w$]+\.)?DEFAULT_RULES\b/g)) {
    const object = enclosingObject(s, m.index);
    if (object && SLOT_KEY.test(object)) hits.push({ kind: 'spread of DEFAULT_RULES with kings or hands', line: line(m.index) });
  }
  return hits;
}

describe('the mode builder ratchet', () => {
  it('finds each kind of bypass', () => {
    expect(bypassSites('const r = { ...POWERS_BALANCED, kings };').map(h => h.kind)).toEqual(['spread of POWERS_BALANCED']);
    expect(bypassSites('setRules({ hands: [h, [...h]] });')).toHaveLength(1);
    expect(bypassSites('new GameRules({ kings })')).toHaveLength(1);
    expect(bypassSites("x = { ...DEFAULT_RULES, kings: parseKings('a') }")).toHaveLength(1);
    expect(bypassSites('setRules(gameConfig(\'play\').rules(mode, kings, hands)); // { ...POWERS_BALANCED, hands }')).toHaveLength(0);
  });

  it('no new mode builder bypasses game-config.ts', () => {
    const frozen = new Map(BYPASS.map(b => [b.file, b.count]));
    const found = new Map<string, { kind: string; line: number }[]>();
    for (const file of [...sourceFiles('src'), ...sourceFiles('tools')]) {
      const sites = bypassSites(readFileSync(join(root, file), 'utf8'));
      if (sites.length) found.set(file, sites);
    }
    const problems: string[] = [];
    for (const [file, sites] of found) {
      const allowed = frozen.get(file) ?? 0;
      if (sites.length > allowed) problems.push(`${file}: ${sites.length} mode builders, ${allowed} allowed (${sites.map(s => `${s.kind} at line ${s.line}`).join('; ')}). ` +
        "Build the rules of a game mode with gameConfig(surface).rules(mode, kings, hands) of src/rules/game-config.ts; a fixture that must differ needs a row in BYPASS with its reason.");
    }
    for (const [file, count] of frozen) {
      const now = found.get(file)?.length ?? 0;
      if (now < count) problems.push(`${file}: ${now} mode builders, the table holds ${count}; lower the count in BYPASS of tools/rules-matrix/mode-contract.test.ts`);
    }
    expect(problems).toEqual([]);
    for (const b of BYPASS) expect(b.reason.length, b.file).toBeGreaterThan(10);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The proof bar.

describe('proof bar', () => {
  it('divergence count of the benchmark surfaces against the contract is 0', () => {
    const surfaces: Record<string, Set<string>> = { play: new Set(), match: new Set(), lab2: new Set(), gauntlet: new Set() };
    for (const [name, path] of Object.entries(PATHS)) {
      if (!(path.surface in surfaces)) continue;
      for (const row of rowsOf(name)) for (const k of row.keys) surfaces[path.surface].add(`${row.input.mode}:${k}`);
    }
    const counts = Object.fromEntries(Object.entries(surfaces).map(([s, keys]) => [s, keys.size]));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect({ counts, total, keys: Object.fromEntries(Object.entries(surfaces).map(([s, k]) => [s, [...k]])) }).toEqual({
      counts: { play: 0, match: 0, lab2: 0, gauntlet: 0 }, total: 0, keys: { play: [], match: [], lab2: [], gauntlet: [] },
    });
  }, 60_000);
});
