import { onDrama, type DramaEvents } from '../drama';

let current: DramaEvents['matchStart'] | undefined;
let cards: ReturnType<typeof import('./deal').hand> | undefined;
let opening: AbortController | undefined;
function skip() { opening?.abort(); opening = undefined; }

/** Listen before the import. A tap on the board must still select its square while the art loads. */
function introduce(table: HTMLElement, match: DramaEvents['matchStart']) {
  const style = document.documentElement.dataset;
  if (!table.hasAttribute('data-quick') || table.hasAttribute('data-arrival') || match.resumed || match.arranging || match.turn !== match.you
    || document.hidden || style.motion === 'reduce' || style.boardStyle === 'pixel' || table.hasAttribute('data-symbols')) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const cover = document.querySelector<HTMLElement>('.play-home[data-table=cover]');
  if (motion.matches || cover?.hasAttribute('data-skip-gate')) return;
  const controller = opening = new AbortController();
  const close = () => controller.abort();
  const options = { capture: true, signal: controller.signal };
  for (const event of ['pointerdown', 'keydown', 'resize', 'pagehide']) window.addEventListener(event, close, options);
  table.addEventListener('click', close, options);
  document.addEventListener('visibilitychange', close, options);
  motion.addEventListener('change', close, options);
  // The renderer may still be warming up under Home. Count the opening from the first playable frame.
  let deadline = setTimeout(close, 4000);
  controller.signal.addEventListener('abort', () => {
    clearTimeout(deadline);
    if (opening === controller) opening = undefined;
  }, { once: true });
  const playable = new Promise<number>(resolve => {
    const host = table.querySelector<HTMLElement>('.play-board-host');
    const observer = new MutationObserver(reveal);
    controller.signal.addEventListener('abort', () => { observer.disconnect(); resolve(0); }, { once: true });
    if (cover) observer.observe(cover, { attributeFilter: ['data-parting', 'data-skip-gate'] });
    if (host) observer.observe(host, { attributeFilter: ['style'] });
    observer.observe(table, { attributeFilter: ['style', 'data-fault'] });
    reveal();
    function reveal() {
      if (!host || !table.isConnected || table.dataset.fault || cover?.hasAttribute('data-skip-gate')) return close();
      if (table.style.visibility === 'hidden' || host.style.visibility === 'hidden'
        || (cover?.isConnected && !cover.hasAttribute('data-parting'))) return;
      observer.disconnect();
      clearTimeout(deadline);
      deadline = setTimeout(close, style.motion === 'fast' ? 180 : 360);
      resolve(performance.now());
    }
  });
  void import('./opening').then(async ({ challenge }) => {
    if (!controller.signal.aborted) await challenge(table, match, controller, playable);
    clearTimeout(deadline);
  }).catch(close);
}
onDrama('matchStart', async match => {
  skip();
  cards?.leave(); cards = undefined;
  current = match;
  // A finished game that opens again: Pixel seats its still king here. The other styles get theirs from the result (crown/court.ts).
  // A friend's king sits there too: the king of his side of the board.
  if (!['bot', 'puzzle', 'online'].includes(match.mode) || match.over && document.documentElement.dataset.boardStyle !== 'pixel') return;
  const table = document.querySelector<HTMLElement>('.play-game');
  if (!table) return;
  if (!match.over && match.mode === 'bot') introduce(table, match);
  // A cold offline launch still has the normal opponent row. Never hold up the board for a portrait.
  const seat = await import('./seat').catch(() => null);
  if (!seat || current !== match || !table.isConnected) return;
  const rival = seat.sit(table, match);
  if (match.over) return void rival.seated.then(() => rival.leave(true));
  if (!table.querySelector('.play-rival-cards')) return;
  const deck = await import('./deal').catch(() => null);
  if (current === match && table.isConnected) cards = deck?.hand(table, rival.point, rival.palm);
});
onDrama('cardPlayed', event => { if (!event.yours && !event.staged) cards?.show(event); });
export const rivalCard = () => cards?.take();
function leave() { skip(); current = undefined; cards?.leave(); cards = undefined; }
onDrama('moveStaged', skip);
onDrama('matchEnd', leave);
onDrama('matchLeft', leave);
// The final move can arrive before the portrait code on a cold connection.
onDrama('replyMove', move => { if (move.mate) leave(); });
onDrama('moveCommitted', move => { if (move.mate) leave(); });
