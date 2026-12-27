import { button, setButtonState } from '../ui/kit.js';

/**
 * Load the page again after a file failed. WebKit keeps each failed file in its memory, also over a reload, and one
 * reload frees only some of them: the Daily needed four. A plain fetch first puts a good copy of each file that did not
 * load there. False: the page stays, because the line is dead or the player has gone on (`here`).
 */
export async function freshPage(here: () => boolean, most = 8000): Promise<boolean> {
  if (navigator.onLine === false) return false;
  const loaded = new Set((performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(file => file.decodedBodySize > 0).map(file => file.name));
  const files = [...document.querySelectorAll<HTMLLinkElement>('link[href*="/assets/"]')].filter(link => !loaded.has(link.href))
    .map(link => fetch(link.href).then(file => file.arrayBuffer()).then(() => true, () => false));
  const answers = await Promise.race([Promise.all(files), new Promise<boolean[]>(done => setTimeout(done, most, [false]))]);
  if (answers.length && !answers.includes(true) || !here()) return false;
  location.reload();
  return true;
}

const failed = new Set<string>();
export const pageFailed = (name: string) => void failed.add(name);
/**
 * Load the code of the Daily, Learn or the Guide. After a failure this page cannot open that code well: Safari keeps the
 * failure, and the bundler asks for a stylesheet only once, so the next try would show a page with no styles. That try
 * loads the page again. Pages share stylesheets, so a failure of one page counts for the others too; but with no line
 * they still open from the offline copy.
 */
export async function loadPage<T>(name: string, load: () => Promise<T>, here: () => boolean): Promise<T> {
  if (failed.size) {
    if (await freshPage(here)) return new Promise(() => {});
    if (failed.has(name)) throw new Error('The page did not load');
  }
  try { return await load(); } catch (error) { pageFailed(name); throw error; }
}

/** Keep Back usable during a slow first visit. A failed import can stay in the browser's module map. */
export function pageWait(title: string, leave: () => void) {
  let dialog: HTMLDialogElement | undefined;
  const delay = setTimeout(() => show(false), 300);
  const problem = () => navigator.onLine === false
    ? 'Connect to open this page for the first time. You can play the Bot offline.'
    : 'This page did not load. Check your connection and try again.';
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
    status.textContent = failed ? problem() : 'Opening…';
    const back = button('Home', { kind: 'quiet', onPress: leave });
    sheet.replaceChildren(heading, status);
    if (failed) {
      const again = button('Try again', { kind: 'main', onPress: async () => {
        setButtonState(again, { busy: true });
        status.textContent = 'Opening…';
        if (!await freshPage(() => sheet.isConnected) && sheet.isConnected) {
          setButtonState(again, { busy: false });
          status.textContent = problem();
        }
      } });
      sheet.append(again);
    }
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
