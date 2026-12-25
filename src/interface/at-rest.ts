/** Run once when the first board rests: an exercise, a link's scene or a match is up, and no file has finished for
 *  `quiet` ms or the board has stood for `most` ms (the sounds keep coming on a slow line). A player who opens no
 *  board gets the call too, after `idle` ms of this visit and at the latest `most` ms later, so the offline install
 *  still comes: a signed-in Home asks for its games every 3 s and is never calm. */
export function whenAtRest(run: () => void, { quiet = 3000, most = 8000, idle = 30_000 } = {}) {
  const start = performance.now();
  let moved = start, stood: number | undefined;
  let files: PerformanceObserver | undefined;
  try { files = new PerformanceObserver(() => { moved = performance.now(); }); files.observe({ entryTypes: ['resource'] }); } catch { /* Then time alone decides. */ }
  const timer = setInterval(() => {
    const now = performance.now(), grid = document.querySelector<HTMLElement>('.play-grid');
    if (document.body.dataset.page === 'game' && grid && !grid.inert) stood ??= now;
    const calm = now - moved >= quiet;
    if (stood === undefined ? now - start < idle || !calm && now - start < idle + most : !calm && now - stood < most) return;
    clearInterval(timer); files?.disconnect(); run();
  }, 500);
}
