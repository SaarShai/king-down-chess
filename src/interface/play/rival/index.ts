import { onDrama, type DramaEvents } from '../drama';

let current: DramaEvents['matchStart'] | undefined;
onDrama('matchStart', async match => {
  current = match;
  if (match.over || match.mode !== 'bot') return;
  const table = document.querySelector<HTMLElement>('.play-game');
  if (!table) return;
  // A cold offline launch still has the normal opponent row. Never hold up the board for a portrait.
  const seat = await import('./seat').catch(() => null);
  if (current === match && table.isConnected) seat?.sit(table, match);
});
function leave() { current = undefined; }
onDrama('matchEnd', leave);
onDrama('matchLeft', leave);
// The final move can arrive before the portrait code on a cold connection.
onDrama('replyMove', move => { if (move.mate) leave(); });
onDrama('moveCommitted', move => { if (move.mate) leave(); });
