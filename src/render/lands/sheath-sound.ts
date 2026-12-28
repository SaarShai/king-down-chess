import { onDrama } from '../../interface/play/drama';
import { getSharedAudioContext, hasSharedAudioContext, traceAudio } from '../audio-context';
import { isSoundEnabled, onSoundChange, soundOutput } from '../sfx';
import { slowLink } from '../slow-link';

const file = '/audio/board/sheath-b.wav';
const audible = () => isSoundEnabled() && !document.hidden && hasSharedAudioContext();
let buffer: AudioBuffer | undefined, loading = false;
let playing: AudioBufferSourceNode | undefined;
let retry = 0;

/** Decode before the press. A late load serves the next turn only. */
export async function warm(): Promise<void> {
  if (buffer || loading || performance.now() < retry || !audible() || slowLink()) return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  loading = true;
  const request = new AbortController(), timer = setTimeout(() => request.abort(), 12000);
  try {
    const response = await fetch(file, { signal: request.signal, priority: 'low' });
    if (response.ok) buffer = await ctx.decodeAudioData(await response.arrayBuffer());
  } catch { /* A silent turn still passes. */ }
  finally {
    clearTimeout(timer);
    if (!buffer) retry = performance.now() + 10000;
    loading = false;
  }
}

export function stop(): void {
  playing?.stop();
  playing = undefined;
}
// A fast reply can return control before the next canvas paint.
onDrama('handOver', ({ yours }) => { if (yours) stop(); });
onSoundChange(on => { if (!on) stop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

/** The recording includes 50 ms of air. Seek past any time spent painting. */
export function play(elapsed: number): void {
  if (!buffer || elapsed >= 100 || !audible()) return;
  const ctx = getSharedAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  stop();
  try {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(soundOutput(ctx));
    source.onended = () => {
      if (playing === source) playing = undefined;
      source.disconnect();
    };
    source.start(ctx.currentTime, elapsed / 1000);
    playing = source;
    traceAudio('board', 'sheath', file, 1, 1);
  } catch { /* A closing audio device cannot interrupt the drawing. */ }
}
