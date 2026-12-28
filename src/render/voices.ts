import { colorOf, K, NAMES, typeOf, type Color, type KingName } from '../rules/engine';
import type { DramaMove, PieceName } from '../interface/play/drama';
import { getSharedAudioContext, traceAudio } from './audio-context';
import { clearAfter, isSoundEnabled, makeRoomForVoice, onAccent, onLoud, soundOutput, stopSelection, tellSpeech } from './sfx';
import { SPECIAL, TRIM, VOICE_LINES, type Special, type VoiceMoment } from './voice-lines';

const file = (id: string) => '/audio/cast/' + id + '.mp3';
const kings: Record<KingName, string> = { Frost: 'king-frost', Flame: 'king-flame', Stratus: 'king-sky', Mud: 'king-earth', Spirit: 'king-spirit', Shadow: 'king-shadow' };
const role = (piece: number, king: KingName) => {
  const name: string = piece === K ? kings[king] : NAMES[piece];
  return name in VOICE_LINES ? name : undefined;
};
const count = (name: string, moment: VoiceMoment) => VOICE_LINES[name]?.[moment] ?? 0;
/** Everyone's first line comes before any second line. The opening line of this match comes before them all (`warm`). */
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
let active: { gain: GainNode; source: AudioBufferSourceNode; level: number; at: number } | undefined;
/** A line that stops at its next rest while another one is ready to follow. */
let ending: AudioBufferSourceNode | undefined;
let busyUntil = 0;
/** Until when the last effect is louder than speech, and when the last word ends. An echo after the last word holds nobody up. */
let loudUntil = -Infinity, wordsUntil = -Infinity;
/** The same moment as `loudUntil` while a raised weapon holds the voices back for its blow. */
let raisedUntil = NaN;
let greetings = new Greetings();
/** The line that each king opened his last match with. A visit begins with any of them, and each match takes the next. */
const openers = new Map<string, number>();
let opener: number | undefined;
function openerOf(king: KingName) {
  const name = kings[king], lines = count(name, 'start');
  if (opener === undefined && lines) openers.set(name, opener = ((openers.get(name) ?? Math.floor(Math.random() * lines)) + 1) % lines);
  return opener;
}

/** Fetch one clip at a time. `opens`: the match is new, so its king's opening line comes first. */
export function warm(board: Uint8Array, you: Color, king: KingName, opens = false) {
  if (loading && !loading.ended || !isSoundEnabled() || document.hidden) return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const cast = new Set<string>();
  for (const code of board) if (code && colorOf(code) === you) {
    const name = role(typeOf(code), king);
    if (name) cast.add(name);
  }
  const script = scriptOf(cast), nth = opens ? openerOf(king) : undefined;
  if (nth !== undefined) script.unshift(`${kings[king]}-start-${nth + 1}`);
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

/** The seconds until a rest in the line that sounds now: 120 ms without a word, or its end. Undefined: no rest comes soon. */
function rest(): number | undefined {
  if (!active) return;
  const { source, at } = active, buffer = source.buffer!, left = (wordsUntil - performance.now()) / 1000;
  if (typeof buffer.getChannelData === 'function') {
    const data = buffer.getChannelData(0), step = Math.round(buffer.sampleRate * .01), from = Math.max(0, source.context.currentTime - at) * buffer.sampleRate;
    for (let i = Math.floor(from), quiet = 0; i < from + REST_SOON * buffer.sampleRate && i + step < data.length; i += step) {
      let sum = 0;
      for (let k = i; k < i + step; k++) sum += data[k] * data[k];
      quiet = sum < step * .013 ** 2 ? quiet + 1 : 0;
      if (quiet === 12) return Math.max(0, i - 8 * step - from) / buffer.sampleRate; // 40 ms into the rest
    }
  }
  return left < REST_SOON ? Math.max(0, left) : undefined;
}

/** End the line that sounds in so many seconds, at a rest: only an echo can sound there, and it fades. */
function finish(after: number) {
  if (!active) return;
  const { source, gain, level } = active, at = source.context.currentTime + after;
  gain.gain.cancelScheduledValues(at);
  gain.gain.setValueAtTime(level, at);
  gain.gain.linearRampToValueAtTime(0, at + .04);
  source.stop(at + .05);
  ending = source;
}

/** `after`: the line that sounds now ends in so many seconds, at a rest, and this one follows it. */
function start(id: string, after = 0) {
  const buffer = clips.get(id), now = performance.now();
  if (!buffer || !after && now < wordsUntil + BREATH || !isSoundEnabled() || document.hidden) return false;
  const ctx = getSharedAudioContext();
  if (ctx?.state !== 'running') return false;
  try {
    const source = ctx.createBufferSource(), gain = ctx.createGain(), level = SPOKEN * 10 ** ((TRIM[id] ?? 0) / 20);
    source.buffer = buffer;
    gain.gain.value = level;
    source.connect(gain).connect(soundOutput(ctx));
    source.onended = () => { if (active?.source === source) active = undefined; gain.disconnect(); };
    stopSelection();
    if (after) finish(after);
    const wait = after && after + .12, words = clearAfter(buffer, level);
    source.start(ctx.currentTime + wait);
    active = { gain, source, level, at: ctx.currentTime + wait };
    spokeAt = now;
    wordsUntil = now + (wait + words) * 1000;
    tellSpeech(wait + words);
    makeRoomForVoice(ctx, wait + words);
    traceAudio('voice', id, file(id), 1, level);
    return true;
  } catch { return false; }
}

export function tap(square: number, piece: number, king: KingName) {
  const name = role(piece, king);
  if (!name) { greetings.target(); return false; }
  return greetings.tap(square, name, performance.now(), (id, repeat) => {
    const now = performance.now(), joke = id.includes('-poke-');
    if (now < Math.max(busyUntil, loudUntil) || waiting || !clips.has(id) || !joke && now < wordsUntil + BREATH || repeat && paid()) return false;
    if (!joke || now >= wordsUntil + BREATH) return start(id);
    const after = rest(); // the fifth press waits for a rest in the first line; without one the next free press tells the joke
    return after !== undefined && start(id, after + .001);
  });
}

/** The later in this list, the more it matters: a line that waits gives way to one that matters as much or more. */
const WEIGHT: VoiceMoment[] = ['start', 'move', 'take', 'fall', 'again', 'leave', ...SPECIAL, 'power', 'check', 'lose', 'win'];
/** A blow first, then a breath, then the voice. A walk is quiet, so its line comes at once. */
const PAUSE: Partial<Record<VoiceMoment, number>> = { start: 400, move: 120, power: 350, back: 350, given: 350, leap: 350, castle: 350, win: 1600, lose: 1600 };
/** Some lines are asked for before the sound that they answer: the horn, the push, the crown. Such a line waits for that sound.
 * When it does not come in so many ms (no motion, another board), the line speaks without it. */
const ANSWERS: Partial<Record<VoiceMoment, readonly [cue: string, ms: number]>> = {
  check: ['check-horn', 4500], leave: ['paladin-sacrifice', 1500], promote: ['promote-crown', 2200], power: ['elem-', 2500],
  ...Object.fromEntries(['pushed', 'shove', 'heave', 'shoo'].map(moment => [moment, ['ogre-slam', 900]])),
  ...Object.fromEntries(['swap-king', 'swap-guard', 'swap-pawn', 'swap-friend', 'swapped'].map(moment => [moment, ['swap-whoosh', 900]])),
};
/** After a blow the horn comes with the landing. A bite in the middle of a chain has no horn. */
const HORN = ['check-horn', 2500] as const, HORN_AFTER_BLOW = ['check-horn', 900] as const, BLOWS: VoiceMoment[] = ['take', 'again', 'leave', 'fall'];
/** The silence that the last word of a match needs. A king speaks when the mate's own blows, and the bell of a defeat, are over. */
const QUIET: Partial<Record<VoiceMoment, number>> = { win: 1500, lose: 2800 };
/** A figure lifts its weapon: the blow comes next, and no line starts in between. */
const WIND_UP = /^(sword-draw|sword-whoosh|beast-snarl|archer-draw|archer-release|shove-stone)$/, BLOW_NEXT = 500;
/** The Beast often bites again at once: its line waits for the last bite, so it does not start in the middle of a chain. */
const AFTER_BITE = 600;
const AFTER_BLOW = 260, AFTER_LOUD = 90, BREATH = 350, REST_SOON = .9, TOO_LATE = 2000, AFTER_THE_END = 6000, WALK_GAP = 14_000;
/** How far a line steps back while a blow lands. No word is cut. */
const SPOKEN = .88, UNDER_BLOW = .6;
/** `from`: when the sound that the line answers came. Undefined: it has not come yet. */
let waiting: { moment: VoiceMoment; cue?: string; from?: number; pause: number; attempt: () => void; timer: ReturnType<typeof setTimeout> } | undefined;
let accentAt = -Infinity, spokeAt = -Infinity;
let turns = new Map<string, number>();
/** The owner likes the amount of talk as it is. So each special line takes the place of one later line that is not a figure's first. */
let owed = 0;
const paid = () => owed > 0 && !!owed--;

/**
 * Say one line for a moment on the board. The first time always speaks, later ones now and then, and no two lines overlap.
 * `horn`: the move gives check, so the horn comes first. `live`: the board has shown the move already, and no sound of it follows.
 */
export function say(piece: PieceName | null, king: KingName, moment: VoiceMoment, { nth, horn, live }: { nth?: number; horn?: boolean; live?: boolean } = {}) {
  const name = piece && role(NAMES.indexOf(piece), king), lines = name ? count(name, moment) : 0;
  if (!lines) return false;
  const key = `${name}-${moment}`, said = turns.get(key) ?? 0, asked = performance.now();
  if (waiting && WEIGHT.indexOf(waiting.moment) > WEIGHT.indexOf(moment)) return false;
  if (moment === 'move' && (asked - spokeAt < WALK_GAP || Math.random() >= 1 / 3)) return false;
  if ((moment === 'take' || moment === 'fall' || moment === 'power') && said && Math.random() >= lines / (lines + 3)) return false; // one recording: seldom again
  if (special(moment) && said >= (nth === undefined ? lines : 1)) return false;
  if ((moment === 'move' || ((moment === 'take' || moment === 'fall' || moment === 'power') && said)) && paid()) return false;
  if (moment === 'check' && said && asked - spokeAt < 8000) return false;
  hush();
  const id = `${key}-${(nth ?? said % lines) + 1}`, answers = live ? undefined : horn && moment !== 'check' ? BLOWS.includes(moment) ? HORN_AFTER_BLOW : HORN : ANSWERS[moment];
  const pause = answers ? AFTER_BLOW : PAUSE[moment] ?? (piece === 'beast' && moment !== 'fall' ? AFTER_BITE : AFTER_BLOW), late = moment === 'win' || moment === 'lose' ? AFTER_THE_END : TOO_LATE;
  const line: NonNullable<typeof waiting> = waiting = { moment, cue: answers?.[0], from: answers ? undefined : asked, pause, attempt, timer: setTimeout(attempt, answers ? 60 : pause) };
  function attempt() {
    const at = performance.now(), from = line.from ??= at - asked >= answers![1] ? at - pause : undefined;
    // Nothing follows the last word of a match, so it may wait for the fall of the king and the flourish.
    if (from !== undefined && at - from > pause + (QUIET[moment] ?? AFTER_BLOW) + late) { waiting = undefined; return; }
    if (from === undefined || at < from + pause || at < loudUntil + AFTER_LOUD || moment === 'start' && !clips.has(id) || at < wordsUntil + BREATH || at - accentAt < (QUIET[moment] ?? 0)) { line.timer = setTimeout(attempt, 60); return; }
    waiting = undefined;
    if (start(id)) { if (special(moment) && turns.get(key) !== said + 1) owed++; turns.set(key, said + 1); }
  }
  return true;
}
/** A new match stands on the screen: your king greets his enemy, once. His line can still be on its way for a moment; later than that it stays out. */
export const open = (king: KingName) => say('king', king, 'start', { nth: openerOf(king) });
/** Does this king have a line for that moment? */
export const has = (king: KingName, moment: VoiceMoment) => count(kings[king], moment) > 0;
/** A tap or a quick End turn makes the board jump to its end. A horn, a push or a blow that was still to come never sounds:
 * speak without it, before the other side answers. */
export function skipped() {
  const now = performance.now();
  if (loudUntil === raisedUntil) loudUntil = Math.min(loudUntil, now - AFTER_LOUD);
  if (!waiting || waiting.moment in QUIET) return;
  waiting.from = Math.min(waiting.from ?? now, now - waiting.pause);
  clearTimeout(waiting.timer);
  waiting.attempt();
}
function hush() { if (waiting) clearTimeout(waiting.timer); waiting = undefined; }

/** End the line that sounds, softly. */
export function fade(seconds = .06) {
  if (!active) return;
  const { source, gain } = active, now = source.context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + seconds);
  source.stop(now + seconds);
  active = undefined;
  wordsUntil = -Infinity;
  tellSpeech(0);
  makeRoomForVoice(source.context as AudioContext, 0);
}
onLoud((clear, cue) => {
  const now = performance.now();
  const raised = WIND_UP.test(cue), until = now + (raised ? Math.max(BLOW_NEXT, clear * 1000) : clear * 1000);
  if (until > loudUntil) { loudUntil = until; raisedUntil = raised ? until : NaN; }
  if (waiting?.cue && cue.startsWith(waiting.cue)) waiting.from ??= now;
});
onAccent((duration, cue) => {
  const now = performance.now();
  busyUntil = Math.max(busyUntil, now + duration * 1000);
  // The flourish of a win plays to its end, and then the winner speaks.
  accentAt = cue === 'kingDown' ? now + duration * 1000 + 120 - QUIET.win! : now;
  if (!active) return;
  const { source, gain, level } = active, at = source.context.currentTime;
  gain.gain.cancelScheduledValues(at);
  gain.gain.setValueAtTime(gain.gain.value, at);
  gain.gain.linearRampToValueAtTime(level * UNDER_BLOW, at + .03);
  gain.gain.setValueAtTime(level * UNDER_BLOW, at + .25);
  gain.gain.linearRampToValueAtTime(level, at + .45);
});

export function target(square?: number) { greetings.change(square); }
export function move(action: DramaMove) { greetings.move(action); }
/** Undo, or the next move: a line that has not begun is not said. A word that sounds is not cut. */
export function drop() { hush(); }
/** The match is over: no new pick speaks, and no further clip loads. The word that sounds is heard to its end. */
export function end() { if (loading) loading.ended = true; hush(); target(); }
/** Silence now. `cancel` also drops the clip that loads: sound or voices off, or a hidden page. A new match passes false: that
 * clip still arrives (the next match may need it, and WebKit reports each cancelled load), and no further clip of this batch loads. */
export function stop(cancel = true) {
  if (cancel) { loading?.cancel.abort(); loading = queued = undefined; }
  end();
  if (cancel) ending?.stop();
  const after = cancel ? undefined : rest();
  if (after === undefined) { fade(cancel ? .06 : .25); return; }
  // Another board: the figure stops at the end of its phrase, not in a word.
  finish(after);
  wordsUntil = performance.now() + after * 1000;
  tellSpeech(after);
  makeRoomForVoice(active!.source.context as AudioContext, after);
}
export function reset() { stop(false); if (!active) wordsUntil = -Infinity; greetings = new Greetings(); turns = new Map(); opener = undefined; busyUntil = owed = 0; accentAt = spokeAt = loudUntil = -Infinity; }
