import { onDrama, type DramaEvents } from '../drama';

let current: DramaEvents['matchStart'] | undefined;
let cards: ReturnType<typeof import('./deal').hand> | undefined;
onDrama('matchStart', async match => {
  cards?.leave(); cards = undefined;
  current = match;
  if (match.over || match.mode !== 'bot') return;
  const table = document.querySelector<HTMLElement>('.play-game');
  if (!table) return;
  // A cold offline launch still has the normal opponent row. Never hold up the board for a portrait.
  const seat = await import('./seat').catch(() => null);
  if (!seat || current !== match || !table.isConnected) return;
  const rival = seat.sit(table, match);
  if (!table.querySelector('.play-rival-cards')) return;
  const deck = await import('./deal').catch(() => null);
  if (current === match && table.isConnected) cards = deck?.hand(table, rival.point, rival.palm);
});
onDrama('cardPlayed', event => { if (!event.yours && !event.staged) cards?.show(event); });
export const rivalCard = () => cards?.take();
function leave() { current = undefined; cards?.leave(); cards = undefined; }
onDrama('matchEnd', leave);
onDrama('matchLeft', leave);
// The final move can arrive before the portrait code on a cold connection.
onDrama('replyMove', move => { if (move.mate) leave(); });
onDrama('moveCommitted', move => { if (move.mate) leave(); });
