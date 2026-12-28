/**
 * One puzzle on a game: the start game, and the judge of each turn that the solver ends.
 * No DOM, no storage. The Daily Puzzles and Learn controllers use it.
 *
 * A line puzzle verifies the full repetition identity. A tree puzzle also verifies its authored action path.
 */
import { Game } from '../game';
import type { Color, Position, Status } from '../rules/engine';
import type { GameRules } from '../game-rules';
import { puzzleRules } from './index';
import type { PuzzleTrap, PuzzleTreeNode, TacticPuzzle } from './types';

/** A new game on the puzzle's start position, under the puzzle's rules. */
export function puzzleGame(p: TacticPuzzle): Game {
  const game = new Game(undefined, puzzleRules(p));
  game.load(game.context.fromFen(p.fen));
  return game;
}

/** The written line, cut into turns: each turn's actions and the position key after it. */
export function solutionTurns(p: TacticPuzzle): { solver: boolean; lans: string[]; key: number; identity: string }[] {
  const game = puzzleGame(p), solver = game.pos.turn, turns: { solver: boolean; lans: string[]; key: number; identity: string }[] = [];
  let open = false;
  for (const lan of p.solutionLans) {
    const mover = game.pos.turn;
    if (game.playLan([lan]) !== 1) throw new Error(`${p.id}: ${lan} is not legal`);
    if (open && turns.at(-1)!.solver === (mover === solver)) turns.at(-1)!.lans.push(lan);
    else turns.push({ solver: mover === solver, lans: [lan], key: 0, identity: '' });
    open = game.pos.turn === mover;
    if (!open) {
      const turn = turns.at(-1)!;
      turn.key = game.context.positionKey(game.pos);
      turn.identity = game.context.repetitionIdentity(game.pos);
    }
  }
  return turns;
}

/**
 * The verdict on a turn that the solver ended on `game` (a game from `puzzleGame`, with the moves played).
 * - `solved`: the turn gives the checkmate, or it reaches the puzzle's end (a draw for `only-save`, the won material).
 * - `reply`: the turn is right and the puzzle goes on: the Bot plays `lans`, then the solver has `remainingTurns`.
 *   With 0 turns the Bot's answer itself reaches the goal: the solver is stuck.
 * - `wrong`: any other turn. `trapWhy`: the turn is the puzzle's planted trap, and this is why it fails.
 */
export type TurnVerdict =
  | { kind: 'solved' }
  | { kind: 'wrong'; trapWhy?: string }
  | { kind: 'reply'; lans: readonly string[]; remainingTurns: number };

const MATE_GOALS = new Set<TacticPuzzle['goal']>(['mate-in-1', 'card-mate', 'mate-in-2', 'mate-in-3']);
const DRAWS = new Set<Status>(['stalemate', 'drawMaterial', 'draw50']);

/**
 * Judge the turn that the solver ended on `game`. `trap`: the planted wrong first action (the puzzle's own by
 * default; Learn gives the trap of its campaign step).
 */
export function judgeTurn(p: TacticPuzzle, game: Game, trap: PuzzleTrap | undefined = p.trap): TurnVerdict {
  const solver = game.history[0]?.pos.turn ?? game.pos.turn;
  // The start index of each solver turn: a solver action after a Bot action (or the first action).
  const starts = game.history.flatMap((h, i) => h.pos.turn === solver && (i === 0 || game.history[i - 1].pos.turn !== solver) ? [i] : []);
  const wrong = (): TurnVerdict => {
    // After a free mark, another move makes another turn: the trap's words are not true for it.
    const [first, ...rest] = game.history;
    return trap && starts.length === 1 && first.lan === trap.lan && rest.every(h => h.move.pass) ? { kind: 'wrong', trapWhy: trap.why } : { kind: 'wrong' };
  };
  if (game.pos.turn === solver || !starts.length) return wrong();
  // A checkmate wins the game, so no goal and no written answer can call it wrong.
  if (game.status === 'checkmate') return { kind: 'solved' };
  const key = game.context.positionKey(game.pos);
  return p.tree ? judgeByTree(p, game, p.tree, solver, key, wrong) : judgeByLine(p, game, starts.length, key, wrong);
}

/** The judge of a puzzle with no tree: the solver's turns of `solutionLans` by their end keys. */
function judgeByLine(p: TacticPuzzle, game: Game, done: number, key: number, wrong: () => TurnVerdict): TurnVerdict {
  const turns = solutionTurns(p), mine = turns.filter(t => t.solver);
  const expected = mine[done - 1];
  if (!expected || expected.key !== key || expected.identity !== game.context.repetitionIdentity(game.pos)) return wrong();
  const reply = turns[turns.indexOf(expected) + 1];
  if (MATE_GOALS.has(p.goal) || p.goal === 'only-save') {
    if (reply && !reply.solver) return { kind: 'reply', lans: reply.lans, remainingTurns: mine.length - done };
    return p.goal === 'only-save' ? { kind: 'solved' } : wrong();
  }
  return reply ? { kind: 'reply', lans: reply.lans, remainingTurns: mine.length - done } : { kind: 'solved' };
}

/**
 * The judge of a puzzle with a tree: each action of the game is an edge from the root, and the last node's key is
 * the game's key. The tree holds each winning action (src/puzzles/right-answers.test.ts), so an action out of the tree
 * is wrong. At a node of the Bot, the Bot plays its longest defence.
 */
function judgeByTree(p: TacticPuzzle, game: Game, root: PuzzleTreeNode, solver: Color, key: number, wrong: () => TurnVerdict): TurnVerdict {
  let node: PuzzleTreeNode | undefined = root;
  for (const h of game.history) if (!(node = node.moves[h.lan])) return wrong();
  if (node.key !== key) return wrong();
  if (isEnd(node)) {
    if (MATE_GOALS.has(p.goal)) return wrong(); // judgeTurn has already accepted each checkmate
    if (p.goal === 'only-save' && !DRAWS.has(game.status)) return wrong();
    return p.endKey === undefined || p.endKey === key ? { kind: 'solved' } : wrong();
  }
  // The Bot's turn: one action or more (a free mark, then a move), until the solver is to move.
  const ctx = game.context, lans: string[] = [];
  let pos = game.pos, remainingTurns: number;
  do {
    const principal = p.solutionLans[game.history.length + lans.length];
    const best = longestDefence(ctx, pos, node, solver, principal);
    if (!best) return wrong();
    pos = best.next; node = node.moves[best.lan]; lans.push(best.lan);
    remainingTurns = best.remainingTurns;
  } while (pos.turn !== solver && !isEnd(node));
  return { kind: 'reply', lans, remainingTurns };
}

const isEnd = (node: PuzzleTreeNode): boolean => Object.keys(node.moves).length === 0;

/** Sibling actions share the legal moves of this position only. */
function actions(ctx: GameRules, pos: Position) {
  const legal = ctx.legalMoves(pos);
  const names = legal.map(move => ctx.toLan(pos, move));
  return (lan: string) => {
    const move = legal[names.indexOf(lan)] ?? ctx.legacyStrikeForLan(pos, lan, legal);
    return move ? ctx.makeMove(pos, move) : null;
  };
}

/**
 * The solver turns that the tree needs from `node` to its end: the solver takes the shortest win, the Bot the
 * longest defence. A turn counts when the solver's action ends it.
 */
export function turnsLeft(ctx: GameRules, pos: Position, node: PuzzleTreeNode, solver: Color): number {
  const lans = Object.keys(node.moves);
  if (!lans.length) return 0;
  const after = actions(ctx, pos);
  const counts = lans.map(lan => {
    const next = after(lan);
    if (!next) return pos.turn === solver ? Infinity : -Infinity;
    return turnsLeft(ctx, next, node.moves[lan], solver) + (pos.turn === solver && next.turn !== solver ? 1 : 0);
  });
  return pos.turn === solver ? Math.min(...counts) : Math.max(...counts);
}

/** The Bot's action at `node`: the defence that lasts longest; on a tie the written line, then the tree order. */
function longestDefence(ctx: GameRules, pos: Position, node: PuzzleTreeNode, solver: Color, principal?: string) {
  const after = actions(ctx, pos);
  let best: { lan: string; next: Position; remainingTurns: number } | undefined;
  for (const lan of Object.keys(node.moves)) {
    const next = after(lan);
    if (!next) continue;
    const n = turnsLeft(ctx, next, node.moves[lan], solver);
    const most = best?.remainingTurns ?? -Infinity;
    if (n > most || n === most && lan === principal) best = { lan, next, remainingTurns: n };
  }
  return best;
}

/** The task of a goal that is no checkmate, when its last turn is due. */
const LAST_TURN: Partial<Record<TacticPuzzle['goal'], string>> = { 'capture-queen': 'Now capture the queen.', 'lone-king': 'Now leave only their King.', 'crown-pawn': 'Now promote the pawn.',
  'save-queen': 'Keep her for one more turn.', 'stay-alive': 'Survive one more turn.', stuck: 'Now get stuck.' };

/**
 * The narrator line after the Bot's reply: a mate goal counts down ("Mate in 2." or "Force mate within three
 * turns." becomes "Now mate in 2." or "Now mate in 1."), and the rest of the prompt stays. Other goals keep the
 * prompt.
 */
export function countdownPrompt(prompt: string, goal: TacticPuzzle['goal'], remainingTurns: number): string {
  // The rule after the goal stays on the paper: "The Shadow King sleeps: you make every turn."
  if (remainingTurns === 1 && LAST_TURN[goal]) return LAST_TURN[goal] + (/^[^.]+\.( .+)$/.exec(prompt)?.[1] ?? '');
  if (LAST_TURN[goal] && remainingTurns === 2) return prompt.replace(/ in three turns/, ' in two turns');
  if (!MATE_GOALS.has(goal) || remainingTurns < 1) return prompt;
  // The first turn has played the card, so its sentence goes.
  const rest = prompt.replace(/ Sacrifice uses your whole turn: one pawn becomes a piece you lost\.$/, '').replace(/^(?:Force mate (?:with)?in \w+ turns?|Mate in \d+)\.\s*/i, '');
  const hint = remainingTurns === 1 ? rest.replace(/^Turn 1: [^.]+\. Turn 2: /, '').replace(/^(Strike|Flight), then (Freeze|Firewall)\.$/, '$2, then move.') : rest;
  return `Now mate in ${remainingTurns}.${hint === prompt || !hint ? '' : ` ${hint}`}`;
}
