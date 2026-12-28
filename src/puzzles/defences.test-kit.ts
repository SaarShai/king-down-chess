import assert from 'node:assert/strict';
import { judgeTurn, puzzleGame } from './play';
import type { PuzzleTreeNode, TacticPuzzle } from './types';

/** Each prefix has one history. Judge it once, then undo each branch before trying its siblings. */
export function expectDefences(p: TacticPuzzle) {
  const game = puzzleGame(p), solver = game.pos.turn;
  const walk = (node: PuzzleTreeNode, turns: number, line: string) => {
    const children = Object.entries(node.moves);
    if (!children.length) {
      assert(turns <= (p.turns ?? 1), line);
      if (p.goal === 'stuck' && game.pos.turn === solver) assert.equal(game.status, 'stalemate', line);
      else assert.equal(judgeTurn(p, game).kind, 'solved', line);
      return;
    }
    const before = game.context.repetitionIdentity(game.pos), depth = game.history.length;
    for (const [lan, child] of children) {
      const mover = game.pos.turn, path = line + ' ' + lan;
      assert.equal(game.playLan([lan]), 1, path);
      if (child.key !== undefined) assert.equal(game.context.positionKey(game.pos), child.key, path);
      const ended = mover === solver && game.pos.turn !== solver;
      const done = turns + Number(ended);
      if (ended && Object.keys(child.moves).length) {
        const verdict = judgeTurn(p, game);
        if (verdict.kind === 'reply') {
          assert(verdict.remainingTurns >= (p.goal === 'stuck' ? 0 : 1), path);
          assert(verdict.remainingTurns <= (p.turns ?? 1) - done, path);
        } else assert.equal(verdict.kind, 'solved', path);
      }
      walk(child, done, path);
      assert.equal(game.undo(), true, path);
      assert.equal(game.history.length, depth, path);
      assert.equal(game.context.repetitionIdentity(game.pos), before, path);
    }
  };
  walk(p.tree!, 0, p.id);
}
