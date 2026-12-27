/**
 * Public match events. main.ts tells them; the opponent's king, the music, the king powers and the first minutes listen.
 *
 *   const stop = onDrama('check', ({ yours, square }) => …);
 *
 * - Subscribe when your module loads: a new listener hears the next event, and nothing that came before it.
 * - An event tells only what both players can see. It never holds the Bot's search, its level or its opinion, a hint, a
 *   puzzle's stored reply, a drawn card or an army that is not on the board yet. Each value is a plain copy: a listener
 *   cannot reach the game through it.
 * - Events arrive at once and in order. With no listener nothing is worked out. An error in a listener goes to the
 *   console, and the game and the other listeners go on.
 *
 * One turn in a game against the Bot:
 *   moveStaged … undo … moveStaged, moveCommitted, handOver, botThinking, botAnswers, replyMove, handOver
 * cardPlayed or powerCast comes just before the moveStaged or the replyMove that it belongs to, and check just after.
 * They come as the board starts to show the action; contact comes later, at the blow. Count captures on moveCommitted
 * and replyMove, because a staged move can go back. Only those two events can tell mate.
 *
 * - A loaded game sends matchStart with what stands on the board (`resumed`, `lost`, `check`), and none of its old moves.
 *   A finished game that opens again has `over`, and sends no matchEnd.
 * - Against a person your turn commits, and hands over, when the server has accepted it. After a lost connection the
 *   missed moves do not come: handOver has the `check` of the new board. matchEnd comes with the server's word.
 * - A puzzle opens its board again after a written reply or a wrong move: that comes as matchLeft and matchStart, with no replyMove.
 * - A Replay sends nothing.
 */
import { B, colorOf, NAMES, PLAIN_KINGS, Q, R, TAG_POWER, typeOf, type CardName, type Color, type KingName, type Move, type PieceType, type Position, type Status } from '../../rules/engine';
import type { Game } from '../../game';
import type { GameRules } from '../../game-rules';
import type { EndReason, View } from '../../match/protocol';
import { castOf } from './cast';
import { stateMarks } from './marks';

export type PieceName = Exclude<(typeof NAMES)[number], ''>;
/** A square is 0 to 63, as `data-square` has it: a1 is 0 and h8 is 63. A side is 0 for White and 1 for Black. */
export interface Stood { readonly piece: PieceName; readonly side: Color; readonly square: number }
/** The side that acts, and whether that is the player on this device. */
interface Actor { readonly by: Color; readonly yours: boolean }
/** `via` names the Mirror card that plays another card. */
export interface Cast { readonly kind: 'card' | 'power'; readonly name: CardName; readonly via: 'Mirror' | 'MirrorB' | null }

/** One action. A Haste turn has two, and each bite of a Beast is staged alone, then committed as one. */
export interface DramaMove extends Actor {
  /** The piece on `from`, or the piece that enters the board. A power can act on an enemy piece. Null for an empty square (Earth Quake). */
  readonly piece: PieceName | null;
  readonly from: number;
  /** Equal to `from` for a shot, and for a power that moves no piece. */
  readonly to: number;
  /** The enemy pieces that it takes. A Paladin that leaves the board after its own capture is not here. */
  readonly captured: readonly Stood[];
  readonly cast: Cast | null;
  /** The side whose king stands in check now. */
  readonly check: Color | null;
  /** The piece that an Ogre pushes, on the square that it leaves. */
  readonly pushed?: Stood;
  /** The piece that trades places with the mover, on the square that it leaves. */
  readonly swapped?: Stood;
  /** What a pawn becomes, or the piece that comes back in its place (Sacrifice). */
  readonly promo?: PieceName;
  /** The king castles. */
  readonly castled?: boolean;
  /** A bishop, rook or queen passes over a piece. */
  readonly leapt?: boolean;
}
/** Only moves that have entered the game can tell checkmate. */
interface PlayedMove extends DramaMove {
  readonly mate: boolean;
}
/** `targets`: the squares that it acts on, the main one first; empty when it changes no square (Growth). */
export interface DramaCast extends Actor, Cast { readonly from: number; readonly to: number; readonly targets: readonly number[]; readonly staged: boolean }
export type DramaMode = 'bot' | 'gauntlet' | 'puzzle' | 'try' | 'online';

export interface DramaEvents {
  /** A match is on the screen, and its `.play-game` is in the page. The same match sends it again when its screen is built again. */
  matchStart: {
    readonly mode: DramaMode; readonly you: Color; readonly turn: Color;
    /** The king that each side shows. */
    readonly kings: readonly [KingName, KingName];
    /** The match has moves already. */
    readonly resumed: boolean;
    /** The match ended before: its result stands on the screen. */
    readonly over: boolean;
    /** The players still place their armies. On this device no event tells when that ends: the first move or botThinking follows. */
    readonly arranging: boolean;
    readonly check: Color | null;
    /** The pieces that the other side has taken from each side, in order; also those that a card brought back. */
    readonly lost: readonly [readonly PieceName[], readonly PieceName[]];
  };
  /** The turn passes `to` a side. */
  handOver: { readonly to: Color; readonly yours: boolean; readonly check: Color | null };
  /** You put an action on the board. Undo can still take it back. */
  moveStaged: DramaMove;
  /** Your turn is final: one event for each of its actions. */
  moveCommitted: PlayedMove;
  /** The opponent plays an action. */
  replyMove: PlayedMove;
  /** A card or a king's power is used. `staged`: it is yours, and Undo can still take it back. */
  cardPlayed: DramaCast;
  powerCast: DramaCast;
  /** You took your last staged action back. `check` is the state after it. */
  undo: DramaMove;
  /** A king comes into danger: his `square`, and the squares that attack him (`from`). `check` in a later event tells when it ends. */
  check: { readonly side: Color; readonly yours: boolean; readonly square: number; readonly from: readonly number[] };
  /** The blow lands on the board. `animated` is false when the board shows no motion. */
  contact: Actor & { readonly piece: PieceName | null; readonly from: number; readonly captured: Stood; readonly animated: boolean; /** The drawn movement says when the captured one's medal may leave (ms from now), and from how many squares to the right. `by`: there the winner stands then. `stand`: the squares of all others. */ readonly medal?: { readonly wait: number; readonly x: number; readonly by?: number; readonly stand?: readonly number[] } };
  /** The Bot starts to think. After a fault there is no botAnswers, and Try again sends botThinking again. */
  botThinking: Actor;
  /** The Bot plays its answer now. */
  botAnswers: Actor;
  /** `winner` is null for a draw. `solved`: a puzzle that ends without checkmate. */
  matchEnd: { readonly winner: Color | null; readonly result: 'win' | 'loss' | 'draw'; readonly how: EndReason | 'solved' | 'crown' };
  /** The match leaves the screen: Home, a new match, or the same match that is built again. */
  matchLeft: { readonly over: boolean };
}
export type DramaName = keyof DramaEvents;
type Listener<K extends DramaName> = (event: DramaEvents[K]) => void;

const listeners: { [K in DramaName]?: Set<Listener<K>> } = {};
/** Hear one kind of event. The returned function ends it. */
export function onDrama<K extends DramaName>(name: K, run: Listener<K>): () => void {
  const set = (listeners[name] ??= new Set() as never) as Set<Listener<K>>;
  set.add(run);
  return () => { set.delete(run); };
}
// The console only: an uncaught error, or a promise that fails, would open the page's "Reload game" bar (interface/entry.ts).
const report = (error: unknown) => console.error('A drama listener failed.', error);
/** Tell one event. `event` runs only when somebody listens; null tells nothing. */
function tell<K extends DramaName>(name: K, event: () => DramaEvents[K] | null): void {
  const set = listeners[name] as Set<Listener<K>> | undefined;
  if (!set?.size) return;
  try {
    const told = event();
    if (told) for (const run of [...set]) try {
      const late: unknown = run(told);
      if (late instanceof Promise) late.catch(report);
    } catch (error) { report(error); }
  } catch (error) { report(error); }
}

/** The match on the screen. main.ts tells each fact at its place; this keeps a fact from being told twice. */
let you: Color = 0, turn: Color = 0, open = false, over = false, thinks = false;
const actor = (by: Color): Actor => ({ by, yours: by === you });
const other = (side: Color) => (side ^ 1) as Color;
const pieceAt = (pos: Position, square: number) => pos.board[square] ? NAMES[typeOf(pos.board[square])] as PieceName : null;
const danger = (rules: GameRules, pos: Position) => {
  const { check: square, threats } = stateMarks(rules, pos);
  return square == null ? null : { side: colorOf(pos.board[square]), square, from: threats?.map(threat => threat.sq) ?? [] };
};
/** Who acts: with a power or a new piece the side to move. Else the piece's own side, because between two bites the turn has passed already. */
const actorOf = (before: Position, move: Move): Color => move.power || !before.board[move.from] ? before.turn : colorOf(before.board[move.from]);
const taken = (before: Position, move: Move): Stood[] => move.captures
  .filter(square => before.board[square] && colorOf(before.board[square]) !== actorOf(before, move))
  .map(square => ({ piece: pieceAt(before, square)!, side: colorOf(before.board[square]), square }));
const stood = (pos: Position, square: number): Stood => ({ piece: pieceAt(pos, square)!, side: colorOf(pos.board[square]), square });
/** A bishop, rook or queen that passes over a piece (Leap, Hop). */
function leaps({ board }: Position, { from, to, castle, swap }: Move): boolean {
  const piece = typeOf(board[from]), files = (to & 7) - (from & 7), ranks = (to >> 3) - (from >> 3);
  if (castle || swap || piece !== B && piece !== R && piece !== Q || files && ranks && Math.abs(files) !== Math.abs(ranks)) return false;
  const step = Math.sign(files) + 8 * Math.sign(ranks);
  for (let square = from + step; step && square !== to; square += step) if (board[square]) return true;
  return false;
}
function castFor(rules: GameRules, before: Position, move: Move): Cast | null {
  return move.power ? { kind: rules.rules.hands[before.turn].length ? 'card' : 'power', name: TAG_POWER[move.power],
    via: move.via === 'mirror' ? 'Mirror' : move.via === 'mirrorb' ? 'MirrorB' : null } : null;
}
/** What `move` does from `before`; `now` is the position whose check it tells. */
const factsOf = (rules: GameRules, before: Position, move: Move, now: Position): DramaMove => ({
  ...actor(actorOf(before, move)), piece: pieceAt(before, move.from) ?? (move.drop ? NAMES[move.drop as PieceType] as PieceName : null), from: move.from, to: move.to,
  captured: taken(before, move), cast: castFor(rules, before, move), check: danger(rules, now)?.side ?? null,
  ...move.shove && { pushed: stood(before, move.shove.from) }, ...move.swap && before.board[move.to] && { swapped: stood(before, move.to) },
  ...move.promo && { promo: NAMES[move.promo] as PieceName }, ...move.castle && { castled: true }, ...leaps(before, move) && { leapt: true },
});
const played = (rules: GameRules, before: Position, move: Move, after: Position): PlayedMove => ({
  ...factsOf(rules, before, move, after), mate: rules.status(after) === 'checkmate',
});
/** An action that the board starts to show: its card or power, the action, then a king that it puts in danger. */
function act(name: 'moveStaged' | 'replyMove', rules: GameRules, before: Position, move: Move, after: Position) {
  if (move.pass) return;
  if (move.power) tell(rules.rules.hands[before.turn].length ? 'cardPlayed' : 'powerCast', () => ({
    ...actor(before.turn), ...castFor(rules, before, move)!, from: move.from, to: move.to, staged: name === 'moveStaged',
    targets: move.captures.length ? [...move.captures]
      : [...new Set(castOf(move, before)?.squares.filter(square => square !== move.from || move.from === move.to))],
  }));
  if (name === 'moveStaged') tell(name, () => factsOf(rules, before, move, after));
  else tell(name, () => played(rules, before, move, after));
  tell('check', () => {
    const now = danger(rules, after);
    return now && now.square !== danger(rules, before)?.square ? { ...now, yours: now.side === you } : null;
  });
}
/** The moves of your turn: history entries `from` up to `to`. */
function commit(game: Game, from: number, to: number) {
  for (let i = from; i < to; i++) {
    const { pos, move } = game.history[i];
    if (!move.pass) tell('moveCommitted', () => played(game.context, pos, move, game.positionAfter(i + 1)));
  }
}
function pass(to: Color, rules: GameRules, pos: Position) {
  if (to === turn) return;
  turn = to; thinks = false;
  tell('handOver', () => ({ to, yours: to === you, check: danger(rules, pos)?.side ?? null }));
}
function end(winner: Color | null, how: EndReason | 'solved' | 'crown') {
  if (!open || over) return;
  over = true; thinks = false;
  tell('matchEnd', () => ({ winner, how, result: winner === null ? 'draw' : winner === you ? 'win' : 'loss' }));
}

/** The one place that tells the events. Only main.ts calls it. */
export const drama = {
  start(game: Game, shown: Position, seat: Color, mode: DramaMode, ended: boolean, arranging: boolean): void {
    you = seat; turn = game.pos.turn; open = true; over = ended; thinks = false;
    tell('matchStart', () => {
      const lost: [PieceName[], PieceName[]] = [[], []], kings = game.rules.kings;
      for (const { pos, move } of game.history) for (const { side, piece } of taken(pos, move)) lost[side].push(piece);
      return { mode, you: seat, turn: game.pos.turn, kings: [kings[0]?.king ?? PLAIN_KINGS[0], kings[1]?.king ?? PLAIN_KINGS[1]],
        resumed: game.history.length > 0, over: ended, arranging, check: danger(game.context, shown)?.side ?? null, lost };
    });
  },
  left(): void {
    if (!open) return;
    open = false; thinks = false;
    tell('matchLeft', () => ({ over }));
  },
  staged(rules: GameRules, before: Position, move: Move, after: Position): void { act('moveStaged', rules, before, move, after); },
  /** `now`: the position after the undo, which is the position before the action. */
  undone(rules: GameRules, move: Move, now: Position): void { tell('undo', () => factsOf(rules, now, move, now)); },
  /** Your turn is in the game: its moves are the history from entry `from`. */
  committed(game: Game, from: number): void { commit(game, from, game.history.length); },
  /** End turn (`out`), or the turn that comes back. */
  handOver(out: boolean, game: Game): void { pass(out ? other(you) : you, game.context, game.pos); },
  thinking(): void { thinks = true; tell('botThinking', () => actor(other(you))); },
  /** The Bot's move, after the game has played it. */
  replied(rules: GameRules, before: Position, move: Move, after: Position): void {
    if (thinks) { thinks = false; tell('botAnswers', () => actor(before.turn)); }
    act('replyMove', rules, before, move, after);
  },
  contact({ before, move }: { before: Position; move: Move }, square: number, animated: boolean, medal?: DramaEvents['contact']['medal']): void {
    tell('contact', () => ({ ...actor(actorOf(before, move)), piece: pieceAt(before, move.from), from: move.from, animated, ...medal && { medal: { ...medal, stand: Array.from(before.board, (piece, sq) => piece && sq !== move.from && sq !== square ? sq : -1).filter(sq => sq >= 0) } },
      captured: { piece: pieceAt(before, square)!, side: colorOf(before.board[square]), square } }));
  },
  /** The end of a game on this device. With no `how` the board gives it; `how` names a resignation, a clock, a solved puzzle or the crown that the Bot king gave up. */
  ended(game: Game, how?: 'resignation' | 'timeout' | 'solved' | 'crown'): void {
    const mated = game.status === 'checkmate';
    if (how === 'resignation' || how === 'timeout') end(other(you), how);
    else if (mated) end(other(game.pos.turn), 'checkmate');
    else end(how ? you : null, how ?? game.status as Exclude<Status, 'playing'>);
  },
  /** A new revision of an online game. `since` is the revision that the page showed (-1: none), and `live` a connection with no gap. */
  arrived(game: Game, view: View, since: number, live: boolean): void {
    const news = view.last_commands.filter(command => command.seq > since).sort((a, b) => a.seq - b.seq);
    if (live && since >= 0 && news.length === view.revision - since) {
      const turns = news.flatMap(({ action }) => action.type === 'turn' || action.type === 'computer' && 'actions' in action ? [action.actions.length] : []);
      let ply = game.history.length - turns.reduce((sum, length) => sum + length, 0);
      if (ply >= 0) for (const length of turns) {
        const from = ply; ply += length;
        if (game.history[from]?.pos.turn === you) commit(game, from, ply);
        else for (let i = from; i < ply; i++) act('replyMove', game.context, game.history[i].pos, game.history[i].move, game.positionAfter(i + 1));
        // Your turn and a quick reply can come together: the turn still passes between them.
        if (ply < game.history.length) pass(game.history[ply].pos.turn, game.context, game.history[ply].pos);
      }
    }
    if (view.status === 'playing') pass(view.turn, game.context, game.pos);
    else if (view.status === 'finished' && view.result) end(view.result.winner, view.result.reason);
  },
};
