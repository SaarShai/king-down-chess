import { button } from '../ui/kit.js';
import {
  cardsCount, dailyLine, el, sentences, handLine, kingLine, ownerWords, pieceName, starterPlaystyle, trapTab, viewId, warbandStrip,
  type BattleSpec, type GauntletMode, type GauntletView, type ResumableGauntlet, type StarterView,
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
  /** A new Practice run would replace a saved run, even if the link specifies another seed. */
  canRestart?: boolean;
  nextBattleIndex?: number;
  /** False: no Begin (a Daily with a saved run, or a Daily that this device already played). Default true. */
  canBegin?: boolean;
}
export interface RestartConfirmation extends ResumableGauntlet {
  confirm(): RestartConfirmation | void;
}
export interface StartSheetActions {
  onBegin(starterIndex: number): RestartConfirmation | void;
  onResume?(): void;
  onBack(): void;
  onSelect?(starterIndex: number): void;
}
export interface StartSheetView {
  heading: string; subline: string; begin: string | null; resume: string | null;
  lead: string;
  trail: { step: string; tier: string; title: string; next: boolean }[];
  starters: { title: string; subtitle: string; king: string; cards: string; pieces: string }[];
  selected: number;
}

export function startSheetView(model: StartSheetModel): StartSheetView {
  const daily = model.mode === 'daily';
  const selected = daily ? 0 : Math.max(0, Math.min(model.starters.length - 1, model.selected ?? 0));
  return {
    heading: daily ? 'Daily Gauntlet' : 'Gauntlet',
    subline: daily ? dailyLine(model.dailyNumber, model.dateKey) : '',
    begin: model.canBegin === false ? null : daily ? 'Begin Daily' : model.canRestart ? 'Restart run' : 'Begin Gauntlet',
    resume: model.resumable ? 'Resume Run' : null,
    lead: model.canBegin === false && !model.resumable
      ? 'This device played this Daily. A new Daily opens at 00:00 UTC.'
      : 'Win five battles. Keep your warband and spoils. Lose a heart on a loss or draw.',
    trail: model.battles.map((spec, i) => ({
      step: `Battle ${i + 1}`, tier: spec.tierLabel, title: ownerWords(spec.title), next: i === (model.nextBattleIndex ?? 0),
    })),
    starters: model.starters.map(s => ({
      title: ownerWords(s.title), subtitle: starterPlaystyle(s), king: kingLine(s.king),
      cards: s.hand.length ? `${cardsCount(s.hand.length)}: ${handLine(s.hand)}` : 'No cards',
      pieces: [...s.back].map(pieceName).join(', '),
    })),
    selected,
  };
}

export function renderStartSheet(initial: StartSheetModel, actions: StartSheetActions): GauntletView<StartSheetModel> {
  const root = el('dialog', 'kd-gauntlet-start kd-gauntlet-folio kd-gauntlet-entry');
  const titleId = viewId('kd-gauntlet-start-title');
  root.setAttribute('aria-labelledby', titleId);
  root.setAttribute('aria-modal', 'true');
  let model = initial, selected = 0, choices: HTMLButtonElement[] = [], first: HTMLElement | null = null;
  let actionsInOrder: HTMLButtonElement[] = [], begin: HTMLButtonElement | null = null;
  let cancelRestart: (() => void) | null = null;

  const select = (index: number) => {
    selected = index;
    model = { ...model, selected: index };
    choices.forEach((choice, i) => {
      choice.setAttribute('aria-pressed', String(i === index));
      choice.tabIndex = i === index ? 0 : -1;
    });
    choices[index]?.focus();
    actions.onSelect?.(index);
  };

  const confirmRestart = ({ battleIndex, warbandName, confirm }: RestartConfirmation) => {
    const title = el('h2', 'kd-gauntlet-title', 'Restart run?');
    title.id = titleId;
    const body = el('div', 'kd-gauntlet-entry-content');
    const consequence = el('p', 'kd-gauntlet-lead', `Your ${warbandName} run is saved at Battle ${battleIndex + 1}. Starting over erases that progress.`);
    consequence.id = `${titleId}-consequence`;
    root.setAttribute('aria-describedby', consequence.id);
    body.append(title, consequence);
    cancelRestart = () => { draw(model); begin?.focus(); };
    const cancel = button('Keep saved run', { onPress: cancelRestart });
    const restart = button('Replace saved run', { kind: 'danger', onPress: () => {
      const changed = confirm();
      if (changed) confirmRestart(changed);
    } });
    const foot = el('footer', 'kd-gauntlet-actions');
    foot.append(cancel, restart);
    choices = [];
    actionsInOrder = [cancel, restart];
    root.replaceChildren(body, foot);
    cancel.focus();
  };

  const draw = (next: StartSheetModel) => {
    model = next;
    cancelRestart = null;
    root.removeAttribute('aria-describedby');
    const view = startSheetView(model), daily = model.mode === 'daily';
    selected = view.selected;
    root.dataset.mode = model.mode;
    const head = el('header', 'kd-gauntlet-head');
    const title = el('h2', 'kd-gauntlet-title', view.heading);
    title.id = titleId;
    title.tabIndex = -1;
    head.append(title);
    if (view.subline) head.append(el('span', 'kd-gauntlet-tag', view.subline));

    const trail = el('ol', 'kd-gauntlet-trail');
    trail.setAttribute('aria-label', 'The five battles');
    trail.setAttribute('role', 'list');
    for (const stop of view.trail) {
      const item = el('li', 'kd-gauntlet-trail-stop');
      if (stop.next) item.setAttribute('aria-current', 'step');
      item.setAttribute('aria-label', sentences(stop.step, stop.title, stop.tier));
      item.append(el('span', 'kd-gauntlet-trail-step', stop.step), el('b', 'kd-gauntlet-trail-tier', stop.tier), el('span', 'kd-gauntlet-trail-title', stop.title));
      trail.append(item);
    }

    const body = el('div', 'kd-gauntlet-entry-content');
    body.append(head, el('p', 'kd-gauntlet-lead', view.lead), trail);
    choices = [];
    if (daily) {
      const s = model.starters[0];
      if (s) {
        const card = el('div', 'kd-gauntlet-starter kd-gauntlet-starter-fixed');
        card.append(el('strong', 'kd-gauntlet-starter-title', view.starters[0].title), el('span', 'kd-gauntlet-starter-text', view.starters[0].subtitle), warbandStrip(s.back, s.king, s.hand, 'The Daily warband'));
        body.append(card);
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
        choice.setAttribute('aria-label', sentences(v.title, v.subtitle, v.king, v.cards, v.pieces));
        choice.append(el('strong', 'kd-gauntlet-starter-title', v.title), el('span', 'kd-gauntlet-starter-text', v.subtitle), warbandStrip(s.back, s.king, s.hand));
        choice.addEventListener('click', () => select(i));
        choices.push(choice);
        group.append(choice);
      });
      group.addEventListener('keydown', (event: KeyboardEvent) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step || !choices.length) return;
        event.preventDefault();
        select((selected + step + choices.length) % choices.length);
      });
      body.append(group);
    }

    if (!daily) body.append(el('small', 'kd-gauntlet-seed kd-gauntlet-muted', `Seed ${model.seed}`));
    const foot = el('footer', 'kd-gauntlet-actions');
    begin = view.begin ? button(view.begin, { kind: model.canRestart ? 'quiet' : 'main', onPress: () => {
      const replacement = actions.onBegin(selected);
      if (replacement) confirmRestart(replacement);
    } }) : null;
    begin?.classList.add('kd-gauntlet-primary');
    const back = button('Back to Home', { kind: 'quiet', onPress: () => actions.onBack() });
    const resume = view.resume && actions.onResume ? button(view.resume, { kind: 'main', onPress: actions.onResume }) : null;
    resume?.classList.add('kd-gauntlet-primary');
    if (resume && begin) begin.dataset.kind = 'quiet';
    actionsInOrder = [resume, begin, back].filter(b => b !== null);
    foot.append(...actionsInOrder);
    first = resume ?? title;
    first.setAttribute('autofocus', '');
    root.replaceChildren(body, foot);
  };
  const dismiss = (event: Event) => {
    event.preventDefault();
    if (cancelRestart) cancelRestart();
    else actions.onBack();
  };
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss(event);
    else trapTab(event, [...choices.filter(choice => choice.tabIndex === 0), ...actionsInOrder]);
  });
  root.addEventListener('cancel', dismiss);
  draw(initial);
  return {
    element: root,
    update: draw,
    focus: () => { if (!root.open) root.showModal(); first?.focus({ preventScroll: true }); },
    dispose: () => { if (root.open) root.close(); root.remove(); },
  };
}
