import { A, G, L, M, O, S } from '../../../rules/engine';
import { sealsEarned } from '../seals';
import { pieces } from '../texts';
import { door } from '../../motion/door';
import { pixel } from '../../motion/play';

// Prefer a piece that can use its special move through the opening rank of pawns.
const introductions = [
  [O, 'Push a pawn and follow it.'],
  [M, 'Step, capture or swap one square.'],
  [L, 'Move through your own pieces.'],
  [A, 'Shoot without moving.'],
  [S, 'Capture up to 3 times in one turn.'],
  [G, 'Only a king can capture it.'],
] as const;

export function meetPiece(army: readonly number[]) {
  const match = introductions.find(([type]) => army.includes(type));
  return match && { type: match[0], name: pieces[match[0]].name, rule: match[1] };
}

/** Pick a gap next to the whole row, even if the portraits wrap on a short phone. */
export function ruleTop(height: number, goal: number, first: number, last: number, buttons: number) {
  const above = first - goal - height, below = buttons - last - height;
  if (above >= 12) return first - height - Math.min(20, (above + 6) / 2);
  if (below >= 10) return last + Math.min(16, below / 2);
  return undefined;
}

let introduced = false;
function introduce(game: HTMLElement, duration: number) {
  if (introduced || sealsEarned()) return;
  const keys = [...game.querySelectorAll<HTMLButtonElement>('.piece-finder:not([inert]) button[data-piece]')];
  const piece = meetPiece(keys.map(key => Number(key.dataset.piece)));
  const key = piece && keys.find(key => Number(key.dataset.piece) === piece.type);
  const goal = game.querySelector('.play-goal');
  const army = key?.closest<HTMLElement>('.play-own');
  if (!piece || !key || !goal || !army || !key.offsetWidth) return;
  const label = document.createElement('div'), name = document.createElement('strong');
  label.className = 'gate-rule';
  label.id = 'gate-rule';
  name.textContent = piece.name;
  label.append(name, ' · ' + piece.rule);
  army.append(label);
  // Keep the rule within the player's strip, above the portrait when there's room.
  const top = goal.getBoundingClientRect().bottom;
  const bottom = game.querySelector('.play-turn-buttons')?.getBoundingClientRect().top ?? 0;
  const portrait = key.getBoundingClientRect();
  const parent = army.getBoundingClientRect();
  const line = label.getBoundingClientRect();
  const x = portrait.left + portrait.width / 2 - parent.left;
  label.style.left = Math.min(parent.width - line.width / 2, Math.max(line.width / 2, x)) + 'px';
  const rows = keys.map(item => item.getBoundingClientRect());
  const y = ruleTop(line.height, top, Math.min(...rows.map(r => r.top)), Math.max(...rows.map(r => r.bottom)), bottom);
  if (line.width > parent.width || y === undefined) label.hidden = true;
  else label.style.top = y - parent.top + 'px';
  key.setAttribute('aria-describedby', label.id);
  key.setAttribute('data-welcome', '');
  introduced = true;
  let rise: Animation | undefined;
  if (duration) {
    const timing = { duration: duration * .85, delay: duration * .65, fill: 'backwards' as const };
    rise = key.querySelector('img')?.animate([{ transform: 'translateY(-9%) scale(1.12)' }, { transform: 'none' }], timing);
    label.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  }
  return () => {
    rise?.cancel();
    label.remove();
    key.removeAttribute('aria-describedby');
    key.removeAttribute('data-welcome');
  };
}

/** Let the sunset travel to the top of the board. The live grid never moves or waits. */
export function openGate(home: HTMLElement, game: HTMLElement, duration: number) {
  window.scrollTo(0, 0);
  const scene = home.querySelector<HTMLElement>('.title-valley');
  const board = game.querySelector('.play-board');
  if (document.hidden || home.hasAttribute('data-skip-gate')) { home.remove(); return; }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) duration = 0;
  const dismiss = introduce(game, duration);
  const events = new AbortController(), options = { capture: true, signal: events.signal };
  function clear() {
    events.abort();
    clearTimeout(timer);
    home.remove();
    dismiss?.();
  }
  const timer = window.setTimeout(clear, 5600);
  window.addEventListener('pointerdown', clear, options);
  window.addEventListener('keydown', clear, options);
  game.addEventListener('click', clear, options);
  window.addEventListener('resize', clear, options);
  document.addEventListener('visibilitychange', clear, options);
  const reveal = () => { home.remove(); if (!dismiss) clear(); };
  if (duration && pixel()) { home.inert = true; home.setAttribute('aria-hidden', 'true'); void door(home, home.querySelector('.play-gold'), true).then(reveal); return; }
  if (!duration || !scene || !board) { reveal(); return; }
  home.inert = true;
  home.setAttribute('aria-hidden', 'true');
  home.setAttribute('data-parting', '');
  const from = scene.getBoundingClientRect(), to = board.getBoundingClientRect();
  const x = to.left + to.width * .72 - (from.left + from.width / 2);
  const y = to.top - (from.top + from.height * .625);
  scene.style.transformOrigin = '50% 62.5%';
  scene.animate([{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(2.1)` }],
    { duration, easing: 'cubic-bezier(.5,.08,.26,1)', fill: 'forwards' });
  const fade = home.animate([{ opacity: 1 }, { opacity: .96, offset: .17 }, { opacity: 0 }],
    { duration, easing: 'ease-in-out', fill: 'forwards' });
  void fade.finished.then(reveal, reveal);
}
