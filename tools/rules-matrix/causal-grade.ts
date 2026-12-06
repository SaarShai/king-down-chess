/**
 * The pilot grade of the causal test (causal/DRAFT-definition.md section 7): every stored witness
 * (witness-store.ts `readWitnesses`) under the single-ply causal verdict (co-move and intercept), with
 * the real hook switch (hook-off.ts through `realHookOff`).
 *
 *   node_modules/.bin/tsx tools/rules-matrix/causal-grade.ts [--out dir] [--labels file]
 *
 * --out     the folder of pilot-grade.json and pilot-grade.md (default OUT/causal).
 * --labels  the clause comparison of the first measurement (default OUT/clause-split-compare.json).
 *
 * The acceptance column is the causal class (`class !== null`), not `covered`: `covered` is false for
 * every seeded start, and the draft reports `seeded` apart from the verdict. A row that is `unknown`
 * is neither an accept nor a clean reject. The script never overwrites an existing file.
 *
 * Labels: strong = the meet clause `same-move` or `intercept-changes`. The tool's clause is the stored
 * one; the reviewer's class is the tool's clause unless the comparison's `disagree` list names another.
 *
 * Diagnostic tags (they never change a verdict):
 * - `path:*`: which test of the intercept class decided the hit (executed move illegal, Y's act lost,
 *   result differs, an unplayed move only with X on, only with X off), or `co-move`;
 * - `twin-suppressed`: the move that appears or goes has a twin with the same board effect under
 *   another tag in the other world (the engine drops a card or power copy of a move the piece has);
 * - `check-mediated`: the deciding move is pseudo-legal in both worlds, so only king safety changed;
 *   `check-status-differs`: and the side to move is in check in one world only (a position-level change);
 * - `x-acted-in-prefix:i`: an intercept whose X acted at an earlier ply of the line and is switched off
 *   only at the test ply (the draft says the switch applies at the scenario start);
 * - `switch-limit:*`: the hook switch has a written limit that touches the row;
 * - `reject:*`: the decisive reason of a rejection.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEngine } from './bundle';
import { intercept } from './active';
import { actsAtMoveLevel, detectorOf, fromWitness, realHookOff, seededStart, singlePlyVerdict, causalVerdict, type CausalVerdict, type HookOffProvider } from './causal';
import { outDir } from './out-dir';
import { readWitnesses } from './witness-store';
import type { PairWitness } from './pairwise';
import { canon, findLegal, scenarioStart, type Api, type Move, type Ply, type Position } from './types';

const STRONG = new Set(['same-move', 'intercept-changes']);

interface Disagree { pair: string; tool: string; reviewer: string; reviewerVerdict: string; reviewerClass: string | null; dep: unknown[]; changed: string[]; lan: string; reason: string; labKeys: string[] }

export type Bucket = 'both' | 'neither' | 'toolOnly' | 'reviewerOnly';

export interface GradeRow {
  pair: string;
  family: string;
  bucket: Bucket;
  toolClause: string;
  reviewerClass: string;
  reviewerVerdict?: string;
  reviewerReason?: string;
  reviewerChanged?: string[];
  lan: string;
  prefix: number;
  accepted: boolean;
  covered: boolean;
  class: CausalVerdict['class'];
  direction: string | null;
  seeded: boolean;
  seedFields: string[];
  seedExtra: string[];
  unknown: boolean;
  tags: string[];
  /** The full verdict (sequence class on), a side column, never in the 2x2. */
  fullClass: CausalVerdict['class'];
  fullSubTag?: string;
  reading: string;
  reasons: string[];
  ms: number;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const SIDE = ['White', 'Black'];

/** One line of plain reading of the test move. */
function reading(api: Api, pos: Position, m: Move): string {
  const name = (p: number): string => (api.NAMES as readonly string[])[api.typeOf(p) as number] ?? `type ${api.typeOf(p)}`;
  const side = SIDE[pos.turn], at = (q: number): string => api.sqName(q);
  const piece = (q: number): string => (pos.board[q] ? `${SIDE[api.colorOf(pos.board[q])]} ${name(pos.board[q])} ${at(q)}` : `empty ${at(q)}`);
  const tag = m.power ? `; tag ${m.power}${m.via ? ` via ${m.via}` : ''}` : '';
  const parts: string[] = [];
  if (m.drop !== undefined) parts.push(`${side} puts a piece on ${at(m.to)}${m.drop > 1 ? ` (${m.drop} pieces)` : ''}`);
  else if (m.power === 'curse') parts.push(`${side} curses ${piece(m.from)}: it steps to ${at(m.to)}`);
  else if (!pos.board[m.from]) parts.push(`${side} uses ${at(m.from)} (an empty square)`);
  else if (m.from === m.to && m.captures.length) parts.push(`${piece(m.from)} takes without moving`);
  else if (m.from === m.to && !m.swap) parts.push(`${piece(m.from)} is the target`);
  else parts.push(`${piece(m.from)} to ${at(m.to)}`);
  if (m.captures.length) parts.push(`takes ${m.captures.map(q => piece(q)).join(', ')}`);
  if (m.swap) parts.push(`trades squares with ${piece(m.to)}`);
  if (m.shove) parts.push(`shoves ${piece(m.shove.from)} to ${at(m.shove.to)}`);
  if (m.pushes?.length) parts.push(`pushes ${m.pushes.map(q => `${at(q.from)} to ${at(q.to)}`).join(', ')}`);
  if (m.selfRemove) parts.push('the mover leaves the board');
  if (m.promo !== undefined) parts.push(`becomes ${name(m.promo)}`);
  if (m.castle) parts.push('castles');
  return parts.join('; ') + tag;
}

/** The hook switch limits that hook-off.ts writes down (HOOK_SWITCH `limits`). */
const SWITCH_LIMITS: Record<string, string> = {
  royal: 'partial: only the king-safety filter goes',
  onePerArmy: 'partial: only the in-play Morph limit goes',
  swap: 'nested: swap off also removes kingSwap',
  promotes: 'stuck pawn: an unpromoted pawn on the last rank',
  firstDoubleStep: 'always-on March keeps the double step',
  zoneMode: 'Leap at 0 uses on the templar goes too',
  shot: 'attack set changes: archer checks go',
  lob: 'attack set changes: catapult checks go',
  noCapture: 'attack set changes: guard checks appear',
  noKingCapture: 'attack set changes: paladin checks appear',
};

/** The deciding test of a hit, and whether its move is pseudo-legal in both worlds (only king safety changed). */
function diagnose(api: Api, hookOff: HookOffProvider, w: PairWitness, v: CausalVerdict, ply: Ply): string[] {
  const tags: string[] = [];
  const before = ply.before, test = ply.move, home = w.scenario.rules;
  const restore = (): void => { api.setRules(JSON.parse(JSON.stringify(home))); };
  const hitReason = v.reasons.find(r => r.startsWith(`intercept ${v.direction}:`) && !r.includes('own-tag') && !r.includes('differs outside') && !r.includes('availability') && !r.includes('no move of') && !r.includes('nothing to switch') && !r.includes('acts only as X') && !r.includes('unknown'));
  if (v.class === 'co-move') tags.push('path:co-move');
  if (v.class === 'intercept' && hitReason) {
    const path = hitReason.includes('is not legal with X off') ? 'executed-illegal'
      : hitReason.includes('no longer acts') ? 'act-lost'
      : hitReason.includes('differs inside') ? 'result-differs'
      : hitReason.includes('only with X on') ? 'only-on'
      : hitReason.includes('only with X off') ? 'only-off' : 'other';
    tags.push(`path:${path}`);
    const x = v.direction!.split(' -> ')[0];
    // The off world of X: the injected hook world, or the first measurement's switch.
    let off: { api: Api; rules: object; pos: Position } | null = null;
    if (x.startsWith('hook:')) {
      const hook = x.slice(5);
      if (SWITCH_LIMITS[hook]) tags.push(`switch-limit:${hook}`);
      const world = hookOff(hook);
      if (world) off = { api: world.api, rules: { ...home, ...(world.rules ?? {}) }, pos: before };
    } else {
      const d = detectorOf(api, w.items.find(i => `${i.factor}:${i.id}` === x)!);
      const i = intercept(api, ply, d, home);
      if (i && i.refused === undefined) off = { api, rules: i.rules, pos: i.pos };
    }
    const inOff = <X>(fn: () => X): X => { off!.api.setRules(JSON.parse(JSON.stringify(off!.rules))); try { return fn(); } finally { restore(); } };
    const lan = /\(([^()]*)\)$/.exec(hitReason)?.[1];
    if (off && (path === 'executed-illegal' || path === 'only-on' || path === 'only-off')) {
      const m: Move | undefined = path === 'executed-illegal' ? test
        : path === 'only-on' ? api.legalMoves(before).find(k => api.toLan(before, k) === lan)
        : inOff(() => off!.api.legalMoves(off!.pos).find(k => off!.api.toLan(off!.pos, k) === lan));
      if (m) {
        const shape = (k: Move): string => canon({ from: k.from, to: k.to, captures: [...k.captures].sort(), swap: !!k.swap, selfRemove: !!k.selfRemove, shove: k.shove ?? null, castle: k.castle ?? null, drop: k.drop ?? null, promo: k.promo ?? null });
        // The same board move exists in the other world under another tag: the engine suppressed a duplicate.
        if (path === 'only-off' && api.legalMoves(before).some(k => shape(k) === shape(m))) tags.push('twin-suppressed');
        if (path === 'only-on' && inOff(() => off!.api.legalMoves(off!.pos).some(k => shape(k) === shape(m)))) tags.push('twin-suppressed');
        const pseudoOn = !!findLegal(api.pseudoMoves(before), m);
        const pseudoOff = inOff(() => !!findLegal(off!.api.pseudoMoves(off!.pos), m));
        if (pseudoOn && pseudoOff) {
          tags.push('check-mediated');
          // The side to move is in check in one world only: every move of the side changes, not one act.
          const onCheck = api.inCheck(before, before.turn);
          const offCheck = inOff(() => off!.api.inCheck(off!.pos, before.turn));
          if (onCheck !== offCheck) tags.push('check-status-differs');
        }
      }
    }
  }
  if (!v.class) {
    const rs = v.reasons.join(' | ');
    if (v.unknown) tags.push('reject:unknown');
    if (rs.includes('own-tag')) tags.push('reject:own-tag');
    if (rs.includes('third card')) tags.push('reject:third-card');
    if (rs.includes('acts only as X')) tags.push('reject:restriction-only-as-X');
    if (rs.includes('differs outside')) tags.push('reject:differs-outside-act');
    if (rs.includes('availability')) tags.push('reject:availability');
    if (rs.includes('nothing to switch off')) tags.push('reject:nothing-to-switch');
    if (/co-move: .*does not act/.test(rs) && !tags.some(t => t !== 'reject:unknown')) tags.push('reject:no-act');
    if (rs.includes('no move of Y')) tags.push('reject:no-change');
  }
  return tags;
}

export async function grade(labelsFile: string): Promise<{ rows: GradeRow[]; loadMs: number; gradeMs: number }> {
  const t0 = performance.now();
  const { api } = await loadEngine();
  const hookOff = await realHookOff();
  const loadMs = performance.now() - t0;
  const cmp = JSON.parse(readFileSync(labelsFile, 'utf8')) as { disagree: Disagree[] };
  const dis = new Map(cmp.disagree.map(d => [d.pair, d]));
  const rows: GradeRow[] = [];
  const t1 = performance.now();
  for (const w of readWitnesses()) {
    const sc = fromWitness(w.scenario, w.plyIndex);
    const s = performance.now();
    const v = singlePlyVerdict(api, sc, w.items[0], w.items[1], { hookOff });
    const ms = performance.now() - s;
    const full = causalVerdict(api, sc, w.items[0], w.items[1], { hookOff });
    api.setRules(JSON.parse(JSON.stringify(w.scenario.rules)));
    let pos = scenarioStart(api, w.scenario);
    const seed = seededStart(api, pos, w.scenario.state);
    const prefixPlies: Ply[] = [];
    for (const [k, mj] of sc.prefix.entries()) {
      const legalBefore = api.legalMoves(pos), move = findLegal(legalBefore, mj)!, after = api.makeMove(pos, move);
      prefixPlies.push({ index: k, before: pos, move, after, legalBefore });
      pos = after;
    }
    const test = findLegal(api.legalMoves(pos), sc.test)!;
    const tags = diagnose(api, hookOff, w, v, { index: w.plyIndex, before: pos, move: test, after: api.makeMove(pos, test), legalBefore: api.legalMoves(pos) });
    // X switched off at the test ply although X acted earlier in the line: the draft switches at the start.
    if (v.class === 'intercept') {
      const x = detectorOf(api, w.items.find(i => `${i.factor}:${i.id}` === v.direction!.split(' -> ')[0])!);
      const acted = prefixPlies.filter(p => actsAtMoveLevel(api, p, x)).map(p => p.index);
      if (acted.length) tags.push(`x-acted-in-prefix:${acted.join(',')}`);
    }
    const d = dis.get(w.pair);
    const toolClause = w.clause!, reviewerClass = d ? d.reviewer : toolClause;
    const ts = STRONG.has(toolClause), rs = STRONG.has(reviewerClass);
    const bucket: Bucket = ts && rs ? 'both' : !ts && !rs ? 'neither' : ts ? 'toolOnly' : 'reviewerOnly';
    rows.push({
      pair: w.pair, family: w.family, bucket, toolClause, reviewerClass,
      ...(d ? { reviewerVerdict: d.reviewerVerdict, reviewerReason: d.reason, reviewerChanged: d.changed } : {}),
      lan: w.lan[w.plyIndex], prefix: w.plyIndex,
      accepted: v.class !== null, covered: v.covered, class: v.class, direction: v.direction,
      seeded: v.seeded, seedFields: seed.fields, seedExtra: seed.extra, unknown: v.unknown,
      tags,
      fullClass: full.class, ...(full.subTag ? { fullSubTag: full.subTag } : {}),
      reading: reading(api, pos, test), reasons: v.reasons, ms,
    });
  }
  return { rows, loadMs, gradeMs: performance.now() - t1 };
}

// --- Report -----------------------------------------------------------------------------------------

const count = <X>(xs: readonly X[], f: (x: X) => boolean): number => xs.filter(f).length;

function table(head: string[], body: (string | number)[][]): string {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n');
}

const esc = (s: string): string => s.replace(/\|/g, '\\|');

/** The decisive reasons of a row, shortened for a table cell. */
function keyReasons(r: GradeRow): string {
  const rs = r.reasons.filter(x => !x.startsWith('start-extra'));
  const hit = r.class ? rs.filter(x => x.startsWith(r.class === 'co-move' ? 'co-move' : `intercept ${r.direction}`)).slice(-1) : rs.filter(x => !x.startsWith('co-move'));
  return esc((hit.length ? hit : rs).join('; '));
}

export function gradeMarkdown(rows: GradeRow[], loadMs: number, gradeMs: number): string {
  const L: string[] = [];
  const buckets: Bucket[] = ['both', 'neither', 'toolOnly', 'reviewerOnly'];
  const acc = (b: Bucket, xs = rows) => count(xs, r => r.bucket === b && r.accepted);
  const unk = (b: Bucket, xs = rows) => count(xs, r => r.bucket === b && !r.accepted && r.unknown);
  const tot = (b: Bucket, xs = rows) => count(xs, r => r.bucket === b);
  const twoByTwo = (xs: GradeRow[]) => table(['Label', 'Rows', 'Causal accepts', 'Causal rejects', 'of them unknown'],
    buckets.map(b => [b, tot(b, xs), acc(b, xs), tot(b, xs) - acc(b, xs), unk(b, xs)]));
  const misses = rows.filter(r => (r.bucket === 'both' && !r.accepted) || (r.bucket === 'neither' && r.accepted));
  L.push('## 2x2: labels against the single-ply causal class', '', twoByTwo(rows), '');
  L.push(`Acceptance: ${acc('both')}/${tot('both')} both-strong accepted, ${tot('neither') - acc('neither')}/${tot('neither')} both-weak rejected. Misses: ${misses.length}.`, '');
  const unseeded = rows.filter(r => !r.seeded);
  L.push('### Without seeded starts', '', twoByTwo(unseeded), '');
  for (const [name, xs] of [['prefix 0', rows.filter(r => r.prefix === 0)], ['prefix > 0', rows.filter(r => r.prefix > 0)]] as const)
    L.push(`### ${name} (${xs.length} rows)`, '', twoByTwo(xs), '');

  L.push('## Seeded starts', '');
  const seeded = rows.filter(r => r.seeded);
  L.push(`${seeded.length} of ${rows.length} witnesses have a seeded start.`, '');
  const fieldCount = new Map<string, number>();
  for (const r of seeded) for (const f of r.seedFields) fieldCount.set(f, (fieldCount.get(f) ?? 0) + 1);
  L.push(table(['Field', 'Rows'], [...fieldCount].sort((a, b) => b[1] - a[1])), '');
  L.push(table(['Set', 'Rows', 'Class holds', 'Covered'], [
    ['all', rows.length, count(rows, r => r.accepted), count(rows, r => r.covered)],
    ['seeded', seeded.length, count(seeded, r => r.accepted), count(seeded, r => r.covered)],
    ['not seeded', unseeded.length, count(unseeded, r => r.accepted), count(unseeded, r => r.covered)],
  ]), '');

  L.push('## Class and family', '');
  const fams = ['HxC', 'HxP', 'CxP'];
  L.push(table(['Class', ...fams, 'All'], (['co-move', 'intercept', null] as const).map(c => [c ?? 'none', ...fams.map(f => count(rows, r => r.family === f && r.class === c)), count(rows, r => r.class === c)])), '');
  L.push(table(['Family', 'Rows', 'Accepted', 'Covered', 'Unknown'], fams.map(f => { const xs = rows.filter(r => r.family === f); return [f, xs.length, count(xs, r => r.accepted), count(xs, r => r.covered), count(xs, r => r.unknown)]; })), '');
  const paths = new Map<string, number>();
  for (const r of rows) for (const t of r.tags) if (t.startsWith('path:') || t === 'check-mediated') paths.set(t, (paths.get(t) ?? 0) + 1);
  L.push('Deciding test of the accepted rows:', '', table(['Tag', 'Rows'], [...paths].sort((a, b) => b[1] - a[1])), '');
  L.push(`Side column (not in the 2x2): the full verdict with the sequence class gives ${count(rows, r => r.fullClass === 'sequence')} sequence rows (${count(rows, r => r.fullSubTag === 'relocates')} relocates).`, '');

  L.push('## Time', '');
  const ms = rows.map(r => r.ms).sort((a, b) => a - b);
  L.push(`Load (engine and 18 hook worlds): ${(loadMs / 1000).toFixed(2)} s. Grade loop over ${rows.length} witnesses (single-ply and the side full verdict, plus diagnosis): ${(gradeMs / 1000).toFixed(2)} s. Single-ply verdict alone: median ${ms[Math.floor(ms.length / 2)].toFixed(2)} ms, p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(2)} ms, max ${ms[ms.length - 1].toFixed(2)} ms, total ${(ms.reduce((a, b) => a + b, 0) / 1000).toFixed(2)} s.`, '');

  L.push('## Misses', '');
  L.push(table(['Pair', 'Bucket', 'Move', 'Prefix', 'Class', 'Seeded', 'Tags', 'Reasons'], misses.map(r =>
    [r.pair, r.bucket, esc(r.lan), r.prefix, r.class ?? (r.unknown ? 'unknown' : 'none'), r.seeded ? r.seedFields.join(',') : '', r.tags.join(' '), keyReasons(r)])), '');

  L.push('## The 76 disagreements', '');
  const dis = rows.filter(r => r.bucket === 'toolOnly' || r.bucket === 'reviewerOnly');
  L.push(table(['Pair', 'Bucket', 'Move', 'Tool clause', 'Reviewer', 'Causal', 'Tags', 'Causal reasons', 'Board'], dis.map(r =>
    [r.pair, r.bucket, esc(r.lan), r.toolClause, `${r.reviewerClass} (${r.reviewerVerdict ?? ''}${r.reviewerChanged?.length ? `; ${esc(r.reviewerChanged.join(', '))}` : ''})`,
      r.class ? `${r.class} ${r.direction}` : (r.unknown ? 'unknown' : 'reject'), r.tags.join(' '), keyReasons(r), esc(r.reading)])), '');
  return L.join('\n');
}

async function main(): Promise<void> {
  const out = arg('--out') ?? join(outDir(), 'causal');
  const labels = arg('--labels') ?? join(outDir(), 'clause-split-compare.json');
  const jsonFile = join(out, 'pilot-grade.json'), mdFile = join(out, 'pilot-grade.md');
  for (const f of [jsonFile, mdFile]) if (existsSync(f)) { console.error(`refuse: ${f} exists`); process.exit(2); }
  mkdirSync(out, { recursive: true });
  const { rows, loadMs, gradeMs } = await grade(labels);
  writeFileSync(jsonFile, `${JSON.stringify({ count: rows.length, loadMs: Math.round(loadMs), gradeMs: Math.round(gradeMs), rows }, null, 1)}\n`);
  writeFileSync(mdFile, `${gradeMarkdown(rows, loadMs, gradeMs)}\n`);
  const both = rows.filter(r => r.bucket === 'both'), neither = rows.filter(r => r.bucket === 'neither');
  console.log(`graded ${rows.length} in ${(gradeMs / 1000).toFixed(2)} s; both-strong accepted ${both.filter(r => r.accepted).length}/${both.length}; both-weak rejected ${neither.filter(r => !r.accepted).length}/${neither.length}`);
}

if (process.argv[1] && /causal-grade\.ts$/.test(process.argv[1])) await main();
