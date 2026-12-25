import * as THREE from 'three';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { pixelSheet, type Sheet } from '../pixel/PixelBoardSheet';
import { AnimatedPaperPiece, FOOT_OFFSET_Z, maskGap, type AnimatedPaperPieceOptions, type PickMask, type SpriteTextureCache } from './AnimatedPaperPiece';
import type { PaperBoardScene } from './PaperBoardScene';
import type { PaperMarks } from './PaperMarks';
import type { Sole } from './FootLight';
import { TILE_SIZE, type PaperPieceHandle } from './types';
import type { DrawnStrike, PixelPart, PixelPose, PixelSprite, PixelStage } from './PixelStage';
import { PIECE_CHOREOGRAPHY } from './PaperCombat';
import { closeOn } from './PixelClose';
import { blockOf, PixelCourt } from './PixelCourt';
import { PixelInk } from './PixelInk';
import { PixelPowers } from './PixelPowers';
import { PixelDust, PixelStrike, type Fighter } from './PixelStrike';
import { atlasPoint } from './PixelPoints';
import { atlasSprite } from './PixelSprite';
import { attackPose, attacks, breath, breathMs, cells, facing, fitRanks, pitch, soles, stance, swingFrame } from './PixelGrid';
import { ACT_MS, FALLEN_MS, HELD, KNEEL_MS, crownPose, type CrownAct, type CrownPose } from './PixelKneel';

const sheet = 'pixel:figures';
/** The attacks of the pieces themselves. A power or a card has its own picture. */
const own = new Set([...Object.values(PIECE_CHOREOGRAPHY).map(c => c.strikeVfx as string), 'beast-maul-2', 'beast-maul-3']);
/** A captured figure flashes white, then breaks into its pixels. */
const FLASH_MS = 90, BREAK_MS = 300;
type Still = RuntimeBank & { planted?: Sole[] };

/** Load the approved sheet only when the player chooses Pixel. A late or lost one never holds the board: see PixelBoardSheet.ts.
 *  `size` is the texture that the sheet needs: a smaller one would show parts of other figures (PapercraftView.ts). */
export async function loadFigures() {
  const { sheet: art, late } = await pixelSheet();
  return Object.assign((scene: PaperBoardScene, cache: SpriteTextureCache, active: () => boolean) => new PixelFigures(scene, cache, art, active, late),
    { size: Math.max(art.width, art.height) });
}

// The face is a camera-facing rectangle on integral device-pixel boundaries.
// Texel addresses are measured from the planted pivot, never from a moving UV.
// The shadow is a second view of the same atlas cell, in the evening sun's space.
const faceVertex = /* glsl */ `
uniform vec4 rect;
uniform float depth;
void main() { gl_Position = vec4(rect.xy + uv * rect.zw, depth, 1.); }`;
const faceFragment = /* glsl */ `
uniform sampler2D sheet;
uniform vec4 cell, pin, pivot;
uniform float uReady, uFlash, uTintAmount, opacity, white, gone;
uniform vec3 uFlashColor, uTint;
const float grid[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
float sky(vec2 t) {
  if (t.x < 0. || t.x >= cell.z || t.y < 0.) return 1.;
  return 1.-texelFetch(sheet,ivec2(cell.xy + t),0).a;
}
void main() {
  vec2 q = (gl_FragCoord.xy - pin.xy) / pin.z;
  if (pivot.z != 0.) q = vec2(-pivot.z*q.y, pivot.z*q.x + pivot.w);
  // Break exact half-pixel ties in one direction on every GPU.
  vec2 t = floor(vec2(q.x * pin.w, -q.y) + pivot.xy + .0001);
  if (any(lessThan(t,vec2(0.))) || any(greaterThanEqual(t,cell.zw))) discard;
  vec4 texel = texelFetch(sheet, ivec2(cell.xy + t), 0);
  if (texel.a < .5) discard;
  if (gone > 0. && grid[(int(t.y)%4)*4+int(t.x)%4] < gone*2.) discard;
  float sun = (t.x/cell.z - .5)*pin.w + .5 - t.y/cell.w*.43;
  vec3 lit = texel.rgb * mix(vec3(.934,.958,1.),vec3(1.07,1.016,.957),clamp(sun+.19,0.,1.));
  // Only the existing upper-right edge catches sunlight. Keep the dark outer ink.
  vec2 toSun = vec2(pin.w,-1.);
  float glint = sky(t + toSun*2.) * (1. - sky(t + toSun)) * smoothstep(-.22,.74,sun);
  lit += vec3(.245,.139,.035)*glint;
  lit = mix(lit, uTint, uTintAmount);
  lit = mix(lit, uFlashColor, clamp(uFlash*.62,0.,.72));
  lit *= 1. + .1*uReady;
  // The dark outline stays, so a struck figure keeps its shape.
  if (white > .5 && dot(texel.rgb,vec3(.3,.59,.11)) > .17) lit = vec3(1.,.98,.925);
  gl_FragColor = vec4(lit, opacity);
}`;

class PixelFigures implements PixelStage {
  private readonly props = new Set<PixelSprite>();
  readonly texture: THREE.Texture;
  readonly masks = new Map<string, PickMask>();
  private readonly banks = new Map<string, Still>();
  readonly figures = new Set<Figure>();
  readonly transform = new THREE.Matrix4();
  readonly view = new THREE.Matrix4();
  readonly scratch = new THREE.Vector3();
  private width = 0;
  private height = 0;
  private rendered = -1;
  private offsets: number[] = [];
  private timer: number;
  private gone = false;
  beat = 0;
  zoom = 1;
  /** The side the last blow came from; undefined for a shot. */
  blow?: number;
  private readonly ink: PixelInk;
  readonly powers: PixelPowers;
  private readonly stone: PixelCourt;
  private readonly strikes = new Set<PixelStrike>();
  private readonly dusts = new Set<PixelDust>();

  constructor(readonly scene: PaperBoardScene, private readonly cache: SpriteTextureCache, art: Sheet, active: () => boolean, late?: Promise<Sheet>) {
    const entry = cache.get(sheet) ?? cache.add(sheet, art, { deferUpload: true });
    const tex = this.texture = entry.texture;
    tex.flipY = tex.generateMipmaps = tex.premultiplyAlpha = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.anisotropy = 1;
    if (tex.image !== art && !late) this.draw(art); // an earlier board left its stand-in here
    else scene.renderer.initTexture(tex);
    void late?.then(image => { if (!this.gone) this.draw(image); });
    // Symbols can replace every card at once. Keep the sheet resident until
    // this table actually switches back to Paper or closes.
    cache.pin(sheet);
    this.ink = new PixelInk(tex, scene.canvas);
    scene.scene.add(this.ink.mesh);
    this.powers = new PixelPowers(this);
    this.stone = new PixelCourt(scene, () => { this.project(); return this.zoom; });
    this.timer = window.setInterval(() => {
      if (!active() || scene.paused || !this.figures.size) return;
      this.beat = (this.beat + 1) % 4;
      this.stone.breathe();
    }, breathMs);
  }

  /** Change the sheet in place. Both have one layout, so each figure keeps its frame, also in the middle of a move. */
  private draw(art: Sheet) {
    this.texture.image = art;
    this.texture.needsUpdate = true;
    this.scene.renderer.initTexture(this.texture);
    this.masks.clear();
    for (const figure of this.figures) figure.requestRender();
    this.scene.requestRender();
  }

  still(character: string, army: string): Still {
    const key = `${character}-${army}-0`, existing = this.banks.get(key);
    if (existing) return existing;
    const [,,w,h,pivot] = cells[key];
    const bank: Still = {
      id: 'pixel-' + character, character, army, kind: 'still', facing: 'SE', from: 'SE', to: 'SE',
      durationMs: 1, frames: [{ url: sheet, timeMs: 0 }], pivot: [pivot,h], canvasSize: [w,h],
      registrationHeightPx: h, bodyHeightPx: h, boardScale: 1,
    };
    this.banks.set(key, bank);
    return bank;
  }

  make(o: AnimatedPaperPieceOptions) {
    const figure = new Figure(o, this);
    this.figures.add(figure);
    return figure;
  }

  /** The idle Pixel faces never use the tile depth shaders, the ink sheet or the drawn effects.
   * Prepare all of them while the board is opening, before a tap lifts a tile. */
  prepare(marks: PaperMarks) {
    const { renderer, camera, scene } = this.scene;
    renderer.compile(marks.root, camera, scene);
    renderer.compile(this.ink.mesh, camera, scene); // every power, card and spark: else the first capture waits for this shader
    const ink = marks.root.getObjectByName('ink-sheet') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
    if (ink?.material.map) renderer.initTexture(ink.material.map);
    this.figures.values().next().value?.requestRender();
  }

  swing(p: AnimatedPaperPiece, target: AnimatedPaperPiece, lead: number, follow: number, stationary: boolean, push: boolean) {
    if (!(p instanceof Figure)) return;
    const to = target.root.position.clone(), from = p.root.position;
    const pose = attackPose(p.currentBank!.character, from.x / TILE_SIZE, to.x / TILE_SIZE, to.z - from.z, stationary, push);
    if (!pose) return;
    p.swing = { ...pose, to, stationary: stationary && !push, lead, follow, landed: false, time: 0 };
    p.requestRender();
  }
  stride(p: AnimatedPaperPiece, dx: number, steps: number, progress: number) {
    if (!(p instanceof Figure)) return;
    p.direction = progress < 1 ? Math.sign(dx) * facing(p.currentBank!.character) || 1 : 1;
    p.stepping = progress < 1 ? Number(Math.abs(Math.sin(Math.PI * steps * progress)) < .3) : undefined;
  }
  /** A mated king's own drawn fall, on the board's clock. Undefined: he has none yet, and lies down as before. */
  topple(p: AnimatedPaperPiece, pace: number, landed: () => void): Promise<void> | undefined {
    if (!(p instanceof Figure) || !p.kneels) return;
    let down = false;
    const own = this.cancels;
    return p.driveFall(FALLEN_MS * pace, () => 0, () => 0, u => {
      if (own !== this.cancels) return;   // a new position keeps this figure: he stands there
      p.act = { kind: 'fall', ms: u * FALLEN_MS, rate: 0 };
      if (down || p.act.ms < KNEEL_MS) return;
      down = true;
      landed();
    });
  }
  /** The board's close-up of a mated king. It comes with these figures, so a Paper board does not load it. */
  readonly closeOn = closeOn;
  fallen(p: AnimatedPaperPiece, kind: 'fall' | 'yield' = 'fall') {
    if (!(p instanceof Figure)) return;
    if (p.kneels) p.act = { kind, ms: ACT_MS[kind], rate: 0 };
    else p.down = true;
    p.requestRender();
  }
  /** Play one act with the crown on the board's clock. `wait` holds its first picture for that long. */
  perform(p: AnimatedPaperPiece, kind: CrownAct, pace: number, wait = 0) {
    if (!(p instanceof Figure) || !p.kneels) return;
    p.act = { kind, ms: -wait / pace, rate: 1 / pace };
    p.requestRender();
  }
  contact(p: AnimatedPaperPiece) {
    this.blow = p instanceof Figure && p.swing && !p.swing.stationary ? p.swing.side : undefined;
    if (p instanceof Figure && p.swing && !p.swing.landed) {
      p.swing.landed = true;
      p.swing.time = 0;
      p.requestRender();
    }
  }
  strike(id: string, striker: PaperPieceHandle, victim: PaperPieceHandle | undefined, flight: number): DrawnStrike | undefined {
    if (!own.has(id) || !(striker instanceof Figure)) return;
    const strike = new PixelStrike(striker, victim instanceof Figure ? victim : undefined, flight, s => {
      this.strikes.delete(s);
      this.scene.requestRender();
    }, Number(/^beast-maul-(\d)/.exec(id)?.[1] ?? 1), this.scene.profile.tier === 'low');
    this.strikes.add(strike);
    return strike;
  }
  dust(id: string, foot: THREE.Vector3 | undefined): DrawnStrike | undefined {
    if (!foot || id !== 'landing-dust' && id !== 'ogre-shove') return;
    // Some callers give the centre of the square and some the feet on it. The dust lies at the feet.
    const row = Math.floor(foot.z / TILE_SIZE + 4) - 3.5, dust = new PixelDust(foot.clone().setZ(row * TILE_SIZE + FOOT_OFFSET_Z), d => {
      this.dusts.delete(d);
      this.scene.requestRender();
    });
    this.dusts.add(dust);
    return dust;
  }
  paint() {
    this.powers.paint();
    if (!this.strikes.size && !this.dusts.size && !this.ink.mesh.visible) return;
    this.project();
    this.ink.start(this.zoom);
    for (const dust of this.dusts) {
      const p = this.scratch.copy(dust.foot);
      p.z += this.shift(p.z);
      p.applyMatrix4(this.transform);
      dust.paint(this.ink.at((p.x + 1) * this.width / 2, (p.y + 1) * this.height / 2));
    }
    for (const strike of this.strikes) strike.paint(this.ink);
    this.ink.finish();
  }
  get pitch() { this.project(); return pitch * this.zoom / blockOf(this.zoom); }
  get block() { this.project(); return blockOf(this.zoom) / this.scene.renderer.getPixelRatio(); }
  court(on: boolean) { this.stone.show(on); if (!on) this.powers.layers.hide(); }
  private cancels = 0;
  cancel() {
    this.cancels++;
    this.powers.skip();
    for (const p of this.figures) {
      p.down = false;
      p.act = undefined;
      p.swing = undefined;
      p.stepping = undefined;
      p.direction = 1;
      p.settle = 0;
      p.requestRender();
    }
  }
  sprite(layer: 'ground' | 'air' = 'air') {
    return atlasSprite(this.scene, this.texture, () => this.zoom, layer, this.props);
  }
  dispose() {
    this.gone = true;
    window.clearInterval(this.timer);
    for (const prop of this.props) prop.dispose();
    this.ink.dispose();
    this.powers.dispose();
    this.stone.dispose();
    this.cache.unpin(sheet);
  }

  // Use the real lens for the anchor. Only measure the grid on layout changes.
  project() {
    const { camera, boardGroup, canvas, stats } = this.scene;
    if (this.rendered === stats.draws && this.width === canvas.width && this.height === canvas.height) return;
    this.rendered = stats.draws;
    camera.updateMatrixWorld();
    boardGroup.updateWorldMatrix(true, false);
    this.view.multiplyMatrices(camera.matrixWorldInverse, boardGroup.matrixWorld);
    this.transform.multiplyMatrices(camera.projectionMatrix, this.view);
    if (this.width === canvas.width && this.height === canvas.height) return;
    this.width = canvas.width;
    this.height = canvas.height;
    const base = this.scene.restingCamera();
    const first = this.scratch.set(0,0,-3.5*TILE_SIZE + FOOT_OFFSET_Z);
    const width = TILE_SIZE*this.width*base.projectionMatrix.elements[0] / (-2*first.applyMatrix4(base.matrixWorldInverse).z);
    const rows: number[] = [];
    for (let i = 0; i < 8; i++) {
      const z = (i - 3.5)*TILE_SIZE + FOOT_OFFSET_Z;
      rows.push((1 - this.scratch.set(0,0,z).project(base).y)*this.height/2);
    }
    const { zoom, feet } = fitRanks(rows, width, this.scene.isPhone);
    this.zoom = zoom;
    this.offsets = feet.map((py,i) => (py - rows[i]) * TILE_SIZE /
      (i < 7 ? rows[i+1] - rows[i] : rows[i] - rows[i-1]));
  }

  shift(z: number) {
    const row = THREE.MathUtils.clamp((z - FOOT_OFFSET_Z) / TILE_SIZE + 3.5, 0, 7);
    const i = Math.floor(row);
    return this.offsets[i] + (row - i)*((this.offsets[i+1] ?? 0) - this.offsets[i]);
  }

  /** World length of one horizontal device pixel at this foot's depth. */
  unit(p: THREE.Vector3) {
    const v = this.view.elements;
    return -2*(v[2]*p.x+v[6]*p.y+v[10]*p.z+v[14]) / (this.width*this.scene.camera.projectionMatrix.elements[0]);
  }
}

/** A drawn figure moves in poses: 84 ms each. */
const ALOFT = 6, POSE = 84;

interface Swing {
  key: string; side: number; mirror: number; offsetZ: number; to: THREE.Vector3; stationary: boolean;
  lead: number; follow: number; landed: boolean; time: number;
}

class Figure extends AnimatedPaperPiece implements Fighter {
  private readonly face: THREE.ShaderMaterial;
  private readonly stamp = { foot: new THREE.Vector3(), stride: 0 };
  private readonly uniforms = {
    cell: { value: new THREE.Vector4() }, pin: { value: new THREE.Vector4() }, pivot: { value: new THREE.Vector4() },
    origin: { value: new THREE.Vector4() }, rect: { value: new THREE.Vector4() },
    depth: { value: 0 }, opacity: { value: 1 }, white: { value: 0 }, gone: { value: 0 },
  };
  frame = '';
  private readonly index: number;
  private fall?: { ms: number; rate: number; x: number; y: number; at: THREE.Vector3 };
  swing?: Swing;
  stepping?: number;
  direction = 1;
  settle = 0;
  /** Whole art pixels over its square while its move waits, and the time since it left the ground. */
  private aloft = 0;
  private wait?: number;
  /** One small jump on the spot, in milliseconds since it began. */
  private jump?: number;
  /** Undo: the place it comes back from, for two poses. */
  private from?: { x: number; z: number; ms: number };
  down = false;
  /** What a king does with his crown, in milliseconds at the normal pace. A rate of 0 has its own driver. */
  act?: { kind: CrownAct; ms: number; rate: number };
  private crown?: PixelSprite;
  private readonly crownAt = new THREE.Vector3();
  private crownKey = '';
  private readonly poised: string;

  get kneels() { return `${this.currentBank!.character}-kneel-${this.currentBank!.army}` in cells; }
  get pixel(): PixelPose { return this; }
  get foot() { return this.uniforms.pin.value; }
  get attack() { return this.swing?.key; }
  get side() { return this.swing?.side ?? 1; }
  get flip() { return this.uniforms.pin.value.w < 0; }

  point(part: PixelPart, out: THREE.Vector3) {
    const { pin, origin } = this.uniforms;
    const { scene } = this.stage;
    const q = atlasPoint(this.frame, this.currentBank!.character, part, out);
    const x = pin.value.x + q.x * pin.value.z * pin.value.w, y = pin.value.y + q.y * pin.value.z;
    const depth = out.set(origin.value.x,origin.value.y,origin.value.z).project(scene.camera).z;
    return out.set(x*2/scene.canvas.width-1,y*2/scene.canvas.height-1,depth).unproject(scene.camera);
  }

  strikePoint(part: Exclude<PixelPart,'foot'>, _phase: number, _side: number, out: THREE.Vector3) {
    if (!this.uniforms.pin.value.z || !this.height) return false;
    // The shared strike converts hinge fractions to world space. Undo that
    // transform here so its sparks land on the screen-aligned drawing.
    this.hingeGroup.worldToLocal(this.point(part, out)).divideScalar(this.height);
    return true;
  }

  constructor(o: AnimatedPaperPieceOptions, readonly stage: PixelFigures) {
    super({ ...o, unitsPerBoardPx: TILE_SIZE / pitch, yScale: 1, frameless: true, castShadow: false });
    this.index = stage.figures.size;
    for (const m of this.cardMats) m.visible = false;
    const uniforms = { ...this.U, ...this.uniforms, sheet: { value: stage.texture } };
    // Limbs may extend below the planted pivot. The stone depth at that row
    // would slice through a hand reaching toward the camera. Keep the whole
    // drawing over the ground, and still write depth for sparks and debris.
    this.face = new THREE.ShaderMaterial({ uniforms, vertexShader: faceVertex, fragmentShader: faceFragment,
      side: THREE.DoubleSide, transparent: true, forceSinglePass: true, depthFunc: THREE.AlwaysDepth });
    const mesh = this.cardMesh;
    mesh.material = this.face;
    mesh.renderOrder = 3; // The two ground passes finish before the boots. Airborne sparks pass in front.
    mesh.frustumCulled = false;
    mesh.castShadow = false; // The flat disc of the drawn board is the whole shadow of a figure.
    mesh.raycast = (ray, hits) => {
      const { rect } = this.uniforms;
      const p = ray.ray.at(1, stage.scratch).project(stage.scene.camera);
      const x = (p.x - rect.value.x) / rect.value.z, y = (p.y - rect.value.y) / rect.value.w;
      if (x < 0 || x >= 1 || y < 0 || y >= 1) return;
      const point = p.setZ(this.uniforms.depth.value).unproject(stage.scene.camera).clone();
      hits.push({ distance: point.distanceTo(ray.ray.origin), point, object: mesh, uv: new THREE.Vector2(x,y) });
    };
    this.poised = stance(o.bank.character, o.bank.army);
    this.show(this.poised);
    this.prepareMask();
    this.show(`${o.bank.character}-${o.bank.army}-1`);
    this.prepareMask();
    this.show(`${o.bank.character}-${o.bank.army}-0`);
    const mask = this.prepareMask();
    if (mask) (o.bank as Still).planted ??= soles(mask.a, mask.w, mask.h, o.bank.pivot[0]);
  }

  private show(frame: string) {
    if (this.frame === frame) return;
    this.frame = frame;
    const [x,y,w,h] = cells[frame], { width, height } = this.stage.texture.image as Sheet;
    this.uniforms.cell.value.set(x,y,w,h);
    this.U.uCell.value.set(x/width,1-(y+h)/height,w/width,h/height);
  }

  override prepareMask() {
    let mask = this.stage.masks.get(this.frame);
    if (!mask) {
      const read = super.prepareMask();
      if (!read) return null;
      this.stage.masks.set(this.frame, mask = read);
    }
    return mask;
  }

  override figureGap(uv: THREE.Vector2, reach: number) {
    const mask = this.prepareMask();
    if (!mask) return 0;
    const unit = Math.abs(this.stamp.stride)*100 / this.currentBank!.bodyHeightPx;
    return maskGap(mask, (this.flip ? 1-uv.x : uv.x) * mask.w, (1 - uv.y) * mask.h, reach / unit) * unit;
  }

  override setReady(ready: boolean) {
    this.U.uReady.value = Number(ready);
    this.requestRender();
  }

  override setWait(on: boolean) {
    if (on === (this.wait !== undefined)) return;
    this.wait = on ? 0 : undefined; this.aloft = on && this.reducedMotion ? ALOFT : 0;
    this.requestRender();
  }

  override hop(wait: number) { if (!this.reducedMotion) { this.jump = -wait; this.requestRender(); } }

  override comeFrom(x: number, z: number) {
    if (this.reducedMotion) return;
    this.from = { x, z, ms: 0 }; this.requestRender();
  }

  override triggerLandingSettle(strength = 1) {
    if (!this.reducedMotion) { this.settle = 90 + 28 * strength; this.requestRender(); }
  }

  override triggerDefeat(...args: Parameters<AnimatedPaperPiece['triggerDefeat']>) {
    if (!this.reducedMotion) {
      // A drawn blow lands from the side, whichever way the piece came. A shot follows its own line.
      const [, dx, dz, life = 600] = args, { blow } = this.stage, long = Math.hypot(dx, dz) || 1;
      this.fall = { ms: 0, rate: Math.max(1, (FLASH_MS + BREAK_MS) / life), x: blow ?? dx / long, y: blow ? 0 : -dz / long, at: this.root.position.clone() };
    }
    return super.triggerDefeat(...args);
  }

  override update(dt: number) {
    const moving = super.update(dt);
    if (this.settle > 0) this.settle = Math.max(0, this.settle - dt * 1000);
    if (this.fall) this.fall.ms += dt * 1000 * this.fall.rate;
    const climbs = this.wait !== undefined && this.aloft < ALOFT;
    if (climbs) { this.aloft = Math.min(ALOFT, ALOFT / 2 * (1 + Math.floor((this.wait! += dt * 1000) / POSE))); this.requestRender(); }
    if (this.jump !== undefined) { if ((this.jump += dt * 1000) >= 2 * POSE) this.jump = undefined; this.requestRender(); }
    const from = this.from;
    if (from) { if ((from.ms += dt * 1000) >= 2 * POSE) { this.from = undefined; this.settle = 118; } this.requestRender(); }
    const act = this.act, acting = !!act?.rate;
    // Another movement ends a pose. The crowning waits until he stands.
    if (acting && !HELD.has(act.kind) && (this.swing || this.stepping !== undefined)) this.act = undefined;
    else if (act?.kind === 'crowned' && act.ms < 0) { if (!this.rising) act.ms = 0; }
    else if (act?.rate) {
      act.ms += dt * 1000 * act.rate;
      if (act.ms >= ACT_MS[act.kind]) { if (HELD.has(act.kind)) act.rate = 0; else this.act = undefined; }
      this.requestRender();
    }
    const swing = this.swing;
    if (!swing) return moving || acting || climbs || !!from || this.jump !== undefined || this.settle > 0;
    swing.time += dt * 1000;
    if (swing.landed && swing.time >= swing.follow) this.swing = undefined;
    this.requestRender();
    return true;
  }

  projectFeet() {
    const { stage, stamp, uniforms: u, swing, fall, act } = this;
    stage.project();
    const { scene, zoom, scratch } = stage, { width, height } = scene.canvas;
    const bank = this.currentBank!;
    // The paper body flies off its square. The drawn one breaks up where it was hit.
    const foot = stamp.foot.copy(fall?.at ?? this.root.position);
    let side = this.direction;
    const pose = act && crownPose(act.kind, bank.character, bank.army, act.ms, frame => frame in cells);
    if (swing) {
      const { key, landed, time, lead, follow, to } = swing;
      const span = landed ? follow : lead;
      const frame = swingFrame(key, time, span, landed);
      this.show(`${key}-attack-${bank.army}-${frame}`);
      side = swing.mirror;
      if (!swing.stationary) {
        const t = time / Math.max(1, span);
        const reach = attacks[key].reach * zoom * stage.unit(to);
        const step = landed ? THREE.MathUtils.smoothstep(t,.32,1) : 0;
        scratch.copy(to);
        scratch.x -= swing.side * reach * (1-step);
        scratch.z += swing.offsetZ * TILE_SIZE * (1-step);
        scratch.y = foot.y;
        foot.lerp(scratch, landed ? 1 : THREE.MathUtils.smoothstep(t,.1,.98));
      }
    } else {
      const low = fall ? Number(fall.ms > FLASH_MS) : this.reducedMotion || this.down ? 0 : this.stepping ?? (this.settle ? 1 : breath(stage.beat, this.index));
      this.show(pose ? pose.frame : this.U.uReady.value && !fall && !this.down ? this.poised : `${bank.character}-${bank.army}-${low}`);
      scratch.copy(this.hingeGroup.position).applyQuaternion(this.hingeGroup.parent!.quaternion);
      if (!fall) foot.addScaledVector(scratch, this.root.scale.x);
      if (this.from && !fall && this.stepping === undefined) { const { x, z, ms } = this.from, left = ms < POSE ? .6 : .2; foot.x += (x - foot.x) * left; foot.z += (z - foot.z) * left; }
    }
    foot.z += stage.shift(foot.z);
    // The selected tile rises. Keep its rider in the same screen row, including
    // at the peak of the spring, so a crown cannot cover the hem behind it.
    if (this.lift.x && !swing && !fall) {
      const m = stage.transform.elements;
      const y = scratch.copy(foot).setY(foot.y - this.lift.x).applyMatrix4(stage.transform).y;
      const dz = m[9] - y*m[11];
      if (Math.abs(dz) > .005) foot.z -= this.lift.x*(m[5] - y*m[7])/dz;
    }
    const world = stage.unit(foot) * zoom;
    const [,,w,h,pivot,below = 0] = cells[this.frame];
    const down = Number(this.down);
    const flash = fall ? Math.min(1, fall.ms / FLASH_MS) : 0, broken = fall ? THREE.MathUtils.clamp((fall.ms - FLASH_MS) / BREAK_MS, 0, 1) : 0;
    u.white.value = Number(!!fall && flash < 1 || !!pose?.white);
    u.gone.value = Math.floor(broken * 8);
    const stand = THREE.MathUtils.clamp(this.hingeP,0,1);
    // A paper card starts a game face down on its tile. A drawn figure has no back,
    // so it comes up through the stone, upright. Its foot line hides what is still below.
    const rising = this.lyingFaceDown, sunk = rising ? Math.round(h*(1-stand)*zoom) : 0;
    const anchor = scratch.copy(foot).applyMatrix4(scene.boardGroup.matrixWorld);
    u.origin.value.set(anchor.x,anchor.y,anchor.z,world);
    u.opacity.value = THREE.MathUtils.clamp(fall ? Number(broken < 1) : this.cardMats[0].opacity * (rising ? 1 : stand),0,1);
    const p = scratch.copy(foot).applyMatrix4(stage.transform);
    // Whole art pixels share the lattice of the drawn ground, which counts from the lower left corner.
    const cell = Number.isInteger(zoom) ? zoom : 1;
    let x = Math.round((p.x+1)*width/2/cell)*cell, y = Math.round((p.y+1)*height/2/cell)*cell;
    if (!swing && !fall) y += (this.aloft + (this.jump === undefined || this.jump < 0 ? 0 : this.jump < POSE ? 5 : 2)) * zoom;
    if (fall) { x += Math.round((5*flash + 4*broken)*fall.x*zoom); y += Math.round((3*flash*fall.y + 3*broken)*zoom); }
    const px = down ? h/2 : side < 0 ? w-pivot : pivot;
    const left = x-Math.round(px*zoom), bottom = y-Math.round((down ? 0 : below)*zoom);
    const right = x+Math.round(((down ? h : w)-px)*zoom);
    const top = Math.max(bottom, y+Math.round((down ? w : h-below)*zoom)-sunk);
    u.rect.value.set(2*left/width-1,2*bottom/height-1,2*(right-left)/width,2*(top-bottom)/height);
    this.cardMesh.renderOrder = swing ? 3.5 : 3;
    u.depth.value = p.z - (swing ? .0015 : .00055);
    u.pin.value.set(x,y-sunk,zoom,side);
    u.pivot.value.set(down ? (down > 0 ? w : 0) : pivot,h-below,down,down ? h/2 : 0);
    stamp.stride = world * bank.bodyHeightPx * side / 100;
    this.placeCrown(x, y, p.z, pose?.crown);
    return stamp;
  }

  /** The crown off his head. It counts whole art pixels from his foot. */
  private placeCrown(x: number, y: number, depth: number, at: CrownPose['crown']) {
    const { stage } = this, { scene, zoom } = stage;
    if (!at) {
      if (this.crownKey) this.crown!.hide();
      this.crownKey = '';
      return;
    }
    const { character, army } = this.currentBank!, key = `${character}-crown-${at.turn}-${army}`;
    const point = stage.scratch.set((x + Math.round(at.x*zoom))*2/scene.canvas.width-1, (y + Math.round(at.y*zoom))*2/scene.canvas.height-1, depth).unproject(scene.camera);
    // A resting crown must not ask for another frame.
    if (key === this.crownKey && point.distanceToSquared(this.crownAt) < 1e-10) return;
    this.crownKey = key;
    this.crown ??= stage.sprite();
    this.crown.show(key, this.crownAt.copy(point));
  }

  override dispose() {
    this.crown?.dispose();
    this.stage.figures.delete(this);
    this.face.dispose();
    super.dispose();
  }
}
