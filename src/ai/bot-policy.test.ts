import { afterEach, expect, it } from 'vitest';
import { fromFen, toLan } from '../rules/setup';
import { legalMoves, type Color } from '../rules/engine';
import { POWERS_BALANCED, setRules } from '../rules/rules';
import { mulberry32 } from '../gauntlet/rng';
import type { BossArchetypeId } from '../gauntlet/types';
import { botSearchOptions, botSeed, Cue, STYLE_BANDS, stylePoints } from './bot-policy';
import { rootFeatures, rootResource } from './bot-features';
import { FEEL_PROFILES, feelSelect } from './feel';
import type { SkillName } from './skill';

afterEach(() => setRules());

const fixtures = [
  ['border-patrol', 'casual', '7k/7p/8/8/8/8/P7/1N4K1', 'Nb1-c3', 'Kg1-h1', 'develop'],
  ['iron-vanguard', 'beginner', '7k/8/8/3nr3/2B5/8/8/5GK1', 'Gf1-g2', 'Bc4xd5', 'wall'],
  ['archer-volley', 'casual', '7k/7p/8/8/3n4/8/3A4/6K1', 'Ad2*d4', 'Kg1-h1', 'shot'],
  ['ogre-phalanx', 'casual', '7k/7p/8/8/3r4/3O4/P7/6K1', 'Od3>d4-d5', 'a2-a3', 'shove'],
  ['frost-warden', 'casual', '4k3/4n2p/8/8/8/8/P7/R5K1', 'Ra1-e1', 'Kg1-h1', 'pin'],
  ['flame-champion', 'casual', '7k/7p/8/8/8/8/1P6/R5K1', 'Ra1-a8', 'Kg1-h1', 'check'],
  ['sky-raider', 'casual', '7k/7p/8/8/8/2N5/P7/6K1', 'Nc3-b5', 'Kg1-h1', 'raid'],
  ['spirit-bastion', 'club', '7k/7p/8/8/8/2N5/P7/4K3', 'Nc3-e2', 'Nc3-b5', 'shelter'],
  ['mud-juggernaut', 'club', '7k/7p/8/8/3r4/3O4/P7/6K1', 'a2-a3', 'Od3>d4-d5', 'pawnMarch'],
  ['shadow-sovereign', 'strong', '4k3/8/q7/1N6/8/8/8/4K3', 'Nb5-c7', 'Nb5-a3', 'royalAttack'],
  [undefined, 'beginner', '7k/8/8/3nr3/2B5/8/8/5GK1', 'Bc4xd5', 'Gf1-g2', 'exchange'],
  [undefined, 'casual', '7k/7p/8/8/8/8/P7/1N4K1', 'Nb1-c3', 'Kg1-h1', 'develop'],
  [undefined, 'club', '4k3/8/q7/1N6/8/8/8/4K3', 'Nb5-c7', 'Nb5-a3', 'royalAttack'],
] satisfies [BossArchetypeId | undefined, SkillName, string, string, string, keyof typeof Cue][];

it.each(fixtures)('recognizes %s / %s cues on both sides and changes the draw', (boss, skill, board, a, b, cue) => {
  setRules({ ...POWERS_BALANCED, kings: [null, null], hands: [[], []] });
  const mirror = (lan: string) => lan.replace(/[1-8]/g, n => String(9 - Number(n)));
  for (const side of [0, 1]) {
    const placement = side ? board.split('/').reverse().join('/').replace(/[a-z]/gi, c =>
      c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()) : board;
    const pos = fromFen(`${placement} ${side ? 'b' : 'w'} - - 0 20`), legal = legalMoves(pos), features = rootFeatures(pos);
    const candidates = [a, b].map(lan => {
      const move = legal.find(m => toLan(pos, m) === (side ? mirror(lan) : lan))!;
      expect(move, lan).toBeDefined();
      const mask = features(move);
      return { move: lan, score: 0, bound: 'exact' as const, style: stylePoints(mask, skill, boss), mask };
    });
    expect(candidates[0].mask & Cue[cue]).toBe(Cue[cue]);
    expect(candidates[1].mask & Cue[cue]).toBe(0);
    expect(candidates[0].style).toBeGreaterThan(candidates[1].style);
    let styled = 0, neutral = 0;
    for (let seed = 0; seed < 1000; seed++) {
      const rows = seed % 2 ? candidates : [...candidates].reverse();
      const profile = { ...FEEL_PROFILES[skill], slip: 0 };
      styled += Number(feelSelect(rows, profile, mulberry32(seed), pos.ply, STYLE_BANDS[skill]).candidate.move === a);
      neutral += Number(feelSelect(rows.map(row => ({ ...row, style: 0 })), profile, mulberry32(seed), pos.ply).candidate.move === a);
    }
    expect(styled).toBeGreaterThan(neutral);
    if (boss === 'iron-vanguard' || boss === 'mud-juggernaut') {
      // Both listed comparisons earn a centre point. Use the legal quiet king move as the zero-style control.
      const quiet = legal.find(m => toLan(pos, m) === (side ? mirror('Kg1-h1') : 'Kg1-h1'))!;
      const quietStyle = stylePoints(features(quiet), skill, boss);
      expect(quietStyle).toBe(0);
      expect(candidates[0].style).toBe(2);
      const profile = { ...FEEL_PROFILES[skill], slip: 0 };
      let lifted = 0;
      for (let seed = 0; seed < 1000; seed++) {
        const pair = [candidates[0], { ...candidates[1], style: quietStyle }];
        if (seed % 2) pair.reverse();
        lifted += Number(feelSelect(pair, profile, mulberry32(seed), pos.ply, STYLE_BANDS[skill]).candidate.move === a);
      }
      expect(lifted - neutral).toBeGreaterThanOrEqual(100);
    } else expect(styled - neutral).toBeGreaterThanOrEqual(100);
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

it('weights +2 versus -2 four to one, preserves raw scores and removes weight outside the band', () => {
  const weighted = [{ move: 'a', score: 0, bound: 'exact', style: 2 }, { move: 'b', score: 0, bound: 'exact', style: -2 }] as const;
  const profile = { ...FEEL_PROFILES.casual, slip: 0 };
  let a = 0;
  for (let seed = 0; seed < 10000; seed++) {
    const choice = feelSelect(weighted, profile, mulberry32(seed), 40, 24);
    a += Number(choice.index === 0);
    expect(choice.loss).toBe(0);
  }
  expect(a / (10000 - a)).toBeGreaterThan(3.6);
  expect(a / (10000 - a)).toBeLessThan(4.4);
  const outside = [{ ...weighted[0], style: 0 }, { ...weighted[1], score: -25 }];
  for (let seed = 0; seed < 100; seed++) {
    expect(feelSelect(outside, profile, mulberry32(seed), 40, 24).index)
      .toBe(feelSelect(outside.map(row => ({ ...row, style: 0 })), profile, mulberry32(seed), 40).index);
  }
  const oneWorse = [{ ...weighted[1] }, { ...weighted[0], score: -1 }];
  expect(feelSelect(oneWorse, FEEL_PROFILES.strong, mulberry32(2)).candidate.move).toBe('b');
});
