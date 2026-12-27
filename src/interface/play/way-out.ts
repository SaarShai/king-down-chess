/** A restart for a lost full Bot match. Read only committed turns, including the current position. */
import { materialLead } from '../../ai/bot-sight';
import { SHIPPED_VALUES } from '../../ai/piece-values';
import type { Game } from '../../game';
import { NAMES, followSq, sqName, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { botOf } from './bot-switch';
import { moveOf } from './move-count';
import { LOSS, winChance } from './turning-point/chance';
import type { Think } from './turning-point/moment';
import type { MatchKind } from './yield';

export interface RestartAsk {
  kind: MatchKind | 'battle';
  player: Color;
  /** As for resultReason, includes running out of time. A Bot concession is a win. */
  resigned?: Color | null;
  /** Supply the saved offer flag after a reload or when continuing a retry. */
  offered?: boolean;
  /** Stop if the page leaves this match while the search runs. */
  current?: () => boolean;
}

export interface Restart {
  /** Slider position and number of steps to keep. Zero is a valid restart. */
  from: number;
  /** The step to show in review. A correct free action can precede it. */
  step: number;
  /** Number of the player's move to retry, even when the slider still shows the previous move. */
  move: number;
  line: string;
}

const offered = new WeakSet<object>(), searching = new WeakSet<object>();

// The archived beginner matches rounded the player's signed lead to whole pawns.
const behind = (pos: Position, player: Color) => Math.round(materialLead(pos, player) / 100) <= -6;
const fair = (score: number) => winChance(score) >= LOSS.best;

/** Most valuable target on the board before a capture, including a Beast chain or an Archer shot. */
function target(pos: Position, move: Move) {
  const value = (sq: number) => SHIPPED_VALUES[typeOf(pos.board[sq])] ?? 0;
  const sq = [...move.captures].sort((a, b) => value(b) - value(a))[0];
  if (sq === undefined) return null;
  const name = NAMES[typeOf(pos.board[sq])];
  return { piece: name[0].toUpperCase() + name.slice(1), square: sqName(sq), sq };
}

/** Only describe this turn and its immediate consequences. Never borrow an earlier, bigger loss. */
function mistake(game: Game, from: number, reply: number, best: Move, answer: Move): string | null {
  const { history, context } = game, before = history[from].pos;
  const better = context.makeMove(before, best), threat = context.makeMove(history[reply].pos, answer);
  // A long search can omit defensive powers. Only name mate if it is on the board in one turn.
  if (better.turn !== before.turn && context.status(better) === 'checkmate') return 'You missed a checkmate.';
  if (threat.turn === before.turn && context.status(threat) === 'checkmate') return 'You left your King open to checkmate.';
  for (let i = reply; i < history.length && history[i].pos.turn !== before.turn; i++) {
    const { pos, move } = history[i], lost = target(pos, move);
    if (lost && materialLead(game.positionAfter(i + 1), before.turn) < materialLead(before, before.turn)) {
      // A different move must actually save the piece. Track it through swaps, pushes and held steps.
      const start = before.board.findIndex((code, square) => code === pos.board[lost.sq]
        && history.slice(from, i).reduce((at, h) => followSq(h.move, at), square) === lost.sq);
      const safe = followSq(best, start);
      if (start >= 0 && safe >= 0 && better.turn !== before.turn && better.board[safe] === before.board[start]
        && !context.legalMoves(better).some(m => m.captures.includes(safe)))
        return `You left your ${lost.piece} open to capture on ${lost.square}.`;
    }
  }
  const missed = target(before, best);
  if (missed && !history.slice(from, reply).some(h => h.move.captures.includes(missed.sq)))
    return `You missed a chance to capture the ${missed.piece} on ${missed.square}.`;
  if (better.turn !== before.turn && context.inCheck(better) && !context.inCheck(history[reply].pos))
    return 'You missed a chance to give check.';
  return null;
}

/**
 * Ask at the start of a player's turn or on the result. Use a separate analysis worker for think.
 * A successful call consumes this match's offer. Keep that flag in the caller across save/restore.
 */
export async function wayOut(game: Game, ask: RestartAsk, think: Think): Promise<Restart | null> {
  const { identity, history, pos, context, status } = game, { player, resigned } = ask;
  if (ask.kind !== 'bot' || botOf(game).includes('battle') || ask.offered || offered.has(identity) || searching.has(identity)) return null;
  const live = status === 'playing' && resigned == null;
  if (live) {
    if (pos.turn !== player || history.at(-1)?.pos.turn === player || !behind(pos, player)) return null;
  } else if (status === 'checkmate' ? pos.turn !== player : status !== 'playing' || resigned !== player) return null;

  const starts = history.flatMap(({ pos }, i) => pos.turn === player && history[i - 1]?.pos.turn !== player
    && !pos.free && pos.haste === undefined ? [i] : []);
  if (!starts.length || live && !behind(history[starts.at(-1)!].pos, player)) return null;
  // Give the player the chance to capture back, promote or return a piece right now.
  if (live && context.legalMoves(pos).some(m => !behind(context.makeMove(pos, m), player))) return null;
  const current = () => identity === game.identity && pos === game.pos && (ask.current?.() ?? true);
  if (!current()) return null;
  const keys = history.map(h => context.positionKey(h.pos)), ids = history.map(h => context.repetitionIdentity(h.pos));
  // The search counts side changes for depth, but counts every step against its two-ply power limit.
  async function look(step: number, playedSteps = 0, reply = false) {
    const result = await think(game.positionAfter(step), {
      maxDepth: reply ? LOSS.short - 1 : LOSS.short, history: keys.slice(0, step), historyIds: ids.slice(0, step),
      ...playedSteps && { powerPlies: 2 - playedSteps },
    });
    return current() && !result.incomplete && result.move ? { move: result.move, score: result.score } : null;
  }

  searching.add(identity);
  try {
    if (live) {
      const now = await look(history.length);
      if (!now || fair(now.score)) return null;
    }
    for (const from of starts.reverse()) {
      let reply = from + 1;
      while (reply < history.length && history[reply].pos.turn === player) reply++;
      if (reply === history.length) continue;
      let best = await look(from);
      if (!best) return null;
      if (!fair(best.score)) continue;
      // This is the last fair position. A vague explanation here cannot justify sending someone further back.
      let step = from;
      while (context.toLan(history[step].pos, best.move) === history[step].lan) {
        // The best line can start with the very same free mark or first step of Haste.
        if (++step === reply) return null;
        best = await look(step, step - from);
        if (!best || !fair(best.score)) return null;
      }
      const answer = await look(reply, reply - from, true);
      if (!answer || fair(-answer.score)) return null;
      const line = mistake(game, step, reply, best.move, answer.move);
      if (!line) return null;
      offered.add(identity);
      return { from, step, move: moveOf(history, from), line };
    }
    return null;
  } finally {
    searching.delete(identity);
  }
}
