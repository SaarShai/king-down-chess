import { mulberry32 } from '../gauntlet/rng';
import { eligibleChallenger, FEEL_PROFILES, isMateScore, type ScoredCandidate } from '../ai/feel';
import type { SkillName } from '../ai/skill';
import { rareEvents, type DecisionGrade } from './study-decision';

export interface StudiedDecision { by: 0 | 1; grade: DecisionGrade }
export interface Rate { hits: number; total: number }

export const rate = ({ hits, total }: Rate): number | null => total ? hits / total : null;
export const naturalEnd = (status: string, reason: string) =>
  status === reason && ['checkmate', 'stalemate', 'drawRepetition', 'draw50', 'drawMaterial'].includes(status);

export function comeback(moves: readonly StudiedDecision[], winner: 0 | 1 | null, consecutive = 1): [Rate, Rate] {
  const streak = [0, 0], exposed = [false, false];
  for (const { by, grade } of moves) {
    const white = grade.complete && grade.best !== null ? grade.best * (by === 0 ? 1 : -1) : null;
    for (const side of [0, 1] as const) {
      const deficit = white !== null && (side === 0 ? white <= -300 : white >= 300);
      streak[side] = deficit ? streak[side] + 1 : 0;
      exposed[side] ||= streak[side] >= consecutive;
    }
  }
  return [0, 1].map(side => ({ total: Number(exposed[side]), hits: Number(exposed[side] && winner === side) })) as [Rate, Rate];
}

export function addRates(rows: readonly Rate[]): Rate {
  return rows.reduce((a, b) => ({ hits: a.hits + b.hits, total: a.total + b.total }), { hits: 0, total: 0 });
}

export function lossStats(decisions: readonly StudiedDecision[]) {
  const losses = decisions.flatMap(({ grade }) => !grade.complete || grade.lossCp == null ? [] : [grade.lossCp]);
  const cp = addRates(losses.map(hits => ({ hits, total: 1 })));
  const bins = [0, 1, 10, 25, 75, 300, 1000];
  const histogram = bins.map((lo, i) => losses.filter(loss => loss >= lo && loss < (bins[i + 1] ?? Infinity)).length);
  return { cp, acpl: rate(cp), cappedAcpl: cp.total ? losses.reduce((a, b) => a + Math.min(1000, b), 0) / cp.total : null,
    histogram: { bins, counts: histogram }, mateExclusions: decisions.filter(d => d.grade.complete && d.grade.lossCp === null).length };
}

export function safetyStats<T extends StudiedDecision>(games: readonly { block: string | number; moves: readonly T[] }[], possible: { spend: boolean; pass: boolean } = { spend: true, pass: true }) {
  return Object.fromEntries(rareEvents.map(key => {
    const exposed = new Set<string | number>();
    let opportunities = 0, events = 0, decisions = 0;
    for (const { block, moves } of games) for (const { grade } of moves) {
      const row = grade.rare[key];
      if (grade.complete) decisions++;
      opportunities += row.opportunities;
      events += row.events;
      if (row.opportunities) exposed.add(block);
    }
    const structural = key === 'passWastes' ? !possible.pass
      : (key === 'burns' || key === 'avoidableBurns') && !possible.spend;
    return [key, { opportunities, events, decisions, exposedBlocks: exposed.size,
      upper95: !events && exposed.size ? 1 - 0.05 ** (1 / exposed.size) : null,
      status: structural ? 'N/A' : opportunities ? 'OBSERVED' : 'INCOMPLETE' }];
  })) as Record<typeof rareEvents[number], {
    opportunities: number; events: number; decisions: number; exposedBlocks: number; upper95: number | null;
    status: 'N/A' | 'OBSERVED' | 'INCOMPLETE';
  }>;
}

/** Each block contains matching numerators and denominators for every arm. */
export function pairedIntervals(blocks: readonly (readonly Rate[])[], differences: readonly [number, number][]) {
  const draws = differences.map(() => [] as number[]);
  const rng = mulberry32(61319), m = differences.length;
  if (!blocks.length || !m) return { familySize: m, intervals: draws.map(() => null) };
  for (let i = 0; i < 10000; i++) {
    const sample = Array.from({ length: blocks[0].length }, () => ({ hits: 0, total: 0 }));
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[Math.floor(rng() * blocks.length)];
      block.forEach((row, at) => { sample[at].hits += row.hits; sample[at].total += row.total; });
    }
    differences.forEach(([a, b], j) => {
      const hi = rate(sample[a]), lo = rate(sample[b]);
      if (hi !== null && lo !== null) draws[j].push(hi - lo);
    });
  }
  return { familySize: m, intervals: draws.map(values => {
    if (values.length !== 10000) return null;
    values.sort((a, b) => a - b);
    return [values[Math.floor(9999 * 0.05 / (2 * m))], values[Math.ceil(9999 * (1 - 0.05 / (2 * m)))]];
  }) };
}

/** Wilson score interval, 95%. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d;
  const h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export function strictOrder(values: (number | null)[], direction: 1 | -1) {
  return values.every((v, i) => v !== null && (!i || (values[i - 1] !== null && direction * (v - values[i - 1]!) > 0)));
}

type ChoiceRow = Omit<ScoredCandidate, 'move'> & { lan: string | null; cashIn?: boolean };

export function eligibleChoiceRows<T extends ChoiceRow>(rows: readonly T[], tier: SkillName, ply: number): T[] {
  const principal = rows[0];
  if (!principal || principal.bound !== 'exact' || isMateScore(principal.score)) return [];
  const profile = FEEL_PROFILES[tier];
  const styleTie = tier === 'strong' && ply >= profile.openingPlies;
  return rows.filter((row, i) => i === 0 || (row.score <= principal.score &&
    eligibleChallenger(row, principal.score, profile, ply) &&
    (!styleTie || row.cashIn || (!principal.spends && !principal.pass && !row.spends))));
}

export const choiceGroupCount = (rows: readonly ChoiceRow[]): number =>
  new Set(rows.flatMap(row => row.lan === null ? [] : [row.group ?? row.lan])).size;

export const CHOICE_THRESHOLDS = { beginner: 0.8, casual: 0.8, club: 0.5 } as const;
export const passesChoiceCoverage = (tier: keyof typeof CHOICE_THRESHOLDS, observed: Rate): boolean =>
  observed.total > 0 && observed.hits >= CHOICE_THRESHOLDS[tier] * observed.total;

export function coverage(decisions: readonly { tier: SkillName; chooser: { depth: number; reason: string; attempted: number;
  incomplete: boolean; ply: number; proposed: string | null; rows: readonly ChoiceRow[] } }[]) {
  const reasons: Record<string, number> = {}, depths: Record<number, number> = {};
  let withChoice = 0, exactTies = 0, vetoes = 0, timeouts = 0;
  for (const { tier, chooser } of decisions) {
    reasons[chooser.reason] = (reasons[chooser.reason] ?? 0) + 1;
    depths[chooser.depth] = (depths[chooser.depth] ?? 0) + 1;
    if (['best', 'styleTie', 'softmax', 'slip', 'cashIn', 'safetyFallback'].includes(chooser.reason)) {
      const rows = eligibleChoiceRows(chooser.rows, tier, chooser.ply)
        .filter(row => chooser.reason !== 'safetyFallback' || row.lan !== chooser.proposed);
      withChoice += Number(choiceGroupCount(rows) >= 2);
      exactTies += Number(choiceGroupCount(rows.filter(row => !row.pass && !row.spends && row.score === rows[0].score)) >= 2);
    }
    vetoes += Number(chooser.reason === 'safetyFallback');
    timeouts += Number(chooser.attempted > chooser.rows.length || chooser.incomplete);
  }
  return { depths, reasons, withChoice, exactTies, vetoes, timeouts };
}
