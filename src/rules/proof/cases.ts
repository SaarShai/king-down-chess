/**
 * Test helper: one sentence of docs/RULES.md as a position, the moves played from it and what must be true after them.
 * The rules are those of the public game (`gameConfig('play')`), so a case speaks the names of the page: `Spirit:Mercy`,
 * `Hop`, `Morph`, `Mirror`. Only the `*.test.ts` files of this folder import it.
 */
import { RELEASED_CARDS } from '../../content/cards';
import { Game } from '../../game';
import type { Status } from '../engine';
import { gameConfig } from '../game-config';
import { parseKings, type CardName, type Rules } from '../rules';
import { toFen } from '../setup';

export interface Setup {
  /** `"Spirit:Mercy,Shadow:Darkness"`: White, then Black. One name gives both sides that king; `none` is a plain king. */
  kings?: string;
  /** Page names, `"Freeze,Hop"` for both sides, `"Freeze/Hop,Burn"` for White and Black apart. */
  hand?: string;
  /** Castling and en passant. */
  classic?: boolean;
  /** A match that began before the first update: Death Touch reaches 2 squares (rules/readings.ts, `wall`). */
  earlier?: boolean;
}
export interface Case extends Setup {
  /** The sentence of the page, or the combination, in plain words. */
  name: string;
  /** A FEN, or a back rank of eight letters. */
  fen: string;
  /** Moves in the notation of `toLan`, played in order. Each one must be legal. */
  play?: string;
  /** Moves that must be legal, that must not be legal, or the whole list of one square. */
  legal?: string;
  illegal?: string;
  only?: Readonly<Record<string, string>>;
  status?: Status;
  check?: boolean;
  turn?: 'w' | 'b';
  /** The first FEN field after the moves. */
  board?: string;
}

const KINGS: Readonly<Record<string, string>> = { frost: 'Frost', flame: 'Flame', sky: 'Stratus', earth: 'Mud', spirit: 'Spirit', shadow: 'Shadow' };
const squash = (text: string): string => text.toLowerCase().replace(/\s/g, '');
const words = (text = ''): string[] => text.split(/\s+/).filter(Boolean);

function kingsOf(text: string): Rules['kings'] {
  const one = (part: string): string => {
    const [king, power] = part.trim().split(':');
    return power ? `${KINGS[king.toLowerCase()] ?? king}:${power.replace(/\s/g, '')}` : 'none';
  };
  const [white, black = white] = text.split(',');
  return parseKings(`${one(white)},${one(black)}`);
}
function cardsOf(text: string): CardName[] {
  return text.split(',').map(squash).filter(Boolean).map(name => {
    const card = RELEASED_CARDS.find(c => squash(c.name) === name);
    if (!card) throw new Error(`no released card "${name}"`);
    return card.id;
  });
}

export function rulesOf({ kings, hand, classic, earlier }: Setup): Partial<Rules> {
  const config = gameConfig('play'), pair = kings ? kingsOf(kings) : [null, null] as const;
  const [white, black = white] = (hand ?? '').split('/').map(cardsOf);
  const mode = config.modeOf(pair.some(Boolean), white.length + black.length > 0);
  return { ...config.rules(mode, pair, [white, black]), ...(classic ? { classicChess: true } : {}), ...(earlier ? { deathTouchReach: true } : {}) };
}

export function open(c: Setup & { fen: string }): Game {
  const game = new Game('RNBQKBNR', rulesOf(c));
  if (/^[A-Z]{8}$/.test(c.fen)) game.newGame(c.fen);
  else game.load(game.context.fromFen(c.fen));
  return game;
}
export const lans = (game: Game): string[] => game.legal.map(m => game.context.toLan(game.pos, m));

export function play(game: Game, moves: string): Game {
  for (const lan of words(moves)) {
    if (game.status !== 'playing') throw new Error(`${lan}: the game is over (${game.status})`);
    const move = game.legal.find(m => game.context.toLan(game.pos, m) === lan);
    if (!move) throw new Error(`${lan} is not legal: ${lans(game).join(' ')}`);
    game.play(move);
  }
  return game;
}

/** What is not true, one line each. An empty list: the case holds. */
export function faults(c: Case): string[] {
  const out: string[] = [];
  let game: Game;
  try { game = play(open(c), c.play ?? ''); } catch (error) { return [(error as Error).message]; }
  const legal = lans(game), all = new Set(legal);
  if (game.status !== 'playing' && (c.legal || c.only)) out.push(`the game is over (${game.status}), so no move can be asked for`);
  if (!['legal', 'illegal', 'only', 'status', 'check', 'turn', 'board'].some(key => key in c)) out.push('the case asks nothing');
  for (const lan of words(c.legal)) if (!all.has(lan)) out.push(`${lan} must be legal`);
  for (const lan of words(c.illegal)) if (all.has(lan)) out.push(`${lan} must not be legal`);
  for (const [square, list] of Object.entries(c.only ?? {})) {
    const from = game.legal.filter(m => 'abcdefgh'[m.from & 7] + ((m.from >> 3) + 1) === square).map(m => game.context.toLan(game.pos, m)).sort().join(' ');
    const want = words(list).sort().join(' ');
    if (from !== want) out.push(`${square}: want [${want}], got [${from}]`);
  }
  if (c.status && game.status !== c.status) out.push(`status ${game.status}, want ${c.status}`);
  if (c.check !== undefined && game.inCheck !== c.check) out.push(`in check ${game.inCheck}, want ${c.check}`);
  const [board, turn] = toFen(game.pos).split(' ');
  if (c.turn && turn !== c.turn) out.push(`${turn} to move, want ${c.turn}`);
  if (c.board && board !== c.board) out.push(`board ${board}, want ${c.board}`);
  return out;
}
