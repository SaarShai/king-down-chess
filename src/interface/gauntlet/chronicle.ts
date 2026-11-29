/**
 * The Chronicle: the end of a run, won or lost. It shows the five seals, the hearts left, the total
 * turns, the final warband and cards, and the Daily streak. Share Result calls the share code (G3)
 * and shows what it did. Retry shows only when the caller allows it; Back to Home always shows.
 */
import { button, setButtonState } from '../ui/kit.js';
import {
  battleNodes, el, heartsLabel, heartsText, modeSeal, pieceName, sealRow, sentences, trapTab, turnsText, viewId, warbandStrip,
  type BattleNode, type GauntletShareSummary, type GauntletView, type ShareOutcome,
} from './view-types';
import { LETTERS } from '../../rules/engine';

export interface ChronicleModel {
  summary: GauntletShareSummary;
  /** The caller decides: a lost run with no hearts left normally has no retry. */
  canRetry?: boolean;
}
export interface ChronicleActions {
  onShare(): Promise<ShareOutcome | void> | ShareOutcome | void;
  onRetry?(): void;
  onPractice?(): void;
  onHome(): void;
}
export interface ChronicleView {
  heading: string; seal: string; nodes: BattleNode[]; hearts: string; heartsLabel: string; turns: string;
  cleared: string; streak: string | null; star: string | null; label: string;
}

export const SHARE_DONE: Record<ShareOutcome, string> = { shared: 'Shared', copied: 'Copied', downloaded: 'Saved' };

export function chronicleView(model: ChronicleModel): ChronicleView {
  const s = model.summary, won = s.status === 'won';
  const heading = won ? 'Gauntlet Cleared!' : `Run Ended at Battle ${Math.min(s.totalBattles, s.battlesCleared + 1)}`;
  const streak = s.mode === 'daily' && s.streak > 0 ? `Daily streak: ${s.streak}` : null;
  const seal = s.mode === 'daily' ? [modeSeal('daily', s.dailyNumber), s.dateKey].filter(Boolean).join(' · ') : `Gauntlet · Seed ${s.seed}`;
  const cleared = `${s.battlesCleared}/${s.totalBattles} battles`;
  return {
    heading, seal, nodes: battleNodes(s.outcomes, -1), cleared, streak,
    hearts: heartsText(s.heartsLeft, s.maxHearts), heartsLabel: heartsLabel(s.heartsLeft, s.maxHearts), turns: turnsText(s.totalTurns),
    star: s.starPiece ? `Star piece: ${pieceName(LETTERS[s.starPiece])}` : null,
    label: sentences(heading, cleared, heartsLabel(s.heartsLeft, s.maxHearts), turnsText(s.totalTurns)),
  };
}

export function renderChronicle(initial: ChronicleModel, actions: ChronicleActions): GauntletView<ChronicleModel> {
  const scrim = el('div', 'kd-gauntlet-scrim');
  const sheet = el('div', 'kd-gauntlet-chronicle kd-gauntlet-folio');
  const titleId = viewId('kd-gauntlet-chronicle-title');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', titleId);
  scrim.append(sheet);
  let controls: HTMLButtonElement[] = [], share: HTMLButtonElement | null = null;
  const status = el('p', 'kd-gauntlet-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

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

  const draw = (model: ChronicleModel) => {
    const view = chronicleView(model), s = model.summary;
    sheet.dataset.status = s.status;
    const seal = el('p', 'kd-gauntlet-badge', view.seal);
    const title = el('h2', 'kd-gauntlet-title kd-gauntlet-chronicle-title', view.heading);
    title.id = titleId;
    const stats = el('dl', 'kd-gauntlet-stats');
    const stat = (term: string, value: string, label = value) => {
      const box = el('div', 'kd-gauntlet-stat');
      const dd = el('dd', '', value);
      if (label !== value) dd.setAttribute('aria-label', label);
      box.append(el('dt', '', term), dd);
      stats.append(box);
    };
    stat('Battles', view.cleared);
    stat('Hearts', view.hearts, view.heartsLabel);
    stat('Turns', view.turns);
    const extras = el('div', 'kd-gauntlet-extras');
    if (view.streak) extras.append(el('span', 'kd-gauntlet-streak', view.streak));
    if (view.star) extras.append(el('span', 'kd-gauntlet-star', view.star));
    const warband = warbandStrip(s.playerBack, s.playerKing, s.playerHand, 'Final warband');

    const foot = el('footer', 'kd-gauntlet-actions');
    share = button('Share Result', { kind: 'main', onPress: () => { void runShare(); } });
    share.classList.add('kd-gauntlet-primary');
    controls = [share];
    if (model.canRetry && actions.onRetry) controls.push(button('Retry', { kind: 'quiet', onPress: () => actions.onRetry?.() }));
    if (actions.onPractice) controls.push(button('Play Practice', { kind: 'quiet', onPress: () => actions.onPractice?.() }));
    controls.push(button('Back to Home', { kind: 'quiet', onPress: () => actions.onHome() }));
    foot.append(...controls);
    status.textContent = '';
    sheet.replaceChildren(seal, title, sealRow(view.nodes), stats, extras, warband, foot, status);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); actions.onHome(); }
    else trapTab(event, controls);
  });
  draw(initial);
  return { element: scrim, update: draw, focus: () => share?.focus(), dispose: () => scrim.remove() };
}
