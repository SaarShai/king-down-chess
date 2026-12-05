/** Descriptive study reports. Registered campaign intervals use the full matched family. */
import { DEAD_BAND } from '../../sim/weights';
import { MATE } from '../../ai/search';
import { mulberry32 } from '../../sim/rng';
import type { TargetContext } from '../context';
import { armsFor } from './contexts';
import type { Arm, LabMode, LabRecord } from './types';
import { eligiblePair, type PositionPair } from './positions';
import { armPentanomials, pentanomialOf, SprtTracker, sprtVerdict, type SprtConfig, type SprtState } from './pentanomial-sprt';
import { LabError } from './campaign';
import type { ArmState, Band, ReplayedArm } from './adaptive-matchmaker';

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

export interface Rating { entrant: string; elo: number; se: number; games: number }

/**
 * Bradley–Terry with a first-move term, by Newton's method on game scores (a draw is half a win):
 * P(White scores) = sigma(r_white - r_black + w). A weak Gaussian prior (`ridge`, on the logit scale,
 * on the ratings and on w) keeps a perfect score finite and a disconnected schedule solvable; each component then centres on 0.
 */
export function bradleyTerry(games: readonly { white: string; black: string; result: number }[], ridge = 0.05): { ratings: Rating[]; white: number; whiteSe: number; connected: boolean } {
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
  return { ratings, white: th[wAt] * E, whiteSe: Math.sqrt(Math.max(0, cov[wAt * k + wAt])) * E, connected: comp.size === 1 };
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

export interface Agreement {
  n: number; pearson: number; meanAbsCp: number; medianAbsCp: number; whiteBiasCp: number;
  signAgree: number; moveDisagreements: number; fallbacks: number; incomplete: number; mateChanges: number;
}

export function pearson(n: number, x: number, y: number, xx: number, yy: number, xy: number): number {
  const vx = n * xx - x * x, vy = n * yy - y * y;
  return vx > 0 && vy > 0 ? Math.max(-1, Math.min(1, (n * xy - x * y) / Math.sqrt(vx * vy))) : NaN;
}

/** Compare joined searches. Forced mates, incomplete grades and fallbacks stay outside finite cp. */
export function agreement(pairs: readonly PositionPair[]): Agreement {
  const deltas: number[] = [];
  let n = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0, signed = 0, signs = 0;
  let fallbacks = 0, incomplete = 0, mateChanges = 0, moveDisagreements = 0;
  const mate = (cp: number): number => Math.abs(cp) >= MATE - 1000 ? Math.sign(cp) : 0;
  for (const pair of pairs) {
    const [a, b] = pair, l = a.whiteCp, r = b.whiteCp;
    if (pair.some(v => v.effective !== v.requested || v.fallbackLeaves > 0)) fallbacks++;
    if (pair.some(v => v.incomplete)) { incomplete++; continue; }
    if (mate(l) !== mate(r)) mateChanges++;
    if (a.move !== b.move) moveDisagreements++;
    if (!eligiblePair(pair)) continue;
    n++; x += l; y += r; xx += l * l; yy += r * r; xy += l * r;
    deltas.push(Math.abs(r - l));
    if (Math.abs(l) > DEAD_BAND && Math.abs(r) > DEAD_BAND) {
      signed++;
      if (Math.sign(l) === Math.sign(r)) signs++;
    }
  }
  deltas.sort((a, b) => a - b);
  return {
    n, pearson: pearson(n, x, y, xx, yy, xy), meanAbsCp: mean(deltas),
    medianAbsCp: n ? (deltas[Math.floor((n - 1) / 2)] + deltas[Math.floor(n / 2)]) / 2 : NaN,
    whiteBiasCp: n ? (y - x) / n : NaN, signAgree: signed ? signs / signed : NaN,
    moveDisagreements, fallbacks, incomplete, mateChanges,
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
  /** Present only when the caller gives an SPRT config and the arm is not a mirror. */
  sprt?: SprtState;
}

/**
 * SPRT options of a report. `batch` replays the sequential run's tracker; without it the verdict uses plain
 * Wald bounds. The pair budget is the run's (its planner stops an arm at its cap), not a report option.
 */
export interface SprtOptions { sprt?: SprtConfig; batch?: number }

/**
 * The SPRT state of one arm's complete colour-swapped pairs (pair order). With `batch`, a tracker with
 * that batch size replays the cumulative counts after batch, 2 x batch, ... pairs and after the last
 * pair, as a sequential run of that batch size saw them, so the overshoot-corrected verdict is the run's.
 * A tracker MLE failure on the final counts gives an INCONCLUSIVE state with `error`. Merged or duplicate rows
 * (`armPentanomials`) and a stateless MLE failure throw a LabError that names the arm.
 */
export function armSprt(recs: readonly LabRecord[], cfg: SprtConfig, o: { batch?: number } = {}): SprtState {
  const fail = (e: unknown): never => { throw new LabError(`SPRT of arm ${recs[0]?.arm}: ${e instanceof Error ? e.message : String(e)}`); };
  let points: number[] = [];
  try { points = recs.length ? armPentanomials(recs).get(recs[0].arm)?.points ?? [] : []; } catch (e) { fail(e); }
  if (o.batch === undefined) { try { return sprtVerdict(pentanomialOf(points), cfg); } catch (e) { return fail(e); } }
  const t = new SprtTracker(cfg, o.batch);
  let state = t.update([0, 0, 0, 0, 0]);
  for (let n = o.batch; n < points.length + o.batch; n += o.batch) state = t.update(pentanomialOf(points.slice(0, Math.min(n, points.length))));
  return state;
}

/** One arm's summary. The worth interval is the wider of the Wilson and pair-bootstrap intervals. */
export function summarizeArm(recs: readonly LabRecord[], band?: Arm['band'], sprt?: SprtConfig, o: { batch?: number } = {}): ArmSummary {
  const r0 = recs[0];
  if (recs.some(r => r.src !== r0.src || r.specKey !== r0.specKey || r.endProfile !== r0.endProfile)) {
    throw new Error('Mixed source, experiment or end profile in arm ' + r0.arm);
  }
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
  const pawnsInterval = { lo: NaN, hi: NaN };
  let verdict: Verdict = 'report-only', verdictReason = mirror ? 'a mirror arm: first-move edge and draws only' : 'no band applies to this comparison';
  if (band && !mirror) {
    if (byPair.size < MIN_PAIRS) { verdict = 'no-data'; verdictReason = `${byPair.size} pairs; a verdict needs at least ${MIN_PAIRS}`; }
    else {
      verdict = 'no-data';
      verdictReason = r0.mode === 'pairs55'
        ? 'Missing a registered matched empty, singleton and eight-file pawn-odds design'
        : 'Missing a registered matched pawn-odds calibration';
    }
  }
  return {
    mode: r0.mode, arm: r0.arm, subject, reference, mirror,
    games: s.length, pairs: byPair.size, wins, draws, losses,
    score, scoreWilson: { lo: w.lo, hi: w.hi }, scoreBoot: { lo: boot.lo, hi: boot.hi },
    elo: e.elo, eloInterval: { lo: eLo.elo, hi: eHi.elo }, pawns: NaN, pawnsInterval, clamped: e.clamped || eLo.clamped || eHi.clamped,
    drawRate: draws / s.length, drawWilson: wilson(draws, s.length), whiteScore: mean(recs.map(r => r.result)),
    plies: mean(recs.map(r => r.plies)), turns: mean(recs.map(r => r.turns)), reasons,
    browne: browne(recs), subjectPlayRate: subjectHeld ? subjectPlayed / subjectHeld : NaN, deadRate: held ? 1 - played / held : NaN,
    ...(band ? { band } : {}), verdict, verdictReason, specKey: r0.specKey, src: r0.src,
    ...(sprt && !mirror ? { sprt: armSprt(recs, sprt, o) } : {}),
  };
}

export interface ModeSummary {
  mode: LabMode; games: number; arms: ArmSummary[];
  bt: ReturnType<typeof bradleyTerry>; cards: CardUse[];
  drawRate: number; plies: number; turns: number; browne: Browne;
  /** The SPRT config, only when the caller gives one. */
  sprt?: SprtConfig;
}

/** Every mode's summary, arms in schedule order. */
export function summarize(recs: readonly LabRecord[], opts: SprtOptions = {}): ModeSummary[] {
  const { sprt, ...rest } = opts;
  const modes = [...new Set(recs.map(r => r.mode))];
  return modes.map(mode => {
    const mine = recs.filter(r => r.mode === mode);
    const bands = new Map(armsFor({ mode }).map(a => [a.id, a.band]));
    const order = [...new Set(mine.map(r => r.arm))];
    return {
      mode, games: mine.length,
      arms: order.map(a => summarizeArm(mine.filter(r => r.arm === a), bands.get(a), sprt, rest)),
      bt: bradleyTerry(mine),
      cards: cardUse(mine),
      drawRate: mine.filter(r => r.result === 0.5).length / mine.length,
      plies: mean(mine.map(r => r.plies)), turns: mean(mine.map(r => r.turns)), browne: browne(mine),
      ...(sprt ? { sprt } : {}),
    };
  });
}

/**
 * Keep the historical report shape for study callers. Promotion uses the registered collection.
 */
export function certification(summaries: readonly ModeSummary[], generated: string): { reason: string; contexts: TargetContext[]; lab2: unknown } {
  const arms = summaries.flatMap(s => s.arms);
  return {
    reason: summaries.some(s => !s.bt.connected) ? 'Comparison graph is disconnected. Study results remain unresolved.' :
      'Study reports require independent registration and matched evidence for promotion.',
    contexts: [],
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

const STATE_ORDER: Record<ArmState, number> = { 'flagged-high': 0, 'flagged-low': 1, undecided: 2, cleared: 3 };

/**
 * The matchmaker state table of an adaptive run (from `adaptiveReportStates`). Flagged arms come first, then
 * undecided arms, then cleared arms; in each group, by mean pair score, then by id. `alpha` is the
 * family-wise bound: each arm uses alpha / (number of arms). `cap` is the most pairs an arm may play.
 * `unfinished`: the first round that is not complete, when the run has not finished.
 */
export function renderAdaptiveStates(arms: readonly ReplayedArm[], o: { band: Band; alpha: number; cap: number; unfinished?: number }): string {
  const n = (s: ArmState): number => arms.filter(a => a.state === s).length;
  const mean = (a: ReplayedArm): number => (Number.isFinite(a.mean) ? a.mean : -1);
  const rows = [...arms].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || mean(a) - mean(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const state = (a: ReplayedArm): string => (a.state === 'undecided' && a.pairs >= o.cap ? 'undecided (cap reached)' : a.state);
  return [
    '### Adaptive matchmaker states', '',
    `These are the states of the run's matchmaker. The report replays the run's planner over the games on disk, round by round, and checks each state against it.${o.unfinished === undefined ? '' : ` The run has not finished: round ${o.unfinished} is not complete on disk, so the table shows the states after the complete rounds only.`} The band is ${o.band.lo} to ${o.band.hi} of the mean pair score. Each arm has an empirical-Bernstein confidence sequence at alpha ${o.alpha}/${arms.length}. By the Bonferroni bound, the chance that any arm's sequence ever misses its true mean is at most ${o.alpha}. A sequence is valid at any stopping time. An arm is cleared when its sequence is inside the band. It is flagged when its sequence is fully above or below the band. Otherwise it is undecided. An arm plays at most ${o.cap} pairs. States: ${n('cleared')} cleared, ${n('undecided')} undecided, ${n('flagged-high')} flagged high, ${n('flagged-low')} flagged low.`, '',
    '| Arm | State | Pairs | Pairs at decision | Mean pair score | Confidence sequence |', '|---|---|---:|---:|---:|---|',
    ...rows.map(a => `| ${cell(a.id)} | ${state(a)} | ${a.pairs} | ${a.decidedAt ?? 'n/a'} | ${f(a.mean)} | ${a.pairs ? `${f(a.lo)} to ${f(a.hi)}` : 'n/a'} |`),
  ].join('\n');
}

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
    const tested = s.arms.filter(a => a.sprt);
    if (tested.length) {
      const c = s.sprt;
      out.push('', `Pentanomial SPRT on normalized Elo (nElo, not logistic Elo or pawns)${c ? `: H0 at most ${c.elo0}, H1 at least ${c.elo1}, alpha ${c.alpha}, beta ${c.beta}` : ''}. Ptnml counts pairs with subject points 0, 0.5, 1, 1.5, 2. Bounds are the Wald LLR bounds; a sequential run moves them inward by its overshoot correction. An MLE error on the latest counts shows no LLR; a sequential run tries again at the next batch.`, '',
        '| Arm | Pairs | Ptnml | LLR | Bounds | nElo (95%) | Verdict |', '|---|---:|---|---:|---|---|---|',
        ...tested.map(a => { const p = a.sprt!; return `| ${cell(a.arm)} | ${p.pairs} | ${p.counts.join(', ')} | ${f(p.llr, 2)} | ${f(p.lower + p.o0, 2)} to ${f(p.upper - p.o1, 2)} | ${f(p.nElo, 1)} (${f(p.nEloLo, 1)} to ${f(p.nEloHi, 1)}) | ${p.verdict}${p.error ? ` (MLE error: ${cell(p.error)})` : ''} |`; }));
    }
    out.push('', `Bradley-Terry (weak prior, first-move term ${f(s.bt.white, 0)} ± ${f(s.bt.whiteSe, 0)} Elo).`,
      ...(s.bt.connected ? [] : ['The comparison graph is disconnected. Each component has its own zero.']), '',
      '| Entrant | Elo | SE | Games |', '|---|---:|---:|---:|',
      ...s.bt.ratings.map(r => `| ${cell(r.entrant)} | ${f(r.elo, 0)} | ${f(r.se, 0)} | ${r.games} |`), '');
    if (s.cards.length) {
      out.push('| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |', '|---|---:|---:|---:|---:|---:|',
        ...s.cards.map(c => `| ${c.card} | ${c.held} | ${c.played} | ${f(c.playRate, 2)} | ${f(c.deadRate, 2)} | ${f(c.firstPly, 1)} |`), '');
    }
  }
  return out.join('\n');
}
