export type Side = 0 | 1;

const endKinds = {
  checkmate: 'naturalDecisive',
  objective: 'naturalDecisive',
  stalemate: 'naturalDraw',
  draw50: 'naturalDraw',
  drawRepetition: 'naturalDraw',
  drawMaterial: 'naturalDraw',
  adjudicatedResign: 'adjudicatedDecisive',
  adjudicatedDraw: 'adjudicatedDraw',
  actionCap: 'capped',
  plyCap: 'capped',
} as const;

export type EndReason = keyof typeof endKinds;
export type EndKind = (typeof endKinds)[EndReason];
export interface Result {
  reason: EndReason;
  winner: Side | null;
}

export interface Trial extends Result {
  seed: string;
  leg: Side;
  seat: Side;
  startGroup: string;
}

export function endKind({ reason, winner }: Result): EndKind {
  if (!Object.hasOwn(endKinds, reason)) throw new Error('Unknown end reason');
  const kind = endKinds[reason];
  if (kind.endsWith('Decisive') ? winner !== 0 && winner !== 1 : winner !== null) {
    throw new Error('Winner does not match end reason');
  }
  return kind;
}

export function scoreFor(result: Result, side: Side): number | null {
  if (endKind(result) === 'capped') return null;
  return result.winner === null ? 0.5 : Number(result.winner === side);
}

export const mean = (values: readonly number[]) =>
  values.length ? values.reduce((sum, x) => sum + x, 0) / values.length : null;

export const ratio = (numerator: number, denominator: number) => denominator ? numerator / denominator : null;
export function round(value: number, places?: number): number;
export function round(value: number | null, places?: number): number | null;
export function round(value: number | null, places = 2): number | null {
  return value === null ? null : (Math.round(value * 10 ** places) || 0) / 10 ** places;
}

export const percent = (fraction: number | null) => fraction === null ? null : round(100 * fraction);

export function groupBy<T, K>(rows: readonly T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}

function trialIndex(trials: readonly Trial[]) {
  const groups = groupBy(trials, g => g.seed);
  for (const legs of groups.values()) {
    const [a, b] = legs;
    for (const g of legs) {
      endKind(g);
      if (!g.seed || !g.startGroup || (g.leg !== 0 && g.leg !== 1) || (g.seat !== 0 && g.seat !== 1)) {
        throw new Error('Trial requires a seed, start group, leg and seat');
      }
    }
    if (legs.length > 2 || b && a.leg === b.leg) throw new Error('Duplicate seed/leg');
    if (b && a.seat === b.seat) throw new Error('The return leg must swap seats');
    if (b && a.startGroup !== b.startGroup) throw new Error('The return leg must share its start group');
  }
  return groups;
}

export function balance(trials: readonly Trial[]) {
  const blocks = trialIndex(trials);
  const seedBlocks = blocks.size;
  const white = trials.flatMap(g => scoreFor(g, 0) ?? []);
  const seat = trials.flatMap(g => scoreFor(g, g.seat) ?? []);
  const games = trials.length;
  const capped = games - white.length;
  const points = white.reduce((a, b) => a + b, 0);
  const bounds = games ? [points / games, (points + capped) / games] as const : null;
  const weightSquares = [...blocks.values()].reduce((sum, legs) => sum + (legs.length / games) ** 2, 0);
  const margin = Math.sqrt(Math.log(40) * weightSquares / 2);
  return {
    games, seedBlocks, finished: white.length, capped,
    whiteWins: white.filter(score => score === 1).length,
    blackWins: white.filter(score => score === 0).length,
    draws: white.filter(score => score === 0.5).length,
    firstScorePct: percent(mean(white)),
    firstAdvantagePp: percent(white.length ? points / white.length - 0.5 : null),
    firstScoreBoundsPct: bounds?.map(percent) ?? null,
    firstScore95Pct: bounds ? [percent(Math.max(0, bounds[0] - margin)), percent(Math.min(1, bounds[1] + margin))] : null,
    seatWins: seat.filter(score => score === 1).length,
    seatLosses: seat.filter(score => score === 0).length,
    seatScorePct: percent(mean(seat)),
  };
}

export function pairedBalance(candidate: readonly Trial[], control: readonly Trial[]) {
  trialIndex(candidate);
  const reference = trialIndex(control);
  const rows = candidate.flatMap(g => {
    const other = reference.get(g.seed)?.find(r => r.leg === g.leg);
    if (!other) return [];
    if (other.seat !== g.seat || other.startGroup !== g.startGroup) throw new Error('Paired trials must share seat and start group');
    const v = scoreFor(g, g.seat), c = scoreFor(other, other.seat);
    return [{
      seed: g.seed, leg: g.leg, candidate: v, control: c,
      delta: v === null || c === null ? null : v - c,
      lower: (v ?? 0) - (c ?? 1), upper: (v ?? 1) - (c ?? 0),
    }];
  });
  const finished = rows.flatMap(r => r.delta === null ? [] : [{ seed: r.seed, delta: r.delta }]);
  const blocks = [...groupBy(finished, r => r.seed).values()];
  const blockMeans = blocks.map(rows => mean(rows.map(r => r.delta))!);
  const k = blocks.length, mu = mean(blockMeans);
  const se = mu !== null && k > 1
    ? Math.sqrt(blockMeans.reduce((sum, x) => sum + (x - mu) ** 2, 0) / (k * (k - 1))) : null;
  return {
    pairs: rows.length, finishedPairs: finished.length,
    unmatchedCandidate: candidate.length - rows.length, unmatchedControl: control.length - rows.length,
    deltaPp: percent(mean(finished.map(r => r.delta))),
    boundsPp: rows.length ? [percent(mean(rows.map(r => r.lower))), percent(mean(rows.map(r => r.upper)))] : null,
    test: {
      blocks: k, singleLegBlocks: blocks.filter(rows => rows.length === 1).length,
      deltaPp: percent(mu), sePp: percent(se),
      ci95Pp: mu !== null && se !== null ? [percent(mu - 1.96 * se), percent(mu + 1.96 * se)] : null,
    },
    rows,
  };
}
