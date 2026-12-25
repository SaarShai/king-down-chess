import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyDeckle, initPaperSkin } from './paper-skin';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../../render/audio-context';

function mockRoot(opts: { canvas2d?: boolean; toBlobNull?: boolean } = {}) {
  const dataset: Record<string, string> = {};
  const styleMap = new Map<string, string>();
  const style = {
    setProperty: (k: string, v: string) => { styleMap.set(k, v); },
    removeProperty: (k: string) => { styleMap.delete(k); },
    getPropertyValue: (k: string) => styleMap.get(k) ?? '',
  };
  const canvasCtx = opts.canvas2d
    ? {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        fillRect: () => {},
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => {},
        beginPath: () => {},
        moveTo: () => {},
        quadraticCurveTo: () => {},
        stroke: () => {},
        ellipse: () => {},
        fill: () => {},
      }
    : null;
  const ownerDocument = {
    createElement: (tag: string) =>
      tag === 'canvas'
        ? {
            width: 0,
            height: 0,
            getContext: () => canvasCtx,
            toBlob: (cb: (b: Blob | null) => void) => cb(opts.toBlobNull ? null : new Blob(['x'], { type: 'image/webp' })),
            toDataURL: () => 'data:image/png;base64,AAAA',
          }
        : {},
  };
  return {
    root: { dataset, style, ownerDocument } as unknown as HTMLElement,
    dataset,
    styleMap,
  };
}

describe('paper-skin activation & lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is inactive by default and leaves the root untouched', () => {
    const { root, dataset, styleMap } = mockRoot();
    const skin = initPaperSkin({ enabled: false, root });
    expect(skin.active).toBe(false);
    expect(dataset.skin).toBeUndefined();
    expect(dataset.paperTiles).toBeUndefined();
    expect(styleMap.size).toBe(0);
    skin.setSound(true);
    skin.setReducedMotion(true);
    skin.playFlap('turn-commit');
    skin.dispose();
    expect(skin.active).toBe(false);
  });

  it('activates data-skin="paper", generates 6 paperSheet tiles on idle, and cleans up in dispose()', async () => {
    let seq = 0;
    const created: string[] = [];
    const revoked: string[] = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const u = `blob:paper-${++seq}`;
      created.push(u);
      return u;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u: string) => {
      revoked.push(u);
    });

    const { root, dataset, styleMap } = mockRoot({ canvas2d: true });
    vi.stubGlobal('document', root.ownerDocument);
    const skin = initPaperSkin({ enabled: true, root });

    expect(skin.active).toBe(true);
    expect(dataset.skin).toBe('paper');
    expect(dataset.paperTiles).toBeUndefined();

    await vi.waitFor(() => {
      expect(dataset.paperTiles).toBe('ready');
    });
    for (const name of ['page', 'page2', 'table', 'kraft', 'vellum', 'charcoal']) {
      expect(styleMap.get(`--paper-${name}`)).toMatch(/^url\(blob:paper-\d+\)$/);
    }
    expect(created).toHaveLength(6);

    skin.dispose();
    expect(skin.active).toBe(false);
    expect(dataset.skin).toBeUndefined();
    expect(dataset.paperTiles).toBeUndefined();
    expect(styleMap.size).toBe(0);
    expect(new Set(revoked)).toEqual(new Set(created));
  });

  it('falls back to toDataURL when toBlob yields null', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:unused');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const { root, dataset, styleMap } = mockRoot({ canvas2d: true, toBlobNull: true });
    vi.stubGlobal('document', root.ownerDocument);
    const skin = initPaperSkin({ enabled: true, root });
    await vi.waitFor(() => {
      expect(dataset.paperTiles).toBe('ready');
    });
    expect(styleMap.get('--paper-page')).toBe('url(data:image/png;base64,AAAA)');
    skin.dispose();
  });

  it('is safe in SSR / no-canvas / missing-matchMedia environments', async () => {
    vi.useFakeTimers();
    const { root, dataset, styleMap } = mockRoot({ canvas2d: false });
    const skin = initPaperSkin({ enabled: true, sound: true, root });
    expect(dataset.skin).toBe('paper');
    await vi.runAllTimersAsync();
    expect(dataset.paperTiles).toBeUndefined();
    expect(styleMap.size).toBe(0);
    skin.playFlap('sheet-open', 'menu');
    skin.dispose();
  });

  it('refuses to clip interactive controls with applyDeckle', async () => {
    const setProperty = vi.fn();
    const btn = {
      matches: (sel: string) => sel.includes('button'),
      getBoundingClientRect: () => ({ width: 120, height: 48 }),
      style: { setProperty },
    } as unknown as HTMLElement;
    expect(await applyDeckle(btn, { seed: 7 })).toBe(false);
    expect(setProperty).not.toHaveBeenCalled();

    const deco = {
      matches: () => false,
      getBoundingClientRect: () => ({ width: 240, height: 180 }),
      style: { setProperty },
    } as unknown as HTMLElement;
    expect(await applyDeckle(deco, { seed: 7 })).toBe(true);
    expect(setProperty).toHaveBeenCalledWith('--cut', expect.stringMatching(/^polygon\(/));
  });

  it('gates PaperSound foley behind first gesture, sound=true, and reducedMotion=false', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const started: number[] = [];
    const masterSetTarget = vi.fn();
    const closeCtx = vi.fn(() => Promise.resolve());

    class FakeAudioContext {
      sampleRate = 48000;
      currentTime = 1;
      state = 'running';
      destination = {};
      createGain() {
        return { gain: { value: 1, setTargetAtTime: masterSetTarget }, connect: () => {} };
      }
      createConvolver() {
        return { normalize: false, buffer: null, connect: () => {} };
      }
      createWaveShaper() {
        return { curve: null, connect: () => {} };
      }
      createBuffer(channels: number, length: number) {
        const ch = new Float32Array(length);
        return { duration: length / 48000, numberOfChannels: channels, getChannelData: () => ch };
      }
      createBufferSource() {
        return { buffer: null, connect: () => {}, start: (when: number) => started.push(when) };
      }
      createStereoPanner() {
        return { pan: { value: 0 }, connect: () => {} };
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        return closeCtx();
      }
    }

    const fakeWin = {
      AudioContext: FakeAudioContext,
      addEventListener: (ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      },
    };
    vi.stubGlobal('window', fakeWin);

    const { root } = mockRoot({ canvas2d: false });
    const skin = initPaperSkin({ enabled: true, sound: false, reducedMotion: false, root });
    expect(listeners.get('pointerdown')?.size ?? 0).toBe(0);
    skin.playFlap('turn-commit');
    expect(started).toHaveLength(0);

    skin.setSound(true);
    expect(listeners.get('pointerdown')?.size).toBe(1);

    // Before first gesture, playFlap is silent.
    skin.playFlap('card-arm', 'firestarter');
    expect(started).toHaveLength(0);

    // First gesture unlocks PaperSound lazily.
    for (const fn of [...(listeners.get('pointerdown') ?? [])]) fn();
    await vi.waitFor(() => {
      expect(listeners.get('pointerdown')?.size ?? 0).toBe(0);
    });

    skin.playFlap('turn-commit');
    expect(started).toHaveLength(1);

    // Reduced motion blocks further flaps.
    skin.setReducedMotion(true);
    skin.playFlap('sheet-open', 'settings');
    expect(started).toHaveLength(1);

    // Sound off mutes and blocks flaps.
    skin.setReducedMotion(false);
    skin.setSound(false);
    skin.playFlap('sheet-close', 'settings');
    expect(started).toHaveLength(1);

    skin.dispose();
    expect(closeCtx).toHaveBeenCalledOnce();
  });

  it('opens no audio when the page repeats its sound setting, only when the player changes it', () => {
    const made = vi.fn(); resetSharedAudioContextForTest();
    const AudioContext = class { state = 'suspended'; destination = {}; constructor() { made(); } resume() { return Promise.resolve(); } };
    vi.stubGlobal('AudioContext', AudioContext);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('window', { AudioContext, addEventListener() {}, removeEventListener() {} });
    const { root } = mockRoot({ canvas2d: false });
    const skin = initPaperSkin({ enabled: true, sound: true, reducedMotion: false, root });
    skin.setSound(true); // The board code has arrived.
    expect(made).not.toHaveBeenCalled();
    skin.setSound(false); skin.setSound(true);
    expect(made).toHaveBeenCalledOnce();
    skin.dispose(); resetSharedAudioContextForTest();
  });

  it('uses the shared page audio context and keeps it open on dispose', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const closeCtx = vi.fn(() => Promise.resolve()), disconnect = vi.fn();
    const node = () => ({ connect: () => {}, disconnect });
    class SharedContext {
      sampleRate = 44100; currentTime = 1; state = 'running'; destination = {};
      createGain() { return { ...node(), gain: { value: 1, setTargetAtTime() {} } }; }
      createConvolver() { return { ...node(), normalize: false, buffer: null }; }
      createWaveShaper() { return { ...node(), curve: null }; }
      createBuffer(_channels: number, length: number) { const ch = new Float32Array(length); return { duration: length / 44100, getChannelData: () => ch }; }
      createBufferSource() { return { ...node(), buffer: null, start() {} }; }
      createStereoPanner() { return { ...node(), pan: { value: 0 } }; }
      resume() { return Promise.resolve(); }
      close() { return closeCtx(); }
    }
    resetSharedAudioContextForTest();
    vi.stubGlobal('AudioContext', SharedContext);
    vi.stubGlobal('window', {
      AudioContext: SharedContext,
      addEventListener: (ev: string, fn: () => void) => { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev)!.add(fn); },
      removeEventListener: (ev: string, fn: () => void) => { listeners.get(ev)?.delete(fn); },
    });
    try {
      const shared = getSharedAudioContext();
      const skin = initPaperSkin({ enabled: true, sound: true, reducedMotion: false, root: mockRoot().root });
      for (const fn of [...(listeners.get('pointerdown') ?? [])]) fn();
      await vi.waitFor(() => expect(listeners.get('pointerdown')?.size ?? 0).toBe(0));
      skin.dispose();
      expect(closeCtx).not.toHaveBeenCalled();
      expect(disconnect).toHaveBeenCalledOnce();
      expect(getSharedAudioContext()).toBe(shared);
    } finally { resetSharedAudioContextForTest(); }
  });
});

describe('paper-skin CSS static audit', () => {
  it('keeps the New game sunset behind Versus and lets the seal fade with the scene', () => {
    const stage = readFileSync(new URL('./table-versus.css', import.meta.url), 'utf8');
    const hud = readFileSync(new URL('./paper-skin-hud.css', import.meta.url), 'utf8');
    expect(stage).toMatch(/\.play-versus::before\s*\{[^}]*var\(--vista\)[^}]*var\(--night\)/);
    expect(hud).not.toMatch(/\.play-versus::before\s*\{[^}]*vellum/);
    expect(hud).toMatch(/kd-paper-versus-crest [^;]+ backwards;/);
  });

  const tokensPath = new URL('./paper-skin-tokens.css', import.meta.url);
  const rootCssPath = new URL('./paper-skin.css', import.meta.url);
  const cssFiles = ['paper-skin-tokens.css', 'paper-skin.css', 'paper-skin-hud.css', 'paper-skin-screens.css'];

  it('defines Direction A tokens, zero-JS fallbacks, curves, and all 14 reading-b hooks', () => {
    const tokens = readFileSync(tokensPath, 'utf8');
    const rootCss = readFileSync(rootCssPath, 'utf8');
    expect(tokens).toContain(":root[data-skin='paper']");
    for (const tok of [
      '--kd-table: #ebe2cd',
      '--kd-table-lamp: #f3ecdc',
      '--kd-table-edge: #ddd0b6',
      '--kd-page: #f2e9d6',
      '--kd-page-2: #e9dcc1',
      '--kd-kraft: #d7c6a1',
      '--kd-kraft-deep: #bfa77f',
      '--kd-edge: #cdb994',
      '--kd-core: #fbf6ea',
      '--kd-ink: #33251a',
      '--kd-ink-2: #5c4632',
      '--kd-ink-3: #6e5a45',
      '--kd-anchor: #736853',
      '--kd-brass: #c9973f',
      '--kd-brass-deep: #9a6f2c',
      '--kd-gilt: #a37d35',
      '--kd-wax: #9b3324',
      '--kd-wax-deep: #7a2518',
      '--kd-teal: #2f6f73',
      '--kd-teal-deep: #1f4f53',
      '--kd-vellum: #e6dfc8',
      '--kd-charcoal: #3a332d',
      '--kd-slate: #928c7b',
      '--kd-shadow: 70 48 28',
      '--kd-surround: #2a1a12',
      '--paper-fallback:',
      '--paper-page:',
      '--paper-page2:',
      '--paper-table:',
      '--paper-kraft:',
      '--paper-vellum:',
      '--paper-charcoal:',
      '--kd-cut:',
      '--kd-cut-dark:',
      '--kd-contact:',
      '--kd-cast:',
      '--kd-cast-lift:',
      '--kd-cast-small:',
      '--kd-deboss:',
      '--paper-up:',
      '--paper-down:',
      '--paper-pop:',
      '--paper-sheet:',
    ]) {
      expect(tokens, tok).toContain(tok);
    }
    for (const hook of [
      '--ink:',
      '--soft:',
      '--line:',
      '--line-2:',
      '--raised:',
      '--vellum:',
      '--teal:',
      '--cinzel:',
      '--sans:',
      '--brass-p:',
      '--brass-1:',
      '--frost:',
      '--shadow:',
      '--paper:',
    ]) {
      expect(tokens, hook).toContain(hook);
    }
    expect(rootCss).toContain("@import './paper-skin-tokens.css';");
    expect(rootCss).toContain("@import './paper-skin-hud.css';");
    expect(rootCss).toContain("@import './paper-skin-screens.css';");
  });

  it('has zero forbidden pure black/white tokens or glossy linear-gradient(180deg) across paper-skin-*.css', () => {
    for (const file of cssFiles) {
      const url = new URL(`./${file}`, import.meta.url);
      if (!existsSync(url)) continue;
      const css = readFileSync(url, 'utf8');
      expect(css, `${file} #000`).not.toMatch(/#000(?:000)?(?![0-9a-f])/i);
      expect(css, `${file} #fff`).not.toMatch(/#fff(?:fff)?(?![0-9a-f])/i);
      expect(css, `${file} black`).not.toMatch(/(?<![-\w])black(?![-\w])/i);
      expect(css, `${file} white`).not.toMatch(/(?<![-\w])white(?![-\w])/i);
      expect(css, `${file} glossy 180deg`).not.toMatch(/linear-gradient\(\s*180deg/i);
    }
  });

  it('uses the darker caption ink on both Home surfaces and gates paper hover feedback by pointer precision', () => {
    const base = readFileSync(new URL('./menus.css', import.meta.url), 'utf8');
    const screens = readFileSync(new URL('./paper-skin-screens.css', import.meta.url), 'utf8');
    expect(base).toMatch(/\.home-secondary-actions \.kd-button\s*\{[^}]*color: #5c4632/);
    expect(screens).toMatch(/\.home-secondary-actions \.kd-button\s*\{[^}]*color: var\(--kd-ink-2, #5c4632\)/);
    expect(readFileSync(tokensPath, 'utf8')).toContain('--kd-ink-2: #5c4632');
    for (const query of screens.matchAll(/@media ([^{]*\(hover: hover\)[^{]*)\{/g)) {
      expect(query[1]).toContain('(pointer: fine)');
    }
  });

  it('includes Hybrid Direction B accents and verified motion-lab curves (card-arm, wax-commit, sheet-fold)', () => {
    const tokens = readFileSync(tokensPath, 'utf8');
    const hud = readFileSync(new URL('./paper-skin-hud.css', import.meta.url), 'utf8');
    const screens = readFileSync(new URL('./paper-skin-screens.css', import.meta.url), 'utf8');
    expect(hud).toContain('.kd-paper-ledger-deco');
    expect(hud).toContain('.kd-paper-pin');
    expect(hud).toContain('hyphens: none');
    expect(hud).toContain('.kd-paper-diorama');
    expect(hud).toContain('repeating-linear-gradient(to right, rgb(70 48 28 / .44)');
    for (const curve of [
      '--kd-ease-card-arm:',
      '--kd-ease-card-disarm:',
      '--kd-ease-wax-press:',
      '--kd-ease-wax-release:',
      '--kd-ease-wax-stamp:',
      '--kd-ease-sheet-enter:',
      '--kd-ease-sheet-close:',
      '--kd-ease-versus-unfold:',
      '--kd-ease-versus-crest:',
      '--kd-ease-victory-stamp:',
      '--kd-ease-victory-ribbon:',
      '--kd-motion-scale: 0.5',
    ]) {
      expect(tokens, curve).toContain(curve);
    }
    expect(tokens).toContain('--kd-teal-ink: #265c60');
    expect(tokens).toContain('@supports (animation-timing-function: linear(0, 1))');
    expect(screens).toContain('translate3d(0, 114%, 0) rotate(-4deg)');
    expect(hud).toContain(".play-board-host[data-engine='papercraft'] + .play-grid .play-square:focus-visible");
    expect(hud).toContain("[data-moment='win'] .play-board:has(> .play-board-host[data-engine='papercraft'])::after");
    expect(hud).toContain(".kd-paper-diorama[data-outcome='loss']");
    expect(hud).toContain('.kd-paper-diorama-draw-own');
    expect(hud).toContain('#7a7468');
    expect(hud).toContain('.play-reader:has(.play-check)');
    expect(screens).toContain('.daylight-help-promotions .kd-button');
    expect(hud).toContain('kd-paper-versus-unfold');
    expect(hud).toContain('kd-paper-victory-stamp');
  });

  it('builds distinct King dioramas for win, loss, and draw results', () => {
    const src = readFileSync(new URL('./paper-skin.ts', import.meta.url), 'utf8');
    expect(src).toContain("diorama.dataset.outcome = outcome");
    expect(src).toContain("outcome === 'loss'");
    expect(src).toContain('kd-paper-diorama-draw-own');
    expect(src).toContain('kd-paper-diorama-draw-opp');
  });
});
