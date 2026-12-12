import { endKind, mean, percent, ratio, round, scoreFor, type EndKind, type Result, type Side } from './balance';

export const MATE_BOUND = 99_000;

export interface GradedAction {
  successor: string;
  cp: number;
}

export function choiceMetrics(grades: readonly GradedAction[]) {
  if (!grades.length) throw new Error('A decision needs at least one graded action');
  const successors = new Map<string, number>();
  for (const { successor, cp } of grades) {
    if (!successor || !Number.isFinite(cp)) throw new Error('Every action needs a successor key and finite score');
    successors.set(successor, Math.max(cp, successors.get(successor) ?? -Infinity));
  }
  const scores = [...successors.values()];
  const bestCp = Math.max(...scores), worstCp = Math.min(...scores);
  const viable = scores.filter(cp => cp >= bestCp - 50).length;
  const open = Math.abs(bestCp) < MATE_BOUND;
  return {
    legal: grades.length, distinct: scores.length, viable, bestCp, worstCp,
    agency: open ? Math.min(1, (viable - 1) / 3) : 0,
    nontrivial: open && viable >= 2 && bestCp - worstCp >= 100,
  };
}

export interface Decision {
  side: Side;
  grades: readonly GradedAction[];
  materialCp: number;
  family: string;
  heldTurn?: boolean;
  offeredFeatures?: readonly string[];
  playedFeatures?: readonly string[];
  heldItems?: readonly string[];
  offeredItems?: readonly string[];
  spentItems?: readonly string[];
}

export interface ObservedGame extends Result {
  startMaterialCp: number;
  moves: readonly Decision[];
}

export function agony(whiteCp: readonly number[], winner: Side | null) {
  if (!whiteCp.every(Number.isFinite)) throw new Error('Expected finite centipawns');
  if (winner === null) return null;
  const length = whiteCp.length, sign = winner === 0 ? 1 : -1;
  let start = length;
  while (start > 0 && (1 + Math.tanh(sign * whiteCp[start - 1] / 400)) / 2 > 0.9) start--;
  return { decidedAt: start < length ? start : null, agonyActions: length - start, decidedShare: ratio(length - start, length) ?? 0 };
}

interface Holding {
  offered: boolean;
  spentAt?: number;
  initial: boolean;
}

function holdings(game: ObservedGame) {
  const sides = [new Map<string, Holding>(), new Map<string, Holding>()];
  const acted = [false, false];
  for (const [index, move] of game.moves.entries()) {
    const own = sides[move.side];
    for (const item of move.heldItems ?? []) {
      if (!own.has(item)) own.set(item, { offered: false, initial: !acted[move.side] });
    }
    for (const item of move.offeredItems ?? []) {
      const holding = own.get(item);
      if (!holding) throw new Error('Offered item must be held by the mover');
      holding.offered = true;
    }
    for (const item of move.spentItems ?? []) {
      const holding = own.get(item);
      if (!holding || !move.offeredItems?.includes(item)) throw new Error('Spent item must be offered to the mover');
      holding.spentAt ??= index;
    }
    acted[move.side] = true;
  }
  return sides;
}

export function funMetrics(games: readonly ObservedGame[]) {
  const completion: Record<EndKind, number> = {
    naturalDecisive: 0, adjudicatedDecisive: 0, naturalDraw: 0, adjudicatedDraw: 0, capped: 0,
  };
  const choices: ReturnType<typeof choiceMetrics>[] = [], swings: number[] = [], tails: number[] = [];
  const families = new Map<string, number>();
  const featureRows = new Map<string, { offers: number; uses: number }>();
  const itemRows = new Map<string, { item: string; mirrored: boolean; holdings: number; used: number; scored: number; points: number }>();
  let leadChanges = 0, exposedSides = 0, comebackWins = 0, tension = 0, handovers = 0;
  let opportunities = 0, activations = 0, held = 0, dead = 0;
  for (const game of games) {
    const kind = endKind(game);
    completion[kind]++;
    const whiteScores: number[] = [];
    let lead = 0, material = game.startMaterialCp;
    if (!Number.isFinite(material)) throw new Error('Expected finite initial material');
    for (const move of game.moves) {
      if (move.side !== 0 && move.side !== 1) throw new Error('Expected mover 0 or 1');
      if (!Number.isFinite(move.materialCp)) throw new Error('Expected finite material');
      const choice = choiceMetrics(move.grades);
      choices.push(choice);
      const whiteCp = choice.bestCp * (move.side === 0 ? 1 : -1);
      whiteScores.push(whiteCp);
      const leader = Math.abs(whiteCp) >= 100 ? Math.sign(whiteCp) : 0;
      if (leader) {
        if (lead && leader !== lead) leadChanges++;
        lead = leader;
      }
      tension += Number(Math.abs(whiteCp) <= 150);
      swings.push(Math.abs(move.materialCp - material));
      material = move.materialCp;
      handovers += Number(!move.heldTurn);
      if (choice.distinct >= 2) families.set(move.family, (families.get(move.family) ?? 0) + 1);
      const offered = new Set(move.offeredFeatures), played = new Set(move.playedFeatures);
      opportunities += Number(offered.size > 0);
      activations += Number(played.size > 0);
      for (const feature of offered) {
        const row = featureRows.get(feature) ?? { offers: 0, uses: 0 };
        row.offers++;
        if (played.has(feature)) row.uses++;
        featureRows.set(feature, row);
      }
      if ([...played].some(feature => !offered.has(feature))) throw new Error('Played feature must be offered');
    }
    if (kind !== 'capped') {
      const exposed = [whiteScores.some(cp => cp <= -300), whiteScores.some(cp => cp >= 300)];
      exposedSides += exposed.filter(Boolean).length;
      comebackWins += Number(game.winner !== null && exposed[game.winner]);
      const tail = agony(whiteScores, game.winner);
      if (tail) tails.push(tail.agonyActions);
    }
    const [white, black] = holdings(game);
    for (const item of new Set([...white.keys(), ...black.keys()])) {
      const both = [white.get(item), black.get(item)];
      if (kind !== 'capped') {
        for (const side of [0, 1] as const) {
          const h = both[side];
          if (!h) continue;
          held++;
          if (h.offered && h.spentAt === undefined && game.winner !== side) dead++;
        }
      }
      const initial = both.flatMap((h, side) => h?.initial ? [{ side: side as Side, at: h.spentAt }] : []);
      if (!initial.length) continue;
      const mirrored = initial.length === 2, key = JSON.stringify([item, mirrored]);
      const row = itemRows.get(key) ?? { item, mirrored, holdings: 0, used: 0, scored: 0, points: 0 };
      const spenders = initial.flatMap(r => r.at === undefined ? [] : [{ side: r.side, at: r.at }]).sort((a, b) => a.at - b.at);
      row.holdings += initial.length;
      row.used += spenders.length;
      const side = mirrored ? spenders[0]?.side : initial[0].side;
      const score = side === undefined ? null : scoreFor(game, side);
      if (score !== null) {
        row.scored++;
        row.points += score;
      }
      itemRows.set(key, row);
    }
  }
  const n = games.length, decisions = choices.length;
  const agency = mean(choices.map(r => r.agency));
  const nontrivial = choices.filter(r => r.nontrivial).length;
  const share = ratio(tension, decisions), finished = n - completion.capped;
  const top = [...families].sort((a, b) => b[1] - a[1])[0];
  return {
    completion: {
      games: n, counts: completion,
      shares: Object.fromEntries(Object.entries(completion).map(([kind, count]) => [kind, ratio(count, n)])),
      decisiveShare: ratio(completion.naturalDecisive + completion.adjudicatedDecisive, n),
      drawShare: ratio(completion.naturalDraw + completion.adjudicatedDraw, n),
    },
    funScore: n ? Math.round(100 * (0.30 * (agency ?? 0) + 0.25 * (ratio(nontrivial, decisions) ?? 0) + 0.20 * (share ?? 0)
      + 0.15 * Math.min(1, leadChanges / n / 2) + 0.10 * finished / n)) : null,
    decisions, meanActions: round(ratio(decisions, n)), meanHandovers: round(ratio(handovers, n)),
    agency: round(agency, 4), nontrivial, nontrivialPct: percent(ratio(nontrivial, decisions)),
    avgLegal: round(mean(choices.map(r => r.legal))),
    avgDistinct: round(mean(choices.map(r => r.distinct))),
    avgViable: round(mean(choices.map(r => r.viable))),
    leadChanges, meanLeadChanges: round(ratio(leadChanges, n)), tensionPct: percent(share),
    meanMaterialSwingCp: round(mean(swings)), maxMaterialSwingCp: swings.length ? swings.reduce((max, cp) => Math.max(max, cp), 0) : null,
    comeback: { wins: comebackWins, exposed: exposedSides, rate: ratio(comebackWins, exposedSides) },
    agony: { games: tails.length, actions: tails, meanActions: round(mean(tails)) },
    features: {
      opportunities, activations,
      byFeature: Object.fromEntries(featureRows),
      topFamily: top?.[0] ?? null,
      topFamilyPct: top ? percent(ratio(top[1], [...families.values()].reduce((a, b) => a + b, 0))) : null,
    },
    deadItems: { dead, held, rate: ratio(dead, held) },
    itemUsage: [...itemRows.values()].map(({ points, ...r }) => ({
      ...r, usage: round(ratio(r.used, r.holdings), 4), score: round(ratio(points, r.scored), 4),
    })),
  };
}
