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
 * - key-card-bits is a general law, but only a hand above HAND_MAX (8) breaks it, and setRules now
 *   refuses such a hand (repaired finding cards-a-3, regressions/fixed-cards-a-3.test.ts). It stays
 *   pending; no finding uses it.
 * - no-twin-move is a design question for the owner, not an invariant: it stays pending.
 * - A one-per-army count law is not a law of the game: the owner's rule (docs/RULES.md, section 6
 *   decision 25, 2026-10-09 "allow it", kept 2026-12-07) lets Sacrifice or Salvation return a second Beast.
 *   The one-Beast rule covers the starting army and Morph only (regressions/settled-second-beast.test.ts).
 * - The guard landing law joined the registry, a displaced guard too: cons.rule-gate reads it in gateReason (oracles.ts).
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
];

// --- The shrunk cases (data) ----------------------------------------------------------------------

/** The stored 1-move case of each finding, by id. findings.test.ts proves that shrinkToOneMove still gives each one. */
const SHRUNK: Record<string, ShrunkCase> = {
  "G2-castle": {"kind":"one-move","invariant":"state.lan-unique","message":"LAN O-O twice (tags none, haste)","rules":{"classicChess":true,"kings":[{"king":"Flame","power":"Haste"},null]},"fen":"4k3/p7/8/8/8/8/8/4K2R b K - 0 1","move":{"captures":[],"from":48,"to":40},"lan":"a7-a6","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":5,"after":5},"evaluations":4},
  "cards-a-4-leap": {"kind":"one-move","invariant":"pending.no-twin-move","message":"Ra1-a3!L gives the position of the plain move Ra1-a3; only the spent bits differ","rules":{"hands":[["Leap"],[]],"kings":[{"king":"Mud","power":"Leap"},null],"leapUses":0},"fen":"4k3/8/8/8/8/8/P7/R3K3 w - - 0 1","move":{"captures":[],"from":0,"to":16,"power":"leap"},"lan":"Ra1-a3!L","plies":1,"removed":{"pieces":0,"cards":0,"ruleKeys":0,"statusFields":0},"size":{"before":6,"after":6},"evaluations":5},
};

// --- The findings ---------------------------------------------------------------------------------

const HASTE_KING = [{ king: 'Flame', power: 'Haste' }, null] as Rules['kings'];
const mv = (from: number, to: number, extra: Partial<MoveJson> = {}): MoveJson => ({ captures: [], from, to, ...extra });
const line = (id: string, rules: Partial<Rules>, fen: string, moves: MoveJson[], state?: Scenario['state']): { scenario: Scenario; plyIndex: number } =>
  ({ scenario: { id, rules, fen, ...(state ? { state } : {}), moves }, plyIndex: moves.length - 1 });

/*
 * B1, G1 and G1-held are repaired (secondPlayerDoubleFirstTurn): the rule reads Black to move at full move 1 with no
 * `Position.doubled`, not `pos.ply === 1`, and FEN token `s` carries `doubled` (regressions/fixed-B1.test.ts,
 * fixed-G1.test.ts, fixed-G1-held.test.ts).
 */
export const FINDINGS: readonly Finding[] = [
  /*
   * G2-castle. Smallest repair (read from the cause in scout/statuses.md G2 and
   * scout/cards-a.md defect 2, not run): append
   * the power suffix in lanOf for a tagged castle (setup.ts:255), as it does for other copies.
   * G2-drop is repaired with B2: no power move copies a guard drop (regressions/fixed-G2-drop.test.ts).
   */
  {
    id: 'G2-castle', title: 'a power-tagged castle prints the same LAN as the plain castle', class: 'notation gap',
    where: ['src/rules/setup.ts:255'], scout: 'scout/statuses.md G2; scout/cards-a.md defect 2',
    scope: { lab: true, anyOf: [{ key: 'classicChess', off: false }] }, invariant: 'state.lan-unique', alsoInvariants: [], match: { message: 'O-O' }, shape: { twin: true },
    source: line('G2-castle', { classicChess: true, kings: HASTE_KING }, '4k3/p7/8/8/8/8/8/4K2R b K - 0 1', [mv(48, 40)]),
    shrunk: SHRUNK['G2-castle'], status: 'open',
  },
  /*
   * cards-a-4-leap. Every registry invariant holds: the twin spends a card for the position of a plain
   * move. Smallest repair (read from scout/cards-a.md defect 4, not run), if the owner wants one: skip a
   * Leap card move that the always-on reading already gives, as Vault does with `ownReach`
   * (engine.ts:1591-1598); or refuse the card beside the always-on Leap king in setRules. The case is lab
   * only: no product king holds Leap. The March case is repaired: the engine offers no March card move
   * beside an always-on March king (regressions/fixed-cards-a-4-march.test.ts).
   */
  {
    id: 'cards-a-4-leap', title: 'a Leap card beside an always-on Leap king duplicates a plain leap', class: 'design question',
    where: ['src/rules/engine.ts:1744', 'src/rules/engine.ts:385'], scout: 'scout/cards-a.md defect 4',
    scope: { lab: true, anyOf: [{ card: 'Leap', power: 'Leap' }] }, invariant: 'pending.no-twin-move', alsoInvariants: [], shape: { tag: 'leap' },
    source: line('cards-a-4-leap', { hands: [['Leap'], []], kings: [{ king: 'Mud', power: 'Leap' }, null], leapUses: 0 }, '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', [mv(0, 16, { power: 'leap' })]),
    shrunk: SHRUNK['cards-a-4-leap'], status: 'open',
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
