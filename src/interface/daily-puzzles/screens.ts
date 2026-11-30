/**
 * The Daily Puzzles screens: the 32 px Wax-Seal strip, the Start folio and the Chronicle. They use the
 * Illuminated Folio styles of the Gauntlet (gauntlet.css) and three seals in place of five.
 */
import './daily-puzzles.css';
import { button, setButtonState } from '../ui/kit.js';
import { SHARE_DONE } from '../gauntlet/chronicle';
import { el, heartsLabel, trapTab, viewId, type BattleStatus, type GauntletView, type ShareOutcome } from '../gauntlet/view-types';
import { SEAL_NUMERALS, SEAL_TITLES, SET_HEARTS, isComplete, type DailyPuzzleState } from '../../puzzles/daily';
import type { PuzzleCategory, TacticPuzzle } from '../../puzzles';

/** The element of each puzzle, as the Start folio names it: no square, no move. */
const ELEMENT: Readonly<Record<PuzzleCategory, string>> = {
  archer: 'Archer', beast: 'Beast', ogre: 'Ogre', paladin: 'Paladin', guard: 'Guard', maester: 'Maester', card: 'Card', king: 'King power',
};
export const elementOf = (p: TacticPuzzle): string => ELEMENT[p.category];
/** "Seal I · Warm-up". */
export const sealName = (index: number): string => `Seal ${SEAL_NUMERALS[index]} · ${SEAL_TITLES[index]}`;

export interface SealNode { index: number; status: BattleStatus; label: string }
/** The three seals: gold for a clean solve, crimson after a retry, a ring for the puzzle in play. */
export function sealNodes(s: DailyPuzzleState): SealNode[] {
  const done = isComplete(s);
  return [0, 1, 2].map(index => {
    const result = s.results[index];
    const status: BattleStatus = result === 'clean' ? 'won-clean' : result === 'retry' ? 'won-retry' : !done && index === s.puzzleIndex ? 'current' : 'locked';
    const words = result === 'clean' ? 'solved clean' : result === 'retry' ? 'solved after a retry' : status === 'current' ? 'now' : 'not yet';
    return { index, status, label: `${sealName(index)}: ${words}` };
  });
}

function sealList(nodes: readonly SealNode[], className: string): HTMLOListElement {
  const list = el('ol', `kd-gauntlet-seals ${className}`);
  list.setAttribute('aria-label', 'Puzzles');
  for (const node of nodes) {
    const seal = el('li', 'kd-gauntlet-seal');
    seal.dataset.status = node.status;
    seal.setAttribute('aria-label', node.label);
    if (node.status === 'current') seal.setAttribute('aria-current', 'step');
    seal.append(el('span', 'kd-gauntlet-seal-mark', String(node.index + 1)));
    list.append(seal);
  }
  return list;
}

function heartRow(left: number): HTMLElement {
  const hearts = el('span', 'kd-gauntlet-hearts');
  hearts.setAttribute('role', 'img');
  hearts.setAttribute('aria-label', heartsLabel(left, SET_HEARTS));
  for (let i = 0; i < SET_HEARTS; i++) {
    const heart = el('span', 'kd-gauntlet-heart');
    heart.dataset.full = String(i < left);
    heart.setAttribute('aria-hidden', 'true');
    hearts.append(heart);
  }
  return hearts;
}

// ---------------------------------------------------------------- the strip

/** The strip: DAILY #N, the three seals, the hearts, the seal title and Leave. */
export function renderPuzzleHud(initial: DailyPuzzleState, actions: { onLeave(): void }): GauntletView<DailyPuzzleState> {
  const bar = el('div', 'kd-gauntlet-hud kd-daily-hud');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Daily puzzles progress');
  const leave = button('Leave', { kind: 'quiet', onPress: () => actions.onLeave() });
  leave.classList.add('kd-gauntlet-leave');
  leave.setAttribute('aria-label', 'Leave the daily puzzles');
  const draw = (s: DailyPuzzleState) => {
    const at = s.puzzleIndex, done = isComplete(s);
    const title = el('span', 'kd-gauntlet-hud-boss kd-daily-hud-title');
    title.append(el('b', 'kd-gauntlet-hud-tier', `Seal ${SEAL_NUMERALS[at]}`), el('span', 'kd-daily-hud-name', done ? 'Complete' : SEAL_TITLES[at]));
    bar.dataset.status = done ? 'won' : 'playing';
    bar.title = `Daily #${s.activeSetNumber}. Puzzle ${at + 1} of 3: ${SEAL_TITLES[at]}. ${heartsLabel(s.heartsLeft, SET_HEARTS)}.`;
    bar.replaceChildren(el('span', 'kd-gauntlet-hud-seal', `Daily #${s.activeSetNumber}`), sealList(sealNodes(s), 'kd-gauntlet-hud-seals'), heartRow(s.heartsLeft), title, leave);
  };
  draw(initial);
  return { element: bar, update: draw, focus: () => leave.focus(), dispose: () => bar.remove() };
}

// ---------------------------------------------------------------- the Start folio

export interface PuzzleStartModel { state: DailyPuzzleState; puzzles: readonly TacticPuzzle[] }
export interface PuzzleStartView { heading: string; tag: string; lead: string; action: string; stops: { seal: string; element: string; status: BattleStatus }[] }

export function puzzleStartView({ state, puzzles }: PuzzleStartModel): PuzzleStartView {
  const begun = state.puzzleIndex > 0 || state.missed;
  const nodes = sealNodes(state);
  return {
    heading: 'Daily Puzzles',
    tag: `Daily #${state.activeSetNumber}`,
    lead: begun
      ? 'Your run waits where you left it. It stays until you complete it.'
      : 'Three puzzles, one turn each. A wrong move costs a heart, then you try again.',
    action: begun ? `Resume Puzzle ${state.puzzleIndex + 1}` : 'Begin Puzzles',
    stops: puzzles.map((p, i) => ({ seal: sealName(i), element: elementOf(p), status: nodes[i].status })),
  };
}

export function renderPuzzleStart(model: PuzzleStartModel, actions: { onBegin(): void; onBack(): void }): GauntletView<PuzzleStartModel> {
  const scrim = el('div', 'kd-gauntlet-scrim kd-gauntlet-start-scrim');
  const root = el('section', 'kd-gauntlet-start kd-gauntlet-folio kd-daily-start');
  const titleId = viewId('kd-daily-start-title');
  root.setAttribute('aria-labelledby', titleId);
  scrim.append(root);
  let first: HTMLButtonElement | null = null;
  const draw = (next: PuzzleStartModel) => {
    const view = puzzleStartView(next);
    const head = el('header', 'kd-gauntlet-head');
    const title = el('h2', 'kd-gauntlet-title', view.heading);
    title.id = titleId;
    title.tabIndex = -1;
    head.append(title, el('span', 'kd-gauntlet-tag', view.tag));
    const trail = el('ol', 'kd-gauntlet-trail kd-daily-trail');
    trail.setAttribute('aria-label', 'The three puzzles');
    view.stops.forEach((stop, i) => {
      const item = el('li', 'kd-gauntlet-trail-stop');
      item.dataset.status = stop.status;
      const seal = el('span', 'kd-gauntlet-seal kd-daily-trail-seal');
      seal.dataset.status = stop.status;
      seal.setAttribute('aria-hidden', 'true');
      seal.append(el('span', 'kd-gauntlet-seal-mark', SEAL_NUMERALS[i]));
      item.append(seal, el('b', 'kd-gauntlet-trail-tier', stop.seal), el('span', 'kd-gauntlet-trail-title', stop.element));
      trail.append(item);
    });
    const hearts = el('p', 'kd-daily-hearts-line');
    hearts.append(heartRow(next.state.heartsLeft), el('span', '', heartsLabel(next.state.heartsLeft, SET_HEARTS)));
    const foot = el('footer', 'kd-gauntlet-actions');
    first = button(view.action, { kind: 'main', onPress: () => actions.onBegin() });
    first.classList.add('kd-gauntlet-primary');
    foot.append(first, button('Back to Home', { kind: 'quiet', onPress: () => actions.onBack() }));
    root.replaceChildren(head, el('p', 'kd-gauntlet-lead', view.lead), trail, hearts, foot);
  };
  draw(model);
  return { element: scrim, update: draw, focus: () => first?.focus(), dispose: () => scrim.remove() };
}

// ---------------------------------------------------------------- the Chronicle

export interface PuzzleChronicleView { heading: string; tag: string; cleared: string; clean: string; streak: string | null; next: string; seals: { numeral: string; title: string; result: string; status: BattleStatus }[] }

export function puzzleChronicleView(s: DailyPuzzleState): PuzzleChronicleView {
  const clean = s.results.filter(r => r === 'clean').length;
  return {
    heading: `Daily #${s.activeSetNumber} Complete!`,
    tag: `Daily #${s.activeSetNumber} · ${s.completedOnDate ?? ''}`.replace(/ · $/, ''),
    cleared: `${s.results.length}/3 puzzles`,
    clean: `${clean} of 3 clean`,
    streak: s.streak > 0 ? `Daily streak: ${s.streak}` : null,
    next: 'Next 3-puzzle run opens tomorrow.',
    seals: sealNodes(s).map((node, i) => ({ numeral: SEAL_NUMERALS[i], title: SEAL_TITLES[i], result: node.status === 'won-clean' ? 'Clean' : node.status === 'won-retry' ? 'Retry' : '', status: node.status })),
  };
}

export function renderPuzzleChronicle(s: DailyPuzzleState, actions: { onShare(): Promise<ShareOutcome | void>; onHome(): void }): GauntletView<DailyPuzzleState> {
  const scrim = el('div', 'kd-gauntlet-scrim');
  const sheet = el('div', 'kd-gauntlet-chronicle kd-gauntlet-folio kd-daily-chronicle');
  const titleId = viewId('kd-daily-chronicle-title');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', titleId);
  scrim.append(sheet);
  const status = el('p', 'kd-gauntlet-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  let controls: HTMLButtonElement[] = [], share: HTMLButtonElement | null = null;
  const runShare = async () => {
    if (!share || share.getAttribute('aria-busy') === 'true') return;
    const node = share;
    setButtonState(node, { busy: true });
    try {
      const done = await actions.onShare();
      setButtonState(node, { label: done ? SHARE_DONE[done] : 'Share Result' });
      status.textContent = done === 'copied' ? 'The result is on your clipboard.' : done === 'downloaded' ? 'The picture is saved.' : done === 'shared' ? 'Shared.' : '';
    } catch {
      setButtonState(node, { label: 'Share Result' });
      status.textContent = 'Share did not work. Try again.';
    }
  };
  const draw = (state: DailyPuzzleState) => {
    const view = puzzleChronicleView(state);
    sheet.dataset.status = 'won';
    const title = el('h2', 'kd-gauntlet-title kd-gauntlet-chronicle-title', view.heading);
    title.id = titleId;
    const seals = el('ol', 'kd-daily-big-seals');
    seals.setAttribute('aria-label', 'Puzzles');
    for (const seal of view.seals) {
      const item = el('li', 'kd-daily-big-seal');
      item.setAttribute('aria-label', `Seal ${seal.numeral}, ${seal.title}: ${seal.result || 'not yet'}`);
      const disc = el('span', 'kd-gauntlet-seal', seal.numeral);
      disc.dataset.status = seal.status;
      disc.setAttribute('aria-hidden', 'true');
      const words = el('span', 'kd-daily-big-seal-words');
      words.setAttribute('aria-hidden', 'true');
      words.append(el('b', '', seal.title), el('span', '', seal.result));
      item.append(disc, words);
      seals.append(item);
    }
    const stats = el('dl', 'kd-gauntlet-stats');
    const stat = (term: string, value: string) => { const box = el('div', 'kd-gauntlet-stat'); box.append(el('dt', '', term), el('dd', '', value)); stats.append(box); };
    stat('Puzzles', view.cleared);
    stat('Clean', view.clean);
    stat('Hearts', `${state.heartsLeft}/${SET_HEARTS}`);
    const extras = el('div', 'kd-gauntlet-extras');
    if (view.streak) extras.append(el('span', 'kd-gauntlet-streak', view.streak));
    const foot = el('footer', 'kd-gauntlet-actions');
    share = button('Share Result', { kind: 'main', onPress: () => { void runShare(); } });
    share.classList.add('kd-gauntlet-primary');
    controls = [share, button('Back to Home', { kind: 'quiet', onPress: () => actions.onHome() })];
    foot.append(...controls);
    status.textContent = '';
    sheet.replaceChildren(el('p', 'kd-gauntlet-tag', view.tag), title, seals, stats, extras, el('p', 'kd-gauntlet-lead kd-daily-next', view.next), foot, status);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onHome(); }
    else trapTab(event, controls);
  });
  draw(s);
  return { element: scrim, update: draw, focus: () => share?.focus(), dispose: () => scrim.remove() };
}
