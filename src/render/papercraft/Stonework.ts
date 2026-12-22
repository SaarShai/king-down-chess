import * as THREE from 'three';
import { BOARD_HALF, TILE_SIZE } from './types';
import { paperMaterial, type PaperTextureSet } from './lib/paperkit-3d.js';
import { sunset } from './Sunset';

type Point = [x: number, y: number, z: number];
type Border = { mat: number; frame: number; grout: number; rimOffset: number; corners: boolean };
const BRONZE = '#c08543', GOLD = '#f3c368', SHALE = '#394952', SHADOW = '#192232';

// All the courses share one draw call. Flat normals let each cut catch its own strip of light.
class Masonry {
  private readonly xyz: number[] = [];
  private readonly tint: number[] = [];
  private readonly uv: number[] = [];
  private face(colour: string, points: Point[], factor = 1): void {
    const c = new THREE.Color(colour).multiplyScalar(factor);
    for (let i = 2; i < points.length; i++) {
      for (const p of [points[0], points[i - 1], points[i]]) {
        this.xyz.push(...p);
        this.tint.push(c.r, c.g, c.b);
        this.uv.push(p[0] + p[2] * .27 + p[1] * .42, p[1] - p[2]);
      }
    }
  }

  block(x: number, y: number, z: number, w: number, h: number, d: number, body: string, bevel = .055, lip = body): void {
    const cut = Math.min(bevel, w * .27, h * .45, d * .27);
    const corners = (height: number, inset: number): Point[] => {
      const l = x - w * .5 + inset, r = x + w * .5 - inset, b = z + d * .5 - inset, t = z - d * .5 + inset;
      return [[l, height, b], [r, height, b], [r, height, t], [l, height, t]];
    };
    const a = corners(y - h, 0), b = corners(y - cut, 0), c = corners(y, cut);
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      this.face(body, [a[i], a[k], b[k], b[i]], .49);
      this.face(lip, [b[i], b[k], c[k], c[i]], i === 1 ? 1.6 : 1.08);
    }
    this.face(body, c);
  }

  stud(x: number, y: number, z: number, w: number, d: number): void {
    const sides: Point[] = [[x, y, z + d], [x + w, y, z], [x, y, z - d], [x - w, y, z]];
    for (let i = 0; i < 4; i++) this.face([GOLD, BRONZE, '#724633', '#a55f2b'][i],
      [sides[i], sides[(i + 1) % 4], [x, y + Math.min(w, d) * .51, z]]);
  }

  mesh(paper: PaperTextureSet, name: string, base?: Border): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.tint, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.computeVertexNormals();
    const mat = paperMaterial({ vertexColors: true, map: paper.map, normalMap: paper.normalMap, normalScale: .28 });
    if (base) sunset(mat, 'landing', [-base.rimOffset, base.rimOffset, base.mat]);
    else sunset(mat, 'frame');
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.raycast = () => {};
    return mesh;
  }
}

/** Thin bronze mouldings and faceted inlays. The mobile rail is wider on its two lettered sides. */
export function inlay(d: Border, y: number, paper: PaperTextureSet): THREE.Mesh {
  const m = new Masonry(), r = d.frame, o = d.rimOffset;
  for (const s of [-1, 1]) {
    const outside = r + s * o, size = outside - d.grout;
    const lip = outside - .022, line = Math.min(.058, size * .52);
    m.block(-o, y + .026, s * lip, r * 2, .09, line, BRONZE, .014, GOLD);
    m.block(-s * lip, y + .026, o, line, .09, r * 2 - .09, BRONZE, .014, GOLD);
    if (size < .25 || d.corners) continue;
    const mid = (outside + d.grout) * .5;
    const inner = d.grout + .032;
    m.block(0, y + .009, s * inner, d.grout * 2, .024, .036, '#a17547', .007);
    m.block(-s * inner, y + .009, 0, .036, .024, d.grout * 2, '#a17547', .007);
    for (let i = -3; i <= 3; i++) {
      const at = i * TILE_SIZE, width = i === 0 ? .19 : .118;
      m.stud(at, y + .008, s * mid, width, width * .76);
      m.stud(-s * mid, y + .008, at, width * .76, width);
    }
    // The first and eighth ranks need the two corners on the left.
    if (!o) m.stud(mid, y + .008, s * mid, size * .39, size * .39);
  }
  return m.mesh(paper, 'kd-bronze-inlay');
}

/** A stone landing independent of the turning game board. Its top meets the bottom of the plinth. */
export function landing(d: Border, y: number, paper: PaperTextureSet): THREE.Mesh {
  const m = new Masonry(), edge = d.mat, width = edge + 1.8, gap = .034;
  const colors = ['#495861', '#526471', '#475b6c', '#555e6c', '#546472'];
  const count = 14, step = width * 2 / count;
  for (let i = 0; i < count; i++) {
    const x = (i + .5) * step - width;
    m.block(x, y, edge - .06, step - gap, .96, 1.39, colors[i % colors.length], .07, '#928775');
    m.block(x, y, -edge - .15, step - gap, .84, 1.4, colors[(i + 3) % colors.length], .07, '#9b8864');
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const length = (edge * 2 - 1.31) / 9;
      m.block(s * (edge + .19), y, -edge + .56 + (i + .5) * length, 1.54, .91, length - gap, colors[(i + 2) % colors.length], .065);
    }
  }
  // Each far corner has a capped pier. Recesses alternate with the taller blocks of the parapet.
  for (const s of [-1, 1]) {
    const x = s * (edge + .32), back = -edge - .45;
    m.block(x, y + .22, back, 1.57, .72, 1.22, SHALE, .115);
    m.block(x, y + .31, back, 1.65, .15, 1.32, '#83735f', .038, GOLD);
    m.block(x, y + .45, back, 1.35, .18, 1.09, SHADOW, .055);
    m.stud(x, y + .45, back, .53, .42);
    for (let i = 1; i <= 3; i++) {
      const at = s * step * (i === 3 ? 5 : i * 1.72);
      m.block(at, y + .18, back, .93, .31, .74, SHALE, .068, '#897d6a');
      m.block(at, y + .22, back, .53, .07, .51, '#534b41', .024, BRONZE);
    }
  }
  // A staircase between the two buttresses. The treads and joints recede under the far side of the rim.
  const flight = BOARD_HALF * .43;
  for (let i = 0; i < 5; i++) {
    const top = y - (i + 1) * .19, z = edge + .85 + .44 * i, tread = flight / 2;
    for (let j = 0; j < 4; j++) {
      m.block((j - 1.5) * tread, top, z, tread - .022, .5, .44, colors[(i * 3 + j) % 5], .042, '#aaa38c');
    }
  }
  for (const s of [-1, 1]) {
    const x = s * (flight + .49), z = edge + 1.58;
    m.block(x, y + .085, z, .92, 1.35, 1.98, SHALE, .095, '#967857');
    m.block(x, y + .11, z, .16, .06, 1.77, BRONZE);
    m.stud(x, y + .135, z - .12, .33, .53);
    for (let i = 0; i < 4; i++) {
      const x = s * (flight + 1.94 + i * 2.02);
      m.block(x, y - .13, edge + 1.59, 1.99, 1.7, 1.91, SHADOW);
      m.block(x, y - .053, edge + 1.18, 1.98, .39, 1.08, colors[(i + 2) % 5], .085);
      m.block(x, y - .36, edge + 2.25, 1.97, .48, 1.08, colors[(i + 4) % 5], .085);
    }
  }
  const mesh = m.mesh(paper, 'kd-stone-landing', d);
  mesh.position.set(-d.rimOffset, 0, d.rimOffset);
  return mesh;
}
