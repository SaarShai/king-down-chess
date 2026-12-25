/**
 * The Daily Puzzles screens: the 32 px Wax-Seal strip, the Start folio and the Chronicle. They use the
 * Illuminated Folio styles of the Gauntlet (gauntlet.css) and three seals in place of five.
 */
import './daily-puzzles.css';
import { puzzleSheet, vignette } from '../play/journey';
import { cardArt } from '../play/piece-art';
import { button, closeX, setButtonState } from '../ui/kit.js';
import { text } from '../play/texts';
import { heartLost } from '../motion/screens';
import { setFinished } from '../motion/wins';
import { SHARE_DONE } from '../gauntlet/chronicle';
import { el, heartsLabel, trapTab, viewId, type BattleStatus, type GauntletView, type ShareOutcome } from '../gauntlet/view-types';
import { SEAL_NUMERALS, SEAL_TITLES, SET_HEARTS, isComplete, setDateLabel, setDayLabel, streakLabel, type DailyPuzzleState } from '../../puzzles/daily';
import type { PuzzleCategory, TacticPuzzle } from '../../puzzles';

/** The element of each puzzle, as the Start folio names it: no square, no move. */
const ELEMENT: Readonly<Record<PuzzleCategory, string>> = {
  archer: 'Archer', beast: 'Beast', ogre: 'Ogre', paladin: 'Paladin', guard: 'Guard', maester: 'Maester', card: 'Card', king: 'King power',
};
export const elementOf = (p: TacticPuzzle): string => ELEMENT[p.category];
/** "Seal I · Warm-up". */
export const sealName = (index: number): string => `Seal ${SEAL_NUMERALS[index]} · ${SEAL_TITLES[index]}`;
export const RETRY_AT_ZERO = 'No hearts left? You can still try.';

export interface SealNode { index: number; status: BattleStatus; label: string }
/** The three seals: gold for a clean solve, teal after a retry, a ring for the puzzle in play. */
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
  hearts.setAttribute('aria-label', `${heartsLabel(left, SET_HEARTS)}${left === 0 ? `. ${RETRY_AT_ZERO}` : ''}`);
  for (let i = 0; i < SET_HEARTS; i++) {
    const heart = el('span', 'kd-gauntlet-heart');
    heart.dataset.full = String(i < left);
    heart.setAttribute('aria-hidden', 'true');
    hearts.append(heart);
  }
  return hearts;
}

// ---------------------------------------------------------------- the strip

/** The strip: DAILY #N, the three seals, the hearts and Leave. Below them, the game page puts the goal and Menu in `.kd-daily-task`. */
export function renderPuzzleHud(initial: DailyPuzzleState, actions: { onLeave(): void }): GauntletView<DailyPuzzleState> {
  const bar = el('div', 'kd-gauntlet-hud kd-daily-hud');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Daily puzzles progress');
  const leave = button('Home', { kind: 'quiet', onPress: () => actions.onLeave() });
  leave.classList.add('kd-gauntlet-leave');
  const task = el('div', 'kd-daily-task');
  let before: BattleStatus[] = [], hearts = initial.heartsLeft, drawn = '';
  const draw = (s: DailyPuzzleState) => {
    const at = s.puzzleIndex, done = isComplete(s), nodes = sealNodes(s);
    // The next board draws the same strip again: a seal or a heart that still moves keeps its place.
    const same = JSON.stringify([s.activeSetNumber, at, done, s.heartsLeft, nodes]);
    if (same === drawn) return;
    drawn = same;
    const seals = sealList(nodes, 'kd-gauntlet-hud-seals'), row = heartRow(s.heartsLeft);
    // A seal that turns to wax now stamps once (CSS, no motion in reduced motion).
    nodes.forEach((node, i) => { if (before.length && before[i] !== node.status && node.status.startsWith('won')) (seals.children[i] as HTMLElement).dataset.fresh = ''; });
    before = nodes.map(node => node.status);
    bar.dataset.status = done ? 'won' : 'playing';
    bar.title = `Daily #${s.activeSetNumber}. Puzzle ${at + 1} of 3: ${SEAL_TITLES[at]}. ${heartsLabel(s.heartsLeft, SET_HEARTS)}.`;
    bar.replaceChildren(el('span', 'kd-gauntlet-hud-seal', `Daily #${s.activeSetNumber}`), seals, row, leave, task);
    if (s.heartsLeft < hearts) heartLost(row, s.heartsLeft);
    hearts = s.heartsLeft;
  };
  draw(initial);
  return { element: bar, update: draw, focus: () => leave.focus(), dispose: () => bar.remove() };
}

/**
 * The keys of an open sheet: Escape does `onEscape`, and Tab stays on the sheet's actions. The listener is on the
 * document, so the keys work also when the focus is on the page body (WebKit does not focus a clicked button).
 * The return value removes the listener.
 */
export function sheetKeys(scrim: HTMLElement, controls: () => readonly HTMLElement[], onEscape: () => void): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (!scrim.isConnected || event.defaultPrevented) return;
    if (event.key === 'Escape') { event.preventDefault(); onEscape(); }
    else trapTab(event, controls());
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

export function renderPuzzleNext(onNext: () => void): GauntletView<never> {
  const next = button('Next puzzle', { kind: 'main', onPress: onNext });
  next.classList.add('kd-daily-next-puzzle');
  return { element: next, update() {}, focus: () => next.focus({ preventScroll: true }), dispose: () => next.remove() };
}

type NextSet = { label: string; open(): void };

interface DailyLinks {
  onEarlier?: () => void;
  earlier?: boolean;
}

/** The actions of a sheet. Its way out is the round X in the corner, `close`: the last stop of the Tab key. */
function links(foot: HTMLElement, primary: HTMLButtonElement, close: HTMLButtonElement, earlier?: () => void, next?: NextSet) {
  const controls = [primary];
  if (next) {
    const again = button(next.label, { onPress: next.open });
    again.classList.add('kd-daily-replay');
    controls.push(again);
  }
  if (earlier) {
    foot.classList.add('kd-daily-links');
    controls.push(button('Earlier sets', { onPress: earlier }));
  }
  foot.append(...controls);
  return [...controls, close];
}

// ---------------------------------------------------------------- the Start folio

export interface PuzzleStartModel { state: DailyPuzzleState; puzzles: readonly TacticPuzzle[] }
export interface PuzzleStartView { heading: string; guidance: string; action: string; day: string; stops: { seal: string; element: string; name: string; status: BattleStatus }[] }

export function puzzleStartView({ state, puzzles }: PuzzleStartModel): PuzzleStartView {
  const begun = state.puzzleIndex > 0 || state.missed;
  const nodes = sealNodes(state);
  return {
    heading: 'Daily Puzzles',
    day: setDayLabel(state.activeSetNumber),
    guidance: state.heartsLeft ? 'A wrong move costs a heart.' : RETRY_AT_ZERO,
    action: begun ? `Continue · Puzzle ${state.puzzleIndex + 1}` : 'Start',
    stops: puzzles.map((p, i) => ({ seal: sealName(i), element: elementOf(p), name: p.title, status: nodes[i].status })),
  };
}

export function renderPuzzleStart(model: PuzzleStartModel, actions: DailyLinks & { onBegin(): void; onBack(): void; onPick?: (index: 0 | 1 | 2) => void }): GauntletView<PuzzleStartModel> {
  const scrim = el('dialog', 'kd-gauntlet-scrim kd-gauntlet-start-scrim kd-daily-scrim');
  const root = el('section', 'kd-gauntlet-start kd-gauntlet-folio kd-daily-start');
  const titleId = viewId('kd-daily-start-title');
  scrim.append(root);
  let first: HTMLButtonElement | null = null, controls: HTMLButtonElement[] = [];
  const draw = (next: PuzzleStartModel) => {
    const view = puzzleStartView(next);
    const head = el('header', 'kd-gauntlet-head');
    const title = el('h2', 'kd-gauntlet-title', actions.earlier ? 'Daily #' + next.state.activeSetNumber : view.heading);
    title.id = titleId;
    title.tabIndex = -1;
    const close = closeX(text.close, actions.onBack);
    head.append(title, el('span', 'kd-daily-day', actions.earlier ? setDateLabel(next.state.activeSetNumber) : view.day), close);
    const trail = el('ol', `kd-gauntlet-trail kd-daily-trail ${actions.onPick ? 'kd-daily-trail-preview' : 'kd-daily-trail-progress'}`);
    trail.setAttribute('aria-label', 'The three puzzles');
    const picks: HTMLButtonElement[] = [];
    view.stops.forEach((stop, i) => {
      const item = el('li', 'kd-gauntlet-trail-stop');
      item.dataset.status = stop.status;
      const seal = el('span', 'kd-gauntlet-seal kd-daily-trail-seal');
      seal.dataset.status = stop.status;
      seal.setAttribute('aria-hidden', 'true');
      seal.append(el('span', 'kd-gauntlet-seal-mark', SEAL_NUMERALS[i]));
      const tier = el('b', 'kd-gauntlet-trail-tier', SEAL_TITLES[i]);
      const piece = vignette(next.puzzles[i], true);
      // The hand thumbnail is only 63 px tall. This larger painting still loads lazily.
      if (next.puzzles[i].category === 'card') {
        const small = piece.src;
        piece.addEventListener('error', () => { piece.src = small; }, { once: true });
        piece.src = cardArt('/ui/cards/back.webp');
      }
      if (actions.onPick) {
        const pick = el('button', 'kd-daily-trail-pick');
        pick.type = 'button';
        pick.setAttribute('aria-label', `Open ${stop.seal}: ${stop.element}, ${stop.name}`);
        pick.addEventListener('click', () => actions.onPick!(i as 0 | 1 | 2));
        pick.append(seal, piece, tier);
        item.append(pick);
        picks.push(pick);
      } else {
        if (stop.status === 'current') item.setAttribute('aria-current', 'step');
        item.setAttribute('aria-label', sealNodes(next.state)[i].label + ', ' + stop.element + ', ' + stop.name);
        item.append(seal, piece, tier);
      }
      trail.append(item);
    });
    const hearts = el('p', 'kd-daily-hearts-line');
    hearts.append(heartRow(next.state.heartsLeft), el('span', '', view.guidance));
    const foot = el('footer', 'kd-gauntlet-actions');
    first = button(view.action, { kind: 'main', onPress: () => actions.onBegin() });
    first.classList.add('kd-gauntlet-primary');
    controls = [...picks, ...links(foot, first, close, actions.onEarlier)];
    root.replaceChildren(head, trail, hearts, foot);
  };
  const back = actions.earlier && actions.onEarlier || actions.onBack;
  const stopKeys = sheetKeys(scrim, () => controls, back);
  draw(model);
  return { ...puzzleSheet(scrim, titleId, back, () => first, stopKeys), update: draw };
}

// ---------------------------------------------------------------- the Chronicle

export interface PuzzleChronicleView {
  heading: string; tag: string; cleared: string; clean: string; streak: string | null; next: string;
  /** The three stat tiles: a short term and a short value, so a value fits on one line at 375 px. */
  stats: { term: string; value: string; label: string }[];
  seals: { numeral: string; title: string; result: string; status: BattleStatus }[];
}

/** What a share did: the share sheet, or the PNG download and the clipboard copy (each true when it worked). */
export interface ShareReport { done: ShareOutcome; copied: boolean; saved: boolean }
export const SHARE_FAILED = 'Share did not work. Try again.';
/** The status line after a share. Short, so it stays on one line on a phone. */
export function shareStatus(report: ShareReport | null): string {
  if (!report) return '';
  if (report.done === 'shared') return 'Shared.';
  if (report.saved && report.copied) return 'Picture saved. Result copied.';
  if (report.saved || report.done === 'downloaded') return 'Picture saved.';
  if (report.copied || report.done === 'copied') return 'Result copied.';
  return '';
}

export function puzzleChronicleView(s: DailyPuzzleState, unsaved = false): PuzzleChronicleView {
  const clean = s.results.filter(r => r === 'clean').length;
  return {
    heading: `Daily #${s.activeSetNumber} Complete!`,
    tag: setDateLabel(s.activeSetNumber),
    cleared: `${s.results.length}/3 puzzles`,
    clean: `${clean} of 3 clean`,
    streak: streakLabel(s),
    next: unsaved ? 'This device cannot save your result.' : 'Three new puzzles tomorrow.',
    stats: [
      { term: 'Puzzles', value: `${s.results.length}/3`, label: `${s.results.length} of 3 puzzles solved` },
      { term: 'First try', value: `${clean}/3`, label: `${clean} of 3 clean` },
      { term: 'Hearts', value: `${s.heartsLeft}/${SET_HEARTS}`, label: heartsLabel(s.heartsLeft, SET_HEARTS) },
    ],
    seals: sealNodes(s).map((node, i) => ({ numeral: SEAL_NUMERALS[i], title: SEAL_TITLES[i], result: node.status === 'won-clean' ? 'First try' : node.status === 'won-retry' ? 'Solved' : '', status: node.status })),
  };
}

/**
 * The Chronicle. `cheer` is the line of the last puzzle when the run completes now: the Chronicle shows it, so no
 * toast stays under the sheet. A Chronicle that opens again later has no cheer.
 */
export function renderPuzzleChronicle(s: DailyPuzzleState, actions: DailyLinks & { onShare(): Promise<ShareReport | void>; onHome(): void; next?: NextSet; unsaved?: boolean }, cheer?: string): GauntletView<DailyPuzzleState> {
  const scrim = el('dialog', 'kd-gauntlet-scrim kd-daily-scrim');
  const sheet = el('div', 'kd-gauntlet-chronicle kd-gauntlet-folio kd-daily-chronicle');
  const titleId = viewId('kd-daily-chronicle-title');
  scrim.append(sheet);
  const status = el('p', 'kd-gauntlet-status kd-daily-share-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  let controls: HTMLButtonElement[] = [], share: HTMLButtonElement | null = null;
  const runShare = async () => {
    if (!share || share.getAttribute('aria-busy') === 'true') return;
    const node = share;
    setButtonState(node, { busy: true });
    try {
      const report = await actions.onShare() ?? null;
      setButtonState(node, { label: report ? SHARE_DONE[report.done] : 'Share result' });
      status.textContent = shareStatus(report);
    } catch {
      setButtonState(node, { label: 'Share result' });
      status.textContent = SHARE_FAILED;
    }
    // The focus comes back to the sheet after the share sheet or the download (WebKit leaves it on the body).
    if (node.isConnected && !sheet.contains(document.activeElement)) node.focus({ preventScroll: true });
  };
  const draw = (state: DailyPuzzleState) => {
    const view = puzzleChronicleView(state, actions.unsaved);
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
    for (const { term, value, label } of view.stats) {
      const box = el('div', 'kd-gauntlet-stat'), dd = el('dd', '', value);
      dd.setAttribute('aria-label', label);
      box.append(el('dt', '', term), dd);
      stats.append(box);
    }
    const extras = el('div', 'kd-gauntlet-extras');
    if (view.streak) extras.append(el('span', 'kd-gauntlet-streak', view.streak));
    const foot = el('footer', 'kd-gauntlet-actions');
    share = button('Share result', { kind: 'main', onPress: () => { void runShare(); } });
    share.classList.add('kd-gauntlet-primary');
    const close = closeX(text.close, actions.onHome);
    controls = links(foot, share, close, actions.onEarlier, actions.next);
    status.textContent = '';
    const parts: HTMLElement[] = [el('p', 'kd-gauntlet-tag', view.tag), title];
    if (cheer) parts.push(el('p', 'kd-daily-cheer', cheer));
    parts.push(seals, stats);
    if (!actions.earlier && view.streak) parts.push(extras);
    if (!actions.next || actions.unsaved) parts.push(el('p', 'kd-gauntlet-lead kd-daily-next', view.next));
    sheet.replaceChildren(close, ...parts, foot, status);
  };
  const back = actions.earlier && actions.onEarlier || actions.onHome;
  const stopKeys = sheetKeys(scrim, () => controls, back);
  draw(s);
  if (cheer) setFinished(sheet);
  return { ...puzzleSheet(scrim, titleId, back, () => share, stopKeys), update: draw };
}
