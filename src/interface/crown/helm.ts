import type { KingName } from '../../rules/engine';
import type { FramePack } from '../moments/art';
import { visor } from './visor';

// Register the real exposed helm on the painted joints of each bow. Crops are
// measured in the 1280 × 853 sheets, relative to the standing pose on the left.
type Crop = [x: number, y: number, width: number, height: number];
type Helm = [light: Crop, dark: Crop, width: number, outline: string, tint: string];
const helms: Record<KingName, Helm> = {
  Shadow: [[272,43,107,114], [269,43,106,110], 41, '0 58%, 0 0, 100% 0, 100% 52%, 91% 68%, 85% 100%, 44% 76%', '#862cff'],
  Spirit: [[266,10,122,123], [266,9,122,123], 48, '0 61%, 0 0, 100% 0, 100% 99%, 51% 95%, 40% 82%', '#6698e0'],
  Flame: [[306,23,112,116], [294,17,119,122], 44, '0 68%, 0 0, 100% 0, 95% 79%, 86% 100%, 34% 77%', '#ff460a'],
  Frost: [[279,21,115,118], [277,16,115,122], 42, '0 53%, 14% 12%, 25% 0, 100% 0, 100% 56%, 86% 100%, 37% 79%, 13% 80%, 18% 64%', '#03bddd'],
  Mud: [[292,14,111,122], [286,8,118,125], 43, '0 58%, 0 0, 100% 0, 100% 63%, 80% 100%, 58% 93%', '#c66e1e'],
  Stratus: [[274,3,106,117], [284,1,111,124], 39, '0 76%, 0 0, 100% 0, 100% 70%, 85% 100%, 28% 80%', '#1e77db'],
};

export function helmetFit(king: KingName, dark: boolean, frame: number, { body, pivot }: Pick<FramePack, 'body' | 'pivot'>) {
  const [white, black, span, outline] = helms[king];
  const [left, top, width, height] = dark ? black : white;
  const { x, y, angle } = visor(king, dark, frame);
  const w = span / body, h = w * height / width;
  return { left, top, width, height, outline, w, h, x: (x - pivot[0]) / body, y: (y - pivot[1]) / body, angle };
}

/** Keep the visor sharp at device resolution. Only its rigid motion changes per cel. */
export function wearHelm(figure: HTMLElement, sheet: HTMLImageElement, king: KingName, dark: boolean, bank: FramePack) {
  const mask = document.createElement('div'), steel = sheet.cloneNode() as HTMLImageElement;
  const { left, top, width, height, outline, w, h } = helmetFit(king, dark, 0, bank);
  mask.className = 'crown-helm';
  steel.decoding = 'sync';
  Object.assign(mask.style, { width: w * 100 + '%', height: h * 100 + '%', clipPath: `polygon(${outline})` });
  Object.assign(steel.style, { left: -100 * left / width + '%', top: -100 * top / height + '%', width: 1280 * 100 / width + '%' });
  mask.append(steel); figure.append(mask);
  return (frame: number) => {
    const { x, y, angle } = helmetFit(king, dark, frame, bank);
    mask.style.transform = `translate(${x * 100 / w}%,${y * 100 / h}%) rotate(${angle}deg)`;
  };
}

/** Reflect the house colour and the sun in the moving armour, leaving the floor transparent. */
export function rimLight(ctx: CanvasRenderingContext2D, king: KingName, dark: boolean) {
  const colour = helms[king][4];
  const glaze = ctx.createLinearGradient(106, 140, 278, 173);
  glaze.addColorStop(0, colour + '62');
  glaze.addColorStop(.29, colour + '24');
  glaze.addColorStop(.47, dark ? '#100f252a' : '#ffebc534');
  glaze.addColorStop(.77, '#ff930d25');
  glaze.addColorStop(1, '#ffda935b');
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** Registration in the 384px motion cells. The visible foot moves away from
 * the original game pivot as one knee hits the floor and the other braces. */
export function footing(king: KingName, frame: number) {
  const step = (end: number) => Math.min(1, frame / end) ** 2;
  switch (king) {
    case 'Shadow': return { x: -16 + 9 * step(20), y: Math.max(-1, 7 - frame) };
    case 'Flame': return { x: -3, y: Math.min(12, 2 + frame) };
    case 'Frost': return { x: -3 + 25 * step(15), y: -3 };
    case 'Spirit': return { x: -3 + 27 * step(16), y: Math.min(5, Math.max(-2, frame - 7)) };
    case 'Stratus': return { x: -3 + 44 * step(17), y: Math.min(4, frame * 1.5 - 13) };
    case 'Mud': return { x: -10 + 58 * step(17), y: 0 };
  }
}
