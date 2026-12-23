import { colorOf, K, NAMES, typeOf, type Color, type KingName } from '../rules/engine';
import type { DramaMove, PieceName } from '../interface/play/drama';
import { getSharedAudioContext, traceAudio } from './audio-context';
import { isSoundEnabled, onAccent, soundOutput, stopSelection, tellSpeech } from './sfx';
import { SPECIAL, VOICE_LINES, type Special, type VoiceMoment } from './voice-lines';

const file = (id: string) => '/audio/cast/' + id + '.mp3';
const kings: Record<KingName, string> = { Frost: 'king-frost', Flame: 'king-flame', Stratus: 'king-sky', Mud: 'king-earth', Spirit: 'king-spirit', Shadow: 'king-shadow' };
const role = (piece: number, king: KingName) => {
  const name: string = piece === K ? kings[king] : NAMES[piece];
  return name in VOICE_LINES ? name : undefined;
};
const count = (name: string, moment: VoiceMoment) => VOICE_LINES[name]?.[moment] ?? 0;
/** Everyone's first line comes before any second line. */
const MOMENTS: VoiceMoment[] = ['tap', 'take', 'fall', 'check', 'poke', 'move', 'power', 'leave', 'again', 'win', 'lose', ...SPECIAL];
const special = (moment: VoiceMoment) => SPECIAL.includes(moment as Special);
const scriptOf = (cast: Iterable<string>) => [1, 2, 3, 4].flatMap(n => MOMENTS.flatMap(moment => [...cast].filter(name => count(name, moment) >= n).map(name => `${name}-${moment}-${n}`)));

/** Only a deliberate selection reaches this counter. No move choices, analysis or game state. */
export class Greetings {
  private greeted = new Set<number>();
  private last = new Map<string, number>();
  private selected = -1;
  private taps: number[] = [];
  private joked = false;
  private jokes = new Map<string, number>();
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

  tap(square: number, name: string, now: number, speak: (line: string, repeat: boolean) => boolean) {
    const fresh = square !== this.selected;
    this.target(square);
    this.taps = this.taps.filter(t => now - t <= 2000);
    if (!this.taps.length) this.joked = false;
    this.taps.push(now);
    const told = this.jokes.get(name) ?? 0, joke = this.taps.length >= 5 && !this.joked && told < count(name, 'poke');
    if (!joke && (!fresh || now < this.next || (this.greeted.has(square) && Math.random() >= 1 / 3))) return false;
    const line = joke ? told : ((this.last.get(name) ?? -1) + 1) % count(name, 'tap');
    if (!speak(`${name}-${joke ? 'poke' : 'tap'}-${line + 1}`, !joke && this.greeted.has(square))) return false;
    if (joke) { this.jokes.set(name, told + 1); this.joked = true; }
    else { this.last.set(name, line); this.greeted.add(square); }
    this.next = now + 4000;
    return true;
  }
}

const clips = new Map<string, AudioBuffer>();
const unavailable = new Set<string>();
/** The batch that loads now. `ended`: a new match or the end of one; the clip that loads still arrives, then the batch stops. */
let loading: { cancel: AbortController; ended: boolean } | undefined;
/** The next cast's batch, which starts when the ended batch has its last clip. */
let queued: (() => void) | undefined;
let active: { gain: GainNode; source: AudioBufferSourceNode } | undefined;
let busyUntil = 0;
let greetings = new Greetings();

/** Fetch one clip at a time. */
export function warm(board: Uint8Array, you: Color, king: KingName) {
  if (loading && !loading.ended || !isSoundEnabled() || document.hidden) return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const cast = new Set<string>();
  for (const code of board) if (code && colorOf(code) === you) {
    const name = role(typeOf(code), king);
    if (name) cast.add(name);
  }
  const script = scriptOf(cast);
  if (loading) { queued = () => load(ctx, script); return; }
  load(ctx, script);
}

function load(ctx: BaseAudioContext, script: string[]) {
  if (loading || !isSoundEnabled() || document.hidden || script.every(id => clips.has(id) || unavailable.has(id))) return;
  const batch = loading = { cancel: new AbortController(), ended: false };
  void (async () => {
    for (const id of script) {
      if (batch.ended || batch.cancel.signal.aborted || !isSoundEnabled() || document.hidden) return;
      if (clips.has(id) || unavailable.has(id)) continue;
      const request = new AbortController(), cancel = () => request.abort();
      const timer = setTimeout(cancel, 6000);
      batch.cancel.signal.addEventListener('abort', cancel);
      try {
        const response = await fetch(file(id), { signal: request.signal });
        if (!response.ok) { if (response.status === 404) unavailable.add(id); continue; }
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        if (!batch.cancel.signal.aborted) clips.set(id, buffer);
      } catch { /* Keep the ordinary selection cue. Never wait to play a late line. */ }
      finally { clearTimeout(timer); batch.cancel.signal.removeEventListener('abort', cancel); }
    }
  })().finally(() => {
    if (loading !== batch) return;
    loading = undefined;
    const next = queued;
    queued = undefined;
    next?.();
  });
}

function start(id: string) {
  const buffer = clips.get(id);
  if (!buffer || active || !isSoundEnabled() || document.hidden) return false;
  const ctx = getSharedAudioContext();
  if (ctx?.state !== 'running') return false;
  try {
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = SPOKEN;
    source.connect(gain).connect(soundOutput(ctx));
    source.onended = () => { if (active?.source === source) active = undefined; gain.disconnect(); };
    stopSelection();
    source.start();
    active = { gain, source };
    spokeAt = performance.now();
    tellSpeech(buffer.duration);
    traceAudio('voice', id, file(id), 1, gain.gain.value);
    return true;
  } catch { return false; }
}

export function tap(square: number, piece: number, king: KingName) {
  const name = role(piece, king);
  if (!name) { greetings.target(); return false; }
  return greetings.tap(square, name, performance.now(), (id, repeat) => {
    if (performance.now() < busyUntil || waiting || repeat && paid()) return false;
    if (id.includes('-poke-')) fade(); // the fifth press interrupts its first line
    return start(id);
  });
}

/** The later in this list, the more it matters: a line that waits gives way to one that matters as much or more. */
const WEIGHT: VoiceMoment[] = ['move', 'take', 'fall', 'again', 'leave', ...SPECIAL, 'power', 'check', 'lose', 'win'];
/** A blow first, then the voice. A walk is quiet, so its line comes at once; a check has its horn, and a Paladin his own farewell sound. */
const PAUSE: Partial<Record<VoiceMoment, number>> = { move: 120, power: 350, 'swap-king': 650, 'swap-guard': 650, 'swap-pawn': 650, 'swap-friend': 650, swapped: 650, leave: 900, check: 1300, win: 1600, lose: 1600 };
/** The silence that a line needs after the last blow. A king speaks when the mate's own blows, and the bell of a defeat, are over. */
const QUIET: Partial<Record<VoiceMoment, number>> = { check: 450, win: 1500, lose: 2800 };
const AFTER_BLOW = 260, AFTER_HORN = 750, AFTER_CROWN = 2150, TOO_LATE = 2000, AFTER_THE_END = 6000, WALK_GAP = 14_000;
/** How far a line steps back while a blow lands. No word is cut. */
const SPOKEN = .88, UNDER_BLOW = SPOKEN * .6;
let waiting: { moment: VoiceMoment; timer: ReturnType<typeof setTimeout> } | undefined;
let accentAt = -Infinity, spokeAt = -Infinity;
let turns = new Map<string, number>();
/** The owner likes the amount of talk as it is. So each special line takes the place of one later line that is not a figure's first. */
let owed = 0;
const paid = () => owed > 0 && !!owed--;

/** Say one line for a moment on the board. The first time always speaks, later ones now and then, and no two lines overlap. `horn`: the blow gives check, so the horn comes first. */
export function say(piece: PieceName | null, king: KingName, moment: VoiceMoment, { nth, horn }: { nth?: number; horn?: boolean } = {}) {
  const name = piece && role(NAMES.indexOf(piece), king), lines = name ? count(name, moment) : 0;
  if (!lines) return false;
  const key = `${name}-${moment}`, said = turns.get(key) ?? 0, now = performance.now();
  if (moment === 'move' && (now - spokeAt < WALK_GAP || Math.random() >= 1 / 3)) return false;
  if ((moment === 'take' || moment === 'fall' || moment === 'power') && said && Math.random() >= lines / (lines + 3)) return false; // one recording: seldom again
  if ((moment === 'move' || ((moment === 'take' || moment === 'fall' || moment === 'power') && said)) && paid()) return false;
  if (special(moment) && said >= lines) return false;
  if (moment === 'check' && said && now - spokeAt < 8000) return false;
  if (waiting && WEIGHT.indexOf(waiting.moment) > WEIGHT.indexOf(moment)) return false;
  hush();
  const id = `${key}-${(nth ?? said % lines) + 1}`, pause = Math.max(PAUSE[moment] ?? (special(moment) ? 350 : AFTER_BLOW), horn ? moment === 'promote' ? AFTER_CROWN : AFTER_HORN : 0), quiet = Math.max(QUIET[moment] ?? AFTER_BLOW, horn ? 500 : 0);
  const attempt = () => {
    const at = performance.now();
    waiting = undefined;
    // Nothing follows the last word of a match, so it may wait for the fall of the king and the flourish.
    if (at - now > pause + quiet + (moment === 'win' || moment === 'lose' ? AFTER_THE_END : TOO_LATE)) return;
    if (active || at - accentAt < quiet) { waiting = { moment, timer: setTimeout(attempt, 60) }; return; }
    if (start(id)) { if (special(moment) && turns.get(key) !== said + 1) owed++; turns.set(key, said + 1); }
  };
  waiting = { moment, timer: setTimeout(attempt, pause) };
  return true;
}
/** Does this king have a line for that moment? */
export const has = (king: KingName, moment: VoiceMoment) => count(kings[king], moment) > 0;
function hush() { if (waiting) clearTimeout(waiting.timer); waiting = undefined; }

export function fade() {
  if (!active) return;
  const { source, gain } = active, now = source.context.currentTime;
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + .06);
  source.stop(now + .06);
  active = undefined;
  tellSpeech(0);
}
onAccent((duration, cue) => {
  const now = performance.now();
  busyUntil = Math.max(busyUntil, now + duration * 1000);
  // The flourish of a win plays to its end, and then the winner speaks.
  accentAt = cue === 'kingDown' ? now + duration * 1000 + 120 - QUIET.win! : now;
  if (!active) return;
  const { source, gain } = active, at = source.context.currentTime;
  gain.gain.cancelScheduledValues(at);
  gain.gain.setValueAtTime(gain.gain.value, at);
  gain.gain.linearRampToValueAtTime(UNDER_BLOW, at + .03);
  gain.gain.setValueAtTime(UNDER_BLOW, at + .25);
  gain.gain.linearRampToValueAtTime(SPOKEN, at + .45);
});

export function target(square?: number) { greetings.change(square); }
export function move(action: DramaMove) { greetings.move(action); }
/** Silence now. `cancel` also drops the clip that loads: sound or voices off, or a hidden page. A new match or the end of
 * one passes false: that clip still arrives (the next match may need it, and WebKit reports each cancelled load), and no
 * further clip of this batch loads. */
export function stop(cancel = true) {
  if (cancel) { loading?.cancel.abort(); loading = queued = undefined; }
  else if (loading) loading.ended = true;
  hush(); fade(); target();
}
export function reset() { stop(false); greetings = new Greetings(); turns = new Map(); busyUntil = owed = 0; accentAt = spokeAt = -Infinity; }
