/** Board sounds and the approved character samples. */
import { slowLink } from './slow-link';
import { P, N, B, R, A, L, G, M, S, O, K, type KingName } from '../rules/engine';
import type { SoundName, SoundOptions } from '../interface/play/fx';
import { getSharedAudioContext, traceAudio, unlockSharedAudioContext } from './audio-context';
import { FEEL_PORT } from './papercraft/feel-mix';
import { ENDING_CUES, ENDING_DEFAULTS, ENDING_TRIM, renderWarmEnding, type EndingCue, type EndingOptions } from './sfx-endings';

export { ENDING_CUES, ENDING_TRIM, type EndingCue, type EndingOptions };

declare const __KINGDOWN_ARMOUR_MODULE__: string;
let enabled = true;
let soundGeneration = 0;
let synthOutput: GainNode | null = null;
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
const playingSamples = new Set<AudioBufferSourceNode>();
const accents = new Set<(seconds: number, cue: FoleyCue | 'mateImpact' | 'kingDown') => void>();
/** Speech and music yield to a blow, check or power when it sounds. */
export function onAccent(fn: (seconds: number, cue: FoleyCue | 'mateImpact' | 'kingDown') => void) { accents.add(fn); return () => accents.delete(fn); }
const louds = new Set<(clear: number, cue: string) => void>();
/** Each effect on the board tells when it is out of the way of a voice: `clear` seconds from now it stays under speech. */
export function onLoud(fn: (clear: number, cue: string) => void) { louds.add(fn); return () => louds.delete(fn); }
/** 12 dB under the loud part of a voice: every voice file is levelled to -17 dB. */
const UNDER_SPEECH = 10 ** (-29 / 20);
/** The seconds of a sound until it stays under speech. It looks from the end, so a long sound with a long tail is found soon. */
export function clearAfter(buffer: AudioBuffer, level = 1): number {
  if (typeof buffer.getChannelData !== 'function' || !buffer.sampleRate) return Math.min(.3, buffer.duration);
  const data = buffer.getChannelData(0), step = Math.round(buffer.sampleRate * .02), limit = (UNDER_SPEECH / level) ** 2 * step;
  for (let end = data.length; end > 0; end -= step) {
    let sum = 0;
    for (let i = Math.max(0, end - step); i < end; i++) sum += data[i] * data[i];
    if (sum > limit) return end / buffer.sampleRate;
  }
  return 0;
}
/** Reserve the loud part of a movement on the same voice clock as the older effects. */
export function tellEffect(seconds: number, cue: string) { for (const fn of louds) fn(seconds, cue); }
const speeches = new Set<(seconds: number) => void>();
/** A figure starts to speak: the music steps back until it has finished. */
export function onSpeech(fn: (seconds: number) => void) { speeches.add(fn); return () => speeches.delete(fn); }
export function tellSpeech(seconds: number) { for (const fn of speeches) fn(seconds); }
const soundListeners = new Set<(on: boolean) => void>();

export function setSound(on: boolean): void {
  if (!on) { soundGeneration++; for (const source of playingSamples) source.stop(); playingSamples.clear(); synthOutput?.disconnect(); synthOutput = null; }
  enabled = on;
  for (const fn of soundListeners) fn(on);
}
/** Sound on or off (read-only; setSound sets it). */
export const isSoundEnabled = (): boolean => enabled;
/** Hear each setSound call; returns the unsubscribe. */
export function onSoundChange(fn: (on: boolean) => void): () => void { soundListeners.add(fn); return () => { soundListeners.delete(fn); }; }

/** The page's shared audio context, or null with Sound off or with no audio: the game then continues silent. */
function audio(): AudioContext | null {
  return enabled ? getSharedAudioContext() : null;
}
const hidden = () => typeof document !== 'undefined' && document.hidden;

/** Unlock audio in a page gesture. The old screens keep their sound path. */
export function unlockSound(preload = true): void {
  if (!enabled) return;
  const c = unlockSharedAudioContext();
  if (c) {
    if (c.state === undefined && typeof c.resume === 'function') void Promise.resolve(c.resume()).catch(() => {});
    // Build the room between gestures. Two channels of noise and the convolver
    // otherwise land inside the first capture's pointerup handler.
    if (!knocks.has(c) && !warming.has(c)) {
      warming.add(c);
      const warmRoom = () => {
        warming.delete(c);
        if (enabled && !hidden() && c.state !== 'closed') {
          bus(c);
          try { warmKnock(c); } catch { /* The existing sample can play on its own. */ }
        }
      };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(warmRoom);
      else setTimeout(warmRoom, 0);
    }
    if (preload) preloadArmour();
  }
}

interface Bus { master: AudioNode; fx: AudioNode; steps?: GainNode; buttons?: GainNode }
const buses = new WeakMap<BaseAudioContext, Bus>();
const warming = new WeakSet<BaseAudioContext>();
const knocks = new WeakMap<BaseAudioContext, AudioBuffer>();

/** A low falling note and a shorter partial that reads on small speakers.
 * Prepare 4,032 samples once. No oscillator setup on the contact frame. */
function warmKnock(c: BaseAudioContext) {
  if (knocks.has(c) || !c.createBuffer) return;
  const rate = 16000, b = c.createBuffer(1,4032,rate), data = b.getChannelData(0);
  let low = 0, mid = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    low += 2 * Math.PI * 160 * Math.exp(-5.6*t) / rate;
    mid += 2 * Math.PI * 376 * Math.exp(-11*t) / rate;
    data[i] = Math.min(1, t/.003) * (.39*Math.exp(-33*t)*Math.sin(low) + .105*Math.exp(-68*t)*Math.sin(mid));
  }
  knocks.set(c,b);
}
/** A short tabletop room: 0.2 s of seeded, decaying noise. */
function roomImpulse(c: BaseAudioContext): AudioBuffer {
  const n = Math.max(1, Math.round(c.sampleRate * .2)), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let seed = 7 + ch;
    for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 1073741823.5 - 1) * (1 - i / n) ** 3; }
  }
  return b;
}
/**
 * The master bus: every sound goes to `master`, then a gentle limiter, then the speakers. Foley and synths go to `fx`,
 * which also feeds a quiet room. The dry path has no delay. With no node support (a test, an old browser), both are
 * the destination.
 */
function bus(c: AudioContext): Bus {
  let b = buses.get(c);
  if (!b) {
    try {
      const master = c.createGain(), limiter = c.createDynamicsCompressor();
      master.gain.value = .9;
      limiter.threshold.value = -4; limiter.knee.value = 4; limiter.ratio.value = 12;
      limiter.attack.value = .002; limiter.release.value = .12;
      const fx = c.createGain(), room = c.createConvolver(), wet = c.createGain();
      room.normalize = true; room.buffer = roomImpulse(c); wet.gain.value = .07;
      master.connect(limiter); limiter.connect(c.destination);
      fx.connect(master); fx.connect(room); room.connect(wet); wet.connect(master);
      const steps = c.createGain(), buttons = c.createGain();
      steps.connect(master); buttons.connect(fx);
      b = { master, fx, steps, buttons };
    } catch { b = { master: c.destination, fx: c.destination }; }
    buses.set(c, b);
  }
  return b;
}

/** Optional layers share the same limiter as the board. */
export const soundOutput = (c: AudioContext) => bus(c).master;

/** Footsteps and buttons step back. Never attenuate strikes, checks or powers. */
function makeRoom(c: AudioContext, seconds: number, level: number) {
  const { steps, buttons } = bus(c), t = c.currentTime, until = t + Math.max(.055, seconds);
  for (const node of [steps, buttons]) if (node) {
    const gain = node.gain;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(level, t + .055);
    gain.setValueAtTime(level, until);
    gain.linearRampToValueAtTime(1, until + .32);
  }
}
/** Make room between the blow and the next move. */
export function makeRoomForCrowd(c: AudioContext, seconds: number) { makeRoom(c, Math.min(1.15, seconds * .72), .29); }
/** A word stands above the walk and the buttons that sound with it. 0 seconds: the voice stops. */
export function makeRoomForVoice(c: AudioContext, seconds: number) { makeRoom(c, seconds, seconds ? .4 : 1); }

const samples = {
  knightSelect: 'select-armour-A', pawnSelect: 'select-armour-B',
  knightLeapA: 'knight-leap-A', knightLeapB: 'knight-leap-B',
  knightLandA: 'knight-land-A', knightLandB: 'knight-land-B',
  pawnWalkA: 'select-knight-E', pawnWalkB: 'select-knight-F',
  bishopSelect: 'select-bishop-v2-B', bishopMove: 'select-bishop-v2-A',
  rookSelect: 'select-rook-v2-A', rookMove: 'select-rook-v2-C',
  archerSelect: 'select-archer-B', paladinSelect: 'select-paladin-A',
  guardSelect: 'select-guard-r10-A', maesterSelect: 'select-maester-C',
  beastSelect: 'select-beast-B', ogreSelect: 'select-ogre-B',
  guardMove: 'select-guard-r10-C', maesterMove: 'select-maester-r10-C', ogreMove: 'select-ogre-r10-C',
  flameKingSelect: 'select-flame-r10-A', flameKingMove: 'select-flame-r10-B',
  frostKingSelect: 'select-frost-r10-B', frostKingMove: 'select-frost-r10-A',
  stratusKingSelect: 'select-stratus-r10-B', stratusKingMove: 'select-stratus-r10-A',
  mudKingSelect: 'select-mud-r10-C', mudKingMove: 'select-mud-r10-B',
  spiritKingSelect: 'select-spirit-r10-C', spiritKingMove: 'select-spirit-r10-A',
  shadowKingSelect: 'select-shadow-r10-C', shadowKingMove: 'select-shadow-r10-A',
} as const;
type Sample = keyof typeof samples;
const kingSamples: Record<KingName, { select: Sample; move: Sample }> = {
  Flame: { select: 'flameKingSelect', move: 'flameKingMove' },
  Frost: { select: 'frostKingSelect', move: 'frostKingMove' },
  Stratus: { select: 'stratusKingSelect', move: 'stratusKingMove' },
  Mud: { select: 'mudKingSelect', move: 'mudKingMove' },
  Spirit: { select: 'spiritKingSelect', move: 'spiritKingMove' },
  Shadow: { select: 'shadowKingSelect', move: 'shadowKingMove' },
};
const selectionSamples: Partial<Record<number, Sample>> = {
  [P]: 'pawnSelect', [N]: 'knightSelect', [B]: 'bishopSelect', [R]: 'rookSelect',
  [A]: 'archerSelect', [L]: 'paladinSelect', [G]: 'guardSelect', [M]: 'maesterSelect',
  [S]: 'beastSelect', [O]: 'ogreSelect',
};
const selections = new Set<SamplePlayback>();
const selectionSample = (type: number, king?: KingName): Sample | undefined =>
  type === K && king ? kingSamples[king].select : selectionSamples[type];

function playSelection(sample: Sample, options?: SoundOptions): void {
  const cue = playArmour(sample, false, options);
  selections.add(cue);
  void cue.done.then(() => selections.delete(cue));
}

export function selectPieceSound(type: number, king?: KingName): void {
  const sample = selectionSample(type, king);
  if (sample) playSelection(sample);
}
/** Stop the selection cues that play or still load. */
export function stopSelection(): void { for (const cue of selections) cue.cancel(); selections.clear(); }
export function movementSample(type: number, king?: KingName): Sample | undefined {
  return type === K && king ? kingSamples[king].move
    : type === B ? 'bishopMove' : type === R ? 'rookMove'
    : type === G ? 'guardMove' : type === M ? 'maesterMove' : type === O ? 'ogreMove' : undefined;
}
const loaded = new Map<Sample, Promise<AudioBuffer>>();
const armourModule = typeof __KINGDOWN_ARMOUR_MODULE__ === 'undefined' ? undefined : __KINGDOWN_ARMOUR_MODULE__;
const LOAD_MS = 15_000, CUE_MS = 150, RETRY_MS = 30_000;
// The first offline pass can still find cached files. Throttle only bulk loads, never a requested cue.
const offline = () => globalThis.navigator?.onLine === false;
let armourRetryAt: number | undefined, foleyRetryAt: number | undefined;
/** Reject after `ms`. The caller clears the timer. */
const deadline = (ms: number, set: (timer: ReturnType<typeof setTimeout>) => void) =>
  new Promise<never>((_, reject) => set(setTimeout(() => reject(new Error('Sound: late')), ms)));
/** Load after the board can draw; skip bulk eager downloads on Save-Data or constrained mobile links (samples still load on demand). */
export function preloadArmour(): void {
  if (!armourModule && slowLink()) return;
  const c = audio();
  if (c && (!offline() || performance.now() >= (armourRetryAt ?? 0))) {
    armourRetryAt = !armourModule && offline() ? performance.now() + RETRY_MS : 0;
    for (const name of Object.keys(samples) as Sample[]) if (!loaded.has(name)) void loadSample(c, name).catch(() => {});
  }
  preloadFoley();
}
/** One shared load for each file. A failed or stalled load clears, so a later cue loads the file again. */
function loadSample(c: AudioContext, name: Sample): Promise<AudioBuffer> {
  let b = loaded.get(name);
  if (!b) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The widget can import static assets from its declared origin.
    const file = samples[name];
    const bytes = armourModule
      ? import(/* @vite-ignore */ armourModule).then(({ default: wav }) => Uint8Array.from(atob(wav[file]), c => c.charCodeAt(0)).buffer)
      : fetch(`/audio/armour/${file}.wav`).then(r => {
        if (!r.ok) throw new Error(`Sound: ${r.status}`);
        return r.arrayBuffer();
      });
    b = Promise.race([bytes.then(data => c.decodeAudioData(data)), deadline(LOAD_MS, t => { timer = t; })])
      .finally(() => clearTimeout(timer)).catch(error => { loaded.delete(name); throw error; });
    loaded.set(name, b);
  }
  return b;
}

/** The walks of the kings and the Maester were recorded louder than the others. These levels keep every walk below a blow. */
const WALK_LEVEL: Partial<Record<Sample, number>> = {
  maesterMove: .7, flameKingMove: .66, frostKingMove: .53, stratusKingMove: .7, mudKingMove: .76, spiritKingMove: .7, shadowKingMove: .8,
};
export interface SamplePlayback { cancel(): void; finish(): void; done: Promise<void> }
/** Skip a late load so a sound cannot play after its action or after Sound is switched off. */
export function playArmour(name: Sample, loop = false, { pitch = 1, volume = 1 } = {}): SamplePlayback {
  let cancelled = false, stopping = false, finishing = false, source: AudioBufferSourceNode | undefined, gain: GainNode | undefined;
  let ctx: AudioContext | null = null;
  let resolveDone!: () => void; const done = new Promise<void>(resolve => { resolveDone = resolve; });
  const cancel = () => {
    cancelled = true;
    if (!source) { resolveDone(); return; }
    if (!playingSamples.has(source) || stopping) return;
    stopping = true;
    if (gain && ctx) {
      const now = ctx.currentTime; gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + .012); source.stop(now + .012);
    } else source.stop();
  };
  const finish = () => { finishing = true; if (source && !cancelled) source.loop = false; };
  const playback = { cancel, finish, done };
  const c = ctx = audio();
  if (!c || hidden()) { resolveDone(); return playback; }
  const generation = soundGeneration;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Start only a current cue on a running context, within CUE_MS: a late or suspended cue stays silent.
  void Promise.race([Promise.all([loadSample(c, name), c.resume()]), deadline(CUE_MS, t => { timer = t; })]).then(([buffer]) => {
    if (cancelled || !enabled || generation !== soundGeneration || c.state !== 'running' || hidden()) { resolveDone(); return; }
    source = c.createBufferSource(); source.buffer = buffer; source.loop = loop && !finishing;
    const exact = name === 'rookMove' || name === 'guardSelect' || name === 'guardMove' || name === 'maesterMove' || name === 'ogreMove' || name.includes('King');
    source.playbackRate.value = pitch * (exact ? 1 : 1 + (Math.random() - .5) * .06);
    const level = volume * (WALK_LEVEL[name] ?? 1) * (name === 'knightLandA' || name === 'knightLandB' ? FEEL_PORT.knight.landVolume : 1);
    const out = bus(c).steps ?? bus(c).master;
    // Each take can be cancelled, and it needs its own gain to fade: a stop in the middle of a wave is a click.
    if (typeof c.createGain === 'function') {
      gain = c.createGain(); gain.gain.value = level; gain.connect(out);
    }
    source.connect(gain ?? out);
    traceAudio('armour', name, samples[name], source.playbackRate.value, level);
    const active = source; source.onended = () => { playingSamples.delete(active); gain?.disconnect?.(); resolveDone(); };
    source.start(); playingSamples.add(source);
  }).catch(() => { source?.disconnect?.(); gain?.disconnect?.(); source = undefined; resolveDone(); }).finally(() => clearTimeout(timer));
  return playback;
}

/** One second of white noise per context, reused by every noisy sound. */
function noiseBuffer(c: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(c);
  if (!b) {
    b = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = b.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = seed / 1073741823.5 - 1; }
    noiseBuffers.set(c, b);
  }
  return b;
}

/** A gain envelope with a 4 ms attack unless the recipe gives a linear attack time. */
function envelope(c: BaseAudioContext, out: AudioNode, t: number, dur: number, peak: number, attack?: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, 0);
  g.gain.setValueAtTime(0.0001, t);
  if (attack === undefined) g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  else g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out);
  return g;
}

function tone(c: BaseAudioContext, out: AudioNode, t: number, dur: number, peak: number, from: number, to = from, type: OscillatorType = 'sine', attack?: number): void {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  o.connect(envelope(c, out, t, dur, peak, attack));
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(c: BaseAudioContext, out: AudioNode, t: number, dur: number, peak: number, filter: BiquadFilterType, from: number, to = from, q = 1, attack?: number): void {
  const s = c.createBufferSource();
  s.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  if (to !== from) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  s.connect(f).connect(envelope(c, out, t, dur, peak, attack));
  s.start(t);
  s.stop(t + dur + 0.02);
}

type Sound = (c: BaseAudioContext, out: AudioNode, t: number, pitch?: number) => void;

/** Each sound draws on (context, destination, start time), so tools can render them offline. */
export const SOUNDS: Record<'move' | 'capture' | 'check' | 'shove' | 'shot' | 'chain' | 'swap', Sound> = {
  // A piece set down on stone: a short knock and a low body.
  move: (c, o, t, pitch = 1) => { noise(c, o, t, 0.05, 1, 'bandpass', 1700 * pitch, 1700 * pitch, 2.5); tone(c, o, t, 0.07, 0.3, 210 * pitch, 170 * pitch); },
  // A heavier blow: low thump, dull crunch, and the knock.
  capture: (c, o, t) => { tone(c, o, t, 0.22, 0.55, 150, 55); noise(c, o, t, 0.16, 0.35, 'lowpass', 1200, 300); noise(c, o, t, 0.04, 0.3, 'bandpass', 1500, 1500, 2); },
  // One low note: a falling triangle with a quiet upper partial.
  check: (c, o, t) => { tone(c, o, t, 0.7, 0.32, 110, 98, 'triangle'); tone(c, o, t, 0.7, 0.08, 220); },
  // Stone dragged across stone, over a low push.
  shove: (c, o, t) => { noise(c, o, t, 0.26, 0.4, 'bandpass', 320, 220, 1.2); tone(c, o, t, 0.18, 0.35, 95, 60); },
  // A bowstring: a plucked, falling tone and a thin whistle of air (trimmed for clean headroom).
  shot: (c, o, t) => { tone(c, o, t, 0.2, 0.17, 330, 180, 'triangle'); noise(c, o, t + 0.02, 0.12, 0.11, 'highpass', 2500, 5000); },
  // Teeth: two quick snaps.
  chain: (c, o, t) => { for (const dt of [0, 0.07]) { noise(c, o, t + dt, 0.03, 1, 'bandpass', 2600, 2600, 3); tone(c, o, t + dt, 0.04, 0.12, 190, 120, 'square'); } },
  // Two pieces trading places: a rising whoosh.
  swap: (c, o, t) => { noise(c, o, t, 0.3, 1.2, 'bandpass', 400, 1800, 1.5); },
};

const RESUME_CUE_MS = 200;

function play(sound: Sound, pitch = 1, volume = 1): void {
  const c = audio();
  if (!c || hidden()) return;
  const emit = () => {
    if (!synthOutput) { synthOutput = c.createGain(); synthOutput.connect(bus(c).fx); }
    let out = synthOutput;
    if (volume !== 1) {
      out = c.createGain(); out.gain.value = volume; out.connect(synthOutput);
    }
    sound(c, out, c.currentTime + 0.005, pitch);
  };
  if (c.state && c.state !== 'running') {
    const generation = soundGeneration, asked = performance.now();
    if (typeof c.resume === 'function') {
      void Promise.resolve(c.resume()).then(() => {
        if (!enabled || generation !== soundGeneration || hidden() || (c.state && c.state !== 'running') || performance.now() - asked > RESUME_CUE_MS) return;
        emit();
      }).catch(() => {});
    }
    return;
  }
  emit();
}

/** The mastered foley files (public/audio/foley), one for each cue of the frozen manifest. */
export const FOLEY_SAMPLES = Object.fromEntries(([
  'move-piece-a', 'move-piece-b', 'card-slide', 'capture-heavy-a', 'capture-heavy-b', 'shove-stone', 'swap-whoosh', 'chain-slash', 'land-thump',
  'archer-draw', 'archer-release', 'archer-hit', 'paladin-sacrifice', 'ogre-slam', 'beast-snarl', 'check-horn', 'king-topple',
  'promote-crown', 'defeat-toll', 'sword-draw', 'sword-whoosh', 'sword-cleave',
  'elem-flame', 'elem-frost', 'elem-mud', 'elem-stratus', 'elem-spirit', 'elem-shadow',
  'check-horn-give', 'strike-bishop', 'strike-queen', 'return-gold', 'draw-crowns', 'clock-tock', 'time-up',
  'ui-tick', 'ui-press', 'ui-ting', 'ui-clink', 'ui-clink-b', 'ui-pass', 'ui-pass-b', 'ui-arrive', 'ui-rewind',
] as const).map(cue => [cue, `/audio/foley/${cue}.mp3`])) as Record<FoleyCue, string>;
export type FoleyCue = 'move-piece-a' | 'move-piece-b' | 'card-slide' | 'capture-heavy-a' | 'capture-heavy-b' | 'shove-stone' | 'swap-whoosh'
  | 'chain-slash' | 'land-thump' | 'archer-draw' | 'archer-release' | 'archer-hit' | 'paladin-sacrifice' | 'ogre-slam'
  | 'beast-snarl' | 'check-horn' | 'king-topple' | 'promote-crown' | 'defeat-toll' | 'sword-draw' | 'sword-whoosh'
  | 'sword-cleave' | 'elem-flame' | 'elem-frost' | 'elem-mud' | 'elem-stratus' | 'elem-spirit' | 'elem-shadow'
  | 'check-horn-give' | 'strike-bishop' | 'strike-queen' | 'return-gold' | 'draw-crowns' | 'clock-tock' | 'time-up'
  | 'ui-tick' | 'ui-press' | 'ui-ting' | 'ui-clink' | 'ui-clink-b' | 'ui-pass' | 'ui-pass-b' | 'ui-arrive' | 'ui-rewind';

const foleyBuffers = new Map<FoleyCue, AudioBuffer>();
const foleyLoads = new Map<FoleyCue, Promise<AudioBuffer | null>>();
const foleyFailed = new Map<FoleyCue, number>();
const FOLEY_CONCURRENCY = 4;
let foleyPreloading: Promise<unknown> | undefined;
let connection = 0;
let pageLeaving = false;
if (typeof addEventListener === 'function') {
  const stop = () => { pageLeaving = true; };
  addEventListener('beforeunload', stop);
  addEventListener('pagehide', stop);
  addEventListener('pageshow', () => { pageLeaving = false; });
  addEventListener('online', () => {
    const current = ++connection;
    foleyFailed.clear();
    if (armourModule || (armourRetryAt === undefined && foleyRetryAt === undefined)) return;
    const canResume = () => enabled && !pageLeaving && !hidden() && !offline() && !slowLink();
    if (!canResume()) return;
    // A tap may still share old requests. Retry only missing files once those requests settle.
    void Promise.allSettled([...loaded.values(), ...foleyLoads.values(), foleyPreloading]).then(() => {
      if (current !== connection || !canResume()) return;
      if (armourRetryAt !== undefined) preloadArmour();
      else preloadFoley();
    });
  });
}
/** Is the foley file decoded and ready to play at once? */
export const isFoleyReady = (cue: FoleyCue): boolean => foleyBuffers.has(cue);

/**
 * One shared load for each foley file. It resolves null and never rejects: a missing file (404, offline, the plugin
 * widget, which has no foley files) plays the synth. A failed offline preload leaves the first request free to retry.
 */
function loadFoley(c: AudioContext, cue: FoleyCue, stopPreload?: () => void): Promise<AudioBuffer | null> {
  const have = foleyLoads.get(cue);
  if (have) return have;
  if (armourModule || pageLeaving || typeof fetch !== 'function' || typeof c.decodeAudioData !== 'function'
    || performance.now() - (foleyFailed.get(cue) ?? -Infinity) < RETRY_MS) return Promise.resolve(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const started = connection;
  const bytes = Promise.resolve().then(() => fetch(FOLEY_SAMPLES[cue]).catch(err => {
    // Stop background preload waves if WebKit aborts fetches before pagehide during Back navigation.
    stopPreload?.();
    throw err;
  })).then(r => {
    if (r.status === 503 && offline()) stopPreload?.();
    if (!r.ok) throw new Error(`Sound: ${r.status}`);
    return r.arrayBuffer();
  });
  const load = Promise.race([bytes.then(data => c.decodeAudioData(data)), deadline(LOAD_MS, t => { timer = t; })])
    .then(buffer => { foleyBuffers.set(cue, buffer); return buffer; })
    .catch(() => {
      foleyLoads.delete(cue);
      if (started === connection && !pageLeaving && !(stopPreload && offline())) foleyFailed.set(cue, performance.now());
      return null;
    })
    .finally(() => clearTimeout(timer));
  foleyLoads.set(cue, load);
  return load;
}

/** Load and decode all foley files in the background, FOLEY_CONCURRENCY at a time. */
export function preloadFoley(): void {
  const c = audio();
  if (!c || foleyPreloading || armourModule || pageLeaving || (offline() && performance.now() < (foleyRetryAt ?? 0))) return;
  foleyRetryAt = offline() ? performance.now() + RETRY_MS : 0;
  const queue = (Object.keys(FOLEY_SAMPLES) as FoleyCue[]).filter(cue => !foleyBuffers.has(cue));
  if (!queue.length) return;
  let stopped = false;
  const next = (): Promise<void> => {
    if (pageLeaving || stopped) { queue.length = 0; return Promise.resolve(); }
    const cue = queue.shift();
    return cue ? loadFoley(c, cue, () => { stopped = true; }).then(next) : Promise.resolve();
  };
  foleyPreloading = Promise.all(Array.from({ length: FOLEY_CONCURRENCY }, next)).finally(() => { foleyPreloading = undefined; });
}

/** A gentle lowpass on a synth, so a fallback sounds warm and not thin. */
const warm = (sound: Sound, hz = 5200): Sound => (c, o, t, p) => {
  try {
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = .5; f.connect(o);
    sound(c, f, t, p);
  } catch { sound(c, o, t, p); }
};
/** A cue that alternates between two takes. */
const takes = (a: FoleyCue, b: FoleyCue) => { let second = false; return () => (second = !second) ? a : b; };
const cents = (range: number) => 2 ** ((Math.random() - .5) * range / 1200);

interface Foley {
  cue: FoleyCue | (() => FoleyCue);
  /** Plays at once while the file is not decoded. */
  fallback?: Sound;
  /** Volume of the fallback synth (default 1). */
  synthGain?: number;
  /** Volume and pitch of the file (default 1). */
  gain?: number; pitch?: number;
  /** A tuned cue (in the key): no pitch variation. */
  exact?: boolean;
  /** Resonance beneath a sharp weapon sample. Its gain node stops both voices together. */
  body?: number;
}

const QUIET_CUES = /^(ui-|card-slide|move-piece-|land-thump|clock-tock)/;
/**
 * Play a foley cue: the decoded file at once, else the fallback synth at once while the file loads. Each take has
 * a ±35 cent pitch variation unless the cue is exact.
 */
function playFoley(f: Foley, { pitch = 1, volume = 1 }: { pitch?: number; volume?: number } = {}): void {
  const c = audio();
  if (!c || hidden() || volume <= 0) return;
  const cue = typeof f.cue === 'function' ? f.cue() : f.cue;
  const rate = pitch * (f.pitch ?? 1) * (f.exact ? 1 : cents(70)), level = volume * (f.gain ?? 1);
  const buffer = foleyBuffers.get(cue);
  if (louds.size && !QUIET_CUES.test(cue)) {
    const clear = buffer ? clearAfter(buffer, level) / rate : .3;
    for (const fn of louds) fn(clear, cue);
  }
  if (/^(capture-heavy-|chain-slash|archer-hit|ogre-slam|sword-cleave|paladin-sacrifice|check-horn|elem-|strike-|king-topple|promote-crown)/.test(cue)) {
    for (const fn of accents) fn(buffer ? buffer.duration / rate : .35, cue);
  }
  if (!buffer) {
    void loadFoley(c, cue);
    if (f.fallback) { play(f.fallback, rate, level * (f.synthGain ?? 1)); traceAudio('synth', cue, undefined, rate, level); }
    return;
  }
  const emit = () => {
    let source: AudioBufferSourceNode | undefined, gain: GainNode | undefined;
    try {
      source = c.createBufferSource(); source.buffer = buffer; source.playbackRate.value = rate;
      gain = c.createGain(); gain.gain.value = level;
      source.connect(gain); gain.connect(QUIET_CUES.test(cue) ? bus(c).buttons ?? bus(c).fx : bus(c).fx);
      const active = source, out = gain;
      source.onended = () => { playingSamples.delete(active); out.disconnect(); };
      const at = c.currentTime;
      source.start(at); playingSamples.add(source);
      traceAudio('foley', cue, FOLEY_SAMPLES[cue], rate, level);
      const knock = f.body && knocks.get(c);
      if (knock && f.body) {
        const body = c.createBufferSource(), mix = c.createGain();
        body.buffer = knock;
        mix.gain.value = f.body;
        body.connect(mix).connect(out);
        body.start(at);
      }
    } catch {
      // The secondary voice is optional. Leave the primary sample connected if it already started.
      if (!source || !playingSamples.has(source)) { source?.disconnect(); gain?.disconnect(); }
    }
  };
  if (c.state && c.state !== 'running') {
    const generation = soundGeneration, asked = performance.now();
    if (typeof c.resume === 'function') {
      void Promise.resolve(c.resume()).then(() => {
        if (!enabled || generation !== soundGeneration || hidden() || (c.state && c.state !== 'running') || performance.now() - asked > RESUME_CUE_MS) return;
        emit();
      }).catch(() => {});
    }
    return;
  }
  emit();
}

const boardFoley: Record<keyof typeof SOUNDS, Foley> = {
  move: { cue: takes('move-piece-a', 'move-piece-b'), fallback: SOUNDS.move },
  capture: { cue: takes('capture-heavy-a', 'capture-heavy-b'), fallback: SOUNDS.capture, gain: FEEL_PORT.captureVolume, pitch: FEEL_PORT.capturePitch },
  // The horn sounds a D and 20 cents: this pitch makes it the F of the music.
  check: { cue: 'check-horn', fallback: SOUNDS.check, exact: true, gain: FEEL_PORT.check.volume, pitch: 349.23 / 297 },
  shove: { cue: 'shove-stone', fallback: SOUNDS.shove },
  shot: { cue: 'archer-release', fallback: SOUNDS.shot },
  chain: { cue: 'chain-slash', fallback: SOUNDS.chain },
  swap: { cue: 'swap-whoosh', fallback: SOUNDS.swap },
};
/** The board sounds: the foley file when decoded, else the SOUNDS synth. */
export const snd = Object.fromEntries(
  Object.entries(boardFoley).map(([name, f]) => [name, () => playFoley(f)]),
) as Record<keyof typeof SOUNDS, () => void>;

function bell(c: BaseAudioContext, out: AudioNode, t: number, hz: number, peak: number, decay: number): void {
  for (const [i, [ratio, gain]] of [[1, 1], [2.76, .45], [5.4, .22], [8.93, .1]].entries()) {
    tone(c, out, t, .002 + decay / (1 + .7 * i), peak * gain, hz * ratio, hz * ratio, 'sine', .002);
  }
}

/** The warm synths that play while a foley file is not decoded. */
const FALLBACK = {
  tick: warm((c, o, t, p = 1) => {
    noise(c, o, t, .021, .10, 'highpass', 3200, 3200, 1, .003);
    tone(c, o, t, .034, .08, 1500 * p, 1100 * p, 'sine', .004);
  }),
  press: warm((c, o, t, p = 1) => {
    tone(c, o, t, .074, .34, 170 * p, 95, 'sine', .004);
    noise(c, o, t, .033, .14, 'lowpass', 900, 900, 1, .003);
  }),
  ting: warm((c, o, t, p = 1) => {
    bell(c, o, t, 587.33 * p, .17, .55);
    bell(c, o, t + .045, 880 * p, .09, .4);
    noise(c, o, t, .023, .06, 'highpass', 5000, 5000, 1, .003);
  }, 7000),
  clink: warm((c, o, t, p = 1) => {
    bell(c, o, t, 1650 * p, .09, .16);
    noise(c, o, t, .015, .07, 'highpass', 4000, 4000, 1, .003);
  }, 7000),
  pass: warm((c, o, t, p = 1) => {
    noise(c, o, t, .26, .07, 'bandpass', 1800, 4200, 3, .06);
    tone(c, o, t + .02, .27, .07, 660 * p, 990 * p, 'sine', .05);
  }),
  arrive: warm((c, o, t, p = 1) => { bell(c, o, t, 587.33 * p, .1, .35); bell(c, o, t + .09, 880 * p, .07, .3); }, 6500),
  rewind: warm((c, o, t, p = 1) => {
    tone(c, o, t, .23, .12, 880 * p, 300 * p, 'triangle', .01);
    noise(c, o, t, .22, .08, 'bandpass', 3000, 700, 2, .02);
  }),
  no: warm((c, o, t, p = 1) => {
    tone(c, o, t, .074, .26, 150 * p, 110, 'sine', .004);
    tone(c, o, t + .085, .094, .24, 124 * p, 92, 'sine', .004);
  }),
  lift: warm((c, o, t, p = 1) => {
    noise(c, o, t, .09, .07, 'bandpass', 1400 * p, 2600 * p, 1.5, .02);
    tone(c, o, t, .09, .05, 520 * p, 700 * p, 'sine', .01);
  }),
  whoosh: warm((c, o, t, p = 1) => noise(c, o, t, .3, .5, 'bandpass', 380 * p, 1900 * p, 1.4, .08)),
  land: warm((c, o, t, p = 1) => { tone(c, o, t, .12, .4, 150 * p, 70, 'sine', .003); noise(c, o, t, .05, .2, 'lowpass', 900, 500, 1, .002); }),
  flame: warm((c, o, t) => {
    noise(c, o, t, .56, .34, 'lowpass', 260, 1100, 1, .06);
    for (let i = 0; i < 7; i++) {
      const hz = 1500 + Math.random() * 2500;
      noise(c, o, t + .08 + Math.random() * .45, .015, .16, 'bandpass', hz, hz, 4, .003);
    }
  }),
  frost: warm((c, o, t, p = 1) => {
    for (const [dt, hz] of [[0, 2349], [.06, 2794], [.13, 3520]]) bell(c, o, t + dt, hz * p, .05, .3);
    noise(c, o, t, .35, .06, 'highpass', 6000, 3000, 1, .01);
  }, 8000),
  stratus: warm((c, o, t, p = 1) => noise(c, o, t, .6, .3, 'bandpass', 500 * p, 1500 * p, .9, .2)),
  mud: warm((c, o, t, p = 1) => { tone(c, o, t, .26, .4, 110 * p, 48, 'sine', .006); noise(c, o, t, .24, .25, 'lowpass', 600, 180, 2, .01); }, 2400),
  spirit: warm((c, o, t, p = 1) => { bell(c, o, t, 293.66 * p, .1, .8); bell(c, o, t + .12, 440 * p, .07, .7); bell(c, o, t + .24, 587.33 * p, .05, .6); }, 6000),
  shadow: warm((c, o, t, p = 1) => { noise(c, o, t, .6, .3, 'lowpass', 200, 900, 1.5, .45); tone(c, o, t, .6, .12, 73.42 * p, 61.74 * p, 'triangle', .4); }, 2400),
  swordDraw: warm((c, o, t, p = 1) => { noise(c, o, t, .42, .16, 'bandpass', 2500 * p, 6000 * p, 4, .05); tone(c, o, t + .3, .5, .05, 2349 * p, 2349 * p, 'sine', .005); }, 9000),
  swordWhoosh: warm((c, o, t, p = 1) => noise(c, o, t, .26, .55, 'bandpass', 300 * p, 2400 * p, 1.6, .1)),
  swordCleave: warm((c, o, t, p = 1) => {
    tone(c, o, t, .3, .4, 140 * p, 60, 'sine', .002);
    noise(c, o, t, .12, .3, 'bandpass', 2200, 1200, 1.2, .002);
    bell(c, o, t + .01, 1174.66 * p, .12, 1);
  }, 9000),
  kingTopple: warm((c, o, t, p = 1) => {
    for (const [dt, hz, peak] of [[0, 130, .35], [.16, 110, .26], [.29, 98, .18]]) tone(c, o, t + dt, .14, peak, hz * p, hz * p * .6, 'sine', .003);
    for (const dt of [.18, .27, .33, .38]) bell(c, o, t + dt, 1975.5 * p, .03, .12);
  }),
  victory: warm((c, o, t, p = 1) => {
    for (const [dt, hz] of [[0, 293.66], [.16, 369.99], [.32, 440], [.5, 587.33]]) { tone(c, o, t + dt, .5, .12, hz * p, hz * p, 'triangle', .02); bell(c, o, t + dt, hz * 2 * p, .04, .5); }
  }, 6000),
  defeat: warm((c, o, t, p = 1) => { bell(c, o, t, 146.83 * p, .2, 1.6); bell(c, o, t + .5, 130.81 * p, .12, 1.3); }, 3500),
  sacrifice: warm((c, o, t, p = 1) => {
    bell(c, o, t, 1174.66 * p, .08, .5);
    for (const hz of [293.66, 369.99, 440]) tone(c, o, t + .05, .9, .07, hz * p, hz * p, 'triangle', .12);
  }, 6000),
  shotDraw: warm((c, o, t, p = 1) => { noise(c, o, t, .35, .08, 'bandpass', 700 * p, 1100 * p, 6, .25); tone(c, o, t, .35, .04, 180 * p, 240 * p, 'triangle', .25); }),
  shotHit: warm((c, o, t, p = 1) => { tone(c, o, t, .1, .35, 220 * p, 90, 'sine', .002); noise(c, o, t, .05, .25, 'bandpass', 1600, 1600, 2, .002); }),
  ogre: warm((c, o, t, p = 1) => { tone(c, o, t, .35, .5, 90 * p, 40, 'sine', .004); noise(c, o, t, .3, .3, 'lowpass', 700, 150, 1, .004); }, 2000),
  snarl: warm((c, o, t, p = 1) => { noise(c, o, t, .35, .2, 'bandpass', 300 * p, 220 * p, 3, .03); tone(c, o, t, .35, .08, 82 * p, 65 * p, 'sawtooth', .03); }, 1800),
} satisfies Record<string, Sound>;

type DaylightSource = Foley | { sample(options: SoundOptions): Sample | undefined; foley?: Foley } | { ending: EndingCue };
const ui = (cue: Foley['cue'], fallback: Sound, more: Partial<Foley> = {}): Foley => ({ cue, fallback, synthGain: .5, ...more });

let landB = false;
function landingSample({ piece }: SoundOptions): Sample | undefined {
  if (piece !== N) return;
  landB = !landB;
  return landB ? 'knightLandA' : 'knightLandB';
}

/** Bells and chimes recorded in D sound in F, the key of the music (three semitones up). */
const TO_F = 2 ** (3 / 12);
/** Each Daylight sound: an approved armour recording, warm ending voice or foley file, with a warm synth until decoded. */
const daylightSounds: Record<SoundName, DaylightSource> = {
  mark: { sample: ({ piece, king }) => piece === undefined ? undefined : selectionSample(piece, king) },
  knock: { sample: landingSample, foley: { cue: 'land-thump', fallback: FALLBACK.land, gain: FEEL_PORT.landThumpVolume } },
  impact: boardFoley.capture,
  check: boardFoley.check, // your own king stands in check
  giveCheck: { cue: 'check-horn-give', fallback: SOUNDS.check, exact: true, gain: FEEL_PORT.check.volume },
  draw: { cue: 'draw-crowns', fallback: FALLBACK.arrive, synthGain: .5, exact: true },
  tock: { cue: 'clock-tock', fallback: FALLBACK.tick, synthGain: .5, exact: true },
  timeUp: { cue: 'time-up', fallback: FALLBACK.ting, synthGain: .5, exact: true },
  tick: ui('ui-tick', FALLBACK.tick),
  press: ui('ui-press', FALLBACK.press),
  ting: ui('ui-ting', FALLBACK.ting, { exact: true, gain: .31, pitch: TO_F }),
  clink: ui(takes('ui-clink', 'ui-clink-b'), FALLBACK.clink),
  pass: ui(takes('ui-pass', 'ui-pass-b'), FALLBACK.pass),
  arrive: ui('ui-arrive', FALLBACK.arrive, { exact: true, gain: .33, pitch: TO_F }),
  rewind: ui('ui-rewind', FALLBACK.rewind),
  // A refusal: the press, five semitones lower.
  no: ui('ui-press', FALLBACK.no, { pitch: .75 }),
  lift: ui('card-slide', FALLBACK.lift, { gain: .75 }),
  whoosh: { cue: 'swap-whoosh', fallback: FALLBACK.whoosh },
  fire: { cue: 'elem-flame', fallback: FALLBACK.flame, synthGain: .5, gain: FEEL_PORT.powers.flame.hitVol, pitch: FEEL_PORT.powers.flame.pitch },
  ice: { cue: 'elem-frost', fallback: FALLBACK.frost, gain: FEEL_PORT.powers.frost.hitVol, pitch: FEEL_PORT.powers.frost.pitch },
  wind: { cue: 'elem-stratus', fallback: FALLBACK.stratus, gain: FEEL_PORT.powers.sky.hitVol, pitch: FEEL_PORT.powers.sky.pitch },
  mud: { cue: 'elem-mud', fallback: FALLBACK.mud, gain: FEEL_PORT.powers.earth.hitVol, pitch: FEEL_PORT.powers.earth.pitch },
  spirit: { cue: 'elem-spirit', fallback: FALLBACK.spirit, exact: true, gain: FEEL_PORT.powers.spirit.hitVol, pitch: FEEL_PORT.powers.spirit.pitch },
  shadow: { cue: 'elem-shadow', fallback: FALLBACK.shadow, gain: FEEL_PORT.powers.shadow.hitVol, pitch: FEEL_PORT.powers.shadow.pitch },
  swordDraw: { cue: 'sword-draw', fallback: FALLBACK.swordDraw },
  swordWhoosh: { cue: 'sword-whoosh', fallback: FALLBACK.swordWhoosh },
  swordCleave: { cue: 'sword-cleave', fallback: FALLBACK.swordCleave },
  kingTopple: { cue: 'king-topple', fallback: FALLBACK.kingTopple, gain: FEEL_PORT.endings.toppleVolume },
  victory: { ending: 'kingDown' },
  defeat: { cue: 'defeat-toll', fallback: FALLBACK.defeat, exact: true, pitch: TO_F },
  sacrifice: { cue: 'paladin-sacrifice', fallback: FALLBACK.sacrifice, exact: true, gain: FEEL_PORT.paladin.sacrificeVolume, pitch: 2 ** (-1 / 12) },
  shove: boardFoley.shove,
  shotDraw: { cue: 'archer-draw', fallback: FALLBACK.shotDraw, gain: FEEL_PORT.archer.bowVolume },
  shotHit: { cue: 'archer-hit', fallback: FALLBACK.shotHit, gain: FEEL_PORT.archer.hitVolume },
  chain: boardFoley.chain,
  swap: boardFoley.swap,
  mateImpact: { ending: 'mateImpact' },
  kingDown: { ending: 'kingDown' },
  streakClear: { ending: 'streakClear' },
  bossIntro: { ending: 'bossIntro' },
  bossDefeat: { ending: 'bossDefeat' },
};

/** Play one of the warm non-MIDI ending cues (moments 10 to 13) through the shared sound bus. */
export function playEndingCue(cue: EndingCue, options: EndingOptions & { volume?: number } = {}): void {
  const def = ENDING_DEFAULTS[cue];
  const volume = (options.volume ?? 1) * def.volume;
  const pitch = options.pitch ?? def.pitch;
  if (!enabled || volume <= 0 || hidden()) return;
  const lasts = cue === 'mateImpact' ? .65 : cue === 'kingDown' ? options.dur ?? def.dur : 0;
  if (lasts) {
    for (const fn of louds) fn(lasts, cue);
    for (const fn of accents) fn(lasts, cue as 'mateImpact' | 'kingDown');
  }
  play((c, out, t, p) => renderWarmEnding(c, out, t, cue, { ...options, pitch: p }), pitch, volume);
  traceAudio('ending', cue, undefined, pitch, volume);
}

/** Signature cues for the board (sounds.ts) and for Wave 2A. Each plays its file, or its synth while it loads. */
export const signature = {
  archerDraw: () => playFoley(daylightSounds.shotDraw as Foley),
  archerRelease: () => playFoley(boardFoley.shot, { volume: FEEL_PORT.archer.bowVolume }),
  archerHit: () => playFoley({ ...daylightSounds.shotHit as Foley, body: .67 }),
  ogreShove: () => playFoley({ cue: 'ogre-slam', fallback: FALLBACK.ogre, gain: FEEL_PORT.ogre.crunchVolume }),
  beastSnarl: (tier = 0) => playFoley({ cue: 'beast-snarl', fallback: FALLBACK.snarl },
    { volume: FEEL_PORT.beast.snarlVolume * (1 + .1*tier), pitch: 1 - .07*tier }),
  drawSteel: () => playDaylightSound('swordDraw', { volume: .48, pitch: 1.15 }),
  swingHammer: () => playDaylightSound('swordWhoosh', { volume: .59, pitch: .77 }),
  cutSteel: () => playFoley({ ...daylightSounds.swordCleave as Foley, body: .5 }, { volume: .94, pitch: .92 }),
  plunge: () => playFoley({ ...boardFoley.capture, body: .6 }, { pitch: .93, volume: 1.08 }),
  jab: () => playFoley({ ...boardFoley.capture, body: .52 }, { volume: .82, pitch: 1.26 }),
  chime: () => playFoley({ cue: 'elem-spirit', fallback: FALLBACK.spirit, exact: true, body: .91 }, { volume: .71, pitch: 1.26 }),
  glass: () => playFoley({ cue: 'elem-frost', fallback: FALLBACK.frost, exact: true, body: .95 }, { volume: .65, pitch: .75 }),
  // The Pixel figures: the Bishop has a dagger, and the Queen calls thorn vines.
  dagger: () => playFoley({ cue: 'strike-bishop', fallback: FALLBACK.shotHit, body: .6 }),
  vines: () => playFoley({ cue: 'strike-queen', fallback: FALLBACK.shotHit, body: .6 }),
  decree: () => playFoley({ ...boardFoley.capture, body: .5 }, { volume: 1, pitch: .77 }),
  ram: () => playFoley({ cue: 'ogre-slam', fallback: FALLBACK.ogre }, { volume: .97, pitch: .78 }),
  brace: () => playFoley(boardFoley.shove, { volume: .28, pitch: .86 }),
  paladinSacrifice: () => playFoley(daylightSounds.sacrifice as Foley),
  /** A figure unfolds as its new self. */
  promote: () => playFoley({ cue: 'promote-crown', fallback: FALLBACK.arrive, synthGain: .5, exact: true, gain: .7, pitch: TO_F }),
  /** A lost figure stands on the board again. */
  arrive: () => playFoley({ cue: 'return-gold', fallback: SOUNDS.move, synthGain: 1 / .7, exact: true, gain: .7 }), // without its file (the plugin board): the plain step, as loud as ever
  castle: () => playFoley({ cue: 'land-thump', fallback: FALLBACK.land }, { volume: FEEL_PORT.landThumpVolume * .5, pitch: 1.3 }),
  /** One sole on the stone: the landing of a heavy figure, much softer. */
  footfall: (pitch: number) => playFoley({ cue: 'land-thump', fallback: FALLBACK.land }, { volume: FEEL_PORT.landThumpVolume * .22, pitch }),
  landThump: () => playFoley({ cue: 'land-thump', fallback: FALLBACK.land }, { volume: FEEL_PORT.landThumpVolume }),
  swapWhoosh: () => playFoley(boardFoley.swap),
  kingTopple: () => playFoley(daylightSounds.kingTopple as Foley),
};

/** One hit of a Beast chain: the slash rises by bitePitchStep semitones and biteGainStep in gain per combo step. */
export function playChainHit(comboIndex: number, paper = false): void {
  const step = Math.min(2, Math.max(0, Math.floor(Number.isFinite(comboIndex) ? comboIndex : 0)));
  playFoley(
    { ...boardFoley.chain, exact: true, body: paper ? .49 + .21*step : 0 },
    { pitch: 2 ** (step * FEEL_PORT.beast.bitePitchStep / 12) * cents(20), volume: FEEL_PORT.beast.biteVolume + step * FEEL_PORT.beast.biteGainStep },
  );
}

export function playDaylightSound(name: SoundName, options: SoundOptions = {}): void {
  const source = daylightSounds[name];
  const { volume = 1, pitch } = options;
  if (!enabled || !source || volume <= 0 || hidden()) return;
  if ('ending' in source) {
    playEndingCue(source.ending, { volume, ...(pitch !== undefined && { pitch }) });
    return;
  }
  if ('sample' in source) {
    const sample = source.sample(options);
    if (sample && name === 'mark') playSelection(sample, options);
    else if (sample) playArmour(sample, false, options);
    else if (source.foley) playFoley(source.foley, { pitch: pitch ?? 1, volume });
  } else playFoley(source, { pitch: pitch ?? 1, volume });
}
