import { mulberry32 } from '../../src/sim/rng';
import { groupBy, mean, ratio, round, scoreFor, type Result, type Side } from './balance';

interface Blocked { seed: string }
export interface LadderGame extends Blocked, Result { lo: number; hi: number; deepColor: Side }
export interface HolderGame extends Blocked, Result { depth: number; holderColor: Side }

type Interval = [number, number];

function bootstrap(blocks: readonly string[], stat: (seeds: readonly string[]) => number | null, places: number): Interval | null {
  if (blocks.length < 2) return null;
  const rng = mulberry32(0), reps = 2000, values: number[] = [];
  for (let i = 0; i < reps; i++) {
    const sample = blocks.map(() => blocks[Math.floor(rng() * blocks.length)]);
    const value = stat(sample);
    if (value !== null && Number.isFinite(value)) values.push(value);
  }
  if (values.length < reps / 2) return null;
  values.sort((a, b) => a - b);
  return [round(values[Math.floor(0.025 * (values.length - 1))], places), round(values[Math.ceil(0.975 * (values.length - 1))], places)];
}

const bySeed = <T extends Blocked>(rows: readonly T[]) => groupBy(rows, r => r.seed);
const expand = <T>(rows: Map<string, T[]>, seeds: readonly string[]) => seeds.flatMap(seed => rows.get(seed) ?? []);
const diff = (a: number | null, b: number | null, scale = 1) => a === null || b === null ? null : scale * (a - b);

function sharedSeeds<T extends Blocked>(variant: Map<string, T[]>, control: Map<string, T[]>, keep: (row: T) => boolean) {
  return [...variant.keys()].filter(seed => variant.get(seed)!.some(keep) && control.get(seed)?.some(keep)).sort();
}

function elo(score: number, games: number) {
  const corrected = Math.min(0.97, Math.max(0.03, (score * games + 0.5) / (games + 1)));
  return 400 * Math.log10(corrected / (1 - corrected));
}

const stepKey = ({ lo, hi }: LadderGame) => `${lo}/${hi}`;

function ladder(games: readonly LadderGame[]) {
  const groups = groupBy(games, stepKey);
  const steps = [...groups.values()].map(([{ lo, hi }]) => [lo, hi] as const).sort((a, b) => a[0] - b[0]);
  if (steps.some(([lo, hi], i) => !Number.isSafeInteger(lo) || lo < 1 || hi !== lo + 1 || (i > 0 && steps[i - 1][1] !== lo))) {
    throw new Error('The skill ladder must have contiguous adjacent depths');
  }
  return { steps, groups };
}

const ladderScores = (rows: readonly LadderGame[]) => rows.flatMap(g => scoreFor(g, g.deepColor) ?? []);
const holderScores = (rows: readonly HolderGame[]) => rows.flatMap(g => scoreFor(g, g.holderColor) ?? []);

function stepElos(games: readonly LadderGame[], steps: ReturnType<typeof ladder>['steps']) {
  const groups = groupBy(games, stepKey);
  return steps.map(([lo, hi]) => {
    const scores = ladderScores(groups.get(`${lo}/${hi}`) ?? []);
    return scores.length ? elo(mean(scores)!, scores.length) : null;
  });
}

function area(elos: readonly (number | null)[]) {
  return elos.length && elos.every(e => e !== null) ? elos.reduce((total, e) => total + e, 0) : null;
}

export function skillTrace(games: readonly LadderGame[]) {
  const { steps, groups } = ladder(games);
  const out = steps.map(([lo, hi]) => {
    const key = `${lo}/${hi}`, rows = groups.get(key)!, scores = ladderScores(rows), score = mean(scores);
    const seeds = bySeed(rows.filter(g => scoreFor(g, g.deepColor) !== null));
    const ci = bootstrap([...seeds.keys()].sort(), sample => mean(ladderScores(expand(seeds, sample))), 4);
    return {
      lo, hi, games: rows.length, unfinished: rows.length - scores.length, score: round(score, 4), ci,
      elo: score === null ? null : round(elo(score, scores.length), 1),
      eloCi: ci && [round(elo(ci[0], scores.length), 1), round(elo(ci[1], scores.length), 1)],
    };
  });
  const curve: (number | null)[] = [0];
  for (const { elo } of out) {
    const last = curve.at(-1);
    curve.push(last == null || elo === null ? null : round(last + elo, 1));
  }
  return { steps: out, curve, auc: round(area(stepElos(games, steps)), 1) };
}

export function skillLift(variant: readonly LadderGame[], control: readonly LadderGame[]) {
  const { steps } = ladder(control);
  if (JSON.stringify(steps) !== JSON.stringify(ladder(variant).steps)) throw new Error('Variant and control ladders differ');
  const v = bySeed(variant), c = bySeed(control);
  const matched = steps.map(([lo]) => sharedSeeds(v, c, g => g.lo === lo && scoreFor(g, g.deepColor) !== null));
  const common = matched.map(keys => new Set(keys));
  const seeds = (matched[0] ?? []).filter(seed => common.every(set => set.has(seed)));
  const delta = (sample: readonly string[], step?: number) => {
    const a = stepElos(expand(v, sample), steps), b = stepElos(expand(c, sample), steps);
    return step === undefined ? diff(area(a), area(b)) : diff(a[step], b[step]);
  };
  return {
    pairedSeeds: seeds.length, aucDelta: round(delta(seeds), 1), ci: bootstrap(seeds, sample => delta(sample), 1),
    steps: steps.map(([lo, hi], i) => ({
      lo, hi, pairedSeeds: matched[i].length, eloDelta: round(delta(matched[i], i), 1), ci: bootstrap(matched[i], sample => delta(sample, i), 1),
    })),
  };
}

export function holderValue(variant: readonly HolderGame[], control: readonly HolderGame[], depth: number) {
  const rows = variant.filter(g => g.depth === depth), done = holderScores(rows).length;
  const v = bySeed(rows), c = bySeed(control.filter(g => g.depth === depth));
  const seeds = sharedSeeds(v, c, g => scoreFor(g, g.holderColor) !== null);
  const score = (arm: typeof v, sample: readonly string[]) => mean(holderScores(expand(arm, sample)));
  const delta = (sample: readonly string[]) => diff(score(v, sample), score(c, sample), 100);
  return {
    depth, games: rows.length, unfinished: rows.length - done, pairedSeeds: seeds.length,
    score: round(score(v, seeds), 4), controlScore: round(score(c, seeds), 4),
    scoreCi: bootstrap(seeds, sample => score(v, sample), 4),
    deltaPp: round(delta(seeds)), ciPp: bootstrap(seeds, delta, 2),
  };
}

interface Pick { move: string; cp: number; byPiece: boolean }
export interface AhaPosition extends Blocked {
  game: string;
  legal: number;
  naive: Pick;
  mid: Pick;
  deep: Pick;
  pieceAlive: boolean;
  judge: Readonly<Record<string, number>>;
}

function gradeAha(row: AhaPosition, gainCp: number) {
  if (!Number.isSafeInteger(row.legal) || row.legal < 0) throw new Error('Expected a legal action count');
  if (row.legal < 2) return 'forced';
  const { naive, mid, deep, judge } = row;
  const picks = [naive, mid, deep];
  if (!picks.every(p => p.move && Number.isFinite(p.cp))) throw new Error('Every pick needs a move and finite score');
  if (Math.abs(naive.cp) >= 600 && Math.abs(deep.cp) >= 600) return 'decided';
  const distinct = new Set(picks.map(p => p.move));
  if (distinct.size > row.legal) throw new Error('More picks than legal actions');
  if (distinct.size > 1 && ![...distinct].every(move => Object.hasOwn(judge, move) && Number.isFinite(judge[move]))) {
    throw new Error('The judge must grade every compared move');
  }
  const cp = (move: string) => Math.max(-600, Math.min(600, judge[move]));
  const improves = (pick: Pick) => pick.move !== naive.move && cp(pick.move) - cp(naive.move) >= gainCp;
  const aha = improves(deep);
  return {
    seed: row.seed, game: row.game, aha, midAha: improves(mid), pieceAha: aha && deep.byPiece,
    misuse: aha && naive.byPiece, pieceMove: deep.byPiece, pieceAlive: row.pieceAlive,
  };
}

type Graded = Exclude<ReturnType<typeof gradeAha>, string>;
type Test = (row: Graded) => boolean;
const always: Test = () => true;
const isAha = (r: Graded) => r.aha;
const isPieceAha = (r: Graded) => r.pieceAha;
const isPieceMove = (r: Graded) => r.pieceMove;
const rate = (rows: readonly Graded[], test: Test, given: Test = always) => {
  const base = rows.filter(given);
  return ratio(base.filter(test).length, base.length);
};

function summarizeAha(rows: readonly Graded[]) {
  const interval = (test: Test, given: Test = always) => {
    const groups = bySeed(rows.filter(given));
    return bootstrap([...groups.keys()].sort(), sample => rate(expand(groups, sample), test), 4);
  };
  const aha = rows.filter(isAha).length, pieceAha = rows.filter(isPieceAha).length;
  const pieceMoves = rows.filter(isPieceMove).length;
  const pieceShare = ratio(pieceAha, aha), deepPieceShare = ratio(pieceMoves, rows.length);
  return {
    positions: rows.length, games: new Set(rows.map(r => r.game)).size, aha,
    rate: round(ratio(aha, rows.length), 4), ci: interval(isAha),
    midRate: round(rate(rows, r => r.midAha), 4),
    pieceAha, pieceMoves, pieceShare: round(pieceShare, 4), deepPieceShare: round(deepPieceShare, 4),
    pieceRate: round(ratio(pieceAha, rows.length), 4), pieceCi: interval(isPieceAha),
    pieceGivenRate: round(ratio(pieceAha, pieceMoves), 4), pieceGivenCi: interval(isPieceAha, isPieceMove),
    enrichment: pieceShare !== null && deepPieceShare ? round(pieceShare / deepPieceShare, 3) : null,
    misuse: rows.filter(r => r.misuse).length, misuseRate: round(rate(rows, r => r.misuse), 4),
    pieceAlive: rows.filter(r => r.pieceAlive).length, survival: round(rate(rows, r => r.pieceAlive), 4),
  };
}

function ahaLift(variant: readonly Graded[], control: readonly Graded[], test: Test, given: Test = always) {
  const v = bySeed(variant), c = bySeed(control), seeds = sharedSeeds(v, c, always);
  const givenSeeds = sharedSeeds(v, c, given).length;
  const delta = (sample: readonly string[]) => diff(rate(expand(v, sample), test, given), rate(expand(c, sample), test, given));
  return {
    pairedSeeds: seeds.length, droppedSeeds: new Set([...v.keys(), ...c.keys()]).size - seeds.length,
    givenSeeds,
    base: [expand(v, seeds).filter(given).length, expand(c, seeds).filter(given).length],
    delta: round(delta(seeds), 4), ci: givenSeeds < 2 ? null : bootstrap(seeds, delta, 4),
  };
}

export function discoveryAha(variant: readonly AhaPosition[], control: readonly AhaPosition[],
  { gainCp = 40, kind = 'piece' }: { gainCp?: number; kind?: 'piece' | 'rule' } = {}) {
  if (!Number.isFinite(gainCp) || gainCp <= 0) throw new Error('Expected a positive Aha gain');
  const grade = (positions: readonly AhaPosition[]) => {
    const dropped = { forced: 0, decided: 0 };
    const rows = positions.flatMap(p => {
      const grade = gradeAha(p, gainCp);
      if (typeof grade !== 'string') return [grade];
      dropped[grade]++;
      return [];
    });
    return { rows, dropped };
  };
  const v = grade(variant), c = grade(control);
  return {
    gainCp, variant: summarizeAha(v.rows), control: summarizeAha(c.rows),
    dropped: { variant: v.dropped, control: c.dropped },
    lift: ahaLift(v.rows, c.rows, isAha),
    pieceRawLift: kind === 'piece' ? ahaLift(v.rows, c.rows, isPieceAha) : null,
    pieceAhaLift: kind === 'piece' ? ahaLift(v.rows, c.rows, isPieceAha, isPieceMove) : null,
  };
}
