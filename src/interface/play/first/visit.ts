import { sealsEarned, SEAL_COUNT } from '../seals';

// Play opens the first exercise that is not solved until the player presses Skip. Older versions set this mark on the first Play.
const played = 'kingdown.first-play';
// A browser that blocks storage keeps the mark for this visit only.
let playedNow = false;

/** The browser refuses its storage: it holds no save and no earlier visit. */
export function storageBlocked() {
  try { localStorage.getItem(played); return false; } catch { return true; }
}

export function openingAtPlay() {
  if (playedNow) return;
  try { if (localStorage.getItem(played) !== null) return; } catch { /* The visit remembers. */ }
  const next = sealsEarned();
  return next < SEAL_COUNT ? next : undefined;
}

export function rememberPlay() {
  try { localStorage.setItem(played, '1'); } catch { playedNow = true; }
}
