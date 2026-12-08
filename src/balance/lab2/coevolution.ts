/**
 * Co-evolution loop of the balance solver (contract: docs/specs/coev-balance-solver/spec.md).
 *
 * The claim: a design is robust when, for every persona, the subject's mean pair score at the subject's
 * best hold is inside the band. Two kinds of adversary exist:
 *
 * - A persona is a playing style on both sides of a game. Each persona is its own arm; the loop never
 *   pools personas. One flagged persona arm flags the design.
 * - A subject hold is the price that the subject's search puts on an unspent use. Only the subject side
 *   uses it. A mirror duel (pentanomial SPRT) picks the strongest hold; the balance verdict is read there.
 *
 * Each arm races once. A design that survives a generation keeps its arm outcomes; it races again only
 * against a persona that it has not met. The family level `alpha` is split evenly over the generations,
 * and each race splits its share over its arms, so the chance of any false flag in the run is at most alpha.
 *
 * The module is pure: it imports no rules, search or game code. The sampler plays the pairs.
 */
import { mulberry32 } from '../../sim/rng';
import type { ArmState, Band } from './adaptive-matchmaker';
import { holdoutStage, raceStage, type HoldoutRow, type Judge, type JudgeDrop, type PairRequest, type PairSampler, type StageConfig, type StageResult } from './multi-fidelity';
import { pentanomialOf, SprtTracker, validateSprt, type Pentanomial, type SprtVerdict } from './pentanomial-sprt';

/** One adversary of a persona arm: the persona on both sides and the subject's hold. */
export interface Adversary { id: string; persona: string; hold: string }

export interface DuelConfig { elo0: number; elo1: number; alpha: number; beta: number; batch: number; capPairs: number }

export interface CoevOptions<D> {
  /** The first design is the live design. */
  designs: readonly D[];
  designKey(d: D): string;
  /** The first persona is the static baseline bot. */
  personas: readonly string[];
  /** Ordered hold grid; holds[liveHold] is the live value. */
  holds: readonly string[];
  liveHold: number;
  mutateDesign?(parents: readonly D[], rng: () => number, seen: ReadonlySet<string>): D[];
  /** A new persona id near a parent, or null. */
  mutatePersona?(parent: string, rng: () => number): string | null;
  generations: number;
  /** Designs raced in one generation. */
  population: number;
  band: Band; alpha: number;
  /** `race.band` and `race.alpha` must equal `band` and `alpha`. */
  race: Omit<StageConfig, 'name' | 'kind' | 'judge' | 'pairOffset' | 'seed'>;
  duel: DuelConfig;
  seed: number;
}

/** One mirror duel: hold B (the challenger) against hold A on the baseline persona. */
export interface DuelRecord {
  arm: string; design: string; holdA: string; holdB: string;
  pairs: number; counts: Pentanomial; llr: number; verdict: SprtVerdict; capped: boolean;
  /** True only when the SPRT passed H1: B is stronger than A. */
  bWins: boolean;
  error?: string;
}

export interface PersonaArm {
  arm: string; adversary: Adversary; generation: number;
  state: ArmState | 'dropped'; reason?: string; pairs: number; mean: number; lo: number; hi: number; decidedAt: number | null;
}

export type CoevVerdict = 'robust-candidate' | 'flagged' | 'open';

export interface DesignRecord<D> {
  key: string; design: D; generation: number;
  bestHold: string; duels: DuelRecord[]; arms: PersonaArm[];
  /** Largest |mean - 0.5| over the persona arms (flagged arms count with their mean); NaN with no data. */
  worstCase: number;
  verdict: CoevVerdict;
}

export interface PersonaRecord { id: string; parent: string | null; generation: number; exploit: number }

export interface GenerationRecord {
  generation: number; alpha: number; newDesigns: string[]; newPersonas: string[];
  duelPairs: number; racePairs: number; race: StageResult | null;
}

export interface CoevResult<D> {
  designs: DesignRecord<D>[];
  personas: PersonaRecord[];
  adversaries: Adversary[];
  generations: GenerationRecord[];
  /** The robust-candidate designs in worst-case order (ties by key). */
  finalists: string[];
  /** `generations` or `no-new-design-or-persona`. */
  stopReason: string;
  alphaPerGeneration: number;
  band: Band;
  /** The race cap; a held-out stage must start at or after it. */
  raceCapPairs: number;
  fidelity: string;
  pairs: number; games: number; cost: number;
}

const SEP = '|';
const isFlag = (s: string): boolean => s === 'flagged-high' || s === 'flagged-low';

function checkName(what: string, x: string): void {
  if (typeof x !== 'string' || !x) throw new Error(`coevolve: ${what} is empty`);
  if (x.includes(SEP)) throw new Error(`coevolve: ${what} ${x} contains "${SEP}"`);
}

/** The race arm id `<design>|<persona>|<hold>`. */
export const raceArmId = (design: string, persona: string, hold: string): string => [design, persona, hold].join(SEP);
/** The duel arm id `duel|<design>|<holdA>|<holdB>`. */
export const duelArmId = (design: string, holdA: string, holdB: string): string => ['duel', design, holdA, holdB].join(SEP);

function checkDuel(d: DuelConfig): void {
  validateSprt({ elo0: d.elo0, elo1: d.elo1, alpha: d.alpha, beta: d.beta });
  if (!(Number.isSafeInteger(d.batch) && d.batch >= 1)) throw new Error(`duel: batch ${d.batch} is not a whole number >= 1`);
  if (!(Number.isSafeInteger(d.capPairs) && d.capPairs >= d.batch && d.capPairs % d.batch === 0)) throw new Error(`duel: capPairs ${d.capPairs} must be a positive multiple of batch ${d.batch}`);
}

/**
 * One mirror duel on arm `duel|<design>|<holdA>|<holdB>`. The sampler returns the pair score of hold B
 * against hold A. A `SprtTracker` with the duel bounds takes the cumulative pentanomial counts once per
 * batch of `batch` pairs (pairs 0, 1, ... of that arm). The duel ends at a verdict or at `capPairs`.
 */
export async function holdDuel(o: { design: string; holdA: string; holdB: string; fidelity: string; duel: DuelConfig }, sampler: PairSampler): Promise<DuelRecord> {
  checkDuel(o.duel);
  const arm = duelArmId(o.design, o.holdA, o.holdB);
  const tracker = new SprtTracker({ elo0: o.duel.elo0, elo1: o.duel.elo1, alpha: o.duel.alpha, beta: o.duel.beta }, o.duel.batch);
  const points: number[] = [];
  let st = tracker.update([0, 0, 0, 0, 0]);
  while (points.length < o.duel.capPairs && st.verdict === 'INCONCLUSIVE') {
    const batch: PairRequest[] = Array.from({ length: o.duel.batch }, (_, j) => ({ arm, stage: 'duel', fidelity: o.fidelity, pair: points.length + j }));
    const out = await sampler(batch);
    if (!Array.isArray(out) || out.length !== batch.length) throw new Error(`holdDuel: the sampler returned ${Array.isArray(out) ? out.length : 'no'} scores for ${batch.length} requests`);
    for (const x of out) {
      if (!(x >= 0 && x <= 1 && Number.isInteger(x * 4))) throw new Error(`holdDuel: pair score ${x} of ${arm} is not a multiple of 0.25 in [0, 1]`);
      points.push(2 * x);
    }
    st = tracker.update(pentanomialOf(points));
  }
  const rec: DuelRecord = {
    arm, design: o.design, holdA: o.holdA, holdB: o.holdB, pairs: points.length, counts: st.counts, llr: st.llr, verdict: st.verdict,
    capped: st.verdict === 'INCONCLUSIVE', bWins: st.verdict === 'H1_PASS',
  };
  if (st.error) rec.error = st.error;
  return rec;
}

/**
 * The robust judge of a race: when one arm of a design is flagged, it drops the other open arms of that
 * design (reason `design-flagged`). `designOf` maps an arm id to its design (default: the part before the
 * first "|").
 */
export function robustJudge(designOf: (arm: string) => string = arm => arm.slice(0, arm.indexOf(SEP))): Judge {
  return views => {
    const bad = new Set<string>();
    for (const v of views) if (isFlag(v.state)) bad.add(designOf(v.id));
    const drop: JudgeDrop[] = [];
    for (const v of views) if (!v.dropped && v.state === 'undecided' && bad.has(designOf(v.id))) drop.push({ id: v.id, reason: 'design-flagged' });
    return { drop };
  };
}

const sameBand = (a: Band, b: Band): boolean => a.lo === b.lo && a.hi === b.hi;

function checkOptions<D>(o: CoevOptions<D>): void {
  if (!o.designs.length) throw new Error('coevolve: no design');
  if (!o.personas.length) throw new Error('coevolve: no persona');
  if (!o.holds.length) throw new Error('coevolve: no hold');
  o.personas.forEach(p => checkName('persona', p));
  o.holds.forEach(h => checkName('hold', h));
  if (new Set(o.personas).size !== o.personas.length) throw new Error('coevolve: persona ids are not unique');
  if (new Set(o.holds).size !== o.holds.length) throw new Error('coevolve: hold ids are not unique');
  if (!(Number.isSafeInteger(o.liveHold) && o.liveHold >= 0 && o.liveHold < o.holds.length)) throw new Error(`coevolve: liveHold ${o.liveHold} is not an index of holds`);
  if (!(Number.isSafeInteger(o.generations) && o.generations >= 1)) throw new Error(`coevolve: generations ${o.generations} is not a whole number >= 1`);
  if (!(Number.isSafeInteger(o.population) && o.population >= 1)) throw new Error(`coevolve: population ${o.population} is not a whole number >= 1`);
  if (!(o.alpha > 0 && o.alpha < 1)) throw new Error(`coevolve: alpha ${o.alpha} is not in (0, 1)`);
  if (!sameBand(o.race.band, o.band)) throw new Error('coevolve: race.band differs from band');
  if (o.race.alpha !== o.alpha) throw new Error('coevolve: race.alpha differs from alpha');
  if (!Number.isFinite(o.seed)) throw new Error('coevolve: seed is not a number');
  checkDuel(o.duel);
}

/** A seed for generation g that differs from the run seed. */
const genSeed = (seed: number, g: number): number => (Math.imul(seed >>> 0, 2654435761) + 7919 * (g + 1)) >>> 0;

/**
 * Runs the co-evolution loop. Each generation: (1) a hold duel climb for each new design, (2) one
 * `sequence` race of the new arms (new designs x every persona, and old surviving designs x new personas)
 * at alpha / generations with the robust judge, (3) design selection by worst case, (4) persona exploit
 * values and at most one new persona. The loop ends after `generations`, or when a generation has no new
 * design and no new persona.
 */
export async function coevolve<D>(options: CoevOptions<D>, sampler: PairSampler): Promise<CoevResult<D>> {
  checkOptions(options);
  const o = options, rng = mulberry32(o.seed), alphaG = o.alpha / o.generations;
  const cost = o.race.costPerPair ?? 1;
  const records = new Map<string, DesignRecord<D>>();
  const order: string[] = [];
  const seen = new Set<string>();
  const queue: D[] = [];
  for (const d of o.designs) {
    const k = o.designKey(d);
    checkName('design key', k);
    if (seen.has(k)) throw new Error(`coevolve: design key ${k} is not unique`);
    seen.add(k);
    queue.push(d);
  }
  const personas: PersonaRecord[] = o.personas.map(id => ({ id, parent: null, generation: 0, exploit: NaN }));
  const gens: GenerationRecord[] = [];
  let pairs = 0, stopReason = 'generations';
  let newPersonas: string[] = [...o.personas];

  for (let g = 0; g < o.generations; g++) {
    // New designs: the listed designs first, then children of the survivors.
    const fresh: D[] = queue.splice(0, o.population);
    if (fresh.length < o.population && g > 0 && o.mutateDesign) {
      const parents = survivors().map(k => records.get(k)!.design);
      if (parents.length) {
        for (const child of o.mutateDesign(parents, rng, seen)) {
          if (fresh.length >= o.population) break;
          const k = o.designKey(child);
          checkName('design key', k);
          if (seen.has(k)) continue;
          seen.add(k);
          fresh.push(child);
        }
      }
    }
    if (g > 0 && !fresh.length && !newPersonas.length) { stopReason = 'no-new-design-or-persona'; break; }

    // (1) Hold duels for the new designs.
    let duelPairs = 0;
    for (const d of fresh) {
      const key = o.designKey(d);
      const { best, duels } = await climb(key);
      duelPairs += duels.reduce((a, x) => a + x.pairs, 0);
      records.set(key, { key, design: d, generation: g, bestHold: o.holds[best], duels, arms: [], worstCase: NaN, verdict: 'open' });
      order.push(key);
    }

    // (2) The race of the new arms.
    const armIds: string[] = [];
    const armInfo = new Map<string, { design: string; adversary: Adversary }>();
    const freshKeys = new Set(fresh.map(d => o.designKey(d)));
    for (const key of order) {
      const r = records.get(key)!;
      if (r.verdict === 'flagged') continue;
      const met = new Set(r.arms.map(a => a.adversary.persona));
      for (const p of personas) {
        if (met.has(p.id)) continue;
        const arm = raceArmId(key, p.id, r.bestHold);
        armIds.push(arm);
        armInfo.set(arm, { design: key, adversary: { id: [p.id, r.bestHold].join(SEP), persona: p.id, hold: r.bestHold } });
      }
    }
    let race: StageResult | null = null;
    if (armIds.length) {
      race = await raceStage(armIds, {
        ...o.race, band: o.band, alpha: alphaG, name: `race-g${g}`, kind: 'sequence', pairOffset: 0, seed: genSeed(o.seed, g),
        judge: robustJudge(arm => armInfo.get(arm)!.design),
      }, sampler);
      for (const a of race.arms) {
        const info = armInfo.get(a.id)!;
        const pa: PersonaArm = { arm: a.id, adversary: info.adversary, generation: g, state: a.state, pairs: a.pairs, mean: a.mean, lo: a.lo, hi: a.hi, decidedAt: a.decidedAt };
        if (a.reason !== undefined) pa.reason = a.reason;
        records.get(info.design)!.arms.push(pa);
      }
    }
    pairs += duelPairs + (race?.pairs ?? 0);

    // (3) Design selection.
    for (const key of order) settle(records.get(key)!);

    // (4) Adversary selection: exploit values over the surviving designs, and at most one new persona.
    const alive = survivors();
    for (const p of personas) {
      const ds: number[] = [];
      for (const k of alive) for (const a of records.get(k)!.arms) if (a.adversary.persona === p.id && !Number.isNaN(a.mean)) ds.push(Math.abs(a.mean - 0.5));
      p.exploit = ds.length ? ds.reduce((x, y) => x + y, 0) / ds.length : NaN;
    }
    const added: string[] = [];
    if (o.mutatePersona && g + 1 < o.generations) {
      let parent: PersonaRecord | null = null;
      for (const p of personas) if (!Number.isNaN(p.exploit) && (parent === null || p.exploit > parent.exploit)) parent = p;
      if (parent) {
        const child = o.mutatePersona(parent.id, rng);
        if (child !== null) {
          checkName('persona', child);
          if (!personas.some(p => p.id === child)) { personas.push({ id: child, parent: parent.id, generation: g + 1, exploit: NaN }); added.push(child); }
        }
      }
    }
    gens.push({ generation: g, alpha: alphaG, newDesigns: [...freshKeys], newPersonas: g === 0 ? [...o.personas] : newPersonas, duelPairs, racePairs: race?.pairs ?? 0, race });
    newPersonas = added;
  }

  const designs = order.map(k => records.get(k)!);
  const advKeys = new Map<string, Adversary>();
  for (const d of designs) for (const a of d.arms) advKeys.set(a.adversary.id, a.adversary);
  return {
    designs, personas, adversaries: [...advKeys.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    generations: gens, finalists: finalists(), stopReason, alphaPerGeneration: alphaG, band: { ...o.band },
    raceCapPairs: o.race.capPairs, fidelity: o.race.fidelity, pairs, games: 2 * pairs, cost: pairs * cost,
  };

  /** Climbs the hold grid from the live value. Only a duel win (H1_PASS of the challenger) moves it. */
  async function climb(key: string): Promise<{ best: number; duels: DuelRecord[] }> {
    let cur = o.liveHold;
    const duels: DuelRecord[] = [], done = new Set<string>();
    for (let step = 0; step <= 2 * o.holds.length; step++) {
      let moved = false;
      for (const nb of [cur + 1, cur - 1]) {
        if (nb < 0 || nb >= o.holds.length) continue;
        const pairKey = cur < nb ? `${cur},${nb}` : `${nb},${cur}`;
        if (done.has(pairKey)) continue;
        done.add(pairKey);
        const rec = await holdDuel({ design: key, holdA: o.holds[cur], holdB: o.holds[nb], fidelity: o.race.fidelity, duel: o.duel }, sampler);
        duels.push(rec);
        if (rec.bWins) { cur = nb; moved = true; break; }
      }
      if (!moved) break;
    }
    return { best: cur, duels };
  }

  function settle(r: DesignRecord<D>): void {
    let worst = NaN;
    for (const a of r.arms) if (!Number.isNaN(a.mean)) worst = Number.isNaN(worst) ? Math.abs(a.mean - 0.5) : Math.max(worst, Math.abs(a.mean - 0.5));
    r.worstCase = worst;
    if (r.arms.some(a => isFlag(a.state))) { r.verdict = 'flagged'; return; }
    const full = personas.every(p => r.arms.some(a => a.adversary.persona === p.id && a.state !== 'dropped' && a.pairs >= o.race.floor && a.pairs > 0));
    r.verdict = full ? 'robust-candidate' : 'open';
  }

  /** Designs with no flagged arm, best worst case first (no data last, then by key). */
  function survivors(): string[] {
    return order.filter(k => records.get(k)!.verdict !== 'flagged').sort(byWorst);
  }

  function finalists(): string[] {
    for (const k of order) settle(records.get(k)!);
    return order.filter(k => records.get(k)!.verdict === 'robust-candidate').sort(byWorst);
  }

  function byWorst(a: string, b: string): number {
    const x = records.get(a)!.worstCase, y = records.get(b)!.worstCase;
    const xs = Number.isNaN(x) ? Infinity : x, ys = Number.isNaN(y) ? Infinity : y;
    return xs - ys || (a < b ? -1 : a > b ? 1 : 0);
  }
}

export interface ConfirmOptions {
  /** Fixed held-out pairs of each persona arm. */
  capPairs: number;
  /** First held-out pair index; must be at least the race cap of the run. */
  pairOffset: number;
  /** Default: the band of the run. A caller may narrow it, never widen it. */
  band?: Band;
  level?: number;
  sdFloor?: number;
  batch?: number;
  costPerPair?: number;
  name?: string;
}

export interface ConfirmedDesign { key: string; confirmed: boolean; rows: HoldoutRow[] }
export interface ConfirmResult { stage: StageResult; designs: ConfirmedDesign[]; confirmed: string[] }

/**
 * One held-out stage over every persona arm of each finalist (Bonferroni m = all those arms). A
 * finalist is confirmed robust only when every one of its persona arms is IN_BAND.
 */
export async function confirmFinalists<D>(result: CoevResult<D>, o: ConfirmOptions, sampler: PairSampler): Promise<ConfirmResult> {
  if (!(Number.isSafeInteger(o.pairOffset) && o.pairOffset >= result.raceCapPairs)) throw new Error(`confirmFinalists: pairOffset ${o.pairOffset} is below the race cap ${result.raceCapPairs}`);
  const band = o.band ?? result.band;
  if (band.lo < result.band.lo || band.hi > result.band.hi) throw new Error('confirmFinalists: the band is wider than the band of the run');
  const byKey = new Map(result.designs.map(d => [d.key, d]));
  const armsOf = new Map<string, string[]>();
  const arms: string[] = [];
  for (const k of result.finalists) {
    const d = byKey.get(k);
    if (!d) throw new Error(`confirmFinalists: finalist ${k} has no record`);
    const ids = d.arms.filter(a => a.state !== 'dropped').map(a => a.arm);
    armsOf.set(k, ids);
    arms.push(...ids);
  }
  const stage = await holdoutStage(arms, {
    name: o.name ?? 'confirm', kind: 'holdout', fidelity: result.fidelity, band, alpha: 0.05, floor: 0, batch: o.batch ?? 100,
    capPairs: o.capPairs, pairOffset: o.pairOffset, costPerPair: o.costPerPair, seed: 0, level: o.level, sdFloor: o.sdFloor,
  }, sampler);
  const rowOf = new Map((stage.rows ?? []).map(r => [r.id, r]));
  const designs = result.finalists.map(k => {
    const rows = armsOf.get(k)!.map(id => rowOf.get(id)!);
    return { key: k, confirmed: rows.length > 0 && rows.every(r => r.verdict === 'IN_BAND'), rows };
  });
  return { stage, designs, confirmed: designs.filter(d => d.confirmed).map(d => d.key) };
}
