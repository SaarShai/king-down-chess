import type { GameRules } from '../../../game-rules';
import { hasDecree } from '../../../interface/play/cast';
import type { Position } from '../../../rules/engine';
import type { BoardState } from '../../effects/states';
import type { PaperBoardScene } from '../PaperBoardScene';
import type { Stage } from './Stage';

/** Start on entry to a match that can cast. No download or extra draw in a plain game. */
export function prepareDecrees(scene: PaperBoardScene, refresh?: (remaining: BoardState[]) => void) {
  let stage: Stage | undefined, loading = false, disposed = false;
  let context: GameRules, at: Position;
  let states: BoardState[] = [];
  return {
    get stage() { return stage; },
    states(list: BoardState[]) {
      states = list;
      return stage?.states(list) ?? list;
    },
    position(rules: GameRules, pos: Position) {
      // The other board owns its figures, poses and power effects.
      if (scene.pixels) { stage?.dispose(); stage=undefined; return; }
      context = rules; at = pos;
      if (stage) { stage.position(rules, pos); return; }
      const { hands, kings } = rules.rules;
      if (loading || !(hands.some(h => h.some(hasDecree)) || kings.some(k => k && hasDecree(k.power)))) return;
      loading = true;
      void import('./Stage').then(m => {
        loading = false;
        if (disposed || scene.pixels) return;
        stage = new m.Stage(scene, () => {
          // On a restore keep the ordinary shield until the painted one is ready.
          if (stage && states.some(s=>s.kind==='firewall')) refresh?.(stage.states(states));
        });
        stage.position(context, at);
        stage.states(states);
      }, () => { loading = false; }); // Keep the original paper timeline on a first offline visit.
    },
    dispose() { disposed = true; stage?.dispose(); },
  };
}
