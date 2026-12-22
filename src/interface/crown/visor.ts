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
  Mud: [[0,199,61,3],[1,195,69,2],[2,194,65,2],[4,195,79,6],[6,200,99,20],[8,207,115,28],
    [10,200,132,29],[13,197,157,31],[15,196,182,35],[17,197,197,40],[19,201,210,49],[20,208,218,62]],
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
export function uncrown(canvas: HTMLCanvasElement, king: KingName, dark: boolean, frame: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { x, y, angle } = visor(king, dark, frame);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle * Math.PI / 180);
  // The raised shoulders of Earth and Sky pass behind the band at full bow.
  // Follow the front of the helmet, leaving the horn and the collar intact.
  const tucked = king === 'Mud' || king === 'Stratus';
  if (tucked || king === 'Flame') ctx.translate(0, -Math.max(0, Math.min(frame - 9, 9)));
  const half = king === 'Spirit' ? 26 : tucked ? 19 : 22;
  ctx.beginPath();
  ctx.moveTo(tucked ? -half + 4 : -half, 1);
  ctx.quadraticCurveTo(0, -14, half, 1);
  ctx.lineTo(half + 4, -51);
  ctx.lineTo(tucked ? -half + 4 : -half, -51);
  ctx.closePath();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.strokeStyle = dark ? '#ffda9c9c' : '#fffcce';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}
