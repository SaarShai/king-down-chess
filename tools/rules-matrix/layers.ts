/**
 * The four layers (SPEC 4) and the ordered steps of one ply (scout/statuses.md part 2), as data.
 * This file is the only source of stated layers (SPEC 12 note 5). Each step names an anchor: an exact
 * text that occurs exactly once in its source file. A test runs `verifyAnchors`, so a step whose anchor
 * text goes or doubles turns the test red. An anchor checks where a step sits in the code; it checks no
 * gate. Anchors that carry no gate: K.step2 (the Mercy line; the Darkness gate on the next line is not
 * part of it), the MirrorB branch (no step anchors it), and MIRROR.isAttacked (the function head that six
 * hooks and the spent status list). Engine behaviour is guarded by the witness replay and the invariants
 * on the stored plies, not by the anchors.
 *
 * The layer of a step follows its meaning, not its place in the code:
 * - L1 Static Aura: a standing effect. It holds while its source stands and changes what other pieces
 *   may do: an aura, a shelter, an immunity, an attack that the enemy king must respect, a geometry
 *   rewrite of other pieces.
 * - L2 Interceptor: a filter or a rewrite at generation or legality time: a mark filter, king safety,
 *   a refusal rule on a piece's own captures, the follow-up restriction of a held turn.
 * - L3 Core Action: the generation and the board effect of the item's own move.
 * - L4 Cleanup / Self-Remove / Promotion: what runs after the board effect: the landing byte, the
 *   reserve, the clock, the turn hold, spent uses and card bits, marks, the game status.
 *
 * A step with no layer (`null`) is a seam with no effect of its own. The code does not run in layer
 * order: canCapture (L1 and L2 lines) runs inside generation, and one makeMove statement writes the
 * landing byte (L4). OUT/layer-decisions.md gives each label that differs from a scout map.
 */
import type { LayerId } from './types';

export const LAYERS: Readonly<Record<LayerId, string>> = Object.freeze({
  L1: 'Static Aura: a standing effect that changes what other pieces may do (auras, shelters, immunity, attacks, geometry rewrites)',
  L2: 'Interceptor: a filter or rewrite at generation or legality time (marks, king safety, refusal rules, the follow-up restriction)',
  L3: 'Core Action: the generation and the board writes of an item\'s own move',
  L4: 'Cleanup / Self-Remove / Promotion: the landing byte, the reserve, the clock, the turn, spent state, marks and the status',
});

export type Phase = 'generation' | 'filter' | 'legality' | 'mirror' | 'apply' | 'status';

export interface Step {
  /** The id of scout/statuses.md part 2 (G1..G8, M1..M25), or a named step. */
  id: string;
  /** null: a seam with no effect of its own (G2b, M1). */
  layer: LayerId | null;
  phase: Phase;
  what: string;
  file: string;
  /** An exact text that occurs exactly once in `file`. */
  anchor: string;
}

const E = 'src/rules/engine.ts';
const step = (id: string, layer: LayerId | null, phase: Phase, what: string, anchor: string, file = E): Step => ({ id, layer, phase, what, file, anchor });

/** The steps of one ply, in code order: generation (canCapture inside it), the filters, legality, the attack mirror, makeMove, status. */
export const STEPS: readonly Step[] = [
  step('G1', 'L2', 'generation', 'A haste, rage or rally follow-up replaces generation: genHasteFollowUp only, with a pass', 'if (pos.haste !== undefined) genHasteFollowUp(pos.board, pos.haste, mode, out, pos.rage);'),
  step('G2', 'L3', 'generation', 'Each own piece generates its own moves: genPiece', 'for (let s = 0; s < 64; s++) if (pos.board[s] && colorOf(pos.board[s]) === c) genPiece(pos.board, s, mode, out);'),
  step('P.march', 'L1', 'generation', 'Always-on March: own pawns double-step from any rank', "const marchAlways = (c: Color): boolean => powerOf(c) === 'March' && RULES.marchUses === 0;"),
  step('P.leap', 'L1', 'generation', 'Always-on Leap: own sliders pass over own pawns (moves and attacks)', "const leapAlways = (c: Color): boolean => powerOf(c) === 'Leap' && RULES.leapUses === 0;"),
  step('P.dark', 'L1', 'generation', 'Darkness: the own pawns swap their two verbs', "const dark = powerOf(c) === 'Darkness';"),
  step('K.step2', 'L3', 'generation', 'The Mercy or Darkness king\'s own two-step', "const mercy = powerOf(c) === 'Mercy';"),
  step('K.touch', 'L3', 'generation', 'The Death Touch king\'s own shot', "if (powerOf(c) === 'DeathTouch') {"),
  step('C.head', null, 'generation', 'canCapture: every capture and every attack asks it', 'export function canCapture(att: number, vic: PieceType): boolean {'),
  step('C.ogre', 'L2', 'generation', 'ogreNoCapture: an Ogre takes nothing', 'if (at === O && RULES.ogreNoCapture) return false;'),
  step('C.noCapture', 'L2', 'generation', 'A guard refuses its own captures (guardCaptures)', "if (at === G && (RULES.guardCaptures === 'none' || (RULES.guardCaptures === 'pawns' && vic !== P))) return false;"),
  step('C.spent', 'L2', 'generation', 'A spent guard takes nothing (guardCaptureLimit)', 'if (at === G && RULES.guardCaptureLimit && (att & SPENT)) return false;'),
  step('C.immune', 'L1', 'generation', 'Guard immunity: only a king takes a guard', 'if (vic === G && RULES.guardImmune) return at === K;'),
  step('C.mercy', 'L2', 'generation', 'A Mercy king refuses its own captures, a guard aside', "if (at === K && vic !== G && powerOf(colorOf(att)) === 'Mercy'"),
  step('C.holy', 'L1', 'generation', 'Holy Light: no enemy pawn takes this king', "if (at === P && vic === K && powerOf((colorOf(att) ^ 1) as Color) === 'HolyLight') return false;"),
  step('C.holyKnights', 'L1', 'generation', 'Holy Light knights: no enemy knight takes this king', 'if (at === N && vic === K && RULES.holyLightKnights'),
  step('C.holyKing', 'L2', 'generation', 'A Holy Light king refuses to take a pawn', "if (at === K && vic === P && powerOf(colorOf(att)) === 'HolyLight' && !RULES.holyLightTakesPawns) return false;"),
  step('C.darkArmor', 'L1', 'generation', 'Darkness pawn armour: no enemy pawn takes an own pawn', 'if (at === P && vic === P && RULES.darknessPawnArmor'),
  step('C.king', 'L2', 'generation', 'The paladin and archer king rules: no king capture', 'if (vic === K) return (at !== L || RULES.paladinChecks) && (RULES.archerChecks || at !== A);'),
  step('G2a', 'L1', 'generation', 'Shelters (Mercy, Holy Light, Darkness, design) drop sheltered captures', '// The shelters cover every mode: `isAttacked` mirrors them, so the attack sets stay equal.\n  if (shelters()) dropSheltered(board, out, n0);'),
  step('G2b', null, 'generation', 'Attacks mode returns before the capital rules', "if (mode === 'attacks') return; // check/mate detection stays standard"),
  step('G2c.sanctuary', 'L1', 'generation', 'capitalSanctuary: the capital shelters what stands on it', 'if (RULES.capitalSanctuary) for (const sq of m.captures)'),
  step('G2c.no-capture', 'L2', 'generation', 'capitalNoCapture: a piece in the capital refuses its own captures', 'const noTakes = RULES.capitalNoCapture && CAPITAL.includes(from);'),
  step('G2c.shove-friends', 'L2', 'generation', 'ogreShoveFriends filters Ogre shoves', "const limitShove = RULES.ogreShoveFriends !== 'both' && typeOf(board[from]) === O;"),
  step('G3', 'L3', 'generation', 'Classic chess: castling and en passant', 'if (RULES.classicChess) genClassic(pos.board, c, pos.castle ?? 0, pos.ep ?? -1, mode, out);'),
  step('G4', 'L3', 'generation', 'Waiting guard drops', "if (mode === 'all' && pos.waiting?.[c]) genGuardDrops(pos.board, c, out);"),
  step('G5', 'L2', 'filter', 'After a free mark or a GrowthB: filterFree and a pass, no power move', "if (pos.free) { filterFree(c, true, out); if (mode === 'all') out.push(freePass(pos.board, c)); }"),
  step('G6', 'L3', 'generation', 'Power moves: a king power or the held cards (copies of out[n0..n1) for Haste, Rage, RageB, Rally)', "else if (mode === 'all') genPowerMoves(pos.board, c, pos.used?.[c] ?? 0, pos.lost, out, 0, out.length, cardCtx(pos, c));"),
  step('G6.mirror', 'L3', 'generation', "Mirror copies the opponent's last card", "if (p === 'Mirror') { if (ctx.last && wanted(ctx.last)) genCopy("),
  step('G6.one-per-army', 'L2', 'generation', 'A morph refuses a second beast or a second guard', '(t === S && beast) || (t === G && guard)'),
  step('G7', 'L2', 'filter', "The opponent's live mark: frozen and warded pieces (filterMarks)", 'if (theirs && theirs.left !== 0) filterMarks('),
  step('G8', 'L2', 'filter', "The side's own live Freeze: no Curse or FirewallB of that piece, no Quake push (filterHeld)", 'if (mine && mine.left !== 0) filterHeld('),
  step('LEGAL', 'L2', 'legality', "The king-safety filter (and no check on Black's first of two moves under secondPlayerDoubleFirstTurn)", 'function legalProbe(pos: Position, count: number): (m: Move) => boolean {'),
  step('MIRROR.isAttacked', 'L1', 'mirror', 'The attack mirror: shelters first, then each attacker through canCapture', 'export function isAttacked(board: Uint8Array, target: number, by: Color, lobber = -1): boolean {'),
  step('MIRROR.touch', 'L1', 'mirror', 'The Death Touch reach in the attack mirror', "const touch = RULES.deathTouchReach && powerOf(by) === 'DeathTouch'"),
  step('MIRROR.light', 'L1', 'mirror', 'The Holy Light aura: no enemy pawn takes a piece next to the king', "if (!RULES.holyLightAura || powerOf(side as Color) !== 'HolyLight') return false;"),
  step('MIRROR.inCheck', 'L2', 'mirror', 'inCheck reads isAttacked on the king square after the full makeMove', 'return k >= 0 && isAttacked(pos.board, k, (c ^ 1) as Color);'),
  step('M1', null, 'apply', 'Copy the board; still moves change no square', 'const still = isStill(m), mover = moverOf(board, m, c);'),
  step('M2', 'L4', 'apply', 'The reserve counts captures and self-removal, less a Sacrifice or Salvation return', 'if (keepsLost()) lost = loseInto(lost, board, m, mover);'),
  step('M3', 'L3', 'apply', 'Clear every captured square', 'for (const s of m.captures) { if (touched) touched.push(s); board[s] = 0; }'),
  step('M4', 'L3', 'apply', 'Ogre shove: the shoved piece moves first', 'const {from, to} = m.shove;'),
  step('M5', 'L3', 'apply', 'Earth Quake pushes', 'for (const {from, to} of m.pushes) {'),
  step('M6', 'L3', 'apply', 'The from square: the swapped piece or empty', 'board[m.from] = m.swap ? other : 0;'),
  step('M7', 'L4', 'apply', 'The to square: self-removal, else the landing byte (promotion, Sacrifice, Morph, SPENT)', 'board[m.to] = m.selfRemove ? 0 : landed(mover, m);'),
  step('M8', 'L3', 'apply', 'The second Spawn pawn', 'if (m.drop2 !== undefined) { if (touched) touched.push(m.drop2); board[m.drop2] = mover; }'),
  step('M9', 'L3', 'apply', 'The castling rook', 'const {from, to} = m.castle;'),
  step('M10', 'L4', 'apply', 'The fifty-move clock from the old board', 'const halfmove = nextHalfmove(pos.board, m, pos.halfmove);'),
  step('M11', 'L4', 'apply', 'The turn hold, ply and move number', 'const freeAction = holdsTurn(m), hold = pending || freeAction;'),
  step('M12', 'L4', 'apply', 'Spend one use or the first unplayed card bit', 'u[c] = spend(c, u[c], m.power, drawnBefore, m.via);'),
  step('M13', 'L4', 'apply', 'Marks follow their pieces; a mark whose piece leaves ends', 'const s = followSq(m, k.sq);'),
  step('M14', 'L4', 'apply', "The opponent's mark loses one turn when the turn passes", 'marks[o] = left > 1 ? { ...rest, left } : left === 1 ? rest : left === 0 && lapsing() ? { ...rest, left: 0 } : undefined;'),
  step('M15', 'L4', 'apply', "The mover's own left-0 mark ends with its turn", 'if (mine?.left === 0 && !hold) marks[c] = undefined;'),
  step('M16', 'L4', 'apply', 'A new mark, or a Rescue renewal; free under markFree', 'marks[c] = { sq: m.to, ...(RULES.markTurns > 1 ? { left: RULES.markTurns } : {})'),
  step('M17', 'L4', 'apply', 'GrowthB sets free', "if (m.power === 'growthb') next.free = true;"),
  step('M18', 'L4', 'apply', 'Store the marks', 'if (marks[0] || marks[1]) next.marks = marks;'),
  step('M19', 'L4', 'apply', 'haste and rage for the second move', "if (m.power === 'haste' || m.power === 'rage' || m.power === 'rageb' || m.power === 'rally') next.haste = m.to;"),
  step('M20', 'L4', 'apply', 'drawn rises on Growth and GrowthB', "if (m.power === 'growth' || m.power === 'growthb') { const d: [number, number]"),
  step('M21', 'L4', 'apply', 'last: the card each side played last (a Mirror in a deck)', 'if (m.power && handOf(c).length && tracksLast()) {'),
  step('M22', 'L4', 'apply', 'Store the reserve', 'if (lost) next.lost = lost;'),
  step('M23', 'L4', 'apply', 'waiting falls on a guard drop with no power', 'if (m.drop && !m.power && waiting) {'),
  step('M24', 'L4', 'apply', 'Castle rights', 'if (pos.castle) { const r = rightsAfter(pos.castle, m); if (r) next.castle = r; }'),
  step('M25', 'L4', 'apply', 'En passant, rechecked after Gift Ring and kept over other held still moves', "if (RULES.classicChess) { const e = m.power === 'giftring' ? epAfterGift(board, pos.ep ?? -1)"),
  step('M25.dark', 'L1', 'apply', 'Darkness on either side switches en passant off for both', "if (powerOf(c) === 'Darkness' || powerOf((c ^ 1) as Color) === 'Darkness') return -1;"),
  step('S.no-move', 'L4', 'status', 'No legal move: checkmate in check, else stalemate', "if (legal ? legal().length === 0 : !hasLegalMove(pos)) return inCheck(pos) ? 'checkmate' : 'stalemate';"),
  step('S.fifty', 'L4', 'status', 'The fifty-move draw', "if (RULES.fiftyMove && pos.halfmove >= 100) return 'draw50';"),
  step('S.material', 'L4', 'status', 'The material draw', "if (materialDraw(pos.board, pos.used, pos.lost, pos.waiting, pos.drawn, pos.last, !!pos.marks)) return 'drawMaterial';"),
];

/** The steps whose anchor does not occur exactly once in its file. `read` gives a file's text (relative to the checkout). */
export function verifyAnchors(read: (file: string) => string): { step: Step; count: number }[] {
  const out: { step: Step; count: number }[] = [];
  const cache = new Map<string, string>();
  for (const s of STEPS) {
    if (!cache.has(s.file)) cache.set(s.file, read(s.file));
    const count = cache.get(s.file)!.split(s.anchor).length - 1;
    if (count !== 1) out.push({ step: s, count });
  }
  return out;
}

/**
 * The steps where each item's own effect acts, by `factor:id`. A step belongs to an item when it
 * generates the item's move, writes the item's state, or reads the item's own state or rule keys.
 * A filter that another item owns (a mark, a shelter, king safety) is not a step of the items whose
 * moves it removes. A card's moves come from G6 and spend a bit at M12; the steps here add what the
 * card does beyond that. nextToKing has no step: it acts in set-up only.
 */
const CARD_BASE = ['G6', 'M12'];
const card = (...extra: string[]): string[] => [...CARD_BASE, ...extra];
const ITEM_STEPS_OWN: Readonly<Record<string, readonly string[]>> = {
  'hook:royal': ['LEGAL', 'MIRROR.inCheck', 'S.no-move'],
  'hook:promotes': ['G2', 'M7'],
  'hook:firstDoubleStep': ['G2', 'M25'],
  'hook:shot': ['G2', 'M3', 'MIRROR.isAttacked'],
  'hook:jumpsFriends': ['G2', 'M6', 'MIRROR.isAttacked'],
  'hook:selfRemove': ['G2', 'M2', 'M7'],
  'hook:noKingCapture': ['C.king', 'MIRROR.isAttacked'],
  'hook:immune': ['C.immune'],
  'hook:noCapture': ['C.noCapture', 'C.spent', 'MIRROR.isAttacked'],
  'hook:swap': ['G2', 'M6'],
  'hook:kingSwap': ['G2', 'M6'],
  'hook:chain': ['G2', 'M3'],
  'hook:shove': ['G2', 'G2c.shove-friends', 'M4'],
  'hook:lob': ['G2', 'M3', 'MIRROR.isAttacked'],
  'hook:afterCaptureStep': ['G2', 'M3'],
  'hook:zoneMode': ['G2', 'MIRROR.isAttacked'],
  'hook:onePerArmy': ['G6.one-per-army'],
  'hook:nextToKing': [],
  'power:Freeze': ['G6', 'G7', 'M12', 'M16'],
  'power:IceWall': ['G6', 'G7', 'M12', 'M16'],
  'power:Strike': ['G6', 'M3', 'M12'],
  'power:Haste': ['G6', 'G1', 'M11', 'M12', 'M19'],
  'power:Flight': ['G6', 'M12'],
  'power:Sacrifice': ['G6', 'M2', 'M7', 'M12'],
  'power:March': ['G6', 'M12', 'P.march'],
  'power:Leap': ['G6', 'M12', 'P.leap'],
  'power:HolyLight': ['G2a', 'C.holy', 'C.holyKnights', 'C.holyKing', 'MIRROR.light'],
  'power:Mercy': ['G2a', 'C.mercy', 'K.step2'],
  'power:DeathTouch': ['K.touch', 'MIRROR.touch'],
  'power:Darkness': ['G2a', 'P.dark', 'C.darkArmor', 'K.step2', 'M25.dark'],
  'card:Freeze': card('G7', 'G8', 'M16'),
  'card:IceWall': card('G7', 'M16'),
  'card:Strike': card('M3'),
  'card:Haste': card('G1', 'M11', 'M19'),
  'card:Flight': card(),
  'card:Sacrifice': card('M2', 'M7'),
  'card:March': card(),
  'card:Leap': card(),
  'card:Mimic': card(),
  'card:Vault': card(),
  'card:Curse': card(),
  'card:SkyLift': card('M6'),
  'card:Salvation': card('M2'),
  'card:Rage': card('G1', 'M11', 'M19'),
  'card:RageB': card('G1', 'M11', 'M19'),
  'card:Mirror': card('G6.mirror', 'M21'),
  'card:MirrorB': card(),
  'card:Firewall': card('G7', 'M16'),
  'card:FirewallB': card('M6'),
  'card:EarthQuake': card('M5'),
  'card:EarthQuakeB': card('M5'),
  'card:Burn': card('M3'),
  'card:FireStarter': card('M3'),
  'card:Control': card(),
  'card:Rescue': card('G7', 'M14', 'M16'),
  'card:Growth': card('M20'),
  'card:GrowthB': card('G5', 'M11', 'M17', 'M20'),
  'card:Rally': card('G1', 'M11', 'M19'),
  'card:Morph': card('M7'),
  'card:MorphB': card('M7'),
  'card:Spawn': card('M7'),
  'card:SpawnK': card('M7'),
  'card:Spawn2': card('M7', 'M8'),
  'card:SpawnK2': card('M7', 'M8'),
  'card:MorphP': card('M7'),
  'card:MorphS': card('M6'),
};

/**
 * A Mirror or MirrorB move is the copied card's move, made by the Mirror card (genCopy, engine.ts
 * `if (p === 'Mirror') { if (ctx.last && wanted(ctx.last)) genCopy(`; SPEC 10 decision 4). So each states its own steps
 * plus the steps of every card it can copy (all cards but Mirror and MirrorB).
 */
const COPYABLE = Object.keys(ITEM_STEPS_OWN).filter(k => k.startsWith('card:') && k !== 'card:Mirror' && k !== 'card:MirrorB');
const withCopies = (key: string): string[] => [...new Set([...ITEM_STEPS_OWN[key], ...COPYABLE.flatMap(k => ITEM_STEPS_OWN[k])])];
export const ITEM_STEPS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ...ITEM_STEPS_OWN,
  'card:Mirror': withCopies('card:Mirror'),
  'card:MirrorB': withCopies('card:MirrorB'),
});

/**
 * The steps that set and read each status (scout/statuses.md part 1 "set by" and "read by", with the
 * step ids above). The apply steps set it; the other steps read it. The four bookkeeping statuses
 * are here too.
 */
export const STATUS_STEPS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  usedPowers: ['G6', 'M12'], frozen: ['G7', 'G8', 'M13', 'M14', 'M16'], warded: ['G7', 'M13', 'M14', 'M16'],
  firewalled: ['G7', 'M13', 'M14', 'M16'], markLeft: ['G7', 'M14', 'M16'], rescueWindow: ['G6', 'M14', 'M15'],
  freeMark: ['G5', 'M16', 'M17'], hasted: ['G1', 'M19'], raging: ['G1', 'M19'], rageMust: ['G1', 'M19'], rallying: ['G1', 'M19'],
  lastCard: ['G6.mirror', 'M21'], drawnCard: ['G6', 'M20'], lostReserve: ['G6', 'M2', 'M22'], waitingGuard: ['G4', 'M23'],
  castleRight: ['G3', 'M24'], enPassant: ['G3', 'M25'], spent: ['C.spent', 'MIRROR.isAttacked', 'M7'],
  inCheck: ['LEGAL', 'MIRROR.inCheck', 'S.no-move'], markKind: ['G7'], holdsTurn: ['M11'],
  sideToMove: ['M11'], halfmoveClock: ['M10', 'S.fifty'], plyCount: ['M11'], moveNumber: ['M11'],
});

/** The layer of a step id; unknown ids throw. */
export function stepLayer(id: string): LayerId | null {
  const s = STEPS.find(x => x.id === id);
  if (!s) throw new Error(`no step ${id} in STEPS`);
  return s.layer;
}

const layersOfSteps = (key: string, ids: readonly string[]): LayerId[] => {
  const out = new Set<LayerId>();
  for (const id of ids) {
    const s = STEPS.find(x => x.id === id);
    if (!s) throw new Error(`${key}: no step ${id} in STEPS`);
    if (s.layer) out.add(s.layer);
  }
  return [...out].sort();
};

/** The stated layers of an item (`factor:id`), sorted; unknown step ids throw (a test checks every id). */
export function itemLayers(key: string): LayerId[] {
  const ids = ITEM_STEPS[key];
  if (!ids) throw new Error(`no layer data for ${key}`);
  return layersOfSteps(key, ids);
}

/** The stated layers of a status, from STATUS_STEPS. */
export function statusLayers(id: string): LayerId[] {
  const ids = STATUS_STEPS[id];
  if (!ids) throw new Error(`no status steps for ${id}`);
  return layersOfSteps(`status:${id}`, ids);
}
