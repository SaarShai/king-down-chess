import { layer } from './camera';
import { settle } from './landing';
import './quiet.css';

/** Hold the crowns level on a draw. On resignation, lower the sword onto its cloth. */
export function present(screen: HTMLElement, board: HTMLElement, card: HTMLElement, title: HTMLElement,
  kind: 'resign' | 'draw', fast: boolean, finish: () => void, signal: AbortSignal) {
  const area = board.getBoundingClientRect(), view = screen.getBoundingClientRect();
  if (!area.width || !area.height) return finish();
  const root = layer(screen, 'ending');
  root.dataset.quiet = kind;
  root.setAttribute('aria-hidden', 'true');
  let next: number | void;
  signal.addEventListener('abort', () => {
    if (next != null) clearTimeout(next);
    root.remove();
  }, { once: true });

  const draw = kind === 'draw', pace = fast ? .66 : 1;
  const stage = layer(root, 'rest');
  Object.assign(stage.style, {
    left: area.left + area.width / 2 - view.left + 'px',
    top: area.top + area.height / 2 - view.top + 'px',
    width: Math.min(area.width * .9, area.height * 1.26, 660) + 'px',
  });
  const veil = layer(stage, 'dawn');
  const plate = layer(stage, 'peace');
  const emblem = title.cloneNode(true) as HTMLElement;
  if (!draw) emblem.querySelector('span')!.textContent = 'Resigned';
  plate.append(emblem);
  veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 * pace });
  emblem.animate([
    { opacity: 0, transform: draw ? 'scale(.91)' : 'translateY(-18%)' },
    { opacity: 1, offset: .72 },
    { opacity: 1, transform: 'none' },
  ], { duration: (draw ? 460 : 620) * pace, easing: 'cubic-bezier(.24,.6,.3,1)' });
  for (const left of draw ? [35.6, 64.6] : [52.6]) {
    const light = layer(emblem, 'glint');
    light.style.left = left + '%';
    light.animate([
      { opacity: 0, transform: 'scale(.12)' }, { opacity: .97, offset: .4 }, { opacity: 0, transform: 'scale(1.2)' },
    ], { duration: 600 * pace, delay: (draw ? 280 : 410) * pace, fill: 'both' });
  }
  next = window.setTimeout(() => {
    if (!card.isConnected) return finish();
    next = settle(root, card, plate, 420 * pace, finish, signal);
  }, (draw ? 1120 : 1250) * pace);
}
