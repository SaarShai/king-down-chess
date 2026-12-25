import type { Color, KingName } from '../../rules/engine';
import atlas from './atlas.json';
import { loadPixelArt, type Sheet } from './PixelBoardSheet';

type Frame = [x: number, y: number, w: number, h: number, pivot: number];
const FRAMES = atlas.frames as unknown as Record<string, Frame>;
/** The crown on his palms: its middle from the left of the frame, and its rim above the ground. */
const PALMS: Record<string, readonly [number, number]> = { stratus: [56, 38], flame: [44, 31], frost: [53, 34], mud: [52, 38], shadow: [48, 41], spirit: [47, 36] };
/** The sword that he lays on the floor before he kneels; the other kings carry none. */
const SWORDS: Record<string, readonly string[]> = {
  shadow: ['....oo.......................', '.ooogoooooooooooooooooooo....', 'oggggggvvvvvvvvvvvvvvvvvvoo..', '.ooogopppppppppppppppppppppo.', '....oooooooooooooooooooooooo.'],
  frost: ['....oo.......................', '.oooiooooooooooooooooooooo...', 'owwwwwiwwwwwwwwwwwwwwwwwwwoo.', '.oooiocccccccccccccccccccccco', '....oooooooooooooooooooooooo.'],
};
const METAL: Record<string, string> = { o: '#1b1024', g: '#f5b838', v: '#a98be0', p: '#6d4bb0', w: '#e8f7fd', i: '#a9cfe4', c: '#41d5e6' };
/** The scene behind him: the row where he stands, and the last painted row of the floor. */
const SCENE = '/ui/pixel-art/scene-tall.webp', FLOOR = 162, EDGE = 171;
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const part = (t: number, from: number, to: number) => { const u = clamp((t - from) / (to - from)); return u * u * (3 - 2 * u); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Device pixels in one drawn pixel: the king and his crown fill the stage, with a margin. */
export const offerBlock = (width: number, height: number, ratio: number) => Math.max(1, Math.floor(Math.min(width / 86, height / 83) * ratio));

/** What the king does. `t` goes from standing (0) to the offered crown (1), and back when you play on.
 * `a` goes from the accepted offer (0) to the crown at your edge of the board (1). */
export function offerPose(t: number, a: number): { frame: 'stand' | 'greet' | 'midway' | 'offer'; crown: 'his' | 'given' } {
  if (a > .12) return { frame: 'offer', crown: 'given' };
  return { frame: t < .18 ? 'stand' : t < .44 ? 'greet' : t < .68 ? 'midway' : 'offer', crown: 'his' };
}

/** The beaten king takes off his crown, kneels and holds it out to you. The same calls as `offerPortrait`:
 * the dialog owns the clock, the sound and the decision. Everything is drawn in one pixel size. */
export function pixelOfferPortrait(stage: HTMLElement, king: KingName, side: Color) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const design = king.toLowerCase(), army = side ? 'black' : 'white', scene = new Image(), back = document.createElement('canvas'), dark = document.createElement('canvas');
  let art: Sheet | undefined, placed = false, gone = false, progress = 0, arrival = 0, backed = '';
  const get = (name: string) => FRAMES[`king-${design}-${name}`];
  canvas.style.cssText = 'right:auto;bottom:auto;image-rendering:pixelated';
  stage.append(canvas);
  const resize = new ResizeObserver(() => draw(progress, arrival)); resize.observe(stage);
  void loadPixelArt().then(image => { if (gone) return; art = image; draw(progress, arrival); }).catch(() => canvas.remove());
  // He comes with the ruin behind him. Without the picture (offline, or a slow line) he stands before the plain dusk colour.
  const place = () => { if (gone || placed && !scene.naturalWidth) return; placed = true; draw(progress, arrival); };
  scene.onload = scene.onerror = place; scene.src = SCENE; setTimeout(place, 1500);

  /** The ruin behind him, drawn one time for each size. Its mirror picture goes on at both sides of a wide window,
   * and the terrace has a front wall under his feet. */
  function backdrop(w: number, h: number, middle: number, top: number): HTMLCanvasElement {
    const key = [w, h, middle, top, scene.naturalWidth].join(), c = back.getContext('2d')!;
    if (key === backed) return back;
    backed = key; back.width = w; back.height = h; c.fillStyle = '#152f3b'; c.fillRect(0, 0, w, h);
    const { naturalWidth: sw } = scene; if (!sw) return back;
    const left = w > sw ? (w - sw) >> 1 : Math.max(w - sw, Math.min(0, middle - (sw >> 1))); // between its two columns when the window allows it
    for (let i = Math.floor(-left / sw); left + i * sw < w; i++) {
      c.save(); if (i & 1) { c.translate(2 * (left + i * sw) + sw, 0); c.scale(-1, 1); }
      c.drawImage(scene, 0, 0, sw, EDGE, left + i * sw, top, sw, EDGE); c.restore();
    }
    // The terrace ends in front of him: a lit edge, then courses of cut stone that go down into the dark.
    for (let y = top + EDGE; y < h; y++) {
      const down = y - top - EDGE, course = Math.floor((down - 4) / 13), line = (down - 4) % 13;
      for (let x = 0; x < w; x++) {
        const along = ((x - middle + 500 * 34 + (course & 1) * 17 + 9) % 34), stone = Math.floor((x - middle + 500 * 34 + (course & 1) * 17 + 9) / 34);
        c.fillStyle = down < 1 || down === 3 ? '#221a2c' : down < 3 ? (down < 2 ? '#e0a568' : '#85746b')
          : line === 12 || !along ? '#17182a' : line === 0 || along === 1 ? '#5d6474' : (stone * 7 + course * 5) % 4 ? '#424a5c' : '#4b4f60';
        c.fillRect(x, y, 1, 1);
      }
      if (down > 3) { c.fillStyle = `rgba(9,16,30,${Math.min(.8, .1 + Math.max(0, course) * .16)})`; c.fillRect(0, y, w, 1); }
    }
    return back;
  }
  function draw(t: number, a: number): void {
    progress = t; arrival = a;
    const host = canvas.offsetParent ?? stage, wide = host.clientWidth, high = host.clientHeight;
    if (!ctx || gone || !art || !placed || !wide || !high) return;
    const ratio = devicePixelRatio, block = offerBlock(stage.clientWidth, stage.clientHeight, ratio);
    const w = Math.ceil(wide * ratio / block), h = Math.ceil(high * ratio / block);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    canvas.style.width = w * block / ratio + 'px'; canvas.style.height = h * block / ratio + 'px';
    const c = ctx, px = (css: number) => Math.round(css * ratio / block);
    const x = px(stage.offsetLeft + stage.clientWidth / 2) - 4, y = px(stage.offsetTop + stage.clientHeight) - 7;
    c.globalAlpha = 1; c.drawImage(backdrop(w, h, x + 4, y - FLOOR), 0, 0);
    const { frame, crown } = offerPose(t, a);
    const figure = get(frame === 'stand' ? `${army}-0` : `${frame}-${army}`), offered = get(`offer-${army}`);
    if (!figure || !offered) return;
    // A flat shadow, as on the board.
    c.fillStyle = '#1b1024'; c.globalAlpha = .45; const half = frame === 'stand' || frame === 'greet' ? 15 : 26;
    for (let row = -2; row <= 2; row++) c.fillRect(x - half + Math.abs(row) * 3, y + row, 2 * half - Math.abs(row) * 6, 1);
    c.globalAlpha = 1;
    if (frame === 'midway' || frame === 'offer') SWORDS[design]?.forEach((line, row) => [...line].forEach((ink, column) => { if (ink !== '.') { c.fillStyle = METAL[ink]; c.fillRect(x + 2 + column, y + 1 + row, 1, 1); } }));
    const put = ([fx, fy, fw, fh, pivot]: Frame, atX: number, foot: number) => c.drawImage(art!, fx, fy, fw, fh, Math.round(atX) - pivot, Math.round(foot) - fh, fw, fh);
    const [palmX, palmY] = PALMS[design] ?? PALMS.stratus, handX = x - offered[4] + palmX, handY = y - palmY;
    const rays = (atX: number, atY: number, size: number) => {
      // Eight hard rays in the crown's gold; the sun behind him is the only soft light.
      for (let i = 0; i < 8; i++) { if (i === 2 || i === 4) continue; /* not over his hands or into his eyes */ const long = i & 1 ? 3 : 6, sx = Math.round(Math.cos(i * Math.PI / 4)), sy = Math.round(Math.sin(i * Math.PI / 4));
        for (let r = 0; r < Math.round(long * size); r++) { c.fillStyle = r < 2 ? '#fff4c4' : '#ffb93a'; c.fillRect(Math.round(atX) + sx * (11 + r), Math.round(atY) + sy * (9 + r), 1, 1); } }
    };
    c.save();
    if (crown === 'given') { c.beginPath(); c.rect(0, 0, w, h); c.rect(handX - 9, handY - 22, 19, 22); c.clip('evenodd'); } // his palms stay open, without the crown
    put(figure, x, y + 1); c.restore();
    /** His crown alone, cut from the picture where it lies on his palms: its shape never changes on the way. */
    const cutX = Math.max(0, palmX - 9), cutW = Math.min(offered[2], palmX + 10) - cutX, rim = offered[3] - 1 - palmY, cutY = Math.max(0, rim - 22), cutH = rim - cutY;
    const ring = (atX: number, atY: number) => {
      const left = Math.round(atX) - palmX + cutX, over = Math.round(atY) - cutH, d = dark.getContext('2d')!;
      const cut = (to: CanvasRenderingContext2D, dx: number, dy: number) => to.drawImage(art!, offered[0] + cutX, offered[1] + cutY, cutW, cutH, dx, dy, cutW, cutH);
      if (dark.width !== cutW) { // the same shape in the outline's colour, one pixel lower: the line under the rim
        dark.width = cutW; dark.height = cutH; cut(d, 0, 0); d.globalCompositeOperation = 'source-in'; d.fillStyle = '#17101d'; d.fillRect(0, 0, cutW, cutH);
      }
      c.drawImage(dark, left, over + 1); cut(c, left, over);
    };
    if (crown === 'his' && frame === 'offer') { const shine = Math.sin(Math.PI * (a ? 1 - a / .24 : part(t, .8, 1.2))); if (shine > .2) rays(handX, handY - 6, shine); }
    if (crown === 'given') {
      const up = part(a, .12, .42), away = part(a, .5, 1), goalX = w >> 1, goalY = h - 10;
      const swing = (u: number) => Math.min(w - 12, mix(handX, goalX, u) + 22 * Math.sin(Math.PI * u)); // past his knee, in front of him
      const cx = swing(away), cy = mix(handY - 13 * up, goalY, away * away);
      for (let i = 1; i < 7; i++) if (away > 0 && away < 1) { const back = clamp(away - i * .05), r = i & 1 ? 1 : 2; c.fillStyle = i < 4 ? '#fff4c4' : '#ffb93a'; c.fillRect(Math.round(swing(back) + (i * 7 % 11) - 5), Math.round(mix(handY - 13, goalY, back * back)) - 6 - i, r, r); }
      rays(cx, cy - 6, Math.max(Math.sin(Math.PI * part(a, .2, .6)), Math.sin(Math.PI * part(a, .84, 1.1))));
      ring(cx, cy);
    }
    // It comes out of the dark in four hard steps.
    const night = 1 - Math.ceil(clamp(t / .1) * 4) / 4;
    if (night > 0) { c.globalAlpha = night; c.fillStyle = '#030a17'; c.fillRect(0, 0, w, h); c.globalAlpha = 1; }
  }
  return { draw, ready: () => !!art, dispose() { gone = true; resize.disconnect(); } };
}
