/**
 * The Start folio. Daily: one fixed warband, the five-battle trail, and Begin Daily or Resume Run (a Daily
 * with a saved run or a result of the day has no Begin). Practice: three starter warbands to choose from
 * (arrow keys move the choice), a seed tag and Begin Gauntlet. Both have Back to Home.
 */
import { button } from '../ui/kit.js';
import {
  cardsCount, dailyLine, el, sentences, handLine, kingLine, ownerWords, pieceName, viewId, warbandStrip,
  type BattleSpec, type GauntletMode, type GauntletView, type StarterView,
} from './view-types';

export interface StartSheetModel {
  mode: GauntletMode; dateKey: string | null; dailyNumber: number | null; seed: string;
  battles: readonly BattleSpec[];
  /** Daily: one warband. Practice: three. */
  starters: readonly StarterView[];
  /** The chosen Practice warband (default 0). */
  selected?: number;
  /** A saved run of this mode is in progress. */
  resumable?: boolean;
  /** False: no Begin (a Daily with a saved run, or a Daily that this device already played). Default true. */
  canBegin?: boolean;
}
export interface StartSheetActions {
  onBegin(starterIndex: number): void;
  onResume?(): void;
  onBack(): void;
  onSelect?(starterIndex: number): void;
}
export interface StartSheetView {
  heading: string; subline: string; begin: string | null; resume: string | null;
  /** The lead line of a Daily. */
  lead: string;
  trail: { step: string; tier: string; title: string }[];
  starters: { title: string; subtitle: string; king: string; cards: string; pieces: string }[];
  selected: number;
}

export function startSheetView(model: StartSheetModel): StartSheetView {
  const daily = model.mode === 'daily';
  const selected = daily ? 0 : Math.max(0, Math.min(model.starters.length - 1, model.selected ?? 0));
  return {
    heading: daily ? 'Daily Gauntlet' : 'Gauntlet',
    subline: daily ? dailyLine(model.dailyNumber, model.dateKey) : `Seed ${model.seed}`,
    begin: model.canBegin === false ? null : daily ? 'Begin Daily' : 'Begin Gauntlet',
    resume: model.resumable ? 'Resume Run' : null,
    lead: model.canBegin === false && !model.resumable
      ? 'This device played this Daily. A new Daily opens at 00:00 UTC.'
      : 'Everyone plays the same warband and the same five battles in this Daily.',
    trail: model.battles.map((spec, i) => ({ step: `Battle ${i + 1}`, tier: spec.tierLabel, title: ownerWords(spec.title) })),
    starters: model.starters.map(s => ({
      title: ownerWords(s.title), subtitle: ownerWords(s.subtitle), king: kingLine(s.king),
      cards: s.hand.length ? `${cardsCount(s.hand.length)}: ${handLine(s.hand)}` : 'No cards',
      pieces: [...s.back].map(pieceName).join(', '),
    })),
    selected,
  };
}

export function renderStartSheet(initial: StartSheetModel, actions: StartSheetActions): GauntletView<StartSheetModel> {
  const root = el('section', 'kd-gauntlet-start kd-gauntlet-folio');
  const titleId = viewId('kd-gauntlet-start-title');
  root.setAttribute('aria-labelledby', titleId);
  let model = initial, choices: HTMLButtonElement[] = [], first: HTMLElement | null = null;

  const select = (index: number, focus = false) => {
    model = { ...model, selected: index };
    choices.forEach((choice, i) => {
      choice.setAttribute('aria-pressed', String(i === index));
      choice.tabIndex = i === index ? 0 : -1;
    });
    if (focus) choices[index]?.focus();
    actions.onSelect?.(index);
  };

  const draw = (next: StartSheetModel) => {
    model = next;
    const view = startSheetView(model), daily = model.mode === 'daily';
    root.dataset.mode = model.mode;
    const head = el('header', 'kd-gauntlet-head');
    const title = el('h2', 'kd-gauntlet-title', view.heading);
    title.id = titleId;
    title.tabIndex = -1;
    const tag = el('span', daily ? 'kd-gauntlet-tag' : 'kd-gauntlet-tag kd-gauntlet-seed', view.subline);
    head.append(title, tag);

    const trail = el('ol', 'kd-gauntlet-trail');
    trail.setAttribute('aria-label', 'The five battles');
    for (const stop of view.trail) {
      const item = el('li', 'kd-gauntlet-trail-stop');
      item.append(el('span', 'kd-gauntlet-trail-step', stop.step), el('b', 'kd-gauntlet-trail-tier', stop.tier), el('span', 'kd-gauntlet-trail-title', stop.title));
      trail.append(item);
    }

    const body = el('div', 'kd-gauntlet-body');
    choices = [];
    if (daily) {
      const s = model.starters[0];
      if (s) {
        const card = el('div', 'kd-gauntlet-starter kd-gauntlet-starter-fixed');
        card.append(el('strong', 'kd-gauntlet-starter-title', view.starters[0].title), el('span', 'kd-gauntlet-starter-text', view.starters[0].subtitle), warbandStrip(s.back, s.king, s.hand, 'The Daily warband'));
        body.append(el('p', 'kd-gauntlet-lead', view.lead), card);
      }
    } else {
      const group = el('div', 'kd-gauntlet-starters');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Choose a starting warband');
      model.starters.forEach((s, i) => {
        const v = view.starters[i];
        const choice = el('button', 'kd-gauntlet-starter kd-gauntlet-choice');
        choice.type = 'button';
        choice.setAttribute('aria-pressed', String(i === view.selected));
        choice.tabIndex = i === view.selected ? 0 : -1;
        choice.setAttribute('aria-label', sentences(v.title, v.subtitle, v.king, v.cards));
        choice.append(el('strong', 'kd-gauntlet-starter-title', v.title), el('span', 'kd-gauntlet-starter-text', v.subtitle), warbandStrip(s.back, s.king, s.hand));
        choice.addEventListener('click', () => select(i));
        choices.push(choice);
        group.append(choice);
      });
      group.addEventListener('keydown', (event: KeyboardEvent) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step || !choices.length) return;
        event.preventDefault();
        select(((model.selected ?? 0) + step + choices.length) % choices.length, true);
      });
      body.append(group);
    }

    const foot = el('footer', 'kd-gauntlet-actions');
    const begin = view.begin ? button(view.begin, { kind: 'main', onPress: () => actions.onBegin(daily ? 0 : model.selected ?? 0) }) : null;
    begin?.classList.add('kd-gauntlet-primary');
    const back = button('Back to Home', { kind: 'quiet', onPress: () => actions.onBack() });
    if (view.resume && actions.onResume) {
      const resume = button(view.resume, { kind: 'main', onPress: () => actions.onResume?.() });
      resume.classList.add('kd-gauntlet-primary');
      if (begin) begin.dataset.kind = 'quiet';
      foot.append(...[resume, begin, back].filter(b => !!b));
      first = resume;
    } else {
      foot.append(...[begin, back].filter(b => !!b));
      first = (daily ? begin : choices[view.selected] ?? begin) ?? back;
    }
    root.replaceChildren(head, trail, body, foot);
  };
  draw(initial);
  return { element: root, update: draw, focus: () => first?.focus(), dispose: () => root.remove() };
}
