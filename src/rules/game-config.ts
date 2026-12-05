/**
 * The game configuration (docs/specs/rule-registry/spec.md): one source for the deals, the modes, the kings and the
 * evaluator defaults of the three surfaces, the Play page, the Match setup and the Lab.
 *
 * `CANON` holds the facts that all three share. `SURFACES` holds each difference that exists in the code today, as a
 * named field: a change there changes a surface's behaviour, so it is an owner decision, not a clean-up.
 * `gameConfig(surface)` gives pure functions; each one gives the same value, and draws the rng in the same order, as
 * the surface code that now delegates to it (`game-config.test.ts` holds each one to a frozen copy of the old code).
 *
 * No import from `src/ai`, `src/sim`, `src/match`, `src/interface` or `src/content`: each surface imports this module,
 * and the Play page loads it with its first chunk.
 */
import { DEFAULT_RULES, KINGS, POWERS_BALANCED, RULES_2017, RULES_2021, type CardName, type KingChoice, type KingName, type PowerName, type Rules } from './rules';
import { CLASSIC_CHESS, POOL, drawProductBackRank, randomBackRank, shuffle } from './setup';
import { ALWAYS_ON_POWERS, FAIR_BAND, RELEASED_DEAL } from './registry';

/** The four games: the base game (Pieces) with or without king powers and with or without cards. */
export type GameMode = 'pieces' | 'powers' | 'cards' | 'both';
/** The engine's skill names. The test holds this union equal to `SkillName` of `src/ai/skill.ts`: rules/ does not import ai/. */
export type LevelName = 'beginner' | 'casual' | 'club' | 'strong';
export type EvaluatorName = 'linear' | 'residual';
export type Surface = 'play' | 'match' | 'lab';
/** The deal drops March: when a dealt king has the March power, when king powers are on, or never. */
export type MarchOut = 'march-king' | 'powers' | 'never';

/** The lab's shipped game: the balanced power readings, the far2 Archer and the Guard next to its king. Key order is part of the lab's spec digest. */
const LAB_RULES: Readonly<Partial<Rules>> = Object.freeze({ ...POWERS_BALANCED, archerShots: 'far2', guardNextToKing: true });

/** The facts that the three surfaces share. */
export const CANON = Object.freeze({
  /** The draw pool of a random back rank: 7 of these 15 join the king. */
  pool: POOL,
  classicArmy: CLASSIC_CHESS,
  /** The draw pool with the new pieces off. */
  chessPool: 'QRRBBNN',
  /** The new piece letters; the product draw wants two different ones (`drawProductBackRank`). */
  newTypes: 'ALGMSO',
  handSize: 4,
  /** The eleven cards of the strict fair band, in deal order: the default deal. */
  fairBand: FAIR_BAND,
  /** The 21 released cards, in deal order. */
  releasedDeal: RELEASED_DEAL,
  /** The king powers with no uses under `POWERS_BALANCED`: the only ones a hand allows. */
  alwaysOn: ALWAYS_ON_POWERS,
  /** The king of each seat that makes no choice: Spirit with Mercy for White, Shadow with Darkness for Black. */
  seatKings: Object.freeze([
    Object.freeze({ king: 'Spirit', power: 'Mercy' }),
    Object.freeze({ king: 'Shadow', power: 'Darkness' }),
  ] as const),
  modes: Object.freeze(['pieces', 'powers', 'cards', 'both'] as const),
  levels: Object.freeze(['beginner', 'casual', 'club', 'strong'] as const),
  baseRules: POWERS_BALANCED,
  labRules: LAB_RULES,
} as const);

/** The search of one bot move when a level is set. Null: the level's own plan (`skillPlan`) decides. */
export interface SearchBudget { readonly depth: number | null; readonly timeMs: number | null }

/** The differences between the surfaces. Each field is a fact of the code today; the comment names its source. */
export interface SurfaceProfile {
  /** The default evaluator (`PRODUCT_EVALUATORS` of `ai/eval.ts`; the lab: `sides` of `lab2/contexts.ts`, per arm). */
  readonly evaluator: EvaluatorName;
  /** The skill of a first game, or null with no levels. */
  readonly firstLevel: LevelName | null;
  /** The skills that the surface offers, weakest first. */
  readonly levels: readonly LevelName[];
  /** The army draw wants two different new piece types when the pool has them (`drawProductBackRank`). */
  readonly twoNewTypes: boolean;
  readonly marchOut: MarchOut;
  /** The rules of the army draw: the bishops and the Guard checks. */
  readonly armyRules: Readonly<Rules>;
  readonly search: SearchBudget;
}

export const SURFACES: Readonly<Record<Surface, SurfaceProfile>> = Object.freeze({
  // Play page: eval.ts PRODUCT_EVALUATORS.browser; main.ts first page level 'casual' = skill 'beginner' (saved.ts SKILLS);
  // new-game.ts dealArmy and rulesFor; skillPlan sets the time and no depth cap.
  play: Object.freeze({
    evaluator: 'residual', firstLevel: 'beginner', levels: Object.freeze(['beginner', 'casual', 'club'] as const),
    twoNewTypes: true, marchOut: 'march-king', armyRules: DEFAULT_RULES, search: Object.freeze({ depth: null, timeMs: null }),
  }),
  // Match: eval.ts PRODUCT_EVALUATORS.match; service.ts level 'club' (online/launch.ts reads 'casual' for a solo save);
  // worker.ts LEVELS; setup.ts draw (randomBackRank under new GameRules()); service.ts chooseMove with 2500 ms.
  match: Object.freeze({
    evaluator: 'linear', firstLevel: 'club', levels: Object.freeze(['beginner', 'casual', 'club', 'strong'] as const),
    twoNewTypes: false, marchOut: 'powers', armyRules: DEFAULT_RULES, search: Object.freeze({ depth: null, timeMs: 2500 }),
  }),
  // Lab: lab2/contexts.ts sides ('linear' unless an arm names one), drawProductArmy and pairDraw; campaign.ts depth 3.
  lab: Object.freeze({
    evaluator: 'linear', firstLevel: null, levels: Object.freeze([] as const),
    twoNewTypes: true, marchOut: 'never', armyRules: Object.freeze({ ...DEFAULT_RULES, ...LAB_RULES }), search: Object.freeze({ depth: 3, timeMs: null }),
  }),
});

/** What the March filter of a deal reads: the dealt kings (Play) or the king-powers switch (Match). */
export interface DealContext { readonly kings?: readonly (KingChoice | null)[]; readonly powers?: boolean }

/** Keep four choices when March is the fourth card. */
export const withoutMarch = (pool: readonly CardName[], marchEligible: boolean): readonly CardName[] =>
  marchEligible && pool.length > 4 ? pool.filter(card => card !== 'March') : pool;

export const hasPowers = (mode: GameMode): boolean => mode === 'powers' || mode === 'both';
export const hasCards = (mode: GameMode): boolean => mode === 'cards' || mode === 'both';
export const modeOf = (powers: boolean, cards: boolean): GameMode => powers ? cards ? 'both' : 'powers' : cards ? 'cards' : 'pieces';
const presetRules = (preset: string | undefined): Readonly<Rules> | undefined => preset === '2017' ? RULES_2017 : preset === '2021' ? RULES_2021 : undefined;
const alwaysOn: readonly PowerName[] = ALWAYS_ON_POWERS;

/** The pure functions of one surface. The caller passes the rng, so a seeded run stays repeatable. */
export interface GameConfig {
  readonly surface: Surface;
  readonly profile: SurfaceProfile;
  readonly canon: typeof CANON;
  modeOf(powers: boolean, cards: boolean): GameMode;
  hasPowers(mode: GameMode): boolean;
  hasCards(mode: GameMode): boolean;
  /** The rules of a game of this mode with these kings and hands (the Play page's `rulesOf`). */
  rules(mode: GameMode, kings: Rules['kings'], hands: Rules['hands']): Partial<Rules>;
  /**
   * The rules of a set-up game: the balanced readings for a hand or a powered king, then an older preset, the kings,
   * Classic and the shared hand. `kings` undefined leaves the key out (the Match worker); `defaults` starts from
   * `DEFAULT_RULES` (online/launch.ts).
   */
  baseRules(kings: Rules['kings'] | undefined, hand: CardName[] | undefined, preset?: string, options?: { classic?: boolean; defaults?: boolean }): Partial<Rules>;
  /** Every king and power that a game of this mode can deal: with cards, only the always-on powers. */
  kingChoices(mode: GameMode): KingChoice[];
  marchEligible(context: DealContext): boolean;
  dealPool(cardPool: readonly CardName[], context: DealContext): readonly CardName[];
  /** The whole deal pool, shuffled. */
  dealOrder(cardPool: readonly CardName[], context: DealContext, rng: () => number): CardName[];
  /** The shared hand: the first `handSize` cards of `dealOrder`. */
  dealHand(cardPool: readonly CardName[], context: DealContext, rng: () => number): CardName[];
  /** A back rank of 8 letters, the king included. */
  drawArmy(rng: () => number, pool?: string, rules?: Readonly<Rules>): string;
  /** A fresh copy of the seat's default king. */
  seatKing(seat: 0 | 1): KingChoice;
}

function build(surface: Surface): GameConfig {
  const profile = SURFACES[surface];
  const marchEligible = (context: DealContext): boolean =>
    profile.marchOut === 'march-king' ? !!context.kings?.some(k => k?.power === 'March') : profile.marchOut === 'powers' ? !!context.powers : false;
  const dealPool = (cardPool: readonly CardName[], context: DealContext) => withoutMarch(cardPool, marchEligible(context));
  const dealOrder = (cardPool: readonly CardName[], context: DealContext, rng: () => number) => shuffle([...dealPool(cardPool, context)], rng);
  return Object.freeze({
    surface, profile, canon: CANON, modeOf, hasPowers, hasCards,
    rules: (mode: GameMode, kings: Rules['kings'], hands: Rules['hands']): Partial<Rules> =>
      mode === 'pieces' ? { kings: [null, null], hands: [[], []] } : { ...POWERS_BALANCED, kings: hasPowers(mode) ? kings : [null, null], hands: hasCards(mode) ? hands : [[], []] },
    baseRules: (kings: Rules['kings'] | undefined, hand: CardName[] | undefined, preset?: string, options: { classic?: boolean; defaults?: boolean } = {}): Partial<Rules> => ({
      ...(options.defaults ? DEFAULT_RULES : {}), ...(kings?.some(Boolean) || hand?.length ? POWERS_BALANCED : {}), ...presetRules(preset),
      ...(kings ? { kings } : {}), ...(options.classic ? { classicChess: true } : {}), hands: [hand ?? [], hand ?? []] as const,
    }),
    kingChoices: (mode: GameMode): KingChoice[] => !hasPowers(mode) ? [] :
      (Object.entries(KINGS) as [KingName, readonly PowerName[]][]).flatMap(([king, powers]) => powers.filter(power => !hasCards(mode) || alwaysOn.includes(power)).map(power => ({ king, power }))),
    marchEligible, dealPool, dealOrder,
    dealHand: (cardPool: readonly CardName[], context: DealContext, rng: () => number) => dealOrder(cardPool, context, rng).slice(0, CANON.handSize),
    drawArmy: (rng: () => number, pool: string = CANON.pool, rules: Readonly<Rules> = profile.armyRules) =>
      profile.twoNewTypes ? drawProductBackRank(rng, pool, rules) : randomBackRank(rng, pool, rules),
    seatKing: (seat: 0 | 1): KingChoice => ({ ...CANON.seatKings[seat] }),
  });
}

const configs = new Map<Surface, GameConfig>();
/** The configuration of one surface (one frozen object per surface). */
export function gameConfig(surface: Surface): GameConfig {
  let config = configs.get(surface);
  if (!config) configs.set(surface, config = build(surface));
  return config;
}
