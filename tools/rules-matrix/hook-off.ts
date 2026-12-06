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
const SWAP_ENEMY = "if (mode === 'all' && RULES.maesterSwapEnemy && typeOf(v) !== K && maySwapTo(v, from)) out.push({ from, to, captures: [], swap: true });";
const SWAP_NEIGHBOUR = "else if (mode === 'all' && maySwapTo(v, from)) out.push({ from, to, captures: [], swap: true });";
const SWAP_ANY = 'if (v && colorOf(v) === c && typeOf(v) !== K && chebyshev(from, to) > 1 && maySwapTo(v, from)) out.push({ from, to, captures: [], swap: true });';
const SWAP_LONG = 'if (k >= 0 && onRank(k) && chebyshev(k, from) > 1) out.push({ from, to: k, captures: [], swap: true });';
const off = (s: string): string => s.replace(/^(else )?if \(/, '$1if (false && ');

export const HOOK_SWITCH: Readonly<Record<PieceHook, HookSwitch>> = Object.freeze({
  royal: {
    hook: 'royal', kind: 'bundle', exact: false,
    mutations: [m('return !inCheck(next, pos.turn) && (!noCheck || !inCheck(next, (pos.turn ^ 1) as Color));', 'return next !== undefined;')],
    engineLines: ['2253-2261 legalMoves check filter', '1509-1512 inCheck', '2399-2405 status', '448 king takes guard', '564 chain stops at a king'],
    removes: 'King safety: legalMoves equals pseudoMoves, so a side may leave or put its own king in check, and the Black first-move no-check rule goes too.',
    limits: 'Partial. The hook is the king\'s identity, not one move. The off world keeps: inCheck and status (a side with no move and in check is still mated; a captured king ends the game), the "no power move lands on a king" tests (Strike, Leap, Burn, Control, Haste follow-up, chain), and the king as the only guard taker (that part is immune). The search keeps its own legality.',
  },
  promotes: {
    hook: 'promotes', kind: 'bundle', exact: true,
    mutations: [
      m('if (rank(to) === lastRank) for (const promo of PROMOTION_SETS[RULES.promotionSet]) out.push({ from, to, captures, promo });', 'if (false) { /* hook off: promotes */ }'),
      m("if (rank(s2) === lastRank) for (const promo of PROMOTION_SETS[RULES.promotionSet]) out.push({ from: s, to: s2, captures: [], promo, power: 'march' });", 'if (false) { /* hook off: promotes */ }'),
    ],
    engineLines: ['540-543 pawnPush', '1739 counted March', '1161-1162 landed'],
    removes: 'Every pawn promotion (all pawn paths and the counted March double step). The pawn lands on the last rank as a pawn.',
    limits: 'An unpromoted pawn on the last rank has no move: the off world adds a stuck pawn, which no real rule set has. Morph, MorphP and Sacrifice still set promo with from === to (not this hook).',
  },
  firstDoubleStep: {
    hook: 'firstDoubleStep', kind: 'bundle', exact: true,
    mutations: [m('const dr = fwd(c), startRank = c === WHITE ? 1 : 6, lastRank = c === WHITE ? 7 : 0;', 'const dr = fwd(c), startRank = -1, lastRank = c === WHITE ? 7 : 0;')],
    engineLines: ['748 case P startRank', '782 Darkness darknessMoves double step', '796 plain double step', '2195-2200 epAfter'],
    removes: 'The double step from the start rank, in the plain and the Darkness branches. Always-on March (marchAlways) keeps its double step from any rank, the start rank included.',
    limits: 'Under always-on March (marchUses 0) the same move stays legal as March: the switch cannot tell the two apart, as the detector also cannot. En passant follows (no double step, no ep square).',
  },
  shot: {
    hook: 'shot', kind: 'bundle', exact: true,
    mutations: [m('const archerShotsFor = (c: Color): readonly Delta[] => {', 'const archerShotsFor = (c: Color): readonly Delta[] => { if (c >= 0) return [];')],
    engineLines: ['281-285 archerShotsFor', '904-917 case A', '1423-1427 isAttacked shot mirror', '463 archerChecks'],
    removes: 'Every archer shot, and the archer\'s attack set (the shot mirror in isAttacked). The archer keeps its steps. Lent shots (Control) go too, as they come from case A.',
    limits: 'The archer captures only by shots, so the off archer captures nothing: the switch removes the capture, not only its "no move" shape. A displacement capture twin is not invented.',
  },
  jumpsFriends: {
    hook: 'jumpsFriends', kind: 'ruleKey', exact: true,
    rules: { paladinJumpsFriends: false },
    engineLines: ['924 case L', '1491 attackedOnRays blockedForPaladin'],
    removes: 'The paladin ray over own pieces, in generation and the attack mirror.',
    limits: 'A bundle would only re-pin the same key at both sites, so the key wins. A scenario patch that sets the key is overridden.',
  },
  selfRemove: {
    hook: 'selfRemove', kind: 'ruleKey', exact: true,
    rules: { paladinKamikaze: 'never' },
    engineLines: ['931-934 case L', '1600-1603 paladinLeaves (Strike, Burn, FireStarter, Control)', '1227 makeMove', '1177 loseInto'],
    removes: 'Move.selfRemove on every paladin capture, own and power paths: the paladin stays on the landing square.',
    limits: 'The capture move keeps its from, to and captures and loses only the flag, so a removed move has an off twin. paladinReturn stays as the scenario sets it.',
  },
  noKingCapture: {
    hook: 'noKingCapture', kind: 'ruleKey', exact: true,
    rules: { paladinChecks: true },
    engineLines: ['463 canCapture', '925 case L (via canCapture)', '1486 attackedOnRays', '2322 insufficientMaterial'],
    removes: 'The paladin\'s king immunity: it attacks and checks a king like a queen-ray piece.',
    limits: 'insufficientMaterial changes with it (a paladin may mate), which is the same rule. The paladin\'s own king capture becomes pseudo-legal, as for every other checker.',
  },
  immune: {
    hook: 'immune', kind: 'ruleKey', exact: true,
    rules: { guardImmune: false },
    engineLines: ['448 canCapture'],
    removes: 'The guard\'s immunity: every piece that may capture takes a guard.',
    limits: 'One site; every generator and the attack mirror ask canCapture. Sacrifice and Salvation still never return a guard (returnable, not this hook).',
  },
  noCapture: {
    hook: 'noCapture', kind: 'ruleKey', exact: true,
    rules: { guardCaptures: 'any', guardCaptureLimit: 0 },
    engineLines: ['446-447 canCapture', '1403 isAttacked guard mirror', '2321 insufficientMaterial', '2367 materialDraw'],
    removes: 'The guard\'s no-capture rule: it captures and attacks on its eight neighbours, a king included.',
    limits: 'guardMayLand still limits where a guard may take. The draw rules that read the key change with it (the same rule).',
  },
  swap: {
    hook: 'swap', kind: 'bundle', exact: true,
    mutations: [m(SWAP_ENEMY, off(SWAP_ENEMY)), m(SWAP_NEIGHBOUR, off(SWAP_NEIGHBOUR)), m(SWAP_ANY, off(SWAP_ANY)), m(SWAP_LONG, off(SWAP_LONG))],
    engineLines: ['951 enemy swap', '953 neighbour swap', '967 maesterSwapAny', '975 long king swap'],
    removes: 'Every maester swap, the king swaps included.',
    limits: 'kingSwap is a subset of swap (the swap detector fires on a king swap), so swap off removes kingSwap too. SkyLift, MorphS and FirewallB swaps stay (card tags).',
  },
  kingSwap: {
    hook: 'kingSwap', kind: 'bundle', exact: true,
    mutations: [m(SWAP_NEIGHBOUR, SWAP_NEIGHBOUR.replace("mode === 'all' && ", "mode === 'all' && typeOf(v) !== K && ")), m(SWAP_LONG, off(SWAP_LONG))],
    engineLines: ['953 neighbour swap with the own king', '970-976 long swap'],
    removes: 'The maester\'s swap with its own king, adjacent and long. Other maester swaps stay.',
    limits: 'The adjacent king swap shares one push with the other neighbour swaps; the mutation adds a type test there, the narrowest edit available.',
  },
  chain: {
    hook: 'chain', kind: 'ruleKey', exact: true,
    rules: { beastChains: false },
    engineLines: ['990 case S', '1125 genPiece compact beast', '556-573 beastChain'],
    removes: 'The second and later links of a beast capture; the single capture stays.',
    limits: 'A bundle would re-pin the same key at both sites, so the key wins. Control lends the shorter beast move only.',
  },
  shove: {
    hook: 'shove', kind: 'bundle', exact: true,
    mutations: [m("out.push({ from, to: RULES.ogreMode === 'push' ? s : from, captures: [], shove: { from: s, to } });", '/* hook off: shove */')],
    engineLines: ['1052-1064 case O', '1147-1153 ogreShoveFriends filter', '1222 makeMove'],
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
    engineLines: ['1067-1086 case C', '1441 possibleKingAttackRays', '1470-1476 attackedOnRays lob mirror', '2319 insufficientMaterial'],
    removes: 'Every catapult lob and its attack mirror. The catapult keeps its quiet rook slides.',
    limits: 'The catapult captures only by the lob, so the off catapult captures nothing. insufficientMaterial still treats a catapult as mating material.',
  },
  afterCaptureStep: {
    hook: 'afterCaptureStep', kind: 'bundle', exact: true,
    mutations: [m("if (mode !== 'attacks') {\n        const stepDirs", "if (false) {\n        const stepDirs")],
    engineLines: ['996-1017 case V'],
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
    engineLines: ['1019-1028 case T', '1440 possibleKingAttackRays', '1485 attackedOnRays'],
    removes: 'The templar\'s queen moves and queen attacks on the capital. It keeps its king steps everywhere.',
    limits: 'A design in slot T is untouched (the hook is off there anyway). Leap at 0 uses reaches the templar only through this branch, so it goes too.',
  },
  onePerArmy: {
    hook: 'onePerArmy', kind: 'bundle', exact: false,
    mutations: [m('(t === S && beast) || (t === G && guard) || ', '')],
    engineLines: ['1940-1958 Morph and MorphB filter', 'setup.ts:9 POOL', 'setup.ts:29-43 randomBackRank'],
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
});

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

/**
 * The synchronous provider that `causal.ts` (`HookOffProvider`) takes: every off world is loaded first,
 * then a lookup by hook id. An unknown id gives null.
 */
export async function hookOffProvider(): Promise<(hook: string) => HookOffWorld | null> {
  const loaded = new Map<string, HookOffWorld | null>();
  for (const h of HOOKS) loaded.set(h, await hookOffWorld(h));
  return (hook: string) => loaded.get(hook) ?? null;
}

/** Load every off world at once; returns the wall time in ms. */
export async function preloadHookOff(): Promise<number> {
  const t = performance.now();
  await Promise.all(HOOKS.map(h => hookOffWorld(h)));
  return performance.now() - t;
}
