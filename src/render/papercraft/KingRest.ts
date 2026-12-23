import type { RuntimeBank } from '../painted/character-runtime.mjs';
import type { SpriteTextureCache } from './AnimatedPaperPiece';

/** The same light and dark K discs as Painted, available even without a single image. */
function token(army: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const ctx = canvas.getContext('2d')!, dark = army === 'black';
  ctx.fillStyle = dark ? '#34383a' : '#efe9d8';
  ctx.strokeStyle = dark ? '#c9cdc8' : '#4b4a3c';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(64, 174, 58, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 76px Georgia,serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('K', 64, 177);
  return canvas;
}

/** Only the opening still can use this substitute. A late decode must never interrupt a turn, strike or bow. */
export function kingRest(still: RuntimeBank, cache: SpriteTextureCache) {
  const url = still.frames[0].url, key = 'king:' + still.army;
  const disc: RuntimeBank = {
    ...still, id: key, canvasSize: [128, 256], pivot: [64, 242], bodyHeightPx: 240, registrationHeightPx: 240,
    frames: [{ url: key, timeMs: 0 }],
  };
  let standing: RuntimeBank | undefined;
  return {
    url,
    frame() {
      if (standing && cache.has(standing.frames[0].url)) return standing;
      if (!cache.has(key)) cache.add(key, token(still.army));
      return disc;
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
}
