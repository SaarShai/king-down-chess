/**
 * Balance Lab 2.0 statistics: Wilson and pair-bootstrap intervals, Bradley–Terry ratings, game
 * length, draws, card use, the Browne lead metrics, evaluator agreement, and a certification
 * artifact in the shape of `docs/balance/target-contexts.json`.
 *
 * A verdict follows docs/balance/FRAMEWORK.md: pass needs the whole interval inside the band, fail
 * needs it wholly outside, and a crossing interval (or too few pairs) is no-data.
 */
import { CP_CLAMP, DEAD_BAND } from '../../sim/weights';
import { mulberry32 } from '../../sim/rng';
import type { TargetContext } from '../context';
import { ELO_PER_PAWN, armsFor } from './contexts';
import type { Arm, LabMode, LabRecord } from './types';

export interface Interval { lo: number; hi: number }

/**
 * Wilson score interval for k successes in n trials (95% by default). `k` may hold halves: a draw
 * counted as half a win is an approximation of a binomial score, and the report says so.
 */
export function wilson(k: number, n: number, z = 1.96): Interval & { p: number } {
  if (n <= 0) return { p: NaN, lo: 0, hi: 1 };
  const p = k / n, z2 = z * z, den = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / den;
  const half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / den;
  return { p, lo: Math.max(0, mid - half), hi: Math.min(1, mid + half) };
}

/** Percentile bootstrap of the mean over clusters (colour-swapped pairs), seeded and repeatable. */
export function bootstrapMean(clusters: readonly (readonly number[])[], reps = 2000, seed = 1, level = 0.95): Interval & { mean: number } {
  const flat = clusters.flat();
  const mean = flat.length ? flat.reduce((a, b) => a + b, 0) / flat.length : NaN;
  if (clusters.length < 2) return { mean, lo: 0, hi: 1 };
  const rng = mulberry32(seed);
  const means: number[] = [];
  for (let r = 0; r < reps; r++) {
    let sum = 0, n = 0;
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[Math.floor(rng() * clusters.length)];
      for (const x of c) { sum += x; n++; }
    }
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  const at = (q: number): number => means[Math.min(reps - 1, Math.max(0, Math.floor(q * reps)))];
  return { mean, lo: at((1 - level) / 2), hi: at(1 - (1 - level) / 2) };
}

/** Elo of a score against the reference; a score of 0 or 1 is clamped and flagged. */
export function scoreElo(s: number): { elo: number; clamped: boolean } {
  const c = Math.min(0.999, Math.max(0.001, s));
  return { elo: -400 * Math.log10(1 / c - 1), clamped: c !== s };
}
export const eloPawns = (elo: number): number => elo / ELO_PER_PAWN;

export interface Rating { entrant: string; elo: number; se: number; games: number }

/**
 * Bradley–Terry with a first-move term, by Newton's method on game scores (a draw is half a win):
 * P(White scores) = sigma(r_white - r_black + w). A weak Gaussian prior (`ridge`, on the logit scale,
 * on the ratings and on w) keeps a perfect score finite and a disconnected schedule solvable; each component then centres on 0.
 */
export function bradleyTerry(games: readonly { white: string; black: string; result: number }[], ridge = 0.05): { ratings: Rating[]; white: number; whiteSe: number } {
  const names = [...new Set(games.flatMap(g => [g.white, g.black]))].sort();
  const idx = new Map(names.map((n, i) => [n, i]));
  const k = names.length + 1, wAt = names.length;
  const th = new Float64Array(k);
  let H = new Float64Array(k * k);
  for (let iter = 0; iter < 100; iter++) {
    const g = new Float64Array(k);
    H = new Float64Array(k * k);
    for (let i = 0; i < names.length; i++) { g[i] -= ridge * th[i]; H[i * k + i] += ridge; }
    g[wAt] -= ridge * th[wAt]; H[wAt * k + wAt] += ridge;
    for (const gm of games) {
      const a = idx.get(gm.white)!, b = idx.get(gm.black)!;
      const p = 1 / (1 + Math.exp(-(th[a] - th[b] + th[wAt])));
      const res = gm.result - p, v = p * (1 - p);
      const grad: [number, number][] = a === b ? [[wAt, 1]] : [[a, 1], [b, -1], [wAt, 1]];
      for (const [i, gi] of grad) {
        g[i] += res * gi;
        for (const [j, gj] of grad) H[i * k + j] += v * gi * gj;
      }
    }
    const step = solve(H, g, k);
    for (let i = 0; i < k; i++) th[i] += step[i];
    if (Math.max(...step.map(Math.abs)) < 1e-10) break;
  }
  const cov = invert(H, k);
  const E = 400 / Math.LN10;
  // Centre each connected component on 0, so a rating reads against its own field.
  const comp = components(names, games, idx);
  const centre = new Map<number, number>();
  for (const [c, members] of comp) centre.set(c, members.reduce((s, i) => s + th[i], 0) / members.length);
  const compOf = new Map<number, number>();
  for (const [c, members] of comp) for (const i of members) compOf.set(i, c);
  const ratings = names.map((n, i) => ({
    entrant: n, elo: (th[i] - centre.get(compOf.get(i)!)!) * E, se: Math.sqrt(Math.max(0, cov[i * k + i])) * E,
    games: games.filter(gm => gm.white === n || gm.black === n).length,
  }));
  return { ratings, white: th[wAt] * E, whiteSe: Math.sqrt(Math.max(0, cov[wAt * k + wAt])) * E };
}

function components(names: readonly string[], games: readonly { white: string; black: string }[], idx: Map<string, number>): Map<number, number[]> {
  const parent = names.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const g of games) parent[find(idx.get(g.white)!)] = find(idx.get(g.black)!);
  const out = new Map<number, number[]>();
  names.forEach((_, i) => { const r = find(i); out.set(r, [...(out.get(r) ?? []), i]); });
  return out;
}

function solve(H: Float64Array, g: Float64Array, k: number): Float64Array {
  const inv = invert(H, k), out = new Float64Array(k);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) out[i] += inv[i * k + j] * g[j];
  return out;
}

/** Gauss–Jordan inverse with partial pivoting and a tiny ridge. */
function invert(M: Float64Array, k: number): Float64Array {
  const w = 2 * k, a = new Float64Array(k * w);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) a[i * w + j] = M[i * k + j] + (i === j ? 1e-12 : 0);
    a[i * w + k + i] = 1;
  }
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(a[r * w + c]) > Math.abs(a[p * w + c])) p = r;
    if (p !== c) for (let j = 0; j < w; j++) { const t = a[c * w + j]; a[c * w + j] = a[p * w + j]; a[p * w + j] = t; }
    const d = a[c * w + c] || 1e-12;
    for (let j = 0; j < w; j++) a[c * w + j] /= d;
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = a[r * w + c];
      if (f) for (let j = 0; j < w; j++) a[r * w + j] -= f * a[c * w + j];
    }
  }
  const out = new Float64Array(k * k);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) out[i * k + j] = a[i * w + k + j];
  return out;
}

const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export interface Browne { drama: number; uncertaintyLate: number; leadChange: number; killerMove: number; permanence: number; decisionCost: number }
/** Mean Browne lead metrics over games; `decisionCost` is bits per side per game (needs `multiPv`). */
export function browne(recs: readonly LabRecord[]): Browne {
  return {
    drama: mean(recs.map(r => r.lead.drama)),
    uncertaintyLate: mean(recs.map(r => r.lead.uncertaintyLate)),
    leadChange: mean(recs.map(r => r.lead.leadChange)),
    killerMove: mean(recs.map(r => r.lead.killerMove)),
    permanence: mean(recs.map(r => r.lead.permanence)),
    decisionCost: mean(recs.map(r => (r.lead.decisionCost[0] + r.lead.decisionCost[1]) / 2)),
  };
}

export interface CardUse { card: string; held: number; played: number; playRate: number; deadRate: number; firstPly: number }
/** Per card: hands that held it, how many played it, and the mean ply of the play. */
export function cardUse(recs: readonly LabRecord[]): CardUse[] {
  const m = new Map<string, { held: number; played: number; plies: number[] }>();
  for (const r of recs) {
    for (const side of [0, 1] as const) {
      for (const card of new Set(r.hands[side])) {
        const e = m.get(card) ?? { held: 0, played: 0, plies: [] };
        e.held++;
        const play = r.cardPlays.find(p => p.side === side && p.card === card);
        if (play) { e.played++; e.plies.push(play.ply); }
        m.set(card, e);
      }
    }
  }
  return [...m].map(([card, e]) => ({ card, held: e.held, played: e.played, playRate: e.played / e.held, deadRate: 1 - e.played / e.held, firstPly: mean(e.plies) }))
    .sort((a, b) => a.card.localeCompare(b.card));
}

export interface Agreement { n: number; pearson: number; meanAbsCp: number; signAgree: number }
/**
 * Evaluator agreement in games where the two sides search with different evaluators: each pair of
 * adjacent plies by the two sides gives two scores of nearly the same position, both from White's
 * view. Pearson r and mean |difference| on clamped scores; sign agreement where both leave the dead band.
 */
export function agreement(recs: readonly LabRecord[]): Agreement {
  const xs: number[] = [], ys: number[] = [];
  let same = 0, signed = 0;
  const clamp = (c: number): number => Math.max(-CP_CLAMP, Math.min(CP_CLAMP, c));
  for (const r of recs) {
    if (r.evaluators[0] === r.evaluators[1]) continue;
    for (let i = 1; i < r.moves.length; i++) {
      const a = r.moves[i - 1], b = r.moves[i];
      if (a.cp === undefined || b.cp === undefined || a.by === b.by) continue;
      // Orient as (residual, linear).
      const [res, lin] = r.evaluators[a.by ?? 0] === 'residual' ? [a.cp, b.cp] : [b.cp, a.cp];
      xs.push(clamp(res)); ys.push(clamp(lin));
      if (Math.abs(res) > DEAD_BAND && Math.abs(lin) > DEAD_BAND) { signed++; if (Math.sign(res) === Math.sign(lin)) same++; }
    }
  }
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return {
    n: xs.length, pearson: sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN,
    meanAbsCp: mean(xs.map((x, i) => Math.abs(x - ys[i]))), signAgree: signed ? same / signed : NaN,
  };
}

export type Verdict = 'pass' | 'fail' | 'no-data' | 'report-only';
/** Pairs below this give no verdict at all, whatever the interval says. */
export const MIN_PAIRS = 30;

export interface ArmSummary {
  mode: LabMode; arm: string; subject: string; reference: string; mirror: boolean;
  games: number; pairs: number; wins: number; draws: number; losses: number;
  score: number; scoreWilson: Interval; scoreBoot: Interval;
  elo: number; eloInterval: Interval; pawns: number; pawnsInterval: Interval; clamped: boolean;
  drawRate: number; drawWilson: Interval; whiteScore: number;
  plies: number; turns: number; reasons: Record<string, number>;
  browne: Browne; subjectPlayRate: number; deadRate: number;
  band?: Arm['band']; verdict: Verdict; verdictReason: string;
  specKey: string; src: string;
}

/** One arm's summary. The worth interval is the wider of the Wilson and pair-bootstrap intervals. */
export function summarizeArm(recs: readonly LabRecord[], band?: Arm['band']): ArmSummary {
  const r0 = recs[0];
  const subject = r0.subjectWhite ? r0.white : r0.black, reference = r0.subjectWhite ? r0.black : r0.white;
  const mirror = recs.every(r => r.subjectWhite) && subject === reference;
  const s = recs.map(r => r.subjectScore);
  const wins = s.filter(x => x === 1).length, draws = s.filter(x => x === 0.5).length, losses = s.length - wins - draws;
  const byPair = new Map<number, number[]>();
  for (const r of recs) byPair.set(r.pairId, [...(byPair.get(r.pairId) ?? []), r.subjectScore]);
  const w = wilson(wins + draws / 2, s.length);
  const boot = bootstrapMean([...byPair.values()], 2000, 0x1ab2);
  const score = mean(s);
  const lo = Math.min(w.lo, boot.lo), hi = Math.max(w.hi, boot.hi);
  const e = scoreElo(score), eLo = scoreElo(lo), eHi = scoreElo(hi);
  const reasons: Record<string, number> = {};
  for (const r of recs) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  const subjectSide = (r: LabRecord): 0 | 1 => (r.subjectWhite ? 0 : 1);
  const subjectHeld = recs.reduce((n, r) => n + r.hands[subjectSide(r)].length, 0);
  const subjectPlayed = recs.reduce((n, r) => n + r.cardPlays.filter(p => p.side === subjectSide(r)).length, 0);
  const held = recs.reduce((n, r) => n + r.hands[0].length + r.hands[1].length, 0);
  const played = recs.reduce((n, r) => n + r.cardPlays.length, 0);
  const pawnsInterval = { lo: eloPawns(eLo.elo), hi: eloPawns(eHi.elo) };
  let verdict: Verdict = 'report-only', verdictReason = mirror ? 'a mirror arm: first-move edge and draws only' : 'no band applies to this comparison';
  if (band && !mirror) {
    if (byPair.size < MIN_PAIRS) { verdict = 'no-data'; verdictReason = `${byPair.size} pairs; a verdict needs at least ${MIN_PAIRS}`; }
    else if (pawnsInterval.lo >= band.min && pawnsInterval.hi <= band.max) { verdict = 'pass'; verdictReason = `worth interval inside ${band.min}-${band.max} pawns (${band.basis})`; }
    else if (pawnsInterval.hi < band.min || pawnsInterval.lo > band.max) { verdict = 'fail'; verdictReason = `worth interval outside ${band.min}-${band.max} pawns (${band.basis})`; }
    else { verdict = 'no-data'; verdictReason = `worth interval crosses the band ${band.min}-${band.max} pawns`; }
  }
  return {
    mode: r0.mode, arm: r0.arm, subject, reference, mirror,
    games: s.length, pairs: byPair.size, wins, draws, losses,
    score, scoreWilson: { lo: w.lo, hi: w.hi }, scoreBoot: { lo: boot.lo, hi: boot.hi },
    elo: e.elo, eloInterval: { lo: eLo.elo, hi: eHi.elo }, pawns: eloPawns(e.elo), pawnsInterval, clamped: e.clamped || eLo.clamped || eHi.clamped,
    drawRate: draws / s.length, drawWilson: wilson(draws, s.length), whiteScore: mean(recs.map(r => r.result)),
    plies: mean(recs.map(r => r.plies)), turns: mean(recs.map(r => r.turns)), reasons,
    browne: browne(recs), subjectPlayRate: subjectHeld ? subjectPlayed / subjectHeld : NaN, deadRate: held ? 1 - played / held : NaN,
    ...(band ? { band } : {}), verdict, verdictReason, specKey: r0.specKey, src: r0.src,
  };
}

export interface ModeSummary {
  mode: LabMode; games: number; arms: ArmSummary[];
  bt: ReturnType<typeof bradleyTerry>; cards: CardUse[]; agreement?: Agreement;
  drawRate: number; plies: number; turns: number; browne: Browne;
}

/** Every mode's summary, arms in schedule order. */
export function summarize(recs: readonly LabRecord[]): ModeSummary[] {
  const modes = [...new Set(recs.map(r => r.mode))];
  return modes.map(mode => {
    const mine = recs.filter(r => r.mode === mode);
    const bands = new Map(armsFor({ mode }).map(a => [a.id, a.band]));
    const order = [...new Set(mine.map(r => r.arm))];
    return {
      mode, games: mine.length,
      arms: order.map(a => summarizeArm(mine.filter(r => r.arm === a), bands.get(a))),
      bt: bradleyTerry(mine),
      cards: cardUse(mine),
      ...(mode === 'eval-parity' ? { agreement: agreement(mine) } : {}),
      drawRate: mine.filter(r => r.result === 0.5).length / mine.length,
      plies: mean(mine.map(r => r.plies)), turns: mean(mine.map(r => r.turns)), browne: browne(mine),
    };
  });
}

/**
 * A file in the shape of `docs/balance/target-contexts.json` (`{ reason, contexts }`, each context
 * `{ sourceHash, specKey, reason }`). Only a passing arm becomes a context. The file is a candidate
 * for source review; the lab never writes `docs/balance/target-contexts.json` itself.
 */
export function certification(summaries: readonly ModeSummary[], generated: string): { reason: string; contexts: TargetContext[]; lab2: unknown } {
  const arms = summaries.flatMap(s => s.arms);
  const contexts: TargetContext[] = arms.filter(a => a.verdict === 'pass').map(a => ({
    sourceHash: a.src, specKey: a.specKey,
    reason: `Balance Lab 2.0 ${a.mode} ${a.arm}: ${a.verdictReason}; ${a.pairs} pairs, ${a.pawnsInterval.lo.toFixed(2)} to ${a.pawnsInterval.hi.toFixed(2)} pawns. Candidate: review the source and full flags before you copy it.`,
  }));
  return {
    reason: contexts.length
      ? `${contexts.length} arm(s) pass their worth band. Each context is a candidate until a source review checks the run against the declared target.`
      : 'No arm passes its worth band at this sample. A verdict needs the whole interval inside the band and at least 30 pairs.',
    contexts,
    lab2: {
      generated,
      verdicts: arms.map(a => ({ mode: a.mode, arm: a.arm, verdict: a.verdict, reason: a.verdictReason, pairs: a.pairs, games: a.games, score: a.score, pawns: a.pawnsInterval, specKey: a.specKey, sourceHash: a.src })),
    },
  };
}

const f = (x: number, d = 3): string => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
const iv = (i: Interval, d = 3): string => `${f(i.lo, d)} to ${f(i.hi, d)}`;
/** A table cell: a `|` in a name (`Spirit:HolyLight|Firewall`) must not end the cell. */
const cell = (t: string): string => t.replace(/\|/g, '\\|');

/** A Markdown report of the summaries. */
export function renderReport(summaries: readonly ModeSummary[]): string {
  const out: string[] = [];
  for (const s of summaries) {
    out.push(`### ${s.mode}`, '', `${s.games} games. Draws ${f(s.drawRate * 100, 1)}%. Mean ${f(s.plies, 1)} plies (${f(s.turns, 1)} full moves). Browne: drama ${f(s.browne.drama)}, late uncertainty ${f(s.browne.uncertaintyLate)}, lead change ${f(s.browne.leadChange)}, decision cost ${f(s.browne.decisionCost, 2)} bits a side.`, '');
    out.push('| Arm | Games | W-D-L | Score | Score 95% (wider of Wilson, bootstrap) | Pawns | Draws | Plies | Drama | Late unc. | Lead ch. | Subject play rate | Verdict |',
      '|---|---:|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|');
    for (const a of s.arms) {
      const lo = Math.min(a.scoreWilson.lo, a.scoreBoot.lo), hi = Math.max(a.scoreWilson.hi, a.scoreBoot.hi);
      out.push(`| ${cell(a.arm)} | ${a.games} | ${a.wins}-${a.draws}-${a.losses} | ${f(a.score)} | ${f(lo)} to ${f(hi)} | ${f(a.pawns, 2)} (${iv(a.pawnsInterval, 2)})${a.clamped ? ' clamped' : ''} | ${f(a.drawRate * 100, 0)}% | ${f(a.plies, 0)} | ${f(a.browne.drama)} | ${f(a.browne.uncertaintyLate)} | ${f(a.browne.leadChange)} | ${f(a.subjectPlayRate, 2)} | ${a.verdict}: ${cell(a.verdictReason)} |`);
    }
    out.push('', `Bradley-Terry (weak prior, each schedule component centred on 0; first-move term ${f(s.bt.white, 0)} ± ${f(s.bt.whiteSe, 0)} Elo):`, '',
      '| Entrant | Elo | SE | Games |', '|---|---:|---:|---:|',
      ...s.bt.ratings.map(r => `| ${cell(r.entrant)} | ${f(r.elo, 0)} | ${f(r.se, 0)} | ${r.games} |`), '');
    if (s.cards.length) {
      out.push('| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |', '|---|---:|---:|---:|---:|---:|',
        ...s.cards.map(c => `| ${c.card} | ${c.held} | ${c.played} | ${f(c.playRate, 2)} | ${f(c.deadRate, 2)} | ${f(c.firstPly, 1)} |`), '');
    }
    if (s.agreement) out.push(`Evaluator agreement (adjacent plies, residual vs linear): ${s.agreement.n} score pairs, Pearson r ${f(s.agreement.pearson)}, mean |difference| ${f(s.agreement.meanAbsCp, 0)} cp, sign agreement ${f(s.agreement.signAgree)} outside the ±${DEAD_BAND} cp dead band.`, '');
  }
  return out.join('\n');
}
