import type { KingName } from '../../rules/engine';
import { keyPose } from '../../interface/crown/pose';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import type { SpriteTextureCache } from './AnimatedPaperPiece';

/** A small card from the same uncrowned pose as the close-up and the laurel.
 * Register the ground line at the original foot and preserve the standing scale. */
export function kneelingCard(king: KingName, dark: boolean, standing: number): RuntimeBank {
  const { split, y } = keyPose(king, dark, true);
  const width = Math.round(384 * (1 - split));
  const id = `fallen-${king.toLowerCase()}-${dark ? 'b' : 'w'}-bare`;
  return {
    id, character: 'king-' + king.toLowerCase(), army: dark ? 'black' : 'white', kind: 'still',
    facing: 'SE', from: 'SE', to: 'SE', durationMs: 1, frames: [{ url: 'fallen:' + id, timeMs: 0 }],
    pivot: [width / 2, 256 * (1 - y)], canvasSize: [width, 256],
    bodyHeightPx: 256, registrationHeightPx: 256, boardScale: standing / 256,
  };
}

export async function kneelingPose(cache: SpriteTextureCache, king: KingName, dark: boolean, standing: number, current: () => boolean) {
  if (typeof createImageBitmap !== 'function') return;
  const bank = kneelingCard(king, dark, standing);
  const key = bank.frames[0].url;
  if (cache.has(key)) return bank;
  const url = `/ui/crown/bow-${king.toLowerCase()}-${dark ? 'b' : 'w'}.webp`;
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok || !current()) return;
  const art = await createImageBitmap(await response.blob(), { resizeWidth: 384, resizeHeight: 256, resizeQuality: 'high' });
  try {
    if (!current()) return;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = bank.canvasSize;
    const g = canvas.getContext('2d');
    if (!g) return;
    g.drawImage(art, canvas.width - art.width, 0);
    cache.add(key, canvas);
    return bank;
  } finally { art.close(); }
}
