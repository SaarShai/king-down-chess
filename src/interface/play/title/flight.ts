const { sin, cos, PI, min, max } = Math;
const turn = 2 * PI;
type Brush = CanvasRenderingContext2D;

/** Wing tips trail the wrist on each downstroke. The whole flock banks in the valley's updraft. */
export function flight(time: number, index: number, near: boolean) {
  const lap = near ? 13 : 18;
  const u = ((time + (near ? 2.8 : 5.2)) / lap) % 1;
  const lead = Math.sin(index * 2.4);
  const span = (near ? 17 : 10) * (1 + .26 * lead);
  const beat = time * (near ? 1.14 : 1.66) + index * .36;
  const effort = .07 + .93 * max(0, sin(.64 * time + index * .91));
  const x = near ? 1130 - 920 * u + index * 34 : 290 + 895 * u - index * 22;
  const y = (near ? 378 + 47 * sin(u * PI) : 445 + 55 * sin(u * PI))
    + (index % 2 ? -1 : 1) * (index * 4 + 8) + lead * 7 + 3 * effort * cos(beat * turn);
  const edge = min(x - 368, 1020 - x, (y - 336) * 2);
  return {
    x, y, span, opacity: max(0, min(1, edge / 61)),
    bank: .27 * sin(time * 1.25 + index * .92) + (near ? -.18 : .13) * cos(u * turn),
    wrist: -.26 + .46 * effort * sin(beat * turn),
    tip: -.28 + .97 * effort * sin(beat * turn - .94),
  };
}

function birds(c: Brush, t: number, near: boolean) {
  for (let i = 0; i < (near ? 5 : 7); i++) {
    const f = flight(t, i, near);
    if (!f.opacity) continue;
    c.save();
    c.translate(f.x, f.y); c.rotate(f.bank); c.scale(f.span, f.span);
    c.globalAlpha = f.opacity * (near ? .94 : .83);
    c.fillStyle = near ? '#3c2226' : '#ffefb1';
    c.strokeStyle = near ? '#ffcb74' : '#fff3bd';
    c.lineWidth = .045;
    for (const side of [1, -1]) {
      const w = f.wrist, h = f.tip, tip = side * (1 - Math.abs(h) * .16);
      c.beginPath(); c.moveTo(0, .06);
      c.quadraticCurveTo(side * .18, w - .06, side * .44, w - .06);
      c.quadraticCurveTo(side * .64, w - .05, tip, h);
      c.quadraticCurveTo(side * .78, h * .38 + w * .62 + .09, side * .48, w + .1);
      c.quadraticCurveTo(side * .27, w + .11, side * .06, .17);
      c.closePath(); c.fill();
      c.beginPath(); c.moveTo(side * .06, .17);
      c.quadraticCurveTo(side * .31, w + .04, side * .5, w + .11);
      c.quadraticCurveTo(side * .73, w * .62 + h * .38 + .1, tip, h);
      c.stroke();
    }
    c.beginPath(); c.ellipse(0, .09, .096, .156, .14, 0, turn); c.fill();
    c.restore();
  }
}

/** Each silk pennant is pinned to its own tower, with the free end trailing the gust. */
function flag(c: Brush, t: number, x: number, y: number, length: number, drift: number) {
  const phase = -t * 5.8 + x;
  const wave = (u: number) => y + drift * u + 3 * sin(PI * u) + u * (3.1 * sin(phase + u * 7) + 1.4 * sin(phase * .57 + u * 3));
  c.fillStyle = '#81261d';
  c.beginPath(); c.moveTo(x, y);
  for (let i = 1; i <= 20; i++) c.lineTo(x + length * i / 20, wave(i / 20));
  for (let i = 20; i >= 0; i--) c.lineTo(x + length * i / 20, wave(i / 20) + 10 - i * .42);
  c.fill();
  c.fillStyle = '#d13c14';
  c.beginPath(); c.moveTo(x, y);
  for (let i = 1; i <= 20; i++) c.lineTo(x + length * i / 20, wave(i / 20));
  c.lineTo(x + length * .4, wave(.4) + 4); c.lineTo(x, y + 8); c.fill();
  c.strokeStyle = '#ff9c41'; c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(x, y);
  for (let i = 1; i <= 12; i++) c.lineTo(x + length * i / 20, wave(i / 20));
  c.stroke();
}

function falls(c: Brush, time: number, x: number, y: number, dx: number, colour: string) {
  c.fillStyle = colour;
  for (let i = 0; i < 23; i++) {
    const u = (i * .618 + time * (.75 + i % 6 * .045)) % 1;
    c.globalAlpha = .72 * (1 - u) * sin(u * PI);
    c.fillRect(x + dx * (i % 9 * 3 + u * 7), y + u * u * 122 + i % 5, 1.4 + i % 3, 5 + u * 22);
  }
  c.globalAlpha = 1;
}

/** The one transparent strip spans only the birds, the falls and the river. */
export function paint(c: Brush, t: number) {
  c.clearRect(0, 336, 1440, 480);
  birds(c, t, false);
  birds(c, t, true);
  flag(c, t, 944, 629, 48, 1);
  flag(c, t, 964, 653, 36, -7);
  flag(c, t, 903, 668, 40, -19);
  falls(c, t, 136, 592, 1, '#fff7ce');
  falls(c, t, 1340, 602, -1, '#acffec');
  c.fillStyle = '#ffffbf';
  for (let i = 0; i < 20; i++) {
    const y = i * 8 + 651, glow = sin(2.7 * t + i * 3.7);
    if (glow < 0) continue;
    c.globalAlpha = .8 * glow;
    c.fillRect(709 + 24 * sin(i * 2.3) + 9 * glow, y, 6 + 23 * glow, 1.6);
  }
  c.globalAlpha = 1;
}
