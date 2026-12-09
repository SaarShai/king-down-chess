import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BROWSER_NET, useBrowserNet } from './browser-net';
import { activeNetB64, evalBoard, evaluatorName, netVersion, setEvalParams, shippedEvalParams, withEvaluatorTrace } from './eval';
import { BOARD_INPUTS, HIDDEN, INPUTS, NET_POWERS, N_WEIGHTS, OGRE_INPUTS } from './nnue/net';
import { CARD_ROW0, CHARGE_ROW0, N2_HEADER, N2_WEIGHTS, NET2_CARDS, NET2_SOURCE_MAX, isNet2, loadNet2, net2Source, nnue2Eval, type Net2Ctx } from './nnue/net-v2';
import { F_CARD0, F_CHARGE0, N3_HEADER, N3_WEIGHTS, NET3_SOURCE_MAX, NF, O3_OC, O3_OCB, hasNet3Magic, loadNet3, net3Source, nnue3Eval } from './nnue/net-v3';
import { NET2_B64, NET2_KIND } from './nnue/weights-v2';
import { NET3_B64, NET3_KIND } from './nnue/weights-v3';
import { resetSearchState, search } from './search';
import { legalMoves, makeMove, setRules, status, type Position } from '../rules/engine';
import { POWERS_BALANCED, type KingChoice } from '../rules/rules';
import { POOL, fromFen, startPosition, toLan } from '../rules/setup';
import { mulberry32 } from '../sim/rng';

const root = resolve(import.meta.dirname, '../..');
const WEIGHTS_V2 = 'src/ai/nnue/weights-v2.ts';
const WEIGHTS_V3 = 'src/ai/nnue/weights-v3.ts';
const v1Blob = (): string => shippedEvalParams().net!.b64;
// Quiet positions with no hand and no King power.
const CLASSIC = [
  '1sakg1l1/1p1pppq1/3b4/r1p3p1/p1PPB1Pp/4P2P/PP1GQP2/RSAKL3 w - - 0 13',
  '1kb2b1s/ppnp1app/2papo2/6p1/4A3/1N1BP1O1/1PPPA1PP/1KB4S b - - 1 13',
  'rqm1kbm1/1p1pppp1/pp4np/3o4/8/PPM2PNP/2PPOPP1/R2QKBM1 w - - 1 11',
];

// Each test leaves the shipped state behind: net v1, the linear evaluator.
afterEach(() => setEvalParams());

describe('the net v2 weights file', () => {
  it('holds the trained blob of the release candidate', () => {
    expect(createHash('sha256').update(NET2_B64).digest('hex')).toBe('a06080553a23f8bd480c0c595df7ece99cda6b78d3e52861fd8deb4806a1a943');
    expect(isNet2(NET2_B64)).toBe(true);
    expect(NET2_KIND).toBe('residual');
    expect(() => loadNet2(NET2_B64, NET2_KIND)).not.toThrow();
  });

  it('stays under the source cap and is the exporter text', () => {
    const text = readFileSync(resolve(root, WEIGHTS_V2), 'utf8');
    expect(statSync(resolve(root, WEIGHTS_V2)).size).toBeLessThanOrEqual(NET2_SOURCE_MAX);
    const note = /^\/\*\* Net v2 weights \(docs\/specs\/nnue-v2\/spec\.md\)\. (.*) \*\/\n/.exec(text)?.[1];
    expect(note).toBeDefined();
    expect(net2Source(NET2_B64, 'residual', note!)).toBe(text);
  });
});

describe('the net v3 weights file', () => {
  it('holds the gated blob', () => {
    expect(createHash('sha256').update(NET3_B64).digest('hex')).toBe('5726a178c66befeb6c34fc6b6afa07f51a08bc72634de9ba5fe690b8b834608b');
    expect(hasNet3Magic(NET3_B64)).toBe(true);
    expect(NET3_KIND).toBe('residual');
    expect(() => loadNet3(NET3_B64, NET3_KIND)).not.toThrow();
  });

  // Training froze each part of the v2 net but the card rows: the board and Ogre rows, the King power rows, the bias,
  // the output weights, the charge rows and the role and rule rows. Of the context weights (`OC`, `OCB`) only the rows
  // of the card features learned. So a position with no unplayed card on either side gets the number of the v2 net,
  // also when a King power or a count of uses is live (docs/specs/nnue-v3/format.md, section 6).
  it('keeps the frozen weights of the v2 net of the release candidate', () => {
    const ints = (b64: string) => new Int16Array(new Uint8Array(Buffer.from(b64, 'base64')).buffer);
    const all = ints(NET3_B64), v2 = ints(NET2_B64), v3 = all.subarray(N3_HEADER, N3_HEADER + N2_WEIGHTS);
    const firstDiff = (from: number, to: number) => { for (let i = from; i < to; i++) if (v3[i] !== v2[i]) return i; return -1; };
    const row = (r: number) => N2_HEADER + N_WEIGHTS + (r - INPUTS) * HIDDEN;
    expect([all.length, v3.length]).toEqual([N3_WEIGHTS, v2.length]);
    // The King power rows are inside the first range: they start at this integer.
    expect(N2_HEADER + (BOARD_INPUTS + OGRE_INPUTS) * HIDDEN).toBeLessThan(row(CARD_ROW0));
    // Frozen: all before the card rows, and all after them.
    expect([firstDiff(0, row(CARD_ROW0)), firstDiff(row(CHARGE_ROW0), N2_WEIGHTS)]).toEqual([-1, -1]);
    // Trained: the card rows. A check of the range: it differs.
    expect(firstDiff(row(CARD_ROW0), row(CHARGE_ROW0))).toBeGreaterThanOrEqual(0);
    // `OC` and `OCB`: each row of a King power feature and of a charge feature is 0, for both relations.
    const card = (f: number) => f >= F_CARD0 && f < F_CHARGE0;
    let heldNonZero = 0, cardNonZero = 0;
    for (let rel = 0; rel < 2; rel++) for (let f = 0; f < NF; f++) {
      const at = O3_OC + (rel * NF + f) * 2 * HIDDEN;
      const n = all.subarray(at, at + 2 * HIDDEN).filter(x => x !== 0).length + Number(all[O3_OCB + rel * NF + f] !== 0);
      if (card(f)) cardNonZero += n; else heldNonZero += n;
    }
    expect(heldNonZero).toBe(0);
    expect(cardNonZero).toBeGreaterThan(0);
  });

  it('gives the number of the v2 net with a King power and uses and no card, and another number with a card', () => {
    setRules();
    const boards = CLASSIC.map(fen => fromFen(fen));
    const ctx = (pw: number, pb: number, card = -1): Net2Ctx => ({
      cards: [Uint8Array.from(NET2_CARDS, (_, i) => Number(i === card)), new Uint8Array(NET2_CARDS.length)],
      charges: [card < 0 ? 2 : 1, 3], power: [pw, pb],
    });
    const run = (b64: string, v3: boolean, card?: number) => {
      setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64, kind: 'residual' } });
      return boards.flatMap(pos => NET_POWERS.map((_, k) => {
        const c = ctx(k, (k + 5) % NET_POWERS.length, card);
        return v3 ? nnue3Eval(pos.board, pos.turn, c) : nnue2Eval(pos.board, pos.turn, c);
      }));
    };
    const v2 = run(NET2_B64, false);
    expect(run(NET3_B64, true)).toEqual(v2);
    expect(new Set(v2).size).toBeGreaterThan(NET_POWERS.length); // the King powers move the number
    const strike = NET2_CARDS.indexOf('Strike');
    expect(strike).toBeGreaterThanOrEqual(0);
    expect(run(NET3_B64, true, strike)).not.toEqual(run(NET2_B64, false, strike));
  });

  it('searches a Classic position as the v2 net of the release candidate', () => {
    setRules();
    const run = (b64: string) => CLASSIC.map(fen => {
      setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64, kind: 'residual' } });
      resetSearchState();
      const pos = fromFen(fen), res = search(pos, { maxDepth: 4 });
      return [toLan(pos, res.move!), res.score, res.nodes];
    });
    try {
      const v3 = run(NET3_B64);
      expect(v3).toEqual(run(NET2_B64));
      // No position is a forced end: each score comes from the net.
      expect(v3.every(r => Math.abs(r[1] as number) < 5000)).toBe(true);
    } finally { setRules(); resetSearchState(); }
  });

  // The first trained v3 net lost here (docs/specs/nnue-v3/spec.md): its King power rows moved the search. With that
  // net each of the six searches below differs from the v2 search.
  it('searches a game with King powers and no hand as the v2 net of the release candidate', () => {
    const pairs: [KingChoice, KingChoice][] = [
      [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'Darkness' }],
      [{ king: 'Shadow', power: 'Darkness' }, { king: 'Spirit', power: 'HolyLight' }],
    ];
    // Plies 4, 10 and 16 of random play that takes a power move half of the time.
    const cases = pairs.flatMap((kings, g) => {
      const rules = { ...POWERS_BALANCED, kings }, rng = mulberry32(0x9a1 + g), out: { rules: typeof rules; pos: Position }[] = [];
      setRules(rules);
      let pos = startPosition(['RNBQKBNR', 'QOLRKGBN'][g]);
      for (let ply = 0; ply <= 16 && status(pos) === 'playing'; ply++) {
        if (ply === 4 || ply === 10 || ply === 16) out.push({ rules, pos });
        const moves = legalMoves(pos), powers = moves.filter(m => m.power);
        pos = makeMove(pos, powers.length && rng() < 0.5 ? powers[Math.floor(rng() * powers.length)] : moves[Math.floor(rng() * moves.length)]);
      }
      return out;
    });
    const run = (b64: string) => cases.map(({ rules, pos }) => {
      setRules(rules);
      setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64, kind: 'residual' } });
      resetSearchState();
      const res = search(pos, { maxDepth: 3 });
      return [toLan(pos, res.move!), res.score, res.nodes];
    });
    try {
      expect(cases.length).toBe(6);
      expect(run(NET3_B64)).toEqual(run(NET2_B64));
    } finally { setRules(); resetSearchState(); }
  });

  it('stays under the source cap and is the exporter text', () => {
    const text = readFileSync(resolve(root, WEIGHTS_V3), 'utf8');
    expect(statSync(resolve(root, WEIGHTS_V3)).size).toBeLessThanOrEqual(NET3_SOURCE_MAX);
    const note = /^\/\*\* Net v3 weights \(docs\/specs\/nnue-v3\/format\.md\)\. (.*) \*\/\n/.exec(text)?.[1];
    expect(note).toBeDefined();
    expect(net3Source(NET3_B64, 'residual', note!)).toBe(text);
  });
});

describe('useBrowserNet', () => {
  it('selects net v3 with the browser evaluator', () => {
    expect(BROWSER_NET).toBe(3);
    expect(useBrowserNet()).toBe(3);
    expect(netVersion()).toBe(3);
    expect(evaluatorName()).toBe('residual');
    expect(activeNetB64()).toBe(NET3_B64);
  });

  it.each([...new Set(POOL)])('uses the residual net for a board with a %s', letter => {
    setRules();
    useBrowserNet();
    const { board, turn } = fromFen(`7k/8/8/8/3${letter}4/8/8/K7 w - - 0 1`);
    const { leafCalls, fallbackLeaves } = withEvaluatorTrace(() => evalBoard(board, turn));
    expect({ leafCalls, fallbackLeaves }).toEqual({ leafCalls: 1, fallbackLeaves: 0 });
  });

  // A bad header keeps the v3 magic, so it passes `hasNet3Magic` and fails in `loadNet3`; a wrong
  // length fails there too; a v2 blob fails `hasNet3Magic`. Each runs once from the shipped state and once with v3 active.
  const badHeader = NET3_B64.slice(0, 8) + (NET3_B64[8] === 'A' ? 'B' : 'A') + NET3_B64.slice(9);
  const damaged: [string, string][] = [['a bad header', badHeader], ['a wrong length', NET3_B64.slice(0, -4)], ['a v2 blob', NET2_B64]];
  it.each(damaged)('falls back to the v1 residual net on %s', (_, blob) => {
    expect(hasNet3Magic(blob)).toBe(blob !== NET2_B64);
    for (const before of [() => setEvalParams(), () => useBrowserNet()]) {
      before();
      let version: 1 | 3 | undefined;
      expect(() => { version = useBrowserNet(blob); }).not.toThrow();
      expect(version).toBe(1);
      expect(netVersion()).toBe(1);
      expect(evaluatorName()).toBe('residual');
      expect(activeNetB64()).toBe(v1Blob());
    }
  });

  it('leaves a bare setEvalParams() on net v1', () => {
    useBrowserNet();
    setEvalParams();
    expect(netVersion()).toBe(1);
    expect(activeNetB64()).toBe(v1Blob());
  });
});

/** The relative static and dynamic imports of one source file, as project paths. */
function importsOf(file: string): string[] {
  const text = readFileSync(resolve(root, file), 'utf8');
  // Type-only imports and re-exports leave no code in a bundle, so the walk skips them.
  const statics = [...text.matchAll(/\b(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/g)].filter(m => !m[1]).map(m => m[2]);
  const dynamics = [...text.matchAll(/\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(m => m[1]);
  const specs = [...statics, ...dynamics];
  return specs.flatMap(spec => {
    const base = resolve(dirname(resolve(root, file)), spec).replace(/\.(?:[cm]?js|ts)$/, '');
    const hit = [`${base}.ts`, `${base}.mjs`, `${base}.js`, `${base}/index.ts`].find(p => existsSync(p));
    return hit ? [relative(root, hit)] : [];
  });
}
function sourceFiles(dir: string): string[] {
  return readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? sourceFiles(path) : /\.(?:[cm]?ts|[cm]?js)$/.test(path) && !/\.d\.[cm]?ts$/.test(path) && !/\.test\.[cm]?[jt]s$/.test(path) ? [path] : [];
  });
}

describe('the net weights boundary', () => {
  it('only src/ai/browser-net.ts imports the v3 weights, and no source imports the v2 weights', () => {
    const files = [...sourceFiles('src'), ...sourceFiles('tools')];
    expect(files.filter(f => importsOf(f).includes(WEIGHTS_V3))).toEqual(['src/ai/browser-net.ts']);
    // The v2 weights file stays for the tools that read it as text (the exporter's teacher, the gate); no bundle holds it.
    expect(files.filter(f => importsOf(f).includes(WEIGHTS_V2))).toEqual([]);
  });

  it('the match search worker does not reach the net weights of the browser', () => {
    const seen = new Set<string>(), todo = ['src/match/search-worker.ts'];
    while (todo.length) {
      const file = todo.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      todo.push(...importsOf(file));
    }
    expect(seen.has('src/ai/eval.ts'), 'the walk follows the imports').toBe(true);
    expect(seen.has('src/ai/nnue/net-v2.ts'), 'the walk follows the imports').toBe(true);
    expect(seen.has(WEIGHTS_V2)).toBe(false);
    expect(seen.has(WEIGHTS_V3)).toBe(false);
    expect(seen.has('src/ai/browser-net.ts')).toBe(false);
  });
});
