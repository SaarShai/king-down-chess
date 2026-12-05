import { describe, expect, it, vi } from 'vitest';

// ./runners reaches src/sim/spec, which reads the results folder at import: point it at a temporary one.
vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab-test-${process.pid}`; });

import { ALL_CARDS, POWERS_BALANCED, parseKing, setRules } from '../../rules/rules';
import { POOL } from '../../rules/setup';
import { ALWAYS_ON, FAIR_BAND, LAB_MODES, SHIPPED_POOL } from './types';
import type { LabMode, ModeOptions } from './types';
import { BASE_RULES, HOLD_DEFAULT, armKey, armsFor, cardPairs, checkArm, gameSpec, pairDraw, schedule, shardJobs } from './contexts';

const opts = (mode: LabMode, pairs = 2, extra: Partial<ModeOptions> = {}): ModeOptions => ({
  mode, pairs, seed: 7, search: { depth: 1 }, maxPlies: 20, openingRandomPlies: 4, multiPv: true, ...extra,
});

describe('the shipped context', () => {
  it('names the eleven fair-band cards, the five always-on powers and the shipped pool', () => {
    expect(FAIR_BAND).toHaveLength(11);
    expect(new Set(FAIR_BAND).size).toBe(11);
    for (const c of FAIR_BAND) expect(ALL_CARDS).toContain(c);
    expect(ALWAYS_ON.map(k => parseKing(k)?.power)).toEqual(['HolyLight', 'Mercy', 'DeathTouch', 'Darkness', 'March']);
    expect(SHIPPED_POOL).toBe(POOL);
  });

  it('plays every balanced power reading, far2 and the Guard next to its king', () => {
    expect(BASE_RULES).toMatchObject(POWERS_BALANCED);
    expect(BASE_RULES.archerShots).toBe('far2');
    expect(BASE_RULES.guardNextToKing).toBe(true);
    expect(BASE_RULES.marchUses).toBe(0); // the reason March may stand beside a hand
  });

  it('prices the fair-band cards with separate share terms', () => {
    expect(FAIR_BAND.filter(c => Object.hasOwn(HOLD_DEFAULT, c))).toEqual(FAIR_BAND.filter(c => c !== 'Sacrifice' && c !== 'Salvation'));
  });
});

describe('arms', () => {
  it('has 44 hold arms, 3 cards4 arms, 55 pairs, 60 power arms and 3 evaluator arms', () => {
    expect(LAB_MODES.map(mode => armsFor({ mode }).length)).toEqual([44, 3, 55, 60, 3]);
    expect(cardPairs()).toHaveLength(55);
    expect(new Set(cardPairs().map(p => p.join('+'))).size).toBe(55);
  });

  it('sweeps holds around the default and shares around 0.5', () => {
    const ids = armsFor({ mode: 'hold-cal', cards: ['Freeze', 'Salvation'] }).map(a => a.id);
    expect(ids).toEqual(['Freeze~h0', 'Freeze~h30', 'Freeze~h120', 'Freeze~h240', 'Salvation~s0', 'Salvation~s0.25', 'Salvation~s0.75', 'Salvation~s1']);
    const share = armsFor({ mode: 'hold-cal', cards: ['Sacrifice'] })[0];
    expect(share.subject.hold).toEqual({ sacrificeShare: 0 });
    expect(share.reference.hold).toBeUndefined();
  });

  it('gives every arm of every mode rules that setRules accepts', () => {
    for (const mode of LAB_MODES) for (const a of armsFor({ mode })) expect(() => checkArm(a)).not.toThrow();
  });

  it('pairs only always-on powers with hands (a spendable power and a hand are refused)', () => {
    for (const a of armsFor({ mode: 'powers-x-cards' })) expect(ALWAYS_ON).toContain(a.subject.king);
    expect(() => setRules({ ...BASE_RULES, kings: [parseKing('Mud:Leap'), null], hands: [['Freeze'], []] })).toThrow(/spendable/);
    expect(() => setRules({ kings: [parseKing('Mud:March'), null], hands: [['Freeze'], []] })).toThrow(/spendable/);
    setRules();
  });
});

describe('schedule', () => {
  it('plays colour-swapped pairs on one army and one opening seed, the subject on each colour once', () => {
    const jobs = schedule(opts('pairs55', 2, { cards: ['Firewall', 'Salvation', 'Control'] }));
    expect(jobs).toHaveLength(3 * 2 * 2);
    for (let i = 0; i < jobs.length; i += 2) {
      const [a, b] = [jobs[i], jobs[i + 1]];
      expect(a.pairId).toBe(b.pairId);
      expect([a.seed, a.backRank]).toEqual([b.seed, b.backRank]);
      expect([a.white, a.black]).toEqual([b.black, b.white]);
      expect([a.subjectWhite, b.subjectWhite]).toEqual([true, false]);
      expect(a.hands[0]).toEqual(b.hands[1]);
    }
  });

  it('gives pair p of every arm the same army, seed and deal (common random numbers)', () => {
    const jobs = schedule(opts('powers-x-cards', 2));
    for (const p of [0, 1]) {
      const mine = jobs.filter(j => j.pair === p);
      expect(new Set(mine.map(j => j.backRank)).size).toBe(1);
      expect(new Set(mine.map(j => j.seed)).size).toBe(1);
    }
    const d = pairDraw(7, 0);
    expect(new Set(d.deal)).toEqual(new Set(FAIR_BAND));
    const four = jobs.find(j => j.arm === 'Spirit:HolyLight|cards4')!;
    expect(four.hands[0]).toEqual(d.deal.slice(0, 4));
    expect(four.hands[1]).toEqual(d.deal.slice(0, 4));
  });

  it('draws armies with the Guard next to its king', () => {
    for (let p = 0; p < 40; p++) {
      const r = pairDraw(11, p).backRank;
      if (r.includes('G')) expect(Math.abs(r.indexOf('G') - r.indexOf('K'))).toBe(1);
    }
  });

  it('plays a mirror arm as two independent games, both scored for White', () => {
    const m = schedule(opts('cards4', 1)).filter(j => j.arm === 'four-mirror');
    expect(m.map(j => j.subjectWhite)).toEqual([true, true]);
    expect(m[0].seed).not.toBe(m[1].seed);
    expect(m[0].hands[0]).toEqual(m[0].hands[1]);
  });

  it('puts each hold on the colour of its side', () => {
    const [a, b] = schedule(opts('hold-cal', 1, { cards: ['Burn'], holdScale: [2] }));
    expect(a.holds).toEqual([{ Burn: 60 }, null]);
    expect(b.holds).toEqual([null, { Burn: 60 }]);
    expect(gameSpec(b).spec.powerHoldSides).toEqual([undefined, { Burn: 60 }]);
  });

  it('gives an evaluator game one file per colour and keeps playGame from swapping', () => {
    const [a, b] = schedule(opts('eval-parity', 1));
    expect(a.evaluators).toEqual(['residual', 'linear']);
    expect(b.evaluators).toEqual(['linear', 'residual']);
    expect(a.kings[0]).toBe(a.kings[1]);
    const files = { linear: '/l.json', residual: '/r.json' };
    const { spec, job } = gameSpec(b, files);
    expect(spec.evalParams).toEqual({ white: '/l.json', black: '/r.json' });
    expect(job.colourSwapped).toBe(false);
    expect(spec.openingRandomPlies).toBe(4);
    expect(spec.multiPv).toBe(true);
    expect(() => gameSpec(b)).toThrow(/evaluator files/);
    expect(gameSpec(schedule(opts('cards4', 1))[0]).spec.evalParams).toBeUndefined();
  });

  it('shards by pair: the shards are disjoint, cover the schedule and keep both games of a pair', () => {
    const all = schedule(opts('pairs55', 3));
    const parts = [0, 1, 2, 3].map(k => shardJobs(all, { k, n: 4 }));
    expect(parts.flat().map(j => j.gameId).sort((x, y) => x - y)).toEqual(all.map(j => j.gameId));
    for (const part of parts) for (const j of part) expect(part.filter(x => x.pairId === j.pairId)).toHaveLength(2);
    expect(() => shardJobs(all, { k: 4, n: 4 })).toThrow();
  });

  it('gives each arm one specKey that moves with any run input', () => {
    const a = schedule(opts('cards4', 2)), b = schedule(opts('cards4', 2, { seed: 8 }));
    expect(new Set(a.filter(j => j.arm === 'four-vs-empty').map(j => j.specKey)).size).toBe(1);
    expect(a[0].specKey).not.toBe(b[0].specKey);
    expect(a[0].specKey).toMatch(/^[0-9a-f]{64}$/);
  });
});

it('sweeps Salvation independently of Sacrifice', () => {
  const [arm] = armsFor({ mode: 'hold-cal', cards: ['Salvation'], shares: [0.95] });
  expect(arm.subject.hold).toEqual({ salvationShare: 0.95 });
});

it('keys effective holds by side, hand order, evaluator bytes and end profile', () => {
  const o = opts('hold-cal');
  const [arm] = armsFor({ mode: o.mode, cards: ['Burn'], holdScale: [0] });
  const key = (a: typeof arm, options = o) => armKey(a, options);
  const altered = { ...arm.subject, hold: { Burn: 2 } };
  expect(key(arm)).not.toBe(key({ ...arm, subject: altered }));
  expect(key({ ...arm, subject: altered })).not.toBe(key({ ...arm, reference: altered }));
  expect(key(arm)).not.toBe(key(arm, { ...o, endProfile: 'natural' }));
  expect(key({ ...arm, subject: { ...arm.subject, hand: ['Freeze', 'Burn'] } }))
    .not.toBe(key({ ...arm, subject: { ...arm.subject, hand: ['Burn', 'Freeze'] } }));
  const ev = { linear: 'a', residual: 'b' };
  expect(armKey(arm, o, 'source', ev)).not.toBe(armKey(arm, o, 'source', { ...ev, linear: 'c' }));
});
