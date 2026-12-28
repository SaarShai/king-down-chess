/**
 * Causal set-ups of the HOOK x POWER family (SPEC 14, 204 pairs: 17 hooks without `nextToKing`, 12
 * powers). Each set-up is a rule patch that `setRules` admits, a board-only start (14.2: no mark,
 * token, reserve or spent use) and a LAN line of at most 6 prefix plies plus the test ply.
 *
 * Set-ups come from templates by mechanism. Each template builds the board from a small hook gadget
 * (the hook's piece and one move of its act, drawn for White) and lays the power's part around it:
 * - `freeze-standing`: Black freezes the hook piece; White's hook move is legal only with Freeze off (intercept, standing);
 * - `ward-standing`: Black wards the hook move's victim; the capture is legal only with Ice Wall off (intercept, standing);
 * - `haste-copy`: White plays the hook move as Haste's first move (co-move);
 * - `haste-unflagged`: with the paladin's self-removal off, Haste copies the paladin capture (intercept);
 * - `shelter`: the power's shelter guards the victim, so the hook capture is legal only with the power off (intercept);
 * - `king-safety`: an always-on power keeps the mover's king out of check, so the hook move is the power's act too (co-move);
 * - `sacrifice-create`: Sacrifice turns a pawn into the hook piece, which then acts (sequence, creates-or-changes);
 * - `promote-create`: a promotion makes a piece whose power move a pawn would not have (sequence, creates-or-changes);
 * - `royal-check`: in check the power move is illegal; with royal off it is legal (intercept, via-royal for the royal pair);
 * - `restriction-capture`: with a restriction hook off, the power's own move takes what the hook protects (intercept);
 * - `leap-zone`: an always-on Leap carries the templar's capital ray over an own pawn (co-move);
 * and `search` rows: lines that a seeded random search over short prefixes found, frozen here as data.
 *
 * `PLAN` names one set-up per covered pair. `buildStore` rebuilds the store `causal-store-hp.json` from
 * `PLAN` and the stored witnesses of the 202-set (`fromWitness`), and checks every row with
 * `causalVerdict`, which applies the hook switch limits (`switchUnknown`) itself.
 */
import type { PowerName, Rules } from '../../src/rules/rules';
import { causalVerdict, fromWitness, type CausalScenario, type CausalVerdict, type HookOffProvider } from './causal';
import { KING_OF } from './detect-powers';
import { HOOKS } from './factors';
import { pairOfId, readWitnesses } from './witness-store';
import { moveToJson, type Api, type MoveJson, type Position } from './types';

// --- Boards -----------------------------------------------------------------------------------------

/** A board as square -> FEN letter (upper case White). */
export type Board = Readonly<Record<string, string>>;

const FILES = 'abcdefgh';
const sqIndex = (s: string): number => (Number(s[1]) - 1) * 8 + FILES.indexOf(s[0]);
const sqName = (i: number): string => `${FILES[i & 7]}${(i >> 3) + 1}`;

/** The FEN of a board, side to move `turn`. */
export function fenOf(board: Board, turn: 'w' | 'b'): string {
  const at = new Map(Object.entries(board).map(([s, p]) => [sqIndex(s), p]));
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = at.get(r * 8 + f);
      if (!p) { empty++; continue; }
      if (empty) row += empty;
      empty = 0;
      row += p;
    }
    rows.push(row + (empty ? empty : ''));
  }
  return `${rows.join('/')} ${turn} - - 0 1`;
}

const neighbours = (s: string): string[] => {
  const i = sqIndex(s), out: string[] = [];
  for (const [df, dr] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const f = (i & 7) + df, r = (i >> 3) + dr;
    if (f >= 0 && f < 8 && r >= 0 && r < 8) out.push(sqName(r * 8 + f));
  }
  return out;
};

// --- Hook gadgets (White moves) ---------------------------------------------------------------------

/** One hook move for White: the pieces, the move's LAN, the moving piece's square and, for a capture, the victim's. */
export interface Gadget { board: Board; act: string; actor: string; victim?: string }

/** Per move hook: a quiet act and a capture act, where the hook has one. Kings stand on h1 and h8 unless a template moves them. */
export const GADGETS: Readonly<Record<string, { quiet?: Gadget; capture?: Gadget }>> = {
  promotes: {
    quiet: { board: { b7: 'P', a8: 'n' }, act: 'b7-b8=Q', actor: 'b7' },
    capture: { board: { b7: 'P', a8: 'n' }, act: 'b7xa8=Q', actor: 'b7', victim: 'a8' },
  },
  firstDoubleStep: { quiet: { board: { b2: 'P' }, act: 'b2-b4', actor: 'b2' } },
  shot: { capture: { board: { d4: 'A', d6: 'n', h7: 'p' }, act: 'Ad4*d6', actor: 'd4', victim: 'd6' } },
  jumpsFriends: {
    quiet: { board: { d2: 'L', d3: 'P', d6: 'n' }, act: 'Ld2-d4', actor: 'd2' },
    capture: { board: { d2: 'L', d3: 'P', d6: 'n' }, act: 'Ld2xd6', actor: 'd2', victim: 'd6' },
  },
  selfRemove: { capture: { board: { d2: 'L', d5: 'n' }, act: 'Ld2xd5', actor: 'd2', victim: 'd5' } },
  swap: { quiet: { board: { d4: 'M', d5: 'N' }, act: 'Md4<>d5', actor: 'd4' } },
  kingSwap: { quiet: { board: { g2: 'M' }, act: 'Mg2<>h1', actor: 'g2' } },
  chain: { capture: { board: { d3: 'S', d4: 'p', d5: 'p' }, act: 'Sd3xd4xd5', actor: 'd3', victim: 'd5' } },
  shove: { quiet: { board: { d3: 'O', d4: 'n' }, act: 'Od3>d4-d5', actor: 'd3' } },
  lob: { capture: { board: { d2: 'C', d4: 'p', d6: 'n' }, act: 'Cd2*d6', actor: 'd2', victim: 'd6' } },
  afterCaptureStep: { capture: { board: { b2: 'V', c4: 'p' }, act: 'Vb2xc4-d4', actor: 'b2', victim: 'c4' } },
  zoneMode: {
    quiet: { board: { d4: 'T', f6: 'n' }, act: 'Td4-f4', actor: 'd4' },
    capture: { board: { d4: 'T', f6: 'n' }, act: 'Td4xf6', actor: 'd4', victim: 'f6' },
  },
};

/** Hook gadgets with the moving piece on c8, for a piece that a promotion on c8 makes (kings on h1 and h5). */
export const RANK8: Readonly<Record<string, Gadget>> = {
  shot: { board: { c8: 'A', a8: 'n', h7: 'p' }, act: 'Ac8*a8', actor: 'c8', victim: 'a8' },
  jumpsFriends: { board: { c8: 'L', d8: 'N' }, act: 'Lc8-e8', actor: 'c8' },
  selfRemove: { board: { c8: 'L', e6: 'n' }, act: 'Lc8xe6', actor: 'c8', victim: 'e6' },
  swap: { board: { c8: 'M', d8: 'N' }, act: 'Mc8<>d8', actor: 'c8' },
  kingSwap: { board: { c8: 'M', d8: 'K' }, act: 'Mc8<>d8', actor: 'c8' },
  chain: { board: { c8: 'S', d7: 'p', d6: 'p' }, act: 'Sc8xd7xd6', actor: 'c8', victim: 'd6' },
  shove: { board: { c8: 'O', d8: 'n' }, act: 'Oc8>d8-e8', actor: 'c8' },
  lob: { board: { c8: 'C', e8: 'p', g8: 'n' }, act: 'Cc8*g8', actor: 'c8', victim: 'g8' },
  afterCaptureStep: { board: { c8: 'V', d6: 'p' }, act: 'Vc8xd6-d5', actor: 'c8', victim: 'd6' },
};

const KINGS: Board = { h1: 'K', h8: 'k' };
const NO_HAND: Partial<Rules> = { hands: [[], []] };
const kc = (p: PowerName): NonNullable<Rules['kings'][number]> => ({ king: KING_OF[p], power: p });
const white = (p: PowerName, more: Partial<Rules> = {}): Partial<Rules> => ({ ...NO_HAND, kings: [kc(p), null], ...more });
const black = (p: PowerName, more: Partial<Rules> = {}): Partial<Rules> => ({ ...NO_HAND, kings: [null, kc(p)], ...more });
const both = (p: PowerName, more: Partial<Rules> = {}): Partial<Rules> => ({ ...NO_HAND, kings: [kc(p), kc(p)], ...more });

// --- Set-ups ----------------------------------------------------------------------------------------

/**
 * One set-up. `lans` is the line; the last entry is the test ply. The entry `*K` is the first legal
 * move of the mover's king in the engine's move order (a quiet waiting move for the test ply).
 */
export interface Setup { template: string; rules: Partial<Rules>; fen: string; lans: string[]; note: string }

type Template = (api: Api, hook: string, power: PowerName) => Setup | null;

const gadget = (hook: string, kind: 'quiet' | 'capture' | 'any'): Gadget | undefined => {
  const g = GADGETS[hook];
  if (!g) return undefined;
  return kind === 'any' ? g.quiet ?? g.capture : g[kind];
};

/** Is the side not to move in check on this board (an illegal start)? */
function startOk(api: Api, rules: Partial<Rules>, fen: string): boolean {
  try {
    api.setRules(JSON.parse(JSON.stringify(rules)));
    const pos: Position = api.fromFen(fen);
    return !api.inCheck(pos, (pos.turn ^ 1) as 0 | 1);
  } catch { return false; }
}

const SHELTER: Partial<Record<PowerName, { rules: Partial<Rules>; squares: (victim: string) => string[] }>> = {
  HolyLight: { rules: { holyLightShelter: true, holyLightShelterOrtho: true }, squares: v => neighbours(v).slice(0, 4) },
  Mercy: { rules: { mercyAura: true }, squares: v => neighbours(v) },
  Darkness: { rules: { darknessShelter: true }, squares: v => neighbours(v).slice(4) },
};

/** The piece letter of a gadget's actor. */
const actorType = (g: Gadget): string => g.board[g.actor].toUpperCase();

export const TEMPLATES: Readonly<Record<string, Template>> = {
  'freeze-standing': (_api, hook, power) => {
    const g = gadget(hook, 'any');
    if (!g || power !== 'Freeze') return null;
    return { template: 'freeze-standing', rules: black('Freeze'), fen: fenOf({ ...KINGS, ...g.board }, 'b'), lans: [`!F:${g.actor}`, '*K'],
      note: `Black freezes the ${hook} piece on ${g.actor}; with Freeze off at the test position ${g.act} is legal (intercept, standing).` };
  },
  'ward-standing': (_api, hook, power) => {
    const g = gadget(hook, 'capture');
    if (!g?.victim || power !== 'IceWall') return null;
    return { template: 'ward-standing', rules: black('IceWall'), fen: fenOf({ ...KINGS, ...g.board }, 'b'), lans: [`!W:${g.victim}`, '*K'],
      note: `Black wards ${g.victim}; with Ice Wall off at the test position ${g.act} is legal (intercept, standing).` };
  },
  'haste-copy': (_api, hook, power) => {
    const g = hook === 'jumpsFriends' ? gadget(hook, 'quiet') : gadget(hook, 'capture') ?? gadget(hook, 'quiet');
    if (!g || power !== 'Haste' || hook === 'selfRemove') return null;
    return { template: 'haste-copy', rules: white('Haste', { hasteCaptures: true }), fen: fenOf({ ...KINGS, ...g.board }, 'w'), lans: [`${g.act}!H`],
      note: `White plays ${g.act} as the first move of a Haste turn (co-move).` };
  },
  'haste-unflagged': (_api, hook, power) => {
    const g = gadget(hook, 'capture');
    if (!g || power !== 'Haste' || hook !== 'selfRemove') return null;
    return { template: 'haste-unflagged', rules: white('Haste', { hasteCaptures: true }), fen: fenOf({ ...KINGS, ...g.board }, 'w'), lans: ['*K'],
      note: `Haste never copies a capture by which the paladin leaves the board; with the self-removal off, ${g.act}!H is legal (intercept).` };
  },
  shelter: (api, hook, power) => {
    const g = gadget(hook, 'capture'), sh = SHELTER[power];
    if (!g?.victim || !sh) return null;
    const rules = black(power, sh.rules);
    for (const k of sh.squares(g.victim)) {
      if (g.board[k] || k === 'h1' || neighbours('h1').includes(k)) continue;
      const fen = fenOf({ h1: 'K', [k]: 'k', ...g.board }, 'w');
      if (startOk(api, rules, fen)) return { template: 'shelter', rules, fen, lans: ['*K'],
        note: `The black ${power} king on ${k} shelters ${g.victim}; with ${power} off ${g.act} is legal (intercept).` };
    }
    return null;
  },
  'king-safety': (_api, hook, power) => {
    const g = gadget(hook, 'any');
    if (!g || !['HolyLight', 'Darkness', 'Mercy'].includes(power)) return null;
    const pawnSq = hook === 'kingSwap' ? 'h3' : 'g2';
    if (power === 'Mercy') {
      return { template: 'king-safety', rules: both('Mercy'), fen: fenOf({ h1: 'K', h2: 'k', ...g.board }, 'w'), lans: [g.act],
        note: `The kings stand side by side, legal only because a Mercy king takes no piece; ${g.act} is then Mercy's act too (co-move through king safety).` };
    }
    const rules = power === 'HolyLight' ? white('HolyLight') : black('Darkness');
    return { template: 'king-safety', rules, fen: fenOf({ ...KINGS, [pawnSq]: 'p', ...g.board }, 'w'), lans: [g.act],
      note: `The black pawn on ${pawnSq} would check the White king's square without ${power}; ${g.act} is then ${power}'s act too (co-move through king safety).` };
  },
  'sacrifice-create': (_api, hook, power) => {
    const g = gadget(hook, 'any');
    if (!g || power !== 'Sacrifice' || hook === 'promotes') return null;
    const fds = hook === 'firstDoubleStep';
    const type = fds ? 'N' : actorType(g);
    const board: Record<string, string> = { ...KINGS, ...g.board, a5: type, b7: 'n' };
    board[g.actor] = 'P';
    return { template: 'sacrifice-create', rules: white('Sacrifice'), fen: fenOf(board, 'b'),
      lans: ['Nb7xa5', `!S:${g.actor}=${type}`, 'Kh8-g8', fds ? '*K' : g.act],
      note: fds ? 'Sacrifice turns the b2 pawn into a knight; with the pawn put back, b2-b4 is legal (sequence, creates-or-changes).'
        : `Sacrifice turns the pawn on ${g.actor} into the lost ${type}; it then plays ${g.act} (sequence, creates-or-changes).` };
  },
  'promote-create': (_api, hook, power) => {
    if (hook !== 'promotes') return null;
    if (power === 'Flight' || power === 'Strike') {
      return { template: 'promote-create', rules: white(power, power === 'Strike' ? { strikePawns: false } : {}), fen: fenOf({ ...KINGS, b7: 'P' }, 'w'),
        lans: ['b7-b8=N', 'Kh8-g8', '*K'], note: `The b8 knight has ${power} moves that a pawn on b8 would not have (sequence, creates-or-changes).` };
    }
    if (power === 'Leap') {
      return { template: 'promote-create', rules: white('Leap', { leapUses: 3 }), fen: fenOf({ ...KINGS, b7: 'P', b6: 'P' }, 'w'),
        lans: ['b7-b8=R', '*K', '*K'], note: 'The b8 rook leaps over the own b6 pawn; a pawn on b8 has no Leap (sequence, creates-or-changes).' };
    }
    if (power === 'DeathTouch') {
      return { template: 'promote-create', rules: black('DeathTouch', { deathTouchReach: true, deathTouchReachForwardBack: true, deathTouchReachPieces: true }),
        fen: fenOf({ h1: 'K', b6: 'k', b7: 'P' }, 'w'), lans: ['b7-b8=N', 'Kb6*b8'],
        note: 'The Death Touch reach takes pieces only: it takes the new b8 knight, and would not take a pawn there (sequence, creates-or-changes).' };
    }
    return null;
  },
  'royal-check': (_api, hook, power) => {
    if (hook !== 'royal') return null;
    if (power === 'DeathTouch') {
      return { template: 'royal-check', rules: black('DeathTouch', { deathTouchReach: true, deathTouchReachOrtho: true, deathTouchReachForwardBack: true }), fen: '8/6r1/8/5pR1/6K1/8/5k2/8 w - - 0 1', lans: ['Kg4-h4'],
        note: 'The older reach (Earlier rules) goes from f2 over f3 to f4, so royal refuses the step Kg4-f4 (intercept, via-royal, counts for royal).' };
    }
    if (power === 'Sacrifice') {
      return { template: 'royal-check', rules: white('Sacrifice'), fen: fenOf({ h1: 'K', d1: 'N', a2: 'P', d8: 'r', h8: 'k' }, 'b'), lans: ['Rd8xd1', '*K'],
        note: 'The capture on d1 checks the White king and fills the reserve; a Sacrifice does not answer the check, so it is legal only with royal off (intercept, via-royal, counts for royal).' };
    }
    const B: Partial<Record<PowerName, [Board, Partial<Rules>, string]>> = {
      Freeze: [{ h5: 'r', a7: 'p' }, white('Freeze'), 'a Freeze mark does not answer the check on h1'],
      IceWall: [{ h5: 'r', a2: 'P' }, white('IceWall'), 'an Ice Wall mark does not answer the check on h1'],
      March: [{ h5: 'r', a3: 'P' }, white('March', { marchUses: 3 }), 'the March step a3-a5 does not answer the check on h1'],
      Leap: [{ h5: 'r', a1: 'R', a2: 'P' }, white('Leap', { leapUses: 3 }), 'a Leap over a2 does not answer the check on h1'],
      Mercy: [{ a3: 'r' }, white('Mercy'), 'the Mercy king\'s two-square step to h3 lands on the rook\'s rank'],
    };
    const b = B[power];
    if (b) return { template: 'royal-check', rules: b[1], fen: fenOf({ ...KINGS, ...b[0] }, 'w'), lans: ['*K'],
      note: `${b[2]}, so the power move is legal only with royal off (intercept, via-royal, counts for royal).` };
    if (power === 'HolyLight') {
      return { template: 'royal-check', rules: white('HolyLight'), fen: fenOf({ ...KINGS, g3: 'p' }, 'w'), lans: ['Kh1-h2'],
        note: 'The Holy Light king steps onto h2, which the g3 pawn attacks; with royal off the step is legal without Holy Light too, so Holy Light no longer acts in it (intercept, act-lost).' };
    }
    return null;
  },
  'restriction-capture': (_api, hook, power) => {
    const B: Record<string, Record<string, [Board, Partial<Rules>, string]>> = {
      immune: {
        Strike: [{ c3: 'N', c6: 'g' }, white('Strike'), 'the knight Strikes the c6 guard'],
        Haste: [{ a1: 'R', a5: 'g' }, white('Haste', { hasteCaptures: true }), 'Haste copies Ra1xa5'],
        Leap: [{ a1: 'R', a2: 'P', a5: 'g' }, white('Leap', { leapUses: 3 }), 'the rook Leaps the a2 pawn onto the a5 guard'],
        Darkness: [{ a4: 'P', a5: 'g' }, white('Darkness'), 'the Darkness pawn takes the a5 guard straight ahead'],
      },
      noCapture: {
        Strike: [{ d4: 'G', d7: 'n' }, white('Strike'), 'the guard Strikes the d7 knight'],
        Haste: [{ d4: 'G', d5: 'n' }, white('Haste', { hasteCaptures: true }), 'Haste copies the guard capture Gd4xd5'],
      },
      noKingCapture: {
        Haste: [{ d2: 'L', d7: 'k' }, white('Haste', { paladinKamikaze: 'never' }), 'the paladin may take the d7 king, and Haste copies that capture'],
      },
    };
    const b = B[hook]?.[power];
    if (!b) return null;
    const board: Record<string, string> = { ...KINGS, ...b[0] };
    if (Object.values(b[0]).includes('k')) delete board.h8;
    return { template: 'restriction-capture', rules: b[1], fen: fenOf(board, 'w'), lans: ['*K'],
      note: `With ${hook} off at the test position, ${b[2]} (intercept).` };
  },
  'march-create': (_api, hook, power) => {
    const g = RANK8[hook];
    if (!g || power !== 'March') return null;
    const type = g.board.c8;
    const board: Record<string, string> = { h5: 'k', ...(Object.values(g.board).includes('K') ? {} : { h1: 'K' }), ...g.board, c6: 'P' };
    delete board.c8;
    return { template: 'march-create', rules: white('March', { marchUses: 3, promotionSet: 'anyNonKing' }), fen: fenOf(board, 'w'),
      lans: [`c6-c8=${type}!M`, '*K', g.act], note: `A counted March step promotes the c6 pawn to ${type} on c8, which then plays ${g.act} (sequence, creates-or-changes).` };
  },
  'promote-sacrifice': (_api, hook, power) => {
    if (hook !== 'promotes' || power !== 'Sacrifice') return null;
    return { template: 'promote-sacrifice', rules: white('Sacrifice'), fen: fenOf({ h1: 'K', h8: 'k', d1: 'N', d4: 'r', b7: 'P' }, 'b'),
      lans: ['Rd4xd1', 'Kh1-h2', '*K', 'b7-b8=Q', '*K', '*K'],
      note: 'The reserve holds a knight; the b7 pawn promotes, so no pawn is left for Sacrifice. With the pawn put back on b8, !S:b8=N is legal (sequence, creates-or-changes).' };
  },
  'darkness-pawn': (_api, hook, power) => {
    if (power !== 'Darkness') return null;
    if (hook === 'firstDoubleStep') {
      return { template: 'darkness-pawn', rules: white('Darkness'), fen: fenOf({ ...KINGS, b2: 'P' }, 'w'), lans: ['*K'],
        note: 'A Darkness pawn has no double first step; with Darkness off b2-b4 is legal (intercept).' };
    }
    if (hook === 'noCapture' || hook === 'noKingCapture') {
      const board: Board = hook === 'noCapture' ? { e1: 'K', h8: 'k', d3: 'g' } : { e1: 'K', h8: 'k', a2: 'l' };
      return { template: 'darkness-pawn', rules: white('Darkness', { darknessKingStep2: true, darknessKingStepSafe: true }), fen: fenOf(board, 'w'), lans: ['*K'],
        note: `The Darkness king's safe two-square step Ke1-e3 may not pass a square an enemy attacks; with ${hook} off the ${hook === 'noCapture' ? 'guard' : 'paladin'} attacks e2, so the generator drops the step (intercept).` };
    }
    if (hook === 'promotes') {
      return { template: 'darkness-pawn', rules: white('Darkness'), fen: fenOf({ ...KINGS, b7: 'P' }, 'w'), lans: ['b7-a8=Q'],
        note: 'A Darkness pawn steps diagonally, here onto its last rank, and promotes (co-move).' };
    }
    return null;
  },
  'march-shoved': (_api, hook, power) => {
    if (hook !== 'shove' || power !== 'March') return null;
    return { template: 'march-shoved', rules: white('March', { marchUses: 3 }), fen: fenOf({ h1: 'K', h5: 'k', c6: 'P', b8: 'o' }, 'w'),
      lans: ['c6-c8=Q!M', 'Ob8>c8-d8'],
      note: 'A counted March step promotes on c8; the ogre shoves the new queen along the last rank, which it may not do to a pawn (sequence, creates-or-changes).' };
  },
  'type-put-back': (_api, hook, power) => {
    // A power changes a piece's type in play; with the old type put back, the restriction hook's rejection changes.
    const B: Record<string, Partial<Record<PowerName, Omit<Setup, 'template'>>>> = {
      noCapture: {
        Sacrifice: { rules: white('Sacrifice', { guardCaptures: 'pawns' }), fen: fenOf({ ...KINGS, d4: 'P', a5: 'N', b7: 'n', e5: 'g' }, 'b'),
          lans: ['Nb7xa5', '!S:d4=N', '*K'], note: 'Under guardCaptures "pawns" the e5 guard may take a pawn, not the knight that Sacrifice made on d4; with the pawn put back, Ge5xd4 is legal (sequence, creates-or-changes).' },
        March: { rules: white('March', { marchUses: 3, guardCaptures: 'pawns' }), fen: fenOf({ h1: 'K', h5: 'k', c6: 'P', d8: 'g' }, 'w'),
          lans: ['c6-c8=Q!M', '*K'], note: 'Under guardCaptures "pawns" the d8 guard may take a pawn, not the queen that the March step made on c8; with the pawn put back, Gd8xc8 is legal (sequence, creates-or-changes).' },
      },
      immune: {
        March: { rules: white('March', { marchUses: 3, promotionSet: 'anyNonKing' }), fen: fenOf({ h1: 'K', h5: 'k', c6: 'P', d6: 'n' }, 'w'),
          lans: ['c6-c8=G!M', '*K'], note: 'The March step promotes to a guard on c8, which the d6 knight may not take; with the pawn put back, Nd6xc8 is legal (sequence, creates-or-changes).' },
      },
      noKingCapture: {
        Sacrifice: { rules: white('Sacrifice', { paladinKamikaze: 'never' }), fen: fenOf({ h1: 'K', e6: 'k', d4: 'P', a5: 'L', b7: 'n' }, 'b'),
          lans: ['Nb7xa5', '!S:d4=L', 'Ke6-e5', '*K'], note: 'Sacrifice makes a paladin on d4, which may not take the e5 king; with the pawn put back, the pawn takes the king (sequence, creates-or-changes; a king capture).' },
      },
    };
    const b = B[hook]?.[power];
    return b ? { template: 'type-put-back', ...b } : null;
  },
  'restriction-king-safety': (_api, hook, power) => {
    if (!['immune', 'noCapture', 'noKingCapture'].includes(hook) || !['HolyLight', 'Darkness', 'Mercy'].includes(power)) return null;
    const mercy = power === 'Mercy';
    const extra: Record<string, Board> = {
      immune: { a1: 'R', a5: 'g' },
      noCapture: { d4: 'G', d5: 'n' },
      noKingCapture: mercy ? { a2: 'L' } : { d2: 'L', d7: 'k' },
    };
    const what: Record<string, string> = { immune: 'the rook takes the a5 guard', noCapture: 'the guard takes the d5 knight', noKingCapture: 'the paladin takes the Black king' };
    const base: Record<string, string> = mercy ? { h1: 'K', h2: 'k' } : { ...KINGS, g2: 'p' };
    const board: Record<string, string> = { ...base, ...extra[hook] };
    if (!mercy && hook === 'noKingCapture') delete board.h8;
    const rules = mercy ? both('Mercy', hook === 'noKingCapture' ? { paladinKamikaze: 'never' } : {}) : power === 'HolyLight' ? white('HolyLight') : black('Darkness');
    return { template: 'restriction-king-safety', rules, fen: fenOf(board, 'w'), lans: ['*K'],
      note: `With ${hook} off ${what[hook]}; ${power} keeps the White king out of check, so that move is ${power}'s act too (intercept through king safety).` };
  },
  'leap-zone': (_api, hook, power) => {
    if (hook !== 'zoneMode' || power !== 'Leap') return null;
    return { template: 'leap-zone', rules: white('Leap', { leapUses: 0 }), fen: fenOf({ ...KINGS, d4: 'T', d5: 'P', f6: 'n' }, 'w'), lans: ['Td4-d6'],
      note: 'From the capital the templar moves as a queen, and an always-on Leap carries that ray over the own d5 pawn (co-move).' };
  },
};

/**
 * Search rows: lines that the seeded random search over short prefixes found and that no template
 * gives, frozen as data. The one search find (zoneMode x Strike) is not used: it is a twin hidden by a
 * check (see the slice report), so this table is empty.
 */
export const SEARCH_ROWS: Readonly<Record<string, Setup>> = {};

/**
 * The family pairs that the 202-set covers (regrade-covered.json, 2026-12-06) and that the repaired
 * verdict still covers (regrade2, 2026-12-07): the store converts their stored witness. Four left at the
 * repair of the always-on act (via-royal for every class): firstDoubleStep x HolyLight and x Mercy,
 * jumpsFriends x HolyLight, zoneMode x HolyLight. The last two now come from the `shelter` template.
 */
export const WITNESS_PAIRS: readonly string[] = [
  'hook:afterCaptureStep|power:HolyLight',
  'hook:afterCaptureStep|power:Mercy',
  'hook:chain|power:HolyLight',
  'hook:chain|power:Mercy',
  'hook:firstDoubleStep|power:Freeze',
  'hook:firstDoubleStep|power:Haste',
  'hook:jumpsFriends|power:Haste',
  'hook:kingSwap|power:Haste',
  'hook:lob|power:HolyLight',
  'hook:lob|power:Mercy',
  'hook:promotes|power:Freeze',
  'hook:promotes|power:Haste',
  'hook:promotes|power:HolyLight',
  'hook:promotes|power:March',
  'hook:royal|power:Darkness',
  'hook:royal|power:Flight',
  'hook:royal|power:Haste',
  'hook:royal|power:Strike',
  'hook:selfRemove|power:HolyLight',
  'hook:selfRemove|power:Mercy',
  'hook:selfRemove|power:Strike',
  'hook:shot|power:HolyLight',
  'hook:shot|power:Mercy',
  'hook:shove|power:Haste',
  'hook:swap|power:Freeze',
  'hook:swap|power:Haste',
  'hook:zoneMode|power:Haste',
  'hook:zoneMode|power:Mercy',
];

/**
 * The templates that passed only because an always-on power keeps the mover's king legal. The repaired
 * verdict tags such an act via-royal (14.5 limit 3 for every class): it counts for no pair without
 * royal, so no row of the store comes from these templates any more. Kept to name them.
 */
export const CARRIER_TEMPLATES: readonly string[] = ['king-safety', 'restriction-king-safety'];

/** The set-up of each covered pair that is not in the 202-set: a template name or `search`. Carrier templates were tried last. */
export const PLAN: Readonly<Record<string, string>> = {
  'hook:afterCaptureStep|power:Darkness': 'shelter',
  'hook:afterCaptureStep|power:Freeze': 'freeze-standing',
  'hook:afterCaptureStep|power:Haste': 'haste-copy',
  'hook:afterCaptureStep|power:IceWall': 'ward-standing',
  'hook:afterCaptureStep|power:Sacrifice': 'sacrifice-create',
  'hook:chain|power:Darkness': 'shelter',
  'hook:chain|power:Freeze': 'freeze-standing',
  'hook:chain|power:Haste': 'haste-copy',
  'hook:chain|power:IceWall': 'ward-standing',
  'hook:chain|power:March': 'march-create',
  'hook:chain|power:Sacrifice': 'sacrifice-create',
  'hook:firstDoubleStep|power:Darkness': 'darkness-pawn',
  'hook:firstDoubleStep|power:Sacrifice': 'sacrifice-create',
  'hook:immune|power:Darkness': 'restriction-capture',
  'hook:immune|power:Haste': 'restriction-capture',
  'hook:immune|power:Leap': 'restriction-capture',
  'hook:immune|power:March': 'type-put-back',
  'hook:immune|power:Strike': 'restriction-capture',
  'hook:jumpsFriends|power:Darkness': 'shelter',
  'hook:jumpsFriends|power:Freeze': 'freeze-standing',
  'hook:jumpsFriends|power:HolyLight': 'shelter',
  'hook:jumpsFriends|power:IceWall': 'ward-standing',
  'hook:jumpsFriends|power:March': 'march-create',
  'hook:jumpsFriends|power:Mercy': 'shelter',
  'hook:jumpsFriends|power:Sacrifice': 'sacrifice-create',
  'hook:kingSwap|power:Freeze': 'freeze-standing',
  'hook:kingSwap|power:March': 'march-create',
  'hook:kingSwap|power:Sacrifice': 'sacrifice-create',
  'hook:lob|power:Darkness': 'shelter',
  'hook:lob|power:Freeze': 'freeze-standing',
  'hook:lob|power:Haste': 'haste-copy',
  'hook:lob|power:IceWall': 'ward-standing',
  'hook:lob|power:Sacrifice': 'sacrifice-create',
  'hook:noCapture|power:Darkness': 'darkness-pawn',
  'hook:noCapture|power:Haste': 'restriction-capture',
  'hook:noCapture|power:March': 'type-put-back',
  'hook:noCapture|power:Sacrifice': 'type-put-back',
  'hook:noCapture|power:Strike': 'restriction-capture',
  'hook:noKingCapture|power:Haste': 'restriction-capture',
  'hook:noKingCapture|power:Sacrifice': 'type-put-back',
  'hook:promotes|power:Darkness': 'darkness-pawn',
  'hook:promotes|power:DeathTouch': 'promote-create',
  'hook:promotes|power:Flight': 'promote-create',
  'hook:promotes|power:IceWall': 'ward-standing',
  'hook:promotes|power:Leap': 'promote-create',
  'hook:promotes|power:Mercy': 'shelter',
  'hook:promotes|power:Sacrifice': 'promote-sacrifice',
  'hook:promotes|power:Strike': 'promote-create',
  'hook:royal|power:DeathTouch': 'royal-check',
  'hook:royal|power:Freeze': 'royal-check',
  'hook:royal|power:HolyLight': 'royal-check',
  'hook:royal|power:IceWall': 'royal-check',
  'hook:royal|power:Leap': 'royal-check',
  'hook:royal|power:March': 'royal-check',
  'hook:royal|power:Mercy': 'royal-check',
  'hook:royal|power:Sacrifice': 'royal-check',
  'hook:selfRemove|power:Darkness': 'shelter',
  'hook:selfRemove|power:Freeze': 'freeze-standing',
  'hook:selfRemove|power:Haste': 'haste-unflagged',
  'hook:selfRemove|power:IceWall': 'ward-standing',
  'hook:selfRemove|power:March': 'march-create',
  'hook:selfRemove|power:Sacrifice': 'sacrifice-create',
  'hook:shot|power:Darkness': 'shelter',
  'hook:shot|power:Freeze': 'freeze-standing',
  'hook:shot|power:Haste': 'haste-copy',
  'hook:shot|power:IceWall': 'ward-standing',
  'hook:shot|power:March': 'march-create',
  'hook:shot|power:Sacrifice': 'sacrifice-create',
  'hook:shove|power:Freeze': 'freeze-standing',
  'hook:shove|power:March': 'march-shoved',
  'hook:shove|power:Sacrifice': 'sacrifice-create',
  'hook:swap|power:March': 'march-create',
  'hook:swap|power:Sacrifice': 'sacrifice-create',
  'hook:zoneMode|power:Darkness': 'shelter',
  'hook:zoneMode|power:Freeze': 'freeze-standing',
  'hook:zoneMode|power:HolyLight': 'shelter',
  'hook:zoneMode|power:IceWall': 'ward-standing',
  'hook:zoneMode|power:Leap': 'leap-zone',
  'hook:zoneMode|power:Sacrifice': 'sacrifice-create',
};

// --- Build ------------------------------------------------------------------------------------------

/** The scenario of a set-up: every move must be legal; `*K` is resolved to the mover's first king move. */
export function scenarioOf(api: Api, s: Setup): CausalScenario {
  api.setRules(JSON.parse(JSON.stringify(s.rules)));
  let pos: Position = api.fromFen(s.fen);
  const moves: MoveJson[] = [];
  for (const l of s.lans) {
    const legal = api.legalMoves(pos);
    const k = api.findKing(pos.board, pos.turn);
    const m = l === '*K' ? legal.find(x => x.from === k && !x.power && !x.pass) : legal.find(x => api.toLan(pos, x) === l);
    if (!m) throw new Error(`${s.template}: ${l} is not legal in ${api.toFen(pos)}`);
    moves.push(moveToJson(m));
    pos = api.makeMove(pos, m);
  }
  return { rules: s.rules, fen: s.fen, prefix: moves.slice(0, -1), test: moves[moves.length - 1] };
}

/** The set-up that `PLAN` names for a pair. */
export function setupOf(api: Api, pair: string): Setup {
  const how = PLAN[pair];
  if (!how) throw new Error(`no plan for ${pair}`);
  if (how === 'search') return SEARCH_ROWS[pair];
  const { items } = pairOfId(pair);
  const s = TEMPLATES[how](api, items[0].id, items[1].id as PowerName);
  if (!s) throw new Error(`${how} builds nothing for ${pair}`);
  return s;
}

/** The family's pairs: hook x power, without `nextToKing`, in universe order. */
export function familyPairs(api: Pick<Api, 'POWERS_LIST'>): string[] {
  return HOOKS.filter(h => h !== 'nextToKing').flatMap(h => api.POWERS_LIST.map(p => `hook:${h}|power:${p.id}`));
}

export interface StoreRow { pair: string; source: string; scenario: CausalScenario; class: string; direction: string; tags: string[] }
export interface Store { family: 'HxP'; rows: StoreRow[] }

/**
 * Check one scenario: covered for exactly this pair. The hook switch limits (hook-off.ts
 * `switchUnknown`) act inside `causalVerdict` on a superset of the paths this builder read (the power,
 * ordinary, sequence; also attack and status), so a limited hit no longer counts there and this builder
 * keeps no guard of its own. Returns the record or the reason it fails.
 */
export function checkRow(api: Api, pair: string, sc: CausalScenario, hookOff: HookOffProvider): { ok: true; v: CausalVerdict } | { ok: false; why: string; v?: CausalVerdict } {
  const { items } = pairOfId(pair);
  const v = causalVerdict(api, sc, items[0], items[1], { hookOff });
  if (!v.covered) return { ok: false, why: `${v.unknown ? 'unknown' : 'not covered'}: ${[...new Set(v.hits.flatMap(h => h.tags))].join(', ') || 'no hit'}`, v };
  return { ok: true, v };
}

/**
 * The store: one row per covered pair of the family, sorted by pair id. Rows of the 202-set come from
 * their stored witness (`fromWitness`), the others from `PLAN`. Throws when a row does not verify.
 */
export function buildStore(api: Api, hookOff: HookOffProvider): Store {
  const family = new Set(familyPairs(api));
  const rows: StoreRow[] = [];
  const stored = new Map(readWitnesses().filter(w => family.has(w.pair) && WITNESS_PAIRS.includes(w.pair)).map(w => [w.pair, w]));
  if (stored.size !== WITNESS_PAIRS.length) throw new Error(`the witness store holds ${stored.size} of the ${WITNESS_PAIRS.length} witness pairs`);
  for (const pair of [...family].sort()) {
    let sc: CausalScenario, source: string;
    const w = stored.get(pair);
    if (w) { sc = fromWitness(w.scenario, w.plyIndex); source = 'witness'; }
    else if (PLAN[pair]) { const s = setupOf(api, pair); sc = scenarioOf(api, s); source = s.template; }
    else continue;
    const r = checkRow(api, pair, sc, hookOff);
    if (!r.ok) throw new Error(`${pair} (${source}): ${r.why}`);
    const win = r.v.hits.find(h => h.counts)!;
    rows.push({ pair, source, scenario: sc, class: win.class, direction: win.direction, tags: [...win.tags, ...(win.subTag && !win.tags.includes(win.subTag) ? [win.subTag] : [])] });
  }
  return { family: 'HxP', rows };
}

/** The store file's text: one row per line, canonical key order. */
export function storeText(store: Store): string {
  const sortKeys = (x: unknown): unknown => Array.isArray(x) ? x.map(sortKeys)
    : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sortKeys((x as Record<string, unknown>)[k])])) : x;
  return `{"family":"HxP","rows":[\n${store.rows.map(r => JSON.stringify(sortKeys(r))).join(',\n')}\n]}\n`;
}

// --- The rest of the family: claimed empty and unknown -----------------------------------------------

/** A group claim: no class of 14.5 is reachable for any pair it names (engine lines of src/rules/engine.ts at this head). */
export interface EmptyClaim { group: string; pairs: string[]; argument: string }

const hp = (hooks: readonly string[], powers: readonly string[]): string[] => hooks.flatMap(h => powers.map(p => `hook:${h}|power:${p}`));
const ALL_POWERS = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap', 'HolyLight', 'Mercy', 'DeathTouch', 'Darkness'];

/** Shared steps of the arguments below. */
const NO_CARRIER = 'A move hook fires only in an untagged move or a Haste/Rage/Rally copy or a Control/Mimic lend (detect-hooks.ts isCarrier); promotes and selfRemove read their own fields, which this power\'s moves never set. So no hook acts in the power\'s own move: no co-move.';
const RESTRICTION_Y = 'Restriction as Y: its rejection set is "legal with the hook off" minus "legal with it on" (causal.ts compare step 4). The hook\'s switch only adds captures that canCapture refuses with the hook on (engine.ts 447-449, 464: a non-king taking a guard, a guard taking, a paladin taking a king) and only adds attacks, so every rejected move is such a capture. A hit needs that move legal with the hook on in the other world. The intercept world has the same board, and canCapture reads only piece types and rule keys, none of them the power\'s; the sequence world puts S back, and this power\'s S never changes a piece type (a mark, a relocation or nothing). So the move is refused in both worlds.';

export const CLAIMED_EMPTY: readonly EmptyClaim[] = [
  {
    group: 'onePerArmy x every power',
    pairs: hp(['onePerArmy'], ALL_POWERS),
    argument: 'The in-play part of onePerArmy is one test in the Morph and MorphB filter (engine.ts 1954); its draw part runs only in set-up (setup.ts POOL), which a 14.2 scenario never runs. A restriction never acts in an executed move (14.4) and is never X of a sequence. As X: its switch adds only Morph or MorphB moves; these play a card that is no item of the pair, so causal.ts thirdCardMove (272-275) keeps them out of every candidate (ownAct, 278-280). As Y: every rejected move is such a card move, and compare step 4 skips a rejected move that plays a third card (causal.ts 499, 508, 512). setRules refuses a hand beside a spendable power (rules.ts 852), so only an always-on power can sit beside a Morph hand, and the card rule above still holds. Probe: HolyLight with a Morph hand and a beast on the board (the White king in a pawn check, so every White move is a Holy Light act): no hit in any class.',
  },
  {
    group: 'immune, noCapture, noKingCapture x powers that neither take nor change a piece type',
    pairs: [...hp(['immune'], ['Freeze', 'IceWall', 'Flight', 'Sacrifice', 'DeathTouch']), ...hp(['noCapture'], ['Freeze', 'IceWall', 'Flight', 'Leap', 'DeathTouch']), ...hp(['noKingCapture'], ['Freeze', 'IceWall', 'Flight', 'Strike', 'Leap', 'DeathTouch'])],
    argument: `${RESTRICTION_Y} Sacrifice changes a type (pawn to piece) but never makes or removes a guard (returnable, engine.ts 423) and both the made piece and the pawn are non-kings, so for immune the move stays refused. As X: the switch adds only the canCapture captures above and attacks. None of these powers has an own move that is such a capture: Freeze and Ice Wall mark (1631-1639), Flight lands on empty squares (1686-1701), Sacrifice changes a pawn in place (1702-1721), Death Touch is the king's own shot (858-878; the king may take a guard under every rule), counted Leap moves rooks, bishops and queens and never takes a king (1745-1771), always-on Leap is the slider walk (727-736), and Strike never takes a king (1641-1674, typeOf(v) !== K). None of these generators reads an attack (unlike Haste's hasteNoCheck or the Darkness king's safe step, which are covered apart), so the added attacks change only king safety, so a changed move is pseudo-legal in both worlds (via-royal, blocked). makeMove (1210) does not read the three keys. Pairs whose power takes (Strike, Haste, Leap with immune, Darkness), or changes a type with a capturable result (Sacrifice with noCapture and noKingCapture, March), or keeps a king legal (Holy Light, Mercy, Darkness) are covered or listed apart.`,
  },
  {
    group: 'IceWall x hooks whose act takes nothing',
    pairs: hp(['firstDoubleStep', 'swap', 'kingSwap', 'shove'], ['IceWall']),
    argument: `${NO_CARRIER} A ward blocks only a capture of the warded piece (filterMarks, engine.ts 2046) and changes no attack (2026-2030); the acts of these four hooks capture nothing (detect-hooks.ts: captures empty for firstDoubleStep and shove, a swap has none). So Ice Wall off at the test position (powerOff clears the mark and the free move, which is tempo) changes none of their moves, not even their legality. The hooks' switches change no ward move: the ward is offered for every own non-king piece (1631-1639), and none of the four switches changes attacks, so even via-royal cannot occur. Sequences: Ice Wall writes a mark, which again touches only captures; these hooks only relocate pieces (relocates, never counted).`,
  },
  {
    group: 'Flight x every hook but royal and promotes',
    pairs: hp(['firstDoubleStep', 'shot', 'jumpsFriends', 'selfRemove', 'swap', 'kingSwap', 'chain', 'shove', 'lob', 'afterCaptureStep', 'zoneMode'], ['Flight']),
    argument: `${NO_CARRIER} Flight's only state is the spent use (powerOff), which nothing but Flight's own moves read, so Flight off changes no hook move. The Flight generator (engine.ts 1686-1701) reads the board, the side, the king and pawn types and guardMayLand, none of which a hook switch changes; so a hook off changes a Flight move only through king safety (pseudo-legal in both worlds: via-royal, blocked). A Flight move changes no piece byte (relocates); among these hooks only promotes makes a new piece (covered apart), so no sequence counts. Restrictions with Flight are in the restriction group.`,
  },
  {
    group: 'Leap x hooks with no piece that Leap moves',
    pairs: hp(['firstDoubleStep', 'shot', 'jumpsFriends', 'selfRemove', 'swap', 'kingSwap', 'chain', 'shove', 'lob', 'afterCaptureStep'], ['Leap']),
    argument: `${NO_CARRIER} An always-on Leap act is a rook, bishop or queen move over an own pawn (slider, engine.ts 727-736); the only hooked piece on that walk is the capital templar (zoneMode, covered apart). Leap only adds attacks (isAttacked 1489-1491), so it never makes another move legal and no other move is its act. Leap off: its only state is the spent use, and its attack changes only king safety (via-royal). A hook off: the Leap moves (1745-1771, 727-736) read the board, the types R, B, Q, P and canCapture for those attackers, which no hook switch here changes; so only king safety (via-royal). Leap moves and these hooks' moves only relocate or remove pieces, so no sequence counts.`,
  },
  {
    group: 'DeathTouch x move hooks but promotes',
    pairs: hp(['firstDoubleStep', 'shot', 'jumpsFriends', 'selfRemove', 'swap', 'kingSwap', 'chain', 'shove', 'lob', 'afterCaptureStep', 'zoneMode'], ['DeathTouch']),
    argument: `${NO_CARRIER} Death Touch acts only in its king's own shots (engine.ts 858-878): its quiet steps are the plain king's, and with the power off a shot is not legal; its attack set is the plain king's plus the reach (1407-1417), so it never makes another move legal, and makeMove gives no other move a different result. A king move is no act of these hooks (kingSwap is the maester's move). Death Touch off changes only attacks, so a hook move changes only in legality (via-royal). A hook off: the shot reads the board and canCapture(K, victim), which no hook switch changes (a king may take a guard and is no paladin), so only king safety (via-royal). A shot removes a piece (relocates); these hooks make no new piece (promotes is covered apart), so no sequence counts.`,
  },
  {
    group: 'Strike x hooks whose ordinary moves never decide a Strike offer',
    // swap and shove left the claim at the refuter review (2026-12-07): see UNKNOWN.
    pairs: hp(['jumpsFriends', 'kingSwap', 'chain', 'lob', 'afterCaptureStep'], ['Strike']),
    argument: `${NO_CARRIER} Strike's only state is the spent use. The Strike generator (engine.ts 1641-1674) reads the ordinary moves only through STRIKE_REACH (markOrdinaryStrikeEffects, 1576-1587), which skips swaps and shoves and marks only quiet moves and single captures that land on or stay at the victim. These switches remove only moves that it skips or that a queen walk from the same square cannot reach: a paladin square beyond a friend (the walk stops at the first piece), a chain of two or more captures, a lob beyond its screen, a reaver capture with its step. So the Strike offers are the same in both worlds and only king safety can differ (via-royal). A Strike move relocates or removes (a guard's spent bit is the only byte it makes, and only noCapture reads it). No sequence counts.`,
  },
];

/** The pairs neither covered nor claimed empty, each with what was tried. */
export const UNKNOWN: Readonly<Record<string, string>> = {
  'hook:shove|power:Strike': 'claim refuted only through the carried-byte defect; not re-reviewed',
  'hook:swap|power:Strike': 'claim refuted only through the carried-byte defect; not re-reviewed',
  'hook:firstDoubleStep|power:Strike': 'Only twin hits: with the double step off, Strike offers the same b2-b4 (hook-off.ts limit "twin"). A search find of the same shape with the home twin hidden by a check exists for zoneMode x Strike and was not used (see the report).',
  'hook:shot|power:Strike': 'Only twin hits (strikeMode capture: with shots off Strike offers the same stationary capture) and via-royal hits in 5,493 random trials.',
  'hook:zoneMode|power:Strike': 'The search found a hit (zoneMode -> Strike only-off Td4-f4!) whose home twin is illegal by a check (a hidden twin); the repaired verdict compares twins on pseudo-legal moves too and blocks it (twin). Otherwise only twin hits (hook-off.ts limit "twin").',
  'hook:firstDoubleStep|power:March': 'Always-on March hits the switch limit (firstDoubleStep coupled, unknown). Counted March: no hit in 13,572 + 6,456 random trials (relocates only); no structural argument written.',
  'hook:lob|power:March': 'March makes no catapult (PROMOTIONS has no C); a March-made piece as a lob screen or victim gives the same move and result. No hit in 6,892 trials; no argument written.',
  'hook:afterCaptureStep|power:March': 'March makes no reaver (PROMOTIONS has no V); as a victim the made piece gives the same move and result. No hit in 5,361 trials (relocates only); no argument written.',
  'hook:zoneMode|power:March': 'March makes no templar and cannot reach the capital with a new piece. No hit in 4,516 trials; no argument written.',
  'hook:noKingCapture|power:March': 'Only via-royal hits (115). The put-back route of Sacrifice does not apply: a March promotion puts back a pawn on its last rank, which takes nothing; not written as a claim.',
  'hook:noKingCapture|power:Mercy': 'Only via-royal hits (5,598 in 6,924 trials); the king-capture carrier set-up that works for Holy Light and Darkness gives no hit with two Mercy kings side by side.',
  'hook:firstDoubleStep|power:HolyLight': 'The stored witness of the 202-set was a co-move whose power act passes only through king safety: via-royal after the repair (14.5 limit 3). Rerun 2026-12-07: every template of this builder, none covers the pair; this builder keeps no random search in the repo, so no search ran.',
  'hook:firstDoubleStep|power:Mercy': 'The stored witness of the 202-set was a co-move whose power act passes only through king safety: via-royal after the repair (14.5 limit 3). Rerun 2026-12-07: every template of this builder, none covers the pair; this builder keeps no random search in the repo, so no search ran.',
  'hook:immune|power:HolyLight': 'The carrier row (restriction-king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:immune|power:Mercy': 'The carrier row (restriction-king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:kingSwap|power:Darkness': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:kingSwap|power:HolyLight': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:kingSwap|power:Mercy': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:noCapture|power:HolyLight': 'The carrier row (restriction-king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:noCapture|power:Mercy': 'The carrier row (restriction-king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:noKingCapture|power:Darkness': 'The carrier row (restriction-king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:noKingCapture|power:HolyLight': 'The carrier row (restriction-king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:shove|power:Darkness': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:shove|power:HolyLight': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:shove|power:Mercy': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:swap|power:Darkness': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:swap|power:HolyLight': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
  'hook:swap|power:Mercy': 'The carrier row (king-safety) left at the repair of the always-on act: the power reaches the move only through king safety (via-royal, 14.5 limit 3), which counts for no pair without royal. Rerun 2026-12-07: every template of this builder, none covers the pair (results in repair-regrade.md); this builder keeps no random search in the repo, so no search ran.',
};

/** The slice record: covered (the store), claimed empty, unknown; the three lists partition the family. */
export function slice(api: Pick<Api, 'POWERS_LIST'>): { covered: string[]; claimedEmpty: EmptyClaim[]; unknown: { pair: string; reason: string }[] } {
  const covered = [...WITNESS_PAIRS, ...Object.keys(PLAN)].sort();
  const all = familyPairs(api), seen = new Map<string, string>();
  const mark = (p: string, where: string) => { if (seen.has(p)) throw new Error(`${p} is in ${seen.get(p)} and ${where}`); seen.set(p, where); };
  covered.forEach(p => mark(p, 'covered'));
  CLAIMED_EMPTY.forEach(g => g.pairs.forEach(p => mark(p, g.group)));
  Object.keys(UNKNOWN).forEach(p => mark(p, 'unknown'));
  const missing = all.filter(p => !seen.has(p)), extra = [...seen.keys()].filter(p => !all.includes(p));
  if (missing.length || extra.length) throw new Error(`not a partition: missing ${missing.join(', ')}; extra ${extra.join(', ')}`);
  return { covered, claimedEmpty: CLAIMED_EMPTY.map(g => ({ ...g, pairs: [...g.pairs] })), unknown: Object.entries(UNKNOWN).map(([pair, reason]) => ({ pair, reason })) };
}
