/**
 * The Learn screens: the map of the 20 puzzles, the 32 px strip, the solved card and the end screen.
 * They use the Illuminated Folio styles of the Gauntlet (gauntlet.css) and its wax seals. No new look.
 * The view models are pure functions; the render functions put each screen on the page.
 */
import './learn.css';
import { button } from '../ui/kit.js';
import { el, ownerWords, trapTab, viewId, type BattleStatus } from '../gauntlet/view-types';
import { CAMPAIGN, CAMPAIGN_ACTS, actOf } from '../../puzzles/campaign';
import { isComplete, nextIndex, type LearnState } from '../../puzzles/campaign-store';
import { ARCHER_RULE } from '../../puzzles/teaching-pack';

export const TOTAL = CAMPAIGN.length;
const ROMAN = ['I', 'II', 'III'] as const;

/** One screen on the page: a redraw, a focus entry and a teardown. */
export interface LearnView<M = never> { element: HTMLElement; update(model: M): void; focus(): void; dispose(): void }

/** The solved count of a state. */
export const solvedCount = (s: LearnState): number => CAMPAIGN.filter(step => s.solved.includes(step.puzzle.id)).length;
/** The puzzle is open: solved (a replay), or the first puzzle that is not solved. */
export const isOpen = (s: LearnState, index: number): boolean =>
  index >= 0 && index < TOTAL && (s.solved.includes(CAMPAIGN[index].puzzle.id) || index <= nextIndex(s));
/** The puzzle that the main action of the map opens. */
export const mapTarget = (s: LearnState): number => isComplete(s) ? 0 : nextIndex(s);

// ---------------------------------------------------------------- the map

export interface MapSeal { index: number; status: BattleStatus; open: boolean; label: string }
export interface MapAct { n: 1 | 2 | 3; name: string; title: string; seals: MapSeal[] }
export interface MapView { heading: string; tag: string; action: string; acts: MapAct[] }

function lessonPreview(index: number): { title: string; rule: string } {
  const { puzzle, goal } = CAMPAIGN[index];
  let rule = ownerWords(goal.replace(/^Mate in \d(?: turns?)?\. /, ''));
  if (puzzle.category === 'archer') rule = ARCHER_RULE;
  if (puzzle.category === 'guard') rule = 'Only a king can capture a Guard.';
  return { title: `Lesson ${index + 1} · ${puzzle.title}`, rule };
}

/** The map: three acts and their seals. Gold for a solved puzzle, a ring for the next one, dim for a locked one. */
export function mapView(s: LearnState): MapView {
  const next = isComplete(s) ? -1 : nextIndex(s);
  const seal = (index: number): MapSeal => {
    const solved = s.solved.includes(CAMPAIGN[index].puzzle.id), open = isOpen(s, index);
    const status: BattleStatus = solved ? 'won-clean' : index === next ? 'current' : 'locked';
    const words = solved ? 'solved' : open ? 'next' : 'locked';
    return { index, status, open, label: `Puzzle ${index + 1}, ${CAMPAIGN[index].puzzle.title}: ${words}` };
  };
  const solved = solvedCount(s);
  return {
    heading: 'Learn the pieces',
    tag: `${solved}/${TOTAL}`,
    action: isComplete(s) ? 'Play again' : solved ? 'Continue' : 'Start',
    acts: CAMPAIGN_ACTS.map(act => ({
      n: act.n, name: `Act ${ROMAN[act.n - 1]}`, title: act.title,
      seals: Array.from({ length: act.last - act.first + 1 }, (_, k) => seal(act.first + k)),
    })),
  };
}

export function renderMap(s: LearnState, actions: { onPlay(index: number): void; onBack(): void }): LearnView<LearnState> {
  const scrim = el('div', 'kd-gauntlet-scrim kd-learn-scrim');
  const root = el('section', 'kd-gauntlet-folio kd-learn-map');
  const titleId = viewId('kd-learn-map-title');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', titleId);
  scrim.append(root);
  let main: HTMLButtonElement | null = null;
  const draw = (state: LearnState) => {
    const view = mapView(state);
    const head = el('header', 'kd-gauntlet-head');
    const title = el('h2', 'kd-gauntlet-title', view.heading);
    title.id = titleId;
    const tag = el('span', 'kd-gauntlet-tag', view.tag);
    tag.setAttribute('aria-label', `${view.tag.replace('/', ' of ')} solved`);
    head.append(title, tag);
    const acts = el('div', 'kd-learn-acts');
    const target = mapTarget(state);
    const preview = el('div', 'kd-learn-preview');
    const lesson = el('h3', 'kd-learn-preview-title');
    lesson.id = viewId('kd-learn-preview-title');
    const rule = el('p', 'kd-learn-preview-rule');
    rule.id = viewId('kd-learn-preview-rule');
    const showPreview = (index: number) => {
      const info = lessonPreview(index);
      lesson.textContent = info.title;
      rule.textContent = info.rule;
    };
    showPreview(target);
    main = button(view.action, { kind: 'main', onPress: () => actions.onPlay(target) });
    main.setAttribute('aria-describedby', `${lesson.id} ${rule.id}`);
    main.addEventListener('focus', () => showPreview(target));
    main.classList.add('kd-gauntlet-primary');
    preview.append(lesson, rule, main);
    for (const act of view.acts) {
      const row = el('section', 'kd-learn-act');
      const name = el('h3', 'kd-learn-act-name');
      name.append(el('b', '', act.name), el('span', '', act.title));
      const list = el('ol', 'kd-learn-seals');
      list.setAttribute('aria-label', `${act.name}: ${act.title}`);
      list.hidden = act.seals.every(seal => !seal.open);
      if (list.hidden) name.append(el('small', 'kd-learn-act-locked', 'Locked'));
      for (const node of act.seals) {
        const item = el('li', '');
        const seal = el('button', 'kd-learn-seal');
        seal.type = 'button';
        seal.dataset.status = node.status;
        seal.setAttribute('aria-label', node.label);
        if (node.status === 'current') seal.setAttribute('aria-current', 'step');
        const mark = el('span', 'kd-gauntlet-seal', String(node.index + 1));
        mark.dataset.status = node.status;
        mark.setAttribute('aria-hidden', 'true');
        seal.append(mark);
        if (node.open) {
          seal.addEventListener('focus', () => showPreview(node.index));
          seal.addEventListener('blur', () => showPreview(target));
          seal.addEventListener('click', () => { showPreview(node.index); actions.onPlay(node.index); });
        } else seal.disabled = true;
        item.append(seal);
        list.append(item);
      }
      row.append(name, list);
      acts.append(row);
    }
    const foot = el('footer', 'kd-gauntlet-actions');
    foot.append(button('Back to Home', { kind: 'quiet', onPress: () => actions.onBack() }));
    root.replaceChildren(head, preview, acts, foot);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onBack(); }
    else trapTab(event, [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]);
  });
  draw(s);
  document.body.append(scrim);
  return { element: scrim, update: draw, focus: () => main?.focus(), dispose: () => scrim.remove() };
}

// ---------------------------------------------------------------- the strip

export interface StripView { tag: string; step: string; act: string; label: string }
/** The strip: LEARN, the step (n/20) and the act name. */
export function stripView(index: number): StripView {
  const act = actOf(index)!;
  return { tag: 'Learn', step: `${index + 1}/${TOTAL}`, act: act.title, label: `Learn the pieces. Puzzle ${index + 1} of ${TOTAL}. Act ${ROMAN[act.n - 1]}: ${act.title}.` };
}

export interface StripActions { onHint?(): void; onLeave(): void }
export function renderStrip(index: number, actions: StripActions): LearnView<number> {
  const bar = el('div', 'kd-gauntlet-hud kd-learn-hud');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Learn progress');
  const onHint = actions.onHint;
  const hint = onHint && button('Hint', { kind: 'quiet', onPress: () => onHint() });
  hint?.classList.add('kd-gauntlet-leave', 'kd-learn-hint');
  hint?.setAttribute('aria-label', 'Show a hint');
  const leave = button('Leave', { kind: 'quiet', onPress: () => actions.onLeave() });
  leave.classList.add('kd-gauntlet-leave');
  leave.setAttribute('aria-label', 'Leave Learn the pieces');
  const draw = (at: number) => {
    const view = stripView(at);
    bar.title = view.label;
    const step = el('span', 'kd-learn-hud-step', view.step);
    step.setAttribute('aria-label', view.label);
    const act = el('span', 'kd-gauntlet-hud-boss kd-learn-hud-act', view.act);
    act.setAttribute('aria-hidden', 'true');
    bar.replaceChildren(el('span', 'kd-gauntlet-hud-seal', view.tag), step, act, ...(hint ? [hint] : []), leave);
  };
  draw(index);
  document.body.append(bar);
  return { element: bar, update: draw, focus: () => (hint ?? leave).focus(), dispose: () => bar.remove() };
}

// ---------------------------------------------------------------- the solved card

export interface CheerView { tag: string; line: string; action: string }
export function cheerView(index: number, last: boolean): CheerView {
  return { tag: `Puzzle ${index + 1} solved`, line: ownerWords(CAMPAIGN[index].cheer), action: last ? 'See the result' : 'Next puzzle' };
}

/** The solved card: the cheer line and Next puzzle. It sits below the board, so it covers no piece. */
export function renderCheer(view: CheerView, actions: { onNext(): void; onMap(): void }): LearnView {
  const card = el('section', 'kd-gauntlet-folio kd-learn-cheer');
  const titleId = viewId('kd-learn-cheer-title');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'false');
  card.setAttribute('aria-labelledby', titleId);
  const line = el('h2', 'kd-learn-cheer-line', view.line);
  line.id = titleId;
  const next = button(view.action, { kind: 'main', onPress: () => actions.onNext() });
  next.classList.add('kd-gauntlet-primary');
  const map = button('Map', { kind: 'quiet', onPress: () => actions.onMap() });
  map.setAttribute('aria-label', 'Show the map');
  const foot = el('footer', 'kd-gauntlet-actions');
  foot.append(next, map);
  card.append(el('p', 'kd-gauntlet-tag', view.tag), line, foot);
  document.body.append(card);
  return { element: card, update() {}, focus: () => next.focus({ preventScroll: true }), dispose: () => card.remove() };
}

// ---------------------------------------------------------------- the end screen

export interface CompleteView { heading: string; tag: string; acts: { name: string; title: string }[]; hints: string }
export function completeView(s: LearnState, showHints = true): CompleteView {
  const hints = Object.values(s.hintsUsed).reduce((a, b) => a + b, 0);
  return {
    heading: 'All 20 solved!',
    tag: 'Learn the pieces',
    acts: CAMPAIGN_ACTS.map(act => ({ name: `Act ${ROMAN[act.n - 1]}`, title: act.title })),
    hints: !showHints ? '' : hints ? `${hints} ${hints === 1 ? 'hint' : 'hints'}` : 'No hints',
  };
}

export function renderComplete(s: LearnState, actions: { onAgain(): void; onDaily(): void; onHome(): void }, hints = true): LearnView<LearnState> {
  const scrim = el('div', 'kd-gauntlet-scrim kd-learn-scrim');
  const sheet = el('section', 'kd-gauntlet-chronicle kd-gauntlet-folio kd-learn-complete');
  const titleId = viewId('kd-learn-complete-title');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', titleId);
  sheet.dataset.status = 'won';
  scrim.append(sheet);
  let controls: HTMLButtonElement[] = [];
  const draw = (state: LearnState) => {
    const view = completeView(state, hints);
    const title = el('h2', 'kd-gauntlet-title kd-gauntlet-chronicle-title', view.heading);
    title.id = titleId;
    const acts = el('ol', 'kd-learn-done');
    acts.setAttribute('aria-label', 'Acts');
    view.acts.forEach((act, i) => {
      const item = el('li', 'kd-learn-done-act');
      item.setAttribute('aria-label', `${act.name}, ${act.title}: done`);
      const disc = el('span', 'kd-gauntlet-seal', ROMAN[i]);
      disc.dataset.status = 'won-clean';
      disc.setAttribute('aria-hidden', 'true');
      const words = el('span', 'kd-learn-done-words');
      words.setAttribute('aria-hidden', 'true');
      words.append(el('b', '', act.name), el('span', '', act.title));
      item.append(disc, words);
      acts.append(item);
    });
    const foot = el('footer', 'kd-gauntlet-actions');
    const again = button('Play again', { kind: 'main', onPress: () => actions.onAgain() });
    again.classList.add('kd-gauntlet-primary');
    controls = [again, button('Daily Puzzles', { kind: 'quiet', onPress: () => actions.onDaily() }), button('Back to Home', { kind: 'quiet', onPress: () => actions.onHome() })];
    foot.append(...controls);
    sheet.replaceChildren(el('p', 'kd-gauntlet-tag', view.tag), title, acts, ...(view.hints ? [el('p', 'kd-gauntlet-lead kd-learn-hints', view.hints)] : []), foot);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onHome(); }
    else trapTab(event, controls);
  });
  draw(s);
  document.body.append(scrim);
  return { element: scrim, update: draw, focus: () => controls[0]?.focus(), dispose: () => scrim.remove() };
}

/** The game screen makes room for the strip (gauntlet.css reads this attribute). */
export function frame(on: boolean): void {
  if (on) document.documentElement.dataset.gauntlet = 'on';
  else delete document.documentElement.dataset.gauntlet;
}
