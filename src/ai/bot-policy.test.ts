import { afterEach, expect, it } from 'vitest';
import { fromFen, toLan } from '../rules/setup';
import { legalMoves, type Color } from '../rules/engine';
import { KINGS, POWERS_BALANCED, setRules, type KingName } from '../rules/rules';
import { mulberry32 } from '../gauntlet/rng';
import type { BossArchetypeId } from '../gauntlet/types';
import {
  BOSS_STYLES, KING_HOLD_MULTIPLIERS, KING_PRIOR_CP, KING_SIGNATURE, KING_STYLES, STYLE_BUDGET_CP, STYLE_CP, botPersona,
  botSearchOptions, botSeed, Cue, gameBotOptions, isKingName, stylePoints, type CueName,
} from './bot-policy';
import { Game } from '../game';
import { rootFeatures, rootResource } from './bot-features';
import { FEEL_PROFILES, MATE_BOUND, classifyMoveDrop, feelSelect, type ScoredCandidate } from './feel';
import { HOLD_DEFAULT, leafPowers, resetSearchState, search } from './search';
import type { SkillName } from './skill';

afterEach(() => setRules());

const KING_NAMES = Object.keys(KINGS) as KingName[];
/** The three Levels a player picks. They set strength only. */
const LEVELS = ['beginner', 'casual', 'club'] as const satisfies readonly SkillName[];
const PIECES_ONLY = { ...POWERS_BALANCED, kings: [null, null], hands: [[], []] } as const;

const mirrorLan = (lan: string) => lan.replace(/[1-8]/g, n => String(9 - Number(n)));
const mirrorBoard = (board: string) => board.split('/').reverse().join('/').replace(/[a-z]/gi, c =>
  c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase());

/** [King or boss overlay, board (White to move), styled action, plain action, cue of the styled action]. */
const fixtures = [
  ['Spirit', '7k/7p/8/8/8/2N5/P7/4K3', 'Nc3-e2', 'Nc3-b5', 'shelter'],
  ['Shadow', '4k3/8/q7/1N6/8/8/8/4K3', 'Nb5-c7', 'Nb5-a3', 'royalAttack'],
  ['Shadow', '4k3/8/8/R7/8/8/8/4K3', 'Ke1-e2', 'Ke1-f1', 'kingStep'],
  ['Flame', '7k/7p/8/8/8/8/1P6/R5K1', 'Ra1-a8', 'Kg1-h1', 'check'],
  ['Flame', 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R', 'Nf3-d4', 'Bc4-d3', 'threat'],
  ['Frost', '4k3/4n2p/8/8/8/8/P7/R5K1', 'Ra1-e1', 'Kg1-h1', 'pin'],
  ['Frost', '4k3/8/8/R7/8/8/8/4K3', 'Ra5-a7', 'Ra5-b5', 'restrict'],
  ['Mud', '7k/7p/8/8/8/8/P7/6K1', 'a2-a3', 'Kg1-h1', 'pawnMarch'],
  ['Stratus', '7k/7p/8/8/8/2N5/P7/6K1', 'Nc3-b5', 'Kg1-h1', 'raid'],
  ['Stratus', '6k1/7p/8/8/8/2N5/P7/6K1', 'Nc3-a4', 'Nc3-e2', 'flank'],
  ['border-patrol', '7k/7p/8/8/8/8/P7/1N4K1', 'Nb1-c3', 'Kg1-h1', 'develop'],
  ['iron-vanguard', '7k/8/8/3nr3/2B5/8/8/5GK1', 'Gf1-g2', 'Bc4xd5', 'wall'],
  ['archer-volley', '7k/7p/8/8/3n4/8/3A4/6K1', 'Ad2*d4', 'Kg1-h1', 'shot'],
  ['ogre-phalanx', '7k/7p/8/8/3r4/3O4/P7/6K1', 'Od3>d4-d5', 'a2-a3', 'shove'],
] satisfies [KingName | BossArchetypeId, string, string, string, CueName][];

it.each(fixtures)('%s recognizes its cue on both sides and moves the draw at every Level (%s)', (persona, board, a, b, cue) => {
  setRules(PIECES_ONLY);
  const king = isKingName(persona) ? persona : null;
  const overlay = isKingName(persona) ? undefined : persona as BossArchetypeId;
  for (const side of [0, 1]) {
    const pos = fromFen(`${side ? mirrorBoard(board) : board} ${side ? 'b' : 'w'} - - 0 20`);
    const legal = legalMoves(pos), features = rootFeatures(pos);
    const candidates = [a, b].map(lan => {
      const move = legal.find(m => toLan(pos, m) === (side ? mirrorLan(lan) : lan))!;
      expect(move, lan).toBeDefined();
      const mask = features(move);
      return { move: lan, score: 0, bound: 'exact' as const, style: stylePoints(mask, king, overlay), mask };
    });
    expect(candidates[0].mask & Cue[cue]).toBe(Cue[cue]);
    expect(candidates[1].mask & Cue[cue]).toBe(0);
    expect(candidates[0].style).toBeGreaterThan(candidates[1].style);
    for (const skill of LEVELS) {
      let styled = 0, neutral = 0;
      const profile = { ...FEEL_PROFILES[skill], slip: 0 };
      for (let seed = 0; seed < 1000; seed++) {
        const rows = seed % 2 ? candidates : [...candidates].reverse();
        styled += Number(feelSelect(rows, profile, mulberry32(seed), pos.ply).candidate.move === a);
        neutral += Number(feelSelect(rows.map(row => ({ ...row, style: 0 })), profile, mulberry32(seed), pos.ply).candidate.move === a);
      }
      expect(styled - neutral, skill).toBeGreaterThanOrEqual(25);
    }
  }
});

it('sets strength by Level only: each King gets the same clock, depth, margin and principal search', () => {
  for (const skill of [...LEVELS, 'strong'] as const) for (const ply of [2, 38]) {
    const base = botSearchOptions(skill, 7, { ply, timeMs: 5000 });
    expect(base.candidates?.king).toBeUndefined();
    for (const king of KING_NAMES) {
      const plan = botSearchOptions(skill, 7, { ply, timeMs: 5000 }, undefined, king);
      expect(Object.isFrozen(plan.candidates)).toBe(true);
      expect([plan.timeMs, plan.maxDepth]).toEqual([base.timeMs, base.maxDepth]);
      const { king: persona, prior, ...rest } = plan.candidates!;
      expect(persona).toBe(king);
      // The signature prior is the King's, not the Level's: only Fierce with no depth cap carries it.
      expect(prior).toBe(skill === 'club' ? KING_PRIOR_CP[king] : undefined);
      expect(rest).toEqual(base.candidates);
    }
  }
  // No Level profile holds a style term, and the style table holds no Level.
  for (const profile of Object.values(FEEL_PROFILES)) expect(Object.keys(profile).filter(k => /style|cue/i.test(k))).toEqual([]);
  expect(Object.keys(KING_STYLES).sort()).toEqual([...KING_NAMES].sort());

  // The search's principal (its strength) does not depend on the King.
  setRules(PIECES_ONLY);
  const pos = fromFen('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w - - 0 4');
  for (const skill of LEVELS) {
    const principal = (king?: KingName) => {
      resetSearchState();
      const found = search(pos, { ...botSearchOptions(skill, 11, { ply: pos.ply }, undefined, king), maxDepth: 2, timeMs: undefined });
      return [found.shortlist?.principalMove && toLan(pos, found.shortlist.principalMove), found.shortlist?.principalScore, found.depth];
    };
    const plain = principal();
    for (const king of KING_NAMES) expect(principal(king), `${skill} ${king}`).toEqual(plain);
  }
});

it('bounds the style cost by STYLE_BUDGET_CP at every Level', () => {
  expect([STYLE_CP, STYLE_BUDGET_CP]).toEqual([35, 65]);
  for (const skill of [...LEVELS, 'strong'] as const) {
    const profile = { ...FEEL_PROFILES[skill], slip: 0 };
    const rows: ScoredCandidate<string>[] = [
      { move: 'best', score: 0, bound: 'exact', style: 0 },
      { move: 'near', score: -10, bound: 'exact', style: 0 },
      { move: 'over', score: -(STYLE_BUDGET_CP + 1), bound: 'exact', style: 2 },
      { move: 'far', score: -(STYLE_BUDGET_CP + 20), bound: 'exact', style: 2 },
    ];
    for (let seed = 0; seed < 500; seed++) {
      // Style on an action that loses more than the budget changes nothing.
      expect(feelSelect(rows, profile, mulberry32(seed), 40).index, `${skill} ${seed}`)
        .toBe(feelSelect(rows.map(row => ({ ...row, style: 0 })), profile, mulberry32(seed), 40).index);
    }
  }
  // Inside the budget at Focused (t = 30), +1 against -1 is a 2*STYLE_CP (70 cp) swing: exp(70 / 30).
  const weighted = [{ move: 'a', score: 0, bound: 'exact', style: 1 }, { move: 'b', score: 0, bound: 'exact', style: -1 }] as const;
  const profile = { ...FEEL_PROFILES.casual, slip: 0 };
  let a = 0;
  for (let seed = 0; seed < 10000; seed++) {
    const choice = feelSelect(weighted, profile, mulberry32(seed), 40);
    a += Number(choice.index === 0);
    expect(choice.loss).toBe(0);
  }
  const expectedRatio = Math.exp((2 * STYLE_CP) / profile.temperature);
  expect(a / (10000 - a)).toBeGreaterThan(expectedRatio * 0.85);
  expect(a / (10000 - a)).toBeLessThan(expectedRatio * 1.15);
  // Fierce (t = 10) keeps a tighter 30 cp style budget so style picks near-equal moves without bleeding 35+ cp.
  const fierceRows: ScoredCandidate<string>[] = [
    { move: 'best', score: 0, bound: 'exact', style: 0 },
    { move: 'beyondFierceBudget', score: -35, bound: 'exact', style: 2 },
  ];
  const fierce = { ...FEEL_PROFILES.club, slip: 0 };
  for (let seed = 0; seed < 300; seed++) {
    expect(feelSelect(fierceRows, fierce, mulberry32(seed), 40).index)
      .toBe(feelSelect(fierceRows.map(r => ({ ...r, style: 0 })), fierce, mulberry32(seed), 40).index);
  }
  // Temperature 0: style only breaks exact ties.
  const oneWorse = [{ ...weighted[1] }, { ...weighted[0], score: -1 }];
  expect(feelSelect(oneWorse, FEEL_PROFILES.strong, mulberry32(2)).candidate.move).toBe('b');
  const tie = [{ ...weighted[1] }, { ...weighted[0] }];
  expect(feelSelect(tie, FEEL_PROFILES.strong, mulberry32(2))).toMatchObject({ index: 1, reason: 'styleTie' });
});

/** Boards that each King meets: an opening, a rook ending and a knight ending. */
const COMMON_BOARDS = [
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w - - 0 4',
  '4k3/8/8/R7/8/8/8/4K3 w - - 0 20',
  '6k1/7p/8/8/8/2N5/P7/6K1 w - - 0 20',
];

it('gives each of the six Kings a distinct signature preference on common boards', () => {
  // One cue each: every King's favourite is its own signature cue, and no two favourites match.
  const signatures = KING_NAMES.map(k => KING_SIGNATURE[k]);
  expect(new Set(signatures).size).toBe(6);
  for (const king of KING_NAMES) {
    const scored = signatures.map(cue => stylePoints(Cue[cue], king));
    expect(signatures[scored.indexOf(Math.max(...scored))], king).toBe(KING_SIGNATURE[king]);
    expect(KING_STYLES[king][KING_SIGNATURE[king]]).toBe(2);
  }
  // Each pair of Kings ranks the real actions of the common boards differently.
  setRules(PIECES_ONLY);
  const masks = COMMON_BOARDS.flatMap(fen => {
    const pos = fromFen(fen), features = rootFeatures(pos);
    return legalMoves(pos).map(m => features(m));
  });
  const vectors = KING_NAMES.map(k => masks.map(mask => stylePoints(mask, k)).join());
  expect(new Set(vectors).size).toBe(6);
  for (const king of KING_NAMES) expect(masks.some(mask => mask & Cue[KING_SIGNATURE[king]]), king).toBe(true);

  // Equal actions, chosen many times: each King picks actions with its own +2 cues more often than
  // the no-style Bot Brain, at every Level, and clearly more at Focused and Fierce.
  for (const fen of COMMON_BOARDS) {
    const pos = fromFen(fen), features = rootFeatures(pos);
    // Each row's `move` is its cue mask.
    const rows = legalMoves(pos).map(m => ({ move: features(m), score: 0, bound: 'exact' as const }));
    for (const king of KING_NAMES) {
      const loud = (Object.entries(KING_STYLES[king]) as [CueName, number][]).filter(([, w]) => w === 2).reduce((m, [c]) => m | Cue[c], 0);
      const signed = (mask: number) => (mask & loud) !== 0;
      if (!rows.some(row => signed(row.move)) || rows.every(row => signed(row.move))) continue;
      const styledRows = rows.map(row => ({ ...row, style: stylePoints(row.move, king) }));
      for (const skill of LEVELS) {
        const profile = { ...FEEL_PROFILES[skill], slip: 0 };
        let styled = 0, neutral = 0;
        for (let seed = 0; seed < 2000; seed++) {
          styled += Number(signed(feelSelect(styledRows, profile, mulberry32(seed), 40).candidate.move));
          neutral += Number(signed(feelSelect(rows, profile, mulberry32(seed), 40).candidate.move));
        }
        const minLift = skill === 'beginner' ? 1.1 : skill === 'casual' ? 1.3 : 1.5;
        expect(styled / neutral, `${fen} ${king} ${skill}`).toBeGreaterThan(minLift);
      }
    }
  }
});

it('keeps the safety guards under every King and Level: no hung mate, no wasted card, no styled pass', () => {
  for (const king of KING_NAMES) for (const skill of [...LEVELS, 'strong'] as const) {
    const profile = FEEL_PROFILES[skill];
    const loud = stylePoints(Cue[KING_SIGNATURE[king]], king);
    expect(loud).toBe(2);
    const rows: ScoredCandidate<string>[] = [
      { move: 'best', score: 0, bound: 'exact', style: -2 },
      { move: 'hangsMate', score: -MATE_BOUND - 5, bound: 'exact', style: loud },
      { move: 'wastesCard', score: -(profile.cardMargin + 1), bound: 'exact', spends: true, style: loud },
      { move: 'pass', score: 0, bound: 'exact', pass: true, style: loud },
      { move: 'unsure', score: 0, bound: 'upperBound', style: loud },
      { move: 'quiet', score: -5, bound: 'exact', style: loud },
    ];
    for (let seed = 0; seed < 400; seed++) {
      const choice = feelSelect(rows, profile, mulberry32(seed), 40);
      expect(['best', 'quiet'], `${king} ${skill} ${seed}`).toContain(choice.candidate.move);
      const drop = classifyMoveDrop(0, choice.candidate.score, { ...choice.candidate, cardMargin: profile.cardMargin });
      expect(['mateHang', 'cardWaste']).not.toContain(drop);
    }
    // A found forced mate is always played, whatever the style of the rest.
    const mate = [{ move: 'quiet', score: 0, bound: 'exact', style: loud }, { move: 'mate', score: MATE_BOUND + 10, bound: 'exact', style: -2 }] as const;
    for (let seed = 0; seed < 50; seed++) expect(feelSelect(mate, profile, mulberry32(seed), 40)).toMatchObject({ index: 1, reason: 'forcedMate' });
  }
});

it('picks the Bot Brain persona from its own King, else the plain King, and salts the seed with it', () => {
  expect(botPersona({ kings: [null, null] }, 0)).toBe('Spirit');
  expect(botPersona({ kings: [null, null] }, 1)).toBe('Shadow');
  expect(botPersona({ kings: [null, { king: 'Frost', power: 'Freeze' }] }, 1)).toBe('Frost');
  expect(Object.values(BOSS_STYLES).filter(style => Object.keys(style).length).length).toBe(4);
  // Gauntlet non-King bosses keep their pure piece-theme overlay; King bosses inherit their King.
  const plainBoss = new Game('RNBGKBNR', { kings: [null, null], hands: [[], []] });
  const plainOpts = gameBotOptions(plainBoss, 'beginner', undefined, { archetype: 'iron-vanguard', salt: 'g' }).candidates;
  expect(plainOpts).toMatchObject({ archetype: 'iron-vanguard' });
  expect(plainOpts?.king).toBeUndefined();
  const kingBoss = new Game('RNBGKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }], hands: [[], []] });
  expect(gameBotOptions(kingBoss, 'casual', undefined, { archetype: 'frost-warden', salt: 'g', king: 'Frost' }).candidates)
    .toMatchObject({ archetype: 'frost-warden', king: 'Frost' });
  const pos = fromFen('7k/7p/8/8/8/8/P7/1N4K1 w - - 0 20');
  const rules = { kings: [null, null], hands: [[], []] } as const;
  const seeds = KING_NAMES.map(k => botSeed('club', pos, rules, [], 1, undefined, undefined, k));
  expect(new Set([...seeds, botSeed('club', pos, rules, [], 1)]).size).toBe(7);
  expect(() => search(pos, { maxDepth: 1, candidates: { k: 2, margin: 10, skill: 'club', seed: 1, king: 'Mars' as KingName } }))
    .toThrow('Invalid search candidate request');
});

it('scopes King power-hold multipliers to the mover search without leaking global hold state', () => {
  expect(KING_HOLD_MULTIPLIERS).toEqual({
    Spirit: {}, Shadow: {}, Flame: { Strike: 0.6, Haste: 0.6 },
    Frost: { Freeze: 1.4, IceWall: 1.3 }, Mud: { Leap: 1.0 }, Stratus: { Flight: 0.8 },
  });
  setRules({ ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null], hands: [[], []] });
  const pos = fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 20');
  const before = leafPowers(pos).term;
  expect(before).toBe(HOLD_DEFAULT.Freeze);
  // Frost holds Freeze at 1.4x during search (56 cp instead of 40 cp) and restores hold on exit.
  resetSearchState();
  const neutral = search(pos, { maxDepth: 1, candidates: { k: 1, margin: 0, skill: 'strong', seed: 1 } });
  const frost = search(pos, { maxDepth: 1, candidates: { k: 1, margin: 0, skill: 'strong', seed: 1, king: 'Frost' } });
  expect(frost.score - neutral.score).toBe(Math.round(HOLD_DEFAULT.Freeze * 1.4) - HOLD_DEFAULT.Freeze);
  expect(leafPowers(pos).term).toBe(before);
  // Flame lowers Strike hold to 0.6x (72 cp instead of 120 cp) during search and restores hold on exit.
  setRules({ ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Strike' }, null], hands: [[], []] });
  resetSearchState();
  const neutralFlame = search(pos, { maxDepth: 1, candidates: { k: 1, margin: 0, skill: 'strong', seed: 1 } });
  const flame = search(pos, { maxDepth: 1, candidates: { k: 1, margin: 0, skill: 'strong', seed: 1, king: 'Flame' } });
  expect(flame.score - neutralFlame.score).toBe(Math.round(HOLD_DEFAULT.Strike * 0.6) - HOLD_DEFAULT.Strike);
  expect(leafPowers(pos).term).toBe(HOLD_DEFAULT.Strike);
});

it('keeps the Reaver capture-and-step reply safe under every King and Level', () => {
  setRules();
  const pos = fromFen('7k/6b1/4pN2/3r4/8/2V5/8/K7 b - - 0 20');
  for (const king of KING_NAMES) for (const skill of LEVELS) {
    resetSearchState();
    const found = search(pos, { ...botSearchOptions(skill, 3, { ply: pos.ply }, undefined, king), maxDepth: 1, timeMs: undefined });
    expect(toLan(pos, found.move!), `${king} ${skill}`).not.toBe('Bg7xf6');
    expect(found.shortlist?.principalMove && toLan(pos, found.shortlist.principalMove)).toBe('Rd5-a5');
  }
});

it('uses exact opened temperatures, four clocks and a frozen per-action request', () => {
  const skills = ['beginner', 'casual', 'club', 'strong'] as const;
  expect(skills.map(skill => {
    const plan = botSearchOptions(skill, 12, { ply: 2, timeMs: 5000 });
    expect(Object.isFrozen(plan.candidates)).toBe(true);
    return [plan.timeMs, plan.maxDepth, plan.candidates?.margin];
  })).toEqual([[700, 2, 300], [800, 2, 150], [800, undefined, 75], [2500, undefined, 15]]);
  expect(botSearchOptions('strong', 12, { ply: 38, timeMs: 125, maxDepth: 1 })).toMatchObject({
    timeMs: 125, maxDepth: 1, candidates: { margin: 0 },
  });
  expect(botSearchOptions('casual', 12, { maxDepth: 4 }).maxDepth).toBe(2);
  // Only Fierce searches the card takes, and only at its full clock (the gate ran at 800 ms); a depth limit does not change that.
  expect(skills.map(skill => botSearchOptions(skill, 12, { ply: 2 }).cardTakes)).toEqual([undefined, undefined, true, undefined]);
  expect(botSearchOptions('club', 12, { maxDepth: 1 }).cardTakes).toBe(true);
  expect(botSearchOptions('club', 12, { timeMs: 900 }).cardTakes).toBe(true);
  expect(botSearchOptions('club', 12, { timeMs: 799 }).cardTakes).toBeUndefined();
  expect(botSearchOptions('constructor', 12)).toEqual(botSearchOptions('casual', 12));
  const pos = fromFen('7k/7p/8/8/8/8/P7/1N4K1 w - - 0 20');
  const rules = { kings: [null, null], hands: [[], []] } as const;
  const seed = (history: number[], ply = pos.ply, turn: Color = 0) => botSeed('club', { ...pos, ply, turn }, rules, history, 0x100000000);
  expect(new Set([seed([1, 2]), seed([2, 1]), seed([1, 2], 0), seed([0x100000001, 2]), seed([1, 2], pos.ply, 1)]).size).toBe(5);
});

it('groups by the first unspent drawn bit, the native effect, or the shared Mirror bit', () => {
  for (const turn of [0, 1] as const) {
    setRules({ kings: [null, null], hands: [['MirrorB', 'Freeze', 'Flight'], ['MirrorB', 'Freeze', 'Flight']],
      piles: [['Freeze'], ['Freeze']] });
    const pos = { ...fromFen('7k/7p/8/8/8/8/P7/1N4K1 w - - 0 20'), turn,
      drawn: [1, 1] as [number, number], used: [2, 2] as [number, number] };
    const move = { from: 9, to: 9, captures: [], power: 'freeze' as const };
    expect(rootResource(pos, move)).toEqual({ group: `card/${turn}/3`, spends: true });
    expect(rootResource(pos, { ...move, via: 'mirrorb' })).toEqual({ group: `card/${turn}/0`, spends: true });
    expect(rootResource(pos, { ...move, via: 'mirrorb', power: 'flight' })).toEqual({ group: `card/${turn}/0`, spends: true });
    expect(rootResource(pos, { ...move, power: 'haste' })).toBeUndefined();
  }
});
