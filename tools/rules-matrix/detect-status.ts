/**
 * The status detectors (SPEC 3.1 `S`, a matrix axis only): one `Detector` for each status id of
 * runs/tools/rules-matrix-and-fuzzer/scout/statuses.md part 1 (1.1 position fields, 1.2 the piece
 * status, 1.3 the derived statuses).
 *
 * `direct` is true when the ply sets or reads the status as the map's "set by" and "read by" columns
 * say. Four statuses are written by every `makeMove` (`sideToMove`, `halfmoveClock`, `plyCount`,
 * `moveNumber`: engine.ts:1233, :1238), so their detector is true on every ply (`CONSTANT`). They are
 * bookkeeping (SPEC 9 note 4): each of their detectors has `bookkeeping: true`.
 * `off` clears the field and keeps the rules. It returns null for a derived status (no field) and for
 * `sideToMove` (a turn has no neutral value). The cleared value of each field is in `STATUS_OFF`.
 */
import type { Mark } from '../../src/rules/engine';
import type { Rules } from '../../src/rules/rules';
import { doubleFirstOracle } from './oracles';
import type { Api, Color, Detector, Ply, Position, SideContext } from './types';

/** Every status id of the map, in map order. */
export const STATUS_IDS = [
  'sideToMove', 'halfmoveClock', 'plyCount', 'moveNumber', 'usedPowers', 'frozen', 'warded', 'firewalled', 'markLeft', 'rescueWindow',
  'freeMark', 'hasted', 'raging', 'rageMust', 'rallying', 'lastCard', 'drawnCard', 'lostReserve', 'waitingGuard', 'castleRight', 'enPassant',
  'spent', 'inCheck', 'markKind', 'holdsTurn',
] as const;
export type StatusId = (typeof STATUS_IDS)[number];

/** The statuses that the map lists as derived (1.3): no field, so no off switch. */
export const DERIVED: readonly StatusId[] = ['inCheck', 'markKind', 'holdsTurn'];
/** The statuses that every ply writes: their detector is always true. */
export const CONSTANT: readonly StatusId[] = ['sideToMove', 'halfmoveClock', 'plyCount', 'moveNumber'];
/**
 * The bookkeeping statuses (SPEC 9 note 4): the four that every move writes. Their detectors stay, and
 * each carries `bookkeeping: true`, so the matrix lists them apart from the 21 statuses with a real detector.
 */
export const BOOKKEEPING: readonly StatusId[] = CONSTANT;

/** What `off` writes for each status (documentation data for the report). */
export const STATUS_OFF: Readonly<Record<StatusId, string>> = Object.freeze({
  sideToMove: 'null: a turn has no neutral value',
  halfmoveClock: 'halfmove 0',
  plyCount: 'ply as fromFen rebuilds it: (move - 1) * 2 + turn',
  moveNumber: 'move absent (the engine reads floor(ply / 2) + 1)',
  usedPowers: 'used absent',
  frozen: 'every mark that binds as a Freeze goes',
  warded: 'every Ice Wall mark goes',
  firewalled: 'every Firewall mark goes',
  markLeft: 'left absent on every mark (1 turn); a left-0 mark binds again',
  rescueWindow: 'every left-0 mark goes',
  freeMark: 'free absent',
  hasted: 'haste and rage absent (rage needs haste)',
  raging: 'rage absent: a plain Haste follow-up stays',
  rageMust: 'rage absent: a plain Haste follow-up stays',
  rallying: 'rage absent: a plain Haste follow-up stays',
  lastCard: 'last absent',
  drawnCard: 'drawn absent and the played bits of the drawn cards cleared; a handless side keeps its king power uses',
  lostReserve: 'lost absent',
  waitingGuard: 'waiting absent',
  castleRight: 'castle absent',
  enPassant: 'ep absent',
  spent: 'the SPENT bit cleared on every piece',
  inCheck: 'null: derived', markKind: 'null: derived', holdsTurn: 'null: derived',
});

const WHITE = 0 as Color, BLACK = 1 as Color;

/** The kind of the mark in slot `by` as it binds the other side: the engine's `markKind` (live rules). */
const kindOf = (api: Api, by: Color, k: Mark | undefined): 'frozen' | 'warded' | '' => (k ? api.markKind((by ^ 1) as Color, by, k.ward) : '');
const isFirewall = (api: Api, by: Color, k: Mark | undefined): boolean => !!k && !!k.all && kindOf(api, by, k) === 'warded';

/**
 * A mark of kind `kind` is set on this ply (a mark tag of that kind, a Rescue of such a mark) or read:
 * it binds the side to move (filterMarks), or the side's own live Freeze holds a Curse off (filterHeld).
 */
function markActive(api: Api, p: Ply, test: (by: Color, k: Mark | undefined) => boolean): boolean {
  const c = p.before.turn;
  for (const by of [WHITE, BLACK]) {
    const before = p.before.marks?.[by], after = p.after.marks?.[by];
    // Set: the slot of the mover after a mark or Rescue move.
    if (by === c && p.move.power && api.isMarkTag(p.move.power) && test(by, after)) return true;
    // Read: a live mark of the other side binds the mover; a live own Freeze in card mode (filterHeld).
    if (before && before.left !== 0 && test(by, before) && (by !== c || (api.handOf(c).length > 0 && kindOf(api, by, before) === 'frozen'))) return true;
  }
  return false;
}

function clearMarks(pos: Position, drop: (by: Color, k: Mark) => boolean, edit?: (k: Mark) => Mark): Position {
  if (!pos.marks) return pos;
  const marks = pos.marks.map((k, by) => (!k || drop(by as Color, k) ? undefined : edit ? edit(k) : k)) as [Mark | undefined, Mark | undefined];
  const next: Position = { ...pos };
  if (marks[0] || marks[1]) next.marks = marks; else delete next.marks;
  return next;
}

const without = (pos: Position, ...keys: (keyof Position)[]): Position => {
  const next: Position = { ...pos };
  for (const k of keys) delete next[k];
  return next;
};

const pair = (x: readonly [number, number] | undefined): [number, number] => [x?.[0] ?? 0, x?.[1] ?? 0];
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

interface Spec {
  direct(api: Api, p: Ply): boolean;
  off: ((api: Api, rules: Partial<Rules>, pos: Position) => Position) | null;
}

function holdSpec(rage: 1 | 2 | 3): Spec {
  return {
    direct: (_api, p) => p.after.rage === rage || p.before.rage === rage,
    off: (_api, _r, pos) => (pos.rage === rage ? without(pos, 'rage') : pos),
  };
}

const SPECS: Record<StatusId, Spec> = {
  sideToMove: { direct: () => true, off: null },
  halfmoveClock: { direct: () => true, off: (_a, _r, pos) => ({ ...pos, halfmove: 0 }) },
  plyCount: { direct: () => true, off: (api, _r, pos) => ({ ...pos, ply: (api.moveNumber(pos) - 1) * 2 + pos.turn }) },
  moveNumber: { direct: () => true, off: (_a, _r, pos) => without(pos, 'move') },
  usedPowers: {
    // Set by a power move (spend); read by canSpend for the side to move when it has spent any.
    direct: (_api, p) => p.move.power !== undefined || pair(p.before.used)[p.before.turn] > 0,
    off: (_a, _r, pos) => without(pos, 'used'),
  },
  frozen: {
    direct: (api, p) => markActive(api, p, (by, k) => kindOf(api, by, k) === 'frozen'),
    off: (api, _r, pos) => clearMarks(pos, (by, k) => kindOf(api, by, k) === 'frozen'),
  },
  warded: {
    direct: (api, p) => markActive(api, p, (by, k) => kindOf(api, by, k) === 'warded' && !k?.all),
    off: (api, _r, pos) => clearMarks(pos, (by, k) => kindOf(api, by, k) === 'warded' && !k.all),
  },
  firewalled: {
    direct: (api, p) => markActive(api, p, (by, k) => isFirewall(api, by, k)),
    off: (api, _r, pos) => clearMarks(pos, (by, k) => isFirewall(api, by, k)),
  },
  markLeft: {
    // Set: a mark whose left count changes or is written (markTurns 2, a lapse to 0, a Rescue); read: a mark with a left count.
    direct: (_api, p) => [0, 1].some(by => p.before.marks?.[by]?.left !== undefined || p.after.marks?.[by]?.left !== undefined),
    off: (_a, _r, pos) => clearMarks(pos, () => false, k => { const { left: _, ...rest } = k; return rest; }),
  },
  rescueWindow: {
    direct: (_api, p) => [0, 1].some(by => p.before.marks?.[by]?.left === 0 || p.after.marks?.[by]?.left === 0),
    off: (_a, _r, pos) => clearMarks(pos, (_by, k) => k.left === 0),
  },
  freeMark: { direct: (_api, p) => !!p.after.free || !!p.before.free, off: (_a, _r, pos) => without(pos, 'free') },
  hasted: {
    direct: (_api, p) => (p.after.haste !== undefined && p.after.rage === undefined) || (p.before.haste !== undefined && p.before.rage === undefined),
    off: (_a, _r, pos) => without(pos, 'haste', 'rage'),
  },
  raging: holdSpec(1),
  rageMust: holdSpec(2),
  rallying: holdSpec(3),
  lastCard: {
    // Set when the mover's card is recorded; read by a Mirror the mover may still play.
    direct: (api, p) => !same(p.before.last, p.after.last)
      || (p.before.last?.[p.before.turn ^ 1] !== undefined && api.handOf(p.before.turn).includes('Mirror')),
    off: (_a, _r, pos) => without(pos, 'last'),
  },
  drawnCard: {
    direct: (_api, p) => !same(p.before.drawn, p.after.drawn) || pair(p.before.drawn)[p.before.turn] > 0,
    off: (api, rules, pos) => {
      const hands = rules.hands ?? api.DEFAULT_RULES.hands;
      const next = without(pos, 'drawn');
      // Only a side with a hand has card bits; a handless side's entry counts king power uses and stays.
      const used = pair(pos.used).map((u, c) => (hands[c].length ? u & ((1 << hands[c].length) - 1) : u)) as [number, number];
      if (used[0] || used[1]) next.used = used; else delete next.used;
      return next;
    },
  },
  lostReserve: {
    // Set when the reserve changes; read by the Sacrifice and Salvation generators of a side that draws on it.
    direct: (api, p) => !same(p.before.lost, p.after.lost)
      || (!!p.before.lost && api.drawsOnLost(p.before.turn) && p.before.lost.slice(p.before.turn * 16, p.before.turn * 16 + 16).some(n => n > 0)),
    off: (_a, _r, pos) => without(pos, 'lost'),
  },
  waitingGuard: {
    direct: (_api, p) => !same(p.before.waiting, p.after.waiting) || pair(p.before.waiting)[p.before.turn] > 0,
    off: (_a, _r, pos) => without(pos, 'waiting'),
  },
  castleRight: {
    // Set: rights change or a castle; read: genClassic under classicChess while the mover holds a right.
    direct: (api, p) => (p.before.castle ?? 0) !== (p.after.castle ?? 0) || !!p.move.castle
      || (api.RULES.classicChess && ((p.before.castle ?? 0) & (p.before.turn === WHITE ? 3 : 12)) !== 0),
    off: (_a, _r, pos) => without(pos, 'castle'),
  },
  enPassant: { direct: (_api, p) => p.before.ep !== undefined || p.after.ep !== undefined, off: (_a, _r, pos) => without(pos, 'ep') },
  spent: {
    // Set: a SPENT bit appears or goes; read: canCapture reads the bit of a spent piece of the mover.
    direct: (api, p) => {
      let a = 0, b = 0, own = false;
      for (let s = 0; s < 64; s++) {
        if (p.before.board[s] & api.SPENT) { a++; if (api.colorOf(p.before.board[s]) === p.before.turn) own = true; }
        if (p.after.board[s] & api.SPENT) b++;
      }
      return own || a !== b || p.before.board.some((x, s) => (x & api.SPENT) !== (p.after.board[s] & api.SPENT) && p.after.board[s] !== 0);
    },
    off: (api, _r, pos) => ({ ...pos, board: pos.board.map(x => x & ~api.SPENT) }),
  },
  inCheck: { direct: (api, p) => api.inCheck(p.before, p.before.turn) || api.inCheck(p.after, p.after.turn), off: null },
  markKind: {
    // Read by filterMarks: a live mark of the other side binds the mover.
    direct: (api, p) => { const by = (p.before.turn ^ 1) as Color, k = p.before.marks?.[by]; return !!k && k.left !== 0 && kindOf(api, by, k) !== ''; },
    off: null,
  },
  holdsTurn: { direct: (api, p) => api.holdsTurn(p.move) || doubleFirstOracle(api, p.before), off: null },
};

/** One detector per status id. */
export function statusDetectors(): Detector[] {
  return STATUS_IDS.map(id => {
    const spec = SPECS[id];
    const d: Detector = { item: { factor: 'status', id }, direct: (api: Api, p: Ply, _ctx: SideContext) => spec.direct(api, p) };
    const off = spec.off;
    d.off = off ? (api, rules, pos) => ({ rules, pos: off(api, rules, pos) }) : () => null;
    if (BOOKKEEPING.includes(id)) d.bookkeeping = true;
    return d;
  });
}
