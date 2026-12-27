import type { KingName } from '../../rules/engine';
import { CARD_HEIGHT as H, CARD_WIDTH as W, CARD_FONTS, headlineOf, loadCardFonts } from '../play/result-share';
import { keyPose } from './pose';
import { GAME_LINE, type Picture } from './share';
import { movesWord } from '../play/move-count';
import { jpegOf } from './encode';
import { pixelArt } from '../play/piece-art';

type Paint = CanvasRenderingContext2D;
type Art = HTMLImageElement | ImageBitmap | null;
const widthOf = (image: NonNullable<Art>) => 'naturalWidth' in image ? image.naturalWidth : image.width;
const cell: Record<KingName, number> = { Flame: 0, Frost: 1, Mud: 2, Shadow: 3, Spirit: 4, Stratus: 5 };
const path = (file: string) => '/ui/crown/' + file + '.webp';
export const ADDRESS = 'kingdown.dev';

async function load(signal: AbortSignal, url?: string): Promise<Art> {
  if (!url) return null;
  // An img can decode again synchronously at toBlob. Give the painter
  // decoded pixels for the big sheets, and keep the vector title sharp.
  if (url.endsWith('.webp') && typeof createImageBitmap === 'function') {
    try {
      const file = await fetch(url, { cache: 'force-cache', signal });
      if (!file.ok) return null;
      const image = await createImageBitmap(await file.blob());
      if (!signal.aborted) return image;
      image.close();
      return null;
    } catch { if (signal.aborted) return null; }
  }
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try { await image.decode(); return image; } catch { return null; }
}

function glow(g: Paint, x: number, y: number, w: number, h: number, colour: string) {
  g.save(); g.translate(x, y); g.scale(w, h);
  const wash = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  wash.addColorStop(0, colour); wash.addColorStop(1, colour.slice(0, 7) + '00');
  g.fillStyle = wash; g.fillRect(-1, -1, 2, 2);
  g.restore();
}

function horizon(g: Paint, art: Art, lost: boolean) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#041020'); sky.addColorStop(.55, '#94452e'); sky.addColorStop(1, '#081329');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  if (art) g.drawImage(art, -128, -116, 1376, 774);
  g.fillStyle = lost ? '#060b20a1' : '#050c1d38'; g.fillRect(0, 0, W, H);
  const shade = g.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, '#070d1a66'); shade.addColorStop(.34, '#070d1a00');
  shade.addColorStop(.53, '#070d1a40'); shade.addColorStop(.66, '#051328cd'); shade.addColorStop(1, '#050c1ddc');
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const floor = g.createLinearGradient(0, 407, 0, H);
  floor.addColorStop(0, '#03081800'); floor.addColorStop(1, '#010716d9');
  g.fillStyle = floor; g.fillRect(0, 406, W, H - 406);
}

function omen(g: Paint, card: Picture, art: Art, motes: Art, tall: boolean) {
  const k = card.king, i = cell[k];
  const stamp = (sheet: Art, x: number, y: number, size: number, turn = 0, flip = false) => {
    if (!sheet) return;
    const s = widthOf(sheet) / 3;
    g.save(); g.translate(x, y); g.rotate(turn); if (flip) g.scale(-1, 1);
    g.drawImage(sheet, (i % 3) * s, Math.floor(i / 3) * s, s, s, -size / 2, -size / 2, size, size);
    g.restore();
  };
  if (!card.plain) {
    if (k === 'Spirit') stamp(art, 322, tall ? 228 : 209, 334, -.1);
    else if (k === 'Stratus') {
      stamp(art, 186, 257, 325, -.09);
      stamp(art, 438, 257, 325, .09, true);
    } else if (k === 'Shadow') stamp(art, 175, 271, 488, -.06);
    else if (k === 'Flame') stamp(art, 148, 284, 480, -.09);
    else stamp(art, 185, 318, 439);
  }
  if (!motes) return;
  const spots = [[51, 232, 33], [187, 87, 37], [112, 137, 19], [39, 399, 17],
    [272, 81, 19], [524, 159, 28], [573, 221, 16], [420, 99, 13]];
  spots.forEach(([x, y, r], n) => stamp(motes, x, tall && y < 110 ? y + 53 : y, r, Math.sin(n * 2.7) - .35));
}

function figure(g: Paint, sheet: Art, king: KingName, dark: boolean, kneel: boolean, x: number, base: number, size: number) {
  glow(g, x - 4, base + 5, size * .46, size * .057, '#020510ff');
  if (!sheet) {
    glow(g, x, base - 206, 271, 272, '#ffcd8736');
    g.save(); g.translate(x, base - 187); g.rotate(kneel ? .5 : 0);
    g.font = (kneel ? '420' : '292') + 'px serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#fce4aa';
    g.shadowColor = '#070b20'; g.shadowBlur = 19; g.fillText(dark ? '♚' : '♔', 0, 0);
    g.restore(); return;
  }
  const pose = keyPose(king, dark, kneel);
  const width = widthOf(sheet), height = 'naturalHeight' in sheet ? sheet.naturalHeight : sheet.height;
  const left = kneel ? pose.split : 0, portion = kneel ? 1 - left : pose.split;
  const w = size * 1.5 * portion;
  g.save(); g.translate(x, base);
  if (dark && !kneel) g.scale(-1, 1);
  g.shadowColor = '#060716b0'; g.shadowBlur = 8; g.shadowOffsetY = 5;
  g.drawImage(sheet, width * left, 0, width * portion, height, -w / 2, (pose.y - 1) * size, w, size);
  g.restore();
}

/** Use the three cuts from the moving crown, with the centre stone tipped into the foreground. */
function brokenCrown(g: Paint, gold: Art, x: number, y: number) {
  if (!gold) return;
  glow(g, x, y + 26, 175, 23, '#070414ff');
  glow(g, x, y - 10, 184, 77, '#ffbe4ca1');
  glow(g, x, y, 226, 3, '#ffce76c4');
  for (const [dx, dy] of [[-82, 44], [3, 49], [91, 45]]) glow(g, x + dx, y + dy, 52, 9, '#0c070dcb');
  const part = (path: string, dx: number, dy: number, angle: number) => {
    g.save(); g.translate(x + dx, y + dy); g.rotate(angle); g.scale(.41, .41);
    g.translate(-180, -145); g.clip(new Path2D(path)); g.drawImage(gold, 0, 0); g.restore();
  };
  part('M0 0H100L126 80 156 103 137 123 144 164 184 205 158 228H0Z', -65, -18, -1.06);
  part('M360 0H266L230 87 205 112 227 139 198 178 184 205 158 228H360Z', 63, -13, .63);
  part('M100 0H266L230 87 205 112 227 139 198 178 184 205 144 164 137 123 156 103 126 80Z', 19, 33, -1.25);
  glow(g, x + 21, y + 31, 28, 20, '#ffe28884');
  for (let i = 0; i < 17; i++) {
    const sx = x + Math.cos(3.7 * i) * (54 + i * 6), sy = y - (i * i * 38 % 119);
    g.save(); g.translate(sx, sy); g.rotate(.32 * i);
    g.fillStyle = i % 3 ? '#ffcf74' : '#fffde4';
    g.beginPath(); g.ellipse(0, 0, 1 + i % 2, 2 + i % 4, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
}

const endings: Partial<Record<Picture['ending'], string>> = {
  checkmate: 'Checkmate', resign: 'Resignation', timeout: 'Time ran out', stalemate: 'Stalemate',
  draw50: 'No progress', drawRepetition: 'Repetition', drawMaterial: 'No mate possible', agreement: 'By agreement',
};

/** How the match ended, on the picture. A king who gives up says so, like the words that go with the picture. */
export const endingOf = ({ outcome, ending }: Pick<Picture, 'outcome' | 'ending'>) =>
  outcome === 'win' && ending === 'resign' ? 'He gave up his crown' : endings[ending];

function lettering(g: Paint, title: Art, card: Picture, tall: boolean) {
  const x = tall ? 540 : 895, lost = card.outcome === 'loss';
  g.save(); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.shadowColor = '#030512e3'; g.shadowBlur = 14; g.shadowOffsetY = 7;
  g.save();
  if (tall) { g.translate(x, 41); g.scale(1.13, 1.13); g.translate(-x, -82); } else g.translate(0, -9);
  if (title) g.drawImage(title, x - 224, 82, 448, 247);
  else {
    g.fillStyle = '#ffe1a7'; g.font = '700 103px ' + CARD_FONTS.title;
    g.fillText('KING', x, 200); g.fillText('DOWN', x, 300);
  }
  g.restore();
  // The tall print keeps its address inside the frame: the result sits a little higher and smaller.
  if (tall) { g.translate(x, 1056); g.scale(1.24, 1.24); g.translate(-x, -370); }
  const bar = g.createLinearGradient(x - 211, 0, x + 211, 0);
  bar.addColorStop(0, '#ffc45600'); bar.addColorStop(.5, '#ffde8f'); bar.addColorStop(1, '#ffc45600');
  g.fillStyle = bar; g.fillRect(x - 211, 369, 422, 2);
  g.save(); g.translate(x, 370); g.rotate(Math.PI / 4); g.fillStyle = '#fdd588'; g.fillRect(-6,-6,12,12); g.restore();
  const ink = g.createLinearGradient(0, 402, 0, 462);
  ink.addColorStop(0, '#fffbe6'); ink.addColorStop(.54, lost ? '#ffdfca' : '#fff1c5');
  ink.addColorStop(.56, lost ? '#e8896d' : '#f6b850'); ink.addColorStop(1, lost ? '#ffd5c3' : '#ffe9af');
  g.fillStyle = ink; g.font = '700 75px ' + CARD_FONTS.title;
  g.fillText(headlineOf(card).toUpperCase(), x, 460, 506);
  g.fillStyle = '#fff3d8'; g.font = '700 38px ' + CARD_FONTS.reading;
  const end = endingOf(card);
  g.fillText([end, movesWord(card.turns)].filter(Boolean).join('  ·  '), x, 517, 512);
  // The address, as an inscription under the result: a picture that is posted again still leads here.
  // What the game is stands under its name. On the tall print the king's head is there, so it stands before the address.
  g.shadowBlur = 9; g.shadowOffsetY = 3;
  g.fillStyle = '#fff3d8'; g.font = '700 28px ' + CARD_FONTS.reading;
  g.fillText(GAME_LINE, tall ? x - 160 : x, tall ? 579 : 352, 290);
  g.fillStyle = '#ffd98a'; g.font = '700 33px ' + CARD_FONTS.title;
  g.fillText(ADDRESS, tall ? x + 160 : x, 580, 330);
  for (const side of tall ? [-.03] : [-1, 1]) { g.save(); g.translate(x + side * 190, 569); g.rotate(Math.PI / 4); g.fillRect(-4, -4, 8, 8); g.restore(); }
  g.restore();
}

/** The Pixel picture is one drawing: the stage and the kings share one grid of 6 x 6 pixels. */
const BLOCK = 6;
async function pixelScene(g: Paint, card: Picture, tall: boolean, art: (url?: string) => Promise<Art>) {
  const suit = (king: KingName, black: boolean) => `king-${king.toLowerCase()}-${black ? 'b' : 'w'}.webp`;
  const [stage, own, other] = await Promise.all([
    art(`/ui/pixel-art/scene-${tall ? 'tall' : 'wide'}.webp`),
    art(card.peer ? '/ui/pixel/' + suit(card.king, false) : '/ui/pixel-art/knee-' + suit(card.king, card.dark)),
    art(card.peer && '/ui/pixel/' + suit(card.peer, true)),
  ]);
  const width = tall ? 1080 : W, height = tall ? 1350 : H;
  g.fillStyle = '#14233b'; g.fillRect(0, 0, width, height);
  g.save(); g.imageSmoothingEnabled = false;
  if (stage) g.drawImage(stage, 0, 0, width, height);
  // The stills hold 8 pixels for each art pixel.
  const stand = (image: Art, x: number, flip = false) => {
    if (!image) return;
    const size = BLOCK / 8, w = widthOf(image) * size, h = 66 * BLOCK, base = tall ? 942 : 582;
    g.save(); g.translate(Math.round(x / BLOCK) * BLOCK, base); if (flip) g.scale(-1, 1);
    g.fillStyle = '#1a1020a8';
    for (const [inset, y] of [[4, -1], [2, 0], [5, 1]]) g.fillRect(-Math.round(w / BLOCK / 2 - inset) * BLOCK, (y - 1) * BLOCK, 2 * Math.round(w / BLOCK / 2 - inset) * BLOCK, BLOCK);
    g.drawImage(image, -Math.round(w / BLOCK / 2) * BLOCK, -h, w, h);
    g.restore();
  };
  const middle = tall ? 540 : card.peer ? 330 : 312;
  if (card.peer) { stand(own, middle - 156); stand(other, middle + 156, true); } else stand(own, middle);
  g.restore();
  return [stage, own, other];
}

/** All artwork is first-use and optional. A failed request leaves a readable, spoiler-free picture. */
export async function drawPicture(canvas: HTMLCanvasElement, card: Picture, tall = false, encode = jpegOf): Promise<Blob | null> {
  canvas.width = tall ? 1080 : W; canvas.height = tall ? 1350 : H;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const bow = (king: KingName, black: boolean) => path('bow-' + king.toLowerCase() + (black ? '-b' : '-w'));
  const magic = !card.peer && !card.plain;
  let id = 0;
  const fallback = new Promise<null>(resolve => { id = window.setTimeout(() => resolve(null), 3500); });
  // A single stalled file should never cost the player the rest of the painting.
  const scope = new AbortController();
  const art = (url?: string) => Promise.race([load(scope.signal, url), fallback]);
  if (pixelArt()) {
    const [title, drawn] = await Promise.all([art('/interface/title.svg'), pixelScene(g, card, tall, art),
      Promise.race([loadCardFonts(), fallback])]).finally(() => { clearTimeout(id); scope.abort(); });
    lettering(g, title, card, tall);
    return encode(canvas).finally(() => { for (const layer of drawn) if (layer && 'close' in layer) layer.close(); });
  }
  const layers = await Promise.all([
    art(path('causeway')), art('/interface/title.svg'), art(bow(card.king, card.dark)),
    art(card.peer ? bow(card.peer, true) : path('coronet')),
    art(magic ? path('omens') : undefined), art(magic ? path('relics') : undefined),
    Promise.race([loadCardFonts(), fallback]),
  ] as const).finally(() => { clearTimeout(id); scope.abort(); });
  const [sky, title, player, other, aura, motes] = layers;
  if (tall) {
    // Keep the sun just off the king's shoulder. The top and bottom of the
    // sky fade under the title and result, leaving the knee and stone lit.
    const shade = g.createLinearGradient(0, 0, 0, 1350);
    shade.addColorStop(0, '#030915f5'); shade.addColorStop(.24, '#080e2140');
    shade.addColorStop(.58, card.outcome === 'loss' ? '#0208169c' : '#040c200a');
    shade.addColorStop(.81, '#030a1ae6'); shade.addColorStop(1, '#020713');
    g.fillStyle = '#14233b'; g.fillRect(0, 0, 1080, 1350);
    if (sky) g.drawImage(sky, -382, 0, 2400, 1350);
    g.fillStyle = shade; g.fillRect(0, 0, 1080, 1350);
    g.save(); g.translate(30, 140); g.scale(1.55, 1.55);
  } else horizon(g, sky, card.outcome === 'loss');
  if (card.peer) {
    figure(g, player, card.king, false, false, 185, 535, 430);
    figure(g, other, card.peer, true, false, 446, 535, 430);
  } else {
    omen(g, card, aura, motes, tall);
    // Spirit's high collar and the Sky King's helm need a sliver of sky below the title.
    figure(g, player, card.king, card.dark, true, 304, 520, tall && (card.king === 'Spirit' || card.king === 'Stratus') ? 600 : 646);
    brokenCrown(g, other, 510, 534);
  }
  if (tall) g.restore();
  lettering(g, title, card, tall);
  return encode(canvas).finally(() => {
    for (const layer of layers) if (layer && 'close' in layer) layer.close();
  });
}
