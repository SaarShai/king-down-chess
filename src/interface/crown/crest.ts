import { tween, reducedMotion } from '../play/fx';
import type { KingName } from '../../rules/engine';
import { keyPose } from './pose';
import { layer } from './camera';

export interface Monarchs { king: KingName; dark: boolean; winner: string }

/** Set the actual players to either side of the laurel, behind the broken crown. */
function figures(host: HTMLElement, { king, dark, winner }: Monarchs) {
  const victor = new Image();
  victor.alt = ''; victor.className = 'crown-victor';
  victor.onerror = () => victor.remove();
  victor.src = `/ui/pieces/${winner}.webp`;
  // Frame the kneeling half of the same sheet. Painting another canvas here would
  // synchronously decode the entire sheet during the camera move on some phones.
  const other = document.createElement('i');
  other.className = 'crown-fallen';
  other.setAttribute('aria-hidden', 'true');
  const sheet = new Image();
  sheet.onerror = () => other.remove();
  const { split } = keyPose(king, dark, true);
  sheet.alt = ''; sheet.decoding = 'async';
  sheet.src = `/ui/crown/bow-${king.toLowerCase()}-${dark ? 'b' : 'w'}.webp`;
  sheet.style.height = 100 / Math.max((1 - split) * 1.5, .74) + '%';
  sheet.style.translate = -split * 100 + '% 0';
  other.append(sheet);
  host.prepend(victor, other);
}

function crest(host: HTMLElement, name: 'triumph' | 'requiem' | 'accord' | 'yielded', word: string, kings?: Monarchs) {
  host.classList.add('crown-crest');
  host.dataset.crest = name;
  const art = new Image();
  art.alt = '';
  art.onload = () => host.dataset.painted = '';
  art.onerror = () => {
    host.dataset.unavailable = '';
    art.remove();
    for (const picture of host.querySelectorAll('.crown-victor, .crown-fallen')) picture.remove();
  };
  const title = document.createElement('span');
  title.textContent = word;
  host.replaceChildren(art, title);
  if (name === 'triumph' && kings) figures(host, kings);
  art.src = `/ui/crown/${name}.webp`;
  return art;
}

export function crownResult(card: HTMLElement, won: boolean, kings: Monarchs) {
  const title = card.querySelector('h3')!;
  card.dataset.crowned = '';
  crest(title, won ? 'triumph' : 'requiem', title.textContent!, kings);
}

/** The real result and its controls are available even if the painting never arrives. */
export function quietResult(screen: HTMLElement, board: HTMLElement, card: HTMLElement, kind: 'resign' | 'draw', fresh: boolean, fast: boolean) {
  const title = card.querySelector('h3')!;
  card.dataset.crowned = kind;
  const art = crest(title, kind === 'draw' ? 'accord' : 'yielded', title.textContent!);
  if (!fresh || !screen.isConnected || reducedMotion() || document.hidden) return;

  const stop = new AbortController(), { signal } = stop;
  const finish = () => stop.abort();
  card.dataset.presenting = '';
  const deadline = window.setTimeout(finish, 480);
  signal.addEventListener('abort', () => { clearTimeout(deadline); delete card.dataset.presenting; }, { once: true });
  for (const event of ['click', 'keydown']) screen.addEventListener(event, finish, { capture: true, signal });
  for (const event of ['resize', 'pagehide']) window.addEventListener(event, finish, { signal });
  document.addEventListener('visibilitychange', finish, { signal });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', finish, { signal });

  void Promise.all([import('./quiet'), art.decode()]).then(([{ present }]) => {
    if (signal.aborted || !card.isConnected || reducedMotion() || document.hidden) return finish();
    clearTimeout(deadline);
    present(screen, board, card, title, kind, fast, finish, signal);
  }).catch(finish);
}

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

export function trophy(won: boolean, kings: Monarchs) {
  const prize = layer(null, 'prize');
  layer(prize, 'dawn'); layer(prize, 'rays');
  const plate = layer(prize, 'award');
  const jewel = layer(plate, 'medal');
  crest(jewel, won ? 'triumph' : 'requiem', won ? 'Victory' : 'Defeat', kings);
  layer(jewel, 'gleam');
  return { prize, plate, jewel };
}
