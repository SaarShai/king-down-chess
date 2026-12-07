/**
 * The regrade of the stored witnesses under SPEC 14 draft 2 (causal.ts): every stored witness
 * (witness-store.ts `readWitnesses`) under the full causal verdict (co-move, intercept, and sequence
 * where a prefix exists), with the real hook switch (hook-off.ts through `realHookOff`).
 *
 *   node_modules/.bin/tsx tools/rules-matrix/causal-grade.ts [--out dir] [--labels file]
 *
 * --out     the folder of regrade.json, regrade.md and regrade-covered.json (default OUT/causal).
 * --labels  the pilot grade that holds the label of each pair (default OUT/causal/pilot-grade.json).
 *
 * Labels: the bucket of the pilot grade (both strong, both weak, tool only, reviewer only), rebuilt
 * there from the clause comparison of the first measurement. The 2x2 and the label misses read
 * `covered`. The script never overwrites an existing file.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEngine } from './bundle';
import { BLOCKING, causalVerdict, fromWitness, realHookOff, seededStart, type CausalVerdict, type Hit } from './causal';
import { CONTROLS, PROBES, buildScenario } from './causal-probes';
import { outDir } from './out-dir';
import { pairOfId, readWitnesses } from './witness-store';
import { findLegal, scenarioStart, type Api } from './types';

export type Bucket = 'both' | 'neither' | 'toolOnly' | 'reviewerOnly';

interface PilotRow { pair: string; bucket: Bucket; toolClause: string; reviewerClass: string; reviewerVerdict?: string; reading: string }

export interface RegradeRow {
  pair: string;
  family: string;
  bucket: Bucket;
  toolClause: string;
  reviewerClass: string;
  lan: string;
  prefix: number;
  verdict: Pick<CausalVerdict, 'covered' | 'class' | 'direction' | 'tags' | 'seeded' | 'unknown' | 'reasons' | 'subTag'>;
  /** Every hit, compact: class, direction, path, move, tags, counts. */
  hits: Hit[];
  defects: string[];
  seedFields: string[];
  /** The rule of section 14 that decides a label miss (empty for a row that agrees with its label). */
  ruling: string;
  reading: string;
  ms: number;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** The rule of section 14 that each limit tag names. */
export const TAG_RULE: Readonly<Record<string, string>> = {
  'own-tag': '14.5 limit 1 own-tag',
  twin: '14.5 limit 2 twin',
  'via-royal': '14.5 limit 3 via-royal',
  'third-card': '14.5 limit 4 third-card',
  'position-level': '14.5 limit 5 position-level',
  tempo: '14.5 limit 6 tempo',
  availability: '14.4 availability is no act',
  'king-swap': '14.3 swap off also removes king swaps',
  relocates: '14.5 sequence: relocates does not count',
  'control-defect': '14.5 co-move control: unknown',
  'switch-limit': '14.8 switch limit (hook-off.ts switchUnknown): unknown',
};
const TAG_ORDER = ['own-tag', 'third-card', 'via-royal', 'twin', 'tempo', 'position-level', 'availability', 'king-swap', 'relocates', 'control-defect', 'switch-limit'];

const RESTRICTION = ['royal', 'noKingCapture', 'immune', 'noCapture', 'onePerArmy'];

/**
 * The deciding rule of a label miss.
 * - Both strong, not covered: 14.2 for a seeded start; else the limit that blocks every hit (the first
 *   in `TAG_ORDER` that every hit carries, else the most frequent); else, with no hit, 14.4 when the pair
 *   holds a restriction hook (it acts only by rejection, and no rejection changed); else "no ruling".
 * - Both weak, covered: the class rule that admits the counting hit.
 */
export function ruling(bucket: Bucket, pair: string, v: CausalVerdict, givesCheck = false): string {
  if (bucket === 'both' && !v.covered) {
    const seed = `14.2 seeded start (${v.reasons.find(r => r.startsWith('seeded:'))?.slice(8) ?? ''})`;
    // A seeded row decides by 14.2 only when it holds a counting hit; else the rule that blocks it decides, and 14.2 comes second.
    if (v.seeded && v.hits.some(h => h.counts)) return seed;
    if (v.seeded) return `${ruling(bucket, pair, { ...v, seeded: false }, givesCheck)}; also ${seed}`;
    if (v.unknown) return v.hits.some(h => h.tags.includes('switch-limit')) ? TAG_RULE['switch-limit'] : '14.5 co-move control or missing switch: unknown';
    if (v.hits.length) {
      const blocking = (h: Hit): string[] => h.tags.filter(t => BLOCKING.has(t) && !(t === 'via-royal' && pair.includes('hook:royal')));
      const every = TAG_ORDER.find(t => v.hits.every(h => blocking(h).includes(t)));
      if (every) return TAG_RULE[every];
      const n = new Map<string, number>();
      for (const h of v.hits) for (const t of blocking(h)) n.set(t, (n.get(t) ?? 0) + 1);
      const top = [...n].sort((a, b) => b[1] - a[1])[0];
      return top ? `${TAG_RULE[top[0]]} (mixed: ${[...n.keys()].join(', ')})` : 'no ruling';
    }
    if (pairOfId(pair).items.some(i => i.factor === 'hook' && RESTRICTION.includes(i.id))) {
      return givesCheck && pair.includes('hook:royal')
        ? '14.4 a move that gives check is no act of royal; X off changes no rejection'
        : '14.4 a restriction hook never acts in an executed move; X off changes no rejection';
    }
    return 'no ruling';
  }
  if (bucket === 'neither' && v.covered) {
    const h = v.hits.find(x => x.counts)!;
    if (h.class === 'co-move') return '14.5 co-move';
    if (h.class === 'sequence') return '14.5 sequence creates-or-changes';
    if (h.path.startsWith('rejected')) return '14.4/14.5 restriction hook as Y: X off changes its rejection';
    if (h.tags.includes('via-royal')) return '14.5 limit 3: via-royal is a hit for a pair that holds royal';
    if (h.tags.includes('standing')) return '14.5 standing: X acted at a prefix ply; the switch removes its standing effect';
    const x = h.direction.split(' -> ')[0];
    if (x.startsWith('hook:') && RESTRICTION.includes(x.slice(5))) return '14.4 restriction hook as X rejects a move of Y\'s act';
    return `14.5 intercept (${h.path})`;
  }
  return '';
}

const SIDE = ['White', 'Black'];

/** One line of plain reading of the test move (from the pilot grade when it has one). */
function readingOf(api: Api, pilot: PilotRow | undefined, w: ReturnType<typeof readWitnesses>[number]): string {
  if (pilot?.reading) return pilot.reading;
  return `${SIDE[api.fromFen(w.scenario.fen).turn]} line ${w.lan.join(' ')}`;
}

export async function grade(labelsFile: string): Promise<{ rows: RegradeRow[]; loadMs: number; gradeMs: number; api: Api; probes: { name: string; pair: string; v: CausalVerdict }[] }> {
  const t0 = performance.now();
  const { api } = await loadEngine();
  const hookOff = await realHookOff();
  const loadMs = performance.now() - t0;
  const pilot = new Map((JSON.parse(readFileSync(labelsFile, 'utf8')) as { rows: PilotRow[] }).rows.map(r => [r.pair, r]));
  const rows: RegradeRow[] = [];
  const t1 = performance.now();
  for (const w of readWitnesses()) {
    const p = pilot.get(w.pair);
    if (!p) throw new Error(`no label for ${w.pair}`);
    const sc = fromWitness(w.scenario, w.plyIndex);
    const s = performance.now();
    const v = causalVerdict(api, sc, w.items[0], w.items[1], { hookOff });
    const ms = performance.now() - s;
    api.setRules(JSON.parse(JSON.stringify(w.scenario.rules)));
    const seed = seededStart(api, scenarioStart(api, w.scenario), w.scenario.state);
    // Does the test move give check (for the 14.4 ruling of a royal row with no hit)?
    let pos = scenarioStart(api, w.scenario);
    for (const mj of sc.prefix) pos = api.makeMove(pos, findLegal(api.legalMoves(pos), mj)!);
    const after = api.makeMove(pos, findLegal(api.legalMoves(pos), sc.test)!);
    const givesCheck = api.inCheck(after, after.turn);
    rows.push({
      pair: w.pair, family: w.family, bucket: p.bucket, toolClause: p.toolClause, reviewerClass: p.reviewerClass,
      lan: w.lan[w.plyIndex], prefix: w.plyIndex,
      verdict: { covered: v.covered, class: v.class, direction: v.direction, tags: v.tags, seeded: v.seeded, unknown: v.unknown, reasons: v.reasons, ...(v.subTag ? { subTag: v.subTag } : {}) },
      hits: v.hits, defects: v.defects, seedFields: seed.fields, ruling: ruling(p.bucket, w.pair, v, givesCheck), reading: readingOf(api, p, w), ms,
    });
  }
  const gradeMs = performance.now() - t1;
  const probes = [...PROBES, { name: 'control: a pin by a Leap ray (via-royal)', pair: 'card:Flight|power:Leap', ...CONTROLS.pinByLeap, note: '' }, { name: 'control: the same pin for the royal pair', pair: 'hook:royal|card:Flight', ...CONTROLS.pinByLeap, note: '' }]
    .map(c => { const it = pairOfId(c.pair).items; return { name: c.name, pair: c.pair, v: causalVerdict(api, buildScenario(api, c.rules, c.fen, c.lans), it[0], it[1], { hookOff }) }; });
  return { rows, loadMs, gradeMs, api, probes };
}

// --- Report -----------------------------------------------------------------------------------------

const count = <X>(xs: readonly X[], f: (x: X) => boolean): number => xs.filter(f).length;

function table(head: string[], body: (string | number)[][]): string {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n');
}

const esc = (s: string): string => s.replace(/\|/g, '\\|');

/** The deciding hit of a row, shortened for a table cell. */
function decidingHit(r: RegradeRow): string {
  const h = r.hits.find(x => x.counts) ?? r.hits[0];
  return h ? esc(`${h.class} ${h.direction} ${h.path} ${h.lan}`) : '';
}

/** The diagnosis of a label miss that no rule of section 14 decides (filled in by hand after the run). */
export const NO_RULING_DIAGNOSIS: Readonly<Record<string, string>> = {
  'card:IceWall|power:IceWall': 'No class holds and no limit is involved. Black\'s IceWall power wards c2 at ply 0; the test ply is White\'s IceWall card (!W:a4). With Black\'s power off at the test position, only Ra4xe4 appears, a plain rook capture that is no act of either item. With the ward put back (sequence), no move of the card changes. The label reads the card\'s ward as a power act through the shared tag `ward`; 14.4 (shared tags) gives the act to the card. The label looks wrong; section 14 names no limit for this case, because no hit exists to limit.',
};

/** The readings of section 14 that this regrade takes where the text is open. */
export const READINGS: readonly string[] = [
  '14.2: the engine reads the en passant field of a FEN only under classic chess rules, so a board-only start never carries one. The reserve (`lost`) is now a seeded field: 38 stored starts carry it.',
  '14.4/14.5 restriction hook as Y: its rejection set is "legal with Y off" minus "legal with Y on" (Y\'s hook off world laid over each X world). A move counts only when it is legal with Y off in both X worlds and rejected in one; a rejected move that plays a third card is skipped. A rejection of royal is the king-safety filter, so it carries `via-royal` and counts for the royal pair.',
  '14.5 limit 3: the mediator is `pseudoMoves` of each world with its own bundle, rules and position. It also tags changes made by a restriction hook X whose switch adds checks (noKingCapture and noCapture off): those are blocked. With X = royal every change is via-royal and counts.',
  '14.5 limit 6: the counting off world is the switch\'s off position with `free`, `haste`, `rage` and `turn` kept at their on-world values; a change found only in the raw off world is tagged `tempo`. The detectors keep their exact switches (14.3).',
  '14.5 standing: every X (hook too) that acted at a prefix ply tags its intercept hits `standing`. Limit 4 (third-card) reads "a third item\'s act" as a cleared standing effect whose base card (`standingEffects`) is outside the pair; a Growth or GrowthB draw is its own. A MirrorB copy of Freeze leaves a Freeze mark, so the copied Freeze is the third card.',
  '14.5 sequence: S holds new piece bytes (a new piece, a type change, a SPENT bit), a mark slot that a tagged act sets or renews, drawn cards, the last-card token and the en passant square. `used` (the spend bits of the act itself), the reserve, castling rights and the move-right tokens are never part of S. A promotion puts back as a pawn on the last rank (the mover keeps its move). A later ply rewrites a board square by any change; a mark only by a tagged move (following its piece and counting down are no rewrite). The put-back is also applied to the result of the test move (commutation). Third-card in a sequence: X\'s ply copies a card outside the pair, or an earlier third-card ply wrote the same part of S.',
  '14.5 co-move control: each item\'s act is judged with its off world\'s bundle and rules; an item with no off world at the test position is a defect.',
  '14.3 swap: a change in a king swap under the swap switch carries the tag `king-swap` (14.7 names no tag). A co-move of swap on a king swap still counts: the swap detector fires on it, and the limit is about changes.',
  'Verdict record: every class runs. The class is that of the first counting hit (co-move, intercept, sequence), else of the first hit; the tags are those of the counting hit, else the union of all hits. `availability` (a card off empties the hand, so power moves appear) stays a blocking tag from the pilot (14.4).',
];

export function regradeMarkdown(rows: RegradeRow[], loadMs: number, gradeMs: number, probes: { name: string; pair: string; v: CausalVerdict }[]): string {
  const L: string[] = [];
  const buckets: Bucket[] = ['both', 'neither', 'toolOnly', 'reviewerOnly'];
  const cov = (b: Bucket) => count(rows, r => r.bucket === b && r.verdict.covered);
  const tot = (b: Bucket) => count(rows, r => r.bucket === b);
  const misses = rows.filter(r => (r.bucket === 'both' && !r.verdict.covered) || (r.bucket === 'neither' && r.verdict.covered));
  const noRuling = misses.filter(r => r.ruling === 'no ruling');
  const covered = count(rows, r => r.verdict.covered);
  L.push('# Regrade of the 921 stored witnesses under SPEC 14 draft 2', '');
  L.push(`Outcome: ${covered} of ${rows.length} witnesses are covered. ${cov('both')} of ${tot('both')} both-strong are covered, and ${cov('neither')} of ${tot('neither')} both-weak. That makes ${misses.length} label misses; ${noRuling.length} of them have no ruling.`, '');
  L.push('- Verdict: `causalVerdict` in `tools/rules-matrix/causal.ts` (co-move with its control, intercept in both directions, sequence in both directions where a prefix exists), real hook switch.');
  L.push('- Labels: the buckets of `pilot-grade.json` (rebuilt there from `clause-split-compare.json`).');
  L.push('- Data: `regrade.json` (one row per pair: verdict record, hits, prefix length, ruling); `regrade-covered.json` (covered pair ids).', '');

  L.push('## 2x2: labels against `covered`', '');
  L.push(table(['Label', 'Rows', 'Covered', 'Not covered', 'of them seeded', 'of them unknown'],
    buckets.map(b => [b, tot(b), cov(b), tot(b) - cov(b), count(rows, r => r.bucket === b && !r.verdict.covered && r.verdict.seeded), count(rows, r => r.bucket === b && !r.verdict.covered && r.verdict.unknown)])), '');

  L.push('## Label misses', '');
  L.push(`${misses.length} misses: ${count(misses, r => r.bucket === 'both')} both-strong not covered, ${count(misses, r => r.bucket === 'neither')} both-weak covered.`, '');
  const byRule = new Map<string, number>();
  for (const r of misses) byRule.set(r.ruling.replace(/ \(.*\)$/, ''), (byRule.get(r.ruling.replace(/ \(.*\)$/, '')) ?? 0) + 1);
  L.push(table(['Ruling', 'Misses'], [...byRule].sort((a, b) => b[1] - a[1])), '');
  L.push(table(['Pair', 'Label', 'Move', 'Prefix', 'Class', 'Tags', 'Deciding hit', 'Ruling'], misses.map(r =>
    [r.pair, r.bucket, esc(r.lan), r.prefix, r.verdict.class ?? (r.verdict.unknown ? 'unknown' : 'none'), r.verdict.tags.join(' '), decidingHit(r), esc(r.ruling)])), '');
  L.push('### No ruling', '');
  if (!noRuling.length) L.push('None: every miss has a named rule.', '');
  else L.push(table(['Pair', 'Label', 'Move', 'Board', 'Diagnosis'], noRuling.map(r => [r.pair, r.bucket, esc(r.lan), esc(r.reading), esc(NO_RULING_DIAGNOSIS[r.pair] ?? 'no diagnosis yet')])), '');

  L.push('## Counts', '');
  const fams = ['HxC', 'HxP', 'CxP'];
  const classes = ['co-move', 'intercept', 'sequence', null] as const;
  L.push('Class of the verdict (the counting hit, else the first hit) per family; `+` covered, `-` not covered:', '');
  L.push(table(['Class', ...fams, 'All'], classes.flatMap(c => [true, false].map(cv =>
    [`${c ?? 'none'} ${cv ? '+' : '-'}`, ...fams.map(f => count(rows, r => r.family === f && r.verdict.class === c && r.verdict.covered === cv)), count(rows, r => r.verdict.class === c && r.verdict.covered === cv)]))
    .filter(r => r[r.length - 1] !== 0)), '');
  L.push(table(['Family', 'Rows', 'Covered', 'Seeded', 'Unknown'], fams.map(f => { const xs = rows.filter(r => r.family === f); return [f, xs.length, count(xs, r => r.verdict.covered), count(xs, r => r.verdict.seeded), count(xs, r => r.verdict.unknown)]; })), '');
  const tagRows = new Map<string, number>(), tagHits = new Map<string, number>(), tagOnly = new Map<string, number>();
  for (const r of rows) {
    for (const t of r.verdict.tags) tagRows.set(t, (tagRows.get(t) ?? 0) + 1);
    const seen = new Set<string>();
    for (const h of r.hits) for (const t of h.tags) { tagHits.set(t, (tagHits.get(t) ?? 0) + 1); seen.add(t); }
    if (!r.verdict.covered) for (const t of seen) tagOnly.set(t, (tagOnly.get(t) ?? 0) + 1);
  }
  L.push('Tags. "Verdict rows": rows whose verdict carries the tag (the counting hit\'s tags, else the union of all hits). "Rows with a hit": rows with at least one hit that carries it. "Hits": all hits. A looser reading that dropped one limit could add at most the not-covered rows of that tag.', '');
  const allTags = [...new Set([...tagRows.keys(), ...tagHits.keys()])].sort();
  L.push(table(['Tag', 'Blocks', 'Verdict rows', 'Not-covered rows with a hit', 'Hits'], allTags.map(t => [t, BLOCKING.has(t) ? (t === 'via-royal' ? 'yes, unless the pair holds royal' : 'yes') : 'no', tagRows.get(t) ?? 0, tagOnly.get(t) ?? 0, tagHits.get(t) ?? 0])), '');
  const seqCount = count(rows, r => r.hits.some(h => h.class === 'sequence' && h.counts));
  const seqAlone = count(rows, r => r.verdict.covered && r.hits.filter(h => h.counts).every(h => h.class === 'sequence'));
  L.push(`Sequence: ${count(rows, r => r.hits.some(h => h.class === 'sequence'))} rows hold a sequence hit, ${seqCount} hold a counting one, and ${seqAlone} are covered by sequence alone (every counting sequence row also holds a counting intercept, mostly \`standing\`).`, '');
  const seeded = rows.filter(r => r.verdict.seeded);
  const fields = new Map<string, number>();
  for (const r of seeded) for (const f of r.seedFields) fields.set(f, (fields.get(f) ?? 0) + 1);
  L.push(`Seeded: ${seeded.length} rows (${[...fields].map(([f, n]) => `${f} ${n}`).join(', ')}). ${count(seeded, r => r.hits.some(h => h.counts))} of them hold a counting hit that the seeded start voids.`, '');
  const unknown = rows.filter(r => r.verdict.unknown);
  L.push(`Unknown: ${unknown.length} rows.`, '');
  for (const r of unknown) L.push(`- ${r.pair} ${esc(r.lan)}: ${esc(r.verdict.reasons.filter(x => x.includes('unknown') || x.includes('control')).join('; '))}`);
  const defects = rows.filter(r => r.defects.length);
  L.push('', `Co-move control defects: ${defects.length} rows.`, '');
  for (const r of defects) L.push(`- ${r.pair} ${esc(r.lan)}: ${esc(r.defects.join('; '))}`);
  L.push('');

  L.push('Settled examples of task point 3: `hook:royal|power:DeathTouch` (Kg4-h4) is covered: the reach makes royal reject Kg4-f4 (rejected-on). `hook:immune|power:DeathTouch` (Ke3*d3) is not covered: DeathTouch off changes no rejection of immune, because the king may take a guard in both worlds. Each is settled on its one stored position only.', '');
  L.push('## Probes (task point 9) and the pin control', '');
  L.push(table(['Probe', 'Pair', 'Covered', 'Class', 'Direction', 'Tags', 'Deciding hit'], probes.map(p => {
    const h = p.v.hits.find(x => x.counts) ?? p.v.hits[0];
    return [esc(p.name), p.pair, p.v.covered ? 'yes' : 'no', p.v.class ?? 'none', p.v.direction ?? '', p.v.tags.join(' '), h ? esc(`${h.path} ${h.lan}`) : ''];
  })), '');

  L.push('## Readings of section 14 taken here', '');
  for (const r of READINGS) L.push(`- ${r}`);
  L.push('');

  L.push('## Controls not met', '');
  L.push('- `tempo` positive: no stored or built position was found where a switch drops a move-right token and the kept world still holds a hit. The free ply offers no power move (`filterFree`), and the mover\'s own mark filters only card moves (`filterHeld`). The positive control in causal.test.ts is a standing hit whose switch drops no token.');
  L.push('- `position-level`: no verdict on the stored or built positions emits it. Only the helper `differsInAct` has a positive and a negative control on engine positions.');
  L.push('- `availability`: unreachable through `setRules`, which refuses a hand beside a spendable king power, and an always-on power does not depend on the hand. No control exists.');
  L.push('');

  L.push('## Covered pairs', '');
  L.push(`${covered} pairs; the list is in \`regrade-covered.json\`.`, '');

  L.push('## Time', '');
  const ms = rows.map(r => r.ms).sort((a, b) => a - b);
  L.push(`Load (engine and 18 hook worlds): ${(loadMs / 1000).toFixed(2)} s. Grade loop over ${rows.length} witnesses: ${(gradeMs / 1000).toFixed(2)} s. Verdict alone: median ${ms[Math.floor(ms.length / 2)].toFixed(2)} ms, p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(2)} ms, max ${ms[ms.length - 1].toFixed(2)} ms, total ${(ms.reduce((a, b) => a + b, 0) / 1000).toFixed(2)} s.`, '');
  return L.join('\n');
}

async function main(): Promise<void> {
  const out = arg('--out') ?? join(outDir(), 'causal');
  const labels = arg('--labels') ?? join(outDir(), 'causal', 'pilot-grade.json');
  const files = { json: join(out, 'regrade.json'), md: join(out, 'regrade.md'), covered: join(out, 'regrade-covered.json') };
  for (const f of Object.values(files)) if (existsSync(f)) { console.error(`refuse: ${f} exists`); process.exit(2); }
  mkdirSync(out, { recursive: true });
  const { rows, loadMs, gradeMs, probes } = await grade(labels);
  const tally = (b: Bucket) => rows.filter(r => r.bucket === b).length;
  if (tally('both') !== 266 || tally('neither') !== 579 || tally('toolOnly') !== 34 || tally('reviewerOnly') !== 42) throw new Error('the labels do not rebuild to 266 / 579 / 34 / 42');
  writeFileSync(files.json, `${JSON.stringify({ count: rows.length, loadMs: Math.round(loadMs), gradeMs: Math.round(gradeMs), rows }, null, 1)}\n`);
  writeFileSync(files.covered, `${JSON.stringify(rows.filter(r => r.verdict.covered).map(r => r.pair).sort(), null, 1)}\n`);
  writeFileSync(files.md, `${regradeMarkdown(rows, loadMs, gradeMs, probes)}\n`);
  const both = rows.filter(r => r.bucket === 'both'), neither = rows.filter(r => r.bucket === 'neither');
  console.log(`graded ${rows.length} in ${(gradeMs / 1000).toFixed(2)} s; both-strong covered ${both.filter(r => r.verdict.covered).length}/${both.length}; both-weak covered ${neither.filter(r => r.verdict.covered).length}/${neither.length}`);
}

if (process.argv[1] && /causal-grade\.ts$/.test(process.argv[1])) await main();
