/**
 * Net v3 in the search (docs/specs/nnue-v3/spec.md): the embedded v2 net searches as net v2 does, node
 * for node, and a random OC leaves a game with no hand and no King as net v2 plays it.
 */
import { afterEach, expect, it } from 'vitest';
import { legalMoves, makeMove, status, type Position } from '../rules/engine';
import { KINGS, POWERS_BALANCED, setRules, type KingChoice, type KingName, type Rules } from '../rules/rules';
import { startPosition, toFen, toLan } from '../rules/setup';
import { mulberry32 } from '../sim/rng';
import { activeNetB64, netVersion, setEvalParams, shippedEvalParams, type EvalParams } from './eval';
import { HIDDEN, INPUTS } from './nnue/net';
import { CHARGE_BUCKETS, N2_HEADER, N2_WEIGHTS, NET2_CARDS, NET2_MAGIC, NET2_VERSION, ROLES, ROLE_BASIS, RULE_FLAGS, packNet2 } from './nnue/net-v2';
import { NF, embedV2, packNet3 } from './nnue/net-v3';
import { resetSearchState, search } from './search';

afterEach(() => { setRules(); setEvalParams(); resetSearchState(); });

/** A dense random v2 net, as in apply-parity.test.ts: most leaves stay inside the residual clamp. */
function denseNet2(seed: number): string {
  const r = mulberry32(seed), w = new Int16Array(N2_WEIGHTS), u = (a: number) => Math.round((r() * 2 - 1) * a);
  for (let i = 0; i < w.length; i++) w[i] = u(400);
  w.set([NET2_MAGIC, NET2_VERSION, HIDDEN, NET2_CARDS.length, CHARGE_BUCKETS, ROLES.length, ROLE_BASIS, RULE_FLAGS], 0);
  for (let t = 0; t < 16; t++) w[8 + t] = t === 9 ? 1 : 0;
  const bias = N2_HEADER + INPUTS * HIDDEN;
  for (let i = 0; i < HIDDEN; i++) w[bias + i] = 8192 + u(2000);
  for (let i = 0; i < 2 * HIDDEN; i++) w[bias + HIDDEN + i] = u(300);
  w[bias + 3 * HIDDEN] = 0;
  return packNet2(w);
}

const DENSE = denseNet2(0x2b0a);
const EMBED = embedV2(DENSE);
function randomOc(seed: number): string {
  const r = mulberry32(seed), bin = atob(EMBED);
  const w = new Int16Array(Uint8Array.from(bin, ch => ch.charCodeAt(0)).buffer);
  for (let i = w.length - 2 * NF * (2 * HIDDEN + 1); i < w.length; i++) w[i] = Math.round((r() * 2 - 1) * 300);
  return packNet3(w);
}
const RANDOM_OC = randomOc(0x3c3c);
const arm = (b64: string): EvalParams => ({ ...shippedEvalParams(), evaluator: 'residual', net: { b64, kind: 'residual' } });

const POWERS: KingChoice[] = (Object.entries(KINGS) as [KingName, readonly KingChoice['power'][]][]).flatMap(([king, ps]) => ps.map(power => ({ king, power })));
const HANDS: Rules['hands'] = [['Strike', 'Freeze', 'Vault', 'Flight'], ['Control', 'Mimic', 'SkyLift', 'Burn']];
const MODES: { name: string; rules: (g: number) => Partial<Rules> }[] = [
  { name: 'pieces', rules: () => ({}) },
  { name: 'powers', rules: g => ({ ...POWERS_BALANCED, kings: [POWERS[(3 * g) % POWERS.length], POWERS[(3 * g + 7) % POWERS.length]] }) },
  { name: 'cards', rules: () => ({ hands: HANDS }) },
  { name: 'combined', rules: () => ({ ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'Darkness' }], hands: HANDS }) },
];
const ARMIES = ['RNBQKBNR', 'QOLRKGBN', 'RSBOKAMR'];

/** Six positions of one mode: two games, plies 4, 10 and 16 of random play. */
function positions(mode: (typeof MODES)[number]): { rules: Partial<Rules>; pos: Position }[] {
  const out: { rules: Partial<Rules>; pos: Position }[] = [];
  for (let g = 0; g < 2; g++) {
    const rules = mode.rules(g), rng = mulberry32(0x5e3 + g * 31 + mode.name.length);
    setRules(rules);
    let pos = startPosition(ARMIES[(g + mode.name.length) % ARMIES.length]);
    for (let ply = 0; ply <= 16 && status(pos) === 'playing'; ply++) {
      if (ply === 4 || ply === 10 || ply === 16) out.push({ rules, pos });
      const moves = legalMoves(pos), powers = moves.filter(m => m.power);
      pos = makeMove(pos, powers.length && rng() < 0.5 ? powers[Math.floor(rng() * powers.length)] : moves[Math.floor(rng() * moves.length)]);
    }
  }
  return out;
}

/** The result of one clean search at depth 3, as text. */
function run(params: EvalParams, rules: Partial<Rules>, pos: Position, cardTakes: boolean): string {
  setRules(rules);
  setEvalParams(params);
  resetSearchState();
  const r = search(pos, { maxDepth: 3, cardTakes });
  return JSON.stringify({ move: r.move ? toLan(pos, r.move) : null, score: r.score, depth: r.depth, nodes: r.nodes, charged: r.charged ?? null });
}

it('net v3: the embedded v2 blob searches as the v2 blob: move, score, depth, nodes and charged, in four modes, card takes on and off', () => {
  let compared = 0;
  const per: Record<string, number> = {};
  for (const mode of MODES) {
    const list = positions(mode);
    expect(list.length, mode.name).toBe(6);
    for (const { rules, pos } of list) {
      for (const takes of [false, true]) {
        const want = run(arm(DENSE), rules, pos, takes);
        const got = run(arm(EMBED), rules, pos, takes);
        expect(netVersion()).toBe(3);
        expect(activeNetB64()).toBe(EMBED);
        expect(got, `${mode.name} takes=${takes} ${toFen(pos)}`).toBe(want);
        compared++;
        per[mode.name] = (per[mode.name] ?? 0) + 1;
      }
    }
  }
  process.stdout.write(`search-v3 identity ${JSON.stringify({ compared, per })}\n`);
  expect(compared).toBe(48);
}, 300_000);

it('net v3: a random OC searches a pieces game as the v2 blob, and moves the search of a game with a context', () => {
  const pieces = positions(MODES[0]);
  for (const { rules, pos } of pieces) {
    for (const takes of [false, true]) expect(run(arm(RANDOM_OC), rules, pos, takes), toFen(pos)).toBe(run(arm(DENSE), rules, pos, takes));
  }
  // With a hand or a King the output weights move, so the searches differ.
  let differ = 0, all = 0;
  for (const mode of MODES.slice(1)) {
    for (const { rules, pos } of positions(mode)) {
      all++;
      if (run(arm(RANDOM_OC), rules, pos, false) !== run(arm(DENSE), rules, pos, false)) differ++;
    }
  }
  process.stdout.write(`search-v3 random OC ${JSON.stringify({ pieces: pieces.length * 2, differ, all })}\n`);
  expect(differ).toBeGreaterThan(all / 2);
}, 300_000);
