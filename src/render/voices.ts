import { A, K, O, P, colorOf, typeOf, type Color, type KingName } from '../rules/engine';
import type { DramaMove } from '../interface/play/drama';
import { getSharedAudioContext, traceAudio } from './audio-context';
import { isSoundEnabled, onAccent, soundOutput, stopSelection } from './sfx';

// Ship only the selected set. The alternate recordings have a console- prefix.
const VOICE_SET: 'clean' | 'console' = 'clean';
const file = (id: string) => '/audio/voices/' + (VOICE_SET === 'clean' ? '' : 'console-') + id + '.mp3';
const roles: Partial<Record<number, string>> = { [P]: 'pawn', [O]: 'ogre', [A]: 'archer' };
const lines = ['tap-1', 'tap-2', 'tap-3', 'joke-1', 'joke-2'];
const role = (piece: number, king: KingName) => piece === K && king === 'Shadow' ? 'shadow-king' : roles[piece];

/** Only a deliberate selection reaches this counter. No move choices, analysis or game state. */
export class Greetings {
  private greeted = new Set<number>();
  private last = new Map<string, number>();
  private selected = -1;
  private taps: number[] = [];
  private joked = false;
  private jokes = 0;
  private next = 0;

  target(square = -1) {
    if (square === this.selected) return;
    this.selected = square;
    this.taps = [];
    this.joked = false;
  }

  change(square?: number) {
    if (square !== this.selected) this.target();
  }

  move({ from, to, captured }: Pick<DramaMove, 'from' | 'to' | 'captured'>) {
    for (const hit of captured) this.greeted.delete(hit.square);
    if (from !== to) {
      const a = this.greeted.delete(from), b = this.greeted.delete(to);
      if (a) this.greeted.add(to);
      if (b) this.greeted.add(from); // a swap
    }
  }

  tap(square: number, name: string, now: number, speak: (line: string) => boolean) {
    const fresh = square !== this.selected;
    this.target(square);
    this.taps = this.taps.filter(t => now - t <= 2000);
    if (!this.taps.length) this.joked = false;
    this.taps.push(now);
    const joke = this.taps.length >= 5 && !this.joked && this.jokes < 2;
    if (!joke && (!fresh || now < this.next || (this.greeted.has(square) && Math.random() >= 1 / 3))) return false;
    const line = joke ? 3 + this.jokes : ((this.last.get(name) ?? -1) + 1) % 3;
    if (!speak(name + '-' + lines[line])) return false;
    if (joke) { this.jokes++; this.joked = true; }
    else { this.last.set(name, line); this.greeted.add(square); }
    this.next = now + 4000;
    return true;
  }
}

const clips = new Map<string, AudioBuffer>();
const unavailable = new Set<string>();
let loading: AbortController | undefined;
let active: { gain: GainNode; source: AudioBufferSourceNode } | undefined;
let busyUntil = 0;
let greetings = new Greetings();

/** Fetch one clip at a time. Get everyone's first line before any second lines or jokes. */
export function warm(board: Uint8Array, you: Color, king: KingName) {
  if (loading || !isSoundEnabled() || document.hidden) return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const cast = new Set<string>();
  for (const code of board) if (code && colorOf(code) === you) {
    const name = role(typeOf(code), king);
    if (name) cast.add(name);
  }
  if (!cast.size || [...cast].every(name => lines.every(line => clips.has(name + '-' + line)))) return;
  const batch = loading = new AbortController();
  void (async () => {
    for (const line of lines) for (const name of cast) {
      if (batch.signal.aborted || !isSoundEnabled() || document.hidden) return;
      const id = name + '-' + line;
      if (clips.has(id) || unavailable.has(id)) continue;
      const request = new AbortController(), cancel = () => request.abort();
      const timer = setTimeout(cancel, 6000);
      batch.signal.addEventListener('abort', cancel);
      try {
        const response = await fetch(file(id), { signal: request.signal });
        if (!response.ok) { if (response.status === 404) unavailable.add(id); continue; }
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        if (!batch.signal.aborted) clips.set(id, buffer);
      } catch { /* Keep the ordinary selection cue. Never wait to play a late line. */ }
      finally { clearTimeout(timer); batch.signal.removeEventListener('abort', cancel); }
    }
  })().finally(() => { if (loading === batch) loading = undefined; });
}

export function tap(square: number, piece: number, king: KingName) {
  const name = role(piece, king);
  if (!name) { greetings.target(); return false; }
  return greetings.tap(square, name, performance.now(), id => {
    const buffer = clips.get(id);
    if (!buffer || active || !isSoundEnabled() || document.hidden || performance.now() < busyUntil) return false;
    const ctx = getSharedAudioContext();
    if (ctx?.state !== 'running') return false;
    try {
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = .88;
      source.connect(gain).connect(soundOutput(ctx));
      source.onended = () => { if (active?.source === source) active = undefined; gain.disconnect(); };
      stopSelection();
      source.start();
      active = { gain, source };
      traceAudio('voice', id, file(id), 1, gain.gain.value);
      return true;
    } catch { return false; }
  });
}

export function fade() {
  if (!active) return;
  const { source, gain } = active, now = source.context.currentTime;
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + .02);
  source.stop(now + .02);
  active = undefined;
}
onAccent(duration => { busyUntil = Math.max(busyUntil, performance.now() + duration * 1000); fade(); });

export function target(square?: number) { greetings.change(square); }
export function move(action: DramaMove) { greetings.move(action); }
export function stop() { loading?.abort(); loading = undefined; fade(); target(); }
export function reset() { stop(); greetings = new Greetings(); busyUntil = 0; }
