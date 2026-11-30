/**
 * Bot stress for the MVP: each page level (`SKILLS` in src/interface/play/saved.ts) on seeded mid-game positions of the
 * three game types, with king powers and the eleven audit cards. The bot plays whole turns (a turn that goes on, such
 * as a free mark, asks it again), as `reply()` in src/interface/play/main.ts does. Each answer must be one of the
 * engine's own legal moves (the page plays it unchecked), come inside its time budget, and take a mate in one.
 */
import { afterEach, expect, it } from 'vitest';
import { ALWAYS_ON, DEFAULT_OPTIONS, draw } from '../match/setup';
import { legalMoves, makeMove, status, type Move, type Position } from '../rules/engine';
import { positionKey } from '../rules/position-key';
import { DEFAULT_RULES, KINGS, POWERS_BALANCED, RULES, setRules, type CardName, type KingChoice, type KingName, type Rules } from '../rules/rules';
import { fromFen, startPosition, toFen, toLan } from '../rules/setup';
import { mulberry32 } from '../sim/rng';
import { resetSearchState, searchOwned } from './search';
import { skillPlan, type SkillName } from './skill';

afterEach(() => { setRules(); resetSearchState(); });

/** The page levels casual, clever and club (src/interface/play/saved.ts `SKILLS`). */
const LEVELS: readonly SkillName[] = ['beginner', 'casual', 'club'];
const ELEVEN: readonly CardName[] = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Mimic', 'Freeze', 'Salvation'];
const KING_NAMES = Object.keys(KINGS) as KingName[];
const PASSIVE: KingChoice[] = KING_NAMES.flatMap(king => KINGS[king].filter(power => ALWAYS_ON.includes(power)).map(power => ({ king, power })));

/** One bot answer, checked: a legal move of the engine (the same object shape), inside the budget plus slack for a loaded machine. */
function answer(rules: Rules, pos: Position, skill: SkillName, history: number[], thinkMs?: number): Move {
  const { blunder: _, ...plan } = skillPlan(skill, pos.ply, thinkMs);
  const t0 = performance.now();
  const result = searchOwned({}, rules, pos, { ...plan, history, workClock: true });
  const ms = performance.now() - t0;
  const where = `${skill} FEN=${toFen(pos)} rules=${JSON.stringify({ kings: rules.kings, hands: rules.hands })}`;
  expect(ms, `over budget ${Math.round(ms)} ms: ${where}`).toBeLessThan(plan.timeMs + 1500);
  expect(result.move, `no move: ${where}`).toBeTruthy();
  const m = result.move!, legal = legalMoves(pos);
  const twin = legal.find(x => toLan(pos, x) === toLan(pos, m));
  expect(twin, `not legal ${toLan(pos, m)}: ${where}`).toBeTruthy();
  expect(m, where).toEqual(twin);
  return m;
}

/** The bot plays its whole turn (more than one step when the turn goes on). Returns the position after it. */
function botTurn(rules: Rules, pos: Position, skill: SkillName, history: number[], thinkMs?: number): Position {
  const side = pos.turn;
  for (let step = 0; pos.turn === side && status(pos) === 'playing'; step++) {
    expect(step, `the turn does not end: ${toFen(pos)}`).toBeLessThan(6);
    history.push(positionKey(pos));
    pos = makeMove(pos, answer(rules, pos, skill, history, thinkMs));
  }
  return pos;
}

interface Case { name: string; rules: Partial<Rules>; army: string; hand: CardName[] }
function cases(): Case[] {
  const rng = mulberry32(0xb07);
  const out: Case[] = [];
  for (let i = 0; i < 4; i++) {
    const d = draw({ ...DEFAULT_OPTIONS, cards: false }, rng);
    out.push({ name: 'pieces', rules: { kings: [null, null], hands: [[], []] }, army: d.army, hand: [] });
    const w = KING_NAMES[(i * 2) % 6], b = KING_NAMES[(i * 2 + 1) % 6];
    out.push({ name: 'powers', rules: { ...POWERS_BALANCED, kings: [{ king: w, power: KINGS[w][i % 2] }, { king: b, power: KINGS[b][(i + 1) % 2] }], hands: [[], []] }, army: d.army, hand: [] });
    const c = draw({ ...DEFAULT_OPTIONS, cards: true, cardPool: ELEVEN }, rng);
    out.push({ name: 'both', rules: { ...POWERS_BALANCED, kings: [PASSIVE[i % 5], PASSIVE[(i + 2) % 5]], hands: [c.hand, [...c.hand]] }, army: c.army, hand: c.hand });
  }
  return out;
}

it('every level answers with a legal move through seeded games of all three types', () => {
  let answers = 0;
  for (const [ci, c] of cases().entries()) {
    const rules = { ...setRules(c.rules) };
    const rng = mulberry32(ci + 1);
    let pos = startPosition(c.army);
    const history: number[] = [];
    // Random plies to a mid-game position (half of them a card or power when one is legal), then the bot plays.
    for (let ply = 0; ply < 24 && status(pos) === 'playing'; ply++) {
      const moves = legalMoves(pos), special = moves.filter(m => m.power && !m.pass);
      history.push(positionKey(pos));
      pos = makeMove(pos, special.length && rng() < 0.5 ? special[Math.floor(rng() * special.length)] : moves[Math.floor(rng() * moves.length)]);
    }
    for (let turn = 0; turn < 3 && status(pos) === 'playing'; turn++) {
      pos = botTurn(rules, pos, LEVELS[(ci + turn) % 3], history, 40);
      answers++;
    }
    expect(RULES.kings, c.name).toEqual(rules.kings); // the search gives the rules back
  }
  expect(answers).toBeGreaterThan(24);
}, 60_000);

it('each level keeps its real time budget (the page times) and answers at once with a 1 ms budget', () => {
  const rules = { ...setRules({ ...POWERS_BALANCED, kings: [PASSIVE[0], PASSIVE[3]], hands: [['Control', 'Burn', 'Vault', 'Salvation'], ['Firewall', 'Mimic', 'SkyLift', 'Freeze']] }) };
  const pos = fromFen('r1bqk2r/pp1n1ppp/2pSa3/3pO3/3P4/2N1L3/PPP2PPP/R2QKB1R w - - 0 9 l');
  for (const skill of LEVELS) answer(rules, pos, skill, []);
  for (const skill of LEVELS) answer(rules, pos, skill, [], 1);
}, 30_000);

it('every level takes a mate in one: plain, with king powers, and when only a card mates', () => {
  // A back-rank mate: the pawns on a7 and b7 also stop a Darkness king's two-square step. (A mate by a king beside
  // the enemy king does not work against Mercy: a Mercy king takes nothing, so a king may stand next to it.)
  const MATES: { rules: Partial<Rules>; fen: string }[] = [
    { rules: DEFAULT_RULES, fen: 'k7/pp6/8/8/8/8/8/K6R w - - 0 40' },
    { rules: { ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }], hands: [[], []] }, fen: 'k7/pp6/8/8/8/8/8/K6R w - - 0 40' },
    { rules: { ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Haste' }, { king: 'Frost', power: 'Freeze' }], hands: [[], []] }, fen: 'k7/pp6/8/8/8/8/8/K6R w - - 0 40' },
    // Only the Hop (Vault) card mates: the rook passes its own pawn on h2. Ply 0 also tests the opening temperature.
    { rules: { ...POWERS_BALANCED, kings: [null, null], hands: [['Vault', 'Burn', 'Mimic', 'Firewall'], ['Freeze', 'Strike', 'Flight', 'Salvation']] }, fen: 'k7/pp6/8/8/8/8/7P/K6R w - - 0 1' },
  ];
  for (const { rules: over, fen } of MATES) {
    const rules = { ...setRules(over) }, pos = fromFen(fen);
    expect(legalMoves(pos).some(m => status(makeMove(pos, m)) === 'checkmate'), fen).toBe(true);
    for (const skill of LEVELS) {
      resetSearchState();
      // A whole turn: a Haste step that mates on its second step is a mate in this turn too.
      const after = botTurn(rules, pos, skill, [], 200);
      expect(status(after), `${skill} misses the mate in ${fen}: ${toFen(after)}`).toBe('checkmate');
    }
  }
}, 30_000);
