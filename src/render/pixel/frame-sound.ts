import type { Move } from '../../rules/engine';
import { walkPlan, walkOf, kingWalk, takes, type WalkCue } from './walk-takes';
import { getSharedAudioContext, hasSharedAudioContext } from '../audio-context';
import { slowLink } from '../slow-link';
import { isSoundEnabled, onSoundChange } from '../sfx';
import { listenForSpeech, movementOutput } from './movement-sound';

const runs = ['run-step-1', 'run-step-2', 'run-step-3', 'run-step-4'] as const;
const gifts = ['gift-ring', 'freeze-b'] as const;
const strikes = { flame: .345, shadow: .348, frost: .337 } as const;
type Strike = keyof typeof strikes;
const hits = (king: string): king is Strike => Object.hasOwn(strikes, king);
export const kingSounds = {
  flame: {
    breath: ['flame-wakes'], capture: ['flame-captures'], hurt: ['flame-hurt'],
    alarm: ['flame-check'], win: ['flame-wins'], lose: ['flame-loses'],
  },
  mud: {
    breath: ['earth-wake'], capture: ['earth-capture'], hurt: ['earth-hurt'],
    alarm: ['earth-check'], win: ['earth-win'], lose: ['earth-lose'],
  },
  frost: { breath: ['frost-wakes-a'], capture: ['frost-captures-b'] },
  stratus: {
    breath: ['sky-wakes'], capture: ['sky-captures'], hurt: ['sky-hurt'],
    alarm: ['sky-check-c'], win: ['sky-wins-c'], lose: ['sky-loses-c'],
  },
  spirit: {
    breath: ['spirit-wake'], capture: ['spirit-capture'], hurt: ['spirit-hurt'],
    alarm: ['spirit-check'], win: ['spirit-win'], lose: ['spirit-lose'],
  },
  shadow: {
    breath: ['shadow-wakes-d', 'shadow-wakes-e'], capture: ['shadow-captures-d'],
    hurt: ['shadow-hurt'], alarm: ['shadow-check'], win: ['shadow-win'], lose: ['shadow-lose'],
  },
} as const;
type Values<T> = T extends unknown ? T[keyof T] : never;
type SwitchCue = `switch-g-${'on' | 'off'}-${1 | 2 | 3 | 4}`;
type GestureCue = `card-d-${'take' | 'flight' | 'edge'}-${1 | 2 | 3}` | `clock-c-${'lift' | 'seat'}-${1 | 2 | 3}` | 'clock-c-cross-2';
type Cue = GestureCue | SwitchCue | WalkCue | 'button-c' | 'crash-b' | `capture-${Strike}` | (typeof runs)[number] | (typeof gifts)[number] | Values<Values<typeof kingSounds>>[number];
type Acts = Partial<Record<string, readonly Cue[]>>;
const live = () => hasSharedAudioContext() && isSoundEnabled() && !document.hidden && !slowLink();
const cache = new Map<Cue, AudioBuffer>();
const pending = new Map<Cue, AbortController>();
const playing = new Set<FrameSounds>();
let listening = false;

function silence() {
  for (const request of pending.values()) request.abort();
  pending.clear();
  for (const owner of playing) owner.stop();
}

/** The first visible drawing is the deadline. A late file becomes available for the next occurrence. */
export async function prepareCue(name: Cue) {
  if (!live() || cache.has(name) || pending.has(name)) return;
  if (!listening) {
    listenForSpeech();
    onSoundChange(on => { if (!on) silence(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) silence(); });
    listening = true;
  }
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const request = new AbortController(), { signal } = request;
  pending.set(name, request);
  const timer = setTimeout(() => request.abort(), 12000);
  try {
    const response = await fetch('/audio/board/' + name + '.wav', { signal, priority: 'low' });
    if (!response.ok) return;
    const bytes = await response.arrayBuffer();
    if (signal.aborted || !live()) return;
    const decoded = await ctx.decodeAudioData(bytes);
    if (signal.aborted || !live()) return;
    if (cache.size >= 24) cache.delete(cache.keys().next().value!);
    cache.set(name, decoded);
  } catch { /* A missing effect cannot delay a move. */ }
  finally {
    clearTimeout(timer);
    if (pending.get(name) === request) pending.delete(name);
  }
}

/** One owner per board or king. Cancelling a drawing also stops its scheduled sounds. */
export class FrameSounds {
  private readonly sources = new Set<AudioBufferSourceNode>();
  private step = 0;
  private wake = 0;
  private readonly acts?: Acts;
  constructor(king?: string) {
    if (king && Object.hasOwn(kingSounds, king)) this.acts = kingSounds[king as keyof typeof kingSounds];
  }
  warmKing(act: string) {
    const files = this.acts?.[act];
    if (files) void prepareCue(files[act === 'breath' ? this.wake % files.length : 0]);
  }
  king(act: string) {
    this.stop();
    const files = this.acts?.[act];
    if (!files) return;
    const name = files[act === 'breath' ? this.wake % files.length : 0];
    if (this.play(name) && act === 'breath' && files.length > 1) {
      this.wake++;
      this.warmKing(act);
    }
  }
  private walk?: ReturnType<typeof walkPlan>;
  private plant = 0;
  warmWalk(code: number, king?: string) {
    const walk = walkOf(code);
    const clips = walk ? takes(walk) : kingWalk(code, king)?.clips;
    if (clips) for (const cue of clips) void prepareCue(cue);
    if (walk?.name === 'rook') this.warmRun();
  }
  beginWalk(code: number, move: Move, enabled: boolean, king?: string) {
    this.walk = undefined;
    const plan = enabled && live() && walkPlan(code, move, king);
    if (!plan) return false;
    if (!plan.clips.every(clip => cache.has(clip))) {
      this.warmWalk(code, king);
      return false;
    }
    this.walk = plan;
    this.plant = 0;
    return true;
  }
  kingStride(progress: number, durationMs: number) {
    const walk = this.walk;
    if (!walk?.timed) return;
    while (this.plant < walk.count) {
      const step = walk.next(this.plant);
      if (progress < Math.min(1, step.at)) return;
      // Shadow sets down his foot just after reaching the next square.
      this.play(step.cue, Math.max(0, step.at - progress) * durationMs / 1000, 0, undefined, step);
      this.plant++;
    }
  }
  tread(piece: string, contacts = 1) {
    const walk = this.walk;
    if (!walk || piece !== walk.name) return false;
    if (walk.timed) return true;
    for (let i = 0; i < contacts && this.plant < walk.count; i++) {
      const step = walk.next(this.plant++);
      this.play(step.cue, i * .016, 0, undefined, step);
    }
    return true;
  }
  // The renderer chooses the gait only once it knows which drawings have arrived.
  beginRun() {
    this.walk = undefined;
    this.warmRun();
  }
  private warmRun() { for (const cue of runs) void prepareCue(cue); }
  footfall() { return this.play(runs[this.step++ % runs.length]); }
  warmGift() { for (const cue of gifts) void prepareCue(cue); }
  gift(hitMs: number) {
    // The new ice replaces the original at 870 ms. Align the knot with the last frame before the ice.
    const lead = Math.min(.87, Math.max(0, hitMs / 1000));
    if (lead) this.play('gift-ring', 0, .87 - lead, lead);
    this.play('freeze-b', lead);
  }
  warmCapture(king: string) { if (hits(king)) void prepareCue(`capture-${king}`); }
  capture(king: string, leadMs: number) {
    if (!hits(king)) return false;
    const start = leadMs / 1000 - strikes[king];
    return this.play(`capture-${king}`, Math.max(0, start), Math.max(0, -start));
  }
  crash(leadMs: number) {
    const start = leadMs / 1000 - 61 / 60;
    return this.play('crash-b', Math.max(0, start), Math.max(0, -start));
  }
  toggle(cue: SwitchCue) { return this.play(cue); }
  gesture(cue: GestureCue) { return this.play(cue); }
  private rolling?: { source: AudioBufferSourceNode; gain: GainNode };
  settle() {
    if (!this.rolling) return;
    const { source, gain } = this.rolling;
    this.rolling = undefined;
    const now = source.context.currentTime;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + .012);
    source.stop(now + .012);
  }
  private presses = 0;
  press() {
    // Two presses in the source, 72,000 samples apart at 48 kHz.
    if (this.play('button-c', 0, (20000 + (this.presses % 2) * 72000) / 48000, .35)) this.presses++;
  }
  private play(name: Cue, delay = 0, offset = 0, duration?: number, mix?: { gain: number; pan: number }) {
    if (!live()) return false;
    const buffer = cache.get(name), ctx = getSharedAudioContext();
    if (!buffer) { void prepareCue(name); return false; }
    if (!ctx || ctx.state !== 'running') return false;
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const output = movementOutput(ctx);
      const nodes: AudioNode[] = [];
      if (mix) {
        // Keep the stereo field of the supplied take while moving it across the board.
        const split = ctx.createChannelSplitter(2), pair = ctx.createChannelMerger(2);
        nodes.push(split, pair);
        source.connect(split);
        for (const channel of [0, 1]) {
          const level = ctx.createGain();
          level.gain.value = mix.gain * Math.sqrt(1 + (channel ? mix.pan : -mix.pan));
          split.connect(level, channel); level.connect(pair, 0, channel);
          nodes.push(level);
        }
        pair.connect(output);
      } else if (name.startsWith('clock-c-lift-')) {
        const gain = ctx.createGain();
        source.connect(gain);
        gain.connect(output);
        this.rolling = { source, gain };
        nodes.push(gain);
      } else source.connect(output);
      source.onended = () => {
        if (this.rolling?.source === source) this.rolling = undefined;
        this.sources.delete(source);
        if (!this.sources.size) playing.delete(this);
        source.disconnect();
        for (const node of nodes) node.disconnect();
      };
      source.start(ctx.currentTime + delay, offset, duration);
      this.sources.add(source);
      playing.add(this);
      return true;
    } catch { return false; }
  }
  stop() {
    this.rolling = undefined;
    this.walk = undefined;
    for (const source of this.sources) source.stop();
    this.sources.clear();
    playing.delete(this);
  }
}

const home = new FrameSounds();
export function pressPlay(since: number) {
  if (performance.now() - since > 120) return;
  if (cache.has('button-c')) home.press();
  else void prepareCue('button-c').then(() => {
    if (performance.now() - since <= 120 && cache.has('button-c')) home.press();
  });
}

// Keep the quiet mix as delivered. Load just the next pair when opening Settings.
const turn = { on: 0, off: 0 };
function switchCue(side: keyof typeof turn): SwitchCue {
  return `switch-g-${side}-${([1, 2, 3, 4] as const)[turn[side] % 4]}`;
}
export function warmSwitches() {
  void prepareCue(switchCue('on'));
  void prepareCue(switchCue('off'));
}
export async function pressSwitch(on: boolean, since: number) {
  if (!live() || performance.now() - since > 120) return;
  const side = on ? 'on' : 'off', cue = switchCue(side);
  if (!cache.has(cue)) await prepareCue(cue);
  if (performance.now() - since <= 120 && cue === switchCue(side) && home.toggle(cue)) {
    turn[side]++;
    void prepareCue(switchCue(side));
  }
}
