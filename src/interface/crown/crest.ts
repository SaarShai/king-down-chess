import { tween, reducedMotion } from '../play/fx';
import type { KingName } from '../../rules/engine';
import { keyPose } from './pose';
import { layer } from './camera';

export interface Monarchs { king: KingName; dark: boolean; winner: string }

/** Set the actual players to either side of the laurel, behind the broken crown. */
function figures(host: HTMLElement, { king, dark, winner }: Monarchs) {
  const victor = new Image();
  victor.alt = ''; victor.className = 'crown-victor';
  victor.src = `/ui/pieces/${winner}.webp`;
  const other = document.createElement('canvas');
  other.className = 'crown-fallen';
  other.setAttribute('aria-hidden', 'true');
  host.prepend(victor, other);
  const sheet = new Image();
  sheet.src = `/ui/crown/bow-${king.toLowerCase()}-${dark ? 'b' : 'w'}.webp`;
  void sheet.decode().then(() => {
    if (!host.isConnected) return;
    const { split } = keyPose(king, dark, true);
    const x = Math.round(split * sheet.width), top = Math.round(sheet.height * .26);
    other.width = other.height = 300;
    const ctx = other.getContext('2d');
    if (!ctx) return;
    const w = sheet.width - x, h = sheet.height - top;
    const scale = 300 / Math.max(w, h);
    ctx.drawImage(sheet, x, top, w, h, 0, 300 - h * scale, w * scale, h * scale);
  }).catch(() => {});
}

function crest(host: HTMLElement, won: boolean, word: string, kings: Monarchs) {
  host.classList.add('crown-crest');
  const art = new Image();
  art.alt = '';
  art.src = `/ui/crown/${won ? 'triumph' : 'requiem'}.webp`;
  art.onload = () => host.dataset.painted = '';
  art.onerror = () => art.remove();
  const title = document.createElement('span');
  title.textContent = word;
  host.replaceChildren(art, title);
  if (won) figures(host, kings);
}

export function crownResult(card: HTMLElement, won: boolean, kings: Monarchs) {
  const title = card.querySelector('h3')!;
  card.dataset.crowned = '';
  crest(title, won, title.textContent!, kings);
}

/** Keep the real values in the accessibility tree and count only whole numbers. */
function tally(card: HTMLElement) {
  if (reducedMotion()) return;
  for (const number of card.querySelectorAll<HTMLElement>('.play-result-numbers strong')) {
    const total = Number(number.textContent);
    if (!Number.isInteger(total) || total < 2) continue;
    const digits = document.createElement('span');
    digits.setAttribute('aria-hidden', 'true');
    const value = document.createElement('span');
    value.className = 'crown-total'; value.textContent = String(total);
    number.replaceChildren(value, digits);
    tween(580, t => { digits.textContent = String(Math.floor(total * t)); }, { done: () => { number.textContent = String(total); } });
  }
}

/** Bring the same enamel plate from the centre of the screen into the result. */
export function settle(root: HTMLElement, card: HTMLElement, plate: HTMLElement, ms: number, done: () => void) {
  const title = card.querySelector<HTMLElement>('.crown-crest');
  if (!title?.offsetWidth || !plate.offsetWidth) { done(); return; }
  const a = plate.getBoundingClientRect(), b = title.getBoundingClientRect();
  const x = b.left + b.width / 2 - a.left - a.width / 2;
  const y = b.top + b.height / 2 - a.top - a.height / 2;
  const move = `translate(${x}px,${y}px) scale(${b.width / a.width})`;
  root.dataset.settling = '';
  plate.animate([{ transform: 'none' }, { transform: move }], { duration: ms, fill: 'forwards', easing: 'cubic-bezier(.52,0,.22,1)' });
  for (const veil of root.querySelectorAll('.crown-dawn, .crown-rays')) {
    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: 'forwards' });
  }
  plate.parentElement!.animate([{ backgroundColor: '#010b16af' }, { backgroundColor: 'transparent' }], { duration: ms, fill: 'forwards' });
  tally(card);
  return window.setTimeout(done, ms);
}

export function trophy(root: HTMLElement, won: boolean, kings: Monarchs) {
  const prize = layer(root, 'prize');
  layer(prize, 'dawn'); layer(prize, 'rays');
  const plate = layer(prize, 'award');
  const jewel = layer(plate, 'medal');
  crest(jewel, won, won ? 'Victory' : 'Defeat', kings);
  layer(jewel, 'gleam');
  return { prize, plate, jewel };
}
