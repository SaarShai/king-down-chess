/**
 * The one line of the result that says WHY the match went the way it did: "The Archer shot your Queen on move 9."
 * It reads the committed history only: piece values and board differences, no search, no evaluation, no net.
 *
 * A loss names the most valuable piece lost outside an even trade. A win favours a lasting gain.
 * Each line is a fact of one recorded step.
 */
import type { Game } from '../../game';
import { SHIPPED_VALUES } from '../../ai/piece-values';
import { checkersOf } from '../../move-text';
import { moveOf } from './move-count';
import { A, K, N, P, colorOf, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { kingLabel, pieces, spentName } from './texts';

export type ReasonKind = 'capture' | 'shot' | 'chain' | 'power' | 'promotion' | 'return' | 'mate' | 'time' | 'draw';
/** How the match ended when the board does not say it, in the words of the page: `resigned` is the side that gave up or ran out of time. */
export interface ReasonEnding { resigned?: Color | null; timedOut?: boolean }
export interface ResultReason {
  text: string;
  /** The move of the line, as the card, the picture and Review game number it (move-count.ts). */
  move: number;
  kind: ReasonKind;
  /**
   * "Play from here": the number of recorded steps to keep, so `game.positionAfter(from)` is the position, and the
   * player is to move at the start of a turn. Null when a restart there is no fair chance, and after a win.
   */
  from: number | null;
}

type Entry = Game['history'][number];
type Match = Pick<Game, 'history' | 'pos' | 'status' | 'rules' | 'context' | 'positionAfter'>;
interface Turn { side: Color; start: number; end: number }

/** A gain below this is no reason: less than the smallest officer. */
const SMALLEST = 250;
/**
 * When no capture explains a loss, consider other lasting gains. For a win the size of
 * the catch counts more, and a plain Bishop is a smaller story than the checkmate; a crown that the Bot gave up has no
 * checkmate to tell. Under the limit the ending is the reason.
 */
const ENOUGH = { loss: .3, win: .6, crown: .4 };
/** The later of two about equal blows is the reason. */
const EQUAL = .9;
/** After its blow the winner is at most this far behind, or the blow decided nothing. */
const LEVEL = -350;
/** A capture and the answer to it lie at most this many turns apart (each side's turn counts). */
const ANSWER = 4;
/** The player leads by this much: "You were ahead". About an officer; for an ending that the board does not explain, a Rook and more. */
const AHEAD = 300, CLEARLY = 500;
/**
 * "Play from here" starts two of the player's turns before the blow, or three; three before a checkmate. The player is
 * level there (half a pawn apart at most) or ahead, and can keep the pieces (`canHold`). The game's own search (depth 4)
 * called 4% of 557 such starts lost. One turn before the blow it was 9%, and one turn before a checkmate 20%.
 */
const FAIR = -60, BEFORE_BLOW = [2, 3], BEFORE_MATE = [3];

const worth = (code: number): number => SHIPPED_VALUES[typeOf(code)] ?? 0;
/** The first officer that a side wins changes a match more than the fifth. */
const chance = (lead: number): number => Math.tanh(lead / 900);

/** Material of `side` less that of the other side, by the shipped piece values. */
function leadOf(pos: Position, side: Color): number {
  let lead = 0;
  for (const code of pos.board) if (code) lead += colorOf(code) === side ? worth(code) : -worth(code);
  return lead;
}

/** Consecutive steps of one side are one turn (a card and the move after it, both moves of Haste, a pass). */
function turnsOf(history: readonly Entry[]): Turn[] {
  const turns: Turn[] = [];
  history.forEach(({ pos }, i) => {
    const last = turns.at(-1);
    if (last?.side === pos.turn) last.end = i + 1; else turns.push({ side: pos.turn, start: i, end: i + 1 });
  });
  return turns;
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const number = (n: number) => NUMBERS[n] ?? String(n);
const name = (code: number): string => pieces[typeOf(code)]?.name ?? '';
const an = (word: string) => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word;
const count = (pos: Position, code: number) => pos.board.reduce((n, other) => n + Number(other === code), 0);

/** What the turn did, in one clause without its number. `value`: the part of the gain that the clause names. */
interface Clause { step: number; kind: ReasonKind; words: string; value: number; weight: number }

/** The captured pieces in words: "your Queen and two more", "three pieces", "a Rook". `mover` is the type that captures. */
function victims(pos: Position, codes: number[], mine: boolean, mover: number): string {
  const [first, second] = codes = [...codes].sort((a, b) => worth(b) - worth(a)), one = codes.length === 1;
  if (!mine && one && typeOf(first) === mover && mover !== P) return 'yours';
  const whose = mine ? '' : 'of your ', only = count(pos, first) === 1 && (one || typeOf(first) !== mover);
  const lead = !mine ? `your ${name(first)}` : only ? `the ${typeOf(first) === mover ? 'enemy ' : ''}${name(first)}` : an(name(first));
  if (one) return lead;
  if (codes.every(code => code === first)) return `${number(codes.length)} ${whose}${name(first)}s`;
  if (codes.length === 2) return `${lead} and ${mine && !only || typeOf(second) === P ? an(name(second)) : name(second)}`;
  return worth(first) > 430 ? `${lead} and ${number(codes.length - 1)} more` : `${number(codes.length)} ${whose}pieces`;
}

function clausesOf(game: Match, turns: readonly Turn[], index: number, mine: boolean): Clause[] {
  const turn = turns[index], out: Clause[] = [], rival = kingLabel(game.rules.kings[turn.side]?.king, turn.side);
  for (let step = turn.start; step < turn.end; step++) {
    const { pos, move } = game.history[step], code = pos.board[move.from], type = typeOf(code);
    const taken = move.captures.map(square => pos.board[square]).filter(victim => victim && colorOf(victim) !== turn.side);
    const like = !mine && taken.length === 1 && typeOf(taken[0]) === type && type !== P;
    const who = mine ? `Your ${name(code)}` : like ? `The enemy ${name(code)}` : type === K ? `The ${rival}` : type === P ? 'A Pawn' : `The ${name(code)}`;
    if (taken.length && name(code)) {
      const whom = victims(pos, taken, mine, type), value = taken.reduce((sum, victim) => sum + worth(victim), 0);
      const still = move.from === move.to, clause = { step, value };
      if (move.power) out.push({ ...clause, kind: 'power', weight: 1.2, words: `${who} captured ${whom} with ${spentName(move)}` });
      else if (type === K && still) out.push({ ...clause, kind: 'power', weight: 1.2, words: `${mine ? 'Your ' : ''}Death Touch captured ${whom}` });
      else if (type === A && still) out.push({ ...clause, kind: 'shot', weight: 1.2, words: `${who} shot ${whom}` });
      else if (taken.length > 1) out.push({ ...clause, kind: 'chain', weight: 1.2, words: `${who} captured ${whom}` });
      else if (wasFrozen(game, turns, index, move.captures[0], pos)) out.push({ ...clause, kind: 'power', weight: 1.2, words: `${who} captured ${mine ? 'the' : 'your'} frozen ${name(taken[0])}` });
      else out.push({ ...clause, kind: 'capture', weight: type > K ? 1.1 : 1, words: `${who} captured ${whom}` });
    }
    const back = move.power === 'sacrifice' ? move.promo : move.power === 'salvation' ? move.drop : undefined;
    if (back) out.push({ step, kind: 'return', weight: 1.1, value: worth(back), words: `${move.via ? 'Mirror' : spentName(move)} brought ${mine ? 'your' : 'the enemy'} ${name(back)} back` });
    else if (move.promo && type === P && !isMorph(move)) out.push({ step, kind: 'promotion', weight: 1, value: worth(move.promo) - worth(code), words: `${mine ? 'Your' : 'An enemy'} Pawn became ${an(pieces[move.promo].name)}` });
  }
  return out;
}
const isMorph = (move: Move) => move.power === 'morph' || move.power === 'morphb' || move.power === 'morphp';

/** Did this side's Freeze hold the piece on `square` through the turn just before? */
function wasFrozen(game: Match, turns: readonly Turn[], index: number, square: number, now: Position): boolean {
  const before = turns[index - 1] && game.history[turns[index - 1].start].pos, side = turns[index].side;
  const mark = before?.marks?.[side];
  return !!before && !!mark && mark.sq === square && before.board[square] === now.board[square]
    && game.context.markKind(before.turn, side, mark.ward) === 'frozen';
}

interface Change { turn: number; left: number }

/**
 * Spend each reply once, first against the closest value, then against other captures in reach. A reply that captured
 * back the piece that made a blow pays for that piece's blows first (`tookBack`).
 */
function cancelReplies<T extends Change>(blows: T[], answers: T[], tookBack: (blow: T, answer: T) => boolean = () => false) {
  answers.sort((a, b) => a.left - b.left);
  for (const own of [true, false]) for (const answer of answers) while (answer.left < 0) {
    const near = blows.filter(blow => blow.left > 0 && Math.abs(blow.turn - answer.turn) <= ANSWER && (!own || tookBack(blow, answer)));
    if (!near.length) break;
    const apart = (blow: T) => Math.abs(blow.left + answer.left) * 100 + Math.abs(blow.turn - answer.turn);
    const blow = near.reduce((a, b) => apart(a) <= apart(b) ? a : b), paid = Math.min(blow.left, -answer.left);
    blow.left -= paid; answer.left += paid;
  }
}

/** Did the capture on `square` at step `answer` capture the piece that captured at step `blow`? It follows that piece's own moves. */
function capturedBack(game: Match, blow: number, answer: number, square: number): boolean {
  const { pos, move } = game.history[blow], code = pos.board[move.from];
  let at = move.from;
  for (let step = blow; step < answer; step++) {
    const { pos, move } = game.history[step];
    if (pos.board[at] !== code) return false;
    if (move.from === at && game.positionAfter(step + 1).board[move.to] === code) at = move.to;
  }
  return at === square && game.history[answer].pos.board[at] === code;
}

/** A gain that the winner kept: the lead stayed more than a pawn above the lead before turn `turn`, to the end. */
function keptGain(game: Match, turns: readonly Turn[], winner: Color) {
  const leads = [...turns.map(turn => leadOf(game.history[turn.start].pos, winner)), leadOf(game.pos, winner)];
  return (turn: number) => leads.slice(turn + 1).every(lead => lead > leads[turn] + SHIPPED_VALUES[P]);
}

// Rank individual victims, even in a chain. An early lead must not hide a lost Queen.
function biggestLoss(game: Match, turns: readonly Turn[], winner: Color) {
  const losses = turns.flatMap(({ side, start, end }, turn) => {
    const victims = [];
    for (let step = start; step < end; step++) {
      const { pos, move } = game.history[step];
      for (const sq of move.captures) {
        const code = pos.board[sq];
        if (code && colorOf(code) !== side) victims.push({ step, sq, turn, value: worth(code), left: side === winner ? worth(code) : -worth(code) });
      }
    }
    return victims;
  });
  const ours = losses.filter(v => v.left > 0);
  cancelReplies(ours, losses.filter(v => v.left < 0), (blow, answer) => answer.step > blow.step && capturedBack(game, blow.step, answer.step, answer.sq));
  // A lead that came back later, to within a pawn, takes the loss out of the story.
  const kept = keptGain(game, turns, winner);
  const biggest = ours.filter(v => v.left >= SHIPPED_VALUES[N] && kept(v.turn)).sort((a, b) => b.value - a.value || b.turn - a.turn)[0];
  if (!biggest) return null;
  const clause = clausesOf(game, turns, biggest.turn, false).find(c => c.step === biggest.step);
  return clause && { ...clause, turn: biggest.turn };
}

/** The blow of the winner that moved the match most and stayed. */
function bestBlow(game: Match, turns: readonly Turn[], winner: Color, mine: boolean, enough: number, includeCaptures: boolean, stays?: (turn: number) => boolean): (Clause & { turn: number }) | null {
  // Only a capture, a promotion, a power or a piece that leaves changes the material, so most turns keep the lead of the turn before.
  const leads: number[] = [];
  turns.forEach((turn, i) => {
    const quiet = i > 0 && game.history.slice(turns[i - 1].start, turn.start).every(({ move }) => !move.captures.length && !move.promo && !move.power && !move.selfRemove);
    leads.push(quiet ? leads[i - 1] : leadOf(game.history[turn.start].pos, winner));
  });
  leads.push(leadOf(game.pos, winner));
  const steps = turns.map((turn, i) => ({ turn: i, blow: turn.side === winner, left: leads[i + 1] - leads[i] }));
  const blows = steps.filter(step => step.blow && step.left > 0), answers = steps.filter(step => step.left < 0);
  // A loss on time pairs a reply with the blows of the piece that it captured back first, as the loss pass does.
  const stepsOf = (turn: number) => game.history.slice(turns[turn].start, turns[turn].end).map((_, i) => turns[turn].start + i);
  cancelReplies(blows, answers, stays && ((blow, answer) => answer.turn > blow.turn && stepsOf(answer.turn).some(back => game.history[back].move.captures
    .some(square => stepsOf(blow.turn).some(step => game.history[step].move.captures.length > 0 && capturedBack(game, step, back, square))))));
  // The match with its trades taken out: `path[i]` is the lead before turn i, `floor[i]` the least lead from there on.
  const path = [leads[0]];
  for (const step of steps) path.push(path[step.turn] + step.left);
  const floor = [...path];
  for (let i = floor.length - 2; i >= 0; i--) floor[i] = Math.min(floor[i], floor[i + 1]);
  let best: (Clause & { turn: number }) | null = null, top = 0;
  for (const { turn, left } of blows) {
    const before = path[turn], kept = floor[turn + 1] - before;
    const gain = kept <= 0 ? 0 : kept < left ? (kept + left) / 2 : left;
    if (gain < SMALLEST || before + gain < LEVEL) continue;
    const clause = clausesOf(game, turns, turn, mine).reduce<Clause | null>((a, b) => a && a.value >= b.value ? a : b, null);
    if (!clause || clause.value < gain / 2) continue;
    // The loss pass has already ruled out trades. Do not restore one through a whole-turn gain.
    if (!includeCaptures && clause.kind !== 'promotion' && clause.kind !== 'return') continue;
    // A loss on time names only a capture that stayed lost, as a resignation does.
    if (stays && clause.kind !== 'promotion' && clause.kind !== 'return' && !stays(turn)) continue;
    const score = (chance(before + gain) - chance(before) + gain / (mine ? 1800 : 4000)) * clause.weight;
    if (score >= enough && score >= top * EQUAL) { best = { ...clause, turn }; top = Math.max(top, score); }
  }
  return best;
}

/** The piece that gives the final check: the one that moved when it is among them, and the card that sent it. */
function mater(game: Match, mine: boolean): { who: string; how: string } | null {
  const { pos } = game, move = game.history.at(-1)!.move, checkers = checkersOf(game.context, pos);
  if (!checkers.length) return null;
  const moved = checkers.find(checker => checker.sq === move.to), type = typeOf(pos.board[(moved ?? checkers[0]).sq]);
  if (!pieces[type]) return null;
  const card = moved && move.power && move.from !== move.to ? ` with ${move.via ? 'Mirror' : spentName(move)}` : '';
  // A king next to a Mercy king gives check without a power. Only Death Touch itself takes the credit of its name.
  const touch = type === K && game.context.rules.kings[pos.turn ^ 1]?.power === 'DeathTouch';
  const what = touch ? 'Death Touch' : pieces[type].name;
  return { who: mine ? `Your ${what}` : touch ? what : type === P ? 'A Pawn' : `The ${what}`, how: `gave checkmate${card}` };
}
/** The same words inside a sentence. */
const inside = (who: string) => who.replace(/^(Your|The|A) /, article => article.toLowerCase());

/** Has the side to move a step after which no single capture costs it a piece? Two plies of plain exchange, no search. */
function canHold(context: Match['context'], pos: Position): boolean {
  const side = pos.turn, before = leadOf(pos, side);
  let tries = 0;
  for (const move of context.legalMoves(pos)) {
    const after = context.makeMove(pos, move);
    if (after.turn === side) continue;
    if (++tries > 30) return false;
    const spare = leadOf(after, side) - before + 150;
    if (context.pseudoMoves(after, 'captures').every(reply => {
      const loss = reply.captures.reduce((sum, square) => sum + worth(after.board[square]), 0);
      if (loss <= spare) return true;
      const next = context.makeMove(after, reply), code = next.board[reply.to];
      return !!code && next.turn === side && loss - worth(code) <= spare
        && context.pseudoMoves(next, 'captures').some(back => back.captures.includes(reply.to));
    })) return true;
  }
  return false;
}

/**
 * The reason of a finished match for `player`, or null when no line is certain. `game` holds committed steps only.
 * Ask once per result: a call replays nothing, but a restart looks at the moves of up to two positions.
 */
export function resultReason(game: Match, player: Color, { resigned = null, timedOut = false }: ReasonEnding = {}): ResultReason | null {
  const { history, status, pos } = game;
  if (!history.length || history[0].pos.board.some(code => code && !name(code))) return null; // a piece that this page cannot name
  const turns = turnsOf(history), end = history.length, final = leadOf(pos, player);
  const line = (text: string, step: number, kind: ReasonKind, from: number | null = null): ResultReason => ({ text, move: moveOf(history, step), kind, from });
  /** The start of the player's last turn, or the end of the match when the player is to move, if there is a choice of moves. */
  const lastTurn = () => {
    const start = pos.turn === player && status === 'playing' ? turns.at(-1)!.side === player ? turns.at(-1)!.start : end : turns.filter(turn => turn.side === player).at(-1)?.start;
    return start !== undefined && game.context.legalMoves(game.positionAfter(start)).length > 1 ? start : null;
  };

  if (resigned === null && status !== 'checkmate') return status === 'playing' ? null : drawReason();
  const winner = (resigned !== null ? resigned ^ 1 : pos.turn ^ 1) as Color, mine = winner === player;
  const ahead = mine ? final : -final;
  if (timedOut && ahead < CLEARLY) return !mine && final >= CLEARLY ? line('You were ahead when your time ran out.', end - 1, 'time', lastTurn()) : null;
  const loss = !mine && !timedOut ? biggestLoss(game, turns, winner) : null;
  const blow = loss ?? (ahead > -AHEAD ? bestBlow(game, turns, winner, mine, !mine ? ENOUGH.loss : resigned === null ? ENOUGH.win : ENOUGH.crown, mine || timedOut, !mine && timedOut ? keptGain(game, turns, winner) : undefined) : null);
  if (blow) return line(`${resigned === null ? 'Checkmate. ' : ''}${blow.words} on move ${moveOf(history, blow.step)}.`, blow.step, blow.kind, mine ? null : restart(blow.turn, BEFORE_BLOW));
  if (resigned !== null) return null;
  const by = mater(game, mine);
  if (!by) return null;
  if (!mine && final >= AHEAD) return line(`You were ahead when ${inside(by.who)} gave checkmate.`, end - 1, 'mate', restart(turns.length, BEFORE_MATE));
  if (mine && final <= -AHEAD) return line(`You were behind until ${inside(by.who)} gave checkmate.`, end - 1, 'mate');
  return line(`${by.who} ${by.how} on move ${moveOf(history, end - 1)}.`, end - 1, 'mate', mine ? null : restart(turns.length, BEFORE_MATE));

  /** The latest fair start among the player's turns before `turn`: `backs` says how many of his turns before, in order. */
  function restart(turn: number, backs: readonly number[]): number | null {
    const own = turns.slice(0, turn).filter(one => one.side === player);
    for (const back of backs) {
      const start = own.at(-back)?.start;
      if (start !== undefined && own.length >= back && leadOf(history[start].pos, player) >= FAIR && canHold(game.context, history[start].pos)) return start;
    }
    return null;
  }

  function drawReason(): ResultReason | null {
    const last = history[end - 1], rival = (player ^ 1) as Color;
    if (status === 'stalemate') {
      if (pos.turn === rival) return final >= AHEAD ? line(`The ${kingLabel(game.rules.kings[rival]?.king, rival)} had no move left after move ${moveOf(history, end - 1)}.`, end - 1, 'draw', lastTurn()) : null;
      return final <= -AHEAD ? line('You had no move left, and that saved you.', end - 1, 'draw') : null;
    }
    if (status === 'drawMaterial') {
      const victim = last.move.captures.length === 1 ? last.pos.board[last.move.captures[0]] : 0;
      if (!victim || colorOf(victim) !== player || pos.board.includes(victim)) return null;
      const code = last.pos.board[last.move.from], type = typeOf(code);
      return line(`The ${type === K ? kingLabel(game.rules.kings[rival]?.king, rival) : name(code)} captured your last ${name(victim)} on move ${moveOf(history, end - 1)}.`, end - 1, 'draw', restart(turns.length, BEFORE_BLOW));
    }
    if (final < CLEARLY) return null;
    if (status === 'drawRepetition') return line('Same position three times. You were ahead.', end - 1, 'draw', lastTurn());
    if (status === 'draw50') return line('You were ahead, but 100 actions passed without a capture or pawn move.', end - 1, 'draw');
    return null;
  }
}
