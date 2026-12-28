// Paper marks: the game's PlainMarks contract (plain-marks.ts) and legacy Highlights (marks.ts) drawn as paper on the
// papercraft board. Ported from the Phase 0B prototype (labs/.../02-marks-vfx/scene/marks3d.js) with the Gate #0 fixes.
//
// Draw budget (one pass, no shadows on flat marks); the 0B prototype cost +281 calls:
//   ink sheet (washes, slide dashes, diamonds, threat lines, plain rings)  1   one board CanvasTexture
//   selected gold ring on the lifted tile (rides the tile's lift spring)  1
//   move dots                                                              1   InstancedMesh
//   capture rings (4 arcs x 2 sheets, vertex colours)                      1   InstancedMesh
//   threat beads                                                           1   InstancedMesh
//   check brackets (8 L cards, vertex colours)                             1
//   lob ribbons + arrowheads                                               2 per lob
//   step chits (card + glue tab)                                           2 per chit
//   target pins                                                            1 per occluded target
// A busy board (2 lobs, 3 chits, 3 pins) stays at 19 calls.
//
// Pure three.js: no paperkit import, so it loads in node tests and in the browser alike.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { anySign, drawSigns, type Signs } from '../lands/signs';
import { cuesNow, figuresNow, handNow, inTime, layInStone, onCues, refusedNow, signsHere } from '../lands/stone';
import type { Highlights } from '../marks';
import { HIT_RING, PLAIN as C, outlineLastMove, type PlainMarks, type PlainRing } from '../plain-marks';
import { BOARD_SIZE, BOARD_Y, TILE_SIZE, squareToWorld, worldToSquare, type PaperPieceHandle, type PaperSceneHost } from './types';

/** Prototype units: 1 square = 4. Every size below is in those units times K. */
const K = TILE_SIZE / 4;
const INK = '#3a291c', UMBER = 'rgba(78,56,21,0.88)', CREAM = '#f4ead6', CORE = '#fbf6ea', EDGE = '#d9c49a';
const WAX = '#b8322a', WAX_DEEP = '#7e1f18', VERMILION = '#c8382a', CRIMSON = '#8c231b', GOLD = '#e2ad45';
/** Last move: one clear amber fill, deeper on light stone. */
const AMBER = '#e9a52f';

/** The sizes of every mark. A review changes them here only. */
export const TUNE = {
  dotR: 0.62 * K, ringR: 1.62 * K, ringW: 0.46 * K, chit: 1.15 * K, ribbonW: 0.5 * K, ribbonH: 3.0 * K,
  inkW: 0.11 * K, footZ: 1.25 * K, pinR: 0.62 * K, pinW: 0.24 * K,
  /** Gate #0: ~3.5 mm, so the lift reads at board scale. */
  lift: 0.35,
  /** The gold ring's height over the lifted tile's live top. */
  ringGap: 0.015,
  /** Last-move wash alpha over the 2D value: dark stone and light stone. */
  washDark: 2.9, washLight: 3,
  /** The least wash alpha, so the from-square (the 2D value's half opacity) still reads; and the most. */
  washFloor: 0.62, washMax: 0.78,
  /** Phone boosts (Gate #0). */
  phoneDot: 1.3, phoneRing: 1.3, phoneChit: 1.25, phoneInk: 1.5,
} as const;

const PX_PER_TILE_DESKTOP = 224, PX_PER_TILE_PHONE = 112, MARGIN = TILE_SIZE / 2, SPAN = BOARD_SIZE + 2 * MARGIN;
function sheetDims(isPhone: boolean) {
  const pxPerTile = isPhone ? PX_PER_TILE_PHONE : PX_PER_TILE_DESKTOP;
  const ppu = pxPerTile / TILE_SIZE;
  const sheetPx = Math.round(SPAN * ppu);
  return { pxPerTile, ppu, sheetPx, px: (v: number) => (v + SPAN / 2) * ppu };
}

// ---- small pure helpers ------------------------------------------------------------------------------------------
type Pt = [number, number];
type Rng = () => number;
function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  return '#' + (k >= 0 ? c.lerp(new THREE.Color('#ffffff'), k) : c.lerp(new THREE.Color('#000000'), -k)).getHexString();
}
const circlePts = (cx: number, cy: number, r: number, n = 28): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = (Math.PI * 2 * i) / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
/** a1 is dark; light stone is (file + rank) odd. */
export const isLightSquare = (sq: number) => ((sq & 7) + (sq >> 3)) % 2 === 1;

/** Hand ink (paper-ui.md section 3): jittered corners, a bulge per segment, three strokes for bleed. */
function inkPath(g: CanvasRenderingContext2D, pts: Pt[], w: number, r: Rng, ink: string,
  { bleed = true, dash = null as number[] | null, closed = false, alpha = 1 } = {}): void {
  if (pts.length < 2) return;
  const P = pts.map(([x, y]): Pt => [x + (r() - 0.5) * 1.2 * w, y + (r() - 0.5) * 1.2 * w]);
  if (closed) P.push(P[0]);
  g.save(); g.strokeStyle = ink; g.lineCap = dash ? 'butt' : 'round'; g.lineJoin = 'round';
  if (dash) g.setLineDash(dash);
  const bends = P.slice(1).map(() => (r() - 0.5) * 0.22);
  for (const [a, k] of bleed ? [[0.1, 3.2], [0.12, 1.8], [0.86, 1]] : [[0.9, 1]]) {
    g.beginPath(); g.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) {
      const [ax, ay] = P[i - 1], [bx, by] = P[i], b = bends[i - 1];
      g.quadraticCurveTo((ax + bx) / 2 - (by - ay) * b, (ay + by) / 2 + (bx - ax) * b, bx, by);
    }
    g.globalAlpha = a * alpha; g.lineWidth = w * k; g.stroke();
  }
  g.restore();
}
/** A keyline and its pigment drawn by the same hand. */
function inked(g: CanvasRenderingContext2D, pts: Pt[], w: number, r: Rng, colour: string, opts: { dash?: number[] | null; closed?: boolean } = {}): void {
  const seed = Math.floor(r() * 1e9);
  inkPath(g, pts, w * 1.75, rng(seed), UMBER, { ...opts, bleed: false });
  inkPath(g, pts, w, rng(seed), colour, { ...opts, bleed: false });
}
/** A printed area with torn edges; ink pools a little at the edge. */
function tornRect(g: CanvasRenderingContext2D, x: number, y: number, s: number, r: Rng, fill: string, alpha: number): void {
  const pts: Pt[] = [], n = 14, amp = s * 0.035;
  const side = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    for (let i = 0; i < n; i++) { const t = i / n, d = (r() - 0.25) * amp; pts.push([x0 + (x1 - x0) * t + nx * d, y0 + (y1 - y0) * t + ny * d]); }
  };
  side(x, y, x + s, y, 0, 1); side(x + s, y, x + s, y + s, -1, 0); side(x + s, y + s, x, y + s, 0, -1); side(x, y + s, x, y, 1, 0);
  g.save(); g.globalAlpha = alpha; g.fillStyle = fill; g.beginPath();
  pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.fill();
  g.globalAlpha = alpha * 0.5; g.strokeStyle = shade(fill, -0.25); g.lineWidth = s * 0.012; g.stroke(); g.restore();
}

/** The last-move wash on one square: its glaze colour and alpha (the 2D opacity scaled for the stone under it). */
export function lastMoveWash(square: number, opacity: number): { fill: string; alpha: number } {
  const light = isLightSquare(square);
  const alpha = Math.min(TUNE.washMax, Math.max(TUNE.washFloor, opacity * (light ? TUNE.washLight : TUNE.washDark)));
  return { fill: light ? shade(AMBER, -0.28) : shade(AMBER, 0.02), alpha };
}

// ---- Highlights -> PlainMarks -----------------------------------------------------------------------------------
/** The legacy Highlights as PlainMarks, in the same shape language (dot = move, broken ring = capture, diamond = power). */
export function highlightsToPlainMarks(h: Highlights | null | undefined): PlainMarks {
  const out: PlainMarks = { rings: [], paths: [], steps: [] };
  if (!h) return out;
  if (h.selected != null) out.rings.push({ square: h.selected, color: C.actor, role: 'actor' });
  const caps = new Set(h.captures ?? []), powers = new Set(h.powers ?? []), moves = new Set(h.moves ?? []);
  for (const sq of new Set([...moves, ...caps, ...powers])) {
    if (sq === h.selected) continue;
    const cap = caps.has(sq), shape: PlainRing['shape'] = powers.has(sq) ? (cap ? 'both' : 'special') : cap ? (moves.has(sq) ? 'both' : 'capture') : 'dot';
    out.rings.push({ square: sq, color: cap ? C.enemy : powers.has(sq) ? C.ice : C.move, role: 'target', shape });
  }
  if (h.last?.length) out.shadows = h.last.map((square, i, all) => ({ square, opacity: i === all.length - 1 ? 0.24 : 0.12 }));
  if (h.check != null) out.check = h.check;
  if (h.checkers?.length) out.threats = h.checkers;
  return out;
}

// ---- planning (pure) -------------------------------------------------------------------------------------------
export interface MarkPlanOptions {
  flipped: boolean;
  isPhone: boolean;
  /** How far toward the camera (local z from a square's centre, world units) the ground of a square stays visible; Infinity when nothing stands in front. */
  band: (square: number) => number;
  hasPiece: (square: number) => boolean;
}
export interface PlannedDot { square: number; x: number; z: number; r: number; nudged: boolean }
export interface PlannedRing { square: number; x: number; z: number; r: number; occluded: boolean; focus: boolean }
export interface MarkPlan {
  /** Changes only when the ink sheet must be redrawn and re-uploaded. */
  sheetKey: string;
  /** The sheet has ink to show (else it is hidden: no draw call). */
  sheetInk: boolean;
  actor: number | null;
  dots: PlannedDot[];
  rings: PlannedRing[];
  pins: number[];
  trembles: number[];
  chits: { square: number; number: number; x: number; z: number; size: number }[];
  lobs: { from: Pt; to: Pt; color: string }[];
  beads: Pt[];
  check: number | null;
  /** Where each marked square's mark sits (world x, z, board space): the picker treats taps near it as the mark. */
  anchors: Map<number, Pt>;
}

const isSheetRing = (r: PlainRing) => r.role !== 'actor' && r.role !== 'state' && r.shape !== 'dot' && r.shape !== 'capture';
const brushOf = (color: string) => ({ [C.enemy]: VERMILION, [C.move]: '#e7cf98', [C.actor]: '#d9a63f', [C.ice]: '#6aa6c8', [C.holy]: '#e2b860' } as Record<string, string>)[color] ?? color;
/** PaperBoardScene's tick loop, when the host has one (the scene does; a bare PaperSceneHost need not). */
type TickHost = { registerTick?(fn: (dt: number) => boolean | void): () => void };

export function planMarks(marks: PlainMarks, o: MarkPlanOptions): MarkPlan {
  const at = (sq: number, lz = 0, lx = 0): Pt => { const p = squareToWorld(sq, o.flipped); return [p.x + lx, p.z + lz]; };
  const plan: MarkPlan = { sheetKey: '', sheetInk: false, actor: null, dots: [], rings: [], pins: [], trembles: [], chits: [], lobs: [], beads: [], check: marks.check ?? null, anchors: new Map() };
  const phoneK = (k: number) => (o.isPhone ? k : 1);
  for (const ring of marks.rings) {
    const sq = ring.square;
    if (ring.role === 'actor') { plan.actor = sq; continue; }
    if (ring.role === 'state') continue;
    const occ = o.band(sq);
    if (ring.shape === 'dot') {
      const r = TUNE.dotR * phoneK(TUNE.phoneDot);
      let lz = 0, lx = 0;
      // keep clear: a dot behind a tall figure moves to the back of its square and to the side, never under a face
      if (lz + r > occ) { lz = Math.max(-1.25 * K, occ - r - 0.2 * K); lx = 1.05 * K; }
      const [x, z] = at(sq, lz, lx);
      plan.dots.push({ square: sq, x, z, r, nudged: lx !== 0 }); plan.anchors.set(sq, [x, z]);
      continue;
    }
    if (ring.shape === 'capture' || ring.shape === 'both') {
      const focus = ring.role === 'focus', r = TUNE.ringR * (focus ? 1 : 0.92);
      // keep clear: behind a tall figure the ring slides back on its square until its near arcs clear the band
      const occluded = occ < 0.35 * K + r * 0.75;
      const [x, z] = at(sq, occluded ? Math.max(-0.75 * K, occ - r * 0.75) : 0.35 * K);
      plan.rings.push({ square: sq, x, z, r, occluded, focus }); plan.anchors.set(sq, [x, z]);
      if (occluded && o.hasPiece(sq)) plan.pins.push(sq);
      if (focus && o.hasPiece(sq)) plan.trembles.push(sq);
      continue;
    }
    plan.anchors.set(sq, at(sq, 0.35 * K));
  }
  for (const p of marks.paths) {
    if (p.arc && p.squares.length >= 2) plan.lobs.push({ from: at(p.squares[0], TUNE.footZ - 0.3 * K), to: at(p.squares.at(-1)!, TUNE.footZ - 0.1 * K), color: brushOf(p.color) });
  }
  for (const th of marks.threats ?? []) plan.beads.push(at(th.sq, TUNE.footZ));
  for (const s of marks.steps) {
    const [x, z] = at(s.square, -1.15 * K, 1.32 * K);
    plan.chits.push({ square: s.square, number: s.number, x, z, size: TUNE.chit * phoneK(TUNE.phoneChit) });
  }
  // the sheet holds washes, slide dashes, diamonds, plain rings, check wash and threat lines; checkProgress is left out
  // on purpose: in 3D the check is embossed cards, so the 2k sheet never re-uploads per frame
  const slides = marks.paths.filter(p => !p.arc && p.squares.length >= 2), inkRings = marks.rings.filter(isSheetRing);
  plan.sheetInk = !!(marks.shadows?.length || marks.hits?.length || marks.check != null || marks.threats?.length || slides.length || inkRings.length);
  plan.sheetKey = JSON.stringify([o.flipped, o.isPhone, marks.shadows ?? [], marks.hits ?? [], !!marks.shadows?.length && outlineLastMove(), marks.check ?? null, marks.threats ?? [], slides,
    inkRings.map(r => [r.square, r.color, r.shape ?? '', r.dash ? 1 : 0])]);
  return plan;
}

/** The drawn board's own strokes: straight, one dark edge, no wash and no torn paper. */
const HARD = '#17121f';
/** Each ink that the drawn board can have on its floor, as red, green, blue and full strength. */
const solid = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).concat(255);
const INKS = [HARD, WAX, HIT_RING.color, ...Object.values(C).map(brushOf)].map(solid);
/** The two fills of the last move keep their strength. */
const AMBERS = [shade(AMBER, -0.28), shade(AMBER, 0.02)].map(solid);
const hardLine: typeof inked = (g, pts, w, _r, color, opts = {}) => {
  g.save(); g.lineCap = 'butt'; g.lineJoin = 'miter'; g.setLineDash(opts.dash ?? []);
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); if (opts.closed) g.closePath();
  for (const [ink, width] of [[HARD, w * 2.2], [color, w]] as const) { g.strokeStyle = ink; g.lineWidth = width; g.stroke(); }
  g.restore();
};
const hardRect: typeof tornRect = (g, x, y, s, _r, color, alpha) => { g.save(); g.globalAlpha = alpha; g.fillStyle = color; g.fillRect(x, y, s, s); g.restore(); };
/** Draw the flat ink of a mark set on the board sheet (canvas px; 1 square = pxPerTile). */
export function drawInkSheet(g: CanvasRenderingContext2D, marks: PlainMarks, flipped: boolean, isPhone: boolean, outline = outlineLastMove(), drawn = false): void {
  const { pxPerTile, ppu: P, sheetPx, px } = sheetDims(isPhone);
  const r = rng(17), inkW = TUNE.inkW * P * (isPhone || drawn ? TUNE.phoneInk : 1); // drawn: at least two blocks thick on each board
  const at = (sq: number, lz = 0, lx = 0): Pt => { const p = squareToWorld(sq, flipped); return [px(p.x + lx), px(p.z + lz)]; };
  const corner = (sq: number) => at(sq, -TILE_SIZE / 2, -TILE_SIZE / 2);
  g.clearRect(0, 0, sheetPx, sheetPx);
  const stroke = drawn ? hardLine : inked, fill = drawn ? hardRect : tornRect;
  // 1. last move: a torn-edge amber fill, deeper on light stone so it reads there as on dark; an outline with it where
  //    the player asks for more contrast; and a red ring on each square that a shot hit
  for (const { square, opacity } of marks.shadows ?? []) {
    const [x, y] = corner(square), wash = lastMoveWash(square, opacity), s = 0.94 * pxPerTile;
    fill(g, x + 0.03 * pxPerTile, y + 0.03 * pxPerTile, s, r, wash.fill, wash.alpha);
    if (outline) { g.strokeStyle = INK; g.lineWidth = inkW; g.strokeRect(x + 0.06 * pxPerTile, y + 0.06 * pxPerTile, 0.88 * pxPerTile, 0.88 * pxPerTile); }
    // The drawn board: a thin dark line, for amber alone is lost on the orange stones. One block thick, on whole pixels:
    // a soft edge would mix with the amber and turn into another ink (inBlocks).
    else if (drawn) {
      const w = Math.ceil(pxPerTile / 36), n = Math.round(0.94 * pxPerTile), a = Math.round(x + 0.03 * pxPerTile), b = Math.round(y + 0.03 * pxPerTile);
      g.fillStyle = HARD;
      g.fillRect(a, b, n, w); g.fillRect(a, b + n - w, n, w); g.fillRect(a, b, w, n); g.fillRect(a + n - w, b, w, n);
    }
  }
  for (const square of marks.hits ?? []) {
    const [cx, cy] = at(square);
    g.beginPath(); g.arc(cx, cy, HIT_RING.radius * pxPerTile, 0, Math.PI * 2);
    g.strokeStyle = HIT_RING.color; g.lineWidth = HIT_RING.width * pxPerTile; g.stroke();
  }
  // 2. check: a wax wash (the brackets are cards)
  if (marks.check != null) { const [x, y] = corner(marks.check); fill(g, x + 0.03 * pxPerTile, y + 0.03 * pxPerTile, 0.94 * pxPerTile, r, WAX, 0.26); }
  // 3. threats: wax-red lines from the checker's foot to the edge of the king's square; a lob bends
  for (const th of marks.threats ?? []) {
    const a = at(th.sq, TUNE.footZ), k = at(th.king, 0.9 * K);
    const dx = k[0] - a[0], dy = k[1] - a[1], up = dy > 0 || (!dy && dx > 0) ? -1 : 1, n = th.path === 'arc' ? 16 : 6;
    const c = [a[0] + dx / 2 + up * 0.25 * dy, a[1] + dy / 2 - up * 0.25 * dx];
    const [bx, by] = corner(th.king), x0 = bx + 0.05 * pxPerTile, y0 = by + 0.05 * pxPerTile, x1 = x0 + 0.9 * pxPerTile, y1 = y0 + 0.9 * pxPerTile;
    let pts = Array.from({ length: n + 1 }, (_, i): Pt => {
      const t = i / n;
      return th.path === 'arc' ? [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * k[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * k[1]] : [a[0] + dx * t, a[1] + dy * t];
    });
    const cut = pts.findIndex(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1); if (cut > 0) pts = pts.slice(0, cut + 1);
    stroke(g, pts, inkW * 1.15, r, WAX);
  }
  // 4. slides: an ink dash printed on the tiles, with an inked arrowhead (a lob is a ribbon card)
  for (const p of marks.paths) {
    if (p.arc || p.squares.length < 2) continue;
    const pts = p.squares.map((s, i) => at(s, i === 0 ? TUNE.footZ : 0.2 * K)), dense: Pt[] = [];
    for (let i = 1; i < pts.length; i++) for (let j = 0; j < 6; j++) { const t = j / 6; dense.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]); }
    dense.push(pts.at(-1)!);
    stroke(g, dense, inkW * 1.1, r, brushOf(p.color), { dash: [0.55 * K * P, 0.32 * K * P] });
    const [ex, ey] = pts.at(-1)!, [qx, qy] = pts.at(-2)!, ang = Math.atan2(ey - qy, ex - qx), L = 0.5 * K * P;
    stroke(g, [[ex - Math.cos(ang - 0.5) * L, ey - Math.sin(ang - 0.5) * L], [ex, ey], [ex - Math.cos(ang + 0.5) * L, ey - Math.sin(ang + 0.5) * L]], inkW * 1.1, r, brushOf(p.color));
  }
  // 5. special diamonds (thickened, short gaps) and plain rings
  for (const ring of marks.rings) {
    if (!isSheetRing(ring)) continue;
    const [cx, cy] = at(ring.square, 0.35 * K);
    if (ring.shape === 'special' || ring.shape === 'both') {
      const a = (ring.shape === 'both' ? 1.62 : 1.45) * K * P;
      stroke(g, [[cx - a, cy], [cx, cy - a], [cx + a, cy], [cx, cy + a]], inkW * 1.45, r, brushOf(ring.color), { closed: true, dash: ring.dash ? [0.5 * K * P, 0.2 * K * P] : null });
      continue;
    }
    stroke(g, circlePts(cx, cy, 1.5 * K * P, 32), inkW * 1.1, r, brushOf(ring.color));
  }
}

// ---- geometry (built once, reused) -----------------------------------------------------------------------------
function flatShape(pts: Pt[], depth: number, color: string, y: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  return paint(g.index ? g.toNonIndexed() : g, color);
}
function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const arcPts = (r0: number, r1: number, a0: number, a1: number, n = 10): Pt[] => [
  ...Array.from({ length: n + 1 }, (_, i): Pt => { const a = a0 + ((a1 - a0) * i) / n; return [Math.cos(a) * r1, Math.sin(a) * r1]; }),
  ...Array.from({ length: n + 1 }, (_, i): Pt => { const a = a1 - ((a1 - a0) * i) / n; return [Math.cos(a) * r0, Math.sin(a) * r0]; })];
/** A broken ring of four diagonal arcs in two sheets (crimson under, vermilion over), unit radius. */
function captureRingGeometry(widthK: number): THREE.BufferGeometry {
  const W = (TUNE.ringW / TUNE.ringR) * widthK, parts: THREE.BufferGeometry[] = [];
  for (let q = 1; q < 8; q += 2) {
    const a = (q * Math.PI) / 4;
    parts.push(flatShape(arcPts(1 - W, 1, a - 0.5, a + 0.5), 0.04, CRIMSON, 0.01));
    parts.push(flatShape(arcPts(1 - W * 0.78, 1 - W * 0.18, a - 0.44, a + 0.44), 0.035, shade(VERMILION, 0.06), 0.05));
  }
  return merged(parts);
}
/** The target pin: an ink stick with a small two-sheet broken ring, standing in the top edge of a target's card. */
function pinGeometry(k: number): THREE.BufferGeometry {
  const R = TUNE.pinR * k, W = TUNE.pinW * k, parts: THREE.BufferGeometry[] = [paint(new THREE.BoxGeometry(0.05 * K, 0.4 * K, 0.02 * K).translate(0, 0.2 * K, 0).toNonIndexed(), '#4e3815')];
  const disc = (pts: Pt[], color: string, z: number) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.02 * K, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0.4 * K + R, z); return paint(g.index ? g.toNonIndexed() : g, color);
  };
  for (let q = 1; q < 8; q += 2) {
    const a = (q * Math.PI) / 4;
    parts.push(disc(arcPts(R - W, R, a - 0.5, a + 0.5), CRIMSON, 0));
    parts.push(disc(arcPts(R - W * 0.8, R - W * 0.2, a - 0.44, a + 0.44), shade(VERMILION, 0.15), 0.03 * K));
  }
  return merged(parts);
}
/** Embossed wax-red corner brackets for check: deep wax under, wax over, four corners, one geometry. */
function bracketGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], h = TILE_SIZE / 2;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    for (const k of [1.6, 1]) {
      const a = 1.05 * K, w = k * 0.24 * K, inset = (k > 1 ? 0.1 : 0.16) * K, ox = sx * (h - inset), oz = sz * (h - inset);
      // the L opens toward the square's centre
      const L: Pt[] = [[0, 0], [a, 0], [a, w], [w, w], [w, a], [0, a]].map(([x, z]) => [ox - sx * x, oz - sz * z]);
      if (sx * sz < 0) L.reverse();
      parts.push(flatShape(L, k > 1 ? 0.045 : 0.04, k > 1 ? WAX_DEEP : WAX, k > 1 ? 0.012 : 0.05));
    }
  }
  return merged(parts);
}
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  for (const p of parts) for (const name of Object.keys(p.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(name)) p.deleteAttribute(name);
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('PaperMarks: geometry merge failed');
  g.computeVertexNormals();
  return g;
}

export interface PaperMarksOptions {
  /** Canvas factory (tests pass a stub; the default is document.createElement). */
  createCanvas?: (w: number, h: number) => HTMLCanvasElement;
}

/** Renders PlainMarks / Highlights on a PaperSceneHost board. */
export class PaperMarks {
  readonly root = new THREE.Group();
  private readonly createCanvas: (w: number, h: number) => HTMLCanvasElement;
  private sheetCanvas?: HTMLCanvasElement;
  private sheetTex?: THREE.CanvasTexture;
  private blocks?: HTMLCanvasElement;
  private sheet?: THREE.Mesh;
  private sheetKey = '';
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly texs: THREE.Texture[] = [];
  private readonly vcMat: THREE.MeshStandardMaterial;
  private dots?: THREE.InstancedMesh;
  private caps?: THREE.InstancedMesh;
  private capsPhone = -1;
  private beads?: THREE.InstancedMesh;
  private readonly brackets: THREE.InstancedMesh;
  private gold?: THREE.Mesh;
  private hoverMesh?: THREE.Mesh;
  private hovered: number | null = null;
  private transient: THREE.Object3D[] = [];
  private transientGeos: THREE.BufferGeometry[] = [];
  private pinMeshes: THREE.Mesh[] = [];
  private lifted: number | null = null;
  private offLift: (() => void) | null = null;
  private trembling: PaperPieceHandle[] = [];
  private lastKey = '';
  private cardKey = '';
  private plan?: MarkPlan;
  private disposed = false;
  /** The Pixel board and its Symbols speak in the signs of the stone (lands/signs.ts). Paper keeps its own paper marks. */
  signs = false;
  private shown: Omit<Signs, 'chosen' | 'cues'> = { last: [], lines: [] };
  private signSheet?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private signKey = '';
  private readonly offCues = onCues(() => { if (!this.disposed && this.signs) { this.applySigns(); this.host.requestRender(); } });

  constructor(private readonly host: PaperSceneHost, options: PaperMarksOptions = {}) {
    this.createCanvas = options.createCanvas ?? ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
    this.root.name = 'paper-marks';
    this.vcMat = this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }));
    // One instance lets check share the capture rings' warm shader.
    // The first mate can beat the staged check even on the first turn.
    const g = bracketGeometry(); this.geos.push(g);
    this.brackets = this.instanced(g, this.vcMat, 1, 'check-brackets');
    this.brackets.count = 1; this.brackets.visible = false;
    host.boardGroup.add(this.root);
  }

  private walls: readonly number[] = [];
  /** Symbols: the tokens behind an Ice Wall have a ring of ice in the stone. */
  walled(squares: readonly number[]): void {
    if (this.disposed || squares.join() === this.walls.join()) return;
    this.walls = squares; this.applySigns(); this.host.requestRender();
  }

  /** Show a PlainMarks set (null clears). Rebuilds only when the marks or the board view change. */
  setMarks(marks: PlainMarks | null): void {
    if (this.disposed) return;
    let m = marks ?? { rings: [], paths: [], steps: [] };
    // A quiet move has a legal step during focus and a plain target ring in motion.
    // Keep lobs, captures, swaps and multi-step paths on their own sheet.
    const path = this.signs && m.paths.length === 1 && !m.steps.length ? m.paths[0] : undefined;
    const slide = path && !path.arc && path.color === C.move && path.squares.length === 2 ? path.squares : undefined;
    const landing = slide && this.host.pixels && m.rings.find(r => r.square === slide[1] && r.role === 'focus' && r.color === C.move && !r.dash && !r.shape);
    const aim = slide && (landing || cuesNow().some(c => c.kind === 'step' && c.square === slide[1]))
      ? { from: slide[0], to: slide[1], landing: !!landing } : undefined;
    // checkProgress changes nothing in 3D (the check is embossed cards), so an onset never rebuilds anything
    const { checkProgress: _progress, ...shown } = m;
    const key = JSON.stringify([shown, aim, this.signs, !!this.host.pixels, this.host.flipped, this.host.isPhone, [...this.host.allPieces()].map(p => p.square)]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (this.signs) {
      const walks = m.walks ?? [], hits = m.hits ?? [], last = m.walks ? [...new Set(walks.flatMap(w => [w.from, w.to]))] : (m.shadows ?? []).map(s => s.square);
      this.shown = { last: last.filter(s => !hits.includes(s)), walks, hits, aim, check: m.check ?? undefined, lines: (m.threats ?? []).map(t => ({ from: t.sq, to: t.king, arc: t.path === 'arc' })), guards: m.guards, watch: m.watch, busy: [...this.host.allPieces()].map(p => p.square) };
      m = { ...m, paths: aim ? [] : m.paths, rings: landing ? m.rings.filter(r => r !== landing) : m.rings,
        shadows: undefined, hits: undefined, check: undefined, threats: undefined };
    } else this.shown = { last: [], lines: [] };
    layInStone(this.signs ? this.shown : undefined);
    const plan = planMarks(m, {
      flipped: this.host.flipped, isPhone: this.host.isPhone,
      band: sq => this.band(sq), hasPiece: sq => !!this.host.getPiece(sq),
    });
    this.plan = plan;
    this.applySheet(m, plan);
    this.applySigns();
    this.applyCards(plan);
    this.host.requestRender();
  }

  /** Show legacy Highlights (null clears). */
  setHighlights(h: Highlights | null): void { this.setMarks(highlightsToPlainMarks(h)); }

  /** Show a subtle cardstock hover ring on a square (desktop only; null clears). Zero draws when hidden. */
  setHover(square: number | null): void {
    if (this.disposed) return;
    const next = this.host.isPhone ? null : square;
    if (next === this.hovered) return;
    this.hovered = next;
    if (next == null) {
      if (this.hoverMesh) this.hoverMesh.visible = false;
      this.host.requestRender();
      return;
    }
    this.hoverMesh ??= this.hoverRing();
    const p = squareToWorld(next, this.host.flipped);
    const lift = this.host.getTileLift ? this.host.getTileLift(next) : 0;
    this.hoverMesh.position.set(p.x, BOARD_Y + lift + TUNE.ringGap * 0.75, p.z);
    this.hoverMesh.visible = true;
    this.host.requestRender();
  }

  /** Where each marked square's mark sits (board-space x, z). */
  get anchors(): ReadonlyMap<number, Pt> { return this.plan?.anchors ?? new Map(); }
  /** Squares with a mark of any kind (move, capture, special, plain ring). */
  get markedSquares(): ReadonlySet<number> { return new Set(this.plan?.anchors.keys() ?? []); }
  /** The drawn radius of each move dot (board units), by square. */
  get dotRadius(): ReadonlyMap<number, number> { return new Map((this.plan?.dots ?? []).map(d => [d.square, d.r])); }
  /** The target-pin meshes now on cards; each has userData.square. */
  get pins(): readonly THREE.Object3D[] { return this.pinMeshes; }
  get currentPlan(): MarkPlan | undefined { return this.plan; }

  /** Draw calls the marks cost now (visible meshes; an instanced mesh with instances is one). */
  drawCalls(): number {
    let n = 0;
    const count = (o: THREE.Object3D) => {
      if (!o.visible) return;
      if ((o as THREE.InstancedMesh).isInstancedMesh) { if ((o as THREE.InstancedMesh).count > 0) n++; }
      else if ((o as THREE.Mesh).isMesh) n++;
      o.children.forEach(count);
    };
    count(this.root); this.pinMeshes.forEach(count);
    return n;
  }

  /**
   * How much of a square's ground a figure in front of it hides: ground at local z (toward the camera, from the
   * square's centre) above the result is behind that figure. Computed from the card's real top and the camera, so it
   * holds for every pitch, lean and flip.
   */
  band(square: number): number {
    const { camera, boardGroup, flipped } = this.host;
    const p = squareToWorld(square, flipped), dir = camera.getWorldDirection(new THREE.Vector3()), fs = dir.z < 0 ? 1 : -1;
    const front = worldToSquare(p.x, p.z + fs * TILE_SIZE, flipped);
    const piece = front == null ? undefined : this.host.getPiece(front);
    if (!piece) return Infinity;
    boardGroup.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(piece.cardMesh);
    if (box.isEmpty()) return Infinity;
    const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, fs > 0 ? box.min.z : box.max.z);
    const cam = camera.getWorldPosition(new THREE.Vector3()), ground = boardGroup.localToWorld(new THREE.Vector3(p.x, BOARD_Y, p.z));
    if (top.y >= cam.y) return -Infinity;
    const t = (cam.y - ground.y) / (cam.y - top.y), zHit = cam.z + (top.z - cam.z) * t;
    return (zHit - ground.z) * fs;
  }

  private own<T extends THREE.Material>(m: T): T { this.mats.push(m); return m; }

  private applySheet(m: PlainMarks, plan: MarkPlan): void {
    const drawn = !!this.host.pixels, key = plan.sheetKey + drawn;
    if (key === this.sheetKey) return;
    this.sheetKey = key;
    const { sheetPx } = sheetDims(this.host.isPhone);
    if (!this.sheet) {
      this.sheetCanvas = this.createCanvas(sheetPx, sheetPx);
      const tex = this.sheetTex = new THREE.CanvasTexture(this.sheetCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.anisotropy = this.host.isPhone ? 4 : 8;
      this.texs.push(tex);
      const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      const geo = new THREE.PlaneGeometry(SPAN, SPAN); this.geos.push(geo);
      this.sheet = new THREE.Mesh(geo, mat); this.sheet.name = 'ink-sheet';
      this.sheet.rotation.x = -Math.PI / 2; this.sheet.position.y = BOARD_Y + 0.004; this.sheet.renderOrder = 1; this.sheet.receiveShadow = true;
      this.root.add(this.sheet);
    } else if (this.sheetCanvas && (this.sheetCanvas.width !== sheetPx || this.sheetCanvas.height !== sheetPx)) {
      this.sheetCanvas.width = sheetPx;
      this.sheetCanvas.height = sheetPx;
    }
    const g = this.sheetCanvas!.getContext('2d');
    if (g) drawInkSheet(g, m, this.host.flipped, this.host.isPhone, undefined, drawn);
    const tex = this.sheetTex!, image = g && drawn && plan.sheetInk ? this.inBlocks(g.canvas, this.host.pixels!.pitch) : this.sheetCanvas!;
    if (tex.image !== image) { tex.dispose(); tex.image = image; } // another size: the card needs a new texture
    tex.minFilter = tex.magFilter = drawn ? THREE.NearestFilter : THREE.LinearFilter;
    tex.anisotropy = drawn ? 1 : this.host.isPhone ? 4 : 8;
    tex.needsUpdate = true;
    this.sheet.visible = plan.sheetInk;
  }

  /** The signs over the squares of a board without painted stones, in blocks as large as a pixel of the figures. A painted board draws them in its stone and leaves this sheet out (PixelCourt.ts). */
  private applySigns(): void {
    signsHere(this.signs);
    const signs: Signs = { ...inTime(this.shown), walls: this.walls, chosen: handNow(), cues: cuesNow(), ...!this.host.pixels && !figuresNow() && { refused: refusedNow() } }, on = this.signs && anySign(signs), { pixels, flipped } = this.host, pitch = pixels?.pitch ?? 0;
    const cell = pixels ? pitch / Math.max(1, Math.round(pitch / 44)) : 56, key = on ? JSON.stringify([signs, flipped, Math.round(cell * 10)]) : '';
    if (key === this.signKey) return;
    this.signKey = key;
    if (!on) { if (this.signSheet) this.signSheet.visible = false; return; }
    if (!this.signSheet) {
      const mat = this.own(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -2.5 })), geo = new THREE.PlaneGeometry(SPAN, SPAN); this.geos.push(geo);
      this.signSheet = new THREE.Mesh(geo, mat); this.signSheet.name = 'sign-sheet'; this.signSheet.rotation.x = -Math.PI / 2; this.signSheet.position.y = BOARD_Y + .006; this.signSheet.renderOrder = 1.5; this.signSheet.raycast = () => {};
      this.root.add(this.signSheet);
    }
    const n = Math.round(SPAN / TILE_SIZE * cell), size = n / (SPAN / TILE_SIZE), { material } = this.signSheet, old = material.map as THREE.DataTexture | null, data = new Uint8Array(n * n * 4);
    const place = (square: number) => { const { x, z } = squareToWorld(square, flipped), a = ((x + SPAN / 2) / TILE_SIZE - .5) * size, b = ((z + SPAN / 2) / TILE_SIZE - .5) * size; return { points: [[a, b], [a + size, b], [a + size, b + size], [a, b + size]] as [number, number][], foot: [a + size / 2, b + size * .75] as [number, number] }; };
    drawSigns({ width: n, height: n, data }, signs, place);
    const map = new THREE.DataTexture(data, n, n); map.colorSpace = THREE.SRGBColorSpace; map.flipY = true; map.minFilter = map.magFilter = THREE.NearestFilter; map.needsUpdate = true;
    material.map = map; if (!old) material.needsUpdate = true; old?.dispose();
    this.signSheet.visible = true;
  }

  /** The same ink in blocks as large as a pixel of the figures (a 44th of a square), one dot of the texture for each block:
   * each is a whole ink or a wash, with no mixed colour between two. In the fine blocks of the board a line of check has no
   * steps to see. */
  private inBlocks(ink: HTMLCanvasElement, pitch: number): HTMLCanvasElement {
    const n = Math.round(SPAN / TILE_SIZE * pitch / Math.max(1, Math.round(pitch / 44)));
    if (this.blocks?.width !== n) this.blocks = this.createCanvas(n, n);
    const s = this.blocks.getContext('2d', { willReadFrequently: true });
    if (!s) return ink;
    s.clearRect(0, 0, n, n); s.imageSmoothingEnabled = false; s.drawImage(ink, 0, 0, n, n);
    const image = s.getImageData(0, 0, n, n), { data } = image;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3], far = (to: number[]) => Math.hypot(to[0] - data[i], to[1] - data[i + 1], to[2] - data[i + 2]);
      if (a < 40) data[i + 3] = 0;
      else if (a > 110 && !(a < 205 && AMBERS.some(wash => far(wash) < 12))) data.set(INKS.reduce((near, to) => far(to) < far(near) ? to : near), i);
    }
    s.putImageData(image, 0, 0);
    return this.blocks;
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, name: string): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(geo, mat, cap); im.name = name; im.count = 0; im.frustumCulled = false;
    this.root.add(im); return im;
  }

  private applyCards(plan: MarkPlan): void {
    const host = this.host, o = new THREE.Object3D();
    // selected: a bolder tile lift and a hand-inked gold ring on the lifted tile
    if (this.lifted !== plan.actor) {
      if (this.lifted != null && plan.actor == null) host.setTileLift(this.lifted, 0);
      if (plan.actor != null && !this.signs) host.setTileLift(plan.actor, TUNE.lift); // the pixel board draws its own raised stone
      this.lifted = plan.actor;
    }
    if (plan.actor != null && !this.signs) {
      this.gold ??= this.goldRing();
      const p = squareToWorld(plan.actor, host.flipped);
      this.gold.position.set(p.x, 0, p.z); this.gold.visible = true;
      this.syncLift();
      this.followLift();
    } else {
      if (this.gold) this.gold.visible = false;
      this.offLift?.(); this.offLift = null;
    }

    // move dots
    this.dots ??= this.instanced(this.dotGeometry(), this.dotMaterial(), 64, 'dots');
    this.dots.count = plan.dots.length;
    plan.dots.forEach((d, i) => { o.position.set(d.x, BOARD_Y, d.z); o.rotation.set(0, 0, 0); o.scale.set(d.r, 1, d.r); o.updateMatrix(); this.dots!.setMatrixAt(i, o.matrix); });
    this.dots.instanceMatrix.needsUpdate = true;

    // capture rings (ring width boosts on phone; radius by instance scale)
    const phone = host.isPhone ? 1 : 0;
    if (this.caps && this.capsPhone !== phone) { this.root.remove(this.caps); this.caps.geometry.dispose(); this.caps.dispose(); this.caps = undefined; }
    if (!this.caps) { this.caps = this.instanced(captureRingGeometry(phone ? TUNE.phoneRing : 1), this.vcMat, 64, 'capture-rings'); this.capsPhone = phone; }
    this.caps.count = plan.rings.length;
    plan.rings.forEach((r, i) => { o.position.set(r.x, BOARD_Y, r.z); o.rotation.set(0, 0, 0); o.scale.set(r.r, 1, r.r); o.updateMatrix(); this.caps!.setMatrixAt(i, o.matrix); });
    this.caps.instanceMatrix.needsUpdate = true;

    // wax beads at each checker's foot
    if (!this.beads) {
      const g = new THREE.CylinderGeometry(0.24 * K, 0.24 * K, 0.07 * K, 18); g.translate(0, 0.035 * K, 0); this.geos.push(g);
      this.beads = this.instanced(g, this.own(new THREE.MeshStandardMaterial({ color: WAX, roughness: 0.5 })), 16, 'beads');
    }
    this.beads.count = Math.min(16, plan.beads.length);
    plan.beads.slice(0, 16).forEach(([x, z], i) => { o.position.set(x, BOARD_Y + 0.004, z); o.scale.set(1, 1, 1); o.updateMatrix(); this.beads!.setMatrixAt(i, o.matrix); });
    this.beads.instanceMatrix.needsUpdate = true;

    // check: embossed corner brackets
    if (plan.check != null) {
      const p = squareToWorld(plan.check, host.flipped); this.brackets.position.set(p.x, BOARD_Y, p.z); this.brackets.visible = true;
    } else this.brackets.visible = false;

    // per-mark cards: lob ribbons, step chits, target pins (few; rebuilt only when they change)
    const cardKey = JSON.stringify([plan.lobs, plan.chits, plan.pins, host.isPhone]);
    if (cardKey !== this.cardKey) this.rebuildTransient(plan, cardKey);
    // focused enemy targets tremble a hair
    const next = plan.trembles.map(sq => host.getPiece(sq)).filter((p): p is PaperPieceHandle => !!p);
    for (const p of this.trembling) if (!next.includes(p)) p.triggerTremble(false);
    for (const p of next) if (!this.trembling.includes(p)) p.triggerTremble(true);
    this.trembling = next;
  }

  private rebuildTransient(plan: MarkPlan, cardKey: string): void {
    const host = this.host;
    this.cardKey = cardKey;
    this.clearTransient();
    for (const lob of plan.lobs) this.addTransient(this.ribbon(lob.from, lob.to, lob.color));
    for (const c of plan.chits) this.addTransient(this.chit(c.number, c.size, c.x, c.z));
    const pinGeo = plan.pins.length ? this.track(pinGeometry(host.isPhone ? TUNE.phoneRing : 1)) : null;
    for (const sq of plan.pins) {
      const piece = host.getPiece(sq); if (!piece || !pinGeo) continue;
      const pin = new THREE.Mesh(pinGeo, this.vcMat); pin.name = 'target-pin'; pin.userData.square = sq;
      pin.position.set(0, piece.height - 0.15 * K, 0.08 * K);
      piece.hingeGroup.add(pin); this.pinMeshes.push(pin);
    }
  }

  /**
   * Put the gold ring on the lifted tile's live top (TUNE.ringGap above it). True while the lift still moves. With no
   * live lift on the host, the ring sits at the settled TUNE.lift.
   */
  syncLift(): boolean {
    const sq = this.plan?.actor;
    if (sq == null || !this.gold) return false;
    const lift = this.host.getTileLift ? this.host.getTileLift(sq) : TUNE.lift, prev = this.gold.position.y;
    this.gold.position.y = BOARD_Y + lift + TUNE.ringGap;
    return Math.abs(this.gold.position.y - prev) > 1e-6;
  }
  /** Track the tile's lift spring every loop frame until it settles; no tick (and no frames) at rest. */
  private followLift(): void {
    const reg = (this.host as PaperSceneHost & TickHost).registerTick;
    if (this.offLift || !reg || !this.host.getTileLift) return;
    let still = 0;
    const off = reg.call(this.host, () => {
      // the ring moved this frame: the board draws it with the tile. Two still frames in a row: the spring is down
      if (this.syncLift()) { still = 0; return true; }
      if (++still < 2) return true;
      off(); if (this.offLift === off) this.offLift = null;
      return false;
    });
    this.offLift = off;
  }

  private track(g: THREE.BufferGeometry) { this.transientGeos.push(g); return g; }
  private addTransient(o: THREE.Object3D) { this.root.add(o); this.transient.push(o); }
  private clearTransient(): void {
    for (const o of this.transient) { this.root.remove(o); (o.userData.dispose as (() => void) | undefined)?.(); }
    for (const p of this.pinMeshes) p.parent?.remove(p);
    for (const g of this.transientGeos) g.dispose();
    this.transient = []; this.transientGeos = []; this.pinMeshes = [];
  }

  private dotGeometry(): THREE.BufferGeometry {
    // a die-cut disc: the top face takes the printed map, the cut side takes the rim pixel of the same map
    const top = new THREE.CircleGeometry(1, 32); top.rotateX(-Math.PI / 2); top.translate(0, 0.033 * K + 0.06 * K, 0);
    const side = new THREE.CylinderGeometry(1, 1, 0.06 * K, 32, 1, true); side.translate(0, 0.033 * K + 0.03 * K, 0);
    const uv = side.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.004);
    const g = mergeGeometries([top.toNonIndexed(), side.toNonIndexed()], false)!;
    top.dispose(); side.dispose(); this.geos.push(g); return g;
  }
  private dotMaterial(): THREE.Material {
    const c = this.createCanvas(128, 128), g = c.getContext('2d');
    if (g) {
      g.fillStyle = EDGE; g.fillRect(0, 0, 128, 128);
      g.fillStyle = CREAM; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(78,56,21,0.82)'; g.lineWidth = 0.17 * 64; g.beginPath(); g.arc(64, 64, 0.86 * 64, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(214,170,90,0.55)'; g.lineWidth = 0.08 * 64; g.beginPath(); g.arc(64, 64, 0.62 * 64, 0, Math.PI * 2); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.texs.push(t);
    return this.own(new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, metalness: 0 }));
  }
  private goldRing(): THREE.Mesh {
    const c = this.createCanvas(512, 512), g = c.getContext('2d'), u = 512 / 4, rr = rng(31), w = this.host.isPhone ? TUNE.phoneInk : 1;
    if (g) {
      const ring = circlePts(256, 256 + 0.35 * u, 1.55 * u, 36);
      inkPath(g, ring, 0.2 * u * w, rr, UMBER, { bleed: false });
      inkPath(g, ring, 0.12 * u * w, rr, GOLD);
      inkPath(g, circlePts(256, 256 + 0.35 * u, 1.38 * u, 36), 0.035 * u, rr, '#fff1c8', { bleed: false, alpha: 0.7 });
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.texs.push(t);
    const m = this.own(new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    const geo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE); geo.rotateX(-Math.PI / 2); this.geos.push(geo);
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'selected-ring'; mesh.renderOrder = 2; this.root.add(mesh);
    return mesh;
  }
  private hoverRing(): THREE.Mesh {
    const c = this.createCanvas(256, 256), g = c.getContext('2d'), u = 256 / 4, rr = rng(43);
    if (g) {
      const ring = circlePts(128, 128 + 0.35 * u, 1.52 * u, 36);
      inkPath(g, ring, 0.16 * u, rr, 'rgba(78,56,21,0.58)', { bleed: false });
      inkPath(g, ring, 0.095 * u, rr, '#efe0b8', { bleed: false, alpha: 0.94 });
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.texs.push(t);
    const m = this.own(new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    const geo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE); geo.rotateX(-Math.PI / 2); this.geos.push(geo);
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'hover-ring'; mesh.renderOrder = 2; mesh.raycast = () => {}; this.root.add(mesh);
    return mesh;
  }
  /** A glued step chit: a card with the number in italic serif, tilted back toward the camera, on a glue tab. */
  private chit(n: number, s: number, x: number, z: number): THREE.Group {
    const grp = new THREE.Group(); grp.name = 'step-chit'; grp.position.set(x, BOARD_Y + 0.02, z);
    const c = this.createCanvas(128, 128), g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#efe0c2'; g.fillRect(0, 0, 128, 128);
      g.globalAlpha = 0.6; g.strokeStyle = INK; g.lineWidth = 6; g.strokeRect(13, 13, 102, 102);
      g.globalAlpha = 0.9; g.fillStyle = INK; g.font = 'italic 700 100px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 70);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
    const card = new THREE.Mesh(this.track(new THREE.BoxGeometry(s, s, 0.05 * K).translate(0, s / 2, 0)), mat);
    // lean back so the card faces the camera
    const pitch = Math.asin(Math.min(1, Math.max(-1, -this.host.camera.getWorldDirection(new THREE.Vector3()).y)));
    card.rotation.x = -(Math.PI / 2 - pitch);
    const tabMat = new THREE.MeshStandardMaterial({ color: CORE, roughness: 0.95 });
    const tab = new THREE.Mesh(this.track(new THREE.CircleGeometry(s * 0.55, 16).rotateX(-Math.PI / 2)), tabMat);
    tab.position.set(0, -0.015, -0.25 * K);
    grp.add(card, tab);
    grp.userData.dispose = () => { t.dispose(); mat.dispose(); tabMat.dispose(); };
    return grp;
  }
  /** A folded accordion ribbon along a lob: facets alternate so the folds catch the light; a die-cut arrowhead lands. */
  private ribbon(a: Pt, b: Pt, color: string): THREE.Group {
    const N = 34, w = TUNE.ribbonW * (this.host.isPhone ? TUNE.phoneRing : 1), H = TUNE.ribbonH, pos: number[] = [], uv: number[] = [];
    const P = (t: number) => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, BOARD_Y + 0.12 * K + 4 * H * t * (1 - t), a[1] + (b[1] - a[1]) * t);
    const dir = new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]).normalize(), side0 = new THREE.Vector3(-dir.z, 0, dir.x);
    const edge: [THREE.Vector3, THREE.Vector3, number][] = [];
    for (let i = 0; i <= N; i++) {
      const t = 0.04 + (0.9 * i) / N, c = P(t), tan = P(Math.min(1, t + 0.01)).sub(P(Math.max(0, t - 0.01))).normalize();
      const s = side0.clone().applyAxisAngle(tan, (i % 2 ? 1 : -1) * 0.38).multiplyScalar(w / 2);
      edge.push([c.clone().add(s), c.clone().sub(s), t]);
    }
    for (let i = 0; i < N; i++) {
      const [l0, r0, t0] = edge[i], [l1, r1, t1] = edge[i + 1];
      for (const [p, u, v] of [[l0, t0, 0], [r0, t0, 1], [l1, t1, 0], [r0, t0, 1], [r1, t1, 1], [l1, t1, 0]] as const) { pos.push(p.x, p.y, p.z); uv.push(u, v); }
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const cv = this.createCanvas(16, 64), g = cv.getContext('2d');
    if (g) { g.fillStyle = color; g.fillRect(0, 0, 16, 64); g.fillStyle = 'rgba(58,41,28,0.85)'; g.fillRect(0, 0, 16, 6); g.fillRect(0, 58, 16, 6); g.fillStyle = CREAM; g.fillRect(0, 27, 16, 10); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.9 });
    const strip = new THREE.Mesh(geo, mat); strip.castShadow = true;
    const grp = new THREE.Group(); grp.name = 'lob-ribbon'; grp.add(strip);
    const end = P(0.94), prev = P(0.9), ang = Math.atan2(-(end.z - prev.z), end.x - prev.x), L = 1.1 * K;
    const headMat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const head = new THREE.Mesh(this.track(flatShape([[-0.55 * L, -0.42 * L], [0, 0], [-0.55 * L, 0.42 * L], [-0.32 * L, 0]], 0.05 * K, color, 0)), headMat);
    head.rotation.y = ang; head.position.set(b[0] - dir.x * 0.25 * K, BOARD_Y + 0.02, b[1] - dir.z * 0.25 * K);
    grp.add(head);
    grp.userData.dispose = () => { t.dispose(); mat.dispose(); headMat.dispose(); };
    return grp;
  }

  /** Release every GPU resource and restore the lifted tile and trembling pieces. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offCues(); this.signSheet?.material.map?.dispose(); if (this.signs) { layInStone(undefined); signsHere(false); }
    this.clearTransient();
    this.offLift?.(); this.offLift = null;
    if (this.lifted != null) this.host.setTileLift(this.lifted, 0);
    for (const p of this.trembling) p.triggerTremble(false);
    this.trembling = []; this.lifted = null; this.hovered = null;
    this.caps?.geometry.dispose(); this.caps?.dispose(); this.dots?.dispose(); this.beads?.dispose();
    this.brackets.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    this.root.parent?.remove(this.root);
    this.root.clear();
    this.host.requestRender();
  }
}
