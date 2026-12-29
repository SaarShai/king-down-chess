import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { P, N, B, R, A, L, G, M, S, O, Q, K } from '../rules/engine';
import { SOUNDS, setSound, unlockSound } from './sfx';

it('sounds check as one low note with a 220 Hz partial', () => {
  const tones: { type: string; start: number; frequencies: number[] }[] = [];
  const context = {
    createOscillator() {
      const tone = { type: 'sine', start: -1, frequencies: [] as number[] };
      tones.push(tone);
      return {
        get type() { return tone.type; },
        set type(value: string) { tone.type = value; },
        frequency: {
          setValueAtTime(value: number) { tone.frequencies.push(value); },
          exponentialRampToValueAtTime(value: number) { tone.frequencies.push(value); },
        },
        connect() {}, start(time: number) { tone.start = time; }, stop() {},
      };
    },
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    },
  } as unknown as BaseAudioContext;
  SOUNDS.check(context, {} as AudioNode, 3);
  expect(tones).toEqual([
    { type: 'triangle', start: 3, frequencies: [110, 98] },
    { type: 'sine', start: 3, frequencies: [220] },
  ]);
});

it('unlocks one audio context only when sound is on', () => {
  const resume = vi.fn(() => Promise.resolve()), make = vi.fn();
  vi.stubGlobal('AudioContext', class { constructor() { make(); } resume = resume; });
  setSound(false); unlockSound(); expect(make).not.toHaveBeenCalled();
  setSound(true); unlockSound(); unlockSound(); expect(make).toHaveBeenCalledOnce(); expect(resume).toHaveBeenCalledTimes(2);
  setSound(false); unlockSound(); expect(resume).toHaveBeenCalledTimes(2); vi.unstubAllGlobals();
});

it('does not play a delayed sample after sound is switched off and on', async () => {
  vi.resetModules();
  let decode!: (buffer: AudioBuffer) => void;
  const start = vi.fn(), stop = vi.fn();
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; resume() { return Promise.resolve(); }
    decodeAudioData() { return new Promise<AudioBuffer>(resolve => { decode = resolve; }); }
    createBufferSource() { return { buffer: null, playbackRate: { value: 1 }, connect() {}, start, stop }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  try {
    const { playArmour, setSound } = await import('./sfx');
    setSound(true); playArmour('pawnSelect');
    await vi.waitFor(() => expect(decode).toBeDefined());
    setSound(false); setSound(true); decode({} as AudioBuffer);
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledOnce());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(start).not.toHaveBeenCalled();
    playArmour('pawnSelect'); await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    setSound(false); playArmour('pawnSelect'); await Promise.resolve();
    expect(start).toHaveBeenCalledOnce(); expect(stop).toHaveBeenCalledOnce();
  } finally { vi.unstubAllGlobals(); }
});

it('cancels a pending loop and fades an active loop on stop', async () => {
  vi.resetModules();
  let decode!: (buffer: AudioBuffer) => void;
  const start = vi.fn(), stop = vi.fn(), fade = vi.fn(), sources: { loop: boolean }[] = [];
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; currentTime = 2; resume() { return Promise.resolve(); }
    decodeAudioData() { return new Promise<AudioBuffer>(resolve => { decode = resolve; }); }
    createBufferSource() { const source = { buffer: null, loop: false, playbackRate: { value: 1 }, connect() {}, start, stop }; sources.push(source); return source; }
    createGain() { return { gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: fade }, connect() {}, disconnect() {} }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  try {
    const { playArmour, setSound } = await import('./sfx');
    setSound(true); const cancel = playArmour('rookMove', true);
    await vi.waitFor(() => expect(decode).toBeDefined());
    cancel.cancel(); decode({} as AudioBuffer); await new Promise(resolve => setTimeout(resolve, 0));
    expect(start).not.toHaveBeenCalled();
    const end = playArmour('rookMove', true); await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(sources[0].loop).toBe(true); end.cancel(); end.cancel();
    expect(fade).toHaveBeenCalledWith(0, 2.012); expect(stop).toHaveBeenCalledOnce();
    setSound(false); expect(stop).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

it('fades a pick-up sound that a voice or a new pick stops, so the cut is no click', async () => {
  vi.resetModules();
  const start = vi.fn(), stop = vi.fn(), fade = vi.fn();
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; currentTime = 2; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { return { buffer: null, loop: false, playbackRate: { value: 1 }, connect() {}, start, stop }; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime: fade }, connect() {}, disconnect() {} }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  try {
    const { selectPieceSound, setSound, stopSelection } = await import('./sfx'); setSound(true);
    selectPieceSound(N); await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    stopSelection();
    expect(fade).toHaveBeenCalledWith(0, 2.012);
    expect(stop.mock.calls).toEqual([[2.012]]);
  } finally { vi.unstubAllGlobals(); }
});

it('finishes the current recording without a new repeat or an early stop', async () => {
  vi.resetModules();
  let decode!: (buffer: AudioBuffer) => void;
  const stop = vi.fn(), sources: { loop: boolean; onended?: () => void }[] = [];
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; currentTime = 2; resume() { return Promise.resolve(); }
    decodeAudioData() { return new Promise<AudioBuffer>(resolve => { decode = resolve; }); }
    createBufferSource() { const source = { loop: false, playbackRate: { value: 1 }, connect() {}, start() {}, stop, onended: undefined as (() => void) | undefined }; sources.push(source); return source; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  try {
    const { playArmour, setSound } = await import('./sfx'); setSound(true);
    const pending = playArmour('rookMove', true); await vi.waitFor(() => expect(decode).toBeDefined());
    pending.finish(); decode({} as AudioBuffer); await vi.waitFor(() => expect(sources).toHaveLength(1));
    expect(sources[0].loop).toBe(false); expect(stop).not.toHaveBeenCalled();
    sources[0].onended?.(); await pending.done;
    const playing = playArmour('rookMove', true); await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[1].loop).toBe(true); playing.finish();
    expect(sources[1].loop).toBe(false); expect(stop).not.toHaveBeenCalled();
    sources[1].onended?.(); await playing.done; setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('keeps the approved Rook C recording unchanged', () => {
  const wave = readFileSync(new URL('../../public/audio/armour/select-rook-v2-C.wav', import.meta.url));
  expect(createHash('sha256').update(wave).digest('hex')).toBe('ce30b070a945047d05216a569149fe1d7b8fc69aca5a3b58f5119011869e5096');
});

it('plays Rook C at its original speed for both loop and single play', async () => {
  vi.resetModules();
  const sources: { loop: boolean; playbackRate: { value: number } }[] = [];
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; currentTime = 0; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { const source = { loop: false, playbackRate: { value: 0 }, connect() {}, start() {}, stop() {} }; sources.push(source); return source; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    const { playArmour, setSound } = await import('./sfx'); setSound(true);
    playArmour('rookMove', true); playArmour('rookMove');
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources.map(source => [source.loop, source.playbackRate.value])).toEqual([[true, 1], [false, 1]]);
    setSound(false);
  } finally { random.mockRestore(); vi.unstubAllGlobals(); }
});

it('maps each approved piece selection to its chosen file and respects mute', async () => {
  vi.resetModules();
  const start = vi.fn(), fetcher = vi.fn(async (_url: string) => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, start, stop() {} }; }
  });
  vi.stubGlobal('fetch', fetcher);
  try {
    const { selectPieceSound, setSound } = await import('./sfx'); setSound(true);
    for (const type of [P, N, B, R, A, L, G, M, S, O, Q, K]) selectPieceSound(type);
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(10));
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      '/audio/armour/select-armour-B.wav', '/audio/armour/select-armour-A.wav',
      '/audio/armour/select-bishop-v2-B.wav', '/audio/armour/select-rook-v2-A.wav',
      '/audio/armour/select-archer-B.wav', '/audio/armour/select-paladin-A.wav',
      '/audio/armour/select-guard-r10-A.wav', '/audio/armour/select-maester-C.wav',
      '/audio/armour/select-beast-B.wav', '/audio/armour/select-ogre-B.wav',
    ]);
    setSound(false); selectPieceSound(A); await Promise.resolve(); expect(start).toHaveBeenCalledTimes(10);
  } finally { vi.unstubAllGlobals(); }
});

it('maps all six kings to the approved selection and movement files', async () => {
  vi.resetModules();
  const start = vi.fn(), fetcher = vi.fn(async (_url: string) => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; currentTime = 0; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, start, stop() {} }; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  });
  vi.stubGlobal('fetch', fetcher);
  try {
    const { selectPieceSound, movementSample, playArmour, setSound } = await import('./sfx'); setSound(true);
    const names = ['Flame', 'Frost', 'Stratus', 'Mud', 'Spirit', 'Shadow'] as const;
    for (const name of names) { selectPieceSound(K, name); playArmour(movementSample(K, name)!, true); }
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(12));
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      '/audio/armour/select-flame-r10-A.wav', '/audio/armour/select-flame-r10-B.wav',
      '/audio/armour/select-frost-r10-B.wav', '/audio/armour/select-frost-r10-A.wav',
      '/audio/armour/select-stratus-r10-B.wav', '/audio/armour/select-stratus-r10-A.wav',
      '/audio/armour/select-mud-r10-C.wav', '/audio/armour/select-mud-r10-B.wav',
      '/audio/armour/select-spirit-r10-C.wav', '/audio/armour/select-spirit-r10-A.wav',
      '/audio/armour/select-shadow-r10-C.wav', '/audio/armour/select-shadow-r10-A.wav',
    ]);
    expect([G, M, O].map(type => movementSample(type))).toEqual(['guardMove', 'maesterMove', 'ogreMove']);
    setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('uses the natural playback rate for every new approved sound', async () => {
  vi.resetModules();
  const rates: { value: number }[] = [];
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; currentTime = 0; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { const playbackRate = { value: 0 }; rates.push(playbackRate); return { playbackRate, connect() {}, start() {}, stop() {} }; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    const { playArmour, setSound } = await import('./sfx'); setSound(true);
    const names = ['guardSelect', 'guardMove', 'maesterMove', 'ogreMove', 'flameKingSelect', 'flameKingMove', 'frostKingSelect', 'frostKingMove', 'stratusKingSelect', 'stratusKingMove', 'mudKingSelect', 'mudKingMove', 'spiritKingSelect', 'spiritKingMove', 'shadowKingSelect', 'shadowKingMove'] as const;
    for (const name of names) playArmour(name);
    await vi.waitFor(() => expect(rates).toHaveLength(names.length));
    expect(rates.map(rate => rate.value)).toEqual(names.map(() => 1)); setSound(false);
  } finally { random.mockRestore(); vi.unstubAllGlobals(); }
});

it('fault 1: with no audio context the sound calls return and the game continues', async () => {
  for (const missing of [undefined, class { constructor() { throw new Error('blocked'); } }]) {
    vi.resetModules(); vi.stubGlobal('AudioContext', missing);
    try {
      const sfx = await import('./sfx'); sfx.setSound(true);
      expect(() => { sfx.unlockSound(); sfx.preloadArmour(); sfx.selectPieceSound(P); sfx.snd.move(); sfx.stopSelection(); }).not.toThrow();
      await sfx.playArmour('rookMove', true).done;
    } finally { vi.unstubAllGlobals(); }
  }
});

it('fault 4: a hidden page starts no character cue, also one that was loading when the page hid', async () => {
  vi.resetModules();
  let decode!: (buffer: AudioBuffer) => void;
  const start = vi.fn(), page = { hidden: true };
  vi.stubGlobal('document', page);
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; resume() { return Promise.resolve(); }
    decodeAudioData() { return new Promise<AudioBuffer>(resolve => { decode = resolve; }); }
    createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, start, stop() {} }; }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  try {
    const { playArmour, selectPieceSound, setSound } = await import('./sfx'); setSound(true);
    await playArmour('pawnWalkA').done; expect(fetch).not.toHaveBeenCalled();
    page.hidden = false; selectPieceSound(N); await vi.waitFor(() => expect(decode).toBeDefined());
    page.hidden = true; decode({} as AudioBuffer); await new Promise(resolve => setTimeout(resolve, 0));
    expect(start).not.toHaveBeenCalled(); setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('fault 5: a suspended context, a stalled file or a failed start leaves no queued sound', async () => {
  vi.resetModules(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let state = 'suspended', fail = false, stalled = true;
  const start = vi.fn(() => { if (fail) throw new Error('start'); }), disconnect = vi.fn();
  vi.stubGlobal('AudioContext', class {
    destination = {}; get state() { return state; }
    resume() { return state === 'running' ? Promise.resolve() : new Promise<void>(() => {}); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, disconnect, start, stop: vi.fn() }; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect }; }
  });
  vi.stubGlobal('fetch', vi.fn(() => stalled ? new Promise(() => {}) : Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
  try {
    const { playArmour, setSound } = await import('./sfx'); setSound(true);
    // A stalled file: the cue ends at its 150 ms deadline, and the shared load clears at its own deadline.
    const late = playArmour('rookMove'); await vi.advanceTimersByTimeAsync(150); await late.done;
    await vi.advanceTimersByTimeAsync(15_000); stalled = false;
    // A suspended context: the decoded cue does not start and does not wait for a later resume.
    const quiet = playArmour('rookMove'); await vi.advanceTimersByTimeAsync(150); await quiet.done;
    expect(fetch).toHaveBeenCalledTimes(2); expect(start).not.toHaveBeenCalled();
    // A start that throws disconnects its nodes and leaves nothing for Sound Off to stop.
    state = 'running'; fail = true; await playArmour('rookMove', true).done;
    expect(start).toHaveBeenCalledOnce(); expect(disconnect).toHaveBeenCalledTimes(2);
    fail = false; await vi.advanceTimersByTimeAsync(0); setSound(false);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('maps Daylight mark and knock to the approved recordings', async () => {
  vi.resetModules();
  const start = vi.fn();
  const fetcher = vi.fn(async (_url: string) => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('AudioContext', class {
    destination = {}; state = 'running'; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({} as AudioBuffer); }
    createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, start, stop() {} }; }
  });
  try {
    const { playDaylightSound, setSound } = await import('./sfx');
    setSound(true);
    playDaylightSound('mark', { piece: B });
    playDaylightSound('mark', { piece: K, king: 'Shadow' });
    playDaylightSound('mark', { piece: Q });
    playDaylightSound('knock', { piece: N });
    playDaylightSound('knock', { piece: N });
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(4));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/audio/armour/select-bishop-v2-B.wav', '/audio/armour/select-shadow-r10-C.wav',
      '/audio/armour/knight-land-A.wav', '/audio/armour/knight-land-B.wav',
    ]);
    setSound(false);
    playDaylightSound('mark', { piece: P });
    expect(fetcher).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});

/** A Web Audio stand-in for the foley path: it logs started sources, their rates and fetched files. */
function foleyAudio(fetchOk: boolean) {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const output = { gain: param(), connect() {}, disconnect: vi.fn() };
  const start = vi.fn(), frequency = param(), buffers: unknown[] = [], rates: number[] = [];
  vi.stubGlobal('AudioContext', class {
    destination = {}; currentTime = 1; sampleRate = 8; state = 'running'; resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({ decoded: true } as unknown as AudioBuffer); }
    createGain() { return output; }
    createOscillator() { return { frequency, connect() {}, start, stop() {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    createBufferSource() {
      const source = { buffer: null as unknown, playbackRate: { value: 1 }, connect: (node: AudioNode) => node, disconnect() {}, stop() {},
        start(at?: number) { start(at); buffers.push(source.buffer); rates.push(source.playbackRate.value); } };
      return source;
    }
    createBiquadFilter() { return { frequency, Q: param(), connect() {} }; }
  });
  const fetcher = vi.fn(async (_url: string) => fetchOk ? { ok: true, arrayBuffer: async () => new ArrayBuffer(0) } : { ok: false, status: 404 });
  vi.stubGlobal('fetch', fetcher);
  return { start, frequency, output, buffers, rates, fetcher };
}

function offlineEffects(worker = false) {
  vi.resetModules();
  vi.useFakeTimers();
  const events = new EventTarget(), link = { onLine: false, connection: { saveData: false } };
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('navigator', link);
  const { fetcher } = foleyAudio(true);
  const cached = new Set(['/audio/armour/select-rook-v2-C.wav', '/audio/foley/move-piece-a.mp3']);
  fetcher.mockImplementation(async url => {
    if (!link.onLine && !cached.has(url)) {
      if (worker) return { ok: false, status: 503 };
      throw new TypeError('offline');
    }
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
  });
  const log: { kind: string; cue: string }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  const reconnect = () => { link.onLine = true; events.dispatchEvent(new Event('online')); };
  const counts = async (ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms);
    return ['armour', 'foley'].map(group => fetcher.mock.calls.filter(([url]) => url.startsWith(`/audio/${group}/`)).length);
  };
  return { counts, cached, link, events, reconnect, log, fetcher };
}

it.each([false, true])('backs off bulk effects, keeps requested cues and retries on reconnect (worker=%s)', async worker => {
  const { counts, cached, reconnect, log } = offlineEffects(worker);
  try {
    const sfx = await import('./sfx');
    const taps = [];
    for (let i = 0; i < 6; i++) { sfx.unlockSound(); taps.push(await counts(500)); }
    sfx.playArmour('rookMove');
    sfx.snd.move();
    const hits = await counts();
    // Two earlier misses become available locally. The bulk pause must not block first use.
    cached.add('/audio/armour/select-armour-B.wav');
    cached.add(sfx.FOLEY_SAMPLES['card-slide']);
    sfx.playArmour('pawnSelect');
    sfx.playDaylightSound('lift');
    await vi.advanceTimersByTimeAsync(0);
    sfx.playDaylightSound('lift');
    const demand = await counts();
    reconnect();
    const reconnected = await counts();
    sfx.unlockSound();
    const trace = { taps, hits, demand, reconnected, next: await counts() };
    expect(trace, JSON.stringify(trace)).toEqual({
      taps: Array(6).fill([33, 4]), hits: [33, 4], demand: [34, 5], reconnected: [65, 47], next: [65, 47],
    });
    expect(log.map(({ kind, cue }) => [kind, cue])).toEqual([
      ['foley', 'move-piece-a'], ['armour', 'rookMove'], ['synth', 'card-slide'], ['armour', 'pawnSelect'], ['foley', 'card-slide'],
    ]);
    expect(sfx.isFoleyReady('ui-rewind')).toBe(true);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it.each(['during', 'after', 'online-start'] as const)('restores the requested sounds on reconnect (%s)', async order => {
  const { counts, link, events, reconnect, fetcher } = offlineEffects();
  try {
    const sfx = await import('./sfx');
    const ok = fetcher.getMockImplementation()!;
    let reject!: () => void;
    const missing = new Promise<never>((_, fail) => { reject = () => fail(new TypeError('disconnected')); });
    fetcher.mockImplementation(() => missing);
    link.onLine = order === 'online-start';
    sfx.unlockSound();
    expect(await counts()).toEqual([33, 4]);
    link.onLine = false;
    events.dispatchEvent(new Event('offline'));
    fetcher.mockImplementation(ok);
    if (order === 'during') reconnect();
    reject();
    await counts();
    if (order !== 'during') reconnect();
    expect(await counts()).toEqual([66, 48]);
    expect(sfx.isFoleyReady('ui-tick')).toBe(true);
    sfx.unlockSound();
    expect(await counts()).toEqual([66, 48]);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('retries a requested cue if its offline request fails after reconnect', async () => {
  const { counts, reconnect, fetcher } = offlineEffects();
  try {
    const sfx = await import('./sfx');
    sfx.preloadFoley();
    await counts();
    let fail!: () => void;
    fetcher.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new TypeError('offline')); }));
    sfx.playDaylightSound('tick');
    await counts();
    reconnect();
    await counts();
    fail();
    await counts();
    expect(sfx.isFoleyReady('ui-tick')).toBe(true);
    expect(fetcher.mock.calls.filter(([path]) => path === sfx.FOLEY_SAMPLES['ui-tick'])).toHaveLength(2);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('retries foley alone on reconnect and can still use a cached cue beyond the stopped queue', async () => {
  const { counts, cached, reconnect, log } = offlineEffects();
  try {
    const sfx = await import('./sfx');
    cached.add(sfx.FOLEY_SAMPLES['ui-rewind']);
    sfx.preloadFoley();
    expect(await counts()).toEqual([0, 4]);
    sfx.preloadFoley();
    for (let i = 0; i < 2; i++) {
      sfx.playDaylightSound('rewind');
      sfx.playDaylightSound('tick');
      expect(await counts()).toEqual([0, 6]);
    }
    expect(log.map(e => e.kind)).toEqual(['synth', 'synth', 'foley', 'synth']);
    reconnect();
    expect(await counts()).toEqual([0, 6 + 42]);
    expect(sfx.isFoleyReady('ui-tick')).toBe(true);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it.each(['mute', 'Save-Data', 'pagehide', 'hidden'])('does not restart bulk effects during %s', async gate => {
  const { counts, link, events, reconnect } = offlineEffects();
  try {
    const sfx = await import('./sfx');
    sfx.unlockSound(false);
    expect(await counts()).toEqual([0, 0]);
    sfx.unlockSound();
    expect(await counts()).toEqual([33, 4]);
    if (gate === 'mute') sfx.setSound(false);
    if (gate === 'Save-Data') link.connection.saveData = true;
    if (gate === 'pagehide') events.dispatchEvent(new Event('pagehide'));
    if (gate === 'hidden') vi.stubGlobal('document', { hidden: true });
    reconnect();
    expect(await counts()).toEqual([33, 4]);
    if (gate === 'Save-Data') {
      sfx.unlockSound();
      sfx.playArmour('pawnSelect');
      sfx.playDaylightSound('tick');
      expect(await counts()).toEqual([34, 5]);
    }
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('keeps the widget on its injected samples even offline with Save-Data', async () => {
  const { counts, link, log } = offlineEffects();
  link.connection.saveData = true;
  vi.stubGlobal('__KINGDOWN_ARMOUR_MODULE__', 'data:text/javascript,export default new Proxy({},{get:()=>""})');
  try {
    const sfx = await import('./sfx');
    const decode = vi.spyOn(AudioContext.prototype, 'decodeAudioData');
    sfx.unlockSound();
    sfx.playArmour('pawnSelect');
    sfx.playDaylightSound('tick');
    expect(await counts()).toEqual([0, 0]);
    expect(decode).toHaveBeenCalledTimes(33);
    expect(log.map(e => e.kind)).toEqual(['synth', 'armour']);
    decode.mockRestore();
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('retries a transient online miss on the next user action', async () => {
  vi.resetModules();
  vi.useFakeTimers();
  const { fetcher } = foleyAudio(true);
  const url = '/audio/armour/select-armour-B.wav';
  fetcher.mockImplementation(async path => {
    if (path === url) throw new TypeError('Temporary network failure');
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
  });
  try {
    const sfx = await import('./sfx');
    sfx.unlockSound();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher.mock.calls.filter(([path]) => path === url)).toHaveLength(1);
    fetcher.mockClear();
    sfx.unlockSound();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([url]);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('retries missing bulk effects after 30 seconds without a connection event', async () => {
  vi.stubGlobal('navigator', { onLine: false });
  vi.resetModules();
  vi.useFakeTimers();
  const { fetcher } = foleyAudio(false);
  try {
    const sfx = await import('./sfx');
    sfx.unlockSound();
    vi.setSystemTime(Date.now() - 60_000);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetcher).toHaveBeenCalledTimes(33 + 44);
    fetcher.mockImplementation(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
    sfx.unlockSound();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(33 + 44);
    sfx.unlockSound();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(2 * (33 + 44));
    expect(sfx.isFoleyReady('ui-rewind')).toBe(true);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('warms one room outside the gesture while the first hit can still use it immediately', async () => {
  vi.resetModules();
  const work: (() => void)[] = [];
  vi.stubGlobal('requestIdleCallback', (run: () => void) => work.push(run));
  foleyAudio(true);
  try {
    const { unlockSound, setSound } = await import('./sfx');
    const gain = vi.spyOn(AudioContext.prototype,'createGain');
    setSound(true);
    unlockSound(false); unlockSound(false);
    expect(work).toHaveLength(1);
    expect(gain).not.toHaveBeenCalled();
    work.shift()!();
    expect(gain).toHaveBeenCalled();
    unlockSound(false);
    expect(work).toHaveLength(0);
    gain.mockRestore();
  } finally { vi.unstubAllGlobals(); }
});

it('starts the short body of a cut on the same clock tick as steel and keeps it silent on mute', async () => {
  vi.resetModules();
  const { start, frequency, buffers } = foleyAudio(true);
  try {
    const { unlockSound, preloadFoley, isFoleyReady, setSound, signature } = await import('./sfx');
    vi.stubGlobal('requestIdleCallback',(run: () => void) => run());
    setSound(true);
    unlockSound(false);
    expect(start.mock.calls).toEqual([[0]]); // The one-sample unlock plays before any attack.
    start.mockClear();
    buffers.length = 0;
    preloadFoley();
    await vi.waitFor(() => expect(isFoleyReady('sword-cleave')).toBe(true));
    signature.cutSteel();
    expect(buffers).toHaveLength(2);
    expect(start.mock.calls).toEqual([[1],[1]]);
    expect(frequency.setValueAtTime).not.toHaveBeenCalled();
    signature.cutSteel();
    expect(buffers[3]).toBe(buffers[1]);
    setSound(false);
    signature.cutSteel();
    expect(start).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});

it('plays every Daylight foley cue at once as a warm synth while its file is not decoded, also offline', async () => {
  vi.resetModules();
  const { start, frequency, output, buffers, fetcher } = foleyAudio(false);
  const random = vi.spyOn(Math, 'random').mockReturnValue(.5);
  try {
    const { playDaylightSound, setSound } = await import('./sfx');
    setSound(true);
    playDaylightSound('tick');
    // The old tick recipe, now under a warm lowpass.
    expect(frequency.setValueAtTime.mock.calls).toEqual([[3200, 1.005], [1500, 1.005]]);
    expect(frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(1100, expect.closeTo(1.039));
    expect(frequency.value).toBe(5200);
    for (const name of ['press', 'ting', 'clink', 'pass', 'arrive', 'fire', 'rewind', 'no', 'lift', 'whoosh', 'wind', 'ice',
      'mud', 'spirit', 'shadow', 'swordDraw', 'swordWhoosh', 'swordCleave', 'kingTopple', 'giveCheck', 'draw', 'tock', 'timeUp', 'victory', 'defeat', 'sacrifice',
      'shove', 'shotDraw', 'shotHit', 'chain', 'swap', 'impact', 'check', 'knock'] as const) {
      start.mockClear();
      playDaylightSound(name);
      expect(start, name).toHaveBeenCalled();
    }
    // A 404 never throws and never plays a file; each cue tried its file once.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(buffers.every(buffer => buffer === null || (buffer as { decoded?: boolean }).decoded !== true)).toBe(true);
    expect(fetcher.mock.calls.every(([url]) => /^\/audio\/foley\/[a-z-]+\.mp3$/.test(url))).toBe(true);
    setSound(false);
    start.mockClear(); playDaylightSound('fire');
    expect(start).not.toHaveBeenCalled();
    expect(output.disconnect).toHaveBeenCalledOnce();
  } finally { random.mockRestore(); vi.unstubAllGlobals(); }
});

it('preloads the 44 foley files after unlock and then plays the decoded files with A/B takes and a small pitch variation', async () => {
  vi.resetModules();
  const { buffers, rates, fetcher } = foleyAudio(true);
  const log: { kind: string; cue: string; file?: string }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  try {
    const { FOLEY_SAMPLES, isFoleyReady, playDaylightSound, setSound, snd, unlockSound } = await import('./sfx');
    const files = Object.values(FOLEY_SAMPLES);
    expect(files).toHaveLength(44);
    expect(new Set(files).size).toBe(44);
    for (const file of files) expect(file).toMatch(/^\/audio\/foley\/[a-z0-9-]+\.mp3$/);
    setSound(true); unlockSound();
    await vi.waitFor(() => expect(isFoleyReady('ui-rewind')).toBe(true));
    const foley = fetcher.mock.calls.map(([url]) => url).filter(url => url.startsWith('/audio/foley/'));
    expect(foley.sort()).toEqual([...files].sort());
    buffers.length = 0; rates.length = 0; log.length = 0;
    snd.move(); snd.move(); snd.capture(); snd.capture(); playDaylightSound('tick');
    expect(buffers).toHaveLength(5);
    expect(buffers.every(buffer => (buffer as { decoded?: boolean }).decoded)).toBe(true);
    expect(log.map(entry => entry.cue)).toEqual(['move-piece-a', 'move-piece-b', 'capture-heavy-a', 'capture-heavy-b', 'ui-tick']);
    expect(log.every(entry => entry.kind === 'foley' && entry.file === FOLEY_SAMPLES[entry.cue as keyof typeof FOLEY_SAMPLES])).toBe(true);
    for (const [i, rate] of rates.entries()) {
      const base = i === 2 || i === 3 ? 1.1 : 1;
      expect(rate).toBeGreaterThanOrEqual(base * 2 ** (-35 / 1200));
      expect(rate).toBeLessThanOrEqual(base * 2 ** (35 / 1200));
    }
    setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('keeps both turn chimes in tune and below the quietest capture', async () => {
  vi.resetModules();
  foleyAudio(true);
  const log: { cue: string; pitch: number; volume: number }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  try {
    const { isFoleyReady, playDaylightSound, setSound, unlockSound } = await import('./sfx');
    setSound(true); unlockSound();
    await vi.waitFor(() => expect(isFoleyReady('ui-arrive')).toBe(true));
    log.length = 0;
    playDaylightSound('ting'); playDaylightSound('arrive');
    expect(log.map(e => e.cue)).toEqual(['ui-ting','ui-arrive']);
    for (const e of log) {
      expect(e.pitch).toBeCloseTo(2 ** (3 / 12)); // D to F, the key of the music
      expect(e.volume).toBeGreaterThan(.28);
      expect(e.volume).toBeLessThan(.35);
    }
    setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('raises each Beast chain hit by five semitones and a little gain, clamped at the third hit', async () => {
  vi.resetModules();
  foleyAudio(true);
  const log: { cue: string; pitch: number; volume: number }[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  const random = vi.spyOn(Math, 'random').mockReturnValue(.5);
  try {
    const { isFoleyReady, playChainHit, setSound, unlockSound } = await import('./sfx');
    setSound(true); unlockSound();
    await vi.waitFor(() => expect(isFoleyReady('chain-slash')).toBe(true));
    log.length = 0;
    for (const combo of [0, 1, 2, 7, -3, Number.NaN]) playChainHit(combo);
    expect(log.map(entry => entry.cue)).toEqual(Array(6).fill('chain-slash'));
    const semitone = 2 ** (1 / 12);
    expect(log.map(entry => entry.pitch)).toEqual([1, semitone ** 5, semitone ** 10, semitone ** 10, 1, 1].map(value => expect.closeTo(value, 6)));
    expect(log.map(entry => entry.volume)).toEqual([1, 1.12, 1.24, 1.24, 1, 1].map(value => expect.closeTo(value, 6)));
    setSound(false);
  } finally { random.mockRestore(); vi.unstubAllGlobals(); }
});

it('keeps SOUNDS.shot peaks below clipping, initializes envelope gain at t=0, and guards synth play on hidden pages or non-running contexts', async () => {
  const peaks: number[] = [];
  const starts: Array<[number, number]> = [];
  const gainCtx = {
    createOscillator() { return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; },
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; },
    createBufferSource() { return { buffer: null, connect: (n: AudioNode) => n, start() {}, stop() {} }; },
    createBiquadFilter() { return { type: 'highpass', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 1 }, connect() {} }; },
    createGain() {
      return {
        gain: {
          setValueAtTime(v: number, at: number) { starts.push([v, at]); },
          exponentialRampToValueAtTime(v: number) { if (v > 0.01) peaks.push(v); },
          linearRampToValueAtTime(v: number) { if (v > 0.01) peaks.push(v); },
        },
        connect() {},
      };
    },
  } as unknown as BaseAudioContext;
  SOUNDS.shot(gainCtx, {} as AudioNode, 1);
  expect(peaks.length).toBeGreaterThan(0);
  expect(Math.max(...peaks)).toBeLessThanOrEqual(0.2);
  expect(starts).toContainEqual([0.0001, 0]);

  vi.resetModules();
  const start = vi.fn(), page = { hidden: true };
  let state: AudioContextState | 'interrupted' = 'running';
  vi.stubGlobal('document', page);
  vi.stubGlobal('AudioContext', undefined);
  vi.stubGlobal('webkitAudioContext', class {
    destination = {}; currentTime = 1; sampleRate = 8;
    get state() { return state; }
    resume() { return Promise.resolve(); }
    createGain() { return { gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    createOscillator() { return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start, stop() {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    createBufferSource() { return { connect: (n: AudioNode) => n, start, stop() {} }; }
    createBiquadFilter() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 1 }, connect() {} }; }
  });
  try {
    const sfx = await import('./sfx');
    sfx.setSound(true);
    sfx.snd.move();                                                 // hidden page: silent
    expect(start).not.toHaveBeenCalled();
    page.hidden = false; state = 'interrupted';
    sfx.snd.move();                                                 // interrupted context: no queued burst
    expect(start).not.toHaveBeenCalled();
    state = 'running';
    sfx.snd.move();                                                 // running via webkitAudioContext: plays
    expect(start).toHaveBeenCalled();
    sfx.setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('plays a cue after resume() resolves within 200 ms on an unlocking tap', async () => {
  vi.resetModules();
  const start = vi.fn();
  let state: AudioContextState = 'suspended';
  vi.stubGlobal('AudioContext', class {
    destination = {}; currentTime = 1; sampleRate = 8;
    get state() { return state; }
    resume() { state = 'running'; return Promise.resolve(); }
    createGain() { return { gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    createOscillator() { return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start, stop() {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    createBufferSource() { return { connect: (n: AudioNode) => n, start, stop() {} }; }
    createBiquadFilter() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 1 }, connect() {} }; }
  });
  try {
    const sfx = await import('./sfx');
    sfx.setSound(true);
    sfx.snd.move();
    await vi.waitFor(() => expect(start).toHaveBeenCalled());
    sfx.setSound(false);
  } finally { vi.unstubAllGlobals(); }
});

it('stops queued foley preloads on pagehide and resumes on pageshow', async () => {
  vi.resetModules();
  const listeners = new Map<string, () => void>();
  vi.stubGlobal('addEventListener', (name: string, fn: () => void) => { listeners.set(name, fn); });
  const pending: (() => void)[] = [];
  foleyAudio(true);
  const fetcher = vi.fn((url: string) => {
    if (!url.startsWith('/audio/foley/')) return Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
    return new Promise<{ ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }>(resolve => {
      pending.push(() => resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
    });
  });
  vi.stubGlobal('fetch', fetcher);
  try {
    const { isFoleyReady, setSound, unlockSound } = await import('./sfx');
    setSound(true);
    unlockSound();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(pending).toHaveLength(4);
    listeners.get('pagehide')?.();
    for (const done of pending.splice(0)) done();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(pending).toHaveLength(0);
    expect(isFoleyReady('ui-rewind')).toBe(false);
    listeners.get('pageshow')?.();
    unlockSound();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(pending).toHaveLength(4);
    for (;;) {
      const batch = pending.splice(0);
      if (!batch.length) break;
      for (const done of batch) done();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    await vi.waitFor(() => expect(isFoleyReady('ui-rewind')).toBe(true));
    setSound(false);
  } finally { vi.unstubAllGlobals(); }
});
