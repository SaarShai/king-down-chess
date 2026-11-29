/**
 * The Boss Dossier: a Versus banner before each battle. It names the battle step, the boss tier and
 * title, the boss king power and how many cards the boss holds (not which cards). One tap anywhere,
 * Fight, Enter or Escape starts the battle; the call comes one time only.
 */
import { button } from '../ui/kit.js';
import {
  TOTAL_BATTLES, bossPortrait, cardsCount, el, emblemArt, heartsLabel, img, kingLine, ownerWords, sentences, trapTab, viewId,
  type BattleSpec, type GauntletView,
} from './view-types';

export interface BossIntroModel { battle: BattleSpec; hearts: number; maxHearts: number; retry?: boolean }
export interface BossIntroActions { onFight(): void }
export interface BossIntroView { step: string; heading: string; subtitle: string; king: string; cards: string; hearts: string; fight: string; label: string }

export function bossIntroView(model: BossIntroModel): BossIntroView {
  const spec = model.battle, title = ownerWords(spec.title);
  const step = `Battle ${spec.index + 1} of ${TOTAL_BATTLES}`, heading = `${spec.tierLabel} — ${title}`;
  const king = kingLine(spec.bossKing), cards = cardsCount(spec.bossHand.length);
  return {
    step: model.retry ? `${step} · Retry` : step, heading, subtitle: ownerWords(spec.subtitle), king, cards,
    hearts: heartsLabel(model.hearts, model.maxHearts), fight: 'Fight',
    label: sentences(step, heading, king, cards),
  };
}

export function renderBossIntro(initial: BossIntroModel, actions: BossIntroActions): GauntletView<BossIntroModel> {
  const scrim = el('div', 'kd-gauntlet-scrim kd-gauntlet-intro-scrim');
  const banner = el('div', 'kd-gauntlet-intro kd-gauntlet-folio');
  const titleId = viewId('kd-gauntlet-intro-title');
  banner.setAttribute('role', 'dialog');
  banner.setAttribute('aria-modal', 'true');
  banner.setAttribute('aria-labelledby', titleId);
  scrim.append(banner);
  let fired = false, fight: HTMLButtonElement | null = null;
  const go = () => { if (fired) return; fired = true; actions.onFight(); };

  const draw = (model: BossIntroModel) => {
    const view = bossIntroView(model), spec = model.battle;
    banner.dataset.tier = String(spec.index);
    banner.setAttribute('aria-describedby', `${titleId}-facts`);
    const step = el('p', 'kd-gauntlet-intro-step', view.step);
    const title = el('h2', 'kd-gauntlet-intro-title', view.heading);
    title.id = titleId;
    const faces = el('div', 'kd-gauntlet-intro-faces');
    faces.setAttribute('aria-hidden', 'true');
    faces.append(img(bossPortrait(spec.index), 'kd-gauntlet-intro-portrait'));
    if (spec.bossKing) faces.append(img(emblemArt(spec.bossKing.king), 'kd-gauntlet-intro-emblem'));
    const facts = el('ul', 'kd-gauntlet-intro-facts');
    facts.id = `${titleId}-facts`;
    for (const line of [view.subtitle, view.king, view.cards, view.hearts]) if (line) facts.append(el('li', '', line));
    fight = button(view.fight, { kind: 'main', onPress: () => go() });
    fight.classList.add('kd-gauntlet-primary', 'kd-gauntlet-fight');
    banner.replaceChildren(step, title, faces, facts, fight);
  };
  scrim.addEventListener('click', () => go());
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); go(); }
    else trapTab(event, fight ? [fight] : []);
  });
  draw(initial);
  return { element: scrim, update: draw, focus: () => fight?.focus(), dispose: () => scrim.remove() };
}
