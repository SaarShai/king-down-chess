import type { Level } from '../../play/saved';
import { figureOf, playerArt } from '../../../account/profile';

export const computerPortrait = (level: Level, size = 96) => `/interface/computer-king-${{ casual: 1, clever: 2, club: 3 }[level]}-${size}.webp`;
/** A player's face: a figure of the game, never a photo of a sign-in account (owner, 26 December 2026). */
export function profilePortrait(name: string, icon: string | null = null): HTMLElement {
  const box = document.createElement('span'), image = document.createElement('img'), figure = figureOf(icon, name);
  box.className = 'profile-portrait'; box.setAttribute('aria-hidden', 'true'); box.dataset.figure = figure;
  image.className = 'player-face'; image.src = playerArt(figure); image.alt = ''; image.decoding = 'async'; image.draggable = false; box.append(image);
  return box;
}
