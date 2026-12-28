import type { Stage } from '../../../render/papercraft/Muster';
import type { Actor } from './figures';
import type { KingName } from '../../../rules/engine';
import { pieceArt, pixelArt } from '../piece-art';
import { dither } from './dither';
import './muster.css';

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Follow the board camera, including a resize or a wide seat. All light is
 * projected from the live figures, so neither skin needs a second set of art. */
export function light({ scene }: Stage, actors: Actor[], king: KingName | undefined, line: string, dark: boolean, still: boolean) {
  const veil = document.createElement('div'), call = document.createElement('div');
  // The Pixel look draws the light and the dark in blocks of two CSS pixels, with no soft tone between them (dither.ts). It reads each picture back, so these two stay off the graphics card.
  const own: CanvasRenderingContext2DSettings = { willReadFrequently: pixelArt() }, canvas = document.createElement('canvas'), g = canvas.getContext('2d', own);
  const image = new Image(), name = document.createElement('b');
  const cell = pixelArt() ? 2 : 0, shade = cell ? document.createElement('canvas') : undefined;
  veil.className = 'kd-muster';
  call.className = 'kd-muster-call';
  call.setAttribute('role', 'status');
  if (king) {
    image.src = pixelArt() ? pieceArt('king-' + king.toLowerCase() + (dark ? '-b' : '-w')) : '/ui/kings/' + king.toLowerCase() + (dark ? '-b' : '') + '.webp';
    name.textContent = (king === 'Mud' ? 'Earth' : king === 'Stratus' ? 'Sky' : king) + ' King';
    const caption = document.createElement('span');
    caption.textContent = line;
    call.append(image, name, caption);
  } else {
    image.src = cell ? '/ui/pixel-art/crest-triumph.webp' : '/ui/crown/triumph.webp';
    name.textContent = 'All your pieces';
    call.classList.add('kd-muster-army');
    call.append(image, name);
  }
  image.alt = '';
  image.onerror = () => {
    image.onerror = null;
    if (king) image.src = '/ui/pieces/king-' + king.toLowerCase() + (dark ? '-b' : '-w') + '.webp';
    else image.hidden = true;
  };
  if (shade) { veil.append(shade); veil.style.background = 'none'; }
  veil.append(canvas, call);
  document.body.append(veil);
  let box: DOMRect, x = 0, y = 0, span = 0;
  function fit() {
    box = scene.canvas.getBoundingClientRect();
    x = box.left + box.width/2;
    y = box.top + box.height*.52;
    span = Math.min(box.width, innerWidth, innerHeight);
    const dpr = cell ? 1/cell : Math.min(2, devicePixelRatio);
    for (const part of shade ? [canvas, shade] : [canvas]) {
      part.width = Math.ceil(innerWidth*dpr);
      part.height = Math.ceil(innerHeight*dpr);
      if (cell) { part.style.width = part.width*cell+'px'; part.style.height = part.height*cell+'px'; }
    }
    g?.scale(dpr,dpr);
    if (cell) { x = Math.round(x); y = Math.round(y); }
    veil.style.setProperty('--x', x+'px');
    veil.style.setProperty('--y', y+'px');
    veil.style.setProperty('--span', span+'px');
    // The dark stays off Skip: a player who wants to leave the entrance must be able to read it.
    const way = document.querySelector('.play-game .battle-skip')?.getBoundingClientRect(), dusk = shade?.getContext('2d', own);
    if (shade) {
      if (!dusk) return;
      dusk.scale(dpr,dpr);
      const night = dusk.createRadialGradient(x,y,0,x,y,span);
      for (const [at, tone] of [[.3,'#0908160a'],[.49,'#0908162e'],[.78,'#090816b8'],[1,'#090816df']] as const) night.addColorStop(at, tone);
      dusk.fillStyle = night; dusk.fillRect(0,0,innerWidth,innerHeight);
      if (way?.width) { // a soft hole: a hard box round the word looked like a fault
        dusk.save(); dusk.globalCompositeOperation = 'destination-out';
        dusk.translate(way.left + way.width/2, way.top + way.height/2); dusk.scale(way.width, way.height);
        const hole = dusk.createRadialGradient(0,0,0,0,0,1);
        hole.addColorStop(.5, '#000'); hole.addColorStop(1, '#0000');
        dusk.fillStyle = hole; dusk.fillRect(-1,-1,2,2); dusk.restore();
      }
      dither(dusk);
      return;
    }
    veil.style.maskImage = way?.width ? `radial-gradient(ellipse ${way.width}px ${way.height}px at ${way.left + way.width/2}px ${way.top + way.height/2}px, #0000 45%, #000)` : '';
  }
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(scene.canvas);
  function draw(t: number) {
    const age = king ? t-630 : t-1850;
    const show = clamp(Math.min(age/180, ((king ? 1250 : 1430)-age)/240));
    call.style.opacity = String(still ? Number(show > .5) : show);
    if (still || !g) return;
    if (king) image.style.opacity = String(clamp((1490 - t)/210));
    veil.style.opacity = String(clamp(((king ? 2950 : 4900)-t)/330));
    call.style.transform = cell ? '' : 'translate(-50%,-50%) scale(' + (1-.22*(1-show)) + ')';
    g.clearRect(0,0,cell ? canvas.width * cell : innerWidth,cell ? canvas.height * cell : innerHeight);
    g.globalCompositeOperation = 'lighter';
    const unit = span/8.6;
    // Only the new light needs a readback. The previous frame has already been cleared.
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    function include(cx: number, cy: number, reach: number) {
      left = Math.min(left, cx - reach); right = Math.max(right, cx + reach);
      top = Math.min(top, cy - reach); bottom = Math.max(bottom, cy + reach);
    }
    function glow(cx: number, cy: number, r: number, strength: number, warm: boolean) {
      if (!g || !r) return;
      g.globalAlpha = strength;
      const sun = g.createRadialGradient(cx,cy,0,cx,cy,r);
      sun.addColorStop(0, warm ? '#ffbd59' : '#bb83ff');
      sun.addColorStop(1, '#0000');
      g.fillStyle = sun;
      g.fillRect(cx-r,cy-r,2*r,2*r);
    }
    if (!king && show) {
      // Fanned shafts of sunset behind the gilt crown.
      include(x, y, span * .64);
      g.save();
      g.translate(x,y);
      const beam = g.createLinearGradient(0,0,0,-span*.62);
      beam.addColorStop(0,'#ffce65');
      beam.addColorStop(1,'#0000');
      g.fillStyle = beam;
      g.globalAlpha = show*.38;
      for (let i=0; i<28; i++) {
        g.rotate(Math.PI/14);
        const w = span*(i%3 ? .019 : .048);
        g.beginPath(); g.moveTo(0,0); g.lineTo(-w,-span*.62); g.lineTo(w,-span*.62); g.fill();
      }
      g.restore();
      glow(x,y,span*.5,show*.48,true);
    }
    for (const { m, hero, beast, p } of actors) {
      if (!p.root.visible || m.leaving || (m.from !== undefined && t < m.start) || m.from === m.square) continue;
      const u = clamp((t-m.end+60)/540);
      if (u >= 1) continue;
      const pt = scene.boardGroup.localToWorld(p.root.position.clone()).project(scene.camera);
      const cx = box.left + (1+pt.x)*box.width/2, cy = box.top + (1-pt.y)*box.height/2;
      // Even the outer sparks of the Beast reach less than two units.
      include(cx, cy, 2 * unit);
      const intensity = beast ? .34 : hero ? .62 : .34;
      if (beast && t > m.end) {
        const f = clamp((t-m.end)/390);
        g.lineCap = 'round';
        for (let i=0; i<18; i++) {
          const side = i%2 ? 1 : -1, height = .1 + .16*(i%5);
          const reach = unit*side*(.36+(.6+i%3*.36)*f);
          const tip = cy - unit*4*f*(1-f)*height;
          g.globalAlpha = 1-f;
          g.lineWidth = unit*.055*(1-f);
          g.strokeStyle = i%3 ? '#ffd450' : '#fff8b6';
          g.beginPath();
          g.moveTo(cx + reach*.77, tip + height*unit*.17);
          g.lineTo(cx + reach, tip);
          g.stroke();
        }
      }
      glow(cx,cy,unit*(hero ? 1.45 : .92), intensity*(1-u), m.own);
      if (!u) continue;
      g.globalAlpha = intensity*(1-u);
      g.strokeStyle = m.own ? '#ffe183' : '#cfafff';
      g.lineWidth = unit*.052*(1-u);
      g.beginPath(); g.ellipse(cx,cy,unit*(.21+u),unit*(.08+.42*u),0,0,2*Math.PI); g.stroke();
      g.fillStyle = m.own ? '#fff3ac' : '#decfff';
      for (let i=0; i<(hero ? 16 : 5); i++) {
        const a = m.square + 2.4*i, d = unit*(.21+u*(1+i%4*.25));
        g.fillRect(cx+Math.sin(a)*d,cy+Math.cos(a)*d*.5-unit*u*(1-u)*3,unit*.04,unit*.09);
      }
    }
    if (cell) dither(g, 4, left / cell, top / cell, right / cell, bottom / cell);
  }
  return { draw, remove() { observer.disconnect(); veil.remove(); } };
}
