/**
 * Three puzzles that start with a choice, for a playtest: put the Guard down, tear up one card, choose a king.
 * No page of the game opens them. The choice is made on this folder's own page; the turn that follows is a normal
 * puzzle of trial-pack.json, one for each choice, on the game's own board.
 */
import { Game } from '../../game';
import { POWER_READINGS } from '../../rules/readings';
import type { CardName, KingName, Move, PowerName } from '../../rules/engine';

export interface GuardTrial { kind: 'guard'; fen: string }
export interface TearTrial { kind: 'tear'; fen: string; cards: readonly CardName[]; right: CardName }
export interface KingTrial { kind: 'king'; fen: string; kings: readonly (readonly [KingName, PowerName])[]; right: KingName }
export type Trial = GuardTrial | TearTrial | KingTrial;

export const TRIALS: Readonly<Record<string, Trial>> = {
  'guard-one': { kind: 'guard', fen: '8/3k4/6r1/4r3/3q4/8/2PP4/2K5 w - - 0 1 g1.0' },
  'guard-two': { kind: 'guard', fen: '2k5/8/8/8/8/4r3/PPPs3r/1K6 w - - 0 1 g1.0' },
  'guard-three': { kind: 'guard', fen: '5r2/3a3q/3k4/8/8/6s1/7P/1M5K w - - 0 1 g1.0' },
  'tear-one': { kind: 'tear', fen: '1k6/pp6/2S5/1mP5/1q6/8/6Q1/6K1 w - - 0 1 lnb', cards: ['Flight', 'Salvation', 'Control'], right: 'Control' },
  'tear-two': { kind: 'tear', fen: '2k5/1ppp2R1/5O2/6a1/6r1/8/8/1K6 w - - 0 1', cards: ['Strike', 'Control', 'Vault'], right: 'Strike' },
  'tear-three': { kind: 'tear', fen: '1k6/1ppQ1q2/Sa6/8/8/8/8/1K6 w - - 0 1 lnb', cards: ['Flight', 'Salvation', 'Vault'], right: 'Vault' },
  'king-one': { kind: 'king', fen: '8/8/8/5B2/3b4/4k3/4q1PA/4K3 w - - 0 1', kings: [['Flame', 'Strike'], ['Spirit', 'HolyLight'], ['Shadow', 'DeathTouch']], right: 'Shadow' },
  'king-two': { kind: 'king', fen: 'k7/8/1M3a2/4Q3/8/1pP5/1pq5/K7 w - - 0 1', kings: [['Mud', 'Leap'], ['Shadow', 'DeathTouch'], ['Spirit', 'HolyLight']], right: 'Spirit' },
  'king-three': { kind: 'king', fen: '1RG1k3/2M2p2/8/5N2/8/1P6/P7/K1q5 w - - 0 1', kings: [['Flame', 'Strike'], ['Stratus', 'Flight'], ['Mud', 'Leap']], right: 'Stratus' },
};

/** This trial predates the shorter Death Touch. The choice and its puzzle keep the same reach. */
export function trialGame(trial: Trial, king?: readonly [KingName, PowerName]): Game {
  const game = new Game(undefined, { ...POWER_READINGS.wall, ...(trial.kind === 'guard' ? { guardReserve: 'any' } : king ? { kings: [{ king: king[0], power: king[1] }, null] } : {}) });
  game.load(game.context.fromFen(trial.fen));
  return game;
}

/** Put the waiting Guard on `square`. Returns the checkmates that the Bot then has, or `undefined` when the square is not empty. */
export function placeGuard(game: Game, square: number): { move: Move; mates: Move[] } | undefined {
  const move = game.legal.find(m => m.drop && !m.power && m.to === square);
  if (!move) return undefined;
  const after = game.context.makeMove(game.pos, move);
  const mates = game.context.legalMoves(after).filter(m => { const next = game.context.makeMove(after, m); return next.turn !== after.turn && game.context.status(next) === 'checkmate'; });
  return { move, mates };
}
