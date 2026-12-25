import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAPER_FOLEY_GAIN, createPaperFoley } from './PaperFoley';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../audio-context';
import { plateClatter } from './vfx/Clatter';

/** A Web Audio stand-in: enough nodes for paper-sound's chain, and a log of started sources. */
function fakeAudio(state: AudioContextState = 'running') {
  const log = { made: 0, started: 0, closed: 0, resumed: 0, masterGain: [] as number[], fades: [] as number[][], ctx: null as { currentTime: number } | null };
  const param = () => ({ value: 0, setTargetAtTime(v: number) { log.masterGain.push(v); this.value = v; }, setValueAtTime() {}, linearRampToValueAtTime(v: number, at: number) { log.fades.push([v, at]); } });
  const node = () => ({ connect() {}, disconnect() {} });
  class FakeContext {
    sampleRate = 48000; currentTime = 0; state = state; destination = node();
    private listeners = new Map<string, Set<EventListener>>();
    constructor() { log.made++; log.ctx = this; }
    addEventListener(t: string, f: EventListener) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t)!.add(f); }
    removeEventListener(t: string, f: EventListener) { this.listeners.get(t)?.delete(f); }
    setState(next: AudioContextState | 'interrupted') { this.state = next as AudioContextState; for (const f of [...(this.listeners.get('statechange') ?? [])]) f(new Event('statechange')); }
    get stateListeners() { return this.listeners.get('statechange')?.size ?? 0; }
    createGain() { return { ...node(), gain: param() }; }
    createConvolver() { return { ...node(), normalize: true, buffer: null }; }
    createWaveShaper() { return { ...node(), curve: null }; }
    createStereoPanner() { return { ...node(), pan: param() }; }
    createBuffer(ch: number, n: number, sr: number) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { duration: n / sr, getChannelData: (c: number) => d[c] }; }
    createBufferSource() { return { ...node(), buffer: null, start() { log.started++; } }; }
    resume() { log.resumed++; this.state = 'running'; return Promise.resolve(); }
    close() { log.closed++; this.state = 'closed'; return Promise.resolve(); }
  }
  return { log, FakeContext };
}

/** An event target that counts its listeners. */
function gestureTarget() {
  const map = new Map<string, Set<EventListener>>();
  return {
    addEventListener: (t: string, f: EventListener) => { if (!map.has(t)) map.set(t, new Set()); map.get(t)!.add(f); },
    removeEventListener: (t: string, f: EventListener) => { map.get(t)?.delete(f); },
    fire: (t: string) => { for (const f of [...(map.get(t) ?? [])]) f(new Event(t)); },
    get count() { return [...map.values()].reduce((n, s) => n + s.size, 0); },
  };
}

/** Move the audio clock on, past the cue spacing. */
const later = (log: { ctx: { currentTime: number } | null }, s = 1) => { log.ctx!.currentTime += s; };
const withWindow = (AudioContext: unknown) => vi.stubGlobal('window', { AudioContext });
afterEach(() => { vi.unstubAllGlobals(); });

describe('createPaperFoley', () => {
  it('plays a prepared plate quietly through the existing context and stops on mute', () => {
    const { log, FakeContext } = fakeAudio();
    withWindow(FakeContext);
    const pcm = plateClatter();
    expect(Math.max(...pcm.map(Math.abs))).toBeLessThan(.16);
    expect(Math.max(...pcm.slice(0,480))).toBeGreaterThan(.02);
    expect(Math.max(...pcm.slice(-480).map(Math.abs))).toBeLessThan(.001);
    expect(Math.abs(pcm[pcm.length-1])).toBe(0);
    const worker = { onmessage: vi.fn(), terminate: vi.fn() };
    vi.stubGlobal('Worker', class { constructor() { return worker; } });
    vi.stubGlobal('AudioBuffer', class { copyToChannel() {} });
    const f = createPaperFoley({ target:null, reducedMotion:false });
    expect(f.clatter(false)).toBe(false);
    f.unlock();
    expect(f.clatter(false)).toBe(false);
    worker.onmessage({ data:{ clatter:true, pcm } });
    const source = { playbackRate:{ value:1 }, connect:vi.fn(), start:vi.fn(), stop:vi.fn() };
    vi.spyOn(FakeContext.prototype,'createBufferSource').mockReturnValue({ ...source, disconnect() {}, buffer:null });
    expect(f.clatter(false)).toBe(true);
    f.setEnabled(false);
    expect(source.stop.mock.calls).toEqual([[.012]]); // a fade, and no click
    expect(log.fades).toEqual([[0, .012]]);
    expect(f.clatter(false)).toBe(false);
    f.setEnabled(true);
    f.setReducedMotion(true);
    expect(f.clatter(true)).toBe(false);
    f.setReducedMotion(false);
    expect(f.clatter(true)).toBe(true);
    expect(source.playbackRate.value).toBeLessThan(1);
    expect(log.made).toBe(1);
    f.dispose();
    expect(source.stop).toHaveBeenCalledTimes(2);
  });

  it('is a silent no-op with no Web Audio (Node, SSR) and never throws', () => {
    expect(typeof window).toBe('undefined');
    const f = createPaperFoley();
    for (const play of [f.select, f.place, f.flip, f.capture, () => f.state('freeze'), () => f.state('clear')]) expect(play()).toBe(false);
    expect(f.unlock()).toBe(false);
    expect(f.unlocked).toBe(false);
    expect(() => { f.setEnabled(false); f.setEnabled(true); f.setReducedMotion(true); f.dispose(); f.dispose(); }).not.toThrow();
    expect(f.select()).toBe(false);
  });

  it('is a no-op when the window has no AudioContext (a headless browser)', () => {
    withWindow(undefined);
    const t = gestureTarget(), f = createPaperFoley({ target: t as unknown as EventTarget });
    expect(t.count).toBe(0);
    t.fire('pointerdown');
    expect([f.unlock(), f.select(), f.unlocked]).toEqual([false, false, false]);
  });

  it('opens audio only in a gesture, then plays the cues at a subtle gain', () => {
    const { log, FakeContext } = fakeAudio();
    withWindow(FakeContext);
    const t = gestureTarget(), f = createPaperFoley({ target: t as unknown as EventTarget, reducedMotion: false });
    expect(f.select()).toBe(false);                 // a cue before any gesture makes no context
    expect(log.made).toBe(0);
    expect(t.count).toBe(4);                        // pointerdown + touchend + click + keydown
    t.fire('pointerdown');
    expect([log.made, f.unlocked, t.count]).toEqual([1, true, 0]);
    expect(PAPER_FOLEY_GAIN).toBe(1);
    expect(f.select()).toBe(true);
    later(log, 0.3);
    expect(f.place()).toBe(true);
    expect(log.started).toBe(2);
    t.fire('keydown');
    expect(log.made).toBe(1);                        // one context per foley
    f.dispose();
  });

  it('a suspended context (no gesture yet allowed) stays silent until it runs', () => {
    const { log, FakeContext } = fakeAudio('suspended');
    withWindow(FakeContext);
    const f = createPaperFoley({ target: null });
    f.unlock();                                       // paper-sound calls resume(): the fake runs at once
    expect(log.resumed).toBe(1);
    expect(f.capture()).toBe(true);
  });

  it('keeps gesture listeners attached if first tap leaves audio suspended (iOS Safari)', () => {
    let running = false;
    const { log, FakeContext } = fakeAudio('suspended');
    class SafariContext extends FakeContext {
      override resume() { log.resumed++; if (running) this.state = 'running'; return Promise.resolve(); }
    }
    withWindow(SafariContext);
    const t = gestureTarget(), f = createPaperFoley({ target: t as unknown as EventTarget });
    t.fire('pointerdown');
    expect([t.count, f.select()]).toEqual([4, false]);
    running = true;
    t.fire('touchend');
    expect([t.count, f.select()]).toEqual([0, true]);
    f.dispose();
  });

  it('re-arms gesture recovery when iOS Safari interrupts the audio context and cleans up on dispose', () => {
    const { log, FakeContext } = fakeAudio('running');
    withWindow(FakeContext);
    const t = gestureTarget(), f = createPaperFoley({ target: t as unknown as EventTarget });
    t.fire('pointerdown');
    const ctx = log.ctx as InstanceType<typeof FakeContext>;
    expect([t.count, ctx.stateListeners, f.select()]).toEqual([0, 1, true]);

    ctx.setState('interrupted');
    expect([t.count, f.place()]).toEqual([4, false]);
    t.fire('touchend');
    later(log, 0.3);
    expect([t.count, f.place()]).toEqual([0, true]);

    f.dispose();
    expect([t.count, ctx.stateListeners]).toEqual([0, 0]);
  });

  it('mute and unmute gate every cue (Sound off, a quiet board)', () => {
    const { log, FakeContext } = fakeAudio();
    withWindow(FakeContext);
    const quiet = createPaperFoley({ enabled: false, target: null });
    expect([quiet.enabled, quiet.unlock(), quiet.select()]).toEqual([false, false, false]);
    expect(log.made).toBe(0);                         // disabled: no gesture opens a context

    const f = createPaperFoley({ target: null, reducedMotion: false });
    f.unlock();
    f.setEnabled(false);
    expect(log.masterGain.at(-1)).toBe(0);
    for (const play of [f.select, f.place, f.flip, f.capture, () => f.state('ward')]) expect(play()).toBe(false);
    expect(log.started).toBe(0);
    f.setEnabled(true);
    expect(log.masterGain.at(-1)).toBeCloseTo(0.855 * 2 * PAPER_FOLEY_GAIN);
    expect(f.flip()).toBe(true);
    expect(log.started).toBe(1);
  });

  it('reduced motion keeps the taps and drops the flip and state flutters', () => {
    const { log, FakeContext } = fakeAudio();
    withWindow(FakeContext);
    const f = createPaperFoley({ target: null, reducedMotion: true });
    f.unlock();
    expect([f.flip(), f.state('freeze')]).toEqual([false, false]);
    expect(f.select()).toBe(true);
    f.setReducedMotion(false);
    later(log);
    expect(f.state('clear')).toBe(true);
    expect(log.started).toBe(2);
  });

  it('spaces cues like the kit, and a second select soon after still plays', () => {
    const { log, FakeContext } = fakeAudio();
    withWindow(FakeContext);
    const f = createPaperFoley({ target: null, reducedMotion: false });
    f.unlock();
    expect(f.select()).toBe(true);
    expect(f.select()).toBe(false);                   // the same instant: inside the spacing, dropped
    later(log, 0.25);
    expect(f.select()).toBe(true);                    // another piece a quarter second on: no gesture-key dedupe
    later(log, 0.25);
    expect(f.capture()).toBe(true);
    expect(log.started).toBe(3);
  });

  it('dispose closes the context, removes the gesture listeners and is idempotent', () => {
    const { log, FakeContext } = fakeAudio();
    withWindow(FakeContext);
    const t = gestureTarget(), f = createPaperFoley({ target: t as unknown as EventTarget });
    f.dispose();
    expect(t.count).toBe(0);                          // never unlocked: the listeners still go
    const g = createPaperFoley({ target: t as unknown as EventTarget });
    t.fire('pointerdown');
    g.dispose(); g.dispose();
    expect([log.closed, g.unlocked, g.enabled]).toEqual([1, false, false]);
    expect([g.select(), g.unlock()]).toEqual([false, false]);
    g.setEnabled(true);
    expect(g.place()).toBe(false);
    expect(log.made).toBe(1);
  });

  it('uses the shared page audio context and keeps it open on dispose', () => {
    const { log, FakeContext } = fakeAudio();
    resetSharedAudioContextForTest();
    vi.stubGlobal('AudioContext', FakeContext);
    withWindow(FakeContext);
    try {
      const shared = getSharedAudioContext();
      const f = createPaperFoley({ target: null });
      expect(f.unlock()).toBe(true);
      expect(f.select()).toBe(true);
      f.dispose();
      const g = createPaperFoley({ target: null });
      g.unlock();
      g.dispose();
      expect([log.made, log.closed]).toEqual([1, 0]);   // one shared context, never closed
      expect(getSharedAudioContext()).toBe(shared);
    } finally { resetSharedAudioContextForTest(); }
  });

  it('closes a context from an injected factory on dispose', () => {
    const { log, FakeContext } = fakeAudio();
    const f = createPaperFoley({ target: null, createContext: () => new FakeContext() as unknown as AudioContext });
    expect(f.unlock()).toBe(true);
    f.dispose();
    expect([log.made, log.closed]).toEqual([1, 1]);
  });
});
