import { tween, reducedMotion } from '../play/fx';

/** Keep the real values in the accessibility tree and count only whole numbers. */
function tally(card: HTMLElement, ms: number, signal: AbortSignal) {
  if (reducedMotion()) return;
  for (const number of card.querySelectorAll<HTMLElement>('.play-result-numbers strong')) {
    const total = Number(number.textContent);
    if (!Number.isInteger(total) || total < 2) continue;
    const digits = document.createElement('span');
    digits.setAttribute('aria-hidden', 'true');
    const value = document.createElement('span');
    value.className = 'crown-total'; value.textContent = String(total);
    number.replaceChildren(value, digits);
    digits.textContent = '0';
    const count = tween(ms, t => { digits.textContent = String(Math.floor(total * t)); }, { done: () => { number.textContent = String(total); } });
    signal.addEventListener('abort', count.finish, { once: true });
  }
}

/** Bring the same enamel plate from the centre of the screen into the result. */
export function settle(root: HTMLElement, card: HTMLElement, plate: HTMLElement, ms: number, done: () => void, signal: AbortSignal) {
  const title = card.querySelector<HTMLElement>('.crown-crest');
  if (!title?.offsetWidth || !plate.offsetWidth) { done(); return; }
  const a = plate.getBoundingClientRect(), b = title.getBoundingClientRect();
  const x = b.left + b.width / 2 - a.left - a.width / 2;
  const y = b.top + b.height / 2 - a.top - a.height / 2;
  const move = `translate(${x}px,${y}px) scale(${b.width / a.width})`;
  root.dataset.settling = '';
  const travel = root.dataset.quiet ? ms : ms * .59;
  plate.animate([{ transform: 'none' }, { transform: move }], { duration: travel, fill: 'forwards', easing: 'cubic-bezier(.43,0,.18,1)' });
  for (const veil of root.querySelectorAll('.crown-dawn, .crown-rays')) {
    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: travel, fill: 'forwards' });
  }
  if (!root.dataset.quiet) {
    plate.parentElement!.animate([{ backgroundColor: '#010b16af' }, { backgroundColor: 'transparent' }], { duration: travel, fill: 'forwards' });
    // The crest crosses the score on a side rail. Start the count only once
    // the plate is clear and keep Rematch available throughout the landing.
    const delay = travel * .89;
    const reveal = card.querySelector('.play-result-body')!.animate([{ opacity: 0 }, { opacity: 1 }],
      { delay, duration: ms * .18, fill: 'backwards' });
    const id = window.setTimeout(() => tally(card, ms - delay, signal), delay);
    signal.addEventListener('abort', () => { clearTimeout(id); reveal.cancel(); }, { once: true });
  }
  return window.setTimeout(done, ms);
}
