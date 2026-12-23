/** The worker keeps a file only when it answers the request. On the first visit the worker comes after the first
 *  board, so the files of that board (scenery, voices, pictures) never enter its cache (handover review, N1).
 *  When a worker takes charge, ask once more for the files that this page already loaded, from the browser's own
 *  cache only (`only-if-cached`): a miss costs no request to the host, so nothing downloads twice on a slow line.
 *  The worker keeps the allowed ones and passes the others by. Never an /api address: only these folders.
 *  A second pass catches the files that were still loading at the switch; a kept file is a hit in the worker. */
const KEPT = /^\/(?:assets|audio|ui|moments|character-runtime)\//;
/** A file still on its way at the switch gets its entry later: one more pass after this pause. */
const AGAIN_MS = 10_000;
/** The default buffer holds 250 entries; the first board alone loads more. */
const ENTRIES = 1000;

/** The same-origin files of these folders, once each, with no query. */
export function loadedFiles(names: readonly string[], origin: string): string[] {
  const files = new Set<string>();
  for (const name of names) {
    let url: URL;
    try { url = new URL(name); } catch { continue; }
    if (url.origin === origin && !url.search && KEPT.test(url.pathname)) files.add(url.origin + url.pathname);
  }
  return [...files];
}

/** Ask for each file from the browser cache, three at a time, so that the page's own requests keep the line. */
export async function keepLoaded(files: readonly string[], get: (url: string) => Promise<unknown> = url =>
  fetch(url, { cache: 'only-if-cached', mode: 'same-origin', credentials: 'same-origin' })): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, async () => {
    while (next < files.length) await get(files[next++]).catch(() => {});
  }));
}

/** Call first, before the page loads the first board, so that the browser keeps an entry for each of its files. */
export function listLoadedFiles(): void {
  try { performance.setResourceTimingBufferSize?.(ENTRIES); } catch { /* Then the warm-up is partial. */ }
}

/** Call before the worker registers. The first change of controller in this page starts the warm-up, but only in a page
 *  that began with no worker: the worker is then of this page's build. A page that stays open through an update holds the
 *  old build's files, and `only-if-cached` would hand a same-named file of the old build to the new worker. */
export function keepLoadedOnControl(worker: Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'>): void {
  if (worker.controller) return;
  const pass = () => keepLoaded(loadedFiles(performance.getEntriesByType('resource').map(entry => entry.name), location.origin));
  worker.addEventListener('controllerchange', () => { void pass().then(() => setTimeout(pass, AGAIN_MS)); }, { once: true });
}
