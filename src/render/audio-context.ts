/** One audio context for the page. No imports: Home loads this with the paper skin, before the board code. */
let shared: AudioContext | null = null;

/** The page's audio context. It makes one when the page has Web Audio, and a new one only after a close. */
export function getSharedAudioContext(): AudioContext | null {
  if (shared && shared.state !== 'closed') return shared;
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try { shared = new Ctor({ latencyHint: 'interactive' }); } catch {
    try { shared = new Ctor(); } catch { shared = null; }
  }
  return shared;
}

/** Get the context and resume it. Call it in a user gesture. */
export function unlockSharedAudioContext(): AudioContext | null {
  const c = getSharedAudioContext();
  if (c && (c.state as string) !== 'running' && c.state !== undefined && typeof c.resume === 'function') {
    try { void Promise.resolve(c.resume()).catch(() => {}); } catch { /* the page keeps the lock */ }
  }
  return c;
}

export const hasSharedAudioContext = (): boolean => !!shared && shared.state !== 'closed';

/** Forget the context, for test isolation only. */
export function resetSharedAudioContextForTest(): void { shared = null; }

/** The dev capture harness sets `globalThis.__kdAudioLog` to an array; each cue then adds one entry. */
export function traceAudio(kind: string, cue: string, file: string | undefined, pitch: number, volume: number): void {
  const log = (globalThis as { __kdAudioLog?: unknown }).__kdAudioLog;
  if (Array.isArray(log)) log.push({ tMs: performance.now(), kind, cue, file, pitch, volume });
}
