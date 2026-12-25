/**
 * The execution rows of the mode contract: each product path resolves the rules of a spread of inputs (a mode, the
 * kings and the hands), and a row gives the keys where the path differs from the contract patch of the same input.
 * The play rows (gameConfig('play').rules, saved.ts rulesOf) are the reference: the contract is built from them, so
 * they are equal by construction. The other rows are measured. mode-contract.test.ts and `cli.ts all` both run them.
 * saved.ts imports page assets that only the test runner loads, so mode-contract.test.ts adds its reference row to PATHS.
 */
import { gameConfig, hasCards, hasPowers, modeOf } from '../../src/rules/game-config';
import { DEFAULT_RULES, KINGS, type CardName, type KingChoice, type KingName, type PowerName, type Rules } from '../../src/rules/rules';
import { ALWAYS_ON_POWERS, FAIR_BAND, RELEASED_DEAL } from '../../src/rules/registry';
import { Game } from '../../src/game';
import { formatTranscript, parseTranscript, replayTranscript } from '../../src/rules/transcript';
import { gameRules, gameSpec } from '../../src/balance/lab2/contexts';
import { ruleFlags } from '../../src/balance/lab2/index';
import type { LabJob } from '../../src/balance/lab2/types';
import { battleRules } from '../../src/gauntlet/encounters';
import type { BattleSpec } from '../../src/gauntlet/types';
import { loadSpec } from '../../src/sim/spec';
import { resolvedPatch } from '../../src/sim/rule-base';
import { ALL_POWERS, gameSpec as tournamentGameSpec, tournamentSpecOf, type Entrant, type TJob } from '../../src/sim/tournament';
import { CONTRACT_MODES, contractRules, differingKeys, modeContract, resolveRules, type ContractMode } from './mode-contract';

export const play = gameConfig('play'), match = gameConfig('match');
export const declared = Object.keys(modeContract().lab.declared);


// ---------------------------------------------------------------------------------------------------------------
// The spread of inputs.

export const ALL_KINGS: KingChoice[] = (Object.keys(KINGS) as KingName[]).flatMap(king => KINGS[king].map(power => ({ king, power })));
export const KING_PAIRS: Rules['kings'][] = [
  [null, null],
  ...ALL_KINGS.flatMap(w => ALL_KINGS.map(b => [w, b] as Rules['kings'])),
  ...ALL_KINGS.flatMap(k => [[k, null], [null, k]] as Rules['kings'][]),
];
export const windows = (cards: readonly CardName[], step: number): CardName[][] => {
  const out: CardName[][] = [];
  for (let i = 0; i + 4 <= cards.length; i += step) out.push(cards.slice(i, i + 4));
  return out;
};
export const HANDS: Rules['hands'][] = [
  [[], []],
  ...windows(FAIR_BAND, 1).map(h => [h, [...h]] as Rules['hands']),
  ...windows(RELEASED_DEAL, 4).map(h => [h, [...h]] as Rules['hands']),
  [['Freeze', 'Strike', 'Flight', 'Sacrifice'], ['Burn', 'Control']],
];
export interface Input { mode: ContractMode; kings: Rules['kings']; hands: Rules['hands'] }
export const INPUTS: Input[] = CONTRACT_MODES.flatMap(mode => KING_PAIRS.flatMap(kings => HANDS.map(hands => ({ mode, kings, hands }))));

/** The full rules of a patch, or the refusal of `setRules`. */
export const settle = (patch: Partial<Rules>): Rules | Error => { try { return resolveRules(patch); } catch (e) { return e as Error; } };
export const contractOf = (i: Input) => settle(contractRules(i.mode, structuredClone(i.kings), structuredClone(i.hands)));
/** The mode that the content implies: a path that infers its mode from the kings and the hands only reads this mode. */
export const impliedMode = (kings: Rules['kings'], hands: Rules['hands']): ContractMode => modeOf(kings.some(Boolean), hands.some(h => h.length > 0));
export const same = (a: readonly CardName[], b: readonly CardName[]) => a.length === b.length && a.every((c, i) => c === b[i]);
export const kingText = (k: KingChoice | null) => k ? `${k.king}:${k.power}` : 'none';

/** The full rules that the reader gives a stored text that names no power rule: the text of an older match. */
export function olderTextRules(i: Input): Rules | Error {
  const tags = [['Format', 'KDGN 1'], ['Mode', i.mode], ['Rules', `beastChainMax=${DEFAULT_RULES.beastChainMax}`], ['WhiteKing', kingText(i.kings[0])], ['BlackKing', kingText(i.kings[1])],
    ...(hasCards(i.mode) ? [['WhiteHand', i.hands[0].join(' ')], ['BlackHand', i.hands[1].join(' ')]] : []),
    ['StartFEN', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1'], ['Result', '*']];
  const text = `${tags.map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n*\n`;
  try { return structuredClone({ ...replayTranscript(parseTranscript(text)).rules }) as Rules; } catch (e) { return e as Error; }
}

/** The keys where `got` differs from the contract of the same input; an Error stands for a refusal. */
export function diff(got: Rules | Error, want: Rules | Error, allowed: readonly string[] = []): string[] {
  if (got instanceof Error || want instanceof Error) return got instanceof Error === want instanceof Error ? [] : ['<refusal>'];
  return differingKeys(got as unknown as Record<string, unknown>, want as unknown as Record<string, unknown>).filter(k => !allowed.includes(k));
}

// ---------------------------------------------------------------------------------------------------------------
// The product paths that run in place. Each gives the full rules of one input, or null where it does not apply.

export type Path = (i: Input) => Rules | Error | null;
// The lab and the gauntlet have no mode argument: the kings and the hands are the mode, so they run where the content
// implies the mode asked for, as the worker, launch and reader paths do.
/** `reference`: the contract is built from this path, so it is equal by construction (not a measurement). */
export type Surface = 'reference' | 'match' | 'lab2' | 'gauntlet' | 'tournament' | 'run' | 'reader';
export const PATHS: Record<string, { surface: Surface; run: Path; allowed?: readonly string[]; inputs?: () => Input[] }> = {
  "gameConfig('play').rules": { surface: 'reference', run: i => settle(play.rules(i.mode, structuredClone(i.kings), structuredClone(i.hands))) },
  "gameConfig('match').rules": { surface: 'match', run: i => settle(match.rules(i.mode, structuredClone(i.kings), structuredClone(i.hands))) },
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
  // The text of a new match, written and read again: it names each rule that differs from the older powers (baseOf).
  'rules/transcript.ts writer and reader': {
    surface: 'reader', run: i => {
      if (impliedMode(i.kings, i.hands) !== i.mode) return null;
      try {
        const begun = new Game(undefined, contractRules(i.mode, structuredClone(i.kings), structuredClone(i.hands)));
        return structuredClone({ ...replayTranscript(parseTranscript(formatTranscript(begun))).rules }) as Rules;
      } catch (e) { return e as Error; }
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
  },  // src/sim/tournament.ts gameSpec with the lab's --rule flags (lab2/index.ts ruleFlags), as lab2 runs it. Its
  // entrants are a power or a card hand, so it has its own inputs; pieces is left out, as for the other lab rows.
  'sim/tournament.ts gameSpec (--rule flags of lab2 ruleFlags)': {
    surface: 'tournament', allowed: declared, inputs: () => TOURNAMENT_INPUTS, run: i => {
      const spec = tournamentRun(i, TOURNAMENT_FLAGS);
      return spec === null ? null : settle(spec);
    },
  },
  // The command line with no --rule flag: tournamentSpecOf gives the product base.
  'sim/tournament.ts run with no --rule flag (tournamentSpecOf)': {
    surface: 'tournament', inputs: () => [{ mode: 'pieces', kings: [null, null], hands: [[], []] }, ...TOURNAMENT_INPUTS], run: i => {
      const spec = tournamentRun(i, []);
      return spec === null ? null : settle(spec);
    },
  },
  // run.ts with no spec file: loadSpec of the king and hand flags, resolved as playGame resolves it.
  'sim/run.ts loadSpec --rule kingWhite/kingBlack/hands + playGame': {
    surface: 'run', run: i => {
      if (impliedMode(i.kings, i.hands) !== i.mode) return null;
      const spec = loadSpec(runFlags(i));
      return settle(resolvedPatch(spec.rules, spec.ruleBase));
    },
  },
};

/** The `--rule` flags of run.ts that give one input's kings and hands. */
export const runFlags = (i: Input): string[] => [
  ...(i.kings[0] ? ['--rule', `kingWhite=${kingText(i.kings[0])}`] : []),
  ...(i.kings[1] ? ['--rule', `kingBlack=${kingText(i.kings[1])}`] : []),
  ...(i.hands[0].length || i.hands[1].length ? ['--rule', `hands=${i.hands[0].join('+')},${i.hands[1].join('+')}`] : []),
];

// ---------------------------------------------------------------------------------------------------------------
// The tournament path. An entrant is a power (`HolyLight`) or a hand (`card:Freeze+Strike`), never both.

/** The lab's `--rule k=v` flags as argv words: each `ruleFlags()` entry is one `--rule k=v` text, so split it. */
export const TOURNAMENT_FLAGS: readonly string[] = ruleFlags().flatMap(f => f.split(' '));
export const powerKing = (power: PowerName): KingChoice => ({ king: (Object.keys(KINGS) as KingName[]).find(k => KINGS[k].includes(power))!, power });
/** The fair band holds no Growth card, so no input needs a draw pile. */
export const NO_PILE_CARDS: readonly CardName[] = FAIR_BAND;
export const TOURNAMENT_INPUTS: Input[] = [
  ...ALL_POWERS.flatMap(w => ALL_POWERS.map(b => ({ mode: 'powers' as const, kings: [powerKing(w), powerKing(b)] as Rules['kings'], hands: [[], []] as Rules['hands'] }))),
  ...windows(NO_PILE_CARDS, 1).map(h => ({ mode: 'cards' as const, kings: [null, null] as Rules['kings'], hands: [h.slice(0, 2), h.slice(2)] as Rules['hands'] })),
  ...ALWAYS_ON_POWERS.flatMap(p => windows(NO_PILE_CARDS, 3).map(h => ({ mode: 'both' as const, kings: [powerKing(p), null] as Rules['kings'], hands: [[], h.slice(0, 2)] as Rules['hands'] }))),
];
/**
 * The rules that playGame plays for one input of `tournament.ts run --powers <white>,<black> <flags>`: the spec comes from
 * tournamentSpecOf, as on the command line, and the patch goes through the resolver. Null when no entrant pair gives the input.
 */
export function tournamentRun(i: Input, flags: readonly string[]): Partial<Rules> | null {
  const entrant = (k: KingChoice | null, h: readonly CardName[]): Entrant | null =>
    k && h.length ? null : k ? k.power : h.length ? `card:${h.join('+')}` as Entrant : 'none';
  const white = entrant(i.kings[0], i.hands[0]), black = entrant(i.kings[1], i.hands[1]);
  if (!white || !black) return null;
  const t = tournamentSpecOf(['run', '--powers', white === black ? white : `${white},${black}`, ...(white === black ? ['--mirror'] : []), ...flags]);
  const job: TJob = { gameId: 0, pairId: 0, a: white, b: black, white, black, backRank: 'RNBQKBNR', seed: 1 };
  const spec = tournamentGameSpec(t, job);
  return resolvedPatch(spec.rules, spec.ruleBase);
}

/** Every row of one path: the input and the differing keys. */
export function rowsOf(name: string): { input: Input; keys: string[] }[] {
  const path = PATHS[name], rows: { input: Input; keys: string[] }[] = [];
  for (const input of path.inputs?.() ?? INPUTS) {
    const got = path.run(input);
    if (got === null) continue;
    // The runner and lab paths refuse nothing the product admits; a refused input of a mode-inferring path is skipped.
    const want = contractOf(input);
    if (got instanceof Error && want instanceof Error) continue;
    rows.push({ input, keys: diff(got, want, path.allowed) });
  }
  return rows;
}

/** The rows of every path, counted apart: reference rows (equal by construction) and measured rows, with the differing keys of each surface. */
export function contractRows(): { reference: { rows: number; keys: string[] }; measured: { rows: number; bySurface: Record<string, { rows: number; keys: string[] }> } } {
  const reference = { rows: 0, keys: new Set<string>() };
  const bySurface: Record<string, { rows: number; keys: Set<string> }> = {};
  for (const [name, path] of Object.entries(PATHS)) {
    const into = path.surface === 'reference' ? reference : (bySurface[path.surface] ??= { rows: 0, keys: new Set() });
    for (const row of rowsOf(name)) { into.rows++; for (const k of row.keys) into.keys.add(`${row.input.mode}:${k}`); }
  }
  const measured = Object.fromEntries(Object.entries(bySurface).map(([s, v]) => [s, { rows: v.rows, keys: [...v.keys].sort() }]));
  return { reference: { rows: reference.rows, keys: [...reference.keys].sort() }, measured: { rows: Object.values(measured).reduce((a, v) => a + v.rows, 0), bySurface: measured } };
}
