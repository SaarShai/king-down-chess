/**
 * The one turn of a finished Bot match that changed it: `findMoment` names the turn, `momentLine` says it in one plain
 * sentence. No DOM and no worker here: the caller gives `think`, a search of one position (the page: a worker of its own;
 * the truth test: the same search in Node). It runs only after the match, so it can never be a hint.
 *
 * The rule: a short look at every turn of the player, then a longer look at the few turns that cost the most. The turn is
 * shown only when it cost much more than any other turn and a better step still left a real chance (`ruleFor`). The limits
 * come from a test with recorded matches; a wrong moment is worse than none.
 */
import { Game } from '../../../game';
import { MATE_BOUND } from '../../../ai/feel';
import { SHIPPED_VALUES } from '../../../ai/piece-values';
import type { SearchOptions, SearchResult } from '../../../ai/search';
import { N, colorOf, findKing, typeOf, type Color, type Move, type Position } from '../../../rules/engine';
import { pieces } from '../texts';

export type Think = (pos: Position, opts: Omit<SearchOptions, 'rng'>) => Promise<SearchResult>;
export type Outcome = 'win' | 'loss' | 'draw';
type Match = Pick<Game, 'history' | 'pos' | 'status' | 'rules' | 'context' | 'positionAfter'>;

export interface Grade {
  /** The recorded step, and the first step of its turn: a card and the move after it are one turn. */
  step: number; start: number;
  /** Search scores for the player: the best step and the played step, on one horizon. */
  best: number; played: number;
  move: Move | null;
  /** The win chance that the played step gave away, 0 to 1. */
  drop: number;
}
export interface Moment extends Grade {
  /** The square that the picture marks: the piece that was lost, the king, or the piece that moved. */
  square: number;
  text: string;
}

/**
 * `short`, `long` and `sure`: search depths of the look at every turn, at the `look` turns that cost most, and at the two
 * that lead; the first must pass the limits again. A short look below 4 misses a checkmate in two. The rest are the limits, in win chance: `drop` that the step cost, `best` that a better step kept, `lead` over every other turn, and for a win
 * `played`: at most this much was left, so the player really was close to losing.
 */
export interface Rule { short: number; long: number; sure: number; look: number; drop: number; best: number; lead: number; played?: number }
export const LOSS: Readonly<Rule> = Object.freeze({ short: 4, long: 5, sure: 7, look: 4, drop: .25, best: .4, lead: .08 });
export const WIN: Readonly<Rule> = Object.freeze({ ...LOSS, played: .3 });
/** The rule of a finished match; null for a kind of match that the truth test has not cleared. */
export function ruleFor(game: Match, outcome: Outcome): Rule | null {
  return !plain(game) || outcome === 'draw' ? null : outcome === 'win' ? WIN : LOSS;
}

/** The slope of the coach (`TEXEL_K_SIG` in ai/what-if-coach.ts; moment.test.ts keeps the two equal). */
export const SLOPE = (0.667 * Math.LN10) / 400;
export const winChance = (cp: number): number => cp >= MATE_BOUND ? 1 : cp <= -MATE_BOUND ? 0 : 1 / (1 + Math.exp(-SLOPE * cp));

const plain = ({ rules }: Match) => rules.kings.every(king => !king) && rules.hands.every(hand => !hand.length);

/** Grade the player's steps, find the turn, or null when no turn is sure. `live` false stops it between two searches. */
export async function findMoment(game: Match, player: Color, outcome: Outcome, think: Think, live: () => boolean = () => true, rule = ruleFor(game, outcome)): Promise<Moment | null> {
  const { history, context } = game;
  if (!rule) return null;
  const keys = history.map(({ pos }) => context.positionKey(pos)), ids = history.map(({ pos }) => context.repetitionIdentity(pos));
  const starts: number[] = [];
  history.forEach(({ pos }, step) => starts.push(step && history[step - 1].pos.turn === pos.turn ? starts[step - 1] : step));

  async function grade(step: number, depth: number): Promise<Grade | null> {
    const { pos, lan } = history[step], after = game.positionAfter(step + 1), hands = after.turn !== pos.turn;
    const top = await think(pos, { maxDepth: depth, history: keys.slice(0, step), historyIds: ids.slice(0, step) });
    if (top.incomplete || !top.move) return null;
    let played = top.score;
    if (context.toLan(pos, top.move) !== lan) {
      if (step === history.length - 1 && game.status !== 'playing') played = game.status === 'checkmate' ? after.turn === player ? -MATE_BOUND : MATE_BOUND : 0;
      else {
        // One horizon for both lines, as in the coach: the search after the step is one ply shorter, and in a game with
        // powers or cards its power limit ends at the same ply (AFTER_POWER_PLIES).
        const next = await think(after, { maxDepth: Math.max(1, hands ? depth - 1 : depth), history: keys.slice(0, step + 1), historyIds: ids.slice(0, step + 1), ...!plain(game) && { powerPlies: 1 } });
        if (next.incomplete) return null;
        played = hands ? -next.score : next.score;
      }
    }
    return { step, start: starts[step], best: top.score, played, move: top.move, drop: Math.max(0, winChance(top.score) - winChance(played)) };
  }

  const first: Grade[] = [];
  for (let step = 0; step < history.length; step++) {
    if (history[step].pos.turn !== player) continue;
    if (!live()) return null;
    const row = await grade(step, rule.short);
    if (row) first.push(row);
  }
  const second: Grade[] = [];
  for (const { step } of first.sort((a, b) => b.drop - a.drop).slice(0, rule.look)) {
    if (!live()) return null;
    const row = await grade(step, rule.long);
    if (row) second.push(row);
  }
  const top = choose(second, first.slice(rule.look), rule), sure: Grade[] = [];
  if (!top) return null;
  second.sort((a, b) => b.drop - a.drop);
  for (const { step } of second.slice(0, 2)) {
    if (!live()) return null;
    const row = await grade(step, rule.sure);
    if (!row) return null;
    sure.push(row);
  }
  const pick = choose([...sure, ...second.slice(2)], first.slice(rule.look), rule);
  if (pick?.step !== top.step) return null;
  const told = describe(game, player, outcome, pick);
  // The step is to blame for the piece only when the stronger step keeps it from the same capture.
  if (told.lost !== undefined && pick.move) {
    const { pos } = history[pick.step], { from, to } = pick.move, square = from === told.lost ? to : told.lost;
    const reply = await think(context.makeMove(pos, pick.move), { maxDepth: rule.long, history: keys.slice(0, pick.step + 1), historyIds: ids.slice(0, pick.step + 1) });
    if (reply.incomplete || reply.move?.captures.includes(square)) Object.assign(told, { text: 'The match turned here.', square: history[pick.step].move.from });
  }
  return { ...pick, text: told.text, square: told.square };
}

/** The turn with the largest long drop, when it passes the limits and leads every other turn. */
export function choose(long: readonly Grade[], short: readonly Grade[], rule: Rule): Grade | null {
  const [top, ...rest] = [...long].sort((a, b) => b.drop - a.drop);
  if (!top || top.drop < rule.drop || winChance(top.best) < rule.best || rule.played !== undefined && winChance(top.played) > rule.played) return null;
  return [...rest, ...short].every(other => other.start === top.start || top.drop - other.drop >= rule.lead) ? top : null;
}

const worth = (code: number): number => SHIPPED_VALUES[typeOf(code)] ?? 0;
function lead(pos: Position, side: Color): number {
  let sum = 0;
  for (const code of pos.board) if (code) sum += colorOf(code) === side ? worth(code) : -worth(code);
  return sum;
}

/** One sentence of facts, and the square that the picture marks. It never names the better step. */
export function describe(game: Match, player: Color, outcome: Outcome, { step, start, best, played }: Pick<Grade, 'step' | 'start' | 'best' | 'played'>): { text: string; square: number; lost?: number } {
  const { history } = game, before = history[start].pos, actor = history[step].move.from;
  if (outcome === 'win') return { text: 'You nearly lost it here.', square: actor };
  if (best >= MATE_BOUND && played < MATE_BOUND) return { text: 'You had a forced checkmate here.', square: findKing(before.board, (player ^ 1) as Color) };
  if (played <= -MATE_BOUND && best > -MATE_BOUND) return { text: 'You could still stop checkmate here.', square: findKing(before.board, player) };
  // What the record shows in the next two rounds. A piece that was traded for about the same is no loss, so the count is
  // taken after the player's answer.
  const turnEnd = (at: number, mine: boolean) => { while (at < history.length && (history[at].pos.turn === player) === mine) at++; return at; };
  for (let round = 0, reply = turnEnd(step + 1, true); round < 2 && reply < history.length; round++) {
    const end = turnEnd(reply, false), answer = turnEnd(end, true);
    const lost = history.slice(reply, end).flatMap(({ pos, move }, i) => move.captures.map(square => ({ at: reply + i, square, code: pos.board[square] })))
      .filter(({ code }) => code && colorOf(code) === player).sort((x, y) => worth(y.code) - worth(x.code))[0];
    if (lost && worth(lost.code) >= SHIPPED_VALUES[N] && pieces[typeOf(lost.code)]
      && lead(game.positionAfter(answer), player) <= lead(before, player) - Math.max(250, worth(lost.code) / 2)) {
      // The picture shows the board before the turn, so the mark goes back to the square where the piece stood then.
      let square = lost.square;
      for (let at = lost.at - 1; at >= start; at--) if (history[at].move.to === square) square = history[at].move.from;
      const name = pieces[typeOf(lost.code)].name;
      return { text: round ? `After this move you lost the ${name}.` : `Your move here cost you the ${name}.`, square: before.board[square] === lost.code ? square : actor, lost: square };
    }
    reply = answer;
  }
  return { text: 'The match turned here.', square: actor };
}

/** A new game that holds the recorded steps before `step`: the same army, rules and repetition record. Null when it does not replay exactly. */
export function matchUntil(source: Game, step: number): Game | null {
  const game = new Game(source.backRank || undefined, source.rules), first = source.positionAfter(0), wanted = source.positionAfter(step);
  if (!source.backRank) game.load(structuredClone(first));
  const lans = source.history.slice(0, step).map(({ lan }) => lan), id = (pos: Position) => source.context.repetitionIdentity(pos);
  return game.playLan(lans) === step && game.status === 'playing' && id(game.pos) === id(wanted) ? game : null;
}
