// Optional paper micro-foley for the papercraft board: soft card sounds from the kit's paper-sound.js (procedural
// seeded noise, no samples). It sits under King Down's own board sounds (boardSounds, snd), so it is quiet by default.
// - Silent and safe where there is no Web Audio (Node, SSR, a headless browser): every call is a no-op, never a throw.
// - The audio context opens only in a user gesture (pointerdown / keydown on `target`, or unlock() from the host's own
//   gesture handler). A cue before that is silent; a cue never makes a context.
// - enabled = false (Sound off, a quiet board) mutes it; reduced motion keeps the single taps (select, place, capture)
//   and drops the turn and state flutters.
import { PaperSound } from './lib/paper-sound.js';
import { traceAudio, unlockSharedAudioContext } from '../audio-context';
import { FEEL_PORT } from './feel-mix';

export interface PaperFoleyOptions {
  /** Sound on (default true). The host passes false for Sound off or a quiet board. */
  enabled?: boolean;
  /** Master gain, 0..1 (default 0.85). */
  gain?: number;
  /** Default: the prefers-reduced-motion media query. */
  reducedMotion?: boolean;
  /** Where a first gesture unlocks audio (default: window). null: the host calls unlock() itself. */
  target?: EventTarget | null;
  /** Make an own context (tests, offline tools). Default: the page's shared context, which dispose() keeps open. */
  createContext?: () => AudioContext;
}

export type PaperFoleyState = 'freeze' | 'ward' | 'firewall' | 'holy-light' | 'mercy' | 'clear' | string;

export interface PaperFoley {
  /** Soft cardstock lift: a piece is picked up. */
  select(): boolean;
  /** A card closing on the board: a piece lands on its square. */
  place(): boolean;
  /** A page turn: the board flips. */
  flip(): boolean;
  /** A card pops up on its hinge (the start-of-game pop-up): size 0..1, pan -1..1. None for reduced motion. */
  rise(size?: number, pan?: number): boolean;
  /** Cardstock crease and slide: a capture. */
  capture(): boolean;
  /** Quiet plates settling on the tile, or chips of a stone Rook. */
  clatter(stone: boolean): boolean;
  stopClatter(): void;
  /** A soft fold (a state comes on) or crinkle ('clear': it goes). */
  state(kind?: PaperFoleyState): boolean;
  /** Open (or resume) the audio context. Call it inside a user gesture. */
  unlock(): boolean;
  setEnabled(on: boolean): void;
  setReducedMotion(on: boolean): void;
  readonly enabled: boolean;
  readonly unlocked: boolean;
  dispose(): void;
}

export const PAPER_FOLEY_GAIN = FEEL_PORT.paperFoleyGain;
const GESTURES = ['pointerdown', 'touchend', 'click', 'keydown'] as const;

type AudioCtor = new (o?: AudioContextOptions) => AudioContext;
function audioCtor(): AudioCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  const C = w.AudioContext ?? w.webkitAudioContext;
  return typeof C === 'function' ? C : null;
}
function prefersReduced(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export function createPaperFoley(options: PaperFoleyOptions = {}): PaperFoley {
  let enabled = options.enabled ?? true, reduced = options.reducedMotion ?? prefersReduced(), disposed = false;
  const gain = Math.min(1, Math.max(0, options.gain ?? PAPER_FOLEY_GAIN));
  // A short spacing: one gesture can be a select and a place close together. The kit's 0.55 s suits a whole world.
  // The kit's footstep sits ~16 dB under a flap (inaudible at this gain), so every cue is a flap. No gesture keys:
  // each call is one gesture already, and a key would silence a second select within the kit's group window.
  const sfx = audioCtor() || options.createContext ? new PaperSound({ volume: gain, spacing: 0.12, spacingJitter: 0.03, maxVoices: 4, groupWindow: 0.15 }) : null;
  const target = options.target === undefined ? (typeof window !== 'undefined' ? window : null) : options.target;
  const onGesture = () => { foley.unlock(); };
  const canListen = !!sfx && !!target && typeof target.addEventListener === 'function';
  let listening = false;
  let watchedCtx: (AudioContext & Partial<EventTarget>) | null = null;
  const startListening = () => {
    if (!canListen || listening || disposed) return;
    listening = true;
    for (const g of GESTURES) target!.addEventListener(g, onGesture, { passive: true });
  };
  const stopListening = () => {
    if (!listening) return;
    listening = false;
    for (const g of GESTURES) target!.removeEventListener(g, onGesture);
  };
  const onStateChange = () => {
    if (disposed || !watchedCtx) return;
    if (watchedCtx.state === 'running') stopListening();
    else if (enabled) startListening();
  };
  startListening();

  // The first crease can otherwise spend an entire frame synthesizing its noise at contact.
  const prepared = new Map<number, AudioBuffer[]>();
  let plates: AudioBuffer | undefined, ringing: (() => void) | undefined;
  const stopClatter = () => {
    if (!ringing) return;
    try { ringing(); } catch { /* already ended */ }
    ringing = undefined;
  };
  let worker: Worker | undefined;
  const stopWorker = () => { worker?.terminate(); worker = undefined; };
  function prepare() {
    if (!enabled || !sfx || worker || prepared.size || typeof Worker === 'undefined' || typeof AudioBuffer === 'undefined') return;
    try {
      worker = new Worker(new URL('./vfx/strike-foley.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = event => { event.preventDefault(); stopWorker(); };
      worker.onmessage = ({ data }) => {
        if (!data || disposed) { stopWorker(); return; }
        try {
          const { size, pcm } = data, buffer = new AudioBuffer({ numberOfChannels: 1, length: pcm.length, sampleRate: 48000 });
          buffer.copyToChannel(pcm, 0);
          if (data.clatter) { plates = buffer; return; }
          const choices = prepared.get(size) ?? [];
          choices.push(buffer); prepared.set(size, choices);
        } catch { stopWorker(); }
      };
    } catch { stopWorker(); }   // The kit synthesizes on demand without workers.
  }
  prepare();

  const live = () => !disposed && enabled && !!sfx?.ctx;
  const flap = (size: number, up: boolean, pan = 0, scale = 1) => {
    if (!live()) return false;
    try {
      const choices = prepared.get(size);
      const take = choices && up === (size === 0.3) ? choices.shift() : undefined;
      if (take) choices!.push(take);
      const played = sfx!.flap({ size, up, prepared: take, ...(pan && { pan }), ...(scale !== 1 && { gain: scale }) });
      if (played) traceAudio('paper', up ? 'flap-up' : 'flap-down', undefined, size, gain * scale);
      return played;
    } catch { return false; }
  };

  const foley: PaperFoley = {
    select: () => flap(0.3, true),
    place: () => flap(0.45, false),
    flip: () => (reduced ? false : flap(0.85, true)),
    rise: (size = 0.25, pan = 0) => (reduced ? false : flap(Math.min(1, Math.max(0, size)), true, Math.min(1, Math.max(-1, pan)))),
    capture: () => flap(0.65, false, 0, FEEL_PORT.captureFlapScale),
    clatter(stone) {
      const ctx = sfx?.ctx;
      if (!enabled || disposed || reduced || !plates || !sfx || ctx?.state !== 'running' ||
          (typeof document !== 'undefined' && document.hidden)) return false;
      try {
        // Share the paper room and mute control, bypassing the spacing between flaps.
        stopClatter();
        const source = ctx.createBufferSource();
        source.buffer = plates;
        source.playbackRate.value = stone ? .68 : 1;
        const level = ctx.createGain();
        source.connect(level); level.connect(sfx.chain.bus);
        // Fade first: a stop in the middle of a wave is a click.
        const end = () => {
          const now = ctx.currentTime;
          level.gain.setValueAtTime(1, now);
          level.gain.linearRampToValueAtTime(0, now + .012);
          source.stop(now + .012);
        };
        source.onended = () => { source.disconnect(); level.disconnect(); if (ringing === end) ringing = undefined; };
        source.start();
        ringing = end;
        traceAudio('paper', 'clatter', undefined, source.playbackRate.value, gain);
        return true;
      } catch { return false; }
    },
    stopClatter,
    state: (kind = 'freeze') => (reduced ? false : flap(0.2, kind !== 'clear')),
    unlock() {
      if (disposed || !enabled || !sfx) return false;
      if (typeof document !== 'undefined' && document.hidden) return false;
      try {
        // An injected factory gives an own context; else the shared page context, else (no global one) paper-sound's own.
        const own = options.createContext, ctx = (sfx.ctx ? sfx.unlock() : own ? sfx.unlock(own(), true)
          : sfx.unlock(unlockSharedAudioContext())) as AudioContext & Partial<EventTarget>;
        if (ctx !== watchedCtx) {
          watchedCtx?.removeEventListener?.('statechange', onStateChange);
          watchedCtx = ctx;
          watchedCtx.addEventListener?.('statechange', onStateChange);
        }
        if (ctx.state === 'running') stopListening();
        else startListening();
        return ctx.state === 'running';
      } catch { return false; }
    },
    setEnabled(on) {
      if (disposed) return;
      enabled = on; if (on) prepare(); else stopClatter();
      try { sfx?.setMuted(!on); } catch { /* no audio: nothing to mute */ }
    },
    setReducedMotion(on) { reduced = on; if (on) stopClatter(); },
    get enabled() { return enabled && !disposed; },
    get unlocked() { return !disposed && !!sfx?.ctx; },
    dispose() {
      if (disposed) return;
      disposed = true; stopWorker(); prepared.clear(); stopClatter(); plates = undefined;
      stopListening();
      watchedCtx?.removeEventListener?.('statechange', onStateChange);
      watchedCtx = null;
      try { sfx?.dispose(); } catch { /* already closed */ }
    },
  };
  return foley;
}
