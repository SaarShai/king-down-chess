import { clamp, lerp, mulberry32 } from '../lib/math';
/**
 * Warm ending voices for moments 10 to 13 of the locked game-feel mix:
 * mateImpact, kingDown, streakClear, bossIntro and bossDefeat.
 *
 * Uses harmonic tables (PeriodicWave), natural attack/release curves, a low-pass
 * warmth stage, subtle ensemble detune, delayed vibrato, wooden marimba and celesta
 * accents, tuned timpani, cardstock folio bursts and a damped concert hall impulse.
 * Pure Web Audio (BaseAudioContext), so tests and offline renders run directly.
 */
import { FEEL_PORT, type FeelEndingCue } from './papercraft/feel-mix';

export type EndingCue = FeelEndingCue;

interface VoiceOptions {
  /** Pitch multiplier (default 1, or the beat's pitchStep for streakClear). */
  pitch?: number;
  /** Swell duration in seconds (kingDown clamps to 1.2..2.8). */
  dur?: number;
  /** Impact weight 0..1 (used by mateImpact). */
  weight?: number;
}

export interface EndingOptions extends VoiceOptions {
  /** A scene can shape one voice on the existing sound bus, including its release on a skip. */
  mix?: (c: BaseAudioContext, out: AudioNode, t: number) => AudioNode;
  /** Stop calculating reflections beyond the scene's final fade. */
  echoSeconds?: number;
}

const D2 = 73.42, A2 = 110, D3 = 146.83, F3 = 174.61, A3 = 220, D4 = 293.66, FS4 = 369.99, A4 = 440,
  D5 = 587.33, FS5 = 739.99, A5 = 880, D6 = 1174.66, FS6 = 1479.98;

export const ENDING_SPECTRA = {
  horn: [1, 0.62, 0.4, 0.26, 0.16, 0.1, 0.062, 0.038, 0.022, 0.013, 0.008],
  trumpet: [1, 0.82, 0.62, 0.46, 0.33, 0.23, 0.16, 0.11, 0.075, 0.05, 0.034, 0.022, 0.014],
  string: [1, 0.52, 0.36, 0.27, 0.21, 0.17, 0.14, 0.115, 0.095, 0.078, 0.064, 0.052, 0.042, 0.034],
} as const;

type SpectrumName = keyof typeof ENDING_SPECTRA;

/** Loudness trim for each warm ending cue so perceived level matches the board mix. */
export const ENDING_TRIM: Readonly<Record<EndingCue, number>> = {
  mateImpact: 0.33,
  kingDown: 0.62,
  streakClear: 0.86,
  bossIntro: 0.57,
  bossDefeat: 0.83,
};

export const ENDING_CUES: readonly EndingCue[] = ['mateImpact', 'kingDown', 'streakClear', 'bossIntro', 'bossDefeat'];

const top = (c: BaseAudioContext) => c.sampleRate * 0.45;
const nyq = (c: BaseAudioContext) => c.sampleRate * 0.49;

function setTarget(param: AudioParam | undefined, target: number, at: number, tau: number): void {
  if (!param) return;
  if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(target, at, tau);
  else if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(target, at + tau * 3);
  else if (typeof param.setValueAtTime === 'function') param.setValueAtTime(target, at);
}

const NOISE_BUFS = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(c: BaseAudioContext): AudioBuffer {
  let b = NOISE_BUFS.get(c);
  if (!b) {
    const len = Math.max(8, Math.round(c.sampleRate * 2));
    b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 16807) % 2147483647;
      d[i] = seed / 1073741823.5 - 1;
    }
    NOISE_BUFS.set(c, b);
  }
  return b;
}

const WAVES = new WeakMap<BaseAudioContext, Partial<Record<SpectrumName, PeriodicWave>>>();
function wave(c: BaseAudioContext, name: SpectrumName): PeriodicWave | null {
  if (typeof c.createPeriodicWave !== 'function') return null;
  let m = WAVES.get(c);
  if (!m) { m = {}; WAVES.set(c, m); }
  if (!m[name]) {
    const s = ENDING_SPECTRA[name];
    const re = new Float32Array(s.length + 1), im = new Float32Array(s.length + 1);
    s.forEach((a, i) => { im[i + 1] = a; });
    m[name] = c.createPeriodicWave(re, im);
  }
  return m[name] ?? null;
}

function applyWave(c: BaseAudioContext, o: OscillatorNode, name: SpectrumName): void {
  const w = wave(c, name);
  if (w && typeof o.setPeriodicWave === 'function') o.setPeriodicWave(w);
  else o.type = 'triangle';
}

function env(c: BaseAudioContext, out: AudioNode, t: number, dur: number, peak: number, attack?: number): GainNode {
  const g = c.createGain(), p = Math.max(0.0002, peak);
  g.gain.setValueAtTime(0.0001, Math.max(0, t - 0.001));
  g.gain.setValueAtTime(0.0001, t);
  if (attack === undefined) g.gain.exponentialRampToValueAtTime(p, t + 0.004);
  else g.gain.linearRampToValueAtTime(p, t + Math.max(0.001, attack));
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, (attack ?? 0.004) + 0.01));
  g.connect(out);
  return g;
}

function shape(c: BaseAudioContext, out: AudioNode, t: number, { a = 0.06, hold = 0.3, r = 0.5, peak = 0.2 }): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  setTarget(g.gain, Math.max(0.0002, peak), t, Math.max(0.002, a / 3));
  setTarget(g.gain, 0, t + a + hold, Math.max(0.01, r / 4.6));
  g.connect(out);
  return g;
}

function tone(
  c: BaseAudioContext, out: AudioNode, t: number,
  { f = 220, f1, dur = 0.12, g = 0.3, type = 'sine' as OscillatorType, a }: { f?: number; f1?: number; dur?: number; g?: number; type?: OscillatorType; a?: number },
): void {
  const cap = nyq(c);
  const f0 = Math.min(cap, f);
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== undefined && f1 !== f) o.frequency.exponentialRampToValueAtTime(Math.max(1, Math.min(cap, f1)), t + dur);
  o.connect(env(c, out, t, dur, g, a));
  o.start(t);
  o.stop(t + dur + 0.03);
}

function noise(
  c: BaseAudioContext, out: AudioNode, t: number,
  { type = 'bandpass' as BiquadFilterType, f = 1000, f1, q = 1, dur = 0.08, g = 0.3, a, off = 0 }: {
    type?: BiquadFilterType; f?: number; f1?: number; q?: number; dur?: number; g?: number; a?: number; off?: number;
  },
): void {
  const cap = nyq(c);
  const f0 = Math.min(cap, f);
  const s = c.createBufferSource();
  s.buffer = noiseBuffer(c);
  s.loop = true;
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.Q.value = q;
  fl.frequency.setValueAtTime(f0, t);
  if (f1 !== undefined && f1 !== f) fl.frequency.exponentialRampToValueAtTime(Math.max(10, Math.min(cap, f1)), t + dur);
  s.connect(fl);
  fl.connect(env(c, out, t, dur, g, a));
  s.start(t, off % 1.9);
  s.stop(t + dur + 0.03);
}

function paper(
  c: BaseAudioContext, out: AudioNode, t: number,
  { size = 0.4, up = true, bright = 1, g = 0.4, seed = 1 }: { size?: number; up?: boolean; bright?: number; g?: number; seed?: number },
): void {
  const rnd = mulberry32(Math.round(seed * 9973) + Math.round(size * 100));
  const T = lerp(0.096, 0.23, Math.pow(size, 1.4));
  const bed = 1750 * bright * (1.15 - 0.3 * size);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = Math.min(nyq(c), 390 * Math.sqrt(bright)); hp.connect(out);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(nyq(c), 2600 * bright); lp.Q.value = 0.6; lp.connect(hp);
  noise(c, lp, t, { type: 'bandpass', f: bed, q: 0.5, dur: T, g: g * (up ? 0.5 : 0.36), a: up ? 0.0032 : 0.0056, off: rnd() });
  noise(c, lp, t, { type: 'bandpass', f: 1100 * Math.sqrt(bright), q: 0.75, dur: T * 0.8, g: g * (up ? 0.3 : 0.18), a: up ? 0.016 : 0.03, off: rnd() });
  const n = Math.round(lerp(5, 13, size) * (up ? 1 : 0.6));
  for (let i = 0; i < n; i++) {
    const res = [1350, 2750, 4900][i % 3] * bright * (0.94 + rnd() * 0.12);
    noise(c, lp, t + 0.001 + rnd() * T * 0.62, { type: 'bandpass', f: res, q: 1.8, dur: 0.008 + rnd() * 0.012, g: g * (0.2 + rnd() * 0.3), a: 0.001, off: rnd() });
  }
  if (size > 0.3) {
    const k = Math.pow((size - 0.3) / 0.7, 1.4);
    tone(c, out, t + T * (up ? 0.45 : 0.55), { f: 190, f1: 120, dur: 0.07, g: g * 0.5 * k, a: 0.003 });
  }
}

function warm(c: BaseAudioContext, out: AudioNode, hz = 7200, q = 0.5): AudioNode {
  try {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(hz, nyq(c));
    f.Q.value = q;
    f.connect(out);
    return f;
  } catch { return out; }
}

/** Brass section note: three detuned harmonic-table voices, lip scoop, breath and delayed vibrato. */
function horn(
  c: BaseAudioContext, out: AudioNode, t: number,
  { f, dur = 0.8, g = 0.1, a = 0.07, r = 0.5, bright = 1600, kind = 'horn' as SpectrumName, voices = 3, spread = 7, scoop = 28, vib = 4.8 }: {
    f: number; dur?: number; g?: number; a?: number; r?: number; bright?: number; kind?: SpectrumName; voices?: number; spread?: number; scoop?: number; vib?: number;
  },
): void {
  if (f > top(c)) return;
  const hold = Math.max(0.01, dur - a), end = t + a + hold + r * 1.4 + 0.05;
  const envNode = shape(c, out, t, { a, hold, r, peak: g });
  const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 850; pk.Q.value = 0.9;
  if (pk.gain) pk.gain.value = 2.5;
  pk.connect(envNode);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4; lp.connect(pk);
  const b = Math.min(bright, top(c));
  lp.frequency.setValueAtTime(Math.min(top(c), f * 1.2), t);
  setTarget(lp.frequency, b, t, Math.max(0.005, a / 2));
  setTarget(lp.frequency, b * 0.65, t + a + 0.1, 0.4);
  const lfo = c.createOscillator(), lg = c.createGain();
  lfo.type = 'sine'; lfo.frequency.value = vib;
  lg.gain.setValueAtTime(0, t);
  lg.gain.setValueAtTime(0, t + Math.min(0.3, dur * 0.5));
  lg.gain.linearRampToValueAtTime(f * 0.0035, t + Math.max(Math.min(dur, 0.8), Math.min(0.3, dur * 0.5) + 0.01));
  lfo.connect(lg); lfo.start(t); lfo.stop(end);
  for (let i = 0; i < voices; i++) {
    const o = c.createOscillator(), og = c.createGain();
    const det = voices === 1 ? 0 : ((i / (voices - 1)) * 2 - 1) * spread;
    applyWave(c, o, kind);
    o.frequency.value = f;
    if (o.detune) {
      o.detune.setValueAtTime(det - scoop, t);
      setTarget(o.detune, det, t, 0.025);
    }
    try { lg.connect(o.frequency); } catch { /* minimal mock AudioParam */ }
    og.gain.value = 1 / voices;
    o.connect(og); og.connect(lp); o.start(t); o.stop(end);
  }
  noise(c, lp, t, { type: 'bandpass', f: Math.min(top(c), f * 2.5), q: 1.2, dur: 0.09, g: 0.5, a: 0.012 });
}

/** Celesta / vibraphone chime: near-harmonic partials in slowly beating pairs, soft mallet, warm filter. */
function bell(
  c: BaseAudioContext, out: AudioNode, t: number,
  { f, g = 0.05, dur = 1.4, bright = 5200, mallet = 0.4 }: { f: number; g?: number; dur?: number; bright?: number; mallet?: number },
): void {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(bright, top(c)); lp.Q.value = 0.3; lp.connect(out);
  const partials: readonly [number, number, number][] = [[1, 1, 1], [2, 0.32, 0.55], [3, 0.1, 0.3], [4.16, 0.06, 0.18], [5.43, 0.03, 0.12]];
  partials.forEach(([ratio, amp, life], i) => {
    const ff = f * ratio;
    if (ff > top(c)) return;
    for (const beat of [-0.35, 0.35]) {
      const o = c.createOscillator(), e = c.createGain(), L = dur * life;
      o.type = 'sine'; o.frequency.value = ff + beat * (1 + i * 0.4);
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(g * amp * 0.5, t + 0.003 + 0.002 * i);
      setTarget(e.gain, 0, t + 0.005 + 0.002 * i, Math.max(0.01, L / 5));
      o.connect(e); e.connect(lp); o.start(t); o.stop(t + L * 1.1 + 0.06);
    }
  });
  if (mallet > 0) noise(c, lp, t, { type: 'bandpass', f: Math.min(top(c), f * 4), q: 0.8, dur: 0.012, g: g * mallet, a: 0.001 });
}

/** Marimba bar: tuned wood ratios 1 : 3.93 : 9.2 with a felt mallet tick. */
function wood(c: BaseAudioContext, out: AudioNode, t: number, { f, g = 0.08, dur = 0.7 }: { f: number; g?: number; dur?: number }): void {
  const modes: readonly [number, number, number][] = [[1, 1, 1], [3.93, 0.26, 0.22], [9.2, 0.06, 0.07]];
  modes.forEach(([ratio, amp, life]) => {
    const ff = f * ratio;
    if (ff > top(c)) return;
    const o = c.createOscillator(), e = c.createGain(), L = dur * life;
    o.type = 'sine'; o.frequency.value = ff;
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(g * amp, t + 0.002);
    setTarget(e.gain, 0, t + 0.003, Math.max(0.006, L / 5));
    o.connect(e); e.connect(out); o.start(t); o.stop(t + L * 1.1 + 0.05);
  });
  noise(c, out, t, { type: 'bandpass', f: Math.min(top(c), f * 2), q: 1.5, dur: 0.01, g: g * 0.35, a: 0.001 });
}

/** Tuned timpani: drum modes with pitch settle and felt-and-skin noise. */
function timp(c: BaseAudioContext, out: AudioNode, t: number, { f = D2, g = 0.3, dur = 1.1 }: { f?: number; g?: number; dur?: number }): void {
  const modes: readonly [number, number, number][] = [[1, 1, 1], [1.5, 0.45, 0.6], [1.99, 0.28, 0.45], [2.44, 0.14, 0.3]];
  modes.forEach(([ratio, amp, life]) => {
    const o = c.createOscillator(), e = c.createGain(), L = dur * life, ff = f * ratio;
    o.type = 'sine';
    o.frequency.setValueAtTime(ff * 1.03, t);
    setTarget(o.frequency, ff, t, 0.04);
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(g * amp, t + 0.004);
    setTarget(e.gain, 0, t + 0.006, Math.max(0.01, L / 5));
    o.connect(e); e.connect(out); o.start(t); o.stop(t + L * 1.1 + 0.05);
  });
  noise(c, out, t, { type: 'lowpass', f: 1400, f1: 300, q: 0.7, dur: 0.18, g: g * 0.35, a: 0.003 });
}

/** String section bed: four detuned voices per note from a string harmonic table, slow bow attack, gentle vibrato. */
function strings(
  c: BaseAudioContext, out: AudioNode, t: number,
  { freqs, dur = 1.6, g = 0.03, a = 0.35, r = 1.0, bright = 2400 }: { freqs: readonly number[]; dur?: number; g?: number; a?: number; r?: number; bright?: number },
): void {
  const envNode = shape(c, out, t, { a, hold: Math.max(0.01, dur - a), r, peak: g });
  const end = t + dur + r * 1.4 + 0.05;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(bright, top(c)); lp.Q.value = 0.3; lp.connect(envNode);
  const lfo = c.createOscillator(), lg = c.createGain();
  lfo.frequency.value = 5.3; lg.gain.value = 6; lfo.connect(lg); lfo.start(t); lfo.stop(end);
  for (const f of freqs) {
    if (f > top(c)) continue;
    for (const det of [-8, -2.5, 3, 9]) {
      const o = c.createOscillator(), og = c.createGain();
      applyWave(c, o, 'string');
      o.frequency.value = f;
      if (o.detune) {
        o.detune.value = det;
        try { lg.connect(o.detune); } catch { /* minimal mock AudioParam */ }
      }
      og.gain.value = 0.25;
      o.connect(og); og.connect(lp); o.start(t); o.stop(end);
    }
  }
}

/** Damped concert hall impulse: early reflections followed by a darkening diffuse tail. */
const IRS = new WeakMap<BaseAudioContext, Record<string, AudioBuffer>>();
/** Checkmate can prepare the same impulse in small slices before a cue. */
export function* prepareHall(c: BaseAudioContext, len: number, echoSeconds = len) {
  if (typeof c.createConvolver !== 'function') return null;
  try {
    let m = IRS.get(c);
    if (!m) { m = {}; IRS.set(c, m); }
    const span = clamp(echoSeconds, .1, len);
    const key = len + '/' + span;
    if (!m[key]) {
      const sr = c.sampleRate, n = Math.max(8, Math.round(sr * span)), ir = c.createBuffer(2, n, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let seed = 11 + ch * 7, lp = 0;
        for (let i = 0; i < n; i++) {
          if (i && !(i & 4095)) yield;
          seed = (seed * 16807) % 2147483647;
          const x = i / sr, ns = seed / 1073741823.5 - 1, k = Math.min(0.97, 0.15 + (x / len) * 0.9);
          lp = lp * k + ns * (1 - k);
          d[i] = lp * Math.exp((-6.9 * x) / len) * (x < 0.012 ? x / 0.012 : 1);
        }
        const early: readonly [number, number][] = [[0.011, 0.5], [0.019, -0.38], [0.027, 0.3], [0.038, -0.24], [0.049, 0.2], [0.061, -0.15]];
        early.forEach(([s, gn], j) => {
          const idx = Math.round((s + (ch ? 0.0023 * (j % 3) : 0)) * sr);
          if (idx < n) d[idx] += gn * 0.08;
        });
      }
      m[key] ??= ir;
    }
    return m[key];
  } catch { return null; }
}
// Setting the impulse also builds the convolution filters. A camera move can
// prepare one unconnected node per room before the exact frame of the hit.
const prepared = new WeakMap<AudioBuffer, ConvolverNode>();
export function prepareEcho(c: BaseAudioContext, impulse: AudioBuffer) {
  if (prepared.has(impulse)) return;
  const node = c.createConvolver();
  node.normalize = true; node.buffer = impulse;
  prepared.set(impulse, node);
}
function hall(c: BaseAudioContext, out: AudioNode, { len, wet, echoSeconds = len }: { len: number; wet: number; echoSeconds?: number }): AudioNode {
  try {
    const prepare = prepareHall(c, len, echoSeconds);
    let step = prepare.next();
    while (!step.done) step = prepare.next();
    if (!step.value) return out;
    prepareEcho(c, step.value);
    const inp = c.createGain(), cv = prepared.get(step.value)!, wg = c.createGain();
    // The convolver normalizes by mean power. Compensate for the shorter averaging window.
    prepared.delete(step.value); wg.gain.value = wet * Math.sqrt(len / clamp(echoSeconds, .1, len));
    inp.connect(out); inp.connect(cv); cv.connect(wg); wg.connect(out);
    return inp;
  } catch { return out; }
}

type VoiceFn = (c: BaseAudioContext, out: AudioNode, t: number, o: Required<VoiceOptions> & Pick<EndingOptions, 'echoSeconds'>) => void;

export const WARM_ENDING_VOICES: Readonly<Record<EndingCue, VoiceFn>> = {
  /** The final blow of checkmate: timpani, folio burst, short warm brass chord and low celesta ring. */
  mateImpact: (c, out, t, o) => {
    const p = o.pitch, bus = hall(c, warm(c, out), { len: 2.4, wet: 0.28, echoSeconds: o.echoSeconds });
    timp(c, bus, t, { f: D2 * p, g: 0.32 + 0.1 * o.weight, dur: 1.2 });
    paper(c, out, t + 0.003, { size: 1, up: false, bright: p, g: 0.42, seed: 67 });
    noise(c, out, t, { type: 'bandpass', f: 1500 * p, q: 2, dur: 0.05, g: 0.16, a: 0.002 });
    horn(c, bus, t + 0.01, { f: D3 * p, dur: 0.45, g: 0.1, a: 0.03, r: 0.5, bright: 1100 });
    horn(c, bus, t + 0.01, { f: A3 * p, dur: 0.45, g: 0.07, a: 0.03, r: 0.5, bright: 1100 });
    bell(c, bus, t + 0.01, { f: D4 * p, g: 0.07, dur: 1.6, bright: 3500 });
  },

  /** Checkmate win swell: timpani, folio burst, trumpet+marimba fanfare D F# A, held D major brass/strings and celesta. */
  kingDown: (c, out, t, o) => {
    const p = o.pitch, T = clamp(o.dur, 1.2, 2.8), u = T / 2.4, h = 0.5 * u;
    const bus = hall(c, warm(c, out), { len: 3.2, wet: 0.32, echoSeconds: o.echoSeconds });
    timp(c, bus, t, { f: D2 * p, g: 0.24, dur: 1.0 });
    paper(c, out, t, { size: 0.9, up: true, bright: 1.1, g: 0.3, seed: 71 });
    [D4, FS4, A4].forEach((f, i) => {
      const at = t + 0.16 * u * i;
      horn(c, bus, at, { f: f * p, dur: 0.16 * u + 0.06, g: 0.15, a: 0.025, r: 0.22, bright: 2600, kind: 'trumpet' });
      wood(c, bus, at, { f: f * 2 * p, g: 0.07, dur: 0.6 });
    });
    timp(c, bus, t + h, { f: D2 * p, g: 0.3, dur: 1.5 });
    [D3, A3, D4, FS4].forEach((f, i) => horn(c, bus, t + h + 0.02 * i, { f: f * p, dur: T - h, g: 0.085, a: 0.12 * u, r: 0.9 * u, bright: 1500 }));
    horn(c, bus, t + h, { f: D5 * p, dur: T - h - 0.2 * u, g: 0.06, a: 0.06, r: 0.6 * u, bright: 2400, kind: 'trumpet' });
    strings(c, bus, t + h, { freqs: [D3 * p, A3 * p, D4 * p, FS4 * p, A4 * p], dur: T - h, g: 0.05, a: 0.35 * u, r: 1.0 });
    [D5, FS5, A5, D6, A5, D6].forEach((f, i) => bell(c, bus, t + h + 0.05 + 0.11 * u * i, { f: f * p, g: 0.045, dur: 1.6 + 0.6 * u }));
    [0.4, 0.65, 0.9].forEach((x, i) => paper(c, out, t + x * T, { size: 0.4, up: i % 2 === 0, bright: 1.2, g: 0.12, seed: 73 + i }));
    [D5, D6].forEach(f => bell(c, bus, t + T - 0.25 * u, { f: f * p, g: 0.055, dur: 2.0 }));
    wood(c, bus, t + T - 0.25 * u, { f: D5 * p, g: 0.06, dur: 0.8 });
  },

  /** Daily Puzzle set complete: rising marimba run with soft trumpet, then string and horn chord under celesta. */
  streakClear: (c, out, t, o) => {
    const p = o.pitch, bus = hall(c, warm(c, out), { len: 2.8, wet: 0.3 });
    timp(c, bus, t, { f: 82 * p, g: 0.18, dur: 0.8 });
    [D5, FS5, A5, D6].forEach((f, i) => {
      const at = t + 0.12 * i;
      wood(c, bus, at, { f: f * p, g: 0.11, dur: 0.7 });
      horn(c, bus, at, { f: (f / 2) * p, dur: 0.16, g: 0.07, a: 0.02, r: 0.12, bright: 2400, kind: 'trumpet' });
    });
    timp(c, bus, t + 0.48, { f: 98 * p, g: 0.2, dur: 1.1 });
    strings(c, bus, t + 0.48, { freqs: [D4 * p, FS4 * p, A4 * p, D5 * p], dur: 1.4, g: 0.045, a: 0.12, r: 0.9 });
    [D4, FS4, A4].forEach(f => horn(c, bus, t + 0.48, { f: f * p, dur: 1.3, g: 0.055, a: 0.06, r: 0.7, bright: 1600 }));
    [D5, FS5, A5, D6, FS6].forEach((f, i) => bell(c, bus, t + 0.5 + 0.07 * i, { f: f * p, g: 0.045, dur: 1.8 }));
    [0.05, 0.3, 0.55, 0.8].forEach((dt, i) => paper(c, out, t + dt, { size: 0.35, up: true, bright: 1.2, g: 0.14, seed: 77 + i }));
    [A5, D6].forEach(f => bell(c, bus, t + 1.45, { f: f * p, g: 0.045, dur: 1.6 }));
    wood(c, bus, t + 1.45, { f: D6 * p, g: 0.05, dur: 0.6 });
  },

  /** Gauntlet boss intro: low timpani, folio banner, dark horns and low strings in D minor, deep tubular bell. */
  bossIntro: (c, out, t, o) => {
    const p = o.pitch, bus = hall(c, warm(c, out, 5200), { len: 3.4, wet: 0.34 });
    timp(c, bus, t, { f: 55 * p, g: 0.36, dur: 1.4 });
    [0.0, 0.14, 0.3].forEach((dt, i) => paper(c, out, t + dt, { size: 0.7 + 0.15 * i, up: true, bright: 0.85, g: 0.18, seed: 81 + i }));
    horn(c, bus, t + 0.03, { f: D2 * 2 * p, dur: 1.8, g: 0.09, a: 0.3, r: 0.7, bright: 800 });
    horn(c, bus, t + 0.03, { f: A2 * p, dur: 1.8, g: 0.06, a: 0.32, r: 0.7, bright: 800 });
    strings(c, bus, t + 0.03, { freqs: [D2 * p, A2 * p], dur: 1.8, g: 0.05, a: 0.4, r: 0.8, bright: 900 });
    timp(c, bus, t + 0.7, { f: 62 * p, g: 0.28, dur: 0.9 });
    timp(c, bus, t + 0.95, { f: 62 * p, g: 0.32, dur: 1.2 });
    horn(c, bus, t + 0.95, { f: D3 * p, dur: 1.2, g: 0.075, a: 0.05, r: 0.7, bright: 1200 });
    horn(c, bus, t + 0.95, { f: F3 * p, dur: 1.2, g: 0.055, a: 0.05, r: 0.7, bright: 1200 });
    strings(c, bus, t + 0.95, { freqs: [D3 * p, F3 * p, A3 * p], dur: 1.2, g: 0.04, a: 0.15, r: 0.8, bright: 1400 });
    bell(c, bus, t + 0.95, { f: D3 * p, g: 0.09, dur: 2.4, bright: 2200, mallet: 0.2 });
    timp(c, bus, t + 1.9, { f: 55 * p, g: 0.28, dur: 1.3 });
    // A phone speaker drops the drums and low horns: a wooden knock on each drum beat and the D minor chord above them.
    for (const [dt, f, g] of [[0, D5, 0.2], [0.7, A4, 0.14], [0.95, D5, 0.2], [1.9, D5, 0.17]] as const) wood(c, bus, t + dt, { f: f * p, g, dur: 0.6 });
    for (const [f, g] of [[D4, 0.09], [F3 * 2, 0.06], [A4, 0.075]] as const) horn(c, bus, t + 0.95, { f: f * p, dur: 1.1, g, a: 0.05, r: 0.6, bright: 2400 });
    bell(c, bus, t + 1.9, { f: D2 * 2 * p, g: 0.08, dur: 1.8, bright: 1800, mallet: 0.2 });
  },

  /** Gauntlet boss defeat: rising trumpet call, then the biggest D major brass, string and celesta swell. */
  bossDefeat: (c, out, t, o) => {
    const p = o.pitch, bus = hall(c, warm(c, out), { len: 3.4, wet: 0.32 });
    timp(c, bus, t, { f: 70 * p, g: 0.28, dur: 1.0 });
    paper(c, out, t, { size: 1, up: false, bright: 1, g: 0.32, seed: 85 });
    [A3, D4, FS4, A4].forEach((f, i) => {
      const at = t + 0.2 + 0.14 * i;
      horn(c, bus, at, { f: f * p, dur: 0.18, g: 0.14, a: 0.02, r: 0.14, bright: 2500, kind: 'trumpet' });
      wood(c, bus, at, { f: f * 2 * p, g: 0.06, dur: 0.6 });
    });
    timp(c, bus, t + 0.76, { f: 82 * p, g: 0.3, dur: 1.5 });
    [D3, A3, D4, FS4, A4].forEach((f, i) => horn(c, bus, t + 0.76 + 0.02 * i, { f: f * p, dur: 1.8, g: 0.07, a: 0.15, r: 0.9, bright: 1600 }));
    horn(c, bus, t + 0.76, { f: D5 * p, dur: 1.3, g: 0.06, a: 0.06, r: 0.6, bright: 2600, kind: 'trumpet' });
    strings(c, bus, t + 0.76, { freqs: [D3 * p, A3 * p, D4 * p, FS4 * p, A4 * p, D5 * p], dur: 1.8, g: 0.05, a: 0.3, r: 1.0 });
    [D5, FS5, A5, D6, A5, D6, FS6].forEach((f, i) => bell(c, bus, t + 0.8 + 0.09 * i, { f: f * p, g: 0.04, dur: 1.9 }));
    [0.3, 0.7, 1.1, 1.5].forEach((dt, i) => paper(c, out, t + dt, { size: 0.4, up: i % 2 === 0, bright: 1.2, g: 0.12, seed: 87 + i }));
    timp(c, bus, t + 2.1, { f: D2 * p, g: 0.26, dur: 1.4 });
    [D5, FS5, D6].forEach(f => bell(c, bus, t + 2.12, { f: f * p, g: 0.05, dur: 2.0 }));
    wood(c, bus, t + 2.12, { f: D5 * p, g: 0.06, dur: 0.8 });
  },
};

/** Default options for each ending cue from the locked mix. */
export const ENDING_DEFAULTS: Readonly<Record<EndingCue, Required<VoiceOptions> & { volume: number }>> = {
  // Written in D; three semitones up they end a match in F, the key of its music.
  mateImpact: { pitch: 2 ** (3 / 12), dur: 1.2, weight: FEEL_PORT.endings.mateImpact.weight, volume: FEEL_PORT.endings.mateImpact.volume },
  kingDown: { pitch: 2 ** (3 / 12), dur: FEEL_PORT.endings.kingDown.dur, weight: 0.5, volume: FEEL_PORT.endings.kingDown.volume },
  streakClear: { pitch: FEEL_PORT.endings.streakClear.pitch, dur: 1.8, weight: 0.5, volume: FEEL_PORT.endings.streakClear.volume },
  bossIntro: { pitch: 1, dur: FEEL_PORT.endings.bossIntro.dur, weight: 0.8, volume: FEEL_PORT.endings.bossIntro.volume },
  bossDefeat: { pitch: 1, dur: FEEL_PORT.endings.bossDefeat.dur, weight: 0.5, volume: FEEL_PORT.endings.bossDefeat.volume },
};

/** Render one trimmed warm ending cue onto (context, out, startTime). */
export function renderWarmEnding(c: BaseAudioContext, out: AudioNode, t: number, cue: EndingCue, options: EndingOptions = {}): void {
  const def = ENDING_DEFAULTS[cue];
  const g = c.createGain();
  g.gain.value = ENDING_TRIM[cue];
  g.connect(options.mix?.(c, out, t) ?? out);
  // The close-up adds its own stone and rim (options.mix). Without it, a phone keeps little of this blow: add a knock and a horn.
  if (cue === 'mateImpact' && !options.mix) {
    const p = options.pitch ?? def.pitch;
    wood(c, g, t, { f: D5 * p, g: 0.3, dur: 0.5 });
    for (const [f, level] of [[D4, 0.1], [A4, 0.1]] as const) horn(c, g, t + 0.01, { f: f * p, dur: 0.35, g: level, a: 0.02, r: 0.4, bright: 2600 });
  }
  WARM_ENDING_VOICES[cue](c, g, t, {
    pitch: options.pitch ?? def.pitch,
    dur: options.dur ?? def.dur,
    weight: options.weight ?? def.weight,
    echoSeconds: options.echoSeconds,
  });
}
