import { button } from '../ui/kit.js';

/** Keep Back usable during a slow first visit. A failed import can stay in the browser's module map. */
export function pageWait(title: string, leave: () => void) {
  let dialog: HTMLDialogElement | undefined;
  const delay = setTimeout(() => show(false), 300);
  function show(failed: boolean) {
    clearTimeout(delay);
    const sheet = dialog ??= document.createElement('dialog');
    sheet.className = 'kd-dialog kd-confirm page-wait';
    const heading = document.createElement('h2'), status = document.createElement('p');
    heading.id = 'page-wait-title';
    heading.textContent = title;
    status.id = 'page-wait-status';
    status.setAttribute('role', 'status');
    sheet.setAttribute('aria-labelledby', heading.id);
    sheet.setAttribute('aria-describedby', status.id);
    status.textContent = !failed ? 'Opening…' : navigator.onLine === false
      ? 'Connect to the internet to open this for the first time. You can still play the Bot offline.'
      : 'This page did not load. Check your connection and try again.';
    const back = button('Home', { kind: 'quiet', onPress: leave });
    sheet.replaceChildren(heading, status);
    if (failed) sheet.append(button('Try again', { kind: 'main', onPress: () => location.reload() }));
    sheet.append(back);
    if (!sheet.open) {
      sheet.addEventListener('cancel', event => { event.preventDefault(); leave(); });
      document.body.append(sheet);
      sheet.showModal();
    }
    back.focus({ preventScroll: true });
  }
  return {
    failed: () => show(true),
    close() { clearTimeout(delay); dialog?.close(); dialog?.remove(); dialog = undefined; },
  };
}
