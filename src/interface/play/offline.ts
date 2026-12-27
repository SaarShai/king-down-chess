// The connection is lost in a match (owner, 26 December): "the ui and board should be slightly darkened, like when a popup is
// presented and the background is darkened." The scroll that says "You are offline." stays bright. The board stays in use.
import './offline.css';

/** Call with each update of the match: it adds or removes the shade. */
export function offlineShade(screen: HTMLElement, offline: boolean) {
  if (offline === screen.hasAttribute('data-offline')) return;
  screen.toggleAttribute('data-offline', offline);
  if (!offline) { screen.querySelector(':scope > .offline-shade')?.remove(); return; }
  const next = document.createElement('div'); next.className = 'offline-shade'; screen.append(next);
}
