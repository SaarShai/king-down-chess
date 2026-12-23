import type { KingName } from '../../rules/engine';

type Pose = [frame: number, x: number, y: number, tilt: number];

/** The band of the crown in the 384px painted bow cells. The two armies share
 * poses. The black Earth animation omits the last in-between. */
const band: Record<KingName, Pose[]> = {
  Shadow: [[0,180,60,0],[1,197,58,0],[4,196,64,6],[7,204,77,14],[8,212,85,18],[11,223,98,24],
    [14,229,120,30],[17,235,145,36],[19,239,160,39],[20,242,170,42],[21,247,188,47]],
  Spirit: [[0,182,66,-6],[1,198,70,2],[3,205,75,8],[5,215,86,15],[7,214,110,18],[10,209,125,18],
    [13,210,138,22],[15,214,150,27],[17,219,172,38]],
  Flame: [[0,194,63,9],[1,192,61,8],[3,197,72,16],[5,208,81,22],[9,214,99,30],[12,222,111,34],
    [16,226,127,38],[19,230,148,43],[23,236,181,44]],
  Mud: [[0,199,61,3],[1,194,70,2],[2,193,66,2],[3,199,78,9],[4,194,81,9],[5,198,95,17],
    [6,199,103,20],[7,202,110,24],[8,206,117,28],[9,202,134,29],[10,197,131,29],[11,190,149,30],
    [12,194,142,31],[13,202,139,31],[14,197,157,33],[15,193,178,35],[16,190,193,38],
    [17,188,203,40],[18,187,210,44],[19,193,217,48],[20,197,226,52]],
  Frost: [[0,187,87,9],[1,179,88,10],[3,191,101,13],[5,198,111,17],[8,204,132,21],
    [12,221,169,26],[15,225,190,33],[17,232,216,43],[18,243,235,57],[20,244,246,65]],
  Stratus: [[0,190,114,6],[1,191,104,5],[3,191,112,3],[6,193,118,16],[9,197,138,19],[12,196,164,31],
    [15,200,189,37],[18,202,207,42]],
};

export function visor(king: KingName, dark: boolean, frame: number) {
  const poses = band[king];
  if (king === 'Mud' && dark && frame === 19) frame++;
  let [i, x, y, angle] = poses[0];
  for (const [j, a, b, tilt] of poses.slice(1)) {
    if (frame <= j) {
      const t = (frame - i) / (j - i);
      return { x: x + (a - x) * t, y: y + (b - y) * t, angle: angle + (tilt - angle) * t };
    }
    i = j; x = a; y = b; angle = tilt;
  }
  return { x, y, angle };
}

/** Lift the painted points off the helm along with the gold. Preserve the
 * rounded rim of the helmet, catching light on the newly exposed edge. */
export function uncrown(canvas: HTMLCanvasElement, king: KingName, dark: boolean, frame: number, painted = false) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { x, y, angle } = visor(king, dark, frame);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle * Math.PI / 180);
  // The mantle rises to meet the band. Taper the cut above it so the shoulders stay intact.
  const left = { Spirit: 28, Flame: 26, Mud: 22, Stratus: 22, Frost: 28, Shadow: 22 }[king];
  const right = king === 'Spirit' && frame > 11 ? 35 : king === 'Mud' ? 21 : 26;
  ctx.beginPath();
  ctx.moveTo(-left, 2);
  ctx.quadraticCurveTo(0, -13, right, 2);
  ctx.lineTo(right + 2, -24);
  ctx.lineTo(21, -54);
  ctx.lineTo(-15, -54);
  ctx.lineTo(-left - 1, -22);
  ctx.closePath();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill();
  if (painted) { ctx.restore(); return; }
  // Round the helmet along the newly exposed edge and cover any flecks of gold.
  const earth = king === 'Mud';
  const r = king === 'Spirit' || earth ? 18 : 15;
  const rim = earth ? (frame >= 12 ? 17 : 12) : 4;
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath();
  ctx.ellipse(0, 4, r, 15, 0, Math.PI, 2 * Math.PI);
  ctx.lineTo(r, rim);
  ctx.quadraticCurveTo(0, rim + 3, -r, rim);
  ctx.closePath();
  const shade = ctx.createLinearGradient(-r, -2, r, 1);
  shade.addColorStop(0, dark ? '#100e16' : earth ? '#713618' : '#635352');
  shade.addColorStop(.55, dark ? '#44343d' : earth ? '#c57035' : '#c1b2ad');
  shade.addColorStop(.76, dark ? '#96796a' : earth ? '#ffcb86' : '#fff8e6');
  shade.addColorStop(1, dark ? '#2a1a29' : earth ? '#9d562c' : '#73645e');
  ctx.fillStyle = shade;
  ctx.strokeStyle = dark ? '#e1a869' : '#fff0b0';
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r, rim - 2);
  ctx.quadraticCurveTo(0, rim + 1, r, rim - 2);
  ctx.strokeStyle = '#231721b8';
  ctx.stroke();
  ctx.restore();
}
