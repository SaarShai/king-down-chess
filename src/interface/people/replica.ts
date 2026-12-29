/**
 * The local copy of a game against a person, on the solo turn source (`Game` and `DraftTurn`). The server view is the
 * truth: the copy changes only by the moves that the server logs, and each change is checked against the view's FEN.
 */
import { Game } from '../../game';
import { matchesReplayedFen, needsServerPreview } from '../../account-game/engine-identity';
import type { DraftPreview, LoggedCommand, View } from '../../match/protocol';
import { previewSteps, replayHistory } from '../../plugin/screens/board-model';
import type { Move, Position } from '../../rules/engine';
import { ALL_CARDS, DEFAULT_RULES, KINGS, parseRule, type Rules } from '../../rules/rules';
import { recordedRules } from '../../rules/recorded';
import { DraftTurn } from '../play/turn';

/** One action of a turn: the position before it, the move and the position after it. */
export interface Step { before: Position; move: Move; after: Position; lan: string }
/** The opponent's last turn, for the arrival motion and its words. */
export interface ReceivedTurn { seq: number; at: string; steps: Step[] }

/** Refuse unknown rules before a renderer or a later pawn move can consult them. */
export function readableRules(view: View): boolean {
  const rules = view.rules;
  if (!rules) return true;
  try {
    for (const [key, value] of Object.entries(rules)) {
      if (!Object.hasOwn(DEFAULT_RULES, key)) return false;
      const name = key as keyof Rules;
      if (value !== DEFAULT_RULES[name] && typeof DEFAULT_RULES[name] !== 'object' && parseRule(`${key}=${value}`)[name] !== value) return false;
    }
    return (!rules.hands || rules.hands.length === 2 && rules.hands.every(hand => hand.every(card => ALL_CARDS.includes(card))))
      && (!rules.kings || rules.kings.length === 2 && rules.kings.every(k => !k || KINGS[k.king]?.includes(k.power)));
  } catch { return false; }
}

/** At the turn start the LAN list is authoritative. Ask for move objects if this engine lacks even one. */
export function listedDraft(game: Game, view: View): DraftTurn | undefined {
  try {
    const known = new Map(game.legal.map(move => [game.context.toLan(game.pos, move), move]));
    if (!view.legal.length || view.legal.some(lan => !known.has(lan))) return;
    const moves = view.legal.map(lan => ({ lan, move: known.get(lan)! }));
    return new DraftTurn(game, [{ position: game.pos, moves, status: 'playing' }]);
  } catch { return; }
}

/** Rebuild a whole prefix from the pinned worker. No locally generated follow-up, pass or card. */
export function previewDraft(game: Game, view: View, actions: readonly string[], preview: DraftPreview): DraftTurn | undefined {
  try {
    if (JSON.stringify(preview.actions) !== JSON.stringify(actions) || !previewSteps(view, preview, game.context)) return;
    const frames = preview.positions.map(({ fen, moves, status, turn }, i) => {
      const position = game.context.fromFen(fen);
      if (position.turn !== turn || !matchesReplayedFen(position, fen)) throw new Error('Inconsistent position');
      return { position, moves, status, played: actions[i - 1] };
    });
    const first = frames[0], { legal } = view;
    // The worker normally lists the same moves in order. Keep a separate array either way.
    if (legal.length === first.moves.length && legal.every((lan, i) => first.moves[i].lan === lan)) {
      first.moves = first.moves.slice();
    } else {
      first.moves = first.moves.filter(m => legal.includes(m.lan));
      if (legal.some(lan => !first.moves.some(m => m.lan === lan))) return;
    }
    if (!first.moves.length) return;
    const draft = new DraftTurn(game, frames);
    for (const lan of actions) {
      const choice = draft.serverStep!.moves.find(m => m.lan === lan);
      if (!choice) return;
      draft.stage(choice.move);
    }
    return draft;
  } catch { return; }
}

/** The copy from a full view (its rules and history); undefined when this page cannot replay it to the view's FEN. */
export function replicaOf(view: View): Game | undefined {
  if (!view.rules || !view.history || !readableRules(view)) return;
  try {
    const game = new Game(undefined, recordedRules(view.rules));
    game.load(game.context.fromFen(view.history.initial_fen));
    if (game.playLan(view.history.actions) === view.history.actions.length && matchesReplayedFen(game.pos, view.fen)) return game;
    if (!view.engine_fingerprint || !needsServerPreview(view.engine_fingerprint)) return;
    const steps = replayHistory(view, view.rules);
    if (!steps?.length) return;
    game.load(steps[0].pre);
    for (const { move, pos } of steps) {
      if (game.status !== 'playing') return;
      game.play(move);
      if (game.pos.halfmove === pos.halfmove) continue;
      // The count changes the 50-move draw. It does not change the repetition key.
      game.pos.halfmove = pos.halfmove;
      const status = game.context.status(game.pos);
      if (status !== 'playing') game.status = status;
    }
    return matchesReplayedFen(game.pos, view.fen) ? game : undefined;
  } catch { return; }
}

/** A copy that knows only the view's position: an engine that cannot replay the history (M3, a second engine). */
export function positionOf(view: View): Game | undefined {
  if (!view.fen || !readableRules(view)) return;
  try {
    const game = new Game(undefined, recordedRules(view.rules));
    game.load(game.context.fromFen(view.fen));
    return matchesReplayedFen(game.pos, view.fen) ? game : undefined;
  } catch { return; }
}

/** The moves of a logged command (a turn, or a computer turn). */
const movesOf = (command: LoggedCommand): string[] | undefined => {
  const action = command.action;
  return (action.type === 'turn' || action.type === 'computer') && 'actions' in action ? action.actions : undefined;
};

/**
 * Play the commands after `revision` on the copy. Returns the steps of each turn command, or undefined when the
 * commands have a gap, a move is not legal here, or the result is not the view's FEN (the caller then reads the
 * full game).
 */
export function playCommands(game: Game, revision: number, next: View): { seq: number; seat: number | null; at: string; steps: Step[] }[] | undefined {
  const fresh = next.last_commands.filter(command => command.seq > revision).sort((a, b) => a.seq - b.seq);
  if (fresh.length !== next.revision - revision || fresh.some((command, i) => command.seq !== revision + i + 1)) return;
  const turns: { seq: number; seat: number | null; at: string; steps: Step[] }[] = [];
  for (const command of fresh) {
    const lans = movesOf(command);
    if (!lans) continue;
    const steps: Step[] = [];
    for (const lan of lans) {
      const before = game.pos, move = game.legal.find(m => game.context.toLan(before, m) === lan);
      if (!move) return;
      game.play(move);
      steps.push({ before, move, after: game.pos, lan });
    }
    turns.push({ seq: command.seq, seat: command.seat, at: command.at, steps });
  }
  return matchesReplayedFen(game.pos, next.fen) ? turns : undefined;
}

/**
 * The opponent's last turn from a full view: the last turn command in the view's last commands, when it is the
 * opponent's and no turn came after it. Its steps are the last plies of the copy.
 */
export function lastTurnOf(game: Game, view: View): ReceivedTurn | undefined {
  const last = [...view.last_commands].sort((a, b) => b.seq - a.seq).find(command => movesOf(command));
  const lans = last && movesOf(last);
  if (!last || !lans || last.seat === view.seat || last.seat === null || lans.length > game.history.length) return;
  const tail = game.history.slice(game.history.length - lans.length);
  if (tail.some((ply, i) => ply.lan !== lans[i])) return;
  return { seq: last.seq, at: last.at, steps: tail.map((ply, i) => ({ before: ply.pos, move: ply.move, after: game.positionAfter(game.history.length - lans.length + i + 1), lan: ply.lan })) };
}

/**
 * The actions of one turn command for a finished draft: its steps, the move of an open Beast chain, and the pass
 * that ends a mid-way turn. The same moves as `DraftTurn.commit()`, with no change to the game.
 */
export function turnActions(draft: DraftTurn): string[] | undefined {
  if (!draft.canFinish) return;
  const context = draft.game.context;
  const lans = draft.actions;
  if (draft.serverStep) {
    const chain = draft.previewMove;
    if (chain) {
      const choice = draft.serverStep.moves.find(({ move }) => move.from === chain.from && move.captures.length === chain.captures.length && chain.captures.every((sq, i) => move.captures[i] === sq));
      if (!choice) return;
      lans.push(choice.lan);
    } else if (draft.open) {
      const pass = draft.serverStep.moves.find(m => m.move.pass);
      if (!pass) return;
      lans.push(pass.lan);
    }
    return lans;
  }
  let pos = draft.now;
  const chain = draft.previewMove;
  if (chain) {
    const move = draft.legal.find(m => m.from === chain.from && m.captures.length === chain.captures.length && chain.captures.every((sq, i) => m.captures[i] === sq));
    if (!move) return;
    lans.push(context.toLan(pos, move)); pos = context.makeMove(pos, move);
  }
  if (pos.turn === draft.base.turn && context.status(pos) === 'playing') {
    const pass = context.legalMoves(pos).find(m => m.pass);
    if (pass) lans.push(context.toLan(pos, pass));
  }
  return lans;
}

// Only draw negotiations may change the revision without starting a different turn.
// Require a complete log. The same move can still be legal on a later board.
export function sameDraftTurn(next: Pick<View, 'revision' | 'last_commands'>, revision: number): boolean {
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > next.revision) return false;
  if (revision === next.revision) return true;
  const updates = next.last_commands?.filter(c => c.seq > revision);
  return updates?.length === next.revision - revision &&
    updates.every((c, i) => c.seq === revision + i + 1 && c.action.type === 'draw');
}

export interface DraftPlan {
  actions: readonly string[];
  chain?: { from: number; captures: readonly number[] };
}

/** On a matching engine, either the entire saved plan is legal or the player starts at the server board. */
export function localDraft(game: Game, plan?: DraftPlan): DraftTurn {
  const draft = new DraftTurn(game);
  return plan && !restage(draft, plan.actions, plan.chain) ? new DraftTurn(game) : draft;
}

/** A chain can stop between two captures where no complete, legal move exists yet. */
export function draftPlan(draft: DraftTurn): DraftPlan {
  const actions = draft.actions;
  const chain = draft.previewMove;
  return chain ? { actions, chain: { from: chain.from, captures: chain.captures } } : { actions };
}

/** Stage the moves again on a new draft (after a refusal or a reread). Returns false at the first move that is not legal. */
export function restage(draft: DraftTurn, lans: readonly string[], chain?: DraftPlan['chain']): boolean {
  for (const lan of lans) {
    const move = draft.legal.find(m => !m.pass && draft.game.context.toLan(draft.now, m) === lan);
    if (!move || !draft.open) return false;
    draft.stage(move);
  }
  if (chain !== undefined) {
    if (!chain || !Number.isInteger(chain.from) || !Array.isArray(chain.captures) || !chain.captures.length
      || chain.captures.length > 63 || chain.from < 0 || chain.from > 63) return false;
    for (const sq of chain.captures) {
      if (!Number.isInteger(sq) || sq < 0 || sq > 63) return false;
      try { draft.bite(chain.from, sq); } catch { return false; }
    }
  }
  return true;
}
