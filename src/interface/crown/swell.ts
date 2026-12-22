import { getSharedAudioContext, hasSharedAudioContext } from '../../render/audio-context';

/** Build the echoes while the camera travels. Never unlock audio or play a silent cue. */
export async function prepareSwell(won: boolean, signal: AbortSignal) {
  if (!hasSharedAudioContext()) return;
  const [{ prepareHall }, { isSoundEnabled }] = await Promise.all([
    import('../../render/sfx-endings'), import('../../render/sfx'),
  ]);
  if (!isSoundEnabled() || signal.aborted) return;
  const c = getSharedAudioContext();
  if (!c) return;
  const rooms = [prepareHall(c, 2.4)];
  if (won) rooms.push(prepareHall(c, 3.2));
  let frame: number;
  const advance = () => {
    if (signal.aborted || !isSoundEnabled() || document.hidden) return;
    const end = performance.now() + 1.5;
    do {
      if (rooms[0].next().done) rooms.shift();
      if (!rooms.length) return;
    } while (performance.now() < end);
    frame = requestAnimationFrame(advance);
  };
  frame = requestAnimationFrame(advance);
  signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
}
