/** Each crop keeps the light and dark squares of the full board. a1 is dark. */
export function stoneTile(tile: HTMLElement, square: number) {
  const file = square % 8, rank = square >> 3;
  tile.classList.add('stone-tile');
  tile.dataset.dark = String((file + rank) % 2 === 0);
  tile.style.backgroundPosition = `${file * 100 / 7}% ${(7 - rank) * 100 / 7}%`;
}
