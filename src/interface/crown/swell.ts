import { getSharedAudioContext, hasSharedAudioContext } from '../../render/audio-context';
import { echoes } from './beats';

/** Build the echoes while the camera travels. Never unlock audio or play a silent cue. */
export async function prepareSwell(won: boolean, signal: AbortSignal) {
  if (!hasSharedAudioContext()) return;
  const [{ prepareHall, prepareEcho }, { isSoundEnabled }] = await Promise.all([
    import('../../render/sfx-endings'), import('../../render/sfx'),
  ]);
  if (!isSoundEnabled() || signal.aborted) return;
  const c = getSharedAudioContext();
  if (!c) return;
  const rooms = [prepareHall(c, 2.4, echoes.impact)];
  if (won) rooms.push(prepareHall(c, 3.2, echoes.victory));
  let frame: number;
  const advance = () => {
    if (signal.aborted || !isSoundEnabled() || document.hidden) return;
    const end = performance.now() + 1.5;
    do {
      const next = rooms[0].next();
      if (next.done) {
        rooms.shift();
        if (next.value) {
          try { prepareEcho(c, next.value); } catch { /* The voice can still play dry. */ }
        }
        if (!rooms.length) return;
        break;
      }
    } while (performance.now() < end);
    frame = requestAnimationFrame(advance);
  };
  frame = requestAnimationFrame(advance);
  signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
}
