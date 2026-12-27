import { openGold } from './play/hall/gold';
import { earlyReturn, finishEarly } from '../early/return';
import { installErrorRecorder } from '../diagnostics/browser';
// The recorder starts before the interface module graph loads, so the platform is a dynamic import.
installErrorRecorder();
// The browser remembers 250 files of a page; a match shows more, and the offline worker asks for all of them (play/main.ts, keepShown).
performance.setResourceTimingBufferSize?.(1500);
// A failed load shows the static Try again of next.html (launch decision 12); a loaded page turns that off.
const boot = window as Window & { kdBooted?: boolean; kdLeaving?: boolean; kdBootFault?: () => void };
function showRecovery() {
  if (!boot.kdBooted || boot.kdLeaving || document.querySelector('.runtime-recovery')) return;
  const bar = document.createElement('aside'), message = document.createElement('p'), reload = document.createElement('button');
  bar.className = 'runtime-recovery';
  message.setAttribute('role', 'status');
  reload.type = 'button';
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => location.reload());
  bar.append(message, reload);
  const modal = document.querySelector('dialog:modal');
  (modal ?? document.body).append(bar);
  modal?.addEventListener('close', () => document.body.append(bar), { once: true });
  message.textContent = 'Something went wrong. Reload to go on.';
}
const BENIGN_ERROR = /^(?:Script error\.?|ResizeObserver loop.*|AbortError.*)$/i;
window.addEventListener('error', event => {
  if (!(event instanceof ErrorEvent)) return;
  const raw = (event.error instanceof Error ? event.error.message : event.message) || '';
  if (BENIGN_ERROR.test(raw.trim())) return;
  showRecovery();
});
window.addEventListener('unhandledrejection', event => {
  const raw = event.reason instanceof Error ? event.reason.message : typeof event.reason === 'string' ? event.reason : '';
  if (raw && BENIGN_ERROR.test(raw.trim())) return;
  showRecovery();
});
try {
  // An early signup also finishes in a browser that is too old for the game.
  if (earlyReturn(location.href, { getItem: key => sessionStorage.getItem(key) })) {
    await finishEarly();
    boot.kdBooted = true;
  // public/browser-support.js sets this flag before the page loads its modules.
  } else if ((window as Window & { kingdownSupported?: boolean }).kingdownSupported !== false) {
    // The painting first, then the page files (next.html; a test page sets no wait).
    await (window as Window & { kdArt?: Promise<void> }).kdArt;
    const light = openGold();
    try {
      const { startPlatform } = await import('./platform');
      light?.progress();
      await startPlatform();
      light?.ready();
    } catch (error) { light?.stop(); throw error; }
    boot.kdBooted = true;
  }
} catch { boot.kdBootFault?.(); }
export {};
