import type { Color, KingName } from '../../rules/engine';
import { createArtLoader, frameAt, type LoadedPack } from '../moments/art';
import { footing, rimLight } from './helm';
import { keyPose } from './pose';
import { uncrown } from './visor';

const loadBow = createArtLoader();
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function ease(t: number, from: number, to: number) {
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

// The wrist meets the rim before the crown moves. Play the very same path
// backwards to put it back. All distances are in the 512px portrait.
export function gesture(t: number) {
  const lower = ease(t, .105, .25), reach = ease(t, .24, .48);
  const lift = ease(t, .48, .62), offer = ease(t, .64, .92);
  const width = 166 + offer * 114;
  const rim = 206 - 92 * lift + 398 * offer;
  const open = ease(t, .78, .94);
  const wrist = mix(367 + lower * 250, rim - 15 + 10 * open, reach);
  const spread = mix(33, width * .46 - open * 28, reach) + 112 * Math.sin(reach * Math.PI);
  return { lower, reach, lift, offer, width, rim, wrist, spread, open };
}

function art(file: string) {
  const img = new Image();
  img.src = '/ui/' + file + '.webp';
  return img;
}

export function offerPortrait(stage: HTMLElement, king: KingName, side: Color, moving: boolean) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const team = side ? 'b' : 'w', design = king.toLowerCase(), suit = design + '-' + team;
  const body = art('crown/offer/' + suit), hands = art('crown/offer/hands-' + team);
  const crown = art('crown/coronet'), sunset = art('crown/causeway');
  const sword = moving ? art('rival/guard') : null;
  const bow = moving ? art('crown/bow-' + suit) : null;
  const cell = document.createElement('canvas');
  const paint = cell.getContext('2d');
  let pack: LoadedPack | undefined, last = -1, loaded = false, gone = false;
  let progress = 0, arrival = 0;
  stage.append(canvas);
  const resize = new ResizeObserver(() => draw(progress, arrival));
  resize.observe(stage);
  void Promise.all([body, hands, crown].map(img => img.decode())).then(() => {
    loaded = true;
    draw(progress, arrival);
  }).catch(() => { canvas.remove(); });
  void sunset.decode().then(() => draw(progress, arrival)).catch(() => {});
  if (moving) void loadBow('bow/' + design + (side ? '/black' : '/white')).then(data => {
    if (gone) return;
    pack = data;
    cell.width = cell.height = data.bank.size;
  }).catch(() => {});

  function kneel(c: CanvasRenderingContext2D, t: number) {
    const { bank, image } = pack ?? {};
    const dark = !!side;
    if (bank && image && paint && (t < 1 || !bow?.naturalWidth)) {
      const i = frameAt(bank, bank.ms * t);
      const { size, columns, pivot, body } = bank;
      if (last !== i) {
        paint.clearRect(0, 0, size, size);
        paint.drawImage(image, i % columns * size, Math.floor(i / columns) * size, size, size, 0, 0, size, size);
        uncrown(cell, king, dark, i);
        rimLight(paint, king, dark);
        last = i;
      }
      const foot = footing(king, i);
      c.drawImage(cell, (foot.x - pivot[0]) / body, (foot.y - pivot[1]) / body, size / body, size / body);
    } else if (bow?.naturalWidth) {
      const down = t > .48;
      const { x, y, split } = keyPose(king, dark, down);
      const left = down ? split : 0, span = down ? 1 - split : split;
      c.drawImage(bow, left * bow.width, 0, span * bow.width, bow.height, x + left * 1.5 - .5, y - 1, span * 1.5, 1);
    }
  }

  function draw(t: number, a: number) {
    progress = t; arrival = a;
    if (!ctx || gone || !loaded) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpi = Math.min(devicePixelRatio, 2, 1600 / Math.max(w, h));
    if (canvas.width !== Math.round(w * dpi)) canvas.width = Math.round(w * dpi);
    if (canvas.height !== Math.round(h * dpi)) canvas.height = Math.round(h * dpi);
    const c = ctx;
    c.setTransform(dpi, 0, 0, dpi, 0, 0);
    c.clearRect(0, 0, w, h);
    c.save();
    c.globalAlpha = ease(t, 0, .09);
    const wide = ease(a, .18, .40);
    const size = Math.min(stage.clientWidth / 475, stage.clientHeight / 644);
    const x = stage.clientWidth / 2, y = stage.offsetTop + stage.clientHeight - 628 * size - 40 * size * ease(t, .66, .94);
    const sky = Math.max(w, h * 16 / 9);
    c.fillStyle = '#071324';
    c.fillRect(0, 0, w, h);
    if (sunset.naturalWidth) c.drawImage(sunset, (w - sky) / 2, (h - sky * 9 / 16) * .64, sky, sky * 9 / 16);
    const shade = c.createRadialGradient(x, y + size * 300, 0, x, y + size * 300, Math.max(w, h) * .82);
    shade.addColorStop(0, '#06092022'); shade.addColorStop(1, '#030817eb');
    c.save();
    c.globalAlpha *= 1 - wide * .65;
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);
    c.restore();
    const { lower, reach, offer, width, rim, wrist, spread, open } = gesture(t);
    const canKneel = bow?.naturalWidth || pack;
    const reveal = canKneel ? ease(a, .29, .37) : 0;
    if (reveal) {
      const height = Math.min(h * .80, w * 1.13);
      c.save();
      c.globalAlpha *= reveal;
      c.translate(w * .46, h * .717);
      c.scale(height, height);
      c.fillStyle = '#0c051493';
      c.beginPath(); c.ellipse(0, 0, .37, .04, 0, 0, Math.PI * 2); c.fill();
      kneel(c, ease(a, .34, .68));
      c.restore();
    }
    c.save();
    c.globalAlpha *= canKneel ? 1 - ease(a, .18, .29) : 1;
    c.translate(x, y + 70 * size * a);
    c.scale(size, size);
    // The lifted elbows obscure the upper arms. Trim the hanging sleeves
    // behind them so the outline follows the elbow on its way back down.
    const raised = 1 - ease(wrist, 195, 459);
    c.save();
    c.beginPath();
    c.moveTo(-256, 140); c.lineTo(256, 140); c.lineTo(256, 650 - raised * 251);
    c.lineTo(256 - raised * 128, 650 - raised * 171); c.lineTo(256 - raised * 148, 650);
    c.lineTo(-256 + raised * 148, 650); c.lineTo(-256 + raised * 128, 650 - raised * 171);
    c.lineTo(-256, 650 - raised * 251); c.closePath(); c.clip();
    c.drawImage(body, -256, 140, 512, 510);
    c.restore();
    if (sword?.naturalWidth && lower < 1) {
      // The seat's gold crossguard. Lower it below the edge of the portrait.
      c.save();
      c.translate(0, -88 + lower * 250);
      c.beginPath();
      c.moveTo(-105, 564); c.lineTo(-98, 509); c.lineTo(-32, 506); c.lineTo(-25, 452);
      c.lineTo(25, 452); c.lineTo(33, 508); c.lineTo(96, 507); c.lineTo(101, 564);
      c.closePath(); c.clip();
      c.drawImage(sword, -235, 160, 450, 424);
      c.restore();
      c.drawImage(sword, sword.width * .478, sword.height * .928, sword.width * .086, sword.height * .045,
        -19, 474 + lower * 250, 39, 184);
    }
    for (const sign of [-1, 1]) {
      c.save();
      c.scale(-sign, 1);
      const wx = -spread - a * 110, wy = wrist + 110 * a + sign * 20 * (1 - reach);
      const ex = -178 - 35 * reach, ey = Math.min(570, Math.max(405, wy + 244));
      c.save();
      c.translate(ex, ey);
      c.rotate(Math.atan2(wx - ex, ey - wy));
      const length = Math.hypot(wx - ex, wy - ey);
      c.drawImage(hands, 594, 4, 113, 242, -56, -length - 10, 112, length + 58);
      c.restore();
      if (open < .5) c.drawImage(hands, 358, 7, 175, 233, wx - 54, wy - 73, 109, 145);
      else c.drawImage(hands, 45, 26, 257, 211, wx - 95, wy - 62, 182, 149);
      c.restore();
    }
    const hem = c.createLinearGradient(0, 471, 0, 648);
    hem.addColorStop(0, '#05091400'); hem.addColorStop(.6, '#05091455'); hem.addColorStop(1, '#050914');
    c.fillStyle = hem; c.fillRect(-w / size, 471, 3 * w / size, h / size);
    c.restore();

    // The intact rim travels towards the near edge of the board while he kneels.
    const travel = ease(a, 0, .68);
    const cx = mix(x, w / 2, travel), bottom = mix(y + rim * size, h * .94, travel);
    const span = mix(width * size, Math.min(w * .61, h * .39), travel) * (1 + .45 * Math.sin(Math.PI * travel));
    c.translate(cx, bottom);
    c.scale(span, span);
    const glow = c.createRadialGradient(0, -.26, 0, 0, -.26, .72);
    glow.addColorStop(0, '#ffefb6'); glow.addColorStop(.42, '#ffb0238c'); glow.addColorStop(1, '#ef610000');
    c.save();
    c.globalAlpha *= offer * (.44 + .55 * Math.sin(Math.PI * travel));
    c.globalCompositeOperation = 'screen';
    c.fillStyle = glow; c.fillRect(-1, -1, 2, 2);
    c.restore();
    c.drawImage(crown, -.5, -.608, 1, .633);
    const gleam = Math.sin(Math.PI * ease(t, .87, 1)) + Math.sin(Math.PI * ease(a, .60, .86));
    if (gleam > .001) {
      c.globalAlpha *= gleam;
      c.globalCompositeOperation = 'screen';
      c.translate(0, -.21);
      c.scale(.54, .54);
      c.fillStyle = glow; c.translate(0, .26); c.fillRect(-1, -1, 2, 2);
    }
    c.restore();
  }
  return { draw, ready: () => loaded, dispose() { gone = true; resize.disconnect(); } };
}
