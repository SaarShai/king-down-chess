import * as THREE from 'three';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { pixelSheet, placeOf, type Sheet } from '../pixel/PixelBoardSheet';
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
import { ACT_MS, CROWN_OFF_MS, FALLEN_MS, HELD, KNEEL_MS, crownPose, type CrownAct, type CrownPose } from './PixelKneel';
import { living } from '../pixel/cast/switch';
import type { CastPlayer, CastPose } from '../pixel/cast/clips';
import type { CastFigure, CastTextures, PixelCast } from './PixelCast';
import type { Bout, Meeting, Role } from './PixelMeet';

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
#ifdef LIVING
// A living figure (pixel/cast): each pixel is the number of a colour, and each army has its row of colours.
uniform sampler2D numbers, colours;
uniform float row, thin;
vec4 art(ivec2 at) {
  if (row < 0.) return texelFetch(sheet, at, 0);
  int n = int(texelFetch(numbers, at, 0).r*255. + .5);
  return n == 0 ? vec4(0.) : texelFetch(colours, ivec2(n, int(row)), 0);
}
#else
#define art(at) texelFetch(sheet, at, 0)
#endif
float sky(vec2 t) {
  if (t.x < 0. || t.x >= cell.z || t.y < 0.) return 1.;
  return 1.-art(ivec2(cell.xy + t)).a;
}
void main() {
  vec2 q = (gl_FragCoord.xy - pin.xy) / pin.z;
  if (pivot.z != 0.) q = vec2(-pivot.z*q.y, pivot.z*q.x + pivot.w);
#ifdef LIVING
  q.x /= thin; // in the middle of a turn: whole columns are left out
#endif
  // Break exact half-pixel ties in one direction on every GPU.
  vec2 t = floor(vec2(q.x * pin.w, -q.y) + pivot.xy + .0001);
  if (any(lessThan(t,vec2(0.))) || any(greaterThanEqual(t,cell.zw))) discard;
  vec4 texel = art(ivec2(cell.xy + t));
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
  /** The approved sheet is on the board. */
  private readonly settled: Promise<void>;
  /** Until then every figure stands, whole: see placeOf. */
  standIn: boolean;
  /** The side the last blow came from; undefined for a shot. */
  blow?: number;
  private readonly ink: PixelInk;
  readonly powers: PixelPowers;
  private readonly stone: PixelCourt;
  private readonly strikes = new Set<PixelStrike>();
  private readonly dusts = new Set<PixelDust>();
  private cast?: PixelCast;
  private frozen = new Set<number>();

  constructor(readonly scene: PaperBoardScene, private readonly cache: SpriteTextureCache, art: Sheet, active: () => boolean, late?: Promise<Sheet>) {
    const entry = cache.get(sheet) ?? cache.add(sheet, art, { deferUpload: true });
    const tex = this.texture = entry.texture;
    tex.flipY = tex.generateMipmaps = tex.premultiplyAlpha = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.anisotropy = 1;
    if (tex.image !== art && !late) this.draw(art); // an earlier board left its stand-in here
    else scene.renderer.initTexture(tex);
    this.standIn = !!late;
    void late?.then(image => { this.standIn = false; if (!this.gone) this.draw(image); });
    this.settled = Promise.resolve(late).then(() => {}, () => {});
    // Symbols can replace every card at once. Keep the sheet resident until
    // this table actually switches back to Paper or closes.
    cache.pin(sheet);
    this.ink = new PixelInk(tex, scene.canvas);
    scene.scene.add(this.ink.mesh);
    this.powers = new PixelPowers(this);
    this.stone = new PixelCourt(scene, () => { this.project(); return this.zoom; });
    this.timer = window.setInterval(() => {
      if (!active() || scene.paused || !this.figures.size) return;
      if (this.cast && [...this.figures].every(f => f.player)) return; // the living figures have their own calm
      this.beat = (this.beat + 1) % 4;
      this.stone.breathe();
    }, breathMs);
    this.active = active;
  }
  private readonly active: () => boolean;

  /** Change the sheet in place. Both have one layout, so each figure keeps its frame, also in the middle of a move. */
  private draw(art: Sheet) {
    this.texture.image = art;
    this.texture.needsUpdate = true;
    this.scene.renderer.initTexture(this.texture);
    this.masks.clear();
    for (const figure of this.figures) { if (figure.frame) figure.readPlace(); figure.requestRender(); }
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
    this.cast?.add(figure);
    return figure;
  }
  /** The living figures come after the board can be played. Until then, and without them, the still figures play. */
  private enliven() {
    if (!living || this.cast || this.gone) return;
    void import('./PixelCast').then(({ PixelCast }) => {
      if (this.gone || this.cast) return;
      const { scene } = this;
      this.cast = new PixelCast({ figures: this.figures, active: () => this.active() && !scene.paused, still: () => scene.reducedMotion, phone: () => scene.isPhone, breathe: () => this.stone.breathe(), tick: run => scene.registerTick(run), upload: t => scene.renderer.initTexture(t) });
      for (const figure of this.figures) this.cast.add(figure);
    }).catch(() => {});
  }
  get half() { return !!this.cast?.half; }
  wake() { this.cast?.wake(); }
  breathe() { this.stone.breathe(); }
  /** Squares whose figures stand still by a rule (ice). */
  hold(squares: Iterable<number>) { this.frozen = new Set(squares); }
  held(square: number) { return this.frozen.has(square); }

  /** The idle Pixel faces never use the tile depth shaders, the ink sheet or the drawn effects.
   * Prepare all of them while the board is opening, before a tap lifts a tile. */
  prepare(marks: PaperMarks) {
    const { renderer, camera, scene } = this.scene;
    renderer.compile(marks.root, camera, scene);
    renderer.compile(this.ink.mesh, camera, scene); // every power, card and spark: else the first capture waits for this shader
    const ink = marks.root.getObjectByName('ink-sheet') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
    if (ink?.material.map) renderer.initTexture(ink.material.map);
    this.figures.values().next().value?.requestRender();
    if (living) void this.settled.then(() => this.enliven());
  }

  /** Two living figures meet: the pair has its own way (PixelMeet.ts). Undefined: the capture plays as before. */
  meet(bout: Omit<Bout, 'winner' | 'taken' | 'side'>, p: AnimatedPaperPiece, target: AnimatedPaperPiece): Meeting | undefined {
    const { meet } = this.cast ?? {}; if (!meet || !(p instanceof Figure) || !(target instanceof Figure) || target.reducedMotion) return;
    const from = p.root.position, to = target.root.position, pose = attackPose(p.currentBank!.character, from.x / TILE_SIZE, to.x / TILE_SIZE, to.z - from.z, bout.home, bout.push);
    const now = pose && meet.open({ ...bout, winner: p, taken: target, side: pose.side });
    // A story without a blow, or with a blow on another square, has no star on this one.
    if (now && (now.instead || now.script.hit || now.script.silent)) for (const strike of this.strikes) if (strike.victim === target) strike.quiet = true;
    return now;
  }
  /** Figures can meet here. */
  get meets() { return !!this.cast?.meet; }
  /** The meeting that plays, for the checks. */
  get meeting() { const { now } = this.cast?.meet ?? {}; return now && { t: now.t, story: now.story?.id }; }
  /** A tap: the endings of the last capture are over. `next`: the next move begins. */
  rest(next = false) { this.cast?.meet?.rest(next); }
  /** A new match: every pair can tell its story again. */
  match() { this.cast?.meet?.match(); }
  /** The one who gives mate bows to the king. */
  salute(p: AnimatedPaperPiece, king: AnimatedPaperPiece, pace: number, from = 0) { if (p instanceof Figure && king instanceof Figure) this.cast?.meet?.salute(p, king, pace, from); }
  /** The chosen figure and the friend who protects him nod to each other. */
  greet(p: AnimatedPaperPiece, friend: AnimatedPaperPiece): boolean { return p instanceof Figure && friend instanceof Figure && !!this.cast?.meet?.greet(p, friend); }

  swing(p: AnimatedPaperPiece, target: AnimatedPaperPiece, lead: number, follow: number, stationary: boolean, push: boolean, meeting?: Meeting) {
    if (!(p instanceof Figure)) return;
    this.cast?.meet?.free(p);
    const to = target.root.position.clone(), from = p.root.position;
    const pose = attackPose(p.currentBank!.character, from.x / TILE_SIZE, to.x / TILE_SIZE, to.z - from.z, stationary, push);
    if (!pose) return;
    p.swing = { ...pose, to, stationary: stationary && !push, lead, follow, landed: false, time: 0 };
    // A living push goes to the side: up and down the board the Ogre keeps his approved drawings. So does a king whose approved hand throws the power.
    if (p.player && (/-(?:up|down|cast)$/.test(pose.key) || meeting?.instead || !p.player.strike(lead, follow, p.bite, stationary, push, (meeting?.stay ?? 0) * (meeting?.pace ?? 1) - (meeting?.bout.held ?? 0) * (meeting?.pace ?? 1)))) p.player.cancel();
    p.fights = meeting;
    p.requestRender();
  }
  /** One moment of a slide. `gait`: he goes on his own feet; a living figure then says how far along he is. */
  stride(p: AnimatedPaperPiece, dx: number, steps: number, progress: number, gait?: Gait): Stride | undefined {
    if (!(p instanceof Figure)) return;
    p.direction = progress < 1 ? Math.sign(dx) * facing(p.currentBank!.character) || 1 : 1;
    if (progress < 1) p.faced = p.direction;
    p.stepping = progress < 1 ? Number(Math.abs(Math.sin(Math.PI * steps * progress)) < .3) : undefined;
    if (!gait || !p.player) return;
    // The slide of a blow belongs to the blow, to its last moment: after it he plays the end of his own attack.
    if (p.swing) p.struck = gait;
    if (p.struck === gait) return;
    // One square is a step on the ground, also for a figure that leaps. A longer leap keeps the arc of the game: it may pass over a friend.
    const ground = gait.hop <= .25 || gait.squares === 1, along = p.player.walk(progress, gait.squares, gait.ms, ground, gait.stops, Math.abs(dx) < .1 * TILE_SIZE);
    return along === undefined ? undefined : { along, arc: ground ? 0 : 4 * along * (1 - along), same: !p.stirs(along) && progress < 1 };
  }
  /** A king's own sign on his square: his power leaves his hand, or he sees the check. */
  sign(p: AnimatedPaperPiece, kind: 'power' | 'check') {
    if (p instanceof Figure && !p.reducedMotion && !p.act && p.player?.act(kind)) p.requestRender();
    if (kind === 'check' && p instanceof Figure) this.cast?.meet?.row(p);
  }
  /** The Maester changes places, in `ms`. */
  trade(p: AnimatedPaperPiece, ms: number) {
    if (p instanceof Figure && !p.reducedMotion && ms > 0 && p.player?.act('swap', ms)) p.requestRender();
  }
  /** Another figure pushes this one: he takes it, in the direction dx. */
  shoved(p: AnimatedPaperPiece, dx: number, from: number) {
    if (p instanceof Figure && p.player && !p.reducedMotion && !this.held(from) && p.player.hit()) { p.pushed = dx; p.requestRender(); }
  }
  /** A figure that gives itself up falls here, all of it in `ms`. `pace`: the one of the light that takes it. */
  leave(p: AnimatedPaperPiece, ms: number, pace: number) {
    if (!(p instanceof Figure) || !p.player?.fall(1, ms)) return;
    p.leaves(1 / pace);
  }
  /** This figure leaves its square in `ms`: whoever still falls under it is gone by then. */
  uncover(p: AnimatedPaperPiece, ms: number) {
    const { x, z } = p.root.position;
    for (const f of this.figures) if (f !== p) f.hurry(x, z, ms);
  }
  /** The game is ready with a taken figure. A living one may finish its fall; `gone` then takes it away. */
  linger(p: AnimatedPaperPiece, gone: () => void): boolean {
    if (!(p instanceof Figure) || !p.player?.falling && p.role?.as !== 'taken') return false;
    p.gone = gone;
    return true;
  }
  lingers(p: AnimatedPaperPiece) { return p instanceof Figure && !!p.gone; }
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
      p.player?.contact();
      p.requestRender();
    }
  }
  strike(id: string, striker: PaperPieceHandle, victim: PaperPieceHandle | undefined, flight: number): DrawnStrike | undefined {
    if (!own.has(id) || !(striker instanceof Figure)) return;
    striker.bite = id.endsWith('-3') ? 2 : id.endsWith('-2') ? 1 : 0;
    const strike = new PixelStrike(striker, victim instanceof Figure ? victim : undefined, flight, s => {
      this.strikes.delete(s);
      this.scene.requestRender();
    }, Number(/^beast-maul-(\d)/.exec(id)?.[1] ?? 1), this.scene.profile.tier === 'low');
    strike.at = victim instanceof Figure ? victim.root.position.clone() : undefined;
    this.strikes.add(strike);
    return strike;
  }
  dust(id: string, foot: THREE.Vector3 | undefined): DrawnStrike | undefined {
    if (!foot || id !== 'landing-dust' && id !== 'ogre-shove') return;
    // A living figure that lands here has its dust in its own drawing.
    if ([...this.figures].some(f => f.dusty && f.root.position.distanceTo(foot) < TILE_SIZE / 2)) return { draws: () => true, update() {}, end() {} };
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
    const meet = this.cast?.meet?.now;
    if (!this.strikes.size && !this.dusts.size && !meet && !this.ink.mesh.visible) return;
    this.project();
    this.ink.start(this.zoom);
    const place = (foot: THREE.Vector3) => {
      const p = this.scratch.copy(foot);
      p.z += this.shift(p.z);
      p.applyMatrix4(this.transform);
      return { x: (p.x + 1) * this.width / 2, y: (p.y + 1) * this.height / 2 };
    };
    for (const dust of this.dusts) { const { x, y } = place(dust.foot); dust.paint(this.ink.at(x, y)); }
    // The effect of a blow lies on the grid of the figures.
    const cell = Number.isInteger(this.zoom) ? this.zoom : 1, grid = (v: number) => Math.round(v / cell) * cell;
    for (const strike of this.strikes) { const p = strike.at && place(strike.at); strike.paint(this.ink, p && { x: grid(p.x), y: grid(p.y) }); }
    if (meet) this.lost(place, grid);
    this.ink.finish();
  }
  /** What flies in a meeting, and its dust, in front of the figures. */
  private lost(place: (foot: THREE.Vector3) => { x: number; y: number }, grid: (v: number) => number) {
    const { meet, things } = this.cast!, { ink } = this;
    for (const { at, x, ms } of meet!.dust()) {
      const p = place(at), t = ms / 330, far = 6 + Math.round(10 * (1 - (1 - t) ** 2)); ink.at(grid(p.x), grid(p.y));
      for (const side of [-1, 1]) ink.stamp(`fx-quake-dust-${t < .4 ? 1 : t < .75 ? 4 : 5}`, Math.round(x) + side * far, -1, side < 0);
    }
    if (things) for (const { at, army, thing } of meet!.flying()) {
      const clip = things.art.sheet.clips[thing.name]; if (!clip || thing.gone >= 1) continue;
      const p = place(at), dx = Math.round(thing.x), dy = Math.round(thing.y); ink.at(grid(p.x), grid(p.y));
      // It goes as a figure goes: more and more of its pixels are missing.
      for (const [x, y, w, h, colour] of things.blocks(clip.frames[thing.turn][0], army)) if (!thing.gone || ((x * 7 + y * 13) % 8 + 8) % 8 >= thing.gone * 8) ink.block(dx + (thing.flip ? -x - w : x), dy + y, w, h, colour);
    }
  }
  get pitch() { this.project(); return pitch * this.zoom / blockOf(this.zoom); }
  get block() { this.project(); return blockOf(this.zoom) / this.scene.renderer.getPixelRatio(); }
  court(on: boolean) { this.stone.show(on); if (!on) { this.powers.layers.hide(); if (this.cast?.meet?.now) { this.cast.meet.end(); this.ink.mesh.visible = false; } } }
  private cancels = 0;
  /** `same`: the board shows this position already, so a living figure may end his fall or his landing. */
  cancel(same = false) {
    this.cancels++;
    this.powers.skip();
    if (!same) this.cast?.meet?.end();
    for (const p of this.figures) {
      if (same && (p.gone || p.player?.landing && !p.swing)) continue;
      p.down = false;
      p.act = undefined;
      p.swing = undefined;
      p.stepping = undefined;
      p.direction = 1;
      p.settle = 0;
      p.player?.cancel();
      p.requestRender();
    }
  }
  sprite(layer: 'ground' | 'air' = 'air') {
    return atlasSprite(this.scene, this.texture, () => this.zoom, layer, this.props);
  }
  dispose() {
    this.gone = true;
    window.clearInterval(this.timer);
    this.cast?.dispose();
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

/** A walk on his own feet: its time, how many squares, the height of the game's own hop in squares, and whether it ends beside a victim. */
export interface Gait { ms: number; squares: number; hop: number; stops: boolean }
/** How far along the way, and how high in the hop, from 0 to 1. */
export interface Stride { along: number; arc: number; /** nothing new to draw */ same?: boolean }

/** A drawn figure moves in poses: 84 ms each. */
const ALOFT = 6, POSE = 84;

interface Swing {
  key: string; side: number; mirror: number; offsetZ: number; to: THREE.Vector3; stationary: boolean;
  lead: number; follow: number; landed: boolean; time: number;
}

class Figure extends AnimatedPaperPiece implements Fighter, CastFigure {
  private readonly face: THREE.ShaderMaterial;
  private readonly stamp = { foot: new THREE.Vector3(), stride: 0 };
  private readonly uniforms = {
    cell: { value: new THREE.Vector4() }, pin: { value: new THREE.Vector4() }, pivot: { value: new THREE.Vector4() },
    origin: { value: new THREE.Vector4() }, rect: { value: new THREE.Vector4() },
    depth: { value: 0 }, opacity: { value: 1 }, white: { value: 0 }, gone: { value: 0 },
    ...living && { row: { value: -1 }, numbers: { value: null as THREE.Texture | null }, colours: { value: null as THREE.Texture | null }, thin: { value: 1 } },
  };
  /** The living figure (pixel/cast). Undefined: the switch is off, or his sheet is not here. Then he plays as before. */
  player?: CastPlayer;
  art?: CastTextures;
  /** The drawings that he needs only when he meets another one. */
  meets?: CastTextures;
  /** His part in a meeting. */
  role?: Role;
  /** The meeting in which he strikes. */
  fights?: Meeting;
  /** Which capture of one move comes next. */
  bite = 0;
  /** The direction of the push that he takes. */
  pushed = 0;
  /** Takes him off the board after his own fall. */
  gone?: () => void;
  private drawn = '';
  /** The side of his last step or blow. He looks there until he stands again. */
  faced = 1;
  /** Where a finger finds him: the approved outline, also while his own drawing moves. */
  private readonly outline = new THREE.Vector4();
  frame = '';
  private readonly index: number;
  /** The slide that his last blow went with. */
  struck?: Gait;
  private fall?: { ms: number; rate: number; x: number; y: number; at: THREE.Vector3; /** he gives himself up, and nobody takes his square */ own?: boolean };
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
  get flip() { return this.turned < 0; }
  /** The side of the approved drawing: -1 is turned round. */
  private turned = 1;

  point(part: PixelPart, out: THREE.Vector3) {
    const { pin, origin } = this.uniforms;
    const { scene } = this.stage, side = this.turned;
    const q = atlasPoint(this.frame, this.currentBank!.character, part, out);
    const x = pin.value.x + q.x * pin.value.z * side, y = pin.value.y + q.y * pin.value.z;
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
    this.face = new THREE.ShaderMaterial({ uniforms, vertexShader: faceVertex, fragmentShader: faceFragment, ...living && { defines: { LIVING: '' } },
      side: THREE.DoubleSide, transparent: true, forceSinglePass: true, depthFunc: THREE.AlwaysDepth });
    const mesh = this.cardMesh;
    mesh.material = this.face;
    mesh.renderOrder = 3; // The two ground passes finish before the boots. Airborne sparks pass in front.
    mesh.frustumCulled = false;
    mesh.castShadow = false; // The flat disc of the drawn board is the whole shadow of a figure.
    mesh.raycast = (ray, hits) => {
      const rect = this.outline;
      const p = ray.ray.at(1, stage.scratch).project(stage.scene.camera);
      const x = (p.x - rect.x) / rect.z, y = (p.y - rect.y) / rect.w;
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

  get castName() { return this.currentBank!.character; }
  /** The approved drawing of the Archer and the Maester looks to the left, so they stand turned to the left. */
  get looks() { return this.art?.art.sheet.mirror ? -1 : 1; }
  get free() { return !this.swing && !this.fall && !this.act && !this.down && !this.settle && this.stepping === undefined && !this.lyingFaceDown && this.square >= 0 && !this.stage.held(this.square) && !this.U.uReady.value; }
  /** Only his own attack has an effect in his sheet: no push, and no power that leaves his hand. */
  get burst() {
    const { player, art: sheet, swing } = this, army = this.currentBank!.army as 'white' | 'black';
    if (!sheet || !player?.blowing || !swing || swing.stationary || swing.key !== this.castName || !player.has('burst')) return;
    return (ms: number) => { const cell = player.burst(ms); return cell === undefined ? undefined : sheet.blocks(cell, army); };
  }
  get dusty() { return !!this.player?.landing && this.art!.fx.has('step'); }
  learn(sheet: CastTextures) { this.meets = sheet; }
  join(sheet: CastTextures, player: CastPlayer) {
    this.art = sheet;
    this.player = player;
    player.half = this.stage.half;
    this.uniforms.numbers!.value = sheet.numbers;
    this.uniforms.colours!.value = sheet.colours;
    if (this.U.uReady.value) player.ready(true, this.reducedMotion);
    this.requestRender();
  }
  /** His own drawing for this moment, or undefined: the approved still, attack or crown. */
  private alive(crowned: boolean): CastPose | undefined {
    const { player } = this;
    if (!player || crowned || this.down || this.lyingFaceDown) return;
    if (this.fall ? !player.falling : this.swing ? !player.blowing : this.stepping !== undefined ? !player.landing && !player.taking && !player.acting : this.settle > 0 && !player.busy) return;
    return player.pose();
  }
  /** A living king who falls or wins, on the clock of the crown. The arm of the winner goes down the way it went up. */
  private reign(): CastPose | undefined {
    const { act, player } = this;
    if (!player || act?.kind !== 'fall' && act?.kind !== 'cheer') return;
    const fell = act.kind === 'fall', left = ACT_MS.cheer - act.ms, pose = player.at(fell ? 'lose' : 'win', fell || left > 260 ? act.ms : left);
    return pose && { ...pose, white: fell && act.ms < CROWN_OFF_MS };
  }
  /** He falls on this square: he is gone in `ms`. His card is thrown aside, so the drawing's own place counts. */
  hurry(x: number, z: number, ms: number) { const { fall, player } = this; if (fall && player?.falling && Math.hypot(fall.at.x - x, fall.at.z - z) < TILE_SIZE * .5) player.hasten(ms); }
  /** He falls where he stands. */
  leaves(rate: number) {
    this.swing = undefined;
    this.fall = { ms: 0, rate, x: 0, y: 0, at: this.root.position.clone(), own: true };
    this.requestRender();
  }

  private show(frame: string) {
    if (this.frame === frame) return;
    this.frame = frame;
    this.readPlace();
  }
  /** Read the place of his picture on the sheet that is there now. */
  readPlace() {
    const [x,y,w,h] = placeOf(this.frame, this.stage.standIn), { width, height } = this.stage.texture.image as Sheet;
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
    this.player?.ready(ready, this.reducedMotion);
    if (ready) this.stage.wake();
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
    // A living figure lands in his own drawing.
    if (!this.reducedMotion && !this.player) { this.settle = 90 + 28 * strength; this.requestRender(); }
  }

  override triggerDefeat(...args: Parameters<AnimatedPaperPiece['triggerDefeat']>) {
    if (!this.reducedMotion) {
      // A drawn blow lands from the side, whichever way the piece came. A shot follows its own line.
      const [, dx, dz, life = 600] = args, { blow } = this.stage, long = Math.hypot(dx, dz) || 1;
      this.fall = { ms: 0, rate: Math.max(1, (FLASH_MS + BREAK_MS) / life), x: blow ?? dx / long, y: blow ? 0 : -dz / long, at: this.root.position.clone() };
      if (this.role?.as !== 'taken') this.player?.fall(this.fall.rate);
      const { character, army } = this.currentBank!;
      if (character === 'queen') this.stage.powers.queenLost(this, Math.sign(this.fall.x) || 1, `queen-${army}-0`, !!this.player);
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
    const swing = this.swing, playing = this.lives(dt);
    if (!swing) return moving || acting || climbs || !!from || this.jump !== undefined || this.settle > 0 || playing;
    swing.time += dt * 1000;
    if (swing.landed && swing.time >= swing.follow && this.arrived(swing)) { const { fights } = this; this.swing = this.fights = undefined; this.player?.settle(fights && fights.next * fights.pace); this.drawn = ''; }
    if (!this.player?.blowing || this.stirs()) this.requestRender();
    return true;
  }
  /** A living figure stands on the taken square before the game has brought him there by a frame or two: he waits for it. */
  private arrived({ to, stationary, time, follow }: Swing) {
    return !this.player?.blowing || stationary || time > follow + 400 || Math.hypot(this.root.position.x - to.x, this.root.position.z - to.z) < TILE_SIZE * .03;
  }
  /** Time for his own movement. A settling cloak or a fall draws the figures again, not the ground. */
  private lives(dt: number): boolean {
    const { player } = this;
    if (!player?.busy) return false;
    const falls = player.falling;
    player.update(dt * 1000);
    if (falls) {
      // The game hides a taken figure when its own time is over.
      this.root.visible = true;
      if (!player.falling) { this.root.visible = false; this.requestRender(); this.gone?.(); return false; }
    }
    if (!this.swing && !player.walking && this.stirs()) this.stage.breathe();
    return player.busy;
  }
  /** His drawing or his place is another one than at the last look. The drawings change 30 times a second, not with every frame. */
  stirs(along = 0): boolean {
    const p = this.player!.pose(), now = p ? `${p.cell} ${p.x} ${p.y} ${p.near} ${p.on} ${p.bound} ${p.white} ${Math.floor(p.gone * 8)} ${along}` : '';
    if (now === this.drawn) return false;
    this.drawn = now;
    return true;
  }

  projectFeet() {
    const { stage, stamp, uniforms: u, swing, fall, act, player } = this;
    stage.project();
    const { scene, zoom, scratch } = stage, { width, height } = scene.canvas;
    const bank = this.currentBank!;
    // The paper body flies off its square. The drawn one breaks up where it was hit.
    const foot = stamp.foot.copy(fall?.at ?? this.root.position);
    let side = this.direction, hop = 0;
    const pose = act && crownPose(act.kind, bank.character, bank.army, act.ms, frame => frame in cells), reign = this.reign(), part = this.role?.act, met = !reign && this.player && part?.cell !== undefined && !this.lyingFaceDown && !this.down ? part : undefined;
    const live: CastPose | undefined = reign ?? (met ? { cell: met.cell!, x: 0, y: met.up, near: 0, on: 0, white: met.white, gone: met.gone } : this.alive(!!pose)), from = met?.meet ? this.meets! : this.art;
    if (met) {
      const { at, near, bound } = this.role!;
      this.show(`${bank.character}-${bank.army}-0`);
      if (at) { scratch.copy(at); hop = bound * Math.min(1, foot.distanceTo(scratch) / TILE_SIZE) * 14; scratch.x += met.x * zoom * stage.unit(scratch); foot.lerp(scratch, near); }
      else foot.x += met.x * zoom * stage.unit(foot);
    } else if (swing) {
      const { key, landed, time, lead, follow, to } = swing;
      const span = landed ? follow : lead;
      const frame = swingFrame(key, time, span, landed);
      this.show(`${key}-attack-${bank.army}-${frame}`);
      side = this.faced = swing.mirror;
      if (!swing.stationary) {
        const t = time / Math.max(1, span);
        const beside = live ? player!.reach ?? pitch : attacks[key].reach, reach = beside * zoom * stage.unit(to);
        const step = live ? live.on : landed ? THREE.MathUtils.smoothstep(t,.32,1) : 0;
        scratch.copy(to);
        scratch.x -= swing.side * reach * (1-step);
        scratch.z += swing.offsetZ * TILE_SIZE * (1-step);
        if (live) foot.y = to.y; // his own drawing leaves the ground, not his foot
        scratch.y = foot.y;
        // A jump to the side only when he does not stand there already.
        if (live?.bound) hop = live.bound * Math.min(1, foot.distanceTo(scratch) / TILE_SIZE - .15) * 14;
        foot.lerp(scratch, live ? live.near : landed ? 1 : THREE.MathUtils.smoothstep(t,.1,.98));
      }
    } else {
      if (live && player!.landing) side = this.faced;
      const low = fall ? Number(fall.ms > FLASH_MS) : this.reducedMotion || this.down ? 0 : this.stepping ?? (this.settle ? 1 : breath(stage.beat, this.index));
      this.show(pose ? pose.frame : this.U.uReady.value && !fall && !this.down ? this.poised : `${bank.character}-${bank.army}-${low}`);
      scratch.copy(this.hingeGroup.position).applyQuaternion(this.hingeGroup.parent!.quaternion);
      if (!fall) foot.addScaledVector(scratch, this.root.scale.x);
      if (this.from && !fall && this.stepping === undefined) { const { x, z, ms } = this.from, left = ms < POSE ? .6 : .2; foot.x += (x - foot.x) * left; foot.z += (z - foot.z) * left; }
    }
    // His own drawing: the way it looks, and the small moves of its foot beside the way of the game.
    const turn = this.art?.art.sheet.mirror ? -1 : 1;
    let look = side * turn;
    if (part) {
      if (part.face) { look = part.face; side = look * turn; }
      if (!met) { foot.x += part.x * zoom * stage.unit(foot); hop += part.up; }
      if (part.y) foot.z -= part.y * zoom / this.steep(foot);
    }
    if (live && !met) {
      const push = fall && player!.falling ? fall.x : player!.taking ? this.pushed : 0, way = push && player!.push(fall ? 'fall' : 'hit');
      if (way && Math.abs(push) > .3) side = (look = Math.sign(push) * way) * turn;
      foot.x += live.x * look * zoom * stage.unit(foot);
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
    const still = placeOf(this.frame, stage.standIn), [,,w,h,pivot,below = 0] = live ? from!.art.sheet.cells[live.cell] : still;
    const down = Number(this.down);
    const flash = fall ? Math.min(1, fall.ms / FLASH_MS) : 0, broken = fall ? THREE.MathUtils.clamp((fall.ms - FLASH_MS) / BREAK_MS, 0, 1) : 0;
    u.white.value = Number(live ? live.white : !!fall && flash < 1 || !!pose?.white);
    u.gone.value = Math.floor((live ? live.gone : broken) * 8);
    const stand = THREE.MathUtils.clamp(this.hingeP,0,1);
    // A paper card starts a game face down on its tile. A drawn figure has no back,
    // so it comes up through the stone, upright. Its foot line hides what is still below.
    const rising = this.lyingFaceDown, sunk = rising ? Math.round(h*(1-stand)*zoom) : 0;
    const anchor = scratch.copy(foot).applyMatrix4(scene.boardGroup.matrixWorld);
    u.origin.value.set(anchor.x,anchor.y,anchor.z,world);
    u.opacity.value = THREE.MathUtils.clamp(live && fall ? Number(live.gone < 1) : fall ? Number(broken < 1) : this.cardMats[0].opacity * (rising ? 1 : stand),0,1);
    const p = scratch.copy(foot).applyMatrix4(stage.transform);
    // Whole art pixels share the lattice of the drawn ground, which counts from the lower left corner.
    const cell = Number.isInteger(zoom) ? zoom : 1;
    let x = Math.round((p.x+1)*width/2/cell)*cell, y = Math.round((p.y+1)*height/2/cell)*cell;
    if (!swing && !fall) y += (this.aloft + (this.jump === undefined || this.jump < 0 ? 0 : this.jump < POSE ? 5 : 2)) * zoom;
    if (live) y += Math.round((live.y + Math.max(0, hop))*zoom);
    else if (fall) { x += Math.round((5*flash + 4*broken)*fall.x*zoom); y += Math.round((3*flash*fall.y + 3*broken)*zoom); }
    const px = down ? h/2 : (live ? look : side) < 0 ? w-pivot : pivot, thin = part?.thin ?? 1;
    const left = x-Math.round(px*thin*zoom), bottom = y-Math.round((down ? 0 : below)*zoom);
    const right = x+Math.round(((down ? h : w)-px)*thin*zoom);
    const top = Math.max(bottom, y+Math.round((down ? w : h-below)*zoom)-sunk);
    u.rect.value.set(2*left/width-1,2*bottom/height-1,2*(right-left)/width,2*(top-bottom)/height);
    this.outline.copy(u.rect.value);
    if (live) {
      // The finger keeps the approved outline.
      const [,,sw,sh,sp,sb = 0] = still, own = side < 0 ? sw-sp : sp;
      this.outline.x += 2*(Math.round(px*zoom)-Math.round(own*zoom))/width; this.outline.z = 2*Math.round(sw*zoom)/width;
      this.outline.y += 2*(Math.round(below*zoom)-Math.round(sb*zoom))/height; this.outline.w = 2*Math.round(sh*zoom)/height;
      const [cx, cy] = from!.art.sheet.cells[live.cell];
      u.cell.value.set(cx,cy,w,h);
    } else if (player) { const [cx,cy] = still; u.cell.value.set(cx,cy,w,h); }
    if (u.row) { u.row.value = live ? Number(bank.army !== 'white') : -1; u.thin!.value = thin; if (live) { u.numbers!.value = from!.numbers; u.colours!.value = from!.colours; } }
    // A living figure falls behind the one who takes his square.
    this.cardMesh.renderOrder = met && this.role!.as === 'taken' ? met.order > 0 ? 3.6 : 2.95 : swing || met && this.role!.as === 'winner' ? 3.5 : live && fall && !fall.own ? 2.95 : 3;
    u.depth.value = p.z - (swing ? .0015 : .00055);
    this.turned = side;
    u.pin.value.set(x,y-sunk,zoom,live ? look : side);
    u.pivot.value.set(down ? (down > 0 ? w : 0) : pivot,h-below,down,down ? h/2 : 0);
    stamp.stride = world * bank.bodyHeightPx * side / 100;
    // Some sheets draw the crown that falls.
    this.placeCrown(x, y, p.z, reign && !(act!.kind === 'fall' && player!.sheet.marks.lose?.crownOff !== undefined) ? undefined : pose?.crown);
    return stamp;
  }

  /** His shade goes with him when he breaks up, or up (PixelScenes.ts, `ascent`: from 200 to 560 ms). */
  override get footOpacity(): number { const { role, player } = this; return role?.as === 'taken' ? 1 - role.act.gone : player?.falling ? this.fall?.own ? THREE.MathUtils.clamp((500 - this.fall.ms) / 300, 0, 1) : 1 - player.pose()!.gone : super.footOpacity; }
  /** How many device pixels lower a foot is for one step towards the camera. */
  private steep(p: THREE.Vector3): number {
    const m = this.stage.transform.elements, w = m[3]*p.x + m[7]*p.y + m[11]*p.z + m[15], y = (m[1]*p.x + m[5]*p.y + m[9]*p.z + m[13]) / w;
    return Math.max(.01, Math.abs((m[9] - y*m[11]) / w * this.stage.scene.canvas.height / 2));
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
