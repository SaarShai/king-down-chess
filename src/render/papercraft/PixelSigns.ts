// The signs that stay on the board for as long as they hold: Frozen, Ice Wall, Firewall, Holy Light and Mercy, and what a power or a card asks of a square.
// The drawings are the stills that the owner called Right (26 December), packed by tools/pack-signs.py. The sheet comes only when a match can need it; until then the older drawings stand in.
import * as THREE from 'three';
import { edge } from '../lands/light';
import { cuesNow, refusedNow, stoneShift } from '../lands/stone';
import { cells, type Cell } from './PixelGrid';
import { archOn, fireAsked, turnAt } from './PixelFire';
import type { CoverKind } from './PixelScenes';
import type { Body, PixelLayers, PixelPowers, Spot } from './PixelPowers';
import fire from './fire-cells.json';
import table from './sign-cells.json';

export const signCells = { ...table, ...fire } as unknown as Record<string, Cell>;
/** The look with the sword has the fire of Firewall below the same signs (PixelFire.ts). */
const sheet = () => `/ui/signs/${fireAsked() ? 'board-fire' : 'board'}.webp`;
export const signArt: { texture: THREE.Texture; ready: boolean; asked: boolean } = { texture: new THREE.Texture(), ready: false, asked: false };
const waiting = new Set<() => void>();
/** Ask for the sheet once. A failed load asks again at the next need. */
export function wantSigns(then: () => void): void {
  if (signArt.ready || typeof Image === 'undefined') return;
  waiting.add(then);
  if (signArt.asked) return;
  signArt.asked = true;
  const image = new Image(), { texture } = signArt;
  image.onload = () => {
    texture.image = image;
    texture.flipY = texture.generateMipmaps = texture.premultiplyAlpha = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = signArt.ready = true;
    for (const tell of waiting) tell();
    waiting.clear();
  };
  image.onerror = () => { signArt.asked = false; };
  image.src = sheet();
}

/** How long the ice climbs, and how long a sign takes to come. */
const CLIMB = 170, COME = 160;
const name = (body: Body) => /^(\w+?)-(white|black)/.exec(body.frame);
/** The floor below a figure, moved with its stone. */
export const stoneOf = (p: PixelPowers, body: Body): Spot => { const low = p.under(body), own = stoneShift(body.square, p.stage.scene.flipped) ?? [0, 0]; return { ...low, x: low.x + own[0] * p.stage.zoom, y: low.y - own[1] * p.stage.zoom }; };
/** What the thing round one figure looks like now. It returns false for what the older drawing still has to do. `shut`: a dome or a fire already keeps everybody away. */
export function signOn(p: PixelPowers, layers: PixelLayers, kind: CoverKind, body: Body, ms: number, free: number, pawn: boolean, shut: boolean): boolean {
  const at = p.foot(body), floor = stoneOf(p, body), left = body.foot.w < 0;
  if (!body.foot.z) return true;
  const gone = free < 0 ? 0 : Math.min(8, Math.floor(free / 300 * 8)), come = Math.max(gone, free < 0 ? 8 - Math.floor(ms / COME * 8) : 0);
  if (kind === 'light' || kind === 'holy') {
    if (shut) return true;
    if (kind === 'holy') {
      layers.floor(floor).stamp('holy-light-floor', 0, 0, false, come);
      layers.near(at, -1).stamp('holy-light-back', 0, 0, false, come);
      layers.near(at, 1).stamp('holy-light-front', 0, 0, false, come);
      return ms > 320 || free >= 0; // its light still falls from the sky first
    }
    const own = name(body)?.[2];
    layers.near(at, -1).stamp('mercy-back', 0, 0, false, come);
    layers.near(at, 1).stamp(pawn ? 'mercy-front' : 'mercy-guard-front', 0, 0, false, come);
    if (pawn) layers.near(at, 3).stamp(`mercy-pawn-${own === 'white' ? 'black' : 'white'}`, 0, 0, false, come);
    return true;
  }
  if (kind === 'firewall') {
    const rows = fireAsked() && free < 0 ? archOn(layers, at, floor, left, ms) : undefined;
    if (rows === undefined && free < 0 && ms < 150) return false;
    layers.floor(floor).stamp(edge.land === 'flame' ? 'firewall-floor-flame' : 'firewall-floor', 0, 0, false, gone, undefined, 0, rows);
    // Five drawings. Neighbours never take the same one, and three of them in turn make it burn.
    const { square } = body, slow = fireAsked() ? turnAt(p, square) : p.stage.scene.reducedMotion ? 0 : p.stage.beat >> 1;
    layers.near(at, 1).stamp(`firewall-${((square & 7) * 3 + (square >> 3) + 1 + slow) % 5}`, 0, 0, false, gone, undefined, 0, rows);
    return true;
  }
  if (kind === 'ward') {
    const [, , w, h] = cells[body.frame] ?? [0, 0, 64, 64], size = h <= 53 && w <= 62 ? 'short' : 'tall', rows = free < 0 && ms < CLIMB ? Math.ceil(90 * ms / CLIMB) : undefined;
    layers.floor(floor).stamp(`ice-wall-${size}-floor`, 0, 0, false, come);
    layers.near(at, -1).stamp(`ice-wall-${size}-behind`, 0, 0, false, gone, undefined, 0, rows);
    layers.near(at, 1).stamp(`ice-wall-${size}-front`, 0, 0, false, gone, undefined, 0, rows);
    return true;
  }
  const who = name(body), key = who && `frozen/${who[1]}-${who[2]}`;
  // A king cannot freeze, and a figure that falls is no block of ice.
  if (!key || !signCells[key] || body.taken) return false;
  if (free < 0) body.stepping = 0;
  const whole = free < 0 && ms >= CLIMB;
  if (whole) p.mask(body);
  layers.near(at, .5).stamp(key, 0, 0, left, gone, undefined, 0, whole || free >= 0 ? undefined : Math.ceil(signCells[key][3] * ms / CLIMB));
  return true;
}

/** What the player can do on a square, where the stone alone does not say it, and the answer to a press that cannot be. */
export const asksNow = () => cuesNow().some(c => c.kind === 'wall' || c.kind === 'choose') || refusedNow() !== undefined;
export function drawAsks(p: PixelPowers, layers: PixelLayers): void {
  for (const { kind, square } of cuesNow()) {
    const body = p.at(square), at = body ? p.foot(body) : p.square(square);
    if (kind === 'wall') { layers.near(at, -1).stamp('ice-wall-target-back'); layers.near(at, 1).stamp('ice-wall-target-front'); }
    if (kind === 'choose') layers.near(at, 4).stamp('press-piece');
  }
  const no = refusedNow();
  if (no !== undefined) { const body = p.at(no); layers.air(body ? p.foot(body) : p.square(no)).stamp('refused', 0, body ? 0 : 8); }
}
