import { onDrama, type DramaEvents } from '../drama';

let current: DramaEvents['matchStart'] | undefined;
let opening: AbortController | undefined;
function skip() { opening?.abort(); opening = undefined; }
onDrama('matchStart', async match => {
  skip();
  current = match;
  if (match.over || match.mode !== 'bot') return;
  const table = document.querySelector<HTMLElement>('.play-game');
  if (!table) return;
  const style = document.documentElement.dataset;
  const cover = document.querySelector<HTMLElement>('.play-home[data-table=cover]');
  if (cover && !match.resumed && !match.arranging && match.turn === match.you && style.motion !== 'reduce'
    && !table.hasAttribute('data-symbols') && style.boardStyle !== 'pixel') {
    const controller = opening = new AbortController();
    void import('./opening').then(({ challenge }) => challenge(table, cover, match, controller)).catch(() => controller.abort());
  }
  if (match.you !== 0 || match.kings[1] !== 'Shadow') return;
  // A cold offline launch still has the normal opponent row. Never hold up the board for a portrait.
  const seat = await import('./seat').catch(() => null);
  if (current === match && table.isConnected) seat?.sit(table, match);
});
function leave() { skip(); current = undefined; }
onDrama('moveStaged', skip);
onDrama('replyMove', skip);
onDrama('matchEnd', leave);
onDrama('matchLeft', leave);
