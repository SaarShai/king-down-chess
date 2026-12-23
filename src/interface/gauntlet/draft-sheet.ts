/**
 * The Spoils draft: after a won battle the player chooses 1 of 3 spoils. A tap or the key 1, 2 or 3
 * marks a spoil; Claim Spoil (or Enter) claims the marked one. The choice is not optional, so Escape
 * does nothing here. The current warband shows at the top.
 */
import { button, setButtonState } from '../ui/kit.js';
import {
  cardArt, el, emblemArt, img, kingLine, ownerWords, pieceArt, pieceName, sentences, trapTab, viewId, warbandStrip,
  type DraftOption, type GauntletView,
} from './view-types';
import { cardArt as cardFile } from '../play/piece-art';
import type { CardName, KingChoice } from '../../rules/rules';

export interface DraftSheetModel {
  /** The battle just won, from 0. */
  battleIndex: number;
  options: readonly DraftOption[];
  playerBack: string; playerKing: KingChoice; playerHand: readonly CardName[];
  /** The marked spoil, or none. */
  selected?: number | null;
}
export interface DraftSheetActions { onChoose(optionId: string): void; onSelect?(index: number): void }
export interface DraftCardView { id: string; kind: DraftOption['kind']; tag: string; title: string; benefit: string; art: string; key: string }
export interface DraftSheetView { heading: string; cards: DraftCardView[]; claim: string; hint: string }

const TAGS: Record<DraftOption['kind'], string> = { card: 'Card', piece: 'Piece', king: 'King', arrange: 'Order' };

export function draftArt(option: DraftOption, king: KingChoice): string {
  if (option.kind === 'card' && option.card) return cardArt(option.card);
  if (option.kind === 'piece' && option.newPiece) return pieceArt(option.newPiece, 'w', king.king) ?? cardFile('/ui/cards/back.webp');
  if (option.kind === 'king' && option.king) return emblemArt(option.king.king);
  return pieceArt('K', 'w', king.king) ?? cardFile('/ui/cards/back.webp');
}

/** One line of benefit: the run code's subtitle, or a line made from the option's fields. */
export function benefitLine(option: DraftOption): string {
  if (option.subtitle) return ownerWords(option.subtitle);
  if (option.kind === 'piece' && option.oldPiece && option.newPiece) return `${pieceName(option.oldPiece)} becomes ${pieceName(option.newPiece)}.`;
  if (option.kind === 'king' && option.king) return `Your king becomes the ${kingLine(option.king)}.`;
  if (option.kind === 'arrange') return 'A new order for your back rank.';
  return '';
}

export function draftSheetView(model: DraftSheetModel): DraftSheetView {
  return {
    heading: `Battle ${model.battleIndex + 1} Cleared — Choose 1 Spoil`,
    cards: model.options.map((option, i) => ({
      id: option.id, kind: option.kind, tag: TAGS[option.kind], title: ownerWords(option.title),
      benefit: benefitLine(option), art: draftArt(option, model.playerKing), key: String(i + 1),
    })),
    claim: 'Claim Spoil',
    hint: 'Tap a spoil, or press 1, 2 or 3. Then press Claim Spoil.',
  };
}

export function renderDraftSheet(initial: DraftSheetModel, actions: DraftSheetActions): GauntletView<DraftSheetModel> {
  const scrim = el('div', 'kd-gauntlet-scrim');
  const sheet = el('div', 'kd-gauntlet-draft kd-gauntlet-folio');
  const titleId = viewId('kd-gauntlet-draft-title');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', titleId);
  scrim.append(sheet);
  let model = initial, cards: HTMLButtonElement[] = [], claim: HTMLButtonElement | null = null, chosen = false;

  const mark = (index: number, focus = true) => {
    if (index < 0 || index >= cards.length) return;
    model = { ...model, selected: index };
    cards.forEach((card, i) => card.setAttribute('aria-pressed', String(i === index)));
    if (claim) setButtonState(claim, { reason: '' });
    if (focus) cards[index].focus();
    actions.onSelect?.(index);
  };
  const choose = () => {
    const option = model.selected == null ? undefined : model.options[model.selected];
    if (!option || chosen) return;
    chosen = true;
    actions.onChoose(option.id);
  };

  const draw = (next: DraftSheetModel) => {
    model = next;
    chosen = false;
    const view = draftSheetView(model);
    const title = el('h2', 'kd-gauntlet-title', view.heading);
    title.id = titleId;
    const context = warbandStrip(model.playerBack, model.playerKing, model.playerHand);
    const row = el('div', 'kd-gauntlet-spoils');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Spoils');
    cards = view.cards.map((card, i) => {
      const node = el('button', 'kd-gauntlet-spoil kd-gauntlet-choice');
      node.type = 'button';
      node.dataset.kind = card.kind;
      node.setAttribute('aria-pressed', String(model.selected === i));
      node.setAttribute('aria-keyshortcuts', card.key);
      node.setAttribute('aria-label', sentences(card.key, `${card.tag}: ${card.title}`, card.benefit));
      const key = el('span', 'kd-gauntlet-spoil-key', card.key);
      key.setAttribute('aria-hidden', 'true');
      node.append(key, img(card.art, 'kd-gauntlet-spoil-art'), el('span', 'kd-gauntlet-spoil-tag', card.tag), el('strong', 'kd-gauntlet-spoil-title', card.title), el('span', 'kd-gauntlet-spoil-text', card.benefit));
      node.addEventListener('click', () => mark(i, false));
      node.addEventListener('dblclick', () => { mark(i, false); choose(); });
      row.append(node);
      return node;
    });
    claim = button(view.claim, { kind: 'main', onPress: () => choose(), disabledReason: model.selected == null ? 'Choose a spoil first.' : '' });
    claim.classList.add('kd-gauntlet-primary');
    const hint = el('p', 'kd-gauntlet-hint', view.hint);
    sheet.replaceChildren(title, context, row, hint, claim);
  };
  scrim.addEventListener('keydown', (event: KeyboardEvent) => {
    if (/^[1-9]$/.test(event.key) && Number(event.key) <= cards.length) { event.preventDefault(); mark(Number(event.key) - 1); }
    else if (event.key === 'Enter' && model.selected != null) { event.preventDefault(); choose(); }
    else if (event.key === 'Escape') event.preventDefault();
    else trapTab(event, claim ? [...cards, claim] : cards);
  });
  draw(initial);
  return {
    element: scrim, update: draw,
    focus: () => (cards[model.selected ?? 0] ?? claim)?.focus(),
    dispose: () => scrim.remove(),
  };
}

