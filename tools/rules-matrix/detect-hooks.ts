/**
 * The `direct` detectors of the 18 piece hooks (SPEC 3.3, scout/hooks.md sections 1-18).
 *
 * A hook has no off switch, so a detector has no `off()`. `direct` reads the move shape and its
 * effect on (before, move, after); `hookMove` is the same predicate on (pos, move), with the after
 * position made by `makeMove` where the predicate needs it.
 *
 * Carriers (SPEC 10 decision 3). Haste, Rage, RageB and Rally copy an ordinary move with a tag, and
 * Control and Mimic lend the moves of another own type. A hook move inside such a move still fires.
 * A lent move fires the lender's hook only when the lender stands where the card reads it (Control:
 * an own neighbour; Mimic: any own piece) and the lender's own generation from the mover's square
 * gives the same landing and captures. Every other tag is a look-alike and never fires a move
 * hook: SkyLift, MorphS and FirewallB set `swap`; Sacrifice, Morph and MorphP set `promo`;
 * Salvation and Spawn set `drop`; Strike, Flight, Vault, Burn and the Death Touch shot share shapes.
 * Two hooks read a field that only their own rule sets, so they accept any tag (see `selfRemove`
 * and `promotes`).
 *
 * Restriction hooks (royal, noKingCapture, immune, noCapture, onePerArmy) have no move of their
 * own. Each detector states the data that proves the restriction acted on this ply. Some of them
 * turn one rule off inside `withRules` and restore it before they return; the bundle runs one
 * thread, so no other code sees the change.
 *
 * Set-up-only: nextToKing never acts in play (`direct` is always false), and the draw part of
 * onePerArmy acts in set-up only. `setupHookHolds` checks both on a drawn back rank.
 */
import type { PieceHook } from '../../src/rules/registry';
import type { Rules } from '../../src/rules/rules';
import type { Api, Color, Detector, Move, Ply, Position } from './types';

/** The tags that copy an ordinary move (scout/hooks.md section 0). */
export const COPY_TAGS: readonly string[] = ['haste', 'rage', 'rageb', 'rally'];
/** The tags that lend the moves of another own type (Control, Mimic). */
export const LEND_TAGS: readonly string[] = ['control', 'mimic'];

/** The hooks that never act in play: their pairs are excluded (the exclusions builder owns that). */
export const SETUP_ONLY_HOOKS: readonly PieceHook[] = ['nextToKing'];

const isCopy = (m: Move): boolean => m.power === undefined || COPY_TAGS.includes(m.power);
const isLend = (m: Move): boolean => m.power !== undefined && LEND_TAGS.includes(m.power);
const isCarrier = (m: Move): boolean => !m.pass && !m.drop && (isCopy(m) || isLend(m));

const chebyshev = (api: Api, a: number, b: number): number => Math.max(Math.abs(api.file(a) - api.file(b)), Math.abs(api.rank(a) - api.rank(b)));

/** The squares strictly between `a` and `b` on one rank, file or diagonal; null when they share no line. */
export function between(api: Api, a: number, b: number, rookOnly = false): number[] | null {
  const df = api.file(b) - api.file(a), dr = api.rank(b) - api.rank(a);
  if (a === b || (df !== 0 && dr !== 0 && (rookOnly || Math.abs(df) !== Math.abs(dr)))) return null;
  const sf = Math.sign(df), sr = Math.sign(dr), out: number[] = [];
  for (let f = api.file(a) + sf, r = api.rank(a) + sr; f !== api.file(b) || r !== api.rank(b); f += sf, r += sr) out.push(api.sq(f, r));
  return out;
}

/** Run `fn` with the rule values of `over` in force, then restore the old values. */
export function withRules<X>(api: Api, over: Partial<Rules>, fn: () => X): X {
  const rules = api.RULES as unknown as Record<string, unknown>;
  const old: Record<string, unknown> = {};
  for (const k of Object.keys(over)) old[k] = rules[k];
  Object.assign(rules, over);
  try { return fn(); } finally { Object.assign(rules, old); }
}

const neighbours = (api: Api, s: number): number[] => {
  const out: number[] = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    const f = api.file(s) + df, r = api.rank(s) + dr;
    if ((df || dr) && f >= 0 && f < 8 && r >= 0 && r < 8) out.push(api.sq(f, r));
  }
  return out;
};

/** Does type `t` lend move `m` to the piece on `m.from` (Control or Mimic)? Reads the lender's own generation from that square. */
function lentBy(api: Api, board: Uint8Array, m: Move, t: number): boolean {
  const p = board[m.from], c = api.colorOf(p);
  if (api.typeOf(p) === t || m.swap || m.shove) return false;
  const lender = (s: number) => s !== m.from && board[s] !== 0 && api.colorOf(board[s]) === c && api.typeOf(board[s]) === t;
  if (m.power === 'control' ? !neighbours(api, m.from).some(lender) : !board.some((_, s) => lender(s))) return false;
  if (m.power === 'mimic' && m.captures.length) return false;
  const virtual = Uint8Array.from(board);
  virtual[m.from] = api.piece(t as never, c);
  const out: Move[] = [];
  api.genPiece(virtual, m.from, 'all', out);
  const caps = m.captures.join(',');
  return out.some(x => x.to === m.to && x.captures.join(',') === caps && !x.swap && !x.shove);
}

/** Is `m` a move of piece type `t`: its own move, a copy of one, or one that `t` lends? */
export function actsAs(api: Api, board: Uint8Array, m: Move, t: number): boolean {
  if (!isCarrier(m) || !board[m.from]) return false;
  if (isLend(m)) return lentBy(api, board, m, t);
  return api.typeOf(board[m.from]) === t;
}

const moverColour = (api: Api, pos: Position, m: Move): Color => (pos.board[m.from] ? api.colorOf(pos.board[m.from]) : pos.turn);
const lastRank = (c: Color): number => (c === 0 ? 7 : 0);
const startRank = (c: Color): number => (c === 0 ? 1 : 6);

/** Each capture square is empty after the move, except `keep` (the landing square of a chain or a lob that lands). */
const capturesCleared = (after: Position, m: Move, keep = -1): boolean => m.captures.every(s => s === keep || after.board[s] === 0);

const has = (api: Api, board: Uint8Array, t: number, c?: Color): boolean =>
  board.some(p => p !== 0 && api.typeOf(p) === t && (c === undefined || api.colorOf(p) === c));

/** A shape predicate on (pos, move, after). `after` is made by `makeMove` when the caller has none. */
type Shape = (api: Api, pos: Position, m: Move, after: Position) => boolean;

function detector(id: PieceHook, shape: Shape, needsAfter = true): Detector {
  return {
    item: { factor: 'hook', id },
    direct: (api, ply: Ply) => shape(api, ply.before, ply.move, ply.after),
    hookMove: (api, pos, move) => shape(api, pos, move, needsAfter ? api.makeMove(pos, move) : pos),
  };
}

/**
 * The detectors, one per hook, in `HOOKS` order. Each comment names the data that proves the hook
 * acted, with the engine lines of scout/hooks.md.
 */
export const HOOK_DETECTORS: Readonly<Record<PieceHook, Detector>> = Object.freeze({
  /**
   * royal (section 1), narrowed by SPEC 9 note 3: check legality acts on the ply. One of four data
   * facts holds: the mover is in check before the move; the move gives check (the other king is
   * attacked after it); king safety rejects at least one pseudo move (`legalMoves` is `pseudoMoves`
   * filtered by king safety, engine.ts legalMoves, so a longer pseudo list proves the filter acted);
   * or a king takes a guard. A plain king step is not enough. `hookMove` is the move-level part: the
   * move answers a check, gives check, or is a king's capture of a guard.
   */
  royal: {
    item: { factor: 'hook', id: 'royal' },
    direct: (api, ply) => api.inCheck(ply.before, ply.before.turn) || givesCheck(api, ply.before, ply.after)
      || kingTakesGuard(api, ply.before, ply.move) || api.pseudoMoves(ply.before, 'all').length !== ply.legalBefore.length,
    hookMove: (api, pos, m) => api.inCheck(pos, pos.turn) || kingTakesGuard(api, pos, m) || givesCheck(api, pos, api.makeMove(pos, m)),
  },
  /**
   * promotes (section 2). A pawn lands on its last rank and `landed` writes `promo`. Morph, MorphP and
   * Sacrifice set `promo` with `from === to` and never fire. The counted March tag fires too: its
   * double step promotes through the same promotion set (engine.ts case 'March').
   */
  promotes: detector('promotes', (api, pos, m, after) => {
    const c = moverColour(api, pos, m);
    return (actsAs(api, pos.board, m, api.P) || (m.power === 'march' && api.typeOf(pos.board[m.from]) === api.P))
      && m.promo !== undefined && m.from !== m.to && api.rank(m.to) === lastRank(c) && api.typeOf(after.board[m.to]) === m.promo;
  }),
  /**
   * firstDoubleStep (section 3). A pawn on its start rank steps two squares straight. A March step from
   * another rank fails the rank test on purpose: that is March, not this hook.
   */
  firstDoubleStep: detector('firstDoubleStep', (api, pos, m, after) => {
    const c = moverColour(api, pos, m);
    return actsAs(api, pos.board, m, api.P) && m.captures.length === 0 && Math.abs(m.to - m.from) === 16
      && api.rank(m.from) === startRank(c) && api.typeOf(after.board[m.to]) === api.P;
  }),
  /**
   * shot (section 4). An archer (or an archer's lend) takes without moving. The type test separates the
   * Death Touch shot, `paladinReturn` and the catapult `stay` lob; the tag test separates a Strike in
   * `strikeMode: 'capture'`.
   */
  shot: detector('shot', (api, pos, m, after) => actsAs(api, pos.board, m, api.A) && m.to === m.from && m.captures.length === 1
    && after.board[m.from] === pos.board[m.from] && after.board[m.captures[0]] === 0),
  /** jumpsFriends (section 5). A paladin ray passes an own piece: some square strictly between `from` and `to` holds the mover's colour. */
  jumpsFriends: detector('jumpsFriends', (api, pos, m) => {
    if (!actsAs(api, pos.board, m, api.L)) return false;
    const c = moverColour(api, pos, m), line = between(api, m.from, m.to);
    return !!line && line.some(s => pos.board[s] !== 0 && api.colorOf(pos.board[s]) === c);
  }, false),
  /**
   * selfRemove (section 6). Only the paladin rule sets `Move.selfRemove` (case L and `paladinLeaves`
   * for Strike, Burn, FireStarter and Control), so the field is the hook's own and any tag fires.
   * Effect: the paladin's square and the landing square are empty after, and every victim is gone.
   */
  selfRemove: detector('selfRemove', (api, pos, m, after) => m.selfRemove === true && !m.drop && api.typeOf(pos.board[m.from]) === api.L
    && after.board[m.from] === 0 && after.board[m.to] === 0 && capturesCleared(after, m)),
  /**
   * noKingCapture (section 7), a restriction. `direct`, a position-level proof: in the after position
   * a king stands where an enemy paladin's ray reaches it, so `isAttacked` is true with
   * `paladinChecks` on and false with the live rules. For the mover's king, the rule is why the move
   * is legal; for the other king, the rule is why it is not in check. `hookMove` is the move-level
   * part: the move makes such a contact that `pos` does not have (a king steps onto a paladin line, or
   * a paladin steps onto a king's line). False when `paladinChecks` is already on (the hook is off).
   */
  noKingCapture: {
    item: { factor: 'hook', id: 'noKingCapture' },
    direct: (api, ply) => !api.RULES.paladinChecks && has(api, ply.after.board, api.L) && kingContacts(api, ply.after.board, PALADIN_CHECKS).length > 0,
    hookMove: (api, pos, m) => {
      if (api.RULES.paladinChecks || !has(api, pos.board, api.L)) return false;
      return newContact(kingContacts(api, pos.board, PALADIN_CHECKS), kingContacts(api, api.makeMove(pos, m).board, PALADIN_CHECKS));
    },
  },
  /**
   * immune (section 8), a restriction. Fires on (L3) a king's capture of a guard, the one capture the
   * rule allows, or (L2) proof that the rule removed a capture on this ply: with `guardImmune` off,
   * `pseudoMoves(before)` holds a capture of a guard by a non-king, and with the live rules none exists
   * (canCapture). `hookMove` is the king-capture part only. False when `guardImmune` is off.
   */
  immune: {
    item: { factor: 'hook', id: 'immune' },
    direct: (api, ply) => {
      if (!api.RULES.guardImmune) return false;
      if (kingTakesGuard(api, ply.before, ply.move)) return true;
      const pos = ply.before, enemyGuard = (s: number) => pos.board[s] !== 0 && api.typeOf(pos.board[s]) === api.G && api.colorOf(pos.board[s]) !== pos.turn;
      if (!pos.board.some((_, s) => enemyGuard(s))) return false;
      return withRules(api, { guardImmune: false }, () => api.pseudoMoves(pos, 'all'))
        .some(x => !x.drop && api.typeOf(pos.board[x.from]) !== api.K && x.captures.some(enemyGuard));
    },
    hookMove: (api, pos, m) => !!api.RULES.guardImmune && kingTakesGuard(api, pos, m),
  },
  /**
   * noCapture (section 9), a restriction. `direct`, a position-level proof, with `guardCaptures: 'any'`
   * and `guardCaptureLimit: 0` against the live rules: (L2) a guard of the mover generates a capture
   * in `before` that the live rules refuse, or (L1) a king in the after position is attacked only when
   * guards capture. `hookMove` is the move-level part: the move makes such a contact (a guard capture
   * or a king attack) that `pos` does not have. False when the live rules let every guard capture.
   */
  noCapture: {
    item: { factor: 'hook', id: 'noCapture' },
    direct: (api, ply) => guardsRestricted(api, ply.before.board)
      && (guardContacts(api, ply.before.board, [ply.before.turn]).length > 0 || kingContacts(api, ply.after.board, GUARDS_CAPTURE).length > 0),
    hookMove: (api, pos, m) => {
      if (!guardsRestricted(api, pos.board)) return false;
      const after = api.makeMove(pos, m).board, both: Color[] = [0, 1];
      return newContact([...guardContacts(api, pos.board, both), ...kingContacts(api, pos.board, GUARDS_CAPTURE)],
        [...guardContacts(api, after, both), ...kingContacts(api, after, GUARDS_CAPTURE)]);
    },
  },
  /**
   * swap (section 10). A maester trades squares with a piece: own neighbour, or under the lab rules an
   * enemy or a far own piece. Control and Mimic never lend a swap; SkyLift, MorphS and FirewallB carry
   * their own tags. A swap with the own king fires kingSwap too.
   */
  swap: detector('swap', (api, pos, m, after) => m.swap === true && isCopy(m) && !m.pass && api.typeOf(pos.board[m.from]) === api.M
    && after.board[m.from] === pos.board[m.to] && after.board[m.to] === pos.board[m.from]),
  /** kingSwap (section 11). The maester swap whose partner is its own king (next to it, or the long swap on the home rank). */
  kingSwap: detector('kingSwap', (api, pos, m, after) => m.swap === true && isCopy(m) && !m.pass && api.typeOf(pos.board[m.from]) === api.M
    && pos.board[m.to] === api.piece(api.K, api.colorOf(pos.board[m.from])) && api.typeOf(after.board[m.from]) === api.K
    && after.board[m.to] === pos.board[m.from]),
  /** chain (section 12). A beast (or a beast's Control lend) takes two or more pieces and lands on the last one. */
  chain: detector('chain', (api, pos, m, after) => actsAs(api, pos.board, m, api.S) && m.captures.length >= 2 && m.to === m.captures[m.captures.length - 1]
    && capturesCleared(after, m, m.to) && after.board[m.to] === pos.board[m.from]),
  /** shove (section 13). An ogre pushes a neighbour one square onto an empty square. Earth Quake `pushes` never fire; no card lends a shove. */
  shove: detector('shove', (api, pos, m, after) => m.shove !== undefined && isCopy(m) && !m.pass && api.typeOf(pos.board[m.from]) === api.O
    && m.captures.length === 0 && after.board[m.shove.to] === pos.board[m.shove.from] && api.typeOf(after.board[m.to]) === api.O),
  /**
   * lob (section 14). A catapult (or its Control lend) takes the first piece beyond an enemy screen on a
   * rook line: exactly one occupied square lies strictly between, and it is an enemy. The victim
   * square holds the catapult after a landing lob and is empty after a staying one.
   */
  lob: detector('lob', (api, pos, m, after) => {
    if (!actsAs(api, pos.board, m, api.C) || m.captures.length !== 1) return false;
    const v = m.captures[0], c = moverColour(api, pos, m), line = between(api, m.from, v, true);
    const screen = line?.filter(s => pos.board[s] !== 0) ?? [];
    return screen.length === 1 && api.colorOf(pos.board[screen[0]]) !== c && after.board[v] === (m.to === v ? pos.board[m.from] : 0);
  }),
  /** afterCaptureStep (section 15). A reaver (or its Control lend) takes as a knight, then steps one square from the victim's square. */
  afterCaptureStep: detector('afterCaptureStep', (api, pos, m, after) => actsAs(api, pos.board, m, api.V) && m.captures.length === 1
    && m.to !== m.captures[0] && after.board[m.captures[0]] === 0 && after.board[m.to] === pos.board[m.from]
    && chebyshev(api, m.to, m.captures[0]) === 1),
  /**
   * zoneMode (section 16). A templar (or its Control or Mimic lend) on a capital square moves as a
   * queen: farther than one square. Off when a design takes the templar's slot.
   */
  zoneMode: detector('zoneMode', (api, pos, m) => !api.RULES.design && actsAs(api, pos.board, m, api.T)
    && api.CAPITAL.includes(m.from) && chebyshev(api, m.from, m.to) > 1, false),
  /**
   * onePerArmy (section 17). The draw part is set-up only (`setupHookHolds`). In play the Morph filter
   * (engine.ts case 'Morph') removes a second beast or a second guard. Proof on this ply: the move is
   * a Morph or MorphB move (a Mirror copy too) by a piece that would have the beast (or guard) option
   * except that its side already has one on the board: the mover is not that type, the type is in
   * `MORPH_TYPES`, and for a guard `guardMayLand` allows the square.
   */
  onePerArmy: detector('onePerArmy', (api, pos, m) => {
    if ((m.power !== 'morph' && m.power !== 'morphb') || !pos.board[m.from]) return false;
    const p = pos.board[m.from], c = api.colorOf(p), t = api.typeOf(p);
    const beast = t !== api.S && api.MORPH_TYPES.includes(api.S) && has(api, pos.board, api.S, c);
    const guard = t !== api.G && api.MORPH_TYPES.includes(api.G) && has(api, pos.board, api.G, c) && api.guardMayLand(api.piece(api.G, c), m.from);
    return beast || guard;
  }, false),
  /** nextToKing (section 18). Set-up only: no engine code reads the rule in play, so it never fires on a ply. */
  nextToKing: { item: { factor: 'hook', id: 'nextToKing' }, direct: () => false, hookMove: () => false },
});

const PALADIN_CHECKS: Partial<Rules> = { paladinChecks: true };
const GUARDS_CAPTURE: Partial<Rules> = { guardCaptures: 'any', guardCaptureLimit: 0 };

/** The kings that the rule values `over` alone put under attack on `board`, as `k<square>`. */
function kingContacts(api: Api, board: Uint8Array, over: Partial<Rules>): string[] {
  const kings = ([0, 1] as Color[]).map(c => ({ sq: api.findKing(board, c), by: (c ^ 1) as Color })).filter(k => k.sq >= 0);
  const live = kings.map(k => api.isAttacked(board, k.sq, k.by));
  const on = withRules(api, over, () => kings.map(k => api.isAttacked(board, k.sq, k.by)));
  return kings.filter((_, i) => on[i] && !live[i]).map(k => `k${k.sq}`);
}

/** The guard captures of `colours` that guards make only under `GUARDS_CAPTURE`, as `<guard>><victims>`. */
function guardContacts(api: Api, board: Uint8Array, colours: readonly Color[]): string[] {
  const guards: number[] = [];
  for (let s = 0; s < 64; s++) if (board[s] && colours.includes(api.colorOf(board[s])) && api.typeOf(board[s]) === api.G) guards.push(s);
  const caps = (): string[] => { const out: Move[] = []; for (const g of guards) api.genPiece(board, g, 'all', out); return out.filter(x => x.captures.length).map(x => `${x.from}>${x.captures.join(',')}`); };
  const live = new Set(caps());
  return withRules(api, GUARDS_CAPTURE, caps).filter(x => !live.has(x));
}

/** Do the live rules restrict a guard on `board`? */
const guardsRestricted = (api: Api, board: Uint8Array): boolean =>
  !(api.RULES.guardCaptures === 'any' && !api.RULES.guardCaptureLimit) && has(api, board, api.G);

/** Does `after` hold a contact that `before` does not? */
const newContact = (before: readonly string[], after: readonly string[]): boolean => after.some(x => !before.includes(x));

/** The move from `before` leaves the other side's king attacked in `after`. */
function givesCheck(api: Api, before: Position, after: Position): boolean {
  return api.inCheck(after, (before.turn ^ 1) as Color);
}

function kingTakesGuard(api: Api, pos: Position, m: Move): boolean {
  return !m.drop && pos.board[m.from] !== 0 && api.typeOf(pos.board[m.from]) === api.K
    && m.captures.some(s => pos.board[s] !== 0 && api.typeOf(pos.board[s]) === api.G);
}

/**
 * The set-up hooks on one drawn back rank (8 letters, `K` the king): at most one guard and one beast
 * (onePerArmy), and a guard next to its king when the rule asks for it (nextToKing).
 */
export function setupHookHolds(hook: 'onePerArmy' | 'nextToKing', backRank: string, guardNextToKing = true): boolean {
  const count = (x: string) => backRank.split('').filter(y => y.toUpperCase() === x).length;
  if (hook === 'onePerArmy') return count('G') <= 1 && count('S') <= 1;
  const g = backRank.toUpperCase().indexOf('G'), k = backRank.toUpperCase().indexOf('K');
  return !guardNextToKing || g < 0 || Math.abs(g - k) === 1;
}
