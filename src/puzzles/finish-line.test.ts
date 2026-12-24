import { describe, expect, it } from 'vitest';
import type { Game } from '../game';
import { setPuzzles } from './daily';
import { finishLine } from './finish-line';
import { TACTICS_PACK, TEACHING_PACK } from './index';
import { judgeTurn, puzzleGame } from './play';
import { SEASON_1 } from './season-1';
import type { PuzzleTreeNode, TacticPuzzle } from './types';

/** The game after these actions. */
function played(p: TacticPuzzle, lans: readonly string[]): Game {
  const game = puzzleGame(p);
  expect(game.playLan(lans), `${p.id}: ${lans.join(' ')}`).toBe(lans.length);
  return game;
}

/** Visit each finish that the judge accepts, with the Bot's real replies: the actions of the tree, or with no tree each legal action. */
function finishes(p: TacticPuzzle, visit: (game: Game) => void) {
  const game = puzzleGame(p), solver = game.pos.turn;
  const walk = (node?: PuzzleTreeNode) => {
    for (const lan of node ? Object.keys(node.moves) : game.legal.map(m => game.context.toLan(game.pos, m))) {
      expect(game.playLan([lan]), `${p.id}: ${lan}`).toBe(1);
      const next = node?.moves[lan];
      if (game.pos.turn === solver && game.status === 'playing') walk(next);
      else {
        const verdict = judgeTurn(p, game);
        if (verdict.kind === 'solved') visit(game);
        if (verdict.kind === 'reply') {
          game.playLan(verdict.lans);
          walk(verdict.lans.reduce<PuzzleTreeNode | undefined>((at, reply) => at?.moves[reply], next));
          for (const _ of verdict.lans) game.undo();
        }
      }
      game.undo();
    }
  };
  walk(p.tree);
}

/** A line of the player's last action: short, in the game's words, and "checkmate" only for a checkmate. */
function checkLine(line: string, game: Game, id: string) {
  expect(line, id).toMatch(/^(Your|With|You use|Sky Lift|Salvation|Sacrifice) .*[a-z0-9]\.$/);
  expect(line.length, line).toBeLessThanOrEqual(60);
  expect(line.includes('checkmate'), `${id}: ${line}`).toBe(game.status === 'checkmate');
  expect(line, id).not.toMatch(/\b(tak(e|es|en|ing)|computer|vault|undefined|correct)\b|—/i);
}

describe('the line after a solve', () => {
  it('Daily 25, puzzle 3: the Knight finish does not say that the King mates', () => {
    const p = setPuzzles(25)[2];
    expect(finishLine(p, played(p, ['Gg5-c1!', 'Md1-c2', 'Nd4xc2']))).toBe('Your Knight captures on c2: checkmate.');
    expect(finishLine(p, played(p, p.solutionLans))).toBe(p.explanation);
  });

  it('Daily 75, puzzle 2: the written last move after a different start tells the move', () => {
    const p = setPuzzles(75)[1], lans = ['!F:b7', 'Ke6-e7', 'Rb8xa8', 'd6-d8=Q'];
    expect(lans.at(-1)).toBe(p.solutionLans.at(-1));
    expect(finishLine(p, played(p, lans))).toBe('Your Pawn becomes a Queen on d8: checkmate.');
  });

  // Learn, the practice shot and One Hop show the explanation itself, and they use the teaching pack only. When a
  // teaching puzzle gets a second finish, this count is not 0: then they need finishLine too.
  it('every set: each finish that is not the written one tells its own last action', () => {
    const told: Record<string, number> = {}, sameEnd: string[] = [];
    for (const [set, pack] of Object.entries({ season: SEASON_1, teaching: TEACHING_PACK, tactics: TACTICS_PACK })) {
      told[set] = 0;
      for (const p of pack) finishes(p, game => {
        const line = finishLine(p, game);
        if (game.history.map(h => h.lan).join(' ') === p.solutionLans.join(' ')) expect(line).toBe(p.explanation);
        else if (line === p.explanation) sameEnd.push(p.id);
        else { told[set]++; checkLine(line, game, p.id); }
      });
    }
    expect(told).toEqual({ season: 36, teaching: 0, tactics: 0 });
    // Two orders of the same moves: the same end position, and the explanation is true for both.
    expect(sameEnd).toEqual(['a-familiar-hand', 'two-for-tea']);
  }, 60_000);

  it('has a true sentence for the last action of each puzzle', () => {
    const lines = new Map([...SEASON_1, ...TEACHING_PACK, ...TACTICS_PACK].map(p => {
      const game = played(p, p.solutionLans), line = finishLine({ ...p, solutionLans: [] }, game);
      checkLine(line, game, p.id);
      return [p.id, line];
    }));
    for (const [id, line] of Object.entries({
      'ar-discover-shot': 'Your Archer shoots the Knight on e5: checkmate.',
      'bs-triple-mate': 'Your Beast captures on g7: checkmate.',
      'ms-swap-rook': 'Your Maester swaps places with your Rook: checkmate.',
      'og-knight-throw': 'Your Ogre pushes the Knight to f7: checkmate.',
      'kg-shadow-touch': 'Your King captures on d8: checkmate.',
      'kg-sky-sacrifice': 'Sacrifice returns your Archer to h6: checkmate.',
      'cd-salvation': 'Salvation returns your Rook to h1: checkmate.',
      'cd-sky-lift': 'Sky Lift swaps your Rook and Knight: checkmate.',
      'tc-c3-hop-one-hop': 'With Hop, your Queen moves to h8: checkmate.',
      'tc-c4-control-borrowed-move': 'With Control, your Rook captures on h7: checkmate.',
      'ar-queen-snipe': 'Your Archer shoots the Queen on d7.', // won material, no checkmate
      'two-empty-chairs': 'Your Paladin captures on a5.', // a draw
    })) expect(lines.get(id), id).toBe(line);
  });

  it('names a card that moves no piece of the player', () => {
    const p = TEACHING_PACK.find(q => q.id.startsWith('tc-c7'))!, game = played(p, p.solutionLans.slice(0, 3));
    expect(game.history.at(-1)!.move.power).toBe('freeze');
    expect(finishLine(p, game)).toBe('You use Freeze.');
  });
});
