import './ui/tokens.css';
import './ui/components.css';
import './platform.css';
import './play/hall/messages.css';
import { button } from './ui/kit.js';
import { whenAtRest } from './at-rest';
import { HOME_KEY, hallAsked, readyHall } from './play/hall/asked';
import { newVersionPictures } from './new-version';
import { AUTH_KEY, SIGN_IN_FLOW_KEY } from '../account/session';

import { RETURN_NOTICE, OLD_LINK_TITLE } from '../content/launch';
export { RETURN_NOTICE };
export const NOTICE_KEY = 'kingdown.solo-launch-seen';
// /early and the sign-in client can leave these records before the first visit to the game.
const openingKeys = new Set([
  HOME_KEY, 'kingdown.early-name', 'kingdown.early-probe', SIGN_IN_FLOW_KEY, 'kingdown.email-code',
  AUTH_KEY, `${AUTH_KEY}-user`, `${AUTH_KEY}-closed-sessions`, `${AUTH_KEY}-code-verifier`, `${AUTH_KEY}-flows-code-verifier`,
]);
/** Read the old keys without changing their data. A fresh player also gets the seen mark. The Home of this opening is written before this (next.html): it tells nothing of an earlier visit. */
export function returningPlayer(store: Pick<Storage, 'length' | 'key' | 'getItem'>): boolean {
  if (store.getItem(NOTICE_KEY) !== null) return false;
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith('kingdown.') || openingKeys.has(key)) continue;
    if (key.startsWith(`${AUTH_KEY}-flow-`) && key.endsWith('-code-verifier')) continue;
    return true;
  }
  return false;
}
export function launchRoute(url: URL): 'home' | 'old-link' | 'missing' {
  // The iOS app starts at capacitor://localhost, whose path is empty.
  if (!['', '/', '/next.html'].includes(url.pathname)) return 'missing';
  return ['army', 'fen', 'moves', 'design'].some(key => url.searchParams.has(key)) ? 'old-link' : 'home';
}
function message(root: HTMLElement, title: string, text: string, action: string, onAction: () => void, pictures?: HTMLElement) {
  const page = document.createElement('section'); page.className = 'platform-message';
  const heading = document.createElement('h1'); heading.textContent = title; heading.tabIndex = -1;
  const line = document.createElement('p'); line.textContent = text;
  page.append(heading, line, button(action, { kind: 'main', onPress: onAction }));
  // The pictures fill the page, and the words stand on their dark foot (new-version.css).
  root.replaceChildren(...pictures ? [pictures] : [], page); heading.focus();
}
export async function startPlatform() {
  const root = document.querySelector<HTMLElement>('#app')!;
  document.documentElement.toggleAttribute('data-hall-ui', hallAsked());
  const route = launchRoute(new URL(location.href));
  if (route !== 'home') {
    message(root, route === 'missing' ? 'Page not found' : OLD_LINK_TITLE,
      route === 'missing' ? 'This page does not exist. Start from Home.' : 'This link is from an older King Down. You can start a new match from Home.',
      'Back to home', () => location.assign('/'));
    return;
  }
  let returning = false;
  try { returning = returningPlayer(localStorage); } catch { /* A device can block storage. */ }
  if (returning) await new Promise<void>(done => message(root, 'Welcome back', RETURN_NOTICE, 'Continue', done, newVersionPictures()));
  try { localStorage.setItem(NOTICE_KEY, '1'); } catch { /* The game still opens without storage. */ }
  root.replaceChildren();
  // After this, main.ts shows its own fault lines (a failed board or account chunk); the static boot fault is for a failed first load only.
  await readyHall();
  await import('./play/main');
  (globalThis as unknown as { kdBooted?: boolean }).kdBooted = true;
  if (!root.hasChildNodes()) await new Promise<void>(done => {
    const observer = new MutationObserver(() => { if (root.hasChildNodes()) { observer.disconnect(); done(); } });
    observer.observe(root, { childList: true });
  });
  dispatchEvent(new Event('kingdown-interface-ready'));
  if ('serviceWorker' in navigator) {
    const register = () => { navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {}); };
    // The first offline install waits for the first board: it shares the line with it. With a worker already in
    // charge there is nothing to install, so register at once, as before.
    if (navigator.serviceWorker.controller) register(); else whenAtRest(register);
  }
}
