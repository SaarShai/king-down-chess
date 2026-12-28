import { z } from 'zod';
import { Game } from '../game';
import { archiveV1, possibleEnding, rulesOfRecord, startFen } from './archive-rules';
import { gameConfig, type GameMode } from '../rules/game-config';
import { toFen } from '../rules/setup';
import { colorOf } from '../rules/engine';
import { POWER_READINGS } from '../rules/readings';
import { ALL_CARDS, KINGS, type CardName, type KingChoice, type KingName } from '../rules/rules';
import { moveNames, type ArchiveResult, type SoloRecord } from './archive-format';
import { MatchServiceError } from './store';

const play = gameConfig('play');
const rank = z.string().regex(/^[A-Z]{8}$/);
// All v1 names, move notation and boards are printable ASCII. Reject malformed JSON text
// (including NUL and lone surrogates) before the first database comparison on a retry.
const text = (limit: number) => z.string().min(1).max(limit).regex(/^[ -~]+$/);
const king = z.strictObject({ king: text(12), power: text(24) }).nullable();
const input = z.strictObject({
  version: z.union([z.literal(1), z.literal(2)]), id: z.uuidv4(), finishedMs: z.int().min(1).max(253402300799999),
  playedMs: z.int().nonnegative().optional(),
  seat: z.union([z.literal(0), z.literal(1)]), level: z.enum(['beginner', 'casual', 'club']),
  rows: z.tuple([rank, rank]), kings: z.tuple([king, king]), hand: z.array(text(24)).max(4),
  ending: z.enum(['checkmate', 'stalemate', 'draw50', 'drawRepetition', 'drawMaterial', 'resigned', 'timeout', 'surrender']),
  moves: z.array(text(120)).min(1).max(20000), finalFen: text(1024),
  reading: text(24).nullable().optional(), promotion: text(24).optional(), edition: z.int().min(1).max(9999).optional(),
}).refine(record => (record.version === 2) === (record.reading !== undefined) && (record.version === 2) === (record.promotion !== undefined)
  && (record.version === 2 || record.edition === undefined));
function invalid(): never { throw new MatchServiceError('INVALID_INPUT', 400, 'This match cannot be replayed.'); }
/** The page can be newer than this server for a moment. The device keeps the match and sends it again. */
function unknown(): never { throw new MatchServiceError('MATCH_INCOMPATIBLE', 409, 'This server does not know the rules of this match yet.'); }

export function readEnvelope(value: unknown) {
  const parsed = input.safeParse(value);
  if (!parsed.success) invalid();
  const data = parsed.data;
  data.id = data.id.toLowerCase();
  return data;
}

const PIECES = /^[PNBRQKALGMSOCVT]{8}$/;
const letters = (row: string) => [...row].sort().join('');
export function readSolo(value: unknown): SoloRecord {
  const { reading, promotion, ...data } = readEnvelope(value);
  const [white, black] = data.rows;
  if (!PIECES.test(white) || white.split('K').length !== 2 || letters(white) !== letters(black)) invalid();
  if (reading && !Object.hasOwn(POWER_READINGS, reading)) unknown();
  if (promotion !== undefined && promotion !== 'standard' && promotion !== 'lineup') unknown();
  const mode = play.modeOf(!!data.kings[0], !!data.hand.length);
  if (data.version === 2 && !reading !== (mode === 'pieces')) invalid();
  function choice(k: typeof data.kings[number]): KingChoice | null {
    if (!k) return play.hasPowers(mode) ? invalid() : null;
    const own = Object.hasOwn(KINGS, k.king) ? KINGS[k.king as KingName] as readonly string[] : [];
    return own.includes(k.power) ? k as KingChoice : invalid();
  }
  const hand = data.hand.map(name => ALL_CARDS.find(c => c === name) ?? invalid());
  if (hand.length && (hand.length !== archiveV1.handSize || new Set(hand).size !== hand.length)) invalid();
  return { ...data, kings: [choice(data.kings[0]), choice(data.kings[1])], hand, ...(data.version === 2 && { reading, promotion }) } as SoloRecord;
}

export interface VerifiedSolo {
  mode: GameMode;
  result: ArchiveResult;
  captures: number;
  cards: CardName[];
  frames: string[];
  rules: Game['rules'];
}

/** Never accept a position, rule switches, totals or a winner from a device. Check every action.
 * A legal replay cannot establish the identity of the Bot, clock expiry or who gave up. */
export async function verifySolo(data: SoloRecord): Promise<VerifiedSolo> {
  const { rows, kings, hand, moves, seat, ending } = data;
  const mode = play.modeOf(!!kings[0], !!hand.length);
  let game: Game;
  try {
    game = new Game(rows[0], rulesOfRecord(data));
    if (rows[0] !== rows[1]) game.load(game.context.fromFen(startFen(rows)));
  } catch { invalid(); }
  const frames = [toFen(game.pos)];
  let captures = 0;
  let yieldAt = performance.now() + 4;
  for (const token of moves) {
    if (performance.now() >= yieldAt) {
      await new Promise<void>(resolve => setImmediate(resolve));
      yieldAt = performance.now() + 4;
    }
    if (game.status !== 'playing') invalid();
    const move = game.legal[moveNames(game).indexOf(token)];
    if (!move) invalid();
    if (game.pos.turn === seat) {
      captures += move.captures.filter(s => game.pos.board[s] && colorOf(game.pos.board[s]) !== seat).length;
    }
    game.play(move);
    frames.push(toFen(game.pos));
  }
  if (frames[frames.length - 1] !== data.finalFen) invalid();
  if (!possibleEnding(game,seat,ending)) invalid();
  const result: ArchiveResult = game.status === 'playing' ? ending === 'surrender' ? 'won' : 'lost'
    : ending !== 'checkmate' ? 'drawn' : game.pos.turn === seat ? 'lost' : 'won';
  const cards = hand.filter((_, i) => !!((game.pos.used?.[seat] ?? 0) & (1 << i)));
  return { mode, result, captures, cards, frames, rules: game.rules };
}
