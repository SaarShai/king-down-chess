/**
 * The king portraits of New Game and the king picker (/ui/kings). The files have different canvas shapes and clear
 * rows: a box with `object-fit: contain` drew each king at a different height. Each portrait now takes its height from
 * its painted part: `--fill` is the painted height over the file height, `--foot` the clear rows under the feet
 * (king-portrait.test.ts measures the files). The CSS (menus.css) sets the painted height, so all kings have one height.
 */
import { PLAIN_KINGS } from '../../rules/rules';
import type { Color, KingName } from '../../rules/engine';

export const KING_FRAME: Readonly<Record<string, { fill: number; foot: number }>> = {
  'flame': { fill: .978, foot: .019 }, 'flame-b': { fill: .997, foot: 0 },
  'frost': { fill: .975, foot: .022 }, 'frost-b': { fill: .966, foot: .019 },
  'mud': { fill: .981, foot: .009 }, 'mud-b': { fill: .981, foot: .009 },
  'shadow': { fill: .984, foot: .013 }, 'shadow-b': { fill: .997, foot: 0 },
  'spirit': { fill: .966, foot: .031 }, 'spirit-b': { fill: 1, foot: 0 },
  'stratus': { fill: .931, foot: .031 }, 'stratus-b': { fill: .931, foot: .031 },
};
/** The file name of a portrait. No king: the plain king of that side (the board shows the same king). */
export const portraitName = (king: KingName | null | undefined, side: Color) => `${(king ?? PLAIN_KINGS[side]).toLowerCase()}${side ? '-b' : ''}`;
export const portraitSrc = (king: KingName | null | undefined, side: Color) => `/ui/kings/${portraitName(king, side)}.webp`;
export function kingPortrait(king: KingName | null | undefined, side: Color): HTMLImageElement {
  const img = document.createElement('img'), name = portraitName(king, side), frame = KING_FRAME[name];
  img.className = 'king-portrait'; img.alt = '';
  // The board still also ships in the offline install.
  img.addEventListener('error', () => {
    const house = (king ?? PLAIN_KINGS[side]).toLowerCase();
    img.src = `/ui/pieces/king-${house}-${side ? 'b' : 'w'}.webp`;
  }, { once: true });
  img.src = portraitSrc(king, side);
  img.style.setProperty('--fill', String(frame.fill)); img.style.setProperty('--foot', String(frame.foot));
  return img;
}
