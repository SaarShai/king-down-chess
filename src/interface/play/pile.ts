/**
 * Your cards fold into a small pile while you look at the board: a piece is chosen, a move waits, or the rival plays.
 * They stand open when nothing is chosen in your turn, and when a card or your power is chosen. One press on the pile
 * opens it for the rest of your turn; that press does nothing else. `?hand=open` never folds.
 */
export interface PileState {
  /** The match has its table (layout.ts), so the pile has a place. */
  table: boolean;
  /** You opened the pile in this turn. */
  opened: boolean;
  picked: boolean; staged: boolean; thinking: boolean;
  /** A card or your power is chosen. */
  armed: boolean;
  choice: boolean; ended: boolean;
}
export const handOpen = new URLSearchParams(globalThis.location?.search ?? '').get('hand') === 'open';
export const folds = (s: PileState) => s.table && !s.opened && !handOpen && !s.ended && !s.choice && !s.armed && (s.thinking || s.staged || s.picked);

/** The card on top: the first that you can play, else the first that is not used. -1: there is none. */
export function topCard(cards: readonly { spent: boolean; ready: boolean }[]) {
  const ready = cards.findIndex(card => card.ready && !card.spent);
  return ready < 0 ? cards.findIndex(card => !card.spent) : ready;
}
/** Fold or open the hand, and mark its top card. Grey: no card can be played now. */
export function drawPile(screen: HTMLElement, hand: HTMLElement | null, folded: boolean, cards: readonly { control: HTMLElement; spent: boolean; ready: boolean }[]) {
  screen.toggleAttribute('data-folded', !!hand && folded);
  if (!hand) return;
  const top = topCard(cards);
  cards.forEach(({ control }, i) => control.toggleAttribute('data-top', i === top));
  hand.toggleAttribute('data-dull', !cards.some(card => card.ready && !card.spent));
  hand.setAttribute('aria-expanded', String(!folded));
}
/** The press on the pile only opens it. It comes before the cards hear it: no card is chosen, lifted or read by it. */
export function openPile(screen: HTMLElement, hand: HTMLElement, open: () => void) {
  const folded = () => screen.hasAttribute('data-folded');
  hand.addEventListener('pointerdown', event => { if (folded()) event.stopPropagation(); }, true);
  hand.addEventListener('click', event => { if (!folded()) return; event.preventDefault(); event.stopPropagation(); open(); }, true);
}
