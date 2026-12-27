/**
 * The Learn campaign: the 20 teaching puzzles in order, in 3 acts, and the hint for the next action.
 * The data part has no DOM and no storage. The progress store is in ./campaign-store.ts.
 * The design source is the teaching campaign of 20 puzzles (lane F1); src/puzzles/teaching-pack.test.ts
 * proves each puzzle and each trap with the engine.
 */
import type { Game } from '../game';
import { TAG_POWER, sqName, type CardName, type Move, type Position } from '../rules/engine';
import { TEACHING_PACK } from './teaching-pack';
import type { TacticPuzzle } from './types';

export interface CampaignAct {
  /** 1, 2 or 3. */
  n: 1 | 2 | 3;
  title: string;
  /** The campaign index of the first and the last puzzle of the act (from 0). */
  first: number;
  last: number;
}

export const CAMPAIGN_ACTS: readonly CampaignAct[] = [
  { n: 1, title: 'The new pieces', first: 0, last: 5 },
  { n: 2, title: 'The six Kings', first: 6, last: 11 },
  { n: 3, title: 'The cards', first: 12, last: 19 },
];

export interface CampaignStep {
  puzzle: TacticPuzzle;
  act: 1 | 2 | 3;
  /** The one-line goal: the puzzle's prompt, or a shorter form of it (12 words and 55 characters at most: one line on a 375 px phone, which tools/verify-learn.mjs checks). */
  goal: string;
  /** The line that the player sees after the solve (48 characters at most). */
  cheer: string;
  /** The natural wrong first action (engine notation) and what the board shows after it. It is legal and does not win. */
  trap: { lan: string; why: string };
}

/** The natural wrong try of each puzzle, by the puzzle id (from the F1 design file). */
const TRAPS: Readonly<Record<string, CampaignStep['trap']>> = {
  'tc-a1-archer-arrow-over-the-wall': { lan: 'Rh1xh6', why: 'The pawn on g7 captures the Rook.' },
  'tc-a2-beast-three-in-a-row': { lan: 'Sd4xe5xf6', why: 'The Beast stops 1 capture too early. It gives check only next to the King.' },
  'tc-a3-ogre-the-push': { lan: 'Of7-g8', why: 'The Ogre gives check, but no piece protects it. The King captures it.' },
  'tc-a4-paladin-the-last-ride': { lan: 'Rb8xe8', why: 'The King captures the Rook. A Paladin gives no check, so it cannot protect e8.' },
  'tc-a5-guard-the-shield-that-stays': { lan: 'Re1-e5', why: 'The Rook blocks the check, but the Bishop captures it.' },
  'tc-a6-maester-trade-places': { lan: 'Bb1xh7', why: 'The King captures the Bishop.' },
  'tc-k1-spirit-safe-by-the-king': { lan: 'Qa4-c4', why: 'The Queen gives check, but the King moves to h8.' },
  'tc-k2-shadow-the-king-hunts': { lan: 'Ke5-e4', why: 'Your King moves away from the enemy King. He gives no check.' },
  'tc-k3-flame-two-jumps': { lan: 'Ne4-g5', why: 'You moved the Knight once. Haste lets it move twice.' },
  'tc-k4-frost-wall-of-ice': { lan: 'Qh5xf7', why: 'No Ice Wall protects the Queen. The King captures it.' },
  'tc-k5-earth-the-long-march': { lan: 'e6-e8=R', why: 'The Rook gives check, but the King escapes to f7.' },
  'tc-k6-sky-from-the-sky': { lan: 'Bh7-g6', why: 'The Bishop attacks f7, but the pawn captures it.' },
  'tc-c1-burn-fire-in-the-centre': { lan: 'Ng6-e7', why: 'The Knight gives check, but the King moves away. The black Queen stays on the board.' },
  'tc-c2-sky-lift-trade-in-the-air': { lan: 'Rh5-e5', why: 'The Rook gives check, but Black blocks on e7.' },
  'tc-c3-hop-one-hop': { lan: 'Qh1xh7', why: 'No piece protects the Queen on h7. The King captures it.' },
  'tc-c4-control-borrowed-move': { lan: 'Rd3-d8', why: 'The Rook gives check, but the Queen on a8 captures it.' },
  'tc-c5-mimic-the-archer-flies': { lan: 'Ac1-d2', why: 'The Archer moves only 1 square. Use Mimic first.' },
  'tc-c6-salvation-sacrifice-return-and-rise': { lan: '!S:f6=B', why: 'The new Bishop gives no check while the King is on g8. The Rook must come first.' },
  'tc-c7-strike-freeze-strike-then-freeze': { lan: 'Ra1-h1', why: 'The Rook is on h1, but the Bishop on b7 captures it.' },
  'tc-c8-firewall-flight-wall-of-fire': { lan: 'Rf1-f8', why: 'The Rook gives check, but the King escapes to e7.' },
};

/**
 * A shorter goal where the puzzle's prompt takes two lines in the narrator of a 375 px phone. The prompt stays as it
 * is in the teaching pack (the Daily sets use it too).
 */
const SHORT_GOALS: Readonly<Record<string, string>> = {
  'tc-a1-archer-arrow-over-the-wall': 'Mate in 1. Shoot 2 diagonally forward.',
  'tc-a2-beast-three-in-a-row': 'Mate in 1. A Beast can capture up to 3 times.',
  'tc-a3-ogre-the-push': 'Mate in 1. Push a Guard and follow.',
  'tc-a4-paladin-the-last-ride': 'Mate in 1. Paladins jump friendly pieces.',
  'tc-a6-maester-trade-places': 'Mate in 1. Maesters swap with friendly neighbours.',
  'tc-k2-shadow-the-king-hunts': 'Mate in 1. Death Touch checks 2 ahead.',
  'tc-c3-hop-one-hop': 'Mate in 1. Hop lets your Queen jump 1 piece.',
  'tc-c4-control-borrowed-move': 'Mate in 1. Copy the adjacent Bishop.',
  'tc-c5-mimic-the-archer-flies': 'Mate in 1. Mimic your Bishop.',
  'tc-c7-strike-freeze-strike-then-freeze': 'Mate in 2. Strike, then Freeze.',
  'tc-c8-firewall-flight-wall-of-fire': 'Mate in 2. Flight, then Firewall.',
};

const actAt = (index: number): CampaignAct => CAMPAIGN_ACTS.find(a => index >= a.first && index <= a.last)!;

/** The 20 puzzles in play order: the teaching pack order. */
export const CAMPAIGN: readonly CampaignStep[] = TEACHING_PACK.map((puzzle, i) => ({
  puzzle, act: actAt(i).n, goal: SHORT_GOALS[puzzle.id] ?? puzzle.prompt, cheer: puzzle.explanation, trap: TRAPS[puzzle.id],
}));

/** The puzzle ids in play order. */
export const CAMPAIGN_IDS: readonly string[] = CAMPAIGN.map(s => s.puzzle.id);

/** The campaign index of a puzzle id (from 0), or -1. */
export const campaignIndexOf = (id: string): number => CAMPAIGN_IDS.indexOf(id);

/** The act of a campaign index (from 0), or undefined out of range. */
export const actOf = (index: number): CampaignAct | undefined => CAMPAIGN_ACTS.find(a => index >= a.first && index <= a.last);

/**
 * A hint: the squares to show for the next action of the solver.
 * - `squares`: the moving piece's square, then its target square (a capture, a push, a trade or a landing).
 *   A mark (Freeze, Ice Wall), a Sacrifice and a returned piece give one square. Firewall gives none.
 * - `card`: the engine name of the card to play (`Rules.hands`), when the action plays a card.
 * - `power`: true when the action uses the King's power.
 */
export interface PuzzleHint {
  squares: string[];
  card?: CardName;
  power?: boolean;
  text?: never;
}

/** The squares of one action. */
function hintSquares(m: Move): number[] {
  if (m.power === 'firewall' || m.pass) return [];
  if (m.drop !== undefined || m.from === m.to && !m.captures.length) return [m.to];
  const target = m.shove ? m.shove.from : m.to === m.from ? m.captures[0] : m.to;
  return target === m.from ? [m.from] : [m.from, target];
}

/** The actions of a turn that the player builds but has not ended (src/interface/play/turn.ts `DraftTurn` fits it). */
export interface StagedTurn {
  readonly steps: readonly { before: Position; move: Move }[];
  /** The position after the steps. */
  readonly now: Position;
}

/**
 * The hint for the next action of the solver on `game` (a game from `puzzleGame(p)`, with the moves played).
 * `draft`: the actions of the open turn that are not in the game yet (a Haste first move, a free mark).
 * It reads the game history, the draft steps and the written line (`p.solutionLans`), and works at each
 * point of a turn of two actions and of a puzzle of two turns. It returns null in three cases:
 * - the actions so far are not the start of the written line (a wrong action is on the board);
 * - the next action of the line is the Bot's;
 * - the line is complete (the game is over).
 */
export function hintFor(p: TacticPuzzle, game: Game, draft?: StagedTurn): PuzzleHint | null {
  const ctx = game.context, staged = draft?.steps ?? [];
  const played = [...game.history.map(h => h.lan), ...staged.map(s => ctx.toLan(s.before, s.move))], line = p.solutionLans;
  if (played.length >= line.length || played.some((lan, i) => lan !== line[i])) return null;
  const solver = game.history[0]?.pos.turn ?? game.pos.turn, pos = staged.length ? draft!.now : game.pos;
  if (pos.turn !== solver) return null;
  const next = line[played.length];
  const move = (staged.length ? ctx.legalMoves(pos) : game.legal).find(m => ctx.toLan(pos, m) === next);
  if (!move) return null;
  const hint: PuzzleHint = { squares: hintSquares(move).map(sqName) };
  if (move.power) {
    const card = TAG_POWER[move.power];
    if (ctx.rules.hands?.[solver]?.includes(card)) hint.card = card;
    else hint.power = true;
  }
  return hint;
}
