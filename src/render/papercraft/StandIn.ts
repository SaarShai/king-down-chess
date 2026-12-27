// A figure whose still is late or lost. The board never shows a square with a shadow and no figure: until the still of
// public/ui/pieces is there, the card shows the same figure from a small sheet. The sheet has its own file, so that a
// Pixel board does not wait for it. The offline install leaves it out: Pixel is the first look (vite.config.ts, firstUse).
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import type { SpriteTextureCache } from './AnimatedPaperPiece';

// undefined: still on its way. null: lost, or late by more than SOON_MS; the letters stand there until it comes.
let sheet: HTMLImageElement | null | undefined, coming: Promise<void> | undefined, soon: Promise<void> | undefined, cells: Record<string, readonly number[]> = {};
const SOON_MS = 1000;
/** Load and decode the small sheet once. A Paper page asks for it beside the board code (play/main.ts, warmStyleCode).
 *  The next card asks again for a lost one. */
const load = () => coming ??= (async () => {
  const small = await import('./small-figures'), image = new Image();
  image.src = small.SMALL_SHEET;
  await image.decode();
  sheet = image; cells = small.SMALL_CELLS;
})().catch(() => { sheet = null; coming = soon = undefined; });
/** Ends when the sheet is here, is lost, or is late. A line can hold one file for ever, so a board does not wait for it. */
export const smallFigures = () => soon ??= new Promise<void>(done => {
  const late = setTimeout(() => { sheet ??= null; done(); }, SOON_MS);
  void load().then(() => { clearTimeout(late); done(); });
});

/** The same light and dark letter discs as Painted, available even without a single image. */
function disc(letter: string, dark: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = dark ? '#34383a' : '#efe9d8';
  ctx.strokeStyle = dark ? '#c9cdc8' : '#4b4a3c';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(64, 174, 58, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 76px Georgia,serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(letter, 64, 177);
  return canvas;
}
function cut(image: HTMLImageElement, [x, y, w, h]: readonly number[]) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.drawImage(image, x, y, w, h, 0, 0, w, h);
  return canvas;
}

/** The small copy behind a page picture of the same still, until that picture has loaded. */
export async function standBehind(picture: HTMLImageElement, name: string) {
  const loaded = () => picture.complete && picture.naturalWidth > 0;
  if (loaded()) return;
  await load();
  const cell = cells[name];
  if (!cell || !sheet || loaded()) return;
  picture.style.backgroundImage = `url(${cut(sheet, cell).toDataURL()})`;
  picture.addEventListener('load', () => { picture.style.backgroundImage = ''; }, { once: true });
}

/** The pauses before a lost still is asked for again. */
const AGAIN_MS = [700, 3000, 12000];

/** The stills of the figures on one board, and what stands there without them. */
export function figureStills(cache: SpriteTextureCache, wake: () => void) {
  // A url that waits for its answer, for its next try (the timer), or that is given up (null).
  const asked = new Map<string, ReturnType<typeof setTimeout> | undefined | null>();
  let disposed = false;
  function ask(url: string, turn = 0): void {
    if (disposed || cache.has(url) || !turn && asked.has(url)) return;
    asked.set(url, undefined);
    cache.load(url, { figure: true, again: turn > 0 }).then(() => { asked.delete(url); if (!disposed) wake(); }, () => {
      if (!disposed) asked.set(url, turn < AGAIN_MS.length ? setTimeout(() => ask(url, turn + 1), AGAIN_MS[turn]) : null);
    });
  }
  return {
    ask,
    /** A new position asks again for a still that was given up. */
    retry() { for (const [url, state] of asked) if (state === null) asked.delete(url); },
    dispose() { disposed = true; for (const timer of asked.values()) if (timer) clearTimeout(timer); asked.clear(); },
    /** Only for the still. A late picture must never interrupt a turn, strike or bow. `letter`: for the disc. */
    standIn(still: RuntimeBank, letter: string) {
      const url = still.frames[0].url, name = `${still.character}-${still.army[0]}`, small = 'small:' + name, token = `letter:${letter}:${still.army}`;
      // The outline, the foot and the size of the still: its arrival only makes the figure sharper.
      const figure: RuntimeBank = { ...still, frames: [{ url: small, timeMs: 0 }] };
      const lettered: RuntimeBank = {
        ...still, id: token, canvasSize: [128, 256], pivot: [64, 242], bodyHeightPx: 240, registrationHeightPx: 240,
        frames: [{ url: token, timeMs: 0 }],
      };
      let standing: RuntimeBank | undefined;
      if (!sheet) void load().then(() => { if (!disposed) wake(); });   // a late sheet takes the place of the letters
      return {
        url,
        ask: () => ask(url),
        frame(held: boolean) {
          if (standing && cache.has(standing.frames[0].url)) return standing;
          if (held) return null;
          if (sheet === undefined) { void smallFigures().then(wake); return null; }
          if (sheet && cells[name] && !cache.has(small)) cache.add(small, cut(sheet, cells[name]));
          if (cache.has(small)) return figure;
          if (!cache.has(token)) cache.add(token, disc(letter, still.army === 'black'));
          return lettered;
        },
        // The runtime already decoded the uncropped original of the board picture. Keep its own foot and scale.
        use(bank: RuntimeBank, pose: unknown) {
          const art = pose as { url: string; image: HTMLImageElement } | null;
          if (!art?.image || art.url !== bank.frames[0].url) return;
          const src = '/character-runtime/' + art.url;
          if (!cache.has(src)) cache.add(src, art.image);
          standing = { ...bank, frames: [{ url: src, timeMs: 0 }] };
        },
      };
    },
  };
}
