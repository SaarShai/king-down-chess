/**
 * The hook off switch (causal DRAFT-definition section 3): for each of the 18 piece hooks, the same
 * world without that hook, nothing else changed.
 *
 * Finding that shapes this file: the engine never reads the registry. `src/rules/registry.ts` says so
 * (its header: "The engine and `rules.ts` never import this module"), and `engine.ts` has no
 * `hasHook(` call. Behaviour follows the piece TYPE in `genPieceRaw`, `canCapture`, `isAttacked` and
 * `attackedOnRays`, and a few Rules keys. So removing a tag from the registry changes nothing
 * (`INERT_TAG_MUTATION` proves it in the test). Each switch is therefore one of:
 *
 * - `ruleKey`: a Rules patch that removes exactly the hook, where the engine gates the hook on a key
 *   at every site (generation and attack mirror). The caller runs `api.setRules({ ...patch, ...rules })`
 *   on the returned api, so the off keys win over the scenario patch.
 * - `bundle`: an engine bundle with in-memory source mutations of `src/rules/engine.ts` (`loadEngine`).
 *   Each anchor matches exactly once. A hook with an attack mirror has the mirror mutated too.
 *
 * Scope of a bundle world: the engine functions (`legalMoves`, `pseudoMoves`, `makeMove`, `isAttacked`,
 * `inCheck`, `status`). The search (`src/ai/search.ts`) has its own legality shortcuts and evaluator
 * tables; it is not a valid off world for a search-level claim.
 *
 * Engine lines are those of `src/rules/engine.ts` at the worktree head; the test checks each mutation
 * anchor against its stated line.
 */
import type { PieceHook } from '../../src/rules/registry';
import { loadEngine, W } from './bundle';
import { HOOKS } from './factors';
import type { Api, Rules, SourceMutation } from './types';

export type HookSwitchKind = 'bundle' | 'ruleKey' | 'pseudo' | 'none';

export interface HookSwitch {
  hook: PieceHook;
  kind: HookSwitchKind;
  /** `bundle`: the source mutations, applied in order. */
  mutations?: readonly SourceMutation[];
  /** `ruleKey`: the patch that removes the hook. */
  rules?: Readonly<Partial<Rules>>;
  /** engine.ts lines (or another file:line) where the hook lives. */
  engineLines: readonly string[];
  /** What the switch removes. */
  removes: string;
  /** What the switch cannot isolate. */
  limits: string;
  /** True when the switch removes the hook completely as the detector defines it. */
  exact: boolean;
  /** True when the hook never acts in play (set-up only). */
  setupOnly?: true;
  /** The structured limits (`HOOK_SWITCH_LIMITS` of this hook): what a causal test may not read from this world. */
  limitList?: readonly SwitchLimit[];
}

const E = 'src/rules/engine.ts';
const m = (from: string, to: string): SourceMutation => ({ file: E, from, to });

/** The tag-removal switch of the draft: every piece loses every hook tag in the registry. It changes no move. */
export const INERT_TAG_MUTATION: SourceMutation = {
  file: 'src/rules/registry.ts',
  from: 'hooks: Object.freeze([...r.hooks]), ruleKeys',
  to: 'hooks: Object.freeze([] as PieceHook[]), ruleKeys',
};

// Shared anchors of case M (the maester's swap sites).
const SWAP_ENEMY = "if (mode === 'all' && RULES.maesterSwapEnemy && typeOf(v) !== K && maySwapTo(v, from)) out.push({ from, to, captures: EMPTY_CAPS, swap: true });";
const SWAP_NEIGHBOUR = "else if (mode === 'all' && maySwapTo(v, from)) out.push({ from, to, captures: EMPTY_CAPS, swap: true });";
const SWAP_ANY = 'if (v && colorOf(v) === c && typeOf(v) !== K && chebyshev(from, to) > 1 && maySwapTo(v, from)) out.push({ from, to, captures: EMPTY_CAPS, swap: true });';
const SWAP_LONG = 'if (k >= 0 && onRank(k) && chebyshev(k, from) > 1) out.push({ from, to: k, captures: EMPTY_CAPS, swap: true });';
const off = (s: string): string => s.replace(/^(else )?if \(/, '$1if (false && ');

const BASE_SWITCH: Readonly<Record<PieceHook, HookSwitch>> = {
  royal: {
    hook: 'royal', kind: 'bundle', exact: false,
    mutations: [m('function legalProbe(pos: Position, count: number): (m: Move) => boolean {', 'function legalProbe(pos: Position, count: number): (m: Move) => boolean { return () => true;')],
    engineLines: ['2336-2352 legalMoves check filter', '1548-1551 inCheck', '2452-2458 status', '450 king takes guard', '568 chain stops at a king'],
    removes: 'King safety: legalMoves equals pseudoMoves, so a side may leave or put its own king in check, and the Black first-move no-check rule goes too.',
    limits: 'Partial. The hook is the king\'s identity, not one move. The off world keeps: inCheck and status (a side with no move and in check is still mated; a captured king ends the game), the "no power move lands on a king" tests (Strike, Leap, Burn, Control, Haste follow-up, chain), and the king as the only guard taker (that part is immune). The search keeps its own legality.',
  },
  promotes: {
    hook: 'promotes', kind: 'bundle', exact: true,
    mutations: [
      m('if (rank(to) === lastRank) for (const promo of PROMOTION_SETS[RULES.promotionSet]) out.push({ from, to, captures, promo });', 'if (false) { /* hook off: promotes */ }'),
      m("if (rank(s2) === lastRank) for (const promo of PROMOTION_SETS[RULES.promotionSet]) out.push({ from: s, to: s2, captures: EMPTY_CAPS, promo, power: 'march' });", 'if (false) { /* hook off: promotes */ }'),
    ],
    engineLines: ['547-551 pawnPush', '1805 counted March', '1170-1171 landed'],
    removes: 'Every pawn promotion (all pawn paths and the counted March double step). The pawn lands on the last rank as a pawn.',
    limits: 'An unpromoted pawn on the last rank has no move: the off world adds a stuck pawn, which no real rule set has. Morph, MorphP and Sacrifice still set promo with from === to (not this hook).',
  },
  firstDoubleStep: {
    hook: 'firstDoubleStep', kind: 'bundle', exact: true,
    mutations: [m('const dr = fwd(c), startRank = c === WHITE ? 1 : 6, lastRank = c === WHITE ? 7 : 0;', 'const dr = fwd(c), startRank = -1, lastRank = c === WHITE ? 7 : 0;')],
    engineLines: ['767 case P startRank', '801 Darkness darknessMoves double step', '815 plain double step', '2276-2282 epAfter'],
    removes: 'The double step from the start rank, in the plain and the Darkness branches. Always-on March (marchAlways) keeps its double step from any rank, the start rank included.',
    limits: 'Under always-on March (marchUses 0) the same move stays legal as March: the switch cannot tell the two apart, as the detector also cannot. En passant follows (no double step, no ep square).',
  },
  shot: {
    hook: 'shot', kind: 'bundle', exact: true,
    mutations: [m('const archerShotsFor = (c: Color): readonly Delta[] => {', 'const archerShotsFor = (c: Color): readonly Delta[] => { if (c >= 0) return [];')],
    engineLines: ['283-287 archerShotsFor', '913-926 case A', '1459-1463 isAttacked shot mirror', '465 archerChecks'],
    removes: 'Every archer shot, and the archer\'s attack set (the shot mirror in isAttacked). The archer keeps its steps. Lent shots (Control) go too, as they come from case A.',
    limits: 'The archer captures only by shots, so the off archer captures nothing: the switch removes the capture, not only its "no move" shape. A displacement capture twin is not invented.',
  },
  jumpsFriends: {
    hook: 'jumpsFriends', kind: 'ruleKey', exact: true,
    rules: { paladinJumpsFriends: false },
    engineLines: ['933 case L', '1530 attackedOnRays blockedForPaladin'],
    removes: 'The paladin ray over own pieces, in generation and the attack mirror.',
    limits: 'A bundle would only re-pin the same key at both sites, so the key wins. A scenario patch that sets the key is overridden.',
  },
  selfRemove: {
    hook: 'selfRemove', kind: 'ruleKey', exact: true,
    rules: { paladinKamikaze: 'never' },
    engineLines: ['940-943 case L', '1648-1651 paladinLeaves (Strike, Burn, FireStarter, Control)', '1259 makeMove', '1186 loseInto'],
    removes: 'Move.selfRemove on every paladin capture, own and power paths: the paladin stays on the landing square.',
    limits: 'The capture move keeps its from, to and captures and loses only the flag, so a removed move has an off twin. paladinReturn stays as the scenario sets it.',
  },
  noKingCapture: {
    hook: 'noKingCapture', kind: 'ruleKey', exact: true,
    rules: { paladinChecks: true },
    engineLines: ['465 canCapture', '934 case L (via canCapture)', '1525 attackedOnRays', '2375 insufficientMaterial'],
    removes: 'The paladin\'s king immunity: it attacks and checks a king like a queen-ray piece.',
    limits: 'insufficientMaterial changes with it (a paladin may mate), which is the same rule. The paladin\'s own king capture becomes pseudo-legal, as for every other checker.',
  },
  immune: {
    hook: 'immune', kind: 'ruleKey', exact: true,
    rules: { guardImmune: false },
    engineLines: ['450 canCapture'],
    removes: 'The guard\'s immunity: every piece that may capture takes a guard.',
    limits: 'One site; every generator and the attack mirror ask canCapture. Sacrifice and Salvation still never return a guard (returnable, not this hook).',
  },
  noCapture: {
    hook: 'noCapture', kind: 'ruleKey', exact: true,
    rules: { guardCaptures: 'any', guardCaptureLimit: 0 },
    engineLines: ['448-449 canCapture', '1439 isAttacked guard mirror', '2374 insufficientMaterial', '2420 materialDraw'],
    removes: 'The guard\'s no-capture rule: it captures and attacks on its eight neighbours, a king included.',
    limits: 'guardMayLand still limits where a guard may take. The draw rules that read the key change with it (the same rule).',
  },
  swap: {
    hook: 'swap', kind: 'bundle', exact: true,
    mutations: [m(SWAP_ENEMY, off(SWAP_ENEMY)), m(SWAP_NEIGHBOUR, off(SWAP_NEIGHBOUR)), m(SWAP_ANY, off(SWAP_ANY)), m(SWAP_LONG, off(SWAP_LONG))],
    engineLines: ['974 enemy swap', '976 neighbour swap', '990 maesterSwapAny', '998 long king swap'],
    removes: 'Every maester swap, the king swaps included.',
    limits: 'kingSwap is a subset of swap (the swap detector fires on a king swap), so swap off removes kingSwap too. SUB_SWITCH.swapExceptKing keeps the king swaps. SkyLift, MorphS and FirewallB swaps stay (card tags).',
  },
  kingSwap: {
    hook: 'kingSwap', kind: 'bundle', exact: true,
    mutations: [m(SWAP_NEIGHBOUR, SWAP_NEIGHBOUR.replace("mode === 'all' && ", "mode === 'all' && typeOf(v) !== K && ")), m(SWAP_LONG, off(SWAP_LONG))],
    engineLines: ['976 neighbour swap with the own king', '993-999 long swap'],
    removes: 'The maester\'s swap with its own king, adjacent and long. Other maester swaps stay.',
    limits: 'The adjacent king swap shares one push with the other neighbour swaps; the mutation adds a type test there, the narrowest edit available.',
  },
  chain: {
    hook: 'chain', kind: 'ruleKey', exact: true,
    rules: { beastChains: false },
    engineLines: ['1002-1016 case S', '1148 genPiece compact beast', '564-580 beastChain', '648 successor limit'],
    removes: 'The second and later links of a beast capture; the single capture stays.',
    limits: 'A bundle would re-pin the same key at both sites, so the key wins. Control lends the shorter beast move only.',
  },
  shove: {
    hook: 'shove', kind: 'bundle', exact: true,
    mutations: [m("out.push({ from, to: RULES.ogreMode === 'push' ? s : from, captures: EMPTY_CAPS, shove: { from: s, to } });", '/* hook off: shove */')],
    engineLines: ['1078-1093 case O', '1168-1174 ogreShoveFriends filter', '1266 makeMove'],
    removes: 'Every ogre shove. The ogre keeps its king steps, captures, hop and step-2 readings.',
    limits: 'No key turns the shove off (ogreShoveFriends has no "none"). A shove adds no attack, so no mirror. Earth Quake pushes stay.',
  },
  lob: {
    hook: 'lob', kind: 'bundle', exact: true,
    mutations: [
      m("out.push({ from, to: RULES.catapultCapture === 'land' ? target : from, captures: [target] });", '/* hook off: lob */'),
      m('(t === C && i < 4 && j > 0)', '(false)'),
      m('(lobber < 0 ? (lobber = squareOf(board, piece(C, by)) >= 0 ? 1 : 0) : lobber)', '(false)'),
    ],
    engineLines: ['1093-1113 case C', '1494 possibleKingAttackRays', '1526-1532 attackedOnRays lob mirror', '2402 insufficientMaterial'],
    removes: 'Every catapult lob and its attack mirror. The catapult keeps its quiet rook slides.',
    limits: 'The catapult captures only by the lob, so the off catapult captures nothing. insufficientMaterial still treats a catapult as mating material.',
  },
  afterCaptureStep: {
    hook: 'afterCaptureStep', kind: 'bundle', exact: true,
    mutations: [m("if (mode !== 'attacks') {\n        const stepDirs", "if (false) {\n        const stepDirs")],
    engineLines: ['1018-1043 case V'],
    removes: 'The reaver\'s step after a capture. It keeps the plain knight moves and captures.',
    limits: 'The step adds no attack, so no mirror.',
  },
  zoneMode: {
    hook: 'zoneMode', kind: 'bundle', exact: true,
    mutations: [
      m('if (CAPITAL.includes(from)) return slider(board, from, c, p, DIRS8, mode, out);', '/* hook off: zoneMode */'),
      m('(t === T && CAPITAL.includes(sq))', '(false)'),
      m('(t === T && !RULES.design && CAPITAL.includes(s))', '(false)'),
    ],
    engineLines: ['1043-1056 case T', '1493 possibleKingAttackRays', '1541 attackedOnRays'],
    removes: 'The templar\'s queen moves and queen attacks on the capital. It keeps its king steps everywhere.',
    limits: 'A design in slot T is untouched (the hook is off there anyway). Leap at 0 uses reaches the templar only through this branch, so it goes too.',
  },
  onePerArmy: {
    hook: 'onePerArmy', kind: 'bundle', exact: false,
    mutations: [m('(t === S && beast) || (t === G && guard) || ', '')],
    engineLines: ['2011-2031 Morph and MorphB filter', 'setup.ts:9 POOL', 'setup.ts:29-43 randomBackRank'],
    removes: 'The in-play part: Morph and MorphB may make a second beast or a second guard.',
    limits: 'Partial. The draw part (POOL holds one G and one S) is set-up only and has no clean switch: a larger pool changes the draw odds of every piece. The detector fires on any Morph move of a side that has a beast or guard, so it still fires in the off world.',
  },
  nextToKing: {
    hook: 'nextToKing', kind: 'ruleKey', exact: true, setupOnly: true,
    rules: { guardNextToKing: false },
    engineLines: ['setup.ts:34-38 randomBackRank', 'engine.ts: no read'],
    removes: 'The swap that moves a drawn guard next to its king.',
    limits: 'Set-up only: no engine code reads the key in play, so the off world plays the same as the real one. The causal test has no ply where it acts.',
  },
};

/**
 * Sub-switches: a narrower off world for a hook whose switch also removes a nested hook. Not in the
 * provider (the provider keeps one world per hook id); the caller asks for it by name.
 *
 * `swapExceptKing`: every maester swap but the swaps with its own king. The enemy swap and the far own
 * swap go; the neighbour swap keeps only a king partner; the long king swap stays. Its removed moves
 * and kingSwap's are disjoint, and together they are swap's (hook-off.test.ts, the partition control).
 */
export const SUB_SWITCH = Object.freeze({
  swapExceptKing: {
    hook: 'swap', kind: 'bundle', exact: true,
    mutations: [
      m(SWAP_ENEMY, off(SWAP_ENEMY)),
      m(SWAP_NEIGHBOUR, SWAP_NEIGHBOUR.replace("mode === 'all' && ", "mode === 'all' && typeOf(v) === K && ")),
      m(SWAP_ANY, off(SWAP_ANY)),
    ],
    engineLines: ['974 enemy swap', '976 neighbour swap (a king partner stays)', '990 maesterSwapAny'],
    removes: 'Every maester swap whose partner is not the own king.',
    limits: 'The swap detector fires on a king swap too, so in this world it still fires on the kept king swaps: read kingSwap\'s detector to tell them apart.',
  } satisfies HookSwitch,
} as const);
export type SubSwitchName = keyof typeof SUB_SWITCH;

/**
 * Where an off world cannot speak for its hook. `effect: 'unknown'`: a causal pair whose hook acts on
 * one of `paths` (under rules where `applies` holds) is unknown, not covered. `effect: 'note'`: the
 * verdict stands; the note says what it may and may not mean.
 *
 * Path names: a card or power name (`Haste`, `Strike`, `March` ...), or `ordinary` (a piece's own
 * move), `attack` (check and attacked squares), `status` (mate, game end, draw rules), `setup` (the
 * drawn back rank), `search` (src/ai/search.ts), `sequence` (later plies of an off line), or `*`: every
 * path (the whole world cannot speak for the hook while `applies` holds).
 */
export interface SwitchLimit {
  hook: PieceHook;
  kind: 'partial' | 'nested' | 'coupled' | 'twin' | 'detector' | 'scope' | 'stuck';
  paths: readonly string[];
  applies: (rules: Readonly<Rules>) => boolean;
  effect: 'unknown' | 'note';
  note: string;
}

const always = (): boolean => true;
const holds = (rules: Readonly<Rules>, card: string): boolean =>
  rules.hands.some(h => h.includes(card as never)) || rules.piles.some(h => h.includes(card as never))
  || rules.kings.some(k => k?.power === card);
const marchAlwaysOn = (rules: Readonly<Rules>): boolean => rules.marchUses === 0 && rules.kings.some(k => k?.power === 'March');

export const HOOK_SWITCH_LIMITS: readonly SwitchLimit[] = Object.freeze([
  ...HOOKS.map((hook): SwitchLimit => ({
    hook, kind: 'scope', paths: ['search'], applies: always, effect: 'unknown',
    note: 'A bundle or rule-key world covers the engine functions only; the search keeps its own legality shortcuts.',
  })),
  {
    hook: 'royal', kind: 'partial', paths: ['ordinary', 'attack', ...['Haste', 'Rage', 'RageB', 'Rally', 'Flight', 'Curse', 'Control', 'Mimic', 'Strike']], applies: always, effect: 'note',
    note: 'May conclude: the king-safety filter (legalMoves) made a move legal or illegal, on any path (the filter is the same for every card and power move). May not conclude anything about the king as the win condition.',
  },
  {
    hook: 'royal', kind: 'partial', paths: ['status', 'sequence'], applies: always, effect: 'unknown',
    note: 'The off world keeps inCheck, status (mate, a captured king ends the game) and the "never onto a king" tests of Strike, Leap, Vault, Burn, Control, the Haste second move and the chain. A verdict on mate, game end or a later ply is not the world without royalty.',
  },
  {
    hook: 'promotes', kind: 'stuck', paths: ['sequence'], applies: always, effect: 'note',
    note: 'After an off promotion ply the pawn stands stuck on its last rank, a world no rule set has. Single-ply verdicts hold; later plies of that line play the stuck-pawn world.',
  },
  {
    hook: 'firstDoubleStep', kind: 'coupled', paths: ['*'], applies: marchAlwaysOn, effect: 'unknown',
    note: 'Always-on March (marchUses 0, the POWERS_BALANCED reading) keeps the start-rank double step as a March step: the switch removes nothing for a March side, and the detector fires in both worlds.',
  },
  {
    hook: 'firstDoubleStep', kind: 'coupled', paths: ['March'], applies: rules => rules.marchUses > 0 && holds(rules, 'March'), effect: 'note',
    note: 'Counted March never starts from the start rank in either world, so with the hook off a start-rank pawn has no double step at all. That is the world without the hook; March does not take its place.',
  },
  {
    hook: 'firstDoubleStep', kind: 'twin', paths: ['Strike'], applies: rules => holds(rules, 'Strike') && rules.strikePawns, effect: 'note',
    note: 'Strike skips a quiet move the piece makes itself. With the double step off, Strike offers the same e2-e4 as a Strike move (the twin). The move objects differ by the power tag.',
  },
  {
    hook: 'shot', kind: 'twin', paths: ['Strike'], applies: rules => holds(rules, 'Strike') && rules.strikeMode === 'capture', effect: 'note',
    note: 'Under strikeMode capture, Strike skips a capture the archer makes in place. With shots off, Strike offers that capture (the twin), tagged strike.',
  },
  {
    hook: 'zoneMode', kind: 'twin', paths: ['Strike', 'Control', 'Mimic', 'Burn', 'FireStarter', 'Vault'], applies: always, effect: 'note',
    note: 'Strike and the lend cards skip a move the piece reaches itself. With the queen mode off, they offer those squares as card moves (Strike for any templar, Control with a queen or bishop or rook neighbour).',
  },
  {
    hook: 'zoneMode', kind: 'coupled', paths: ['Leap'], applies: rules => rules.leapUses === 0 && rules.kings.some(k => k?.power === 'Leap'), effect: 'note',
    note: 'Always-on Leap reaches the templar only through its queen branch, so it goes with the switch.',
  },
  ...(['shot', 'lob', 'zoneMode'] as const).map((hook): SwitchLimit => ({
    hook, kind: 'partial', paths: ['status'], applies: always, effect: 'unknown',
    note: 'insufficientMaterial (engine.ts 2320) still counts the archer, catapult and templar as mating material in the off world, where they cannot mate: a draw verdict is not the off world\'s.',
  })),
  {
    hook: 'swap', kind: 'nested', paths: ['ordinary', 'Haste', 'Rage', 'RageB', 'Rally'], applies: always, effect: 'note',
    note: 'May conclude: some maester swap acted (a king swap included). May not conclude that a swap other than a king swap acted: use SUB_SWITCH.swapExceptKing for that, or kingSwap for the king swap alone. SkyLift, MorphS and FirewallB swaps stay in every swap world.',
  },
  {
    hook: 'onePerArmy', kind: 'partial', paths: ['setup'], applies: always, effect: 'unknown',
    note: 'The draw part (one guard and one beast in POOL) has no clean switch: a larger pool changes the draw odds of every piece.',
  },
  {
    hook: 'onePerArmy', kind: 'detector', paths: ['Morph', 'MorphB', 'Mirror', 'MirrorB'], applies: always, effect: 'note',
    note: 'May conclude: a Morph or MorphB move to a second beast or guard is legal only off (the in-play filter). May not read the detector in the off world: it reads availability and fires on every Morph move there too.',
  },
  {
    hook: 'nextToKing', kind: 'partial', paths: ['*'], applies: always, effect: 'unknown',
    note: 'Set-up only: the off world plays the same as the real one, so no ply can show the hook.',
  },
]);

/** The limits of `hook` that hold under `rules` (a full rule set). */
export const switchLimits = (hook: string, rules: Readonly<Rules>): SwitchLimit[] =>
  HOOK_SWITCH_LIMITS.filter(l => l.hook === hook && l.applies(rules));

/** The reason a pair of `hook` on `path` is unknown under `rules`, or null when the switch may speak for it. */
export function switchUnknown(hook: string, path: string, rules: Readonly<Rules>): string | null {
  const l = switchLimits(hook, rules).find(x => x.effect === 'unknown' && (x.paths.includes('*') || x.paths.includes(path)));
  return l ? `${hook} switch, ${l.kind} on ${path}: ${l.note}` : null;
}

/** The 18 switches, each with its structured limits (`limitList`). */
export const HOOK_SWITCH: Readonly<Record<PieceHook, HookSwitch>> = Object.freeze(Object.fromEntries(HOOKS.map(h => [
  h, Object.freeze({ ...BASE_SWITCH[h], limitList: HOOK_SWITCH_LIMITS.filter(l => l.hook === h) }),
])) as unknown as Record<PieceHook, HookSwitch>);

export interface HookOffWorld {
  /** The off engine. A `ruleKey` switch gets its own clean bundle, never the caller's. */
  api: Api;
  /** A `ruleKey` switch: merge last, `api.setRules({ ...scenarioPatch, ...rules })`. */
  rules?: Partial<Rules>;
}

const cache = new Map<string, Promise<Api>>();
const bundleOf = (key: string, mutations: readonly SourceMutation[]): Promise<Api> => {
  let p = cache.get(key);
  if (!p) { p = loadEngine(W, { mutations }).then(r => r.api); cache.set(key, p); }
  return p;
};

/** The off world of `hook`, or null when its kind is `none`. Bundles are built once and cached. */
export async function hookOffWorld(hook: PieceHook): Promise<HookOffWorld | null> {
  const s = HOOK_SWITCH[hook];
  if (s.kind === 'bundle') return { api: await bundleOf(hook, s.mutations ?? []) };
  if (s.kind === 'ruleKey') return { api: await bundleOf(`ruleKey:${hook}`, []), rules: { ...s.rules } };
  return null;
}

/** The off world of a sub-switch (`SUB_SWITCH`), built once and cached. */
export async function subSwitchWorld(name: SubSwitchName): Promise<HookOffWorld> {
  return { api: await bundleOf(`sub:${name}`, SUB_SWITCH[name].mutations) };
}

/**
 * The synchronous provider that `causal.ts` (`HookOffProvider`) takes: every off world is loaded first,
 * then a lookup by hook id. An unknown id gives null.
 */
export async function hookOffProvider(): Promise<(hook: string) => HookOffWorld | null> {
  const loaded = new Map<string, HookOffWorld | null>();
  for (const h of HOOKS) loaded.set(h, await hookOffWorld(h));
  return (hook: string) => loaded.get(hook) ?? null;
}

/** Load every off world at once (the sub-switches too); returns the wall time in ms. */
export async function preloadHookOff(): Promise<number> {
  const t = performance.now();
  await Promise.all([...HOOKS.map(h => hookOffWorld(h)), ...(Object.keys(SUB_SWITCH) as SubSwitchName[]).map(subSwitchWorld)]);
  return performance.now() - t;
}
