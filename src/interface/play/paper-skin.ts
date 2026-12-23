import './paper-skin.css';
import type { PaperSound } from '../../render/papercraft/lib/paper-sound.js';
import { installBoardCursor } from './board-cursor';
import { kneelArt, pieceArt, poseArt } from './piece-art';
import { unlockSharedAudioContext } from '../../render/audio-context';

export type PaperFlapKind = 'sheet-open' | 'sheet-close' | 'card-arm' | 'turn-commit';

export const PAPER_MOTION_CURVES = {
  cardArm:
    'linear(0, 0.0441, 0.1526, 0.2971, 0.4547, 0.6087, 0.7479, 0.866, 0.9601, 1.03, 1.0773, 1.1047, 1.1159, 1.1144, 1.1041, 1.0882, 1.0696, 1.0507, 1.0329, 1.0176, 1.0051, 0.9958, 0.9894, 0.9857, 0.9842, 0.9844, 0.9858, 0.988, 0.9905, 0.9931, 0.9956, 0.9977, 0.9994, 1.0004, 1.0009, 1.0007, 1)',
  cardDisarm:
    'linear(0, -0.0183, -0.0203, -0.0043, 0.0033, 0.0134, 0.0291, 0.0497, 0.0748, 0.1042, 0.1376, 0.175, 0.2161, 0.2609, 0.3092, 0.3611, 0.4163, 0.4749, 0.5367, 0.6018, 0.67, 0.7413, 0.8158, 0.8932, 0.9736, 0.9953, 0.9897, 0.9865, 0.9859, 0.9877, 0.9912, 0.9956, 1)',
  waxPress: 'cubic-bezier(0.22, 0.92, 0.36, 1)',
  waxRelease:
    'linear(0, 0.0538, 0.18, 0.3404, 0.5073, 0.6624, 0.7953, 0.9013, 0.9799, 1.0332, 1.0649, 1.0795, 1.0814, 1.0748, 1.0632, 1.0494, 1.0356, 1.0231, 1.0126, 1.0045, 0.9987, 0.995, 0.9931, 0.9925, 0.9928, 0.9937, 0.9953, 0.9975, 1)',
  waxStamp:
    'linear(0, 0.0717, 0.2342, 0.4307, 0.6229, 0.7882, 0.9166, 1.0063, 1.061, 1.0872, 1.0923, 1.0836, 1.0675, 1.0488, 1.0308, 1.0157, 1.0043, 0.9966, 0.9922, 0.9905, 0.9907, 0.9919, 0.994, 0.9968, 1)',
  sheetEnter:
    'linear(0, 0.1739, 0.3245, 0.4538, 0.564, 0.6571, 0.735, 0.7993, 0.8519, 0.8941, 0.9275, 0.9534, 0.973, 0.9874, 0.9976, 1.0046, 1.009, 1.0117, 1.0131, 1.0137, 1.014, 1.014, 1.014, 1.0134, 1.0123, 1.0107, 1.0088, 1.0068, 1.0047, 1.0029, 1.0014, 1.0004, 1)',
  sheetClose:
    'linear(0, -0.0204, -0.0332, -0.0334, -0.0211, -0.0009, 0.0001, 0.0006, 0.0021, 0.0051, 0.0101, 0.0175, 0.0279, 0.0417, 0.0594, 0.0816, 0.1088, 0.1413, 0.1798, 0.2248, 0.2766, 0.3359, 0.4031, 0.4786, 0.5631, 0.657, 0.7608, 0.8749, 1)',
  versusUnfold:
    'linear(0, 0.0449, 0.1555, 0.3023, 0.4616, 0.6165, 0.7557, 0.8728, 0.9652, 1.033, 1.0779, 1.1033, 1.1126, 1.1099, 1.0988, 1.0826, 1.0643, 1.046, 1.0291, 1.0148, 1.0033, 0.9949, 0.9894, 0.9864, 0.9853, 0.9858, 0.9873, 0.9895, 0.9919, 0.9943, 0.9964, 0.9983, 0.9997, 1.0006, 1.0009, 1.0007, 1)',
  versusCrest:
    'linear(0, 0.0475, 0.1627, 0.3142, 0.4773, 0.6343, 0.7738, 0.8895, 0.9791, 1.043, 1.0838, 1.105, 1.1107, 1.105, 1.092, 1.0749, 1.0564, 1.0386, 1.0229, 1.0098, 0.9999, 0.9929, 0.9887, 0.9867, 0.9864, 0.9874, 0.9892, 0.9914, 0.9937, 0.9958, 0.9976, 0.999, 1)',
  victoryStamp:
    'linear(0, 0.1782, 0.3365, 0.4759, 0.5973, 0.7016, 0.7899, 0.863, 0.9223, 0.9687, 1.0034, 1.0279, 1.0435, 1.0518, 1.0548, 1.0521, 1.0435, 1.0329, 1.0219, 1.0116, 1.0029, 0.9965, 0.9926, 0.9911, 0.9917, 0.9936, 0.9962, 0.9986, 1)',
  victoryRibbon:
    'linear(0, 0.15, 0.2833, 0.4011, 0.5046, 0.5949, 0.673, 0.7401, 0.7972, 0.8452, 0.8851, 0.9178, 0.9441, 0.9649, 0.981, 0.993, 1.0018, 1.0078, 1.0117, 1.0141, 1.0153, 1.0158, 1.016, 1.016, 1.0155, 1.014, 1.0119, 1.0094, 1.0067, 1.0042, 1.002, 1.0006, 1)',
} as const;

export const PAPER_MOTION_MS = {
  cardArm: 500,
  cardDisarm: 340,
  cardPart: 360,
  waxPress: 85,
  waxRelease: 260,
  waxStamp: 240,
  sheetEnter: 540,
  sheetClose: 340,
  sheetScrim: 300,
  versusUnfold: 680,
  versusStagger: 90,
  versusCrestDelay: 280,
  versusCrest: 360,
  victoryStamp: 260,
  victoryRibbon: 460,
  reducedIn: 120,
  reducedOut: 100,
  reducedPress: 60,
} as const;

export interface PaperSkinOptions {
  enabled?: boolean;
  sound?: boolean;
  reducedMotion?: boolean;
  root?: HTMLElement;
}

export interface PaperSkinHandle {
  setSound(on: boolean): void;
  setReducedMotion(on: boolean): void;
  playFlap(kind: PaperFlapKind, id?: string): void;
  readonly active: boolean;
  dispose(): void;
}

export interface DeckleOptions {
  seed?: number;
  amp?: number;
  tear?: number;
  kind?: 'rect' | 'ribbon';
  tornTop?: boolean;
}

interface StockSpec {
  color: string;
  seed: number;
  fibres: number;
  mottle: number;
  tooth: number;
  grain: number;
  direction?: number;
  inclusions?: number;
}

const PAPER_STOCKS: Readonly<Record<string, StockSpec>> = {
  page: { color: '#f2e9d6', seed: 7, fibres: 1.0, mottle: 0.05, tooth: 0.05, grain: 0.03 },
  page2: { color: '#e9dcc1', seed: 9, fibres: 1.0, mottle: 0.05, tooth: 0.05, grain: 0.03 },
  table: { color: '#ebe2cd', seed: 13, fibres: 1.1, mottle: 0.07, tooth: 0.06, grain: 0.035, direction: 0.2 },
  kraft: { color: '#d7c6a1', seed: 11, fibres: 1.5, mottle: 0.09, tooth: 0.08, grain: 0.05, direction: 0.6, inclusions: 2 },
  vellum: { color: '#e6dfc8', seed: 5, fibres: 0.55, mottle: 0.03, tooth: 0.03, grain: 0.02 },
  charcoal: { color: '#3a332d', seed: 17, fibres: 0.8, mottle: 0.06, tooth: 0.06, grain: 0.04 },
};

const GESTURES = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="button"], [role="radio"], [role="switch"]';
const POWER_TO_KING: Readonly<Record<string, string>> = {
  'holy-light': 'spirit',
  mercy: 'spirit',
  'death-touch': 'shadow',
  darkness: 'shadow',
  strike: 'flame',
  haste: 'flame',
  freeze: 'frost',
  'ice-wall': 'frost',
  march: 'mud',
  sacrifice: 'mud',
  flight: 'stratus',
  leap: 'stratus',
};

function resolveMatchKings(gameEl: Element | null, resultEl: Element): { ownSrc: string; oppSrc: string } {
  const [own, opp] = resultEl.getAttribute('data-kings')?.split(' ') ?? [];
  if (own && opp) return { ownSrc: pieceArt(own), oppSrc: pieceArt(opp) };
  let ownKing = 'spirit';
  let oppKing = 'shadow';
  let ownColor: 'w' | 'b' = 'w';
  if (gameEl) {
    const ownFig = gameEl.querySelector<HTMLImageElement>('.play-own .play-figure')?.getAttribute('src') ?? '';
    const ownFigMatch = ownFig.match(/king-([a-z]+)-(w|b)\.webp/);
    if (ownFigMatch) {
      ownKing = ownFigMatch[1];
      ownColor = ownFigMatch[2] as 'w' | 'b';
    } else {
      const ownPow = gameEl.querySelector<HTMLImageElement>('.play-own .play-power-coin img')?.getAttribute('src') ?? '';
      const ownPowMatch = ownPow.match(/powers\/([a-z-]+)\.webp/);
      if (ownPowMatch && POWER_TO_KING[ownPowMatch[1]]) ownKing = POWER_TO_KING[ownPowMatch[1]];
      const nextSide = resultEl.querySelector('.play-result-side')?.textContent ?? '';
      if (/\bLight\b/i.test(nextSide)) ownColor = 'b';
    }
    const oppFig = gameEl.querySelector<HTMLImageElement>('.play-opp .play-figure')?.getAttribute('src') ?? '';
    const oppFigMatch = oppFig.match(/king-([a-z]+)-(w|b)\.webp/);
    if (oppFigMatch) {
      oppKing = oppFigMatch[1];
    } else {
      const oppPow = gameEl.querySelector<HTMLImageElement>('.play-opp .play-power-coin img')?.getAttribute('src') ?? '';
      const oppPowMatch = oppPow.match(/powers\/([a-z-]+)\.webp/);
      if (oppPowMatch && POWER_TO_KING[oppPowMatch[1]]) oppKing = POWER_TO_KING[oppPowMatch[1]];
    }
  }
  const oppColor: 'w' | 'b' = ownColor === 'w' ? 'b' : 'w';
  return {
    ownSrc: pieceArt(`king-${ownKing}-${ownColor}`),
    oppSrc: pieceArt(`king-${oppKing}-${oppColor}`),
  };
}

function safeMatchMedia(query: string): boolean {
  try {
    return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia(query).matches;
  } catch {
    return false;
  }
}

function hasAudioContext(): boolean {
  if (typeof globalThis.window === 'undefined') return false;
  const w = globalThis.window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return typeof w.AudioContext === 'function' || typeof w.webkitAudioContext === 'function';
}

function hasCanvas2D(doc: Document | undefined): boolean {
  if (!doc || typeof doc.createElement !== 'function') return false;
  try {
    const canvas = doc.createElement('canvas');
    return typeof canvas?.getContext === 'function' && canvas.getContext('2d') !== null;
  } catch {
    return false;
  }
}

function scheduleIdle(task: () => void): () => void {
  const win = typeof globalThis.window !== 'undefined' ? (globalThis.window as Window & typeof globalThis) : undefined;
  if (win && typeof win.requestIdleCallback === 'function') {
    const handle = win.requestIdleCallback(task, { timeout: 1500 });
    return () => {
      try {
        win.cancelIdleCallback?.(handle);
      } catch {
        /* ignore */
      }
    };
  }
  const timer = setTimeout(task, 0);
  return () => clearTimeout(timer);
}

/** Build a CSS `polygon(...)` string for a non-interactive scissor-cut / torn decoration layer. */
export async function deckleCutPath(w: number, h: number, opts: DeckleOptions = {}): Promise<string | null> {
  if (!(w > 4) || !(h > 4)) return null;
  const { shape, roughen, rng } = await import('../../render/papercraft/lib/paperkit-2d.js');
  const { seed = 1, amp = 0.008, tear = 0, kind = 'rect', tornTop = false } = opts;
  const m = Math.min(w, h);
  let a = amp * m;
  if (w < 360 && kind === 'rect' && !tornTop) a = 0;
  else if (w < 360 && kind === 'rect') a = Math.min(a, 1.4);
  const inset = a * 1.6 + tear * 0.6 + (tornTop ? 2.2 : 0);
  const innerW = Math.max(1, w - 2 * inset);
  const innerH = Math.max(1, h - 2 * inset);
  let pts: [number, number][];
  if (kind === 'ribbon') {
    const n = Math.min(innerH * 0.42, 18);
    pts = [
      [-innerW / 2, 0],
      [innerW / 2, 0],
      [innerW / 2 - n, innerH / 2],
      [innerW / 2, innerH],
      [-innerW / 2, innerH],
      [-innerW / 2 + n, innerH / 2],
    ];
  } else {
    pts = shape.rect(innerW, innerH);
  }
  const r = rng(seed);
  pts = a > 0 || tear > 0 ? roughen(pts, r, { amp: a, keepBase: false, period: 24, tear }) : pts;
  if (tornTop) {
    const tr = rng(seed * 7 + 3);
    pts = pts.map(([x, y]) =>
      y > innerH - Math.max(a * 2.5, 3)
        ? [x, y + (tr() - 0.5) * 1.5 + Math.sin(x * 0.21 + seed) * 1.15 - 0.6]
        : [x, y],
    );
  }
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  return 'polygon(' + pts.map(([x, y]) => `${pct((x + w / 2) / w)} ${pct((h - inset - y) / h)}`).join(',') + ')';
}

/** Safely apply `--cut` clip polygon to a non-interactive decoration element only (never interactive controls). */
export async function applyDeckle(el: HTMLElement | null | undefined, opts: DeckleOptions = {}): Promise<boolean> {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  if (typeof el.matches === 'function' && el.matches(INTERACTIVE_SELECTOR)) return false;
  const { width, height } = el.getBoundingClientRect();
  const poly = await deckleCutPath(width, height, opts);
  if (!poly) return false;
  el.style.setProperty('--cut', poly);
  return true;
}

const NOOP_HANDLE: PaperSkinHandle = {
  setSound() {},
  setReducedMotion() {},
  playFlap() {},
  get active() {
    return false;
  },
  dispose() {},
};

/**
 * Activate King Down's Hybrid Papercraft GUI skin when `enabled` is true (`?board=paper`).
 * When `enabled` is false (default painted mode), does nothing and imports zero runtime modules.
 */
export function initPaperSkin(options: PaperSkinOptions = {}): PaperSkinHandle {
  const enabled = options.enabled ?? false;
  if (!enabled) return NOOP_HANDLE;

  const root = options.root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  if (!root) return NOOP_HANDLE;

  let disposed = false;
  let soundOn = options.sound ?? false;
  let reduced = options.reducedMotion ?? safeMatchMedia('(prefers-reduced-motion: reduce)');
  let sfx: PaperSound | null = null;
  let hashSeedFn: ((...parts: unknown[]) => number) | null = null;
  let sfxLoading: Promise<void> | null = null;
  let cancelIdle: (() => void) | null = null;
  const objectUrls: string[] = [];
  const injectedNodes = new Set<HTMLElement>();
  const deckleTargets = new Map<HTMLElement, { opts: DeckleOptions; lastKey: string }>();
  const openDialogs = new WeakSet<Element>();
  let resizeObs: ResizeObserver | null = null;
  let mutationObs: MutationObserver | null = null;

  root.dataset.skin = 'paper';
  // The keyboard cursor on the papercraft board (board-cursor.ts).
  const cursorDoc = root.ownerDocument;
  const removeCursor = typeof cursorDoc?.addEventListener === 'function' ? installBoardCursor(cursorDoc) : () => {};

  const revokeUrls = () => {
    while (objectUrls.length) {
      const url = objectUrls.pop()!;
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
  };

  const playFlapInternal = (kind: PaperFlapKind, id?: string) => {
    if (disposed || !soundOn || reduced || !sfx?.ctx) return;
    if (root.ownerDocument?.hidden) return;
    const key = id ?? kind;
    const seed = hashSeedFn ? hashSeedFn(kind, key) : undefined;
    const spec =
      kind === 'sheet-open'
        ? { size: 0.3, up: true, seed, key }
        : kind === 'sheet-close'
          ? { size: 0.3, up: false, seed, key }
          : kind === 'card-arm'
            ? { size: 0.12, up: true, seed, key }
            : { size: 0.35, up: false, seed, key };
    try {
      sfx.flap(spec);
    } catch {
      /* ignore */
    }
  };

  const refreshDeckle = (el: HTMLElement) => {
    const entry = deckleTargets.get(el);
    if (!entry || disposed || !el.isConnected) return;
    const rect = el.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w <= 4 || h <= 4) return;
    const key = `${w}x${h}`;
    if (entry.lastKey === key) return;
    entry.lastKey = key;
    void applyDeckle(el, entry.opts);
  };

  const registerDeckle = (el: HTMLElement, opts: DeckleOptions) => {
    if (deckleTargets.has(el)) return;
    deckleTargets.set(el, { opts, lastKey: '' });
    resizeObs?.observe(el);
    refreshDeckle(el);
  };

  const ensureLedgerDeco = (reader: Element) => {
    const doc = root.ownerDocument;
    if (!doc || typeof doc.createElement !== 'function') return;
    if (reader.getAttribute('data-floating') === 'true') return;
    let deco = reader.querySelector<HTMLElement>(':scope > .kd-paper-ledger-deco');
    if (!deco) {
      deco = doc.createElement('div');
      deco.className = 'kd-paper-deco kd-paper-ledger-deco';
      deco.setAttribute('aria-hidden', 'true');
      const pin = doc.createElement('span');
      pin.className = 'kd-paper-pin';
      pin.setAttribute('aria-hidden', 'true');
      deco.append(pin);
      reader.prepend(deco);
      injectedNodes.add(deco);
    }
    registerDeckle(deco, { seed: 41, amp: 0.014, tear: 0.9, tornTop: true });
  };

  const ensureResultDiorama = (result: Element) => {
    const doc = root.ownerDocument;
    if (!doc || typeof doc.createElement !== 'function') return;
    const outcome = result.getAttribute('data-outcome');
    if (outcome !== 'win' && outcome !== 'loss' && outcome !== 'draw') return;
    const body = result.querySelector<HTMLElement>('.play-result-body');
    if (!body) return;
    const existing = body.querySelector<HTMLElement>('.kd-paper-diorama');
    if (existing) {
      if (existing.dataset.outcome === outcome) return;
      existing.remove();
      injectedNodes.delete(existing);
    }
    const diorama = doc.createElement('div');
    diorama.className = 'kd-paper-diorama';
    diorama.dataset.outcome = outcome;
    diorama.setAttribute('aria-hidden', 'true');

    const { ownSrc, oppSrc } = resolveMatchKings(result.closest('.play-game'), result);
    const base = doc.createElement('span');
    base.className = 'kd-paper-diorama-base';

    const makeKing = (cls: string, src: string) => {
      const img = doc.createElement('img');
      img.className = cls;
      img.src = src;
      img.alt = '';
      img.decoding = 'async';
      return img;
    };

    if (outcome === 'win') {
      diorama.append(base, makeKing('kd-paper-diorama-win', poseArt('cheer', ownSrc)), makeKing('kd-paper-diorama-lose', kneelArt(oppSrc)));
    } else if (outcome === 'loss') {
      diorama.append(base, makeKing('kd-paper-diorama-lose', kneelArt(ownSrc)), makeKing('kd-paper-diorama-win', poseArt('cheer', oppSrc)));
    } else {
      diorama.append(base, makeKing('kd-paper-diorama-draw-own', poseArt('greet', ownSrc)), makeKing('kd-paper-diorama-draw-opp', poseArt('greet', oppSrc)));
    }
    const numbers = body.querySelector('.play-result-numbers');
    if (numbers) body.insertBefore(diorama, numbers);
    else body.append(diorama);
    injectedNodes.add(diorama);
  };

  const scanDecorations = () => {
    const doc = root.ownerDocument;
    if (disposed || !doc || typeof doc.querySelectorAll !== 'function') return;
    for (const reader of doc.querySelectorAll('.play-game .play-reader:not([data-floating="true"])')) {
      ensureLedgerDeco(reader);
    }
    for (const result of doc.querySelectorAll('.play-game .play-result[data-outcome]')) {
      ensureResultDiorama(result);
    }
    for (const [el] of deckleTargets) {
      if (!el.isConnected) {
        resizeObs?.unobserve(el);
        deckleTargets.delete(el);
      }
    }
    for (const node of injectedNodes) {
      if (!node.isConnected) injectedNodes.delete(node);
    }
  };

  const doc = root.ownerDocument;
  if (typeof globalThis.ResizeObserver === 'function') {
    resizeObs = new globalThis.ResizeObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        if (entry.target instanceof HTMLElement) refreshDeckle(entry.target);
      }
    });
  }

  if (doc?.body && typeof globalThis.MutationObserver === 'function') {
    for (const dlg of doc.querySelectorAll('dialog[open]')) openDialogs.add(dlg);
    mutationObs = new globalThis.MutationObserver((records) => {
      if (disposed) return;
      let shouldScan = false;
      for (const rec of records) {
        if (rec.type === 'childList') {
          if (rec.addedNodes.length > 0 || rec.removedNodes.length > 0) shouldScan = true;
        } else if (rec.type === 'attributes' && rec.attributeName === 'data-outcome') {
          shouldScan = true;
        } else if (rec.type === 'attributes' && rec.attributeName === 'open' && rec.target instanceof Element) {
          const dlg = rec.target;
          if (dlg.tagName === 'DIALOG') {
            const isOpen = dlg.hasAttribute('open');
            const wasOpen = openDialogs.has(dlg);
            if (isOpen && !wasOpen) {
              openDialogs.add(dlg);
              playFlapInternal('sheet-open', dlg.className || 'dialog');
            } else if (!isOpen && wasOpen) {
              openDialogs.delete(dlg);
              playFlapInternal('sheet-close', dlg.className || 'dialog');
            }
          }
        }
      }
      if (shouldScan) scanDecorations();
    });
    mutationObs.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'data-outcome'],
    });
    scanDecorations();
  }

  const installTiles = async () => {
    if (disposed || !hasCanvas2D(root.ownerDocument)) return;
    try {
      const { paperSheet } = await import('../../render/papercraft/lib/paperkit-2d.js');
      if (disposed) return;
      const size = safeMatchMedia('(min-width: 900px)') ? 384 : 256;
      const entries = Object.entries(PAPER_STOCKS);
      let assigned = 0;

      await Promise.all(
        entries.map(
          ([name, { color, seed, ...opts }]) =>
            new Promise<void>((resolve) => {
              if (disposed) {
                resolve();
                return;
              }
              try {
                const canvas = paperSheet({ size, color, seed, ...opts });
                const setTile = (url: string) => {
                  if (disposed) return;
                  root.style.setProperty(`--paper-${name}`, `url(${url})`);
                  assigned++;
                };
                if (typeof canvas.toBlob === 'function' && typeof URL?.createObjectURL === 'function') {
                  canvas.toBlob(
                    (blob) => {
                      if (!blob) {
                        if (typeof canvas.toDataURL === 'function') {
                          try {
                            setTile(canvas.toDataURL('image/png'));
                          } catch {
                            /* ignore */
                          }
                        }
                        resolve();
                        return;
                      }
                      const url = URL.createObjectURL(blob);
                      if (disposed) {
                        try {
                          URL.revokeObjectURL(url);
                        } catch {
                          /* ignore */
                        }
                        resolve();
                        return;
                      }
                      objectUrls.push(url);
                      setTile(url);
                      resolve();
                    },
                    'image/webp',
                    0.85,
                  );
                } else if (typeof canvas.toDataURL === 'function') {
                  setTile(canvas.toDataURL('image/png'));
                  resolve();
                } else {
                  resolve();
                }
              } catch {
                resolve();
              }
            }),
        ),
      );

      if (!disposed && assigned > 0) {
        root.dataset.paperTiles = 'ready';
      }
    } catch {
      /* keep zero-JS SVG fallback */
    }
  };

  cancelIdle = scheduleIdle(() => {
    cancelIdle = null;
    void installTiles();
  });

  const gestureTarget: EventTarget | null =
    typeof globalThis.window !== 'undefined'
      ? globalThis.window
      : (root.ownerDocument ?? null);

  let watchedCtx: AudioContext | null = null;
  const onCtxState = () => {
    if (!disposed && soundOn && !reduced && sfx?.ctx && sfx.ctx.state !== 'running') attachGestures();
  };
  const watchCtx = (ctx: AudioContext | null | undefined) => {
    if (!ctx || ctx === watchedCtx || typeof ctx.addEventListener !== 'function') return;
    watchedCtx?.removeEventListener?.('statechange', onCtxState);
    watchedCtx = ctx;
    ctx.addEventListener('statechange', onCtxState);
  };

  const resumeAndCheck = (player: PaperSound) => {
    try {
      // The page's shared context when there is one (dispose() keeps it open); else paper-sound makes its own.
      const ctx = player.ctx ? player.unlock() : player.unlock(unlockSharedAudioContext());
      watchCtx(ctx);
      if (ctx && ctx.state !== 'running' && typeof ctx.resume === 'function') {
        void Promise.resolve(ctx.resume()).then(() => {
          if (!disposed && sfx === player && player.ctx?.state === 'running') detachGestures();
        }).catch(() => {});
      } else if (ctx?.state === 'running') {
        detachGestures();
      }
    } catch {
      /* ignore */
    }
  };

  const unlockFoley = () => {
    if (disposed || !soundOn || reduced || !hasAudioContext()) return;
    unlockSharedAudioContext();
    if (sfx) {
      try {
        sfx.setMuted(false);
      } catch {
        /* ignore */
      }
      resumeAndCheck(sfx);
      return;
    }
    if (sfxLoading) return;
    sfxLoading = import('../../render/papercraft/lib/paper-sound.js')
      .then(({ PaperSound, hashSeed }) => {
        if (disposed || !soundOn || reduced) return;
        hashSeedFn = hashSeed;
        const player = new PaperSound({
          volume: 0.55,
          spacing: 0.16,
          spacingJitter: 0.03,
          maxVoices: 4,
          groupWindow: 0.18,
        });
        player.setMuted(!soundOn || reduced);
        sfx = player;
        resumeAndCheck(player);
      })
      .catch(() => {
        /* Web Audio unavailable */
      })
      .finally(() => {
        sfxLoading = null;
      });
  };

  const onGesture = () => {
    if (!disposed && soundOn && !reduced) unlockFoley();
  };

  const canListen = !!gestureTarget && typeof gestureTarget.addEventListener === 'function';
  let listening = false;
  const attachGestures = () => {
    if (!canListen || listening || disposed || sfx?.ctx?.state === 'running') return;
    listening = true;
    for (const ev of GESTURES) gestureTarget!.addEventListener(ev, onGesture, { passive: true });
  };
  const detachGestures = () => {
    if (!canListen || !listening) return;
    listening = false;
    for (const ev of GESTURES) gestureTarget!.removeEventListener(ev, onGesture);
  };

  if (soundOn && !reduced && hasAudioContext()) {
    attachGestures();
  }

  return {
    setSound(on: boolean) {
      if (disposed) return;
      const changed = soundOn !== on;
      soundOn = on;
      try {
        sfx?.setMuted(!soundOn || reduced);
      } catch {
        /* ignore */
      }
      if (soundOn && !reduced && hasAudioContext()) {
        // The page repeats its setting when the board code arrives. That is not a tap: no audio opens, and no voice loads.
        if (changed) unlockSharedAudioContext();
        if (sfx) {
          resumeAndCheck(sfx);
        }
        if (sfx?.ctx?.state !== 'running') {
          attachGestures();
        }
      }
    },
    setReducedMotion(on: boolean) {
      if (disposed) return;
      reduced = on;
      try {
        sfx?.setMuted(!soundOn || reduced);
      } catch {
        /* ignore */
      }
      if (soundOn && !reduced && sfx?.ctx?.state !== 'running' && hasAudioContext()) {
        attachGestures();
      }
    },
    playFlap(kind: PaperFlapKind, id?: string) {
      playFlapInternal(kind, id);
    },
    get active() {
      return !disposed;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelIdle?.();
      cancelIdle = null;
      resizeObs?.disconnect();
      resizeObs = null;
      mutationObs?.disconnect();
      mutationObs = null;
      deckleTargets.clear();
      for (const node of injectedNodes) {
        try {
          node.remove();
        } catch {
          /* ignore */
        }
      }
      injectedNodes.clear();
      detachGestures();
      watchedCtx?.removeEventListener?.('statechange', onCtxState);
      watchedCtx = null;
      try {
        sfx?.dispose();
      } catch {
        /* ignore */
      }
      sfx = null;
      revokeUrls();
      removeCursor();
      for (const name of Object.keys(PAPER_STOCKS)) {
        root.style.removeProperty(`--paper-${name}`);
      }
      delete root.dataset.skin;
      delete root.dataset.paperTiles;
    },
  };
}
