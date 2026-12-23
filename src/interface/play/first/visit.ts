import { sealsEarned, SEAL_COUNT } from '../seals';

// Visiting Home dismisses the old launch notice. Only a successful Play spends this opening.
const played = 'kingdown.first-play';

export function openingAtPlay() {
  try { if (localStorage.getItem(played) !== null) return; } catch { return; }
  const next = sealsEarned();
  return next < SEAL_COUNT ? next : undefined;
}

export function rememberPlay() {
  try { localStorage.setItem(played, '1'); } catch { /* The board still opens. */ }
}
