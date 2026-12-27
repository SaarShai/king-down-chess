// The Pixel drawings own the clock. Never use a timer to play a late impact after a skip.
import { slowLink } from '../slow-link';
import { getSharedAudioContext, hasSharedAudioContext } from '../audio-context';
import { isSoundEnabled, onSoundChange, onSpeech, soundOutput, tellEffect } from '../sfx';

const file = '/audio/pixel-v1.bin';
type Cue = [ms: number, name: string, gain: number];
interface Track { end: number; hit?: number; voice?: number; loud: [number, number][]; events: Cue[] }
interface Index {
  tracks: Record<string, Track>;
  files: Record<string, { db: number; takes: [bytes: number, mark: number][] }>;
}
interface Take { buffer: AudioBuffer; mark: number }
interface Sample { db: number; takes: Take[]; last?: number }
interface Bank { tracks: Index['tracks']; samples: Map<string, Sample> }

export async function decodeMovements(ctx: BaseAudioContext, bytes: ArrayBuffer, signal?: AbortSignal): Promise<Bank> {
  const end = 4 + new DataView(bytes).getUint32(0);
  const index: Index = JSON.parse(new TextDecoder().decode(bytes.slice(4, end)));
  const samples = new Map<string, Sample>();
  let at = end;
  // Bound the number of simultaneous decodes. A malformed or incomplete download leaves the old cues in place.
  const entries = Object.entries(index.files);
  async function decode() {
    for (let entry; (entry = entries.shift());) {
      const [name, { db, takes }] = entry;
      const parts = takes.map(([size, mark]) => {
        const start = at;
        at += size;
        return { bytes: bytes.slice(start, at), mark };
      });
      const decoded: Take[] = [];
      for (const part of parts) {
        signal?.throwIfAborted();
        decoded.push({ buffer: await ctx.decodeAudioData(part.bytes), mark: part.mark });
      }
      samples.set(name, { db, takes: decoded });
    }
  }
  await Promise.all([decode(), decode(), decode()]);
  if (at !== bytes.byteLength) throw Error('Incomplete movement sounds');
  return { tracks: index.tracks, samples };
}

let bank: Bank | undefined, loading: Promise<void> | undefined, retry = 0;
const audible = () => isSoundEnabled() && !document.hidden;
let bound = false, active: AbortController | undefined;
export function warmMovements(): Promise<void> | undefined {
  if (bank || loading || slowLink() || !audible() || !hasSharedAudioContext() || performance.now() < retry) return loading;
  if (!bound) {
    bound = true;
    onSoundChange(on => { if (!on) silence(); });
    listenForSpeech();
    document.addEventListener('visibilitychange', () => { if (document.hidden) silence(); });
  }
  const ctx = getSharedAudioContext()!;
  const request = active = new AbortController(), { signal } = request;
  const timer = setTimeout(() => request.abort(), 15000);
  loading = (async () => {
    try {
      const response = await fetch(file, { signal });
      if (!response.ok) throw Error('Movement sounds unavailable');
      const bytes = await response.arrayBuffer();
      if (signal.aborted || !audible()) return;
      const decoded = await decodeMovements(ctx, bytes, signal);
      if (!signal.aborted && audible()) bank = decoded;
    } catch { if (active === request) retry = performance.now() + 30000; }
    finally { clearTimeout(timer); }
  })().finally(() => {
    if (active === request) { active = undefined; loading = undefined; }
  });
  return loading;
}

const playing = new Set<AudioBufferSourceNode>();
let generation = 0, speakingUntil = 0;
function silence() {
  active?.abort();
  active = loading = undefined;
  generation++;
  for (const source of playing) source.stop();
  playing.clear();
}

// Speech already in progress also wins over a new blow. Never duck the voice to make the effect louder.
const buses = new WeakMap<AudioContext, GainNode>();
function duck(ctx: AudioContext, gain: AudioParam) {
  const now = ctx.currentTime, until = now + Math.max(0, speakingUntil - performance.now()) / 1000;
  gain.cancelScheduledValues(now);
  const level = until > now ? 10 ** (-7 / 20) : 1;
  gain.setValueAtTime(level, now);
  gain.setValueAtTime(level, until);
  gain.linearRampToValueAtTime(1, until + .07);
}
function speech(seconds: number) {
  speakingUntil = performance.now() + seconds * 1000;
  const ctx = hasSharedAudioContext() && getSharedAudioContext();
  const bus = ctx && buses.get(ctx);
  if (ctx && bus) duck(ctx, bus.gain);
}
let hearsSpeech = false;
export function listenForSpeech() {
  if (!hearsSpeech) { onSpeech(speech); hearsSpeech = true; }
}
export function movementOutput(ctx: AudioContext) {
  listenForSpeech();
  let bus = buses.get(ctx);
  if (!bus) {
    bus = ctx.createGain();
    bus.connect(soundOutput(ctx));
    buses.set(ctx, bus);
    duck(ctx, bus.gain);
  }
  return bus;
}

export function movementReady() { return !!bank && audible() && getSharedAudioContext()?.state === 'running'; }

/** The time left until the mark is in real ms. The recording always plays at its own pitch.
 * If the first frame starts part way through the lead-in, seek by exactly the missing amount. */
function play(name: string, [ms, sound, db]: Cue, left: number, frame: number, instant: boolean, roll: number, sources: Set<AudioBufferSourceNode>) {
  const sample = bank!.samples.get(sound)!;
  const ctx = getSharedAudioContext();
  if (!ctx || ctx.state !== 'running') return left <= 0;
  const { takes, last } = sample;
  if (left > Math.max(...takes.map(t => t.mark))) return false;
  const i = last === undefined ? Math.floor(roll * 3) : (last + 1 + Math.floor(roll * 2)) % 3;
  const { buffer, mark } = takes[i];
  // Wait for the real contact callback if the lead-in is shorter than one frame.
  // A painting can hold just before contact while the board resolves the blow.
  if (left > mark || left > 0 && mark <= 1000 / 60 && ms === bank!.tracks[name].hit) return false;
  const volume = 10 ** (db / 20), offset = Math.max(0, mark - Math.max(0, left));
  try {
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain).connect(movementOutput(ctx));
    source.onended = () => { sources.delete(source); playing.delete(source); gain.disconnect(); };
    const start = ctx.currentTime;
    source.start(start, offset / 1000);
    sample.last = i;
    playing.add(source); sources.add(source);
    if (instant || sample.db + db > -24 || sound === 'light-oath') {
      tellEffect(Math.max(.26, (mark - offset) / 1000 + .16), sound === 'light-oath' ? 'paladin-sacrifice' : sound);
    }
    const log = (globalThis as { __kdAudioLog?: unknown }).__kdAudioLog;
    if (Array.isArray(log)) log.push({ tMs: performance.now(), kind: 'movement', cue: sound, file, pitch: 1, volume,
      name, ms, frame, take: i + 1, start, mark, offset, instant, left });
  } catch { /* A closed or interrupted context never stops a move. */ }
  return true;
}

export type EventFilter = (sound: string, ms: number) => boolean;
/** One instance per appearance, including each bite of a chain. Advancing the same frame twice is harmless. */
export function movementTrack(name: string, filter?: EventFilter) {
  const track = bank?.tracks[name];
  if (!track || !movementReady()) return;
  const events = track.events.filter(([ms, sound]) => sound !== 'card-show' && (!filter || filter(sound, ms)));
  if (!events.length) return;
  // Keep a draw for the entire approach. Re-rolling every frame would favour longer lead-ins.
  const rolls = new Map(events.map(cue => [cue, Math.random()]));
  const sources = new Set<AudioBufferSourceNode>();
  const own = generation;
  const clear = Math.max(track.voice ?? 0, ...track.loud.map(([, to]) => to));
  return {
    hit: track.hit, end: track.end,
    cancel() {
      events.length = 0;
      for (const source of sources) if (playing.delete(source)) source.stop();
      sources.clear();
    },
    omit(sound: string) {
      for (let i = events.length - 1; i >= 0; --i) if (events[i][1] === sound) events.splice(i, 1);
    },
    /** Milliseconds on the drawing's clock. Pace is real milliseconds per drawing millisecond. */
    frame(ms: number, pace: number) {
      if (generation !== own || !audible()) return false;
      if (ms < clear) tellEffect(Math.min(.12, (clear - ms) * pace / 1000), name);
      for (let i = events.length - 1; i >= 0; --i) {
        const cue = events[i];
        if (play(name, cue, (cue[0] - ms) * pace, ms, false, rolls.get(cue)!, sources)) events.splice(i, 1);
      }
      return !!events.length || ms < clear;
    },
    /** With no drawings the result appears now. One mark, without piling up the whole film in one frame. */
    result() {
      if (generation !== own || !audible() || !events.length) return;
      const event = events.find(([ms]) => ms === track.hit) ?? events.reduce((a, b) => {
        const level = ([, id, db]: Cue) => bank!.samples.get(id)!.db + db;
        return level(b) > level(a) ? b : a;
      });
      if (event) play(name, event, 0, event[0], true, rolls.get(event)!, sources);
      events.length = 0;
    },
  };
}

/** Short phone gesture. The card leaves at the first pose. It either opens or turns into its effect. */
export function shortCardSound(reveal = false) {
  const flight = movementTrack('card-march', cue => cue === 'card-lift' || !reveal && cue === 'card-peel');
  if (!flight) return;
  flight.frame(166.7, 1);
  return () => flight.frame(reveal ? 766.7 : 1050, 1);
}
