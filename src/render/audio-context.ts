/** One audio context for the page. No imports: Home loads this with the paper skin, before the board code. */
let shared: AudioContext | null = null;
const primed = new WeakSet<AudioContext>();
let ambient = false;
/** A context made before the first press (prepareSharedAudioContext). It becomes the shared one at the first use. */
let spare: AudioContext | null = null;
/** The play page shares the device's silent state and lets other apps keep their music. */
export function useAmbientAudio() { ambient = true; }

/** The page's audio context. It makes one when the page has Web Audio, and a new one only after a close. */
export function getSharedAudioContext(): AudioContext | null {
  if (shared && shared.state !== 'closed') return shared;
  if (spare && spare.state !== 'closed') { shared = spare; spare = null; return shared; }
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try { shared = new Ctor({ latencyHint: 'interactive' }); } catch {
    try { shared = new Ctor(); } catch { shared = null; }
  }
  return shared;
}

/** Chromium opens the audio device with the first context: about 0.1 s on the main thread, inside the first press
 *  before its answer can paint. Make it in idle time instead, suspended. Until a press takes it, it is not shared:
 *  hasSharedAudioContext() stays false, so no sound code treats the page as unlocked. */
export function prepareSharedAudioContext(): void {
  if (shared || spare) return;
  const g = globalThis as { AudioContext?: typeof AudioContext };
  if (typeof g.AudioContext !== 'function') return;
  try { spare = new g.AudioContext({ latencyHint: 'interactive' }); } catch { spare = null; }
}

/** Get the context and resume it. Call it in a user gesture. */
export function unlockSharedAudioContext(): AudioContext | null {
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { audioSession?: { type: string } }) : undefined;
    const category = ambient ? 'ambient' : 'playback';
    if (nav?.audioSession && nav.audioSession.type !== category) nav.audioSession.type = category;
  } catch { /* audioSession is iOS 17+ Safari only */ }
  const c = getSharedAudioContext();
  if (c && (c.state as string) !== 'running' && c.state !== undefined && typeof c.resume === 'function') {
    try { void Promise.resolve(c.resume()).catch(() => {}); } catch { /* the page keeps the lock */ }
  }
  if (c && !primed.has(c)) {
    primed.add(c);
    try {
      if (typeof c.createBuffer === 'function' && typeof c.createBufferSource === 'function' && c.destination) {
        const buf = c.createBuffer(1, 1, c.sampleRate || 22050);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        src.start(0);
      }
    } catch { /* older WebKit prime is best-effort */ }
  }
  return c;
}

export const hasSharedAudioContext = (): boolean => !!shared && shared.state !== 'closed';

/** Forget the context, for test isolation only. */
export function resetSharedAudioContextForTest(): void { shared = null; spare = null; ambient = false; }

/** The dev capture harness sets `globalThis.__kdAudioLog` to an array; each cue then adds one entry. */
export function traceAudio(kind: string, cue: string, file: string | undefined, pitch: number, volume: number): void {
  const log = (globalThis as { __kdAudioLog?: unknown }).__kdAudioLog;
  if (Array.isArray(log)) log.push({ tMs: performance.now(), kind, cue, file, pitch, volume });
}
