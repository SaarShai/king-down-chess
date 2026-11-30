// The start-of-game pop-up of the papercraft board: each card lies face-down on the tiles (its kraft back up) and
// stands up on its hinge spring (AnimatedPaperPiece.rise) at its own delay. Face-down, as the game camera looks down
// at 56 degrees: a card that lies face-up there looks almost as tall as one that stands. It plays on a new game
// only (ply 0), never on a resumed save. A URL picks another choreography for QA (?intro=a|b|c|d):
// - a: the board as it is: every card stands at once, no animation.
// - b: Quick Wave: both back ranks, then both pawn ranks, each rank from its centre files out.
// - c: Royal Unfurl (the default, 0.43 s): Light and Dark rise together from 0.00 s. The Kings first with a short hero
//   lift, the court outward from its King (to 0.08 s), the pawns from 0.12 s to 0.20 s. No card lies flat for long.
// - d: Diagonal Folio: one diagonal sweep from a1 to h8, as a pop-up page opens.
// Pure: no three, no DOM. The view runs the plan; a tap or a move ends it (the cards stand at once).
import { colorOf, K, P, typeOf } from '../../rules/engine';

export type IntroOption = 'a' | 'b' | 'c' | 'd';
export const INTRO_OPTIONS: readonly IntroOption[] = ['a', 'b', 'c', 'd'];
/** The pop-up a new game plays with no ?intro= (Royal Unfurl: both armies at once, upright in 0.43 s). */
export const DEFAULT_INTRO: IntroOption = 'c';

/** The time a card takes from flat to upright on its hinge spring (FlapSpring size 0.24): it then quivers to rest. */
export const RISE_UPRIGHT_S = 0.233;
/** From the start of a rise to the spring's rest (the quiver tail): after it the card asks for no frames. */
export const RISE_REST_S = 1.02;

/** The choreography a URL asks for (?intro=b); the default (Royal Unfurl) for none or an unknown value. */
export function introOptionOf(search: string | null | undefined): IntroOption {
  let v: string | null = null;
  try { v = new URLSearchParams(search ?? '').get('intro'); } catch { v = null; }
  const k = (v ?? '').trim().toLowerCase();
  return (INTRO_OPTIONS as readonly string[]).includes(k) ? (k as IntroOption) : DEFAULT_INTRO;
}

/** The pop-up plays on a new game only: the first position (ply 0), not a resumed save, with motion on. */
export function introPlays(option: IntroOption, ply: number, motion = true): boolean {
  return option !== 'a' && ply === 0 && motion;
}

export interface IntroLift { square: number; at: number; until: number }
export interface IntroCue { at: number; size: number; pan: number }
export interface IntroPlan {
  option: IntroOption;
  /** Seconds from the start to each card's rise, per occupied square. Empty for 'a'. */
  delays: Map<number, number>;
  /** The hero beat (c): the card lifts off its tile from `at` and drops back at `until`. */
  lifts: IntroLift[];
  /** One soft paper flap per wave stage (not per card: the foley keeps 4 voices). */
  cues: IntroCue[];
  /** Every card stands (the last rise is upright). */
  uprightS: number;
  /** Every spring is at rest: the board draws no more frames. */
  restS: number;
}

const fileOf = (sq: number) => sq & 7, rankOf = (sq: number) => sq >> 3;
/** Files out from the centre: d and e 0, c and f 1, b and g 2, a and h 3. */
const ring = (sq: number) => Math.floor(Math.abs(fileOf(sq) - 3.5));
/** Ranks from the army's own back rank: Light counts from rank 1, Dark from rank 8 (the two armies mirror). */
const depthOf = (sq: number, value: number) => (colorOf(value) ? 7 - rankOf(sq) : rankOf(sq));
const panOf = (file: number) => +(((file - 3.5) / 3.5) * 0.6).toFixed(3);

/** The delay per square for an option; a fixed function of the position, the same on every device. */
function delaysOf(option: IntroOption, board: ArrayLike<number>): { delays: Map<number, number>; lifts: IntroLift[] } {
  const delays = new Map<number, number>(), lifts: IntroLift[] = [];
  const occupied: number[] = [];
  for (let sq = 0; sq < 64; sq++) if (board[sq]) occupied.push(sq);
  if (option === 'a' || !occupied.length) return { delays, lifts };

  if (option === 'b') {
    // Rank by rank from each back rank (the depths that hold cards, in order: a gap does not make a pause).
    const depths = [...new Set(occupied.map(sq => depthOf(sq, board[sq])))].sort((x, y) => x - y);
    const step = depths.length > 1 ? Math.min(0.42, 0.42 * 2 / depths.length) : 0;
    for (const sq of occupied) delays.set(sq, 0.04 + depths.indexOf(depthOf(sq, board[sq])) * step + ring(sq) * 0.045);
  } else if (option === 'c') {
    // Each army unfurls from its own King (a missing King: from the e-file of its back rank). Both armies keep the
    // same clock: Light and Dark rise at the same time.
    const kingOf = (c: number) => occupied.find(sq => typeOf(board[sq]) === K && colorOf(board[sq]) === c) ?? (c ? 60 : 4);
    const kings = [kingOf(0), kingOf(1)];
    for (const sq of occupied) {
      const v = board[sq], king = kings[colorOf(v)];
      const away = Math.max(Math.abs(fileOf(sq) - fileOf(king)), Math.abs(rankOf(sq) - rankOf(king)));
      if (typeOf(v) === K) { delays.set(sq, 0); lifts.push({ square: sq, at: 0.1, until: 0.28 }); }
      else if (typeOf(v) === P) delays.set(sq, 0.12 + Math.min(4, Math.abs(fileOf(sq) - fileOf(king))) * 0.02);
      else delays.set(sq, 0.02 + Math.min(5, Math.max(1, away) - 1) * 0.015);
    }
  } else {
    // a1 to h8: one diagonal a step, as a page that opens from its corner.
    for (const sq of occupied) delays.set(sq, 0.04 + (fileOf(sq) + rankOf(sq)) * 0.054);
  }
  return { delays, lifts };
}

/** The cues: the rises in 0.1 s buckets, one flap each; a bigger card (a King's beat) sounds a bigger flap. */
function cuesOf(delays: Map<number, number>, board: ArrayLike<number>): IntroCue[] {
  const buckets = new Map<number, number[]>();
  for (const [sq, d] of delays) { const b = Math.round(d / 0.1); buckets.set(b, [...(buckets.get(b) ?? []), sq]); }
  return [...buckets.entries()].sort((x, y) => x[0] - y[0]).map(([, sqs]) => {
    const at = Math.min(...sqs.map(sq => delays.get(sq)!)) + RISE_UPRIGHT_S * 0.8;   // the flap sounds as the card snaps up
    const royal = sqs.some(sq => typeOf(board[sq]) === K);
    const file = sqs.reduce((s, sq) => s + fileOf(sq), 0) / sqs.length;
    return { at: +at.toFixed(3), size: royal ? 0.42 : Math.min(0.34, 0.18 + sqs.length * 0.015), pan: panOf(file) };
  });
}

/**
 * The plan for an option on a position. scale stretches it (0.55 for the fast pace). The first card of each plan
 * rises at once (≤ 0.05 s), and the input never waits on it.
 */
export function planIntro(option: IntroOption, board: ArrayLike<number>, scale = 1): IntroPlan {
  const { delays, lifts } = delaysOf(option, board);
  const k = scale > 0 ? scale : 1;
  for (const [sq, d] of delays) delays.set(sq, +(d * k).toFixed(4));
  const scaledLifts = lifts.map(l => ({ square: l.square, at: +(l.at * k).toFixed(4), until: +(l.until * k).toFixed(4) }));
  const last = delays.size ? Math.max(...delays.values()) : 0;
  return {
    option, delays, lifts: scaledLifts, cues: cuesOf(delays, board),
    uprightS: delays.size ? +(last + RISE_UPRIGHT_S).toFixed(3) : 0,
    restS: delays.size ? +(Math.max(last + RISE_REST_S, ...scaledLifts.map(l => l.until + 0.6))).toFixed(3) : 0,
  };
}
