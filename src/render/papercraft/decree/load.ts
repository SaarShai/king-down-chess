import type { GameRules } from '../../../game-rules';
import type { Position } from '../../../rules/engine';
import type { PaperBoardScene } from '../PaperBoardScene';
import type { Stage } from './Stage';

/** Start on entry to a match that can cast. No download or extra draw in a plain game. */
export function prepareDecrees(scene: PaperBoardScene) {
  let stage: Stage | undefined, loading = false, disposed = false;
  let context: GameRules, at: Position;
  return {
    get stage() { return stage; },
    position(rules: GameRules, pos: Position) {
      context = rules; at = pos;
      if (stage) { stage.position(rules, pos); return; }
      if (loading || !rules.rules.hands.some(h => h.includes('Burn'))) return;
      loading = true;
      void import('./Stage').then(m => {
        if (disposed) return;
        stage = new m.Stage(scene);
        stage.position(context, at);
      }, () => { loading = false; }); // Keep the original paper timeline on a first offline visit.
    },
    dispose() { disposed = true; stage?.dispose(); },
  };
}
