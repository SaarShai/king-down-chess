/**
 * The Wax-Seal Battle Strip: a 32 px bar over the game screen during a Gauntlet run. It shows the
 * mode seal, the five battle seals, the hearts, the boss of this battle and a Leave control.
 * The game screen moves down by `--gauntlet-bar` while `:root[data-gauntlet='on']` is set (gauntlet.css).
 */
import { button } from '../ui/kit.js';
import {
  battleNodes, el, heartsLabel, heartsText, modeSeal, ownerWords, sealRow,
  type BattleNode, type GauntletRunState, type GauntletView,
} from './view-types';

export type HudModel = Pick<GauntletRunState, 'mode' | 'dailyNumber' | 'battleIndex' | 'hearts' | 'maxHearts' | 'outcomes' | 'battles' | 'status'>;
export interface HudActions { onLeave(): void }
export interface HudView {
  seal: string; nodes: BattleNode[]; hearts: { left: number; max: number; text: string; label: string };
  boss: { tier: string; title: string; text: string } | null; label: string;
}

export function hudView(state: HudModel): HudView {
  const live = state.status === 'playing' || state.status === 'drafting' || state.status === 'selecting';
  const nodes = battleNodes(state.outcomes, live ? state.battleIndex : -1);
  const spec = state.battles[state.battleIndex];
  const boss = spec ? { tier: spec.tierLabel, title: ownerWords(spec.title), text: `${spec.tierLabel} · ${ownerWords(spec.title)}` } : null;
  const seal = modeSeal(state.mode, state.dailyNumber);
  const hearts = { left: Math.max(0, state.hearts), max: state.maxHearts, text: heartsText(state.hearts, state.maxHearts), label: heartsLabel(state.hearts, state.maxHearts) };
  const at = Math.min(state.battleIndex, nodes.length - 1) + 1;
  return { seal, nodes, hearts, boss, label: `${seal}. Battle ${at} of ${nodes.length}${boss ? `: ${boss.text}` : ''}. ${hearts.label}.` };
}

export function renderHud(state: HudModel, actions: HudActions): GauntletView<HudModel> {
  const bar = el('div', 'kd-gauntlet-hud');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Gauntlet progress');
  const leave = button('Leave', { kind: 'quiet', onPress: () => actions.onLeave() });
  leave.classList.add('kd-gauntlet-leave');
  leave.setAttribute('aria-label', 'Leave the gauntlet');
  const draw = (model: HudModel) => {
    const view = hudView(model);
    const seal = el('span', 'kd-gauntlet-hud-seal', view.seal);
    const hearts = el('span', 'kd-gauntlet-hearts');
    hearts.setAttribute('aria-label', view.hearts.label);
    hearts.setAttribute('role', 'img');
    for (let i = 0; i < view.hearts.max; i++) {
      const heart = el('span', 'kd-gauntlet-heart');
      heart.dataset.full = String(i < view.hearts.left);
      heart.setAttribute('aria-hidden', 'true');
      hearts.append(heart);
    }
    const count = el('span', 'kd-gauntlet-hearts-text', view.hearts.text);
    count.setAttribute('aria-hidden', 'true');
    hearts.append(count);
    const boss = el('span', 'kd-gauntlet-hud-boss');
    if (view.boss) boss.append(el('b', 'kd-gauntlet-hud-tier', view.boss.tier), el('span', 'kd-gauntlet-hud-title', view.boss.title));
    bar.dataset.status = model.status;
    bar.title = view.label;
    bar.replaceChildren(seal, sealRow(view.nodes, 'kd-gauntlet-seals kd-gauntlet-hud-seals'), hearts, boss, leave);
  };
  draw(state);
  return { element: bar, update: draw, focus: () => leave.focus(), dispose: () => bar.remove() };
}
