import type { Position } from '../../board-api';
import type { Color } from '../../../rules/engine';
import { ease, onFrame, reducedMotion, type Effect } from '../fx';

export const cardUsed = (used: Position['used'], side: Color, card: number) => !!((used?.[side] ?? 0) >> card & 1);

type Row = 'own' | 'rival' | 'marks';
/** Distance from the centre in button widths, or pixels inside the plain table's single 44px button. Keep the dealt index for rules, art and pointer capture.
 * With fewer than four cards leave the tilted edges clear of each other, even in the smaller fan. */
export function seats(count: number, used: number, row: Row) {
  const dealt = Array.from({ length: count }, (_, i) => !(used >> i & 1));
  const left = dealt.filter(Boolean).length, full = left >= 4;
  // Four small marks use the original 8px fan. Up to three fit side by side between the neighbouring controls.
  const step = row === 'marks' ? (full ? 8 : 18) : full ? 1 : row === 'rival' ? 1.18 : 1.024;
  let next = -(left - 1) / 2;
  return dealt.map(here => here ? next++ * step : null);
}

const slides = new WeakMap<HTMLElement, Effect>();

/** Move the real buttons and their paintings together. A new position can interrupt either direction. */
export function layHand(cards: readonly HTMLElement[], used: number, row: Row, animate: boolean) {
  const first = cards[0];
  if (!first) return;
  const moving = slides.get(first);
  if (cards.every((c, i) => c.dataset.spent === String(!!(used >> i & 1)))) {
    if (!animate) moving?.finish();
    return;
  }
  moving?.cancel();
  const from = cards.map(c => Number(c.dataset.seat)), to = seats(cards.length, used, row);
  const slide = animate && !reducedMotion() && to.some((end, i) =>
    end != null && cards[i].dataset.spent === 'false' && from[i] !== end);
  cards.forEach((card, i) => {
    const spent = to[i] == null;
    // Undo opens space before showing the returned face. A quick Undo during the flight has space already.
    const returning = slide && !spent && (card.dataset.spent === 'true' || card.hasAttribute('data-returning'));
    card.toggleAttribute('data-returning', returning);
    card.dataset.spent = String(spent);
    if (card instanceof HTMLButtonElement) card.disabled = spent || returning;
  });
  function place(part: number) {
    to.forEach((end, i) => {
      if (end == null) return;
      const card = cards[i], seat = part === 1 || !Number.isFinite(from[i]) ? end : from[i] + (end - from[i]) * part;
      card.dataset.seat = String(seat);
      if (row === 'marks') card.style.setProperty('--mark-x', seat + 'px');
      else card.style.setProperty('--shift', String(seat - i + (cards.length - 1) / 2));
      if (part === 1 && card.hasAttribute('data-returning')) {
        card.removeAttribute('data-returning');
        if (card instanceof HTMLButtonElement) card.disabled = false;
      }
    });
  }
  const settle = () => { place(1); slides.delete(first); };
  if (!slide) { settle(); return; }
  const table = first.closest('.play-game');
  let elapsed = 0;
  slides.set(first, onFrame(delta => {
    if (!first.isConnected) return false;
    if (!elapsed && table?.querySelector('.kd-card-flight[data-flying], .motion-card, .kd-card-fly')) return;
    elapsed += delta;
    if (elapsed >= 300) return false;
    place(ease.io3(elapsed / 300));
  }, settle));
}

/** Touch browsers can send pointerup to the captured card but click to its new neighbour.
 * Route that click through the original button, including its normal hold and drag guards. */
export function keepCardPress(table: HTMLElement) {
  let press: { card: HTMLButtonElement | null; seat?: string } | undefined;
  table.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button) return;
    const card = (event.target as Element).closest<HTMLButtonElement>('.play-card, .play-his-card');
    press = { card, seat: card?.dataset.seat };
    if (card && event.pointerType === 'mouse' && card.classList.contains('play-his-card')) card.setPointerCapture(event.pointerId);
  }, true);
  table.addEventListener('pointercancel', () => { press = undefined; }, true);
  table.addEventListener('click', event => {
    if (!event.detail || !press) return;
    const { card, seat } = press;
    press = undefined;
    if (!card) {
      if ((event.target as Element).closest('.play-card, .play-his-card')) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
      return;
    }
    if (card.contains(event.target as Node) || !card.disabled && seat === card.dataset.seat) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (card.isConnected && !card.disabled) card.click();
  }, true);
}
