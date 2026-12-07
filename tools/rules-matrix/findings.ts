/**
 * The known findings (SPEC 10 decision 7): defects the scouts proved on the clean engine, each one
 * reproduced by execution, shrunk to one move by shrink.ts and kept as data. The fuzzer reports a
 * violation that matches a finding as KNOWN (`isKnown`), any other as FAIL. No builder repairs the
 * engine: each finding names the smallest repair the scouts propose, in a comment, not applied.
 *
 * Class: `invariant violation` (a general law fails), `notation gap` (two legal moves share a text)
 * or `design question` (every invariant holds; the owner decides). A finding whose law is not yet a
 * registry entry runs its own check from `PENDING_CHECKS`, marked as pending.
 */
import type { Rules } from '../../src/rules/rules';
import { heldCards } from './oracles';
import { replayOutcome, writeRegressionTest } from './emit-test';
import { lineOutcome, resolveCheck, shrinkToOneMove, type Outcome, type ShrunkCase } from './shrink';
import { NOT_APPLICABLE, canon, type Api, type Finding, type Invariant, type MoveJson, type Position, type Scenario, type ScopeTerm, type Violation } from './types';

// --- Pending checks -------------------------------------------------------------------------------

const pendingCheck = (id: string, cls: Invariant['class'], layer: Invariant['layer'], text: string, check: Invariant['check']): Invariant =>
  ({ id, class: cls, layer, cost: 'full', text: `PENDING a registry entry: ${text}`, check });

/**
 * Checks that a finding needs and the registry does not hold yet. Each is a general law, not a
 * check of one fault; the lead decides whether it joins invariants.ts.
 *
 * - key-card-bits is a general law, but only a set-up that the product never makes breaks it: a hand
 *   above HAND_MAX (8). setRules admits such a hand (rules.ts:846), the product deals 4 cards
 *   (game-config.ts CANON.handSize) with empty piles, and Growth stops drawing at HAND_MAX
 *   (engine.ts:1834). So it stays pending, as the scope of finding cards-a-3, until the owner decides
 *   whether setRules refuses the hand.
 * - no-twin-move and one-per-army are design questions for the owner, not invariants: they stay pending.
 * - The guard landing law joined the registry: cons.rule-gate reads it through gateReason (oracles.ts).
 */
export const PENDING_CHECKS: readonly Invariant[] = [
  pendingCheck('pending.key-card-bits', 'key', 'L4', 'positionKey changes when one played bit of a held card flips', (api, p) => {
    const key = api.positionKey(p.after);
    for (const c of [0, 1] as const) {
      const n = heldCards(api.RULES, p.after, c).length;
      for (let i = 0; i < Math.min(n, 31); i++) {
        const used: [number, number] = [p.after.used?.[0] ?? 0, p.after.used?.[1] ?? 0];
        used[c] ^= 1 << i;
        if (api.positionKey({ ...p.after, used }) === key) return `side ${c}: card bit ${i} of ${n} held cards is not in the key`;
      }
    }
    return null;
  }),
  pendingCheck('pending.no-twin-move', 'state', 'L3', 'a power or card move never gives the position of a plain legal move, the spent bits aside', (api, p) => {
    if (!p.move.power) return NOT_APPLICABLE;
    const strip = (x: Position): string => canon({ ...x, used: undefined });
    const mine = strip(p.after);
    const twin = p.legalBefore.find(x => !x.power && strip(api.makeMove(p.before, x)) === mine);
    return twin ? `${api.toLan(p.before, p.move)} gives the position of the plain move ${api.toLan(p.before, twin)}; only the spent bits differ` : null;
  }),
  pendingCheck('pending.one-per-army', 'conservation', 'L4', 'a move never raises the count of a onePerArmy type (registry hook) of either side above one', (api, p) => {
    const types = api.PIECES.filter(d => (d.hooks as readonly string[]).includes('onePerArmy')).flatMap(d => (d.type === null ? [] : [d.type]));
    for (const c of [0, 1] as const) for (const t of types) {
      const count = (pos: Position) => pos.board.filter(x => x !== 0 && api.colorOf(x) === c && api.typeOf(x) === t).length;
      const a = count(p.before), b = count(p.after);
      if (b > a && b > 1) return `side ${c}: ${api.LETTERS[t]} count ${a} -> ${b}`;
    }
    return null;
  }),
];

// --- The shrunk cases (data) ----------------------------------------------------------------------

/** The stored 1-move case of each finding, by id. findings.test.ts proves that shrinkToOneMove still gives each one. */
const SHRUNK: Record<string, ShrunkCase> = {
  "B1": {"kind":"one-move","invariant":"term.hold","message":"turn 0 after 0 at ply 1, hold expected false","rules":{"secondPlayerDoubleFirstTurn":true,"kings":[{"king":"Flame","power":"Haste"},null]},"fen":"4k3/8/8/8/8/2N5/8/4K3 w - - 0 1","state":{"ply":1},"move":{"captures":[],"from":18,"to":35},"lan":"Nc3-d5","plies":1,"removed":{"pieces":29,"cards":0,"ruleKeys":0,"statusFields":3},"size":{"before":36,"after":4},"evaluations":39},
  "G1": {"kind":"one-move","invariant":"key.fen-legal","message":"missing 6 [{\"captures\":[],\"from\":8,\"to\":0} {\"captures\":[],\"from\":8,\"to\":13} {\"captures\":[],\"from\":8,\"to\":14}], extra 0 [] (4k3/8/p7/8/8/8/q7/6K1 b - - 0 1)","rules":{"secondPlayerDoubleFirstTurn":true},"fen":"4k3/p7/8/8/8/8/q7/6K1 b - - 0 1","move":{"captures":[],"from":48,"to":40},"lan":"a7-a6","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":1},"size":{"before":4,"after":3},"evaluations":9},
  "B2-haste": {"kind":"one-move","invariant":"cons.guards","message":"side 0: guards and waiting 1 -> 2","rules":{"guardReserve":"rank1","kings":[{"king":"Flame","power":"Haste"},null]},"fen":"4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.1","move":{"captures":[],"from":3,"to":3,"drop":9,"power":"haste"},"lan":"G@d1","plies":1,"removed":{"pieces":28,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":31,"after":3},"evaluations":34},
  "B2-rage": {"kind":"one-move","invariant":"cons.guards","message":"side 0: guards and waiting 1 -> 2","rules":{"guardReserve":"rank1","hands":[["Rage"],[]]},"fen":"4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0","move":{"captures":[],"from":1,"to":1,"drop":9,"power":"rage"},"lan":"G@b1","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":4,"after":4},"evaluations":5},
  "B2-rageb": {"kind":"one-move","invariant":"cons.guards","message":"side 0: guards and waiting 1 -> 2","rules":{"guardReserve":"rank1","hands":[["RageB"],[]]},"fen":"4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0","move":{"captures":[],"from":1,"to":1,"drop":9,"power":"rageb"},"lan":"G@b1","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":4,"after":4},"evaluations":5},
  "B2-rally": {"kind":"one-move","invariant":"cons.guards","message":"side 0: guards and waiting 1 -> 2","rules":{"guardReserve":"rank1","hands":[["Rally"],[]]},"fen":"4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0","move":{"captures":[],"from":1,"to":1,"drop":9,"power":"rally"},"lan":"G@b1","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":4,"after":4},"evaluations":5},
  "G2-drop": {"kind":"one-move","invariant":"state.lan-unique","message":"LAN G@a1 twice (tags none, haste)","rules":{"guardReserve":"rank1","kings":[{"king":"Flame","power":"Haste"},null]},"fen":"4k3/p7/8/8/8/8/8/4K3 b - - 0 1 g1.0","move":{"captures":[],"from":48,"to":40},"lan":"a7-a6","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":4,"after":4},"evaluations":5},
  "G2-castle": {"kind":"one-move","invariant":"state.lan-unique","message":"LAN O-O twice (tags none, haste)","rules":{"classicChess":true,"kings":[{"king":"Flame","power":"Haste"},null]},"fen":"4k3/p7/8/8/8/8/8/4K2R b K - 0 1","move":{"captures":[],"from":48,"to":40},"lan":"a7-a6","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":5,"after":5},"evaluations":4},
  "cards-a-3": {"kind":"one-move","invariant":"pending.key-card-bits","message":"side 0: card bit 8 of 9 held cards is not in the key","rules":{"hands":[["Freeze","Freeze","Freeze","Freeze","Freeze","Freeze","Freeze","Freeze","Haste"],[]]},"fen":"4k3/8/8/8/8/8/8/R3K3 w - - 0 1","move":{"captures":[],"from":0,"to":24,"power":"haste"},"lan":"Ra1-a4!H","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":1},"size":{"before":12,"after":11},"evaluations":23},
  "cards-a-4-march": {"kind":"one-move","invariant":"pending.no-twin-move","message":"a3-a5!M gives the position of the plain move a3-a5; only the spent bits differ","rules":{"hands":[["March"],[]],"kings":[{"king":"Mud","power":"March"},null],"marchUses":0},"fen":"4k3/8/8/8/8/P7/8/4K3 w - - 0 1","move":{"captures":[],"from":16,"to":32,"power":"march"},"lan":"a3-a5!M","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":5,"after":5},"evaluations":4},
  "cards-a-4-leap": {"kind":"one-move","invariant":"pending.no-twin-move","message":"Ra1-a3!L gives the position of the plain move Ra1-a3; only the spent bits differ","rules":{"hands":[["Leap"],[]],"kings":[{"king":"Mud","power":"Leap"},null],"leapUses":0},"fen":"4k3/8/8/8/8/8/P7/R3K3 w - - 0 1","move":{"captures":[],"from":0,"to":16,"power":"leap"},"lan":"Ra1-a3!L","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":6,"after":6},"evaluations":5},
  "cards-a-5-sacrifice": {"kind":"one-move","invariant":"pending.one-per-army","message":"side 0: S count 1 -> 2","rules":{"hands":[["Sacrifice"],[]]},"fen":"4k3/8/8/8/8/8/P7/3SK3 w - - 0 1 lS","move":{"captures":[],"from":8,"to":8,"power":"sacrifice","promo":11},"lan":"!S:a2=S","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":5,"after":5},"evaluations":6},
  "cards-a-5-salvation": {"kind":"one-move","invariant":"pending.one-per-army","message":"side 0: S count 1 -> 2","rules":{"hands":[["Salvation"],[]]},"fen":"4k3/8/8/8/8/8/8/3SK3 w - - 0 1 lS","move":{"captures":[],"from":0,"to":0,"drop":11,"power":"salvation"},"lan":"S@a1!R","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":4,"after":4},"evaluations":5},
  "burn-guard-capital": {"kind":"one-move","invariant":"cons.rule-gate","message":"a guard lands on the capital square d4 while guardNoCapital is on","rules":{"hands":[["Burn"],[]],"guardCaptures":"any","guardNoCapital":true},"fen":"4k3/8/8/8/3n4/8/1G6/4K3 w - - 0 1","move":{"captures":[27],"from":9,"to":27,"power":"burn"},"lan":"Gb2xd4!N","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":6,"after":6},"evaluations":7},
  "transcript-leap-hand": {"kind":"one-move","invariant":"game.transcript","message":"throws: side 0 has a hand and the king power Leap: card mode plays kings without spendable powers","rules":{"hands":[["Haste"],[]],"kings":[{"king":"Mud","power":"Leap"},null],"leapUses":0},"fen":"4k3/8/8/8/8/8/8/R3K3 w - - 0 1","move":{"captures":[],"from":0,"to":16,"power":"haste"},"lan":"Ra1-a3!H","plies":1,"removed":{"pieces":1,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":6,"after":5},"evaluations":8},
};

// --- The findings ---------------------------------------------------------------------------------

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';
const HASTE_KING = [{ king: 'Flame', power: 'Haste' }, null] as Rules['kings'];
const mv = (from: number, to: number, extra: Partial<MoveJson> = {}): MoveJson => ({ captures: [], from, to, ...extra });
const line = (id: string, rules: Partial<Rules>, fen: string, moves: MoveJson[], state?: Scenario['state']): { scenario: Scenario; plyIndex: number } =>
  ({ scenario: { id, rules, fen, ...(state ? { state } : {}), moves }, plyIndex: moves.length - 1 });

const GUARD_RESERVE: ScopeTerm = { key: 'guardReserve', off: 'off' };
/**
 * The cause of cards-a-3 in a message: a played bit at index HAND_MAX (8) or above that the key
 * misses, or the search's refusal of a hand above HAND_MAX (search.ts, "a hand holds at most").
 */
const CARD_BIT_CAUSE = 'card bit (?:[89]|[1-9]\\d+) of \\d+ held cards|a hand holds at most';
/** The cause of transcript-leap-hand in a message: setRules refuses the transcript's base rules with the hand and the Leap king. */
const LEAP_HAND_CAUSE = 'has a hand and the king power Leap: card mode plays kings without spendable powers';
const SPDFT: ScopeTerm ={ key: 'secondPlayerDoubleFirstTurn', off: false };

export const FINDINGS: readonly Finding[] = [
  /*
   * B1. Smallest repair (read from the cause in scout/statuses.md B1, not run): make the rule at
   * engine.ts:1237 and :2256 test Black's first turn instead of `pos.ply === 1`, from a field that
   * FEN keeps. The stored case has no haste field: White to move at ply 1 with no follow-up is a state
   * no game reaches; the 2-move `source` line (Haste, then a plain move) is the reachable proof.
   */
  {
    id: 'B1', title: 'secondPlayerDoubleFirstTurn gives White the extra move after a held first turn', class: 'invariant violation',
    where: ['src/rules/engine.ts:1237', 'src/rules/engine.ts:2256'], scout: 'scout/statuses.md B1',
    scope: { lab: true, anyOf: [SPDFT] }, invariant: 'term.hold', alsoInvariants: ['term.chain-bound'], shape: { plyAtMost: 2 },
    source: line('B1', { secondPlayerDoubleFirstTurn: true, kings: HASTE_KING }, START, [mv(1, 18, { power: 'haste' }), mv(18, 35)]),
    shrunk: SHRUNK['B1'], status: 'open',
  },
  /*
   * G1. Smallest repair (read from the cause in scout/statuses.md G1, not run): the same repair as B1 removes the need for ply; or
   * write ply into FEN field 7 when it differs from (fullmove - 1) * 2 + colour (setup.ts:105, :214).
   */
  {
    id: 'G1', title: 'FEN drops Position.ply, so a round trip changes the legal list under secondPlayerDoubleFirstTurn', class: 'invariant violation',
    where: ['src/rules/setup.ts:214', 'src/rules/engine.ts:2256'], scout: 'scout/statuses.md G1',
    scope: { lab: true, anyOf: [SPDFT] }, invariant: 'key.fen-legal', alsoInvariants: [], shape: { plyAtMost: 2 },
    source: line('G1', { secondPlayerDoubleFirstTurn: true }, '4k3/p7/8/8/8/8/q7/7K w - - 0 1', [mv(7, 6), mv(48, 40)]),
    shrunk: SHRUNK['G1'], status: 'open',
  },
  /*
   * B2 (all four carriers). Smallest repair (read from the cause in scout/statuses.md B2 and
   * scout/cards-a.md defect 1, not run): leave
   * guard drops out of the copied window (Haste, Rage, RageB, Rally: genPowerMovesRaw engine.ts:1675,
   * :1817, :1825), as the comments of genGuardDrops and genHasteFollowUp say; or lower `waiting` for
   * every guard drop (engine.ts:1288 and src/ai/search.ts:583 together).
   */
  {
    id: 'B2-haste', title: 'a Haste copy of a reserve guard drop places a guard and keeps it waiting (king power, card, or MirrorB copy)', class: 'invariant violation',
    where: ['src/rules/engine.ts:1288', 'src/rules/engine.ts:1675', 'src/ai/search.ts:583'], scout: 'scout/statuses.md B2; scout/cards-a.md defect 1',
    scope: { lab: true, anyOf: [GUARD_RESERVE] }, invariant: 'cons.guards', alsoInvariants: [], match: { tag: 'haste' }, shape: { tag: 'haste', fields: ['drop'] },
    source: line('B2-haste', { guardReserve: 'rank1', kings: HASTE_KING }, 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w - - 0 1 g1.1', [mv(3, 3, { drop: 9, power: 'haste' })]),
    shrunk: SHRUNK['B2-haste'], status: 'open',
  },
  {
    id: 'B2-rage', title: 'a Rage copy of a reserve guard drop places a guard and keeps it waiting', class: 'invariant violation',
    where: ['src/rules/engine.ts:1288', 'src/rules/engine.ts:1817', 'src/ai/search.ts:583'], scout: 'scout/statuses.md B2; scout/cards-a.md defect 1',
    scope: { lab: true, anyOf: [GUARD_RESERVE] }, invariant: 'cons.guards', alsoInvariants: [], match: { tag: 'rage' }, shape: { tag: 'rage', fields: ['drop'] },
    source: line('B2-rage', { guardReserve: 'rank1', hands: [['Rage'], []] }, '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', [mv(1, 1, { drop: 9, power: 'rage' })]),
    shrunk: SHRUNK['B2-rage'], status: 'open',
  },
  {
    id: 'B2-rageb', title: 'a RageB copy of a reserve guard drop places a guard and keeps it waiting', class: 'invariant violation',
    where: ['src/rules/engine.ts:1288', 'src/rules/engine.ts:1817', 'src/ai/search.ts:583'], scout: 'scout/statuses.md B2; scout/cards-a.md defect 1',
    scope: { lab: true, anyOf: [GUARD_RESERVE] }, invariant: 'cons.guards', alsoInvariants: [], match: { tag: 'rageb' }, shape: { tag: 'rageb', fields: ['drop'] },
    source: line('B2-rageb', { guardReserve: 'rank1', hands: [['RageB'], []] }, '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', [mv(1, 1, { drop: 9, power: 'rageb' })]),
    shrunk: SHRUNK['B2-rageb'], status: 'open',
  },
  {
    id: 'B2-rally', title: 'a Rally copy of a reserve guard drop places a guard and keeps it waiting', class: 'invariant violation',
    where: ['src/rules/engine.ts:1288', 'src/rules/engine.ts:1825', 'src/ai/search.ts:583'], scout: 'scout/statuses.md B2',
    scope: { lab: true, anyOf: [GUARD_RESERVE] }, invariant: 'cons.guards', alsoInvariants: [], match: { tag: 'rally' }, shape: { tag: 'rally', fields: ['drop'] },
    source: line('B2-rally', { guardReserve: 'rank1', hands: [['Rally'], []] }, '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', [mv(1, 1, { drop: 9, power: 'rally' })]),
    shrunk: SHRUNK['B2-rally'], status: 'open',
  },
  /*
   * G2 (drop and castle). Smallest repair (read from the cause in scout/statuses.md G2 and
   * scout/cards-a.md defect 2, not run): append
   * the power suffix in lanOf for a tagged castle and a tagged drop (setup.ts:255-256, DROP_TAG :245),
   * as it does for other copies. The repair of B2 removes the tagged drops; the castle stays.
   */
  {
    id: 'G2-drop', title: 'a power-tagged guard drop prints the same LAN as the plain drop', class: 'notation gap',
    where: ['src/rules/setup.ts:245', 'src/rules/setup.ts:256'], scout: 'scout/statuses.md G2; scout/cards-a.md defect 2',
    scope: { lab: true, anyOf: [GUARD_RESERVE] }, invariant: 'state.lan-unique', alsoInvariants: [], match: { message: 'G@' }, shape: { twin: true },
    source: line('G2-drop', { guardReserve: 'rank1', kings: HASTE_KING }, '4k3/p7/8/8/8/8/8/4K3 b - - 0 1 g1.0', [mv(48, 40)]),
    shrunk: SHRUNK['G2-drop'], status: 'open',
  },
  {
    id: 'G2-castle', title: 'a power-tagged castle prints the same LAN as the plain castle', class: 'notation gap',
    where: ['src/rules/setup.ts:255'], scout: 'scout/statuses.md G2; scout/cards-a.md defect 2',
    scope: { lab: true, anyOf: [{ key: 'classicChess', off: false }] }, invariant: 'state.lan-unique', alsoInvariants: [], match: { message: 'O-O' }, shape: { twin: true },
    source: line('G2-castle', { classicChess: true, kings: HASTE_KING }, '4k3/p7/8/8/8/8/8/4K2R b K - 0 1', [mv(48, 40)]),
    shrunk: SHRUNK['G2-castle'], status: 'open',
  },
  /*
   * cards-a-3. Smallest repair (read from the cause in scout/cards-a.md defect 3, not run): make setRules refuse a hand above
   * HAND_MAX (rules.ts:846, beside the hand and power check at :852). The key keeps 8 bits a side
   * (position-key.ts:168); the search already refuses such a hand by a throw, so the registry checks
   * key.search-legal, key.probe-played, key.probe-all, key.probe-after and search.result fail on it too.
   */
  {
    id: 'cards-a-3', title: 'setRules admits a hand of 9 cards; the 9th played bit is not in positionKey', class: 'invariant violation',
    where: ['src/rules/rules.ts:846', 'src/rules/position-key.ts:168', 'src/rules/engine.ts:337'], scout: 'scout/cards-a.md defect 3',
    scope: { lab: true, anyOf: [{ handOver: 8 }] }, invariant: 'pending.key-card-bits', alsoInvariants: ['key.search-legal', 'key.probe-played', 'key.probe-all', 'key.probe-after', 'search.result'],
    shape: { cause: CARD_BIT_CAUSE },
    source: line('cards-a-3', { hands: [['Freeze', 'Freeze', 'Freeze', 'Freeze', 'Freeze', 'Freeze', 'Freeze', 'Freeze', 'Haste'], []] }, '4k3/8/8/8/8/8/8/R3K3 w - - 0 1 u255.0', [mv(0, 24, { power: 'haste' })]),
    shrunk: SHRUNK['cards-a-3'], status: 'open',
  },
  /*
   * cards-a-4 (March and Leap). Every registry invariant holds: the twin spends a card for the
   * position of a plain move. Smallest repair (read from scout/cards-a.md defect 4, not run), if the owner wants one:
   * skip a March or Leap card move that the always-on reading already gives, as Vault does with
   * `ownReach` (engine.ts:1591-1598); or refuse the card beside the same always-on king power in
   * setRules. Lab only: the Play deal removes the March card when a dealt king holds March
   * (withoutMarch, game-config.ts:99; 0 of 4,000 probed deals), and no product king holds Leap.
   */
  {
    id: 'cards-a-4-march', title: 'a March card beside an always-on March king duplicates a plain pawn double step', class: 'design question',
    where: ['src/rules/engine.ts:1732', 'src/rules/engine.ts:384'], scout: 'scout/cards-a.md defect 4',
    scope: { lab: true, anyOf: [{ card: 'March', power: 'March' }] }, invariant: 'pending.no-twin-move', alsoInvariants: [], shape: { tag: 'march' },
    source: line('cards-a-4-march', { hands: [['March'], []], kings: [{ king: 'Mud', power: 'March' }, null], marchUses: 0 }, '4k3/8/8/8/8/P7/8/4K3 w - - 0 1', [mv(16, 32, { power: 'march' })]),
    shrunk: SHRUNK['cards-a-4-march'], status: 'open',
  },
  {
    id: 'cards-a-4-leap', title: 'a Leap card beside an always-on Leap king duplicates a plain leap', class: 'design question',
    where: ['src/rules/engine.ts:1744', 'src/rules/engine.ts:385'], scout: 'scout/cards-a.md defect 4',
    scope: { lab: true, anyOf: [{ card: 'Leap', power: 'Leap' }] }, invariant: 'pending.no-twin-move', alsoInvariants: [], shape: { tag: 'leap' },
    source: line('cards-a-4-leap', { hands: [['Leap'], []], kings: [{ king: 'Mud', power: 'Leap' }, null], leapUses: 0 }, '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', [mv(0, 16, { power: 'leap' })]),
    shrunk: SHRUNK['cards-a-4-leap'], status: 'open',
  },
  /*
   * cards-a-5 (Sacrifice and Salvation). Every registry invariant holds. onePerArmy is a start-army
   * rule (registry.ts:43); Morph refuses a second Beast (engine.ts:1946). Smallest repair (not run), if the
   * owner wants one: the same `beast` test in the Sacrifice and Salvation generators
   * (engine.ts:1701-1731). Product scope: both cards are in FAIR_BAND and RELEASED_DEAL.
   */
  {
    id: 'cards-a-5-sacrifice', title: 'Sacrifice returns a second Beast while one stands', class: 'design question',
    where: ['src/rules/engine.ts:1701', 'src/rules/engine.ts:1946'], scout: 'scout/cards-a.md defect 5',
    scope: { lab: false, anyOf: [{ card: 'Sacrifice' }] }, invariant: 'pending.one-per-army', alsoInvariants: [], shape: { tag: 'sacrifice', fields: ['promo'] },
    source: line('cards-a-5-sacrifice', { hands: [['Sacrifice'], []] }, '4k3/8/8/8/8/8/P7/3SK3 w - - 0 1 lS', [mv(8, 8, { power: 'sacrifice', promo: 11 })]),
    shrunk: SHRUNK['cards-a-5-sacrifice'], status: 'open',
  },
  {
    id: 'cards-a-5-salvation', title: 'Salvation returns a second Beast while one stands', class: 'design question',
    where: ['src/rules/engine.ts:1721', 'src/rules/engine.ts:1946'], scout: 'scout/cards-a.md defect 5',
    scope: { lab: false, anyOf: [{ card: 'Salvation' }] }, invariant: 'pending.one-per-army', alsoInvariants: [], shape: { tag: 'salvation', fields: ['drop'] },
    source: line('cards-a-5-salvation', { hands: [['Salvation'], []] }, '4k3/8/8/8/8/8/8/3SK3 w - - 0 1 lS', [mv(0, 0, { drop: 11, power: 'salvation' })]),
    shrunk: SHRUNK['cards-a-5-salvation'], status: 'open',
  },
  /*
   * burn-guard-capital. Smallest repair (read from the finding in scout/cards-b.md Burn, not run): call guardMayLand on the landing
   * square in the Burn branch (engine.ts:1879-1902), as the guard's own moves do (engine.ts:898).
   * The registry check that catches it is the guard landing test of gateReason (oracles.ts, cons.rule-gate).
   */
  {
    id: 'burn-guard-capital', title: 'a Burn by a guard lands on the capital under guardCaptures any and guardNoCapital', class: 'invariant violation',
    where: ['src/rules/engine.ts:1879', 'src/rules/engine.ts:898'], scout: 'scout/cards-b.md Burn',
    scope: { lab: true, anyOf: [{ key: 'guardNoCapital', off: false }, { key: 'guardNoSecondRank', off: false }] }, invariant: 'cons.rule-gate', alsoInvariants: ['cons.rule-gate-all'],
    match: { tag: 'burn', message: 'a guard lands' }, shape: { tag: 'burn' },
    source: line('burn-guard-capital', { hands: [['Burn'], []], guardCaptures: 'any', guardNoCapital: true }, '4k3/8/8/8/3n4/8/1G6/4K3 w - - 0 1', [mv(9, 27, { captures: [27], power: 'burn' })]),
    shrunk: SHRUNK['burn-guard-capital'], status: 'open',
  },
  /*
   * transcript-leap-hand. Found by the game.transcript check of the repair round (the transcript family of
   * the formal fuzzer), on the stored pair witnesses card:*|power:Leap. setRules admits a hand beside an
   * always-on Leap (leapUses 0, rules.ts:852), but the transcript's setOf builds its base rules from the
   * mode, the kings and the hands only (transcript.ts:156), so the base keeps leapUses 3 and setRules
   * throws: encodeReplayCode and formatTranscript cannot write the game. Smallest repair (read from the
   * cause, not run): build the base GameRules of setOf with the use counts of the rules (leapUses,
   * marchUses) beside the kings and the hands. Lab only: the product keeps leapUses 3.
   */
  {
    id: 'transcript-leap-hand', title: 'the transcript cannot write a game with a hand beside an always-on Leap king (leapUses 0)', class: 'invariant violation',
    where: ['src/rules/transcript.ts:156', 'src/rules/rules.ts:852'], scout: 'repair round, game.transcript',
    scope: { lab: true, anyOf: [{ key: 'leapUses', off: 3 }] }, invariant: 'game.transcript', alsoInvariants: [],
    shape: { cause: LEAP_HAND_CAUSE },
    source: line('transcript-leap-hand', { hands: [['Haste'], []], kings: [{ king: 'Mud', power: 'Leap' }, null], leapUses: 0 }, '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', [mv(0, 16, { power: 'haste' })]),
    shrunk: SHRUNK['transcript-leap-hand'], status: 'open',
  },
];

// --- Matching -------------------------------------------------------------------------------------

function termOn(t: ScopeTerm, rules: Partial<Rules>): boolean {
  if ('key' in t) return rules[t.key] !== undefined && canon(rules[t.key]) !== canon(t.off);
  if ('card' in t) return (rules.hands ?? []).some(h => h.includes(t.card)) && (!t.power || (rules.kings ?? []).some(k => k?.power === t.power));
  return (rules.hands ?? []).some(h => h.length > t.handOver);
}

/** The finding's rule scope is on in this patch. */
export const inScope = (f: Pick<Finding, 'scope'>, rules: Partial<Rules>): boolean => f.scope.anyOf.some(t => termOn(t, rules));

/** The two power tags of a state.lan-unique message ("LAN x twice (tags a, b)"), or null. */
function twinTags(message: string): [string, string] | null {
  const m = / \(tags (\S+), (\S+)\)$/.exec(message);
  return m ? [m[1], m[2]] : null;
}

/**
 * The failing ply has the finding's shape: its move tag, its move fields and its ply bound, and for a
 * law of the position after the move, the twin tags and the cause in the message. A shape with no
 * term matches nothing.
 */
export function shapeHolds(f: Pick<Finding, 'shape'>, oneMove: Violation['oneMove'], message = ''): boolean {
  const s = f.shape;
  if (!s || (s.tag === undefined && !s.fields?.length && s.plyAtMost === undefined && !s.twin && s.cause === undefined)) return false;
  const m = oneMove.move as Record<string, unknown>;
  if (s.tag !== undefined && (m.power ?? null) !== s.tag) return false;
  if (s.fields && !s.fields.every(k => m[k] !== undefined && m[k] !== false)) return false;
  if (s.twin) {
    const t = twinTags(message);
    if (!t || (t[0] === 'none') === (t[1] === 'none')) return false;
  }
  if (s.cause !== undefined && !new RegExp(s.cause).test(message)) return false;
  return s.plyAtMost === undefined || plyOf(oneMove) <= s.plyAtMost;
}

/** The ply of a one-move case: the stored ply, else the FEN's (the engine's `fromFen` gives the same). */
function plyOf(oneMove: Violation['oneMove']): number {
  if (oneMove.state.ply !== undefined) return oneMove.state.ply;
  const [, side, , , , full] = oneMove.fen.split(' ');
  const n = Number(full);
  return Number.isInteger(n) && n >= 1 ? (n - 1) * 2 + (side === 'b' ? 1 : 0) : Infinity;
}

// --- The clean engine of the known test -----------------------------------------------------------

let cleanEngine: Api | null = null;

/**
 * Register the clean engine of this thread (a bundle of the repository without a mutation), or
 * null to clear it. With one registered, `isKnown` calls a violation KNOWN only when the clean engine
 * gives the same violation on the same case. cli.ts, faults.ts and the tests register it. A thread
 * with none (a pair search worker) matches by the finding shape alone.
 */
export function useCleanEngine(api: Api | null): void { cleanEngine = api; }

/** The registered clean engine, or null. */
export const registeredCleanEngine = (): Api | null => cleanEngine;

/** The class of a message: its digits replaced, so two squares or two counts of one defect agree. */
export const messageClass = (message: string): string => message.replace(/\d+/g, '#');

/**
 * Does the clean engine give the same violation (same check, same message class) on the case of `v`?
 * First the 1-move case; when the check needs the line (a chain bound, a repetition), the scenario
 * line with its run context.
 */
export function cleanGivesSame(clean: Api, v: Pick<Violation, 'invariant' | 'message' | 'scenario' | 'plyIndex' | 'oneMove'>): boolean {
  const check = resolveCheck(v.invariant, PENDING_CHECKS);
  const want = messageClass(v.message);
  const same = (o: Outcome) => o.kind === 'fails' && messageClass(o.message) === want;
  const one = replayOutcome(clean, { invariant: v.invariant, rules: v.scenario.rules, fen: v.oneMove.fen, state: v.oneMove.state, move: v.oneMove.move }, PENDING_CHECKS);
  if (same(one)) return true;
  if (one.kind === 'fails' || v.plyIndex < 0 || v.plyIndex >= v.scenario.moves.length) return false;
  return same(lineOutcome(clean, check, v.scenario, v.plyIndex));
}

/**
 * The id of the known finding that a violation matches (SPEC 10 decision 7, 12 note 7): the same check
 * id, the finding's rule key on in the patch, the shape of the failing ply, and the tag or message when
 * the finding has one. With a clean engine (the argument, else the registered one), the clean engine
 * must also give the same violation on the same case. Else null: the violation is FAIL.
 */
export function isKnown(v: Pick<Violation, 'invariant' | 'message' | 'scenario' | 'oneMove'> & { plyIndex?: number }, clean: Api | null = cleanEngine): string | null {
  for (const f of FINDINGS) {
    if (f.invariant !== v.invariant && !f.alsoInvariants.includes(v.invariant)) continue;
    if (!inScope(f, v.scenario.rules)) continue;
    if (!shapeHolds(f, v.oneMove, v.message)) continue;
    if (f.match?.tag !== undefined && v.oneMove.move.power !== f.match.tag) continue;
    if (f.match?.message !== undefined && !v.message.includes(f.match.message)) continue;
    if (clean && !cleanGivesSame(clean, { ...v, plyIndex: v.plyIndex ?? v.scenario.moves.length - 1 })) return null;
    return f.id;
  }
  return null;
}

/** The emit options of a finding's known-finding test. */
export const emitName = (f: Pick<Finding, 'id'>): string => `known-${f.id}`;

// --- Regeneration ---------------------------------------------------------------------------------

/**
 * The SHRUNK table as TypeScript text, from the scout constructors on `api` (the clean engine).
 * After an engine change: paste it over the table above, then call writeFindingTests.
 */
export function shrunkTableText(api: Api): string {
  const rows = FINDINGS.map(f => {
    const r = shrinkToOneMove(api, { ...f.source, invariant: f.invariant }, { extraChecks: PENDING_CHECKS });
    if (r.kind !== 'one-move') throw new Error(`${f.id} does not shrink to one move: ${r.reason}`);
    return `  ${JSON.stringify(f.id)}: ${JSON.stringify(r)},`;
  });
  return ['const SHRUNK: Record<string, ShrunkCase> = {', ...rows, '};'].join('\n');
}

/** Write the known-finding test of every finding into `folder` (regressions/). Returns the paths. */
export const writeFindingTests = (folder: string): string[] =>
  FINDINGS.map(f => writeRegressionTest(folder, f.shrunk, { name: emitName(f), engine: 'known-finding', finding: f }));
