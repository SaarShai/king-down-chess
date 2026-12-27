import { beastLesson, lessonLine } from '../lesson-words';
/**
 * The Learn screens draw the lesson road, the progress bar and the results.
 * The view models are pure functions; the render functions put each screen on the page.
 */
import { cardPicture } from '../play/card-picture';
import './learn.css';
import '../play/oak/learn-shelf.css';
import { puzzleSheet, routePin, vignette } from '../play/journey';
import { pieceArt } from '../play/piece-art';
import { button } from '../ui/kit.js';
import { road } from '../motion/screens';
import { el, ownerWords, trapTab, viewId, type BattleStatus } from '../gauntlet/view-types';
import { CAMPAIGN, CAMPAIGN_ACTS, actOf } from '../../puzzles/campaign';
import { isComplete, type LearnState } from '../../puzzles/campaign-store';
import { ARCHER_RULE } from '../../puzzles/teaching-pack';

import { TOTAL, actTrail, nextOpeningPuzzle, isOpen, puzzleOrder, puzzleScore, mapTarget } from './trail';
export { TOTAL, isOpen, mapTarget, solvedCount } from './trail';
const ROMAN = ['I', 'II', 'III'] as const;

/** One screen on the page: a redraw, a focus entry and a teardown. */
export interface LearnView<M = never> { element: HTMLElement; update(model: M): void; focus(): void; dispose(): void }

// ---------------------------------------------------------------- the map

export interface MapSeal { index: number; status: BattleStatus; open: boolean; label: string }
export interface MapAct { n: 1 | 2 | 3; name: string; title: string; seals: MapSeal[] }
export interface MapView { heading: string; tag: string; action: string; acts: MapAct[] }

/** The three opening boards on the road: their goal, and what to do. */
export const OPENING = [
  { title: 'Capture the Queen', rule: 'Shoot over a pawn with the Archer.' },
  { title: 'Checkmate in 1', get rule() { return beastLesson(); } },
  { title: 'Trap the King', rule: 'Play the black Beast. Checkmate in 2 turns.' },
] as const;
/** The name of a puzzle and its one line. After the opening boards the Archer comes back. */
export function lessonWords(index: number, earned?: number): { title: string; rule: string } {
  const { puzzle, goal } = CAMPAIGN[index];
  let rule = ownerWords(lessonLine(puzzle.id, goal).replace(/^Mate in \d(?: turns?)?\. /, ''));
  if (puzzle.category === 'archer') rule = ARCHER_RULE;
  if (puzzle.category === 'guard') rule = 'Only a King can capture a Guard.';
  return { title: puzzle.title, rule: index === 0 && earned ? 'The Archer returns. Checkmate in 1 turn.' : rule };
}

/** The map: three acts and their seals. Gold for a solved puzzle, a ring for the next one, dim for a locked one. */
export function mapView(s: LearnState, earned?: number): MapView {
  const next = isComplete(s) ? -1 : mapTarget(s, earned);
  const seal = (index: number): MapSeal => {
    const solved = s.solved.includes(CAMPAIGN[index].puzzle.id), open = isOpen(s, index, earned);
    const status: BattleStatus = solved ? 'won-clean' : index === next ? 'current' : 'locked';
    const words = solved ? 'solved' : open ? 'next' : 'locked';
    const title = CAMPAIGN[index].puzzle.title;
    return { index, status, open, label: earned ? `${title}, ${words}` : `Puzzle ${index + 1}, ${title}: ${words}` };
  };
  const { wins: solved, tag } = puzzleScore(s, earned);
  return {
    heading: 'Learn',
    tag,
    action: isComplete(s) ? 'Replay puzzle' : solved ? 'Continue' : 'Start',
    acts: CAMPAIGN_ACTS.map(act => ({
      n: act.n, name: `Act ${ROMAN[act.n - 1]}`, title: act.title,
      seals: puzzleOrder(earned).slice(act.first, act.last + 1).map(seal),
    })),
  };
}

export function renderMap(s: LearnState, actions: { earned?: number; onPlay(index: number): void; onBack(): void; onGuide?(section: string): void; onPractice?(replay?: 0 | 2): void }): LearnView<LearnState> {
  const scrim = el('dialog', 'kd-gauntlet-scrim kd-learn-scrim');
  const root = el('section', 'kd-gauntlet-folio kd-learn-map');
  const titleId = viewId('kd-learn-map-title');
  scrim.append(root);
  let main: HTMLButtonElement | null = null;
  const draw = (state: LearnState) => {
    const earned = actions.onPractice ? actions.earned ?? 0 : undefined;
    const view = mapView(state, earned);
    const first = earned === undefined ? null : nextOpeningPuzzle(state, earned);
    const head = el('header', 'kd-gauntlet-head');
    const title = el('h2', 'kd-gauntlet-title', view.heading);
    title.id = titleId;
    const tag = el('span', 'kd-gauntlet-tag', view.tag + ' solved');
    tag.setAttribute('aria-label', `${view.tag.replace('/', ' of ')} puzzles solved`);
    head.append(title, tag);
    const acts = el('div', 'kd-learn-acts');
    const target = mapTarget(state, earned);
    head.append(routePin(first ?? (isComplete(state) ? TOTAL - 1 : puzzleOrder(earned).indexOf(target))));
    const preview = el('div', 'kd-learn-preview');
    const lesson = el('h3', 'kd-learn-preview-title');
    lesson.id = viewId('kd-learn-preview-title');
    const rule = el('p', 'kd-learn-preview-rule');
    rule.id = viewId('kd-learn-preview-rule');
    const showPreview = (index: number) => {
      const info = lessonWords(index, earned);
      lesson.textContent = info.title;
      rule.textContent = info.rule;
    };
    function openingPreview(step: number) {
      lesson.textContent = OPENING[step].title;
      rule.textContent = OPENING[step].rule;
    }
    const previewNext = () => first === null ? showPreview(target) : openingPreview(first);
    previewNext();
    const action = first !== null && isComplete(state) ? 'Continue' : view.action;
    main = button(action, { kind: 'main', onPress: () => first !== null ? actions.onPractice?.() : actions.onPlay(target) });
    main.setAttribute('aria-describedby', `${lesson.id} ${rule.id}`);
    main.addEventListener('focus', previewNext);
    main.classList.add('kd-gauntlet-primary');
    preview.append(lesson, rule, main);
    for (const act of view.acts) {
      // An act that is still shut is not a control. The Guide shows its kings and its cards now.
      if (actions.onGuide && act.seals.every(seal => !seal.open)) continue;
      const row = el('section', 'kd-learn-act');
      const name = el('h3', 'kd-learn-act-name');
      const list = el('ol', 'kd-learn-seals');
      list.setAttribute('aria-label', `${act.name}: ${act.title}`);
      list.hidden = act.seals.every(seal => !seal.open);
      const stops = actTrail(CAMPAIGN_ACTS[act.n - 1], earned);
      const label = [el('b', '', act.name), el('span', '', act.title)];
      if (!(first !== null && act.n === 1) && act.seals.every(seal => seal.status === 'won-clean') && !act.seals.some(seal => seal.index === target)) {
        const fold = el('button', 'kd-learn-fold');
        fold.type = 'button';
        list.id = viewId('kd-learn-review');
        list.hidden = true;
        fold.append(...label, el('small', '', '✓ ' + stops.length + '/' + stops.length));
        fold.setAttribute('aria-controls', list.id);
        fold.setAttribute('aria-expanded', 'false');
        fold.addEventListener('click', () => {
          list.hidden = !list.hidden;
          fold.setAttribute('aria-expanded', String(!list.hidden));
        });
        row.dataset.done = 'true';
        name.append(fold);
      } else {
        name.append(...label);
        if (list.hidden) name.append(el('small', 'kd-learn-act-locked', 'Locked'));
      }
      if (stops.length > 6) list.classList.add('long-act');
      for (const stop of stops) {
        const warm = typeof stop !== 'number';
        const step = stop === 'queen' ? 0 : stop === 'trap' ? 2 : stop === 1 ? 1 : -1;
        const goalName = step === 0 ? 'Capture the Queen' : step === 2 ? 'Trap the King' : 'Checkmate in 1';
        const original = act.seals.find(seal => seal.index === stop);
        const solved = warm ? (earned ?? 0) > step : original?.status === 'won-clean';
        const isNext = first === null ? original?.status === 'current' : step === first;
        const node = {
          status: solved ? 'won-clean' : isNext ? 'current' : 'locked',
          label: (earned !== undefined && step >= 0 ? goalName : typeof stop === 'number' ? CAMPAIGN[stop].puzzle.title : '') +
            ', ' + (solved ? 'solved' : isNext ? 'next' : 'locked'),
          open: !!solved || isNext || (earned === undefined && !!original?.open),
        };

        const item = el('li', '');
        const seal = el('button', 'kd-learn-seal');
        seal.type = 'button';
        seal.dataset.status = node.status;
        seal.setAttribute('aria-label', node.label);
        if (node.status === 'won-clean') {
          const check = el('span', 'kd-learn-check', '✓'); check.setAttribute('aria-hidden', 'true');
          seal.append(check);
        }
        if (node.status === 'current') seal.setAttribute('aria-current', 'step');
        if (warm) {
          const figure = el('img', 'way-piece');
          figure.alt = ''; figure.src = pieceArt(stop === 'queen' ? 'archer-w' : 'beast-b');
          seal.append(figure); seal.dataset.seal = String(step + 1);
        } else seal.append(vignette(CAMPAIGN[stop].puzzle));
        seal.title = node.label;
        if (node.open) {
          const opener = earned !== undefined && step >= 0 && (warm || isNext);
          const previewSeal = () => opener ? openingPreview(step) : showPreview(stop as number);
          seal.addEventListener('focus', previewSeal);
          seal.addEventListener('blur', previewNext);
          seal.addEventListener('click', () => {
            if (opener) actions.onPractice?.(step === 1 ? undefined : step as 0 | 2);
            else actions.onPlay(stop as number);
          });
        } else seal.disabled = true;
        item.append(seal);
        list.append(item);
      }
      row.append(name, list);
      acts.append(row);
    }
    if (actions.onGuide) {
      const shelf = el('section', 'kd-learn-act kd-learn-guide'), name = el('h3', 'kd-learn-act-name', 'Look it up'), row = el('div', 'kd-learn-shelf');
      for (const [label, section, pictures] of [['Pieces', 'New pieces', ['ogre-w', 'archer-w', 'beast-w']], ['Kings', 'The six Kings', ['king-spirit-w', 'king-flame-w', 'king-shadow-b']], ['Cards', 'Live cards', ['burn', 'freeze']]] as const) {
        const tile = button(label, { kind: 'quiet', onPress: () => actions.onGuide!(section) }), group = el('span', 'kd-learn-cast');
        tile.classList.add('kd-learn-tile'); group.dataset.kind = label.toLowerCase();
        group.append(...pictures.map(name => Object.assign(el('img', ''), { alt: '', src: label === 'Cards' ? cardPicture(`ui/cards/${name}.webp`) : pieceArt(name) })));
        tile.prepend(group); row.append(tile);
      }
      shelf.append(name, row); acts.append(shelf);
    }
    const foot = el('footer', 'kd-gauntlet-actions');
    foot.append(button('Home', { kind: 'quiet', onPress: () => actions.onBack() }));
    root.replaceChildren(head, preview, acts, foot);
    road(root);
    root.dataset.open = String(view.acts.filter(act => act.seals.some(seal => seal.open)).length);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onBack(); }
    else trapTab(event, [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(control => !control.closest('[hidden]')));
  });
  draw(s);
  document.body.append(scrim);
  return { ...puzzleSheet(scrim, titleId, actions.onBack, () => main), update: draw };
}

// ---------------------------------------------------------------- the strip

export interface StripView { tag: string; step: string; act: string; label: string }
/** The heading follows the act. Saved links still address the original puzzle numbers. */
export function stripView(index: number): StripView {
  const act = actOf(index)!;
  return { tag: 'Learn', step: 'Act ' + ROMAN[act.n - 1], act: act.title, label: `Learn. Puzzle ${index + 1} of ${TOTAL}. Act ${ROMAN[act.n - 1]}: ${act.title}.` };
}

export interface StripActions { onHint?(): void; progress?(): LearnState; earned?: number }
export function renderStrip(index: number, actions: StripActions): LearnView<number> {
  const bar = el('div', 'kd-gauntlet-hud kd-learn-hud');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Learn progress');
  const onHint = actions.onHint;
  const hint = onHint && button('Hint', { kind: 'quiet', onPress: () => onHint() });
  hint?.classList.add('kd-gauntlet-leave', 'kd-learn-hint');
  hint?.setAttribute('aria-label', 'Show a hint');
  let won = -1;
  const draw = (at: number) => {
    const view = stripView(at);
    bar.title = view.label;
    bar.dataset.puzzle = String(at + 1);
    bar.dataset.lesson = String(CAMPAIGN_ACTS.flatMap(act => actTrail(act, 0)).indexOf(at) + 1); // its number in the open book: the three opening boards are numbers 1 to 3
    const actInfo = actOf(at)!, state = actions.progress?.();
    const trail = el('span', 'kd-learn-trail');
    trail.setAttribute('aria-hidden', 'true');
    const earned = actions.earned;
    for (const i of actTrail(actInfo, earned)) {
      const notch = el('i', '');
      const done = i === 'queen' ? !!earned : i === 'trap' ? earned === 3 : state?.solved.includes(CAMPAIGN[i].puzzle.id);
      notch.dataset.status = done ? 'solved' : i === at ? 'current' : 'later';
      trail.append(notch);
    }
    const count = trail.querySelectorAll('[data-status=solved]').length, here = trail.children[actTrail(actInfo, earned).indexOf(at)] as HTMLElement | undefined;
    if (won >= 0 && count > won && here) here.dataset.fresh = ''; // motion/wins.ts stamps it
    won = count;
    if (earned !== undefined && state) {
      view.tag = puzzleScore(state, earned).tag + ' solved';
      bar.title = view.label = `${view.tag}. ${view.step}. ${view.act}.`;
    }
    const step = el('span', 'kd-learn-hud-step', view.step);
    step.setAttribute('aria-label', view.label);
    const act = el('span', 'kd-gauntlet-hud-boss kd-learn-hud-act', view.act);
    act.setAttribute('aria-hidden', 'true');
    bar.replaceChildren(el('span', 'kd-gauntlet-hud-seal', view.tag), step, act, ...(hint ? [hint] : []), trail);
  };
  draw(index);
  document.body.append(bar);
  return { element: bar, update: draw, focus: () => hint?.focus(), dispose: () => bar.remove() };
}

// ---------------------------------------------------------------- the solved card

export interface CheerView { tag: string; line: string; action: string }
export function cheerView(index: number, last: boolean): CheerView {
  return { tag: 'Puzzle solved', line: ownerWords(CAMPAIGN[index].cheer), action: last ? 'See the result' : 'Next puzzle' };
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
  card.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onMap(); }
  });
  const foot = el('footer', 'kd-gauntlet-actions');
  foot.append(next, map);
  card.append(el('p', 'kd-gauntlet-tag', view.tag), line, foot);
  // On the board the paper already tells the solution: the card adds its two buttons there (oak/task.css).
  (document.querySelector('.play-game[data-puzzle]') ?? document.body).append(card);
  return { element: card, update() {}, focus: () => next.focus({ preventScroll: true }), dispose: () => card.remove() };
}

// ---------------------------------------------------------------- the end screen

export interface CompleteView { heading: string; tag: string; acts: { name: string; title: string }[]; hints: string }
export function completeView(s: LearnState, showHints = true, earned?: number): CompleteView {
  const hints = Object.values(s.hintsUsed).reduce((a, b) => a + b, 0);
  return {
    heading: `All ${puzzleScore(s, earned).total} solved!`,
    tag: 'Learn',
    acts: CAMPAIGN_ACTS.map(act => ({ name: `Act ${ROMAN[act.n - 1]}`, title: act.title })),
    hints: !showHints ? '' : hints ? `${hints} ${hints === 1 ? 'hint' : 'hints'}` : 'No hints',
  };
}

export function renderComplete(s: LearnState, actions: { earned?: number; onBot?(): void; onAgain(): void; onDaily(): void; onHome(): void }, hints = true): LearnView<LearnState> {
  const scrim = el('dialog', 'kd-gauntlet-scrim kd-learn-scrim');
  const sheet = el('section', 'kd-gauntlet-chronicle kd-gauntlet-folio kd-learn-complete');
  const titleId = viewId('kd-learn-complete-title');
  sheet.dataset.status = 'won';
  scrim.append(sheet);
  let controls: HTMLButtonElement[] = [];
  const draw = (state: LearnState) => {
    const view = completeView(state, hints, actions.earned);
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
    const again = button('Review puzzles', { kind: 'quiet', onPress: () => actions.onAgain() });
    const bot = actions.onBot;
    const daily = button('Daily Puzzles', { kind: bot ? 'quiet' : 'main', onPress: () => actions.onDaily() });
    const home = button('Home', { kind: 'quiet', onPress: () => actions.onHome() });
    controls = bot ? [button('Play Bot', { kind: 'main', onPress: bot }), daily, again, home] : [daily, again, home];
    controls[0].classList.add('kd-gauntlet-primary');
    foot.append(...controls);
    sheet.replaceChildren(el('p', 'kd-gauntlet-tag', view.tag), title, acts, ...(view.hints ? [el('p', 'kd-gauntlet-lead kd-learn-hints', view.hints)] : []), foot);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onHome(); }
    else trapTab(event, controls);
  });
  draw(s);
  document.body.append(scrim);
  return { ...puzzleSheet(scrim, titleId, actions.onHome, () => controls[0]), update: draw };
}

/** The game screen makes room for the strip (gauntlet.css reads this attribute). */
export function frame(on: boolean): void {
  if (on) document.documentElement.dataset.gauntlet = 'on';
  else delete document.documentElement.dataset.gauntlet;
}
