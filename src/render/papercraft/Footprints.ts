import * as THREE from 'three';
import type { Sole } from './FootLight';

// Contact profiles are measured across the bottom of each painting, in local footprint
// coordinates. The player is at +y. Only a planted edge gets an ink-dark core.
// Each segment runs from one point on that edge to the next, with its own bearing width.
type Edge = readonly [x0: number, y0: number, x1: number, y1: number, width: number];
const boot: Edge[] = [[-.41, -.08, -.2, .01, .24], [-.2, .01, .22, 0, .25], [.22, 0, .39, -.19, .19]];
const paw: Edge[] = [[-.47, -.08, -.34, 0, .20], [-.32, 0, .02, 0, .23], [.19, -.19, .44, -.31, .18]];
const profiles = {
  boot, toe: boot.map<Edge>(([a, b, c, d, w]) => [-a, b, -c, d, w]),
  // The rear foot peeks out behind the masonry on the right. It meets the
  // ground farther back. Keep it distinct from the projecting stone fingers.
  fist: [[-.49, -.09, -.36, -.02, .29], [-.32, -.01, -.13, 0, .32],
    [-.08, 0, .18, .01, .33], [.23, -.01, .44, -.04, .28], [.57, -.68, .76, -.79, .17]],
  paw, heel: [[-.38, -.1, .32, -.02, .21]],
  hem: [[-.54, -.25, -.35, -.11, .22], [-.35, -.11, -.09, 0, .24],
    [-.09, 0, .13, -.03, .24], [.13, -.03, .35, -.11, .22], [.35, -.11, .53, -.08, .21]],
  robe: [[-.48, -.25, -.28, -.12, .22], [-.28, -.12, -.02, -.12, .20], [.08, 0, .40, .02, .27]],
  train: [[-.43, -.04, .01, .04, .24], [.1, -.04, .39, -.03, .19]],
  sole: [[-.4, -.06, -.22, .01, .25], [-.22, .01, .27, .02, .26], [.27, .02, .43, -.08, .22]],
} satisfies Record<string, Edge[]>;
type Profile = keyof typeof profiles;

const W = 64, H = 32;

/** Paint one strip of coverage masks when the match opens. No DOM, canvas readback or sprite fetch. */
function paintFootprints() {
  const rows = {} as Record<Profile, number>;
  const data = new Uint8Array(W * H * Object.keys(profiles).length);
  let row = 0;
  for (const [name, edges] of Object.entries(profiles)) {
    rows[name as Profile] = ++row;
    // Transparent gutters keep bilinear sampling out of the neighbouring footprint.
    for (let j = 1; j < H - 1; j++) {
      const y = (j + .5) * 2 / H - 1;
      for (let i = 0; i < W; i++) {
        const x = ((i + .5) * 2 / W - 1) * (name === 'fist' || name === 'hem' ? 1.04 : 1.12);
        let shade = 0;
        for (const [a, b, c, d, w] of edges) {
          // Widen and soften only away from the sun. The first millimetres
          // under a sole stay sharp even where the cast silhouette is soft.
          const t = Math.min(1, Math.max(0, (x - a) / (c - a)));
          const dy = y - (b + (d - b) * t) + .038;
          const dx = x - (a + (c - a) * t) + .45 * Math.max(0, dy);
          const r = (dx * dx * (dx > 0 ? 12 : 6) + dy * dy * (dy < 0 ? 2.4 : 1)) / (w * w);
          const core = Math.max(0, Math.min(1, 1.09 - .85 * r));
          const tail = Math.max(0, 1 - .09 * r);
          shade = Math.max(shade, core + (1 - core) * tail * tail * .74);
        }
        data[((row - 1) * H + j) * W + i] = Math.round(245 * shade);
      }
    }
  }
  return { data, rows, width: W, height: H * row, count: row };
}

// Share the CPU copy across rematches. Each GL context owns its own small texture.
export const footprints = paintFootprints();

const { rows } = footprints;
// Planted edges and their height above the pivot, in hundredths of the painted body height.
// The last number points into the strip. Pack it here so moving a figure only moves the decal.
const white: Record<string, readonly Sole[]> = {
  archer: [[-12, 3, 0, rows.boot], [6, 12, 4, rows.heel]],
  beast: [[-18, 16, 0, rows.paw]],
  bishop: [[-20, -10, 3, rows.boot], [7, 17, 0, rows.toe]],
  guard: [[-22, -4, 1, rows.boot], [3, 21, 0, rows.toe]],
  knight: [[-22, -9, 0, rows.sole], [2, 19, 5, rows.toe]],
  maester: [[-24, -4, 3, rows.boot], [12, 26, 0, rows.sole]],
  ogre: [[-46, -24, 0], [11, 41, 1]],
  paladin: [[-14, -4, 0, rows.sole], [0, 15, 3, rows.toe]],
  pawn: [[-31, -14, 0, rows.boot], [8, 30, 2, rows.toe]],
  queen: [[-29, 26, 0, rows.hem]],
  rook: [[-51, -16, 0, rows.fist], [8, 31, 1, rows.sole]],
  'king-flame': [[-18, -7, 0, rows.sole], [4, 21, 4, rows.toe]],
  'king-frost': [[-18, -1, -1, rows.sole], [1, 18, 2, rows.toe]],
  'king-mud': [[-9, 1, 0, rows.sole], [2, 7, 4, rows.heel]],
  'king-shadow': [[-6, 3, 0, rows.sole], [4, 8, 3, rows.heel]],
  'king-spirit': [[-33, -6, 0, rows.robe], [1, 27, 2, rows.train]],
  'king-stratus': [[-11, 0, 0, rows.sole], [2, 10, 1, rows.heel]],
};
// Registration varies between the two armies. The Ogre keeps his wide stance and soft soles.
const black: Record<string, readonly Sole[]> = {
  ...white,
  beast: [[-15, 4, 0, rows.boot], [5, 16, 2, rows.heel]],
  guard: [[-22, -8, 0, rows.boot], [8, 22, 0, rows.toe]],
  pawn: [[-31, -15, 0, rows.boot], [12, 31, 2, rows.toe]],
  ogre: [[-46, -23, 0], [16, 41, 2]],
  rook: [[-49, -16, 0, rows.fist], [9, 30, 0, rows.sole]],
};
// Keep the same shader for the offline soft shade and the registered contacts.
export function setFootprints(mesh: THREE.InstancedMesh): void {
  const ink = new THREE.DataTexture(footprints.data, footprints.width, footprints.height, THREE.RedFormat);
  ink.minFilter = ink.magFilter = THREE.LinearFilter;
  ink.needsUpdate = true;
  // The pixel board may already show its own shade in place of this one.
  const { uniforms } = (mesh.userData.printed ?? mesh.material) as THREE.ShaderMaterial;
  uniforms.ink.value = ink;
  uniforms.bands.value = 1 / footprints.count;
  mesh.userData.white = white;
  mesh.userData.black = black;
  mesh.addEventListener('dispose', () => ink.dispose());
}
