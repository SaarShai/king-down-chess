/**
 * The game configuration gives the same values as the surface code it replaced. Each `old*` function below is a frozen
 * copy of the code before the delegation (git show of the parent commit); it calls no delegated export, so a later
 * change of the configuration shows here as a failure, not as a silent move of all three surfaces.
 */
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../sim/rng';
import type { SkillName } from '../ai/skill';
import { PRODUCT_EVALUATORS } from '../ai/eval';
import { GameRules } from '../game-rules';
import { DEFAULT_RULES, KINGS, POWERS_BALANCED, RULES_2017, RULES_2021, parseKings, type CardName, type KingChoice, type KingName, type PowerName, type Rules } from './rules';
import { CLASSIC_CHESS, POOL, drawProductBackRank, shuffle } from './setup';
import { ALWAYS_ON_POWERS, FAIR_BAND as REGISTRY_FAIR_BAND, RELEASED_DEAL } from './registry';
import { CANON, SURFACES, gameConfig, type LevelName, type Surface } from './game-config';
import { DEAL_CARDS, DEFAULT_DEAL, FAIR_BAND_CARDS, dealPool } from '../content/cards';
import { hasCards, hasPowers, rulesOf, typeOfFlags, SKILLS, type GameType } from '../interface/play/saved';
import { DEFAULT_OPTIONS as PLAY_OPTIONS, dealArmy, kingChoices, poolLetters, rulesFor, shownKing } from '../interface/play/new-game';
import { ALWAYS_ON as MATCH_ALWAYS_ON, DEFAULT_OPTIONS, RANKED_OPTIONS, countedPool, defaultChoice, draw, setupAdmission, type Draw, type Options } from '../match/setup';
import { ALWAYS_ON as LAB_ALWAYS_ON, FAIR_BAND as LAB_FAIR_BAND, SHIPPED_POOL } from '../balance/lab2/types';
import { BASE_RULES, drawProductArmy, pairDraw } from '../balance/lab2/contexts';

const SEEDS = Array.from({ length: 150 }, (_, i) => 1 + i * 7919);
const MODES: readonly GameType[] = ['pieces', 'powers', 'cards', 'both'];
const play = gameConfig('play'), match = gameConfig('match'), lab = gameConfig('lab');
/** Two equal-seeded streams: the value and the next draw must agree, so the rng order is the same too. */
function same<T>(seed: number, fresh: (rng: () => number) => T, old: (rng: () => number) => T): void {
  const a = mulberry32(seed), b = mulberry32(seed);
  const x = fresh(a), y = old(b);
  expect(x).toStrictEqual(y);
  expect(JSON.stringify(x)).toBe(JSON.stringify(y));
  expect(a()).toBe(b());
}

/* ---- frozen copies of the old code ---- */

const OLD_FAIR = ['Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift'] as const;
const OLD_ALWAYS_ON: readonly PowerName[] = ['HolyLight', 'Mercy', 'DeathTouch', 'Darkness', 'March'];
const OLD_LAB_ALWAYS_ON = ['Spirit:HolyLight', 'Spirit:Mercy', 'Shadow:DeathTouch', 'Shadow:Darkness', 'Mud:March'] as const;
const OLD_SHIPPED_POOL = 'QOLRRBBNNAAGMMS';
const OLD_BASE_RULES: Readonly<Partial<Rules>> = Object.freeze({ ...POWERS_BALANCED, archerShots: 'far2', guardNextToKing: true });
function oldDealPool(pool: readonly CardName[], marchEligible: boolean): readonly CardName[] {
  return marchEligible && pool.length > 4 ? pool.filter(card => card !== 'March') : pool;
}
// src/interface/play/saved.ts
const oldHasPowers = (type: GameType) => type === 'powers' || type === 'both';
const oldHasCards = (type: GameType) => type === 'cards' || type === 'both';
const oldTypeOfFlags = (powers: boolean, cards: boolean): GameType => powers ? cards ? 'both' : 'powers' : cards ? 'cards' : 'pieces';
const oldRulesOf = (type: GameType, kings: Rules['kings'], hands: Rules['hands']): Partial<Rules> =>
  type === 'pieces' ? { kings: [null, null], hands: [[], []] } : { ...POWERS_BALANCED, kings: oldHasPowers(type) ? kings : [null, null], hands: oldHasCards(type) ? hands : [[], []] };
// src/interface/play/new-game.ts
const oldKingChoices = (setup: GameType): KingChoice[] => !oldHasPowers(setup) ? [] :
  (Object.entries(KINGS) as [KingName, readonly PowerName[]][]).flatMap(([king, powers]) => powers.filter(power => !oldHasCards(setup) || OLD_ALWAYS_ON.includes(power)).map(power => ({ king, power })));
function oldRandomKing(setup: GameType, random: () => number): KingChoice {
  const legal = oldKingChoices(oldHasCards(setup) ? 'both' : 'powers'), kings = [...new Set(legal.map(c => c.king))];
  const king = kings[Math.floor(random() * kings.length)], powers = legal.filter(c => c.king === king);
  return powers[Math.floor(random() * powers.length)];
}
function oldShownKing(setup: GameType, preferred: KingChoice | null): KingChoice {
  const choices = oldKingChoices(oldHasCards(setup) ? 'both' : 'powers');
  return choices.find(c => c.king === preferred?.king && c.power === preferred.power)
    ?? choices.find(c => c.king === preferred?.king) ?? { king: 'Spirit', power: 'Mercy' };
}
type PlayDeal = { cardPool: readonly CardName[]; king: KingChoice | null; opponentKing?: KingChoice };
function oldRulesFor(setup: GameType, random: () => number, options: PlayDeal, player: 0 | 1): Partial<Rules> {
  if (setup === 'pieces') return oldRulesOf('pieces', [null, null], [[], []]);
  const pick = () => oldRandomKing(setup, random);
  const mine = oldHasPowers(setup) ? oldShownKing(setup, options.king) : null;
  const dealt: [KingChoice | null, KingChoice | null] = oldHasPowers(setup) ? [pick(), pick()] : [null, null];
  if (mine) dealt[player] = mine;
  if (mine && options.opponentKing) dealt[player ^ 1] = oldShownKing(setup, options.opponentKing);
  const hand = oldHasCards(setup) ? shuffle([...oldDealPool(options.cardPool, dealt.some(k => k?.power === 'March'))], random).slice(0, 4) : [];
  return oldRulesOf(setup, dealt, [hand, hand]);
}
// src/match/setup.ts
function oldDraw(o: Options, rng: () => number): Draw {
  const army = o.classic ? CLASSIC_CHESS : new GameRules().randomBackRank(rng, o.fairy ? countedPool(o) : 'QRRBBNN');
  return { army, hand: o.cards ? shuffle([...oldDealPool(o.cardPool, o.kingPowers)], rng).slice(0, 4) : [] };
}
const oldAdmissionKings = (o: Options): KingChoice[] => o.kingPowers ? Object.entries(KINGS).flatMap(([king, powers]) => powers.filter(power => !o.cards || OLD_ALWAYS_ON.includes(power)).map(power => ({ king: king as KingChoice['king'], power }))) : [];
function oldArrangementError(row: string, army: string, admission: { bishopsOpposite: boolean; guardAdjacent: boolean }): string | null {
  if ([...row].sort().join('') !== [...army].sort().join('')) return 'Use the same pieces as the lineup.';
  const bishops = [...row].flatMap((p, i) => (p === 'B' ? [i] : []));
  if (admission.bishopsOpposite && bishops.length === 2 && (bishops[0] + bishops[1]) % 2 === 0) return 'Bishops must stand on opposite colours.';
  if (admission.guardAdjacent && row.includes('G') && Math.abs(row.indexOf('G') - row.indexOf('K')) !== 1) return 'The guard must stand next to the king.';
  return null;
}
function oldDefaultChoice(o: Options, d: Draw, seat: 0 | 1, rng: () => number, computer: boolean) {
  const admission = { arrangement: o.arrangement, bishopsOpposite: true, guardAdjacent: true };
  const king: KingChoice | null = !o.kingPowers ? null : seat === 0 ? { king: 'Spirit', power: 'Mercy' } : { king: 'Shadow', power: 'Darkness' };
  let order = d.army;
  if (admission.arrangement && computer) do order = shuffle([...d.army], rng).join(''); while (oldArrangementError(order, d.army, admission));
  return { king, order };
}
// src/match/worker.ts create()
type Setup = { preset?: string; kings?: string; classic?: boolean; hand?: CardName[] };
function oldWorkerRules(s: Setup): Partial<Rules> {
  const kings = s.kings !== undefined ? parseKings(s.kings) : undefined;
  const preset = s.preset === '2017' ? RULES_2017 : s.preset === '2021' ? RULES_2021 : undefined;
  const hands = [s.hand ?? [], s.hand ?? []] as const;
  return { ...(kings?.some(Boolean) || s.hand?.length ? POWERS_BALANCED : {}), ...preset, ...(kings ? { kings } : {}), ...(s.classic ? { classicChess: true } : {}), hands };
}
// src/online/launch.ts fresh()
function oldLaunchRules(setup: Setup): Partial<Rules> {
  const kings = parseKings(setup.kings ?? 'none,none');
  return { ...DEFAULT_RULES, ...(kings.some(Boolean) || setup.hand?.length ? POWERS_BALANCED : {}), ...(setup.preset === '2017' ? RULES_2017 : setup.preset === '2021' ? RULES_2021 : {}), kings,
    ...(setup.classic && { classicChess: true }), hands: [setup.hand ?? [], setup.hand ?? []] as const };
}
// src/balance/lab2/contexts.ts
function oldPairDraw(seed: number, p: number) {
  let h = 0x811c9dc5;
  for (const ch of `lab2|${seed}|${p}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  const rng = mulberry32(h >>> 0);
  const backRank = drawProductBackRank(rng, OLD_SHIPPED_POOL, { ...DEFAULT_RULES, ...OLD_BASE_RULES });
  const deal: CardName[] = [...OLD_FAIR];
  for (let i = deal.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deal[i], deal[j]] = [deal[j], deal[i]]; }
  const king = OLD_LAB_ALWAYS_ON[Math.floor(rng() * OLD_LAB_ALWAYS_ON.length)];
  return { backRank, seed: Math.floor(rng() * 2 ** 32), deal, king };
}

/* ---- tests ---- */

type Equal<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false;

describe('CANON', () => {
  it('holds the shared facts, frozen', () => {
    expect(Object.isFrozen(CANON)).toBe(true);
    expect(CANON.pool).toBe(POOL);
    expect(CANON.classicArmy).toBe(CLASSIC_CHESS);
    expect(CANON.fairBand).toBe(REGISTRY_FAIR_BAND);
    expect([...CANON.fairBand]).toEqual(OLD_FAIR);
    expect(CANON.releasedDeal).toBe(RELEASED_DEAL);
    expect([...CANON.alwaysOn]).toEqual(OLD_ALWAYS_ON);
    expect(CANON.alwaysOn).toBe(ALWAYS_ON_POWERS);
    expect(CANON.seatKings).toEqual([{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }]);
    expect(CANON.baseRules).toBe(POWERS_BALANCED);
    expect(JSON.stringify(CANON.labRules)).toBe(JSON.stringify(OLD_BASE_RULES));
    expect([...CANON.modes]).toEqual(MODES);
  });
  it('names the same levels as the engine', () => {
    const level: Equal<LevelName, SkillName> = true, listed: Equal<(typeof CANON.levels)[number], SkillName> = true;
    expect([level, listed]).toEqual([true, true]);
    expect(new Set(CANON.levels).size).toBe(4);
  });
  it('keeps the new piece letters of the product draw', () => {
    // drawProductBackRank wants two of these types: a pool with one new type draws freely.
    for (const seed of SEEDS.slice(0, 40)) {
      const army = drawProductBackRank(mulberry32(seed), CANON.pool);
      expect(new Set([...army].filter(l => CANON.newTypes.includes(l))).size).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the Play page delegates to the play config', () => {
  it('builds the same rules for the four modes', () => {
    for (const mode of MODES) for (const seed of SEEDS.slice(0, 30)) {
      const rng = mulberry32(seed), kings: Rules['kings'] = [oldRandomKing('powers', rng), oldRandomKing('both', rng)];
      const hand = shuffle([...DEAL_CARDS], rng).slice(0, 4), hands: Rules['hands'] = [hand, hand];
      expect(rulesOf(mode, kings, hands)).toStrictEqual(oldRulesOf(mode, kings, hands));
      expect(JSON.stringify(rulesOf(mode, kings, hands))).toBe(JSON.stringify(oldRulesOf(mode, kings, hands)));
    }
    for (const powers of [false, true]) for (const cards of [false, true]) expect(typeOfFlags(powers, cards)).toBe(oldTypeOfFlags(powers, cards));
    for (const mode of MODES) expect([hasPowers(mode), hasCards(mode)]).toEqual([oldHasPowers(mode), oldHasCards(mode)]);
  });
  it('lists the same kings', () => {
    for (const mode of MODES) expect(kingChoices(mode)).toStrictEqual(oldKingChoices(mode));
    for (const surface of ['play', 'match', 'lab'] as Surface[]) for (const mode of MODES) expect(gameConfig(surface).kingChoices(mode)).toStrictEqual(oldKingChoices(mode));
  });
  it('deals the same hands, with and without a March king', () => {
    const march: KingChoice = { king: 'Mud', power: 'March' }, mercy: KingChoice = { king: 'Spirit', power: 'Mercy' };
    const deals: PlayDeal[] = [
      PLAY_OPTIONS, { cardPool: DEAL_CARDS, king: march }, { cardPool: DEAL_CARDS, king: mercy, opponentKing: march },
      { cardPool: DEAL_CARDS, king: mercy }, { cardPool: ['March', 'Freeze', 'Strike', 'Burn'], king: march }, { cardPool: FAIR_BAND_CARDS, king: null },
    ];
    for (const mode of MODES) for (const options of deals) for (const player of [0, 1] as const) for (const seed of SEEDS.slice(0, 25))
      same(seed, rng => rulesFor(mode, rng, options, player), rng => oldRulesFor(mode, rng, options, player));
    // A dealt March king takes March out of the deal; the same pool without one keeps it.
    for (const seed of SEEDS) {
      same(seed, rng => play.dealHand(DEAL_CARDS, { kings: [march, null] }, rng), rng => shuffle([...oldDealPool(DEAL_CARDS, true)], rng).slice(0, 4));
      same(seed, rng => play.dealHand(DEAL_CARDS, { kings: [mercy, null] }, rng), rng => shuffle([...oldDealPool(DEAL_CARDS, false)], rng).slice(0, 4));
    }
  });
  it('draws the same army and shows the same default king', () => {
    for (const seed of SEEDS) {
      same(seed, rng => dealArmy(undefined, rng), rng => drawProductBackRank(rng, poolLetters(PLAY_OPTIONS.pool, PLAY_OPTIONS.seconds)));
      same(seed, rng => dealArmy(['Q', 'R', 'B', 'N', 'A'], rng, ['R']), rng => drawProductBackRank(rng, 'QRRBNA'));
    }
    expect(PLAY_OPTIONS.king).toEqual({ king: 'Spirit', power: 'Mercy' });
    for (const mode of MODES) expect(shownKing(mode, null)).toEqual(oldShownKing(mode, null));
  });
  it('keeps the page levels on the play skills', () => {
    expect(Object.values(SKILLS)).toEqual(SURFACES.play.levels);
    expect(SKILLS.casual).toBe(SURFACES.play.firstLevel);
  });
});

describe('the Match setup delegates to the match config', () => {
  const variants: Options[] = [
    DEFAULT_OPTIONS, RANKED_OPTIONS,
    { ...DEFAULT_OPTIONS, cards: true, cardPool: DEAL_CARDS },
    { ...DEFAULT_OPTIONS, cards: true, kingPowers: true, cardPool: DEAL_CARDS },
    { ...DEFAULT_OPTIONS, cards: true, kingPowers: true, cardPool: ['March', 'Freeze', 'Strike', 'Burn'] },
    { ...DEFAULT_OPTIONS, fairy: false, arrangement: false },
    { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true, cards: true },
    { ...DEFAULT_OPTIONS, single: ['R', 'B'] },
  ];
  it('draws the same army and hand', () => {
    for (const o of variants) for (const seed of SEEDS.slice(0, 60)) same(seed, rng => draw(o, rng), rng => oldDraw(o, rng));
  });
  it('admits the same kings and gives the same default choices', () => {
    expect(MATCH_ALWAYS_ON).toEqual(OLD_ALWAYS_ON);
    for (const o of [...variants, { ...DEFAULT_OPTIONS, kingPowers: true }]) {
      expect(setupAdmission(o).kings).toStrictEqual(oldAdmissionKings(o));
      for (const seat of [0, 1] as const) for (const computer of [false, true]) for (const seed of SEEDS.slice(0, 10)) {
        const d = oldDraw(o, mulberry32(seed));
        same(seed + 1, rng => defaultChoice(o, d, seat, rng, computer), rng => oldDefaultChoice(o, d, seat, rng, computer));
      }
    }
  });
  const setups: Setup[] = [];
  for (const kings of [undefined, 'none,none', 'Spirit:Mercy,none', 'Spirit:Mercy,Shadow:Darkness', 'Frost:Freeze,Flame:Haste'])
    for (const hand of [undefined, [], ['Freeze', 'Strike', 'Burn', 'Control']] as (CardName[] | undefined)[])
      for (const preset of [undefined, 'current', '2017', '2021']) for (const classic of [undefined, false, true]) setups.push({ kings, hand, preset, classic });
  it('composes the worker rules the same way', () => {
    for (const s of setups) {
      const kings = s.kings !== undefined ? parseKings(s.kings) : undefined;
      const fresh = match.baseRules(kings, s.hand, s.preset, { classic: s.classic });
      expect(fresh).toStrictEqual(oldWorkerRules(s));
      expect(JSON.stringify(structuredClone(fresh))).toBe(JSON.stringify(structuredClone(oldWorkerRules(s))));
    }
  });
  it('composes the online launch rules the same way', () => {
    for (const s of setups) {
      const fresh = match.baseRules(parseKings(s.kings ?? 'none,none'), s.hand, s.preset, { classic: s.classic, defaults: true });
      expect(fresh).toStrictEqual(oldLaunchRules(s));
      expect(JSON.stringify(fresh)).toBe(JSON.stringify(oldLaunchRules(s)));
    }
  });
});

describe('the Lab delegates to the lab config', () => {
  it('keeps its base rules, pool, cards and always-on kings', () => {
    expect(BASE_RULES).toStrictEqual(OLD_BASE_RULES);
    expect(JSON.stringify(BASE_RULES)).toBe(JSON.stringify(OLD_BASE_RULES));
    expect(SHIPPED_POOL).toBe(OLD_SHIPPED_POOL);
    expect([...LAB_FAIR_BAND]).toEqual(OLD_FAIR);
    expect([...LAB_ALWAYS_ON]).toEqual(OLD_LAB_ALWAYS_ON);
    const kingOf = (power: PowerName) => (Object.keys(KINGS) as KingName[]).find(k => KINGS[k].includes(power));
    expect(CANON.alwaysOn.map(p => `${kingOf(p)}:${p}`)).toEqual([...LAB_ALWAYS_ON]);
  });
  it('draws the same armies, deals and kings', () => {
    for (const seed of [1, 7, 2026]) for (let p = 0; p < 50; p++) expect(pairDraw(seed, p)).toStrictEqual(oldPairDraw(seed, p));
    for (const seed of SEEDS) same(seed, drawProductArmy, rng => drawProductBackRank(rng, OLD_SHIPPED_POOL, { ...DEFAULT_RULES, ...OLD_BASE_RULES }));
    expect(lab.dealPool(LAB_FAIR_BAND, { powers: true, kings: [{ king: 'Mud', power: 'March' }, null] })).toBe(LAB_FAIR_BAND);
  });
});

describe('content/cards', () => {
  it('keeps the fair band and the March filter', () => {
    expect([...FAIR_BAND_CARDS]).toEqual(OLD_FAIR);
    expect(DEFAULT_DEAL).toBe(FAIR_BAND_CARDS);
    for (const pool of [DEAL_CARDS, FAIR_BAND_CARDS, ['March', 'Freeze', 'Strike', 'Burn'], ['March', 'Freeze', 'Strike', 'Burn', 'Leap']] as (readonly CardName[])[])
      for (const eligible of [false, true]) expect(dealPool(pool, eligible)).toStrictEqual(oldDealPool(pool, eligible));
  });
});

describe('SURFACES', () => {
  it('states the drift between the surfaces', () => {
    const cell = (s: Surface, field: string): string => {
      const v = SURFACES[s][field as keyof (typeof SURFACES)['play']];
      if (field === 'armyRules') return v === DEFAULT_RULES ? 'DEFAULT_RULES' : JSON.stringify(v) === JSON.stringify({ ...DEFAULT_RULES, ...CANON.labRules }) ? 'DEFAULT_RULES+labRules' : '?';
      if (field === 'levels') return (v as readonly string[]).join(',') || '-';
      if (field === 'search') { const b = v as { depth: number | null; timeMs: number | null }; return `depth ${b.depth ?? '-'}, ms ${b.timeMs ?? '-'}`; }
      return String(v);
    };
    expect([PRODUCT_EVALUATORS.browser, PRODUCT_EVALUATORS.match]).toEqual([SURFACES.play.evaluator, SURFACES.match.evaluator]);
    const fields = Object.keys(SURFACES.play);
    expect(Object.keys(SURFACES.match)).toEqual(fields);
    expect(Object.keys(SURFACES.lab)).toEqual(fields);
    expect(fields.map(f => `${f}: ${(['play', 'match', 'lab'] as Surface[]).map(s => cell(s, f)).join(' | ')}`)).toMatchInlineSnapshot(`
      [
        "evaluator: residual | linear | linear",
        "firstLevel: beginner | club | null",
        "levels: beginner,casual,club | beginner,casual,club,strong | -",
        "twoNewTypes: true | false | true",
        "marchOut: march-king | powers | never",
        "armyRules: DEFAULT_RULES | DEFAULT_RULES | DEFAULT_RULES+labRules",
        "search: depth -, ms - | depth -, ms 2500 | depth 3, ms -",
      ]
    `);
  });
});
