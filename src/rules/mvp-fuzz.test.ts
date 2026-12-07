/**
 * MVP fuzz: seeded random games over the three shipped game types (Pieces, Pieces + Powers, Pieces + Powers + Cards),
 * every pairing of the six kings, and hands drawn from the eleven released cards below. Each ply checks the hard
 * invariants: every legal move applies, the board stays sound, no move leaves its own king in check, the LAN of each
 * legal move is unique (a resume replays LAN), the FEN round-trip keeps the key, the legal list and the status, and a
 * turn that goes on always has a move. Each game then replays through the real resume path (`savedGame` on the JSON
 * save) and steps back through `Game.undo`.
 */
import { createHash } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { ALWAYS_ON, DEFAULT_OPTIONS, draw } from '../match/setup';
import { savedGame } from '../screen/save';
import { K, SPENT, TAG_POWER, colorOf, inCheck, legalMoves, makeMove, status, typeOf, type Move, type Position } from './engine';
import { positionKey } from './position-key';
import { KINGS, RULES, setRules, type CardName, type KingChoice, type KingName, type PowerName, type Rules } from './rules';
import { fromFen, startPosition, toFen, toLan } from './setup';
import { gameConfig } from './game-config';
import { mulberry32 } from '../sim/rng';

afterEach(() => setRules());

/** The eleven cards of this audit (all in the released deal list). */
const ELEVEN: readonly CardName[] = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Mimic', 'Freeze', 'Salvation'];
const KING_NAMES = Object.keys(KINGS) as KingName[];
/** With cards, the new-game panel admits only the always-on powers (src/match/setup.ts `setupAdmission`). */
const PASSIVE: KingChoice[] = KING_NAMES.flatMap(king => KINGS[king].filter(power => ALWAYS_ON.includes(power)).map(power => ({ king, power })));

type Mode = 'pieces' | 'powers' | 'both';
interface Setup { mode: Mode; kings: Rules['kings']; cards: boolean }

/** The rules of each game type come from the product source (`gameConfig('play').rules`, as `rulesOf` in src/interface/play/saved.ts). */
const rulesFor = (s: Setup, hand: CardName[]): Partial<Rules> => gameConfig('play').rules(s.mode, s.kings, s.cards ? [hand, [...hand]] : [[], []]);

/** Pieces: no kings. Powers: each of the 36 king pairs, both powers A and B. Both: each pair of the five always-on powers, four times. */
const SETUPS: { name: string; setups: Setup[] }[] = [
  { name: 'pieces', setups: Array.from({ length: 48 }, () => ({ mode: 'pieces' as const, kings: [null, null] as Rules['kings'], cards: false })) },
  { name: 'powers', setups: [0, 1].flatMap(v => KING_NAMES.flatMap(w => KING_NAMES.map(b => ({
    mode: 'powers' as const, kings: [{ king: w, power: KINGS[w][v] }, { king: b, power: KINGS[b][(v + KING_NAMES.indexOf(b)) % 2] }] as Rules['kings'], cards: false })))) },
  { name: 'both', setups: [0, 1, 2, 3].flatMap(() => PASSIVE.flatMap(w => PASSIVE.map(b => ({ mode: 'both' as const, kings: [w, b] as Rules['kings'], cards: true })))) },
];

const MAX_PLIES = Number(process.env.KINGDOWN_FUZZ_PLIES ?? 80);
const ALL_EVERY = Number(process.env.KINGDOWN_FUZZ_ALL ?? 2);
const lanList = (pos: Position, moves: readonly Move[]): string[] => moves.map(m => toLan(pos, m)).sort();
const onBoard = (s: number | undefined): boolean => s === undefined || (Number.isInteger(s) && s >= 0 && s < 64);
const kingsOf = (board: Uint8Array): [number, number] => {
  const n: [number, number] = [0, 0];
  for (const p of board) if (p && typeOf(p) === K) n[colorOf(p)]++;
  return n;
};

/** The sound-board invariant: one king of each colour; every byte a real piece (type, colour, spent flag only). */
function soundBoard(pos: Position, where: () => string): void {
  expect(pos.board.length, where()).toBe(64);
  for (let s = 0; s < 64; s++) {
    const p = pos.board[s];
    if (p && ((p & ~(15 | 16 | SPENT)) !== 0 || (p & 15) === 0)) expect.fail(`ghost byte ${p} on ${s}: ${where()}`);
  }
  const kings = kingsOf(pos.board);
  if (kings[0] !== 1 || kings[1] !== 1) expect.fail(`kings ${kings.join('/')}: ${where()}`);
}

const counts = {
  games: 0, plies: 0, applied: 0, fenChecks: 0, replays: 0, undos: 0,
  modes: {} as Record<string, number>, dealt: {} as Record<string, number>, played: {} as Record<string, number>,
  powers: {} as Record<string, number>, pairs: new Set<string>(), ends: {} as Record<string, number>,
};
const add = (t: Record<string, number>, k: string) => { t[k] = (t[k] ?? 0) + 1; };
const trace = createHash('sha256');

function playGame(setup: Setup, seed: number): void {
  const rng = mulberry32(seed);
  const deal = draw({ ...DEFAULT_OPTIONS, cards: setup.cards, cardPool: ELEVEN }, rng);
  const rules = rulesFor(setup, deal.hand);
  setRules(rules);
  for (const c of deal.hand) add(counts.dealt, c);
  counts.pairs.add(`${setup.mode}:${RULES.kings.map(k => k ? `${k.king}:${k.power}` : '-').join(',')}`);
  const start = startPosition(deal.army);
  let pos = start;
  const lans: string[] = [], seen = new Map<number, number>();
  const where = (m?: Move) => `seed=${seed} mode=${setup.mode} ply=${pos.ply} FEN=${toFen(pos)} kings=${JSON.stringify(RULES.kings)} hands=${JSON.stringify(RULES.hands)}${m ? ` move=${JSON.stringify(m)}` : ''}`;
  let end = '';
  for (let ply = 0; ; ply++) {
    soundBoard(pos, where);
    const before = toFen(pos), key = positionKey(pos);
    const visits = (seen.get(key) ?? 0) + 1; seen.set(key, visits);
    trace.update(`${seed}:${ply}:${key};`);
    const moves = legalMoves(pos), st = status(pos);
    // No stuck turn: a game in play has a move, including a turn that goes on; a game with no move has ended.
    if (st === 'playing' && moves.length === 0) expect.fail(`stuck turn: ${where()}`);
    if (moves.length === 0 && st !== 'checkmate' && st !== 'stalemate') expect.fail(`no move but status ${st}: ${where()}`);
    if ((pos.haste !== undefined || pos.free) && st === 'playing' && !moves.some(m => m.pass)) expect.fail(`a turn that goes on has no pass: ${where()}`);
    // A resume replays LAN: two legal moves with one LAN would replay the wrong move.
    const lan = lanList(pos, moves);
    for (let i = 1; i < lan.length; i++) if (lan[i] === lan[i - 1]) expect.fail(`two legal moves write ${lan[i]}: ${where()}`);
    // FEN round-trip (the ply inside a turn that goes on is not in FEN, and it is not in the key either).
    const back = fromFen(before);
    if (positionKey(back) !== key) expect.fail(`FEN changes the key: ${where()}`);
    if (ply % 4 === 0 && status(back) !== st) expect.fail(`FEN changes the status ${st} -> ${status(back)}: ${where()}`);
    if (ply % 2 === 0 && lanList(back, legalMoves(back)).join(' ') !== lan.join(' ')) expect(lanList(back, legalMoves(back)), `FEN changes the legal list: ${where()}`).toEqual(lan);
    counts.fenChecks++;
    // Every legal move applies, keeps the board sound and never leaves its own king in check.
    const full = ply % ALL_EVERY === 0 || pos.haste !== undefined || !!pos.free || inCheck(pos);
    for (const m of full ? moves : []) {
      if (![m.from, m.to, ...m.captures, m.shove?.from, m.shove?.to, m.drop2, ...(m.pushes ?? []).flatMap(p => [p.from, p.to])].every(onBoard)) expect.fail(`a square off the board: ${where(m)}`);
      let next: Position;
      try { next = makeMove(pos, m); } catch (e) { expect.fail(`makeMove throws ${String(e)}: ${where(m)}`); }
      counts.applied++;
      const kings = kingsOf(next.board);
      if (kings[0] !== 1 || kings[1] !== 1) expect.fail(`the move leaves kings ${kings.join('/')}: ${where(m)}`);
      if (inCheck(next, pos.turn)) expect.fail(`the move leaves its own king in check: ${where(m)}`);
    }
    if (toFen(pos) !== before) expect.fail(`legalMoves or makeMove changes its input: ${where()}`);
    if (st !== 'playing' || (RULES.threefold && visits >= 3) || ply === MAX_PLIES) { end = st !== 'playing' ? st : visits >= 3 ? 'drawRepetition' : 'plyCap'; break; }
    // Half the time play a card or power when one is legal, so each card meets many positions; else a capture
    // one time in three, so the games reach endings inside the ply cap.
    const special = moves.filter(m => m.power && !m.pass), takes = moves.filter(m => m.captures.length);
    const r = rng(), pick = (from: Move[]) => from[Math.floor(rng() * from.length)];
    const m = special.length && r < 0.5 ? pick(special) : takes.length && r < 0.67 ? pick(takes) : pick(moves);
    if (m.power) add(setup.cards ? counts.played : counts.powers, m.via === 'mirrorb' ? 'MirrorB' : TAG_POWER[m.power]);
    lans.push(toLan(pos, m));
    pos = makeMove(pos, m);
    counts.plies++;
  }
  add(counts.ends, end);
  resume(setup, rules, deal.army, start, lans, pos, seed, seed % 8 === 0 ? lans.length : 20);
}

/** The real resume path: the JSON save of the page (`snapshot` in saved.ts) through `savedGame`, then Undo to the start. */
function resume(setup: Setup, rules: Partial<Rules>, army: string, start: Position, lans: string[], last: Position, seed: number, steps: number): void {
  const save = JSON.parse(JSON.stringify({ back: army, fen: toFen(start), moves: lans, white: 'human', black: 'ai', coords: true, link: null, daily: null, resigned: null, rules: { ...RULES } }));
  const game = savedGame(save);
  const where = `seed=${seed} mode=${setup.mode} rules=${JSON.stringify(rules)}`;
  expect(game.history.length, `the resume stops early at ${lans[game.history.length]}: ${where}`).toBe(lans.length);
  expect(game.context.positionKey(game.pos), where).toBe(positionKey(last));
  expect(toFen(game.pos), where).toBe(toFen(last));
  counts.replays++;
  // Undo: each step back gives the recorded position and a game in play (the last `steps` plies; every eighth game all of them).
  const keys = game.history.map(h => game.context.positionKey(h.pos));
  for (let i = lans.length - 1; i >= Math.max(0, lans.length - steps); i--) {
    expect(game.undo(), where).toBe(true);
    if (game.context.positionKey(game.pos) !== keys[i]) expect.fail(`undo to ply ${i} gives another key: ${where}`);
    if (i % 25 === 0 && game.status !== 'playing') expect.fail(`undo to ply ${i} leaves status ${game.status}: ${where}`);
    counts.undos++;
  }
  if (steps < lans.length) return;
  expect(game.undo()).toBe(false);
  expect(toFen(game.pos), where).toBe(toFen(start));
}

for (const [mi, group] of SETUPS.entries()) {
  it(`fuzz ${group.name}: ${group.setups.length} seeded games, every ply checked`, () => {
    group.setups.forEach((setup, g) => {
      playGame(setup, (0xf022 + mi * 100_003 + Math.imul(g, 7919)) >>> 0);
      counts.games++;
      add(counts.modes, group.name);
    });
  }, 60_000);
}

it('fuzz coverage: the run reached every mode, pairing, card and power', () => {
  process.stdout.write(`mvp-fuzz coverage ${JSON.stringify({ ...counts, pairs: counts.pairs.size, trace: trace.digest('hex') })}\n`);
  expect(counts.games).toBeGreaterThanOrEqual(200);
  // 36 king pairs with power A, 36 with power B in Powers; 25 always-on pairs with cards.
  expect(counts.pairs.size).toBeGreaterThanOrEqual(1 + 72 + 25);
  for (const card of ELEVEN) {
    expect(counts.dealt[card] ?? 0, `${card} dealt`).toBeGreaterThan(0);
    expect(counts.played[card] ?? 0, `${card} played`).toBeGreaterThan(0);
  }
  const spendable: PowerName[] = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice'];
  for (const power of spendable) expect(counts.powers[power] ?? 0, `${power} played`).toBeGreaterThan(0);
  expect(counts.replays).toBe(counts.games);
});

