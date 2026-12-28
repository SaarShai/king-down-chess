// The bot's tactics and levels: the puzzle suite of the bot bench, the cash-in rule, mates under a
// score band, the level order and the think-time bound.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game';
import { positionKey, repetitionIdentity } from '../rules/position-key';
import { legalMoves, makeMove, status, type Position, type Move } from '../rules/engine';
import { POWERS_BALANCED, setRules, type CardName, type PowerName, type Rules, KINGS, type KingName } from '../rules/rules';
import { fromFen, startPosition, toLan } from '../rules/setup';
import { MATE, probeImmediateMate, resetSearchState, search } from './search';
import { BOSS_STYLES, botSearchOptions } from './bot-policy';
import type { BossArchetypeId } from '../gauntlet/types';
import { setEvaluator } from './eval';
import { skillPlan, type SkillName } from './skill';
import { mulberry32 } from '../sim/rng';

const king = (power: PowerName | null) => power ? { king: (Object.keys(KINGS) as KingName[]).find(k => KINGS[k].includes(power))!, power } : null;
const PIECES: Partial<Rules> = { kings: [null, null], hands: [[], []] };
const powers = (white: PowerName): Partial<Rules> => ({ ...POWERS_BALANCED, kings: [king(white), null], hands: [[], []] });
const card = (c: CardName): Partial<Rules> => ({ ...POWERS_BALANCED, kings: [null, null], hands: [[c], []] });

type Check = { mates: true } | { lan: string } | { re: RegExp } | { not: string } | { noMateIn1: true } | { min: number };
interface Puzzle { id: string; rules: Partial<Rules>; fen: string; check: Check }

/** The bench suite (lane-i-bot/puzzles.mjs): each key holds at depth 5 and at Club's 800 ms. */
const PUZZLES: Puzzle[] = [
  { id: 'mate1-rook-backrank', rules: PIECES, fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20', check: { mates: true } },
  { id: 'mate1-queen', rules: PIECES, fen: '7k/8/6K1/8/8/8/8/1Q6 w - - 0 20', check: { mates: true } },
  { id: 'mate1-archer', rules: PIECES, fen: '7k/5K2/5N2/7A/8/8/8/8 w - - 0 20', check: { mates: true } },
  { id: 'mate1-ogre-shove', rules: PIECES, fen: 'R1O4k/1NgN2pp/8/8/8/8/8/6K1 w - - 0 20', check: { mates: true } },
  { id: 'mate2-queen', rules: PIECES, fen: '7k/8/6K1/8/8/8/8/6Q1 w - - 0 20', check: { min: MATE - 1000 } },
  { id: 'beast-chain-win', rules: { ...PIECES, beastChainMax: 0 }, fen: 'k7/8/5p2/3pp3/2nS4/8/8/6K1 w - - 0 20', check: { lan: 'Sd4xc4xd5xe5xf6' } },
  { id: 'beast-chain-stop', rules: PIECES, fen: 'k7/8/5p2/3pp3/2nS4/8/8/6K1 w - - 0 20', check: { lan: 'Sd4xc4xd5' } },
  { id: 'free-rook', rules: PIECES, fen: '3r3k/8/8/8/8/8/3Q4/4K3 w - - 0 20', check: { lan: 'Qd2xd8' } },
  { id: 'knight-fork', rules: PIECES, fen: '4k3/8/q7/1N6/8/8/8/4K3 w - - 0 20', check: { lan: 'Nb5-c7' } },
  { id: 'archer-shot-black', rules: PIECES, fen: '4k3/8/8/3a4/8/3R4/8/4K3 b - - 0 20', check: { re: /\*d3$/ } },
  { id: 'save-attacked-queen', rules: PIECES, fen: '4k3/8/8/8/8/2n5/8/3QK3 w - - 0 20', check: { min: 500 } },
  { id: 'poisoned-pawn', rules: PIECES, fen: '4k3/3p4/8/8/8/8/3Q4/4K3 w - - 0 20', check: { not: 'Qd2xd7' } },
  { id: 'avoid-archer-snipe', rules: PIECES, fen: '4k3/8/7a/8/5n2/8/3Q4/6K1 w - - 0 20', check: { not: 'Qd2xf4' } },
  { id: 'avoid-beast-chain', rules: PIECES, fen: '7k/8/4s3/3n4/2N5/1B6/8/3R2K1 w - - 0 20', check: { not: 'Rd1xd5' } },
  { id: 'respect-paladin', rules: PIECES, fen: '3l3k/8/8/3n4/8/8/8/3Q2K1 w - - 0 20', check: { not: 'Qd1xd5' } },
  { id: 'stop-backrank-mate', rules: PIECES, fen: 'r5k1/5ppp/8/1N6/8/8/5PPP/6K1 w - - 0 20', check: { noMateIn1: true } },
  { id: 'frost-freeze-mate', rules: powers('Freeze'), fen: '5r1k/6pp/4n3/8/6Q1/8/1B6/6K1 w - - 0 20', check: { lan: '!F:e6' } },
  { id: 'flame-strike-mate', rules: powers('Strike'), fen: '7k/6pp/3P4/3R4/8/8/8/6K1 w - - 0 20', check: { mates: true } },
  { id: 'flame-haste-mate', rules: powers('Haste'), fen: '6rk/6pp/8/8/2N5/8/8/K7 w - - 0 20', check: { min: MATE - 1000 } },
  { id: 'sky-flight-fork', rules: powers('Flight'), fen: '7N/8/8/8/q3k3/8/7P/7K w - - 0 20', check: { lan: 'Nh8~c3' } },
  { id: 'sky-sacrifice-queen', rules: powers('Sacrifice'), fen: '4k3/8/8/8/8/8/P7/4K3 w - - 0 20 lQ', check: { lan: '!S:a2=Q' } },
  { id: 'earth-leap-mate', rules: powers('Leap'), fen: '7k/6pp/8/8/8/8/P7/R5K1 w - - 0 20', check: { mates: true } },
  { id: 'shadow-deathtouch', rules: powers('DeathTouch'), fen: 'k7/7p/8/4K3/4n3/8/P7/8 w - - 0 20', check: { re: /\*e4$/ } },
  { id: 'shadow-darkness-pawn', rules: powers('Darkness'), fen: 'k7/8/8/4n3/4P3/8/8/4K3 w - - 0 20', check: { lan: 'e4xe5' } },
  { id: 'card-freeze-mate', rules: card('Freeze'), fen: '5r1k/6pp/4n3/8/6Q1/8/1B6/6K1 w - - 0 20', check: { lan: '!F:e6' } },
  { id: 'card-strike-mate', rules: card('Strike'), fen: '7k/6pp/3P4/3R4/8/8/8/6K1 w - - 0 20', check: { mates: true } },
  { id: 'card-flight-fork', rules: card('Flight'), fen: '7N/8/8/8/q3k3/8/7P/7K w - - 0 20', check: { lan: 'Nh8~c3' } },
  { id: 'card-sacrifice', rules: card('Sacrifice'), fen: '4k3/8/8/8/8/8/P7/4K3 w - - 0 20 lQ', check: { lan: '!S:a2=Q' } },
  { id: 'card-salvation', rules: card('Salvation'), fen: '4k3/8/8/8/8/8/P7/1N2K3 w - - 0 20 lQ', check: { re: /^Q@[a-h]1!R$/ } },
  { id: 'card-vault', rules: card('Vault'), fen: '4k3/8/r7/8/8/n7/8/R3K3 w - - 0 20', check: { lan: 'Ra1xa6!V' } },
  { id: 'card-burn', rules: card('Burn'), fen: '7k/8/8/3q4/8/8/R7/6K1 w - - 0 20', check: { lan: 'Ra2xd5!N' } },
  { id: 'card-control', rules: card('Control'), fen: '4q2k/6pp/8/8/8/8/8/3RN1K1 w - - 0 20', check: { lan: 'Ne1xe8!O' } },
  { id: 'card-mimic-mate', rules: card('Mimic'), fen: '6rk/6pp/8/8/8/8/8/R4NK1 w - - 0 20', check: { mates: true } },
  { id: 'card-skylift-mate', rules: card('SkyLift'), fen: 'N6k/6pp/8/8/8/8/8/R5K1 w - - 0 20', check: { mates: true } },
  { id: 'card-firewall-fork', rules: card('Firewall'), fen: '1kr5/ppp5/8/8/8/6p1/5n2/K2Q3R w - - 0 20', check: { min: 300 } },
];

function solved(p: Puzzle, pos: Position, m: Move): boolean {
  const c = p.check, after = makeMove(pos, m), lan = toLan(pos, m);
  if ('mates' in c) return status(after) === 'checkmate';
  if ('lan' in c) return lan === c.lan;
  if ('re' in c) return c.re.test(lan);
  if ('not' in c) return lan !== c.not;
  if ('noMateIn1' in c) return !legalMoves(after).some(r => status(makeMove(after, r)) === 'checkmate');
  resetSearchState();
  return search(pos, { maxDepth: 5, rootMoves: [m] }).score >= c.min;
}

/** One move of `level` the way the page plays it (src/interface/play/main.ts), at a fixed depth and a seeded rng. */
function botMove(level: SkillName, pos: Position, depth: number, rng: () => number): Move {
  const { blunder, ...plan } = skillPlan(level, pos.ply);
  resetSearchState();
  const r = search(pos, { ...plan, timeMs: undefined, maxDepth: depth, rng });
  const legal = legalMoves(pos);
  return rng() < blunder ? legal[Math.floor(rng() * legal.length)] : r.move!;
}

beforeEach(() => { setRules(); resetSearchState(); });
afterEach(() => { setRules(); resetSearchState(); setEvaluator('linear'); });

describe('the puzzle suite at Club depth', () => {
  it.each(PUZZLES.map(p => [p.id, p] as const))('%s', (_id, p) => {
    for (const evaluator of ['linear', 'residual'] as const) {
      setEvaluator(evaluator);
      setRules(p.rules);
      const pos = fromFen(p.fen);
      resetSearchState();
      const r = search(pos, { maxDepth: 4 });
      expect(legalMoves(pos).some(m => toLan(pos, m) === toLan(pos, r.move!)), 'a legal move').toBe(true);
      expect(solved(p, pos, r.move!), `${evaluator}: ${toLan(pos, r.move!)}`).toBe(true);
    }
  }, 30_000);
});

describe('a cash-in is played now, not held', () => {
  const salvation = '4k3/8/8/8/8/8/P7/1N2K3 w - - 0 20 lQ';
  it('Club returns the queen with Salvation at every depth', () => {
    setRules(card('Salvation'));
    const pos = fromFen(salvation);
    for (const depth of [3, 4, 5, 6]) {
      resetSearchState();
      expect(toLan(pos, search(pos, { maxDepth: depth }).move!), `depth ${depth}`).toMatch(/^Q@[a-h]1!R$/);
    }
  }, 30_000);

  it('the score band of Casual and Beginner plays a Sacrifice or a Salvation that wins a queen', () => {
    for (const [rules, fen, re] of [[card('Salvation'), salvation, /!R$/], [card('Sacrifice'), '4k3/8/8/8/8/8/P7/4K3 w - - 0 20 lQ', /^!S:/], [powers('Sacrifice'), '4k3/8/8/8/8/8/P7/4K3 w - - 0 20 lQ', /^!S:/]] as const) {
      setRules(rules);
      const pos = fromFen(fen);
      for (const temperature of [80, 200]) for (const r of [0, 0.3, 0.6, 0.99]) {
        resetSearchState();
        expect(toLan(pos, search(pos, { maxDepth: 3, temperature, rng: () => r }).move!)).toMatch(re);
      }
    }
  }, 60_000);

  it('holds a card that wins nothing', () => {
    setRules(card('Burn'));
    // Burn takes a pawn in the centre, but the rook is then lost to the queen: the card waits.
    const burn = fromFen('3qk3/8/8/3p4/8/8/R7/4K3 w - - 0 20');
    resetSearchState();
    expect(toLan(burn, search(burn, { maxDepth: 4 }).move!)).not.toBe('Ra2xd5!N');
  });
});

describe('the score band keeps the cards in the hand', () => {
  it('Beginner and Casual spend a card only when the search calls it the best move', () => {
    setRules({ ...POWERS_BALANCED, kings: [null, null], hands: [['Freeze', 'SkyLift', 'Vault', 'Mimic'], ['Freeze', 'SkyLift', 'Vault', 'Mimic']] });
    const pos = fromFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1');
    // Depth 1: the rule is at the root, and the band needs a full window on each of the 91 root moves.
    resetSearchState();
    const best = search(pos, { maxDepth: 1 }).move!;
    let spent = 0;
    for (const level of ['beginner', 'casual'] as const) for (let k = 0; k < 20; k++) {
      resetSearchState();
      const m = search(pos, { maxDepth: 1, temperature: skillPlan(level, 1).temperature, rng: mulberry32(k) }).move!;
      if (m.power && toLan(pos, m) !== toLan(pos, best)) spent++;
    }
    expect(spent).toBe(0);
  }, 120_000);
});

describe('a found mate is played under a score band', () => {
  it.each([
    ['7k/8/6K1/8/8/8/8/1Q6 w - - 0 20', PIECES],
    ['6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20', PIECES],
    // Three mates: Freeze then mate in 1, Ra8 (mate in 2), and a Freeze of a pawn first. The band holds all three.
    ['7k/6pp/8/3r4/8/8/8/R5K1 w - - 0 20', powers('Freeze')],
  ] as const)('%s', (fen, rules) => {
    setRules(rules);
    const pos = fromFen(fen);
    resetSearchState();
    const best = search(pos, { maxDepth: 3 });
    expect(best.score).toBeGreaterThan(MATE - 1000);
    for (const temperature of [80, 200]) for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
      resetSearchState();
      const s = search(pos, { maxDepth: 3, temperature, rng: () => r });
      expect([toLan(pos, s.move!), s.score]).toEqual([toLan(pos, best.move!), best.score]);
    }
  });
});

describe('the levels', () => {
  it('get stronger in order: longer thinking, a narrower band, fewer random moves', () => {
    const order: SkillName[] = ['beginner', 'casual', 'club', 'strong'];
    for (const ply of [0, 10, 40]) for (let i = 1; i < order.length; i++) {
      const weak = skillPlan(order[i - 1], ply), strong = skillPlan(order[i], ply);
      expect(strong.timeMs).toBeGreaterThanOrEqual(weak.timeMs);
      expect(strong.temperature ?? 0).toBeLessThanOrEqual(weak.temperature ?? 0);
      expect(strong.blunder).toBeLessThanOrEqual(weak.blunder);
    }
  });

  it('solve the puzzle suite in order, and Club solves all of it', () => {
    const solves: Record<string, number> = {};
    for (const level of ['beginner', 'casual', 'club'] as const) {
      let n = 0;
      PUZZLES.forEach((p, k) => {
        setRules(p.rules);
        const pos = fromFen(p.fen);
        for (let t = 0; t < 2; t++) if (solved(p, pos, botMove(level, pos, 3, mulberry32(100 + k * 31 + t)))) n++;
      });
      solves[level] = n;
    }
    expect(solves.beginner).toBeLessThanOrEqual(solves.casual);
    expect(solves.casual).toBeLessThanOrEqual(solves.club);
    expect(solves.club).toBe(PUZZLES.length * 2);
    // Beginner still misses some: it is meant to be beatable.
    expect(solves.beginner).toBeLessThan(PUZZLES.length * 2);
  }, 300_000);
});

describe('think time', () => {
  it('a Club search with many beasts and an unspent Flight stays near its cap', () => {
    setRules(powers('Flight'));
    const pos = fromFen('rs1qkssr/pppppppp/8/8/8/8/PPPPPPPP/RS1QKSSR w - - 0 10');
    const { blunder: _b, ...plan } = skillPlan('club', 20, 300);
    const t = performance.now();
    const r = search(pos, { ...plan, workClock: true });
    expect(r.move).not.toBeNull();
    // 300 ms asked; a loaded test machine gets a wide margin, a runaway search would not fit.
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

it('vetoes quiet mates across a held Haste turn and preserves a safe alternative', () => {
  setRules(powers('Haste'));
  const pos = fromFen('5r1k/6pp/8/8/2N5/8/8/K7 b - - 0 19');
  const look = (p: Position, lan: string) => legalMoves(p).find(m => toLan(p, m) === lan)!;
  const rook = look(pos, 'Rf8-g8'), pawn = look(pos, 'g7-g6');
  const afterRook = makeMove(pos, rook);
  const afterHaste = makeMove(afterRook, look(afterRook, 'Nc4-d6!H'));
  expect(afterHaste.turn).toBe(0);
  expect(status(makeMove(afterHaste, look(afterHaste, 'Nd6-f7')))).toBe('checkmate');
  expect(probeImmediateMate(pos, rook)).toBe('mate');
  expect(probeImmediateMate(pos, pawn)).toBe('safe');
  expect(probeImmediateMate(pos, rook, [], 1)).toBe('unknown');
  expect(probeImmediateMate(afterHaste, look(afterHaste, 'Nd6-f7'))).toBe('unknown');
  const options = { maxDepth: 1, rootMoves: [pawn, rook], candidates: { k: 6, skill: 'beginner', seed: 5, margin: 300 } as const };
  for (const nodeBudget of [undefined, 9]) {
    resetSearchState();
    const found = search(pos, { ...options, nodeBudget });
    expect(found.move).toBe(pawn);
    expect(found.shortlist).toMatchObject({ proposedMove: rook, reason: 'safetyFallback', safety: nodeBudget ? 'unknown' : 'mate' });
    if (nodeBudget) expect(found.charged).toBe(nodeBudget);
  }
});

it('keeps the principal on Black’s second opening move after a free White mark', () => {
  setRules({ ...powers('Freeze'), secondPlayerDoubleFirstTurn: true });
  setEvaluator('residual');
  const start = startPosition('RNBQKBNR');
  const moveAt = (pos: Position, lan: string) => legalMoves(pos).find(m => toLan(pos, m) === lan)!;
  const marked = makeMove(start, moveAt(start, '!F:b8'));
  // The free mark and the ordinary move are White's whole first turn; then Black moves twice.
  const passed = makeMove(marked, moveAt(marked, 'Ng1-f3'));
  expect(passed).toMatchObject({ turn: 1, ply: 2 });
  const held = makeMove(passed, moveAt(passed, 'Ng8-f6'));
  expect(held).toMatchObject({ turn: 1, ply: 3, doubled: true });
  const pawn = moveAt(held, 'c7-c6');
  // Black has acted this turn already, so the mate proof does not judge the move; the same board at move 2 it does.
  expect(probeImmediateMate(held, pawn)).toBe('unknown');
  expect(probeImmediateMate({ ...held, doubled: undefined, move: 2 }, pawn)).toBe('safe');
  const plan = botSearchOptions('beginner', 572156925, { ply: held.ply });
  const result = search(held, { ...plan, timeMs: undefined });
  expect(toLan(held, result.move!)).toBe('b7-b6');
  expect(result.shortlist).toMatchObject({ proposedMove: pawn, reason: 'safetyFallback', safety: 'unknown' });
});

it('keeps the primary mate and only defense under each Level, each King and each boss overlay', () => {
  const profiles: [SkillName, BossArchetypeId?, KingName?][] = ['beginner', 'casual', 'club', 'strong'].map(skill => [skill as SkillName]);
  profiles.push(...(Object.keys(BOSS_STYLES) as BossArchetypeId[]).map((id): [SkillName, BossArchetypeId] => ['club', id]));
  for (const skill of ['beginner', 'casual', 'club'] as const) {
    profiles.push(...(Object.keys(KINGS) as KingName[]).map((k): [SkillName, undefined, KingName] => [skill, undefined, k]));
  }
  const cases: readonly [string, Partial<Rules>, number][] = [
    ['7k/8/6K1/8/8/8/8/1Q6 w - - 0 20', PIECES, 1],
    ['7k/8/6K1/8/8/8/8/6Q1 w - - 0 20', PIECES, 3],
    ['6rk/6pp/8/8/2N5/8/8/K7 w - - 0 20', powers('Haste'), 2],
    ['5r1k/6pp/4n3/8/6Q1/8/1B6/6K1 w - - 0 20', powers('Freeze'), 2],
    ['8/8/8/8/8/2k5/7r/K7 w - - 0 1', { secondPlayerDoubleFirstTurn: true }, 2],
  ];
  for (const [fen, rules, maxDepth] of cases) {
    setRules(rules);
    const pos = fromFen(fen);
    for (const evaluator of ['linear', 'residual'] as const) {
      setEvaluator(evaluator);
      for (const [skill, id, persona] of profiles) {
        resetSearchState();
        const options = { ...botSearchOptions(skill, 91, { ply: pos.ply }, id, persona), maxDepth, timeMs: undefined };
        const baseline = search(pos, { ...options, candidates: { ...options.candidates!, k: 1 } });
        resetSearchState();
        const result = search(pos, options);
        expect(Math.abs(baseline.score)).toBeGreaterThan(MATE - 1000);
        expect(result.shortlist?.reason).toBe('forcedMate');
        expect([toLan(pos, result.move!), result.score]).toEqual([toLan(pos, baseline.move!), baseline.score]);
      }
    }
  }
});

it('the mate guard reads every reply when it starts after the rescore deadline', () => {
  // Beasts give the opponent hundreds of replies, and the rescore leaves the work count over its
  // read mark. The clock reads 22 ms inside the proof: past the rescore deadline (20), before the
  // proof's own deadline (24). A list cut there would read as "no reply" and pass the move as safe.
  const game = new Game('SOABBRNK', {
    ...POWERS_BALANCED, bishopsOppositeColours: true, beastChainMax: 0,
    kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Spirit', power: 'Mercy' }],
    hands: [['Salvation', 'SkyLift', 'Burn', 'Mimic'], ['Salvation', 'SkyLift', 'Burn', 'Mimic']],
  });
  const prefix = ['b2-b3', 'Ng8-f6', 'Ng1-f3', 'b7-b6', 'Sa1-b2', 'Sa8-b7', 'Sb2-c3', 'Sb7-c6', 'Sc3-c4', 'Ac8-b7', 'Sc4-a6!X', 'Sc6-b4!X'];
  expect(game.playLan(prefix)).toBe(prefix.length);
  setRules(game.rules);
  const positions = [...game.history.map(e => e.pos), game.pos];
  const history = positions.map(pos => positionKey(pos)), historyIds = positions.map(repetitionIdentity);
  const t0 = performance.now(), limit = Error.stackTraceLimit;
  let inProof = 0;
  Error.stackTraceLimit = 100;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() =>
    new Error().stack!.includes('immediateMateProof') ? (inProof++, t0 + 22) : t0);
  let result;
  try {
    result = search(game.pos, { maxDepth: 1, timeMs: 1000, workClock: true, history, historyIds, candidates: { k: 6, skill: 'beginner', seed: 5, margin: 300 } });
  } finally {
    clock.mockRestore();
    Error.stackTraceLimit = limit;
  }
  const s = result.shortlist!;
  expect(inProof).toBeGreaterThan(0);
  expect(s.proposedMove).toBeDefined();
  expect(s.proposedMove).not.toBe(s.principalMove);
  if (s.safety === 'safe') expect(s.safetyNodes).toBeGreaterThan(100);
  else expect(s.reason).toBe('safetyFallback');
}, 30_000);
