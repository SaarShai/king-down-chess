import * as THREE from 'three';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { pixelSheet, placeOf, type Sheet } from '../pixel/PixelBoardSheet';
import { AnimatedPaperPiece, FOOT_OFFSET_Z, maskGap, type AnimatedPaperPieceOptions, type PickMask, type SpriteTextureCache } from './AnimatedPaperPiece';
import type { PaperBoardScene } from './PaperBoardScene';
import type { PaperMarks } from './PaperMarks';
import type { Sole } from './FootLight';
import { BOARD_Y, TILE_SIZE, squareToWorld, worldToSquare, type PaperPieceHandle } from './types';
import type { DrawnStrike, PixelPart, PixelPose, PixelSprite, PixelStage } from './PixelStage';
import { PIECE_CHOREOGRAPHY } from './PaperCombat';
import { closeOn } from './PixelClose';
import { blockOf, PixelCourt, type Broken } from './PixelCourt';
import { fireAsked } from './PixelFire';
import { PixelInk } from './PixelInk';
import { PixelPowers, type Cast, type Filmed, type Quake } from './PixelPowers';
import { PixelRoute } from './PixelRoute';
import { PixelShadow } from './PixelShadow';
import { QueenFall } from './PixelQueen';
import { PixelDust, PixelStrike, type Fighter } from './PixelStrike';
import { atlasPoint } from './PixelPoints';
import { atlasSprite } from './PixelSprite';
import { attackPose, attacks, attackSide, cells, facing, fitRanks, freeSide, onePixel, pitch, soles, stance, stepOf, swingFrame, wholeZoom, type Stand } from './PixelGrid';
import { gridStyle } from '../onepixel/load';
import { landLight, landUniforms } from '../lands/light';
import { LIFT } from '../lands/signs';
import { goldNow, stoneShift, waitInStone } from '../lands/stone';
import { ACT_MS, CROWN_OFF_MS, FALLEN_MS, HELD, KNEEL_MS, crownPose, type CrownAct, type CrownPose } from './PixelKneel';
import { paintedAsked } from '../pixel/cast/painted';
import { living, queen } from '../pixel/cast/switch';
import { colorOf, type Move, type Position } from '../../rules/engine';
import { RookRuns } from '../pixel/cast/rook';
import type { CastPlayer, CastPose } from '../pixel/cast/clips';
import { oval, type EndingKind } from '../pixel/cast/endings';
import { arm, armShade } from '../pixel/cast/arm';
import { CardFilm, cardFilm, rankOf, THROWN } from '../pixel/cast/card-films';
import { partsOf } from '../pixel/cast/quake-ground';
import { Film, filmFor, marksOf, RISES, turned, twoWays, WHOLE, type FilmAct, type Ground } from '../pixel/cast/films';
import type { CastFigure, CastTextures, Finale, PixelCast } from './PixelCast';
import type { Bout, CardPart, Meeting, Role, Shot } from './PixelMeet';

const sheet = 'pixel:figures';
/** The attacks of the pieces themselves. A power or a card has its own picture. */
const own = new Set([...Object.values(PIECE_CHOREOGRAPHY).map(c => c.strikeVfx as string), 'beast-maul-2', 'beast-maul-3']);
/** A captured figure flashes white, then breaks into its pixels. */
const FLASH_MS = 90, BREAK_MS = 300;
type Still = RuntimeBank & { planted?: Sole[] };
/** The film that a capture gets, before the figure is on his place for it. `whole`: it brings him there from any square. */
export interface Choice { name: string; art: CastTextures; whole: boolean; enters: boolean; leaves: boolean }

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
uniform float uReady, uFlash, uTintAmount, opacity, white, gone, dim, halo;
#ifdef FIRE
uniform vec3 fire;
#endif
uniform vec3 uFlashColor, uTint;
${landUniforms}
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
bool body(vec2 t) { return all(greaterThanEqual(t,vec2(0.))) && all(lessThan(t,cell.zw)) && art(ivec2(cell.xy + t)).a >= .5; }
void main() {
  vec2 q = (gl_FragCoord.xy - pin.xy) / pin.z;
  if (pivot.z != 0.) q = vec2(-pivot.z*q.y, pivot.z*q.x + pivot.w);
#ifdef LIVING
  ${onePixel ? 'if (thin != 1.) q.x = floor(q.x) + .5; // whole columns, also on the screen\n  ' : ''}q.x /= thin; // in the middle of a turn: whole columns are left out
#endif
  // Break exact half-pixel ties in one direction on every GPU.
  vec2 t = floor(vec2(q.x * pin.w, -q.y) + pivot.xy + .0001);
  if (halo > .5 && !body(t)) {
    // The piece in your hand before the match: three lines of light, one dot each, round all of him.
    int near = 4;
    for (int y = -3; y < 4; y++) for (int x = -3; x < 4; x++) if (max(abs(x),abs(y)) < near && body(t + vec2(x,y))) near = max(abs(x),abs(y));
    if (near > 3) discard;
    gl_FragColor = vec4(near == 1 ? vec3(1.,.988,.792) : near == 2 ? vec3(1.,.678,.208) : vec3(.255,.09,.165), opacity);
    return;
  }
  if (any(lessThan(t,vec2(0.))) || any(greaterThanEqual(t,cell.zw))) discard;
  vec4 texel = art(ivec2(cell.xy + t));
  if (texel.a < .5) discard;
  if (gone > 0. && grid[(int(t.y)%4)*4+int(t.x)%4] < gone*2.) discard;
  float sun = (t.x/cell.z - .5)*pin.w + .5 - t.y/cell.w*.43;
  vec3 lit = texel.rgb * (uLand > .5 ? mix(uLandCool,uLandWarm,clamp(sun+.19,0.,1.)) : mix(vec3(.934,.958,1.),vec3(1.07,1.016,.957),clamp(sun+.19,0.,1.)));
  // Only the existing upper-right edge catches sunlight. Keep the dark outer ink.
  vec2 toSun = vec2(pin.w,-1.);
  float glint = sky(t + toSun*2.) * (1. - sky(t + toSun)) * smoothstep(-.22,.74,sun);
  lit += (uLand > .5 ? uLandRim : vec3(.245,.139,.035))*glint;
  lit = mix(lit, uTint, uTintAmount);
  lit = mix(lit, uFlashColor, clamp(uFlash*.62,0.,.72));
  lit *= (1. + .1*uReady) * (1. - dim);
  // The dark outline stays, so a struck figure keeps its shape.
  if (white > .5 && dot(texel.rgb,vec3(.3,.59,.11)) > .17) lit = vec3(1.,.98,.925);
#ifdef FIRE
  // Fire beside him (PixelFire.ts). His dark lines stay; a dot is warm where he is open to the fire within a few dots, less with each step up (or down, for a fire behind his head).
  float luma = dot(texel.rgb,vec3(.3,.59,.11));
  if (fire.z > .5 && luma > .13) {
    int step = 0;
    float uneven = float(int(t.x)/3%2)*2.;
    for (int i = 0; i < 3; i++) if ((int(fire.x + .5) >> i & 1) == 1) {
      vec2 way = i == 2 ? vec2(0.,-1.) : vec2((i == 0 ? -1. : 1.)*sign(pin.w),0.);
      int open = 0;
      for (int k = 0; k < 4; k++) if (sky(t + way*float(k == 0 ? 6 : 5 - k)) > .5) open++;
      step = max(step, min(open, int(fire.z + .5) - int(((i == 2 ? t.y : cell.w - 1. - t.y) + uneven)*fire.z/fire.y)));
    }
    // On a dark dot less, so dark armour stays dark; but it takes the blue out, else blue steel turns grey.
    float warm = step <= 0 ? 0. : (step == 1 ? .26 : step == 2 ? .48 : step == 3 ? .6 : .7)*(luma < .45 ? .72 : 1.);
    lit = lit*(vec3(1.) - warm*(luma < .45 ? vec3(.7,1.,1.8) : vec3(.95))) + (step < 3 ? vec3(1.,.5,.13) : vec3(1.,.64,.2))*warm;
  }
#endif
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
  /** Under the figures: the pieces of a lost Queen. */
  private readonly under: PixelInk;
  private readonly shadows: PixelInk;
  private shadowRoom: number[] = [];
  /** Under them too: the arrow of the last move. */
  private readonly route?: PixelRoute;
  private grief?: { fall: QueenFall; at: THREE.Vector3; king?: THREE.Vector3; off: () => void };
  readonly powers: PixelPowers;
  private readonly stone: PixelCourt;
  private readonly strikes = new Set<PixelStrike>();
  private readonly dusts = new Set<PixelDust>();
  private cast?: PixelCast;
  private frozen = new Set<number>();
  /** He has a painted fall, and the one who hits him no living blow yet: he falls as before. */
  plain?: AnimatedPaperPiece;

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
    this.under = new PixelInk(tex, scene.canvas, 2.94);
    // The court stays cached while a pose changes. One batch below the route and all figures.
    this.shadows = new PixelInk(tex, scene.canvas, 2.91, undefined, 64 * 128);
    this.shadows.mesh.name = 'kd-pixel-shadows';
    scene.scene.add(this.ink.mesh, this.under.mesh, this.shadows.mesh);
    this.powers = new PixelPowers(this);
    this.stone = new PixelCourt(scene, () => { this.project(); return this.zoom; });
    if (paintedAsked()) scene.scene.add((this.route = new PixelRoute(scene.canvas, () => scene.requestRender())).mesh);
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
    void import('./PixelCast').then(({ PixelCast, paintEarly }) => {
      if (this.gone || this.cast) return;
      const { scene } = this;
      if (!scene.reducedMotion) for (const name of new Set([...this.figures].map(figure => figure.castName))) paintEarly(name);
      this.cast = new PixelCast({ figures: this.figures, active: () => this.active() && !scene.paused, still: () => scene.reducedMotion, phone: () => scene.isPhone, idleAllowed: () => !!this.idleAllowed?.(), hurried: () => !!this.hurried?.(), promotes: () => this.promotes?.() ?? '', powers: () => this.powers.names(), breathe: source => this.stone.breathe(source), tick: run => scene.registerTick(run), upload: t => scene.renderer.initTexture(t) });
      for (const figure of this.figures) this.cast.add(figure);
    }).catch(() => {});
  }
  /** The player has no time for a quiet moment: his clock runs low (the page says so). */
  hurried?: () => boolean;
  idleAllowed?: () => boolean;
  hush() { this.cast?.hush(); }
  promotes?: () => string;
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
    if (this.route) renderer.compile(this.route.mesh, camera, scene); // the arrow of the first move, for the same reason
    const ink = marks.root.getObjectByName('ink-sheet') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
    if (ink?.material.map) renderer.initTexture(ink.material.map);
    this.figures.values().next().value?.requestRender();
    if (living) void this.settled.then(() => this.enliven());
  }

  /** Two living figures meet: the pair has its own way (PixelMeet.ts). Undefined: the capture plays as before. */
  meet(bout: Omit<Bout, 'winner' | 'taken' | 'side' | 'stand' | 'shot' | 'room'> & { shot?: Shot & { stand?: Bout['stand'] & { who?: Figure } } }, p: AnimatedPaperPiece, target: AnimatedPaperPiece): Meeting | undefined {
    const { meet } = this.cast ?? {}; if (!meet || !(p instanceof Figure) || !(target instanceof Figure) || target.reducedMotion) return;
    const from = p.root.position, to = target.root.position, pose = attackPose(p.currentBank!.character, from.x / TILE_SIZE, to.x / TILE_SIZE, to.z - from.z, bout.home, bout.push);
    const { shot } = bout, stand = shot ? shot.stand : pose && !bout.home && !bout.push ? this.stands(p, target) : undefined;
    const foot = this.spot(to.clone().setY(BOARD_Y)).x, room = { left: foot, right: Math.floor(this.width / this.zoom) - foot };
    const now = pose && meet.open({ ...bout, room, winner: p, taken: target, side: shot?.film.take.side ?? stand?.side ?? pose.side, stand });
    // A story without a blow, or with a blow on another square, has no star on this one.
    if (now && (shot || now.instead || now.script.hit || now.script.silent)) for (const strike of this.strikes) if (strike.victim === target) { strike.quiet = true; strike.filmed = !!shot; }
    return now;
  }
  /** A painted blow and today's never mix in one capture: she strikes in her painted way only when the one she hits can fall in his own. */
  /** His own painted blow brings him to the middle of the square on his feet: nothing lands there. */
  treads(p: AnimatedPaperPiece, target: AnimatedPaperPiece, turn = 0) { return !!this.paints(p, target, turn); }
  private paints(p: AnimatedPaperPiece, target: AnimatedPaperPiece | undefined, turn = 0) { return p instanceof Figure && target instanceof Figure && target.player ? p.player?.painted(turn) : undefined; }
  /** The time to the contact that a painted blow brings, at the normal pace. Undefined: the game has its own. */
  windup(p: AnimatedPaperPiece, target: AnimatedPaperPiece | undefined, turn: number): number | undefined { return this.paints(p, target, turn)?.windup; }
  /** What each figure with two ways did last in this match, and which film a capture had: a replay shows the same one. */
  private readonly ways = new Map<string, string>(); private readonly shown = new Map<string, string>(); private bites: string[] = []; /** the last blow went to the right (1) or to the left */ private lastSide = 1;
  /** The approved film for a capture. `dx`, `dy`: squares to the right and up the screen. Undefined: none, or its sheet is not here, and he strikes as he does without. */
  film(p: AnimatedPaperPiece, target: AnimatedPaperPiece, q: { ply: number; from: number; square: number; flipped: boolean; turn: number; first: boolean; next?: AnimatedPaperPiece; last?: Choice }): Choice | undefined {
    if (!this.cast?.meet || !(p instanceof Figure) || !(target instanceof Figure) || target.reducedMotion || !target.free) return;
    const by = p.castName, taken = target.castName, turn = q.flipped ? -1 : 1, dx = ((q.square & 7) - (q.from & 7)) * turn, dy = ((q.square >> 3) - (q.from >> 3)) * turn, key = `${q.ply} ${q.from} ${q.square} ${by} ${taken}`, own = `${by} ${p.pieceCode}`;
    if (q.first) this.bites = [];
    let name = this.shown.get(key);
    if (name === undefined) { const two = twoWays(by, taken, dx, dy), one = filmFor(by, taken, dx, dy, q.turn, false, this.bites) ?? ''; name = two && this.ways.get(own) === one ? filmFor(by, taken, dx, dy, q.turn, true, this.bites) ?? '' : one; }
    const art = name ? this.cast.film(name) : undefined; if (name && !art) return;
    this.shown.set(key, name); this.ways.set(own, name); if (!art) return;
    this.bites.push(name);
    const next = q.next instanceof Figure && by === 'beast' ? this.cast.film(filmFor(by, q.next.castName, 1, 0, q.turn + 1, false, this.bites)!) : undefined, joins = (sheet?: CastTextures) => (sheet?.art.sheet.marks as { film?: Record<string, { enter?: number }> } | undefined)?.film?.a.enter !== undefined;
    return { name, art, whole: WHOLE.has(by) || by === 'rook' && !dy, enters: !!q.last?.leaves && joins(art), leaves: joins(next) };
  }
  /** Now he stands where the film begins: how the two squares lie, and from which side he comes. */
  shoot({ art, enters, leaves }: Choice, p: AnimatedPaperPiece, target: AnimatedPaperPiece): Shot & { stand?: Stand & { who?: Figure } } | undefined {
    if (!(p instanceof Figure) || !(target instanceof Figure)) return;
    const from = p.root.position.clone().setY(BOARD_Y), to = target.root.position.clone().setY(BOARD_Y), a = this.spot(from), b = this.spot(to), dx = to.x - from.x, needs = Film.needs(art.art.sheet), stand = needs && this.stands(p, target, needs);
    const side = stand?.side ?? (Math.abs(dx) > .1 * TILE_SIZE ? Math.sign(dx) : attackSide(from.x / TILE_SIZE, to.x / TILE_SIZE, facing(p.castName) < 0));
    this.lastSide = side;
    const next = this.spot(this.scratch.copy(to).setX(to.x + TILE_SIZE).clone()), row = this.spot(this.scratch.copy(to).setZ(to.z - TILE_SIZE).clone());
    const ground: Ground = { x: b.x - a.x, up: b.y - a.y, square: next.x - b.x, row: Math.abs(row.y - b.y) };
    return { film: new Film(art.art.sheet, { by: p.castName, taken: target.castName, side, round: !!stand?.round, low: !!stand?.low, enters, leaves }), art, ground, from, stand };
  }
  /** The approved film of a card or a power begins. The figures that were drawn for it play on one clock; the board brings them to their squares meanwhile. */
  films(c: Cast, pace: number): Filmed | undefined {
    const { me, other } = c, { meet } = this.cast ?? {}, { scene } = this; if (!meet || !(me instanceof Figure) || !me.player || me.reducedMotion || other && !(other instanceof Figure && other.player)) return;
    const turn = scene.flipped ? -1 : 1, dx = ((c.to & 7) - (c.from & 7)) * turn, dy = ((c.to >> 3) - (c.from >> 3)) * turn, steps = Math.max(Math.abs(dx), Math.abs(dy)), one = (c.to - c.from) / steps;
    const between = Number.isInteger(one) ? Array.from({ length: steps - 1 }, (_, i) => scene.getPiece(c.from + one * (i + 1))).filter(p => p instanceof Figure) : [];
    const choice = cardFilm({ id: c.id, index: c.index, by: me.castName, other: other?.castName, dx, dy, takes: c.move.captures.length, over: between.map(p => p.castName), at: between.length ? Math.max(Math.abs((between[0].square & 7) - (c.from & 7)), Math.abs((between[0].square >> 3) - (c.from >> 3))) / steps : undefined }), art = choice && this.cast!.card(choice.name); if (!art) return;
    const mine = choice.me ?? 'a', film = new CardFilm(art.art.sheet, mine === 'a' ? Math.sign(dx) || me.looks : -Math.sign(dx) || other!.looks), ground = (sq: number) => { const { x, z } = squareToWorld(sq, scene.flipped); return new THREE.Vector3(x, BOARD_Y, z + FOOT_OFFSET_Z); };
    const from = ground(c.from), to = ground(c.to), a = this.spot(from), b = this.spot(to), way = { x: b.x - a.x, up: b.y - a.y }, still = { x: 0, up: 0 };
    const parts: CardPart[] = [{ figure: me, clip: mine, way, to, rank: rankOf(mine), foot: from }];
    if (choice.other && other instanceof Figure) parts.push({ figure: other, clip: choice.other, way: { x: -way.x, up: -way.up }, to: from, rank: rankOf(choice.other), foot: to });
    if (choice.under && between[0].player && between[0].free && !between[0].role) parts.push({ figure: between[0], clip: choice.under, way: still, foot: between[0].root.position.clone() });
    meet.carry(film, art, parts, pace);
    const middle = between[0]?.root.position.clone() ?? from;
    // The spark for her heel was drawn from the hand of the Flame King, who stands behind her. From another place it does not come.
    const lord = c.hand instanceof Figure && c.hand.castName === 'king-flame' && c.hand.square === c.from - one ? c.hand.root.position.clone() : undefined;
    return { film, blocks: cell => art.blocks(cell, 'white'), foot: (on, t) => {
      if (on === 'king' && !lord) return; const part = parts.find(p => p.clip === on), at = part?.foot ?? (on === 'to' ? to : on === 'over' ? middle : on === 'king' ? lord! : from), { x, y } = this.pixelAt(this.scratch.copy(at)); if (!part) return { x, y, at };
      const act = film.act(on, t, part.way, 3), { zoom } = this, floor = at.clone(); this.under_(floor, x + act.floorX * zoom, y + act.floorY * zoom); return { x: x + act.x * zoom, y: y + act.y * zoom, at: floor };
    } };
  }
  /** The approved film of the Earthquake begins. The stone breaks on the dots of this board. A Pawn and a Bishop fly in their own drawings, everybody else hops as far at the same time, and an Earth King of the other army gives in his knees. */
  quake(before: Position, move: Move, pace: number): Quake | undefined {
    const { scene } = this, art = this.cast?.card('quake'), { meet } = this.cast ?? {}; if (!art || !meet || scene.reducedMotion || !move.pushes) return;
    const { sheet } = art.art, films = [-1, 1].map(side => new CardFilm(sheet, side, 'bishop')), of = (side: number) => films[side < 0 ? 0 : 1], film = of(1), flip = scene.flipped ? 7 : 0, at = (sq: number) => ({ column: (sq & 7) ^ flip, row: 7 - (sq >> 3) ^ flip });
    const ground = (sq: number) => { const { x, z } = squareToWorld(sq, scene.flipped); return new THREE.Vector3(x, BOARD_Y, z + FOOT_OFFSET_Z); }, middle = at(move.to), parts: CardPart[] = [], feet: Record<string, THREE.Vector3[]> = { centre: [ground(move.to)], pawn: [], bishop: [] }, flies = new Map<number, number>();
    const free = (p: unknown): p is Figure => p instanceof Figure && !!p.player && p.free && !p.role && !p.reducedMotion;
    for (const { from, to } of move.pushes) {
      const p = scene.getPiece(from), dx = at(to).column - at(from).column, start = ground(from), end = ground(to), throws = free(p) ? THROWN[p.castName] : undefined, clip = throws && free(p) ? p.castName : undefined;
      if (clip && free(p)) { const a = this.spot(start), b = this.spot(end), own = of(throws! * Math.sign(dx) || p.looks); parts.push({ figure: p, clip, way: { x: b.x - a.x, up: b.y - a.y }, foot: start, to: end, rank: rankOf('a'), film: own }); flies.set(from, own.stands(clip)); }
      const kind = clip ?? 'pawn'; feet[kind].push(end);
    }
    for (let sq = 0; sq < 64; sq++) {
      const p = scene.getPiece(sq), { column, row } = at(sq); if (Math.max(Math.abs(column - middle.column), Math.abs(row - middle.row)) !== 1 || !free(p) || p.castName !== 'king-mud' || colorOf(p.pieceCode) === before.turn) continue;
      parts.push({ figure: p, clip: colorOf(p.pieceCode) ? 'king-black' : 'king', way: { x: 0, up: 0 }, foot: p.root.position.clone(), film: of(Math.sign(middle.column - column) || p.looks) });
    }
    const ahead = this.ahead, broken = ahead?.move === move && ahead.seen === this.seen() ? ahead.broken : this.breakFor(before, move); if (parts.length) meet.carry(film, art, parts, pace);
    const lands = film.stands('pawn'), leaves = 400 / 3;
    return { film, broken, blocks: cell => art.blocks(cell, 'white').map(([x, y, w, h, colour]) => [x, y, w, h, broken.stones[colour.toLowerCase()] ?? colour] as const), feet: on => (feet[on] ?? []).map(at => ({ ...this.pixelAt(this.scratch.copy(at)), at })),
      way: square => { const ms = flies.get(square); return ms ? { delay: 0, hop: 0, ms } : { delay: leaves, hop: .42 * TILE_SIZE, ms: lands - leaves }; } };
  }
  /** The stone of a move that comes, cut before it is seen. */
  private ahead?: { move: Move; seen: string; broken: Broken };
  private seen(): string { this.project(); return `${this.width} ${this.height} ${this.transform.elements.join()}`; }
  private breakFor(before: Position, move: Move): Broken {
    this.project(); const { sheet } = this.cast!.card('quake')!.art, flip = this.scene.flipped ? 7 : 0, at = (sq: number) => ({ column: (sq & 7) ^ flip, row: 7 - (sq >> 3) ^ flip }), film = new CardFilm(sheet, 1, 'bishop'), { column, row } = at(move.to);
    const sinks = move.pushes!.map(({ from, to }) => { const p = this.scene.getPiece(from), who = p instanceof Figure && THROWN[p.castName] ? p.castName : 'pawn'; return { ...at(to), at: Math.round(film.stands(who) * .03) }; });
    return this.stone.quake(this.transform, partsOf(this.cast!.card('quake')!.art), column, row, !((move.to & 7) + (move.to >> 3) & 1), !before.board[move.to], sinks);
  }
  /** The card of this move still flies: cut the stone for some ms. True: nothing is left to do. */
  foresee(before: Position, move: Move, ms: number): boolean {
    if (!move.pushes?.length || !this.cast?.card('quake') || this.scene.reducedMotion) return true; const seen = this.seen();
    if (this.ahead?.move !== move || this.ahead.seen !== seen) this.ahead = { move, seen, broken: this.breakFor(before, move) }; return this.ahead.broken.ground.prepare(ms);
  }
  breaks(broken?: Broken, ms?: number): void { this.stone.breaks(broken, ms); }
  /** A foot on the board in whole dots of the figures, from the lower left corner of the screen. */
  private spot(at: THREE.Vector3) {
    this.project(); const { zoom } = this, { x, y } = this.pixelAt(this.scratch.copy(at)); return { x: Math.round(x / zoom), y: Math.round(y / zoom) };
  }
  /** Where a foot is on the screen, in device pixels, on the lattice of the figures. */
  pixelAt(foot: THREE.Vector3) {
    foot.z += this.shift(foot.z); const p = foot.applyMatrix4(this.transform), cell = stepOf(this.zoom);
    return { x: Math.round((p.x + 1) * this.width / 2 / cell) * cell, y: Math.round((p.y + 1) * this.height / 2 / cell) * cell };
  }
  /** Every film and sheet that this board asked for is here, or lost. */
  get whole() { return !!this.cast?.whole && [...this.figures].every(f => f.player && f.meets); }
  /** A Pawn becomes the figure `name`: an approved film on one square. Undefined: it is not here. `swap`: from then on nobody of the Pawn is left, and the new one can stand there. */
  rises(p: AnimatedPaperPiece, name: string, pace: number): { swap: number; end: number; hand(next: AnimatedPaperPiece): void } | undefined {
    const art = this.cast?.film(RISES[name]), { meet } = this.cast ?? {}; if (!art || !meet || !(p instanceof Figure) || p.reducedMotion) return;
    // On the right half of the board the film is turned over: he looks to the left there.
    const film = new Film(art.art.sheet, { by: 'pawn', taken: '', side: p.root.position.x > 0 ? -1 : 1 }), play = meet.rise(p, film, art, pace);
    return { swap: film.by.marks.swap!, end: film.by.end, hand: next => { if (next instanceof Figure) play.hand(next); } };
  }
  /** The Paladin gives himself up after his second way (`after`: the film of the capture in this move): he kneels and goes up in the light, as in that film. Undefined: he goes as he does today. In ms, at the normal pace. */
  kneels(p: AnimatedPaperPiece, after: string | undefined, pace: number): { light: number; end: number } | undefined {
    const art = after?.startsWith('paladin-2') ? this.cast?.film('paladin-rise') : undefined, { meet } = this.cast ?? {}; if (!art || !meet || !(p instanceof Figure) || p.reducedMotion) return;
    const film = new Film(art.art.sheet, { by: 'paladin', taken: '', side: this.lastSide }); meet.rise(p, film, art, pace); p.turning = undefined; return { light: 543, end: film.by.end };
  }
  /** Where a painted blow is struck from: beside the one who is hit, where nobody stands. */
  private stands(p: Figure, target: Figure, needs?: { gap: number; behind: number }): Stand & { who?: Figure } | undefined {
    const drawn = needs ? undefined : this.paints(p, target), own = needs ?? (drawn && { gap: p.player!.reachOf(), behind: drawn.behind }); if (!own) return;
    const to = target.root.position, x = to.x / TILE_SIZE, name = p.currentBank!.character;
    const at = (file: number) => [...this.figures].find(f => f !== p && f !== target && f.square >= 0 && Math.abs(f.root.position.x / TILE_SIZE - file) < .3 && Math.abs(f.root.position.z - to.z) < .3 * TILE_SIZE);
    const reach = (f: Figure, way: number) => { const [,, w,, pivot] = cells[`${f.currentBank!.character}-${f.currentBank!.army}-0`]; return way > 0 ? w - pivot : pivot; };
    const stand = freeSide(p.root.position.x / TILE_SIZE, x, facing(name) < 0, own.gap, own.behind, side => {
      const file = x - side, who = at(file), next = who && at(file - side); if (!who) return;
      const away = reach(who, -side), over = Math.abs(file - side) > 3.7 ? pitch / 2 + 8 : pitch - (next ? reach(next, side) : 0); // the frame of the board, or the next one
      return { toward: reach(who, side), away, high: cells[`${who.currentBank!.character}-${who.currentBank!.army}-0`][3], room: who.free && !who.role ? over - away : 0 };
    });
    return { ...stand, who: at(x - stand.side) };
  }
  /** Figures can meet here. */
  get meets() { return !!this.cast?.meet; }
  /** The meeting that plays, for the checks. */
  get meeting() { const { now } = this.cast?.meet ?? {}; return now && { t: now.t, story: now.story?.id }; }
  /** A tap: the endings of the last capture are over. `next`: the next move begins. */
  rest(next = false) { this.tapped = !next; this.acting(); this.grief?.fall.hurry(); this.cast?.meet?.rest(next); this.cast?.hush(); }
  private tapped = false; private acts = false;
  /** While a painted capture ends, the marks of the move wait: over the board and the arrow (data-acting: table-game.css and PixelRoute.ts), and in the stone. They do not wait for a player who taps. */
  private acting(on = !this.tapped && [...this.figures].some(f => f.player?.ending || f.role?.film || f.role?.as === 'taken')) {
    if (on !== this.acts) { this.acts = on; this.scene.canvas.closest?.('[data-engine=papercraft]')?.toggleAttribute?.('data-acting', on); waitInStone(on); }
  }
  /** A new match: every pair can tell its story again. */
  match() { this.cast?.meet?.match(); this.ways.clear(); this.shown.clear(); }
  /** The one who gives mate bows to the king. */
  salute(p: AnimatedPaperPiece, king: AnimatedPaperPiece, pace: number, from = 0) { if (p instanceof Figure && king instanceof Figure) this.cast?.meet?.salute(p, king, pace, from); }
  /** The chosen figure and the friend who protects him nod to each other. */
  greet(p: AnimatedPaperPiece, friend: AnimatedPaperPiece): boolean { return p instanceof Figure && friend instanceof Figure && !!this.cast?.meet?.greet(p, friend); }

  /** The light of the blow is painted in the fall of this one: nothing else shines, and the picture is not held. */
  lit(p: AnimatedPaperPiece): boolean { return p instanceof Figure && !!p.player?.lit && this.plain !== p; }
  swing(p: AnimatedPaperPiece, target: AnimatedPaperPiece, lead: number, follow: number, stationary: boolean, push: boolean, meeting?: Meeting) {
    if (!(p instanceof Figure)) return;
    if (!push && this.lit(target)) for (const strike of this.strikes) if (strike.victim === target as unknown) strike.lit = true;
    this.cast?.meet?.free(p);
    const to = target.root.position.clone(), from = p.root.position;
    const pose = attackPose(p.currentBank!.character, from.x / TILE_SIZE, to.x / TILE_SIZE, to.z - from.z, stationary, push);
    if (!pose) return;
    const him = target instanceof Figure ? target : undefined, stand = meeting ? meeting.bout.stand : stationary || push || !him ? undefined : this.stands(p, him); // one answer for both: somebody can be on his way aside
    p.swing = { ...pose, to, stationary: stationary && !push, lead, follow, landed: false, time: 0 };
    if (stand) Object.assign(p.swing, { side: stand.side, mirror: stand.side * facing(p.currentBank!.character), offsetZ: stand.low ? LOW : 0 });
    if (meeting?.bout.shot) { // The film shows both of them. The board keeps its own clock for the contact and the square.
      const { side } = meeting.bout; Object.assign(p.swing, { side, mirror: side * facing(p.castName) }); this.plain = undefined; p.player?.cancel(); p.fights = undefined; p.faced = p.swing.mirror; p.requestRender(); return;
    }
    // The sheet of one of them is not here yet: then both play as they did before.
    const mixed = !stationary && !push && !him?.player && !!p.player?.painted(); this.plain = !p.player && him?.player?.falls ? him : undefined;
    // A living push goes to the side: up and down the board the Ogre keeps his approved drawings. So does a king whose approved hand throws the power.
    if (p.player && (mixed || /-(?:up|down|cast)$/.test(pose.key) || meeting?.instead || !p.player.strike(lead, follow, p.bite, stationary, push, (meeting?.stay ?? 0) * (meeting?.pace ?? 1) - (meeting?.bout.held ?? 0) * (meeting?.pace ?? 1), stand?.round))) p.player.cancel();
    p.fights = meeting;
    if (stand) p.turnTo((stand.round ? -1 : 1) * p.swing.mirror);
    p.requestRender();
  }
  /** A sole of this figure comes down in a painted walk. The board plays the sound. */
  tread?: (name: string, running?: boolean, contacts?: number) => void;
  private readonly runs = new RookRuns();
  runRook(p: AnimatedPaperPiece, move: Move): boolean {
    return p instanceof Figure && !p.reducedMotion && !p.role?.film && this.runs.choose(p.pieceCode, move, p.player);
  }
  /** So long (ms at the normal pace) a painted walk needs until he stands on the square. Undefined: he has none here, and the game keeps its own time. */
  paces(p: AnimatedPaperPiece, from: number, to: number, running = false): number | undefined {
    return p instanceof Figure && !p.role?.film ? p.player?.paces(Math.max(Math.abs((to & 7) - (from & 7)), Math.abs((to >> 3) - (from >> 3))), running) : undefined;
  }
  /** One moment of a slide. `gait`: he goes on his own feet; a living figure then says how far along he is. */
  stride(p: AnimatedPaperPiece, dx: number, steps: number, progress: number, gait?: Gait): Stride | undefined {
    if (!(p instanceof Figure)) return;
    if (p.role?.film) { p.stepping = undefined; p.direction = 1; return; }
    p.turning = undefined;
    p.direction = progress < 1 ? Math.sign(dx) * facing(p.currentBank!.character) || 1 : 1;
    if (progress < 1) p.faced = p.direction;
    p.stepping = progress < 1 ? Number(Math.abs(Math.sin(Math.PI * steps * progress)) < .3) : undefined;
    if (!gait || !p.player) return;
    // The slide of a blow belongs to the blow, to its last moment: after it he plays the end of his own attack.
    if (p.swing) p.struck = gait;
    if (p.struck === gait) return;
    // One square is a step on the ground, also for a figure that leaps. A longer leap keeps the arc of the game: it may pass over a friend.
    const ground = gait.hop <= .25 || gait.squares === 1, painted = p.player.paces(gait.goes, gait.running) !== undefined, along = p.player.walk(progress, painted ? gait.goes : gait.squares, gait.ms, ground, gait.stops, Math.abs(dx) < .1 * TILE_SIZE, gait.running);
    const contacts = p.player.contacts; if (contacts) this.tread?.(p.castName, gait.running, contacts);
    return along === undefined ? undefined : { along, arc: ground || painted ? 0 : 4 * along * (1 - along), same: !p.stirs(along) && progress < 1 };
  }
  /** A king's own sign on his square: his power leaves his hand, or he sees the check. */
  sign(p: AnimatedPaperPiece, kind: 'power' | 'stamp' | 'check') {
    if (p instanceof Figure && !p.reducedMotion && !p.act && p.player?.act(kind === 'stamp' ? (fireAsked() ? p.player.firewall.clip : 'power') : kind)) p.requestRender();
    if (kind === 'check' && this.grief) { this.grief.king ??= p.root.position.clone(); this.grief.fall.warn(); }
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
    if (p instanceof Figure) this.cast?.meet?.yield(p);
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
    if (p.ends && p.act?.kind === 'fall' && p.act.rate) return Promise.resolve(); // the result came, and he still falls
    let down = false;
    const own = this.cancels;
    const film = p.finale('lose') ?? null, { long, down: lands } = this.falls(p);
    return p.driveFall(long * pace, () => 0, () => 0, u => {
      if (own !== this.cancels) return;   // a new position keeps this figure: he stands there
      p.act = { kind: 'fall', ms: u * long, rate: 0, own: film, goes: 1 / pace };
      if (down || p.act.ms < lands) return;
      down = true;
      landed();
    });
  }
  ending(king: string, kind: EndingKind): Finale | undefined { return this.cast?.ending(king, kind); }
  /** How long the fall of this king is, and when he is on the ground. */
  falls(p: AnimatedPaperPiece): { long: number; down: number } {
    const film = p instanceof Figure ? p.finale('lose')?.film : undefined; return film ? { long: film.end, down: film.down } : { long: FALLEN_MS, down: KNEEL_MS };
  }
  /** The board's close-up of a mated king. It comes with these figures, so a Paper board does not load it. */
  readonly closeOn = closeOn;
  fallen(p: AnimatedPaperPiece, kind: 'fall' | 'yield' = 'fall') {
    if (!(p instanceof Figure) || p.act?.own && p.act.kind === kind && p.act.rate) return;
    if (p.kneels) p.act = { kind, ms: ACT_MS[kind], rate: 0, own: p.act?.kind === kind ? p.act.own : undefined, over: true };
    else p.down = true;
    p.requestRender();
  }
  /** Play one act with the crown on the board's clock. `wait` holds its first picture for that long. */
  perform(p: AnimatedPaperPiece, kind: CrownAct, pace: number, wait = 0) {
    if (!(p instanceof Figure) || !p.kneels || p.act?.own && p.act.kind === kind) return;
    p.act = { kind, ms: -wait / pace, rate: 1 / pace, own: kind === 'cheer' ? p.finale('win') ?? null : undefined };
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
  /** A Queen is captured. A power or a card has its own picture for it, and a story of two figures keeps hers. */
  mourn(p: Figure, way: number): QueenFall | undefined {
    if (!queen.big || p.castName !== 'queen' || ![...this.strikes].some(s => s.victim === p)) return;
    this.calm();
    const { scene } = this, { now } = this.cast?.meet ?? {}, cell = `queen-${p.currentBank!.army}-0`;
    const fall = new QueenFall(cell, way, p.flip, !!now?.story && now.bout.taken === p, this.masks.get(cell)), flipped = scene.flipped;
    const off = scene.registerTick(dt => {
      fall.ms += dt * 1000;
      if (fall.over || scene.flipped !== flipped || scene.reducedMotion) this.calm();
      scene.requestRender();
      return this.grief?.fall === fall;
    });
    this.grief = { fall, at: p.root.position.clone(), off };
    return fall;
  }
  /** The light of day is back. */
  private calm() { this.grief?.off(); this.grief = undefined; this.stone.glow.start(); this.under.mesh.visible = false; }
  /** How dark the board is where this foot stands, in device pixels. */
  dark(x: number, y: number) { const k = 1 / blockOf(this.zoom); return this.stone.glow.on(x * k, y * k); }
  dust(id: string, foot: THREE.Vector3 | undefined): DrawnStrike | undefined {
    if (!foot || id !== 'landing-dust' && id !== 'ogre-shove') return;
    // A living figure that lands here has its dust in its own drawing. A film has none but its own.
    if ([...this.figures].some(f => (f.dusty || f.role?.film) && f.root.position.distanceTo(foot) < TILE_SIZE / 2)) return { draws: () => true, update() {}, end() {} };
    // Some callers give the centre of the square and some the feet on it. The dust lies at the feet.
    const row = Math.floor(foot.z / TILE_SIZE + 4) - 3.5, dust = new PixelDust(foot.clone().setZ(row * TILE_SIZE + FOOT_OFFSET_Z), d => {
      this.dusts.delete(d);
      this.scene.requestRender();
    });
    this.dusts.add(dust);
    return dust;
  }
  paint() {
    this.shadows.start(this.zoom);
    for (const figure of this.figures) if (figure.root.visible) figure.paintShadow(this.shadows);
    this.shadows.finish();
    this.acting();
    this.powers.paint();
    this.route?.paint();
    const meet = this.cast?.meet?.now;
    const { grief } = this;
    const lit = [...this.figures].some(f => f.light); // a film without a blow has no meeting, but light on the stone
    if (!grief && !this.strikes.size && !this.dusts.size && !meet && !this.ink.mesh.visible && !lit && !this.under.mesh.visible) return;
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
    const cell = stepOf(this.zoom), grid = (v: number) => Math.round(v / cell) * cell;
    for (const strike of this.strikes) { const p = strike.at && place(strike.at); strike.paint(this.ink, p && { x: grid(p.x), y: grid(p.y) }); }
    if (meet) this.lost(place, grid);
    if (!grief) this.under.start(this.zoom);
    if (this.cast?.meet) for (const { at, art, army, thing } of this.cast.meet.shots()) {
      const p = place(at), ink = (thing.before || grief ? this.ink : this.under).at(grid(p.x), grid(p.y));
      for (const [x, y, w, h, colour] of art.blocks(thing.cell, army)) if (!thing.gone || ((x * 7 + y * 13) % 8 + 8) % 8 >= thing.gone * 8) ink.block(thing.x + (thing.left ? -x - w : x), thing.y + y, w, h, colour);
    }
    if (this.cast?.meet) for (const { at, art, bolt } of this.cast.meet.bolts()) { // it flies before everybody
      const p = this.pixelAt(this.scratch.copy(at)), ink = this.ink.at(p.x, p.y), blocks = art.blocks(bolt.cell, 'white'); if (!bolt.to) { for (const [x, y, w, h, colour] of blocks) ink.block(bolt.x + (bolt.left ? -x - w : x), bolt.y + y, w, h, colour); continue; }
      const [dx, dy] = bolt.to, long = Math.hypot(dx, dy), left = Math.round(bolt.x + dx * bolt.way), low = Math.round(bolt.y + dy * bolt.way); for (const [x, y, w, h, colour] of turned(blocks, dx / long, dy / long)) ink.block(left + x, low + y, w, h, colour);
    }
    if (!grief) for (const f of this.figures) { // the shade of the Rook's arm, where the shade of his body does not lie
      const shade = f.shade(); if (!shade) continue; const p = this.pixelAt(this.scratch.copy(shade.from)), ink = this.under.at(p.x, p.y);
      for (const [i, n] of shade.half.entries()) if (n && Math.abs(shade.x + i - shade.foot) >= shade.wide) ink.block(shade.left ? -shade.x - i - 1 : shade.x + i, shade.y - n, 1, 2 * n, '#141c3c', 110 / 255);
    }
    if (!grief) for (const f of this.figures) for (const { from, left, x, y, wide } of f.besides()) { // the shade of a crown that fell
      const p = this.pixelAt(this.scratch.copy(from)), ink = this.under.at(p.x, p.y), half = oval(wide), first = x - (half.length >> 1);
      for (const [i, n] of half.entries()) ink.block(left ? -first - i - 1 : first + i, y + 1 - n, 1, 2 * n, '#141c3c', 110 / 255);
    }
    if (!grief && lit) for (const f of this.figures) { // the light that a film draws on the stone, with its own strength for each number
      const { light } = f; if (!light) continue; const p = this.pixelAt(this.scratch.copy(light.from)), ink = this.under.at(p.x, p.y);
      for (const [x, y, w, h, n] of light.art.blocks(light.cell, 'white')) { const [r, g, b, a] = light.codes[parseInt(n.slice(1, 3), 16)]; ink.block(light.left ? -x - w : x, y, w, h, `rgb(${r},${g},${b})`, a / 255); }
    }
    if (!grief) this.under.finish();
    if (grief) {
      const { fall, at } = grief, p = place(at), x = grid(p.x), y = grid(p.y), { glow } = this.stone, k = 1 / blockOf(this.zoom), king = grief.king && place(grief.king);
      glow.start(); fall.shine(glow, x * k, y * k, this.zoom * k, king && { x: king.x * k, y: king.y * k });
      this.under.start(this.zoom); fall.floor(this.under.at(x, y)); this.under.finish();
      fall.air(this.ink.at(x, y));
    }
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
  court(on: boolean) { this.stone.show(on); if (!on) { this.shadows.mesh.visible = false; this.acting(false); this.calm(); this.powers.hide(); if (this.cast?.meet?.now) { this.cast.meet.end(); this.ink.mesh.visible = false; } } }
  private cancels = 0;
  /** `same`: the board shows this position already, so a living figure may end his fall or his landing. `result`: the match is over, and the two kings end
   * their films beside its result: it comes 3 s after a lost match, before the winner has begun. */
  cancel(same = false, result = same) {
    this.cancels++;
    this.powers.skip();
    // A checkmate comes next, or another position: the dark goes fast, but not in one step.
    if (!same) { this.grief?.fall.hurry(true); this.cast?.meet?.end(); }
    for (const p of this.figures) {
      if (same && (p.gone || p.player?.landing && !p.swing)) continue;
      if (result && p.act?.own) { p.act.rate ||= p.act.goes ?? 0; continue; }
      p.down = false;
      p.act = undefined;
      p.swing = undefined;
      p.stepping = undefined;
      p.direction = 1;
      p.settle = 0;
      p.player?.cancel();
      if (!same) p.turning = undefined;
      p.requestRender();
    }
  }
  sprite(layer: 'ground' | 'air' = 'air') {
    return atlasSprite(this.scene, this.texture, () => this.zoom, layer, this.props);
  }
  dispose() {
    this.gone = true; this.acting(false);
    if (onePixel) void gridStyle().then(m => m?.takeOff());
    this.cast?.dispose();
    for (const prop of this.props) prop.dispose();
    this.calm();
    this.ink.dispose();
    this.under.dispose();
    this.shadows.dispose();
    this.route?.dispose();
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
    this.zoom = onePixel ? wholeZoom(zoom) : zoom;
    if (onePixel) void gridStyle().then(m => { if (!this.gone) m?.wear(blockOf(this.zoom)); });
    this.offsets = feet.map((py,i) => (py - rows[i]) * TILE_SIZE /
      (i < 7 ? rows[i+1] - rows[i] : rows[i] - rows[i-1]));
    // Measure once at rest. The cast must end on the stone, before its
    // near edge, also where the middle ranks have little space for a foot.
    this.shadowRoom = feet.map((py, i) => {
      const front = this.scratch.set(0, 0, (i - 3) * TILE_SIZE).project(base);
      return ((1 - front.y) * this.height / 2 - py) / this.zoom;
    });
  }

  shadowDepth(z: number) {
    const row = THREE.MathUtils.clamp((z - FOOT_OFFSET_Z) / TILE_SIZE + 3.5, 0, 7);
    return Math.max(4, Math.floor(THREE.MathUtils.lerp(this.shadowRoom[Math.floor(row)], this.shadowRoom[Math.ceil(row)], row % 1)) - 1);
  }

  shift(z: number) {
    const row = THREE.MathUtils.clamp((z - FOOT_OFFSET_Z) / TILE_SIZE + 3.5, 0, 7);
    const i = Math.floor(row);
    return this.offsets[i] + (row - i)*((this.offsets[i+1] ?? 0) - this.offsets[i]);
  }

  /** Move this foot over the floor until it stands on a point of the screen (device pixels). */
  under_(foot: THREE.Vector3, x: number, y: number) {
    const p = new THREE.Vector3(), m = this.transform.elements;
    for (let i = 0; i < 4; i++) {
      p.copy(foot); p.z += this.shift(p.z); const w = m[3]*p.x + m[7]*p.y + m[11]*p.z + m[15], unit = this.unit(p), sy = (m[1]*p.x + m[5]*p.y + m[9]*p.z + m[13]) / w, steep = Math.max(.01, Math.abs((m[9] - sy*m[11]) / w * this.height / 2));
      const sx = (m[0]*p.x + m[4]*p.y + m[8]*p.z + m[12]) / w; foot.z -= (y - (sy + 1) * this.height / 2) / steep; foot.x += (x - (sx + 1) * this.width / 2) * unit;
    }
  }

  /** World length of one horizontal device pixel at this foot's depth. */
  unit(p: THREE.Vector3) {
    const v = this.view.elements;
    return -2*(v[2]*p.x+v[6]*p.y+v[10]*p.z+v[14]) / (this.width*this.scene.camera.projectionMatrix.elements[0]);
  }
}

/** A walk on his own feet: its time, how many squares, the height of the game's own hop in squares, and whether it ends beside a victim. */
/** What the numbers of the light on the stone mean: red, green, blue and strength, 0 to 255. */
const CODES = new WeakMap<CastTextures, number[][]>();
const codesOf = (art: CastTextures) => { let own = CODES.get(art); if (!own) { own = []; for (const [n, c] of Object.entries(marksOf(art.art.sheet, 'floor').codes ?? {})) own[+n] = c.match(/\d+/g)!.map(Number); CODES.set(art, own); } return own; };
export interface Gait { running?: boolean; ms: number; squares: number; /** the squares that he really goes: a run before a blow stops short */ goes: number; hop: number; stops: boolean }
/** How far along the way, and how high in the hop, from 0 to 1. */
export interface Stride { along: number; arc: number; /** nothing new to draw */ same?: boolean }

/** A drawn figure moves in poses: 84 ms each. */
const ALOFT = 6, POSE = 84;
/** The turn of a painted figure to the other side: narrow for one drawing on each side of it, as in a meeting (cast/meet.ts). */
const TURN_MS = 84, NARROW = .74;
/** Both squares beside the one who is hit are taken: so far nearer to the viewer he stands, in squares. */
const LOW = .3;

interface Swing {
  key: string; side: number; mirror: number; offsetZ: number; to: THREE.Vector3; stationary: boolean;
  lead: number; follow: number; landed: boolean; time: number;
}

class Figure extends AnimatedPaperPiece implements Fighter, CastFigure {
  private readonly shadow = new PixelShadow();
  private readonly floor = new THREE.Vector3();
  private shadowOpacity = 0;
  paintShadow(ink: PixelInk) {
    if (this.shadowOpacity > 0) this.shadow.paint(ink.at(this.floor.x, this.floor.y), this.shadowOpacity);
  }
  private readonly face: THREE.ShaderMaterial;
  private readonly stamp: { foot: THREE.Vector3; stride: number; wide?: number } = { foot: new THREE.Vector3(), stride: 0 };
  private readonly uniforms = {
    cell: { value: new THREE.Vector4() }, pin: { value: new THREE.Vector4() }, pivot: { value: new THREE.Vector4() },
    origin: { value: new THREE.Vector4() }, rect: { value: new THREE.Vector4() },
    depth: { value: 0 }, opacity: { value: 1 }, white: { value: 0 }, gone: { value: 0 }, dim: { value: 0 }, halo: { value: 0 },
    ...fireAsked() && { fire: { value: new THREE.Vector3() } },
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
  /** A Queen who is captured: from its first moment on only her pieces are left, also when a tap has ended it. */
  private broken?: QueenFall;
  get taken(): boolean { return !!this.fall; }
  warm(sides: number, rows: number, power: number) { this.uniforms.fire?.value.set(sides, rows, power); }
  /** Takes him off the board after his own fall. */
  gone?: () => void;
  private drawn = '';
  /** The side of his last step or blow. He looks there until he stands again. */
  faced = 1;
  /** Where a finger finds him: the approved outline, also while his own drawing moves. */
  private readonly outline = new THREE.Vector4();
  frame = '';
  lowUntil?: number;
  /** The slide that his last blow went with. */
  struck?: Gait;
  private fall?: { ms: number; rate: number; x: number; y: number; at: THREE.Vector3; /** he gives himself up, and nobody takes his square */ own?: boolean };
  swing?: Swing;
  stepping?: number;
  /** He turns round, from this side of the approved drawing. */
  turning?: { ms: number; from: number };
  direction = 1;
  settle = 0;
  /** Whole art pixels over its square while its move waits, and the time since it left the ground. */
  private aloft = 0;
  private wait?: number;
  /** One small jump on the spot, in milliseconds since it began. */
  private jump?: number;
  /** Undo: the place it comes back from, for two poses. */
  private from?: { x: number; z: number; ms: number; past: boolean };
  down = false;
  /** What a king does with his crown, in milliseconds at the normal pace. A rate of 0 has its own driver. */
  act?: { kind: CrownAct; ms: number; rate: number; /** The film of this ending. `null`: it was not here in time, and nothing changes in the middle. */ own?: Finale | null; /** So fast it goes on when the board does not lead it any more. */ goes?: number; /** He lies there already: the last drawing. */ over?: boolean };
  /** His approved film of a won or a lost match, when it came. */
  finale(kind: EndingKind): Finale | undefined { return this.reducedMotion || !this.player ? undefined : this.stage.ending(this.castName, kind); }
  get ends(): Finale | undefined { const { act } = this; return act?.kind === 'fall' || act?.kind === 'cheer' ? act.own === undefined ? this.finale(act.kind === 'fall' ? 'lose' : 'win') : act.own ?? undefined : undefined; }
  /** The shades of what fell beside him, from his foot. */
  *besides(): Iterable<{ from: THREE.Vector3; left: boolean; x: number; y: number; wide: number }> {
    const { ends, act } = this; if (ends) for (const [x, y, wide] of ends.film.shades(act!.over ? Infinity : act!.ms)) yield { from: this.root.position, left: this.turned < 0, x, y, wide };
  }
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
    for (const m of this.cardMats) m.visible = false;
    const uniforms = { ...landLight, ...this.U, ...this.uniforms, sheet: { value: stage.texture } };
    // Limbs may extend below the planted pivot. The stone depth at that row
    // would slice through a hand reaching toward the camera. Keep the whole
    // drawing over the ground, and still write depth for sparks and debris.
    this.face = new THREE.ShaderMaterial({ uniforms, vertexShader: faceVertex, fragmentShader: faceFragment, defines: { ...living && { LIVING: '' }, ...fireAsked() && { FIRE: '' } },
      side: THREE.DoubleSide, transparent: true, forceSinglePass: true, depthFunc: THREE.AlwaysDepth });
    const mesh = this.cardMesh;
    mesh.material = this.face;
    mesh.renderOrder = 3; // The two ground passes finish before the boots. Airborne sparks pass in front.
    mesh.frustumCulled = false;
    mesh.castShadow = false; // The shadow uses the same pose and pivot as this mesh.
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
  get way() { return this.foot.w < 0 ? -this.looks : this.looks; }
  shies() { if (!this.reducedMotion && this.free && this.player?.act('heat')) this.requestRender(); }
  get stampFoot(): number | undefined { return this.player?.sheet.marks.stamp?.footX; }
  get firewallContact(): number | undefined { return fireAsked() && !this.reducedMotion ? this.player?.firewall.contact : undefined; }
  /** Only his own attack has an effect in his sheet: no push, and no power that leaves his hand. */
  get burst() {
    const { player, art: sheet, swing } = this, army = this.currentBank!.army as 'white' | 'black';
    if (!sheet || !player?.blowing || !swing || swing.stationary || swing.key !== this.castName || !player.has('burst')) return;
    return (ms: number) => { const cell = player.burst(ms); return cell === undefined ? undefined : sheet.blocks(cell, army); };
  }
  private filmed = false;
  /** The film is over: he turns to his own side. */
  stood() { if (this.square >= 0 && !this.swing) this.turnTo(this.direction); this.requestRender(); }
  get facing() { return this.turned * facing(this.castName); }
  there(at: THREE.Vector3) { return !this.swing && Math.hypot(this.root.position.x - at.x, this.root.position.z - at.z) < TILE_SIZE * .03; }
  /** The drawing of the Rook's arm for this distance: a picture of its own, made when it changes. */
  private reach?: { key: string; texture: THREE.DataTexture; numbers: Uint8Array; width: number; cell: [number, number, number, number, number, number]; shade?: { x: number; half: number[] } };
  private arm({ art }: CastTextures, act: FilmAct) {
    const { t, d } = act.arm!, { sheet, numbers, width } = art, data = (sheet.marks as { film?: { arm?: Film['arm'] } }).film!.arm!, key = `${Math.round(t * 4)} ${d}`; if (this.reach?.key === key) return this.reach;
    const part = (name: string) => { const [x, y, w, h] = sheet.cells[data.cells[name]], n = new Uint8Array(w * h); for (let j = 0; j < h; j++) n.set(numbers.subarray((y + j) * width + x, (y + j) * width + x + w), j * w); return { w, h, n }; };
    const drawn = arm(data, part, t, d), { x, y, w, h, n } = drawn, texture = new THREE.DataTexture(n as Uint8Array<ArrayBuffer>, w, h, THREE.RedFormat); texture.colorSpace = THREE.NoColorSpace; texture.unpackAlignment = 1; texture.needsUpdate = true;
    this.reach?.texture.dispose(); return this.reach = { key, texture, numbers: n, width: w, cell: [0, 0, w, h, -x, y + h], shade: armShade(data, drawn, t, d) };
  }
  /** The shade of his long arm on the floor, from the foot where the film began. `foot`, `wide`: the shade of his body lies there. */
  shade(): { from: THREE.Vector3; x: number; y: number; half: readonly number[]; left: boolean; foot: number; wide: number } | undefined {
    const { role } = this, act = role?.film && role.as === 'winner' ? role.act.film : undefined, own = act?.arm ? this.reach?.shade && { ...this.reach.shade, x: this.reach.shade.x + act.arm.x * act.face, y: act.arm.y } : act?.shade; if (!act || !own) return;
    const wide = (marksOf(role!.film!.art.art.sheet, 'a').shadow?.[0][1] ?? 40) / 2 * act.wide;
    return { ...own, from: role!.film!.from, left: act.face < 0, foot: act.floorX * act.face, wide: Math.max(wide, this.shadow.edge(act.face)) };
  }
  /** The light of his film on the stone, from the foot where the film began. */
  get light(): { from: THREE.Vector3; art: CastTextures; cell: number; left: boolean; codes: readonly (readonly number[])[] } | undefined {
    const { role } = this, act = role?.film && role.act.film, cell = act?.light?.cell; if (cell === undefined) return;
    const { art, from } = role!.film!; return { from, art, cell, left: act!.face < 0, codes: codesOf(art) };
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
  /** He turns to a side in more than one drawing. */
  turnTo(side: number) { this.turning = side !== this.turned ? { ms: 0, from: this.turned } : undefined; }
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

  override comeFrom(x: number, z: number, past = false) {
    if (this.reducedMotion) return;
    this.from = { x, z, ms: 0, past }; this.requestRender();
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
      if (this.role?.as !== 'taken' && this.stage.plain !== this) this.player?.fall(this.fall.rate);
      const mourned = this.stage.mourn(this, this.fall.x), { character, army } = this.currentBank!;
      // Her own story shows her whole, and her crown with her: no second one falls beside her.
      this.broken = mourned?.whole ? undefined : mourned;
      if (character === 'queen' && !mourned) this.stage.powers.queenLost(this, Math.sign(this.fall.x) || 1, `queen-${army}-0`, !!this.player);
    }
    return super.triggerDefeat(...args);
  }

  override update(dt: number) {
    const moving = super.update(dt);
    if (this.settle > 0) this.settle = Math.max(0, this.settle - dt * 1000);
    if (this.fall) this.fall.ms += dt * 1000 * this.fall.rate;
    if (this.turning && (this.requestRender(), (this.turning.ms += dt * 1000) >= TURN_MS)) this.turning = undefined;
    // The end of a painted blow is on the ground: he rises over his square after it.
    const ends = !!this.player?.ending || !!this.turning || !!this.role?.film, climbs = this.wait !== undefined && this.aloft < ALOFT && !ends;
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
      if (act.ms >= (act.own?.film.end ?? ACT_MS[act.kind])) { if (HELD.has(act.kind)) act.rate = 0; else this.act = undefined; }
      this.requestRender();
    }
    const swing = this.swing, playing = this.lives(dt);
    if (!swing) return moving || acting || climbs || !!from || this.jump !== undefined || this.settle > 0 || playing || !!this.turning || ends;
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
    if (!player?.busy || player.musing) return false; // IdleCast wakes at the next drawing.
    const falls = player.falling, ends = player.ending && !player.returns;
    player.update(dt * 1000); const contacts = player.contacts; if (contacts) this.stage.tread?.(this.castName, false, contacts);
    if (ends && !player.busy) { this.requestRender(); if (this.faced !== this.direction) this.turnTo(this.direction); }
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
    const p = this.player!.pose(), now = p ? `${p.cell} ${p.x} ${p.y} ${p.near} ${p.on} ${p.bound} ${p.white} ${p.stone} ${p.wide} ${Math.floor(p.gone * 8)} ${along}` : '';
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
    const shows = this.lyingFaceDown || this.down || act ? undefined : this.role?.film, drawn = shows && this.role!.act.film; if (shows) { foot.copy(shows.from); if (swing && !swing.landed && this.role!.as === 'winner') foot.y = this.root.position.y; } // the chosen one was lifted a little: he comes down softly
    const pose = act && crownPose(act.kind, bank.character, bank.army, act.ms, frame => frame in cells), { ends } = this, ending = ends?.film.pose(act!.over ? Infinity : act!.ms), reign: CastPose | undefined = ending ?? this.reign(), part = this.role?.act, met = !reign && this.player && part?.cell !== undefined && !this.lyingFaceDown && !this.down ? part : undefined;
    const live: CastPose | undefined = drawn?.cell !== undefined ? { cell: drawn.cell, x: 0, y: 0, near: 0, on: 0, white: false, gone: drawn.gone } : reign ?? (met ? { cell: met.cell!, x: 0, y: met.up, near: 0, on: 0, white: met.white, gone: met.gone, wide: met.wide, stone: met.stone } : this.alive(!!pose)), from = ends ? ends.art : drawn?.cell !== undefined ? shows!.art : met?.meet ? this.meets! : player?.musing && this.art?.quiet ? this.art.quiet : this.art;
    if (drawn?.cell !== undefined) this.show(`${bank.character}-${bank.army}-0`);
    else if (met) {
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
      if (live && player!.rounds && !live.round) side = -side; // he looks at the one he hits, and turns in his leap past him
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
      const low = fall ? Number(fall.ms > FLASH_MS) : this.reducedMotion || this.down ? 0 : this.stepping ?? (this.settle ? 1 : 0);
      this.show(pose ? pose.frame : this.U.uReady.value && !fall && !this.down ? this.poised : `${bank.character}-${bank.army}-${low}`);
      scratch.copy(this.hingeGroup.position).applyQuaternion(this.hingeGroup.parent!.quaternion);
      if (!fall) foot.addScaledVector(scratch, this.root.scale.x);
      if (this.from && !fall && this.stepping === undefined) { const { x, z, ms, past } = this.from, left = ms < POSE && !past ? .6 : .2; foot.x += (x - foot.x) * left; foot.z += (z - foot.z) * left; }
    }
    const { turning } = this, turns = !!turning && !!live && !met; if (turns && turning.ms < TURN_MS / 2) side = turning.from;
    // His own drawing: the way it looks, and the small moves of its foot beside the way of the game.
    const turn = this.art ? this.art.art.sheet.mirror ? -1 : 1 : facing(this.castName);
    let look = side * turn;
    if (part) {
      if (part.face) { look = part.face; side = look * turn; }
      if (!met) { foot.x += part.x * zoom * stage.unit(foot); hop += part.up; }
      if (part.y) foot.z -= part.y * zoom / this.steep(foot);
    }
    if (live && !met && !drawn) {
      const push = fall && player!.falling ? fall.x : player!.taking ? this.pushed : 0, way = push && player!.push(fall ? 'fall' : 'hit');
      if (way && Math.abs(push) > .3) side = (look = Math.sign(push) * way) * turn;
      foot.x += live.x * look * zoom * stage.unit(foot);
    }
    // A film counts its places on the screen from the foot where it began. Then the floor under him is found: his shade lies there.
    const base = drawn && stage.pixelAt(scratch.copy(foot)); if (drawn) stage.under_(foot, base!.x + drawn.floorX * zoom, base!.y + drawn.floorY * zoom);
    const shadowDepth = stage.shadowDepth(foot.z);
    foot.z += stage.shift(foot.z);
    // He goes with his stone, and his shade too: up in your hand, or the way that you can push him.
    // Who is hit or pushed leaves it. Who only makes a gesture, or ends his own capture, stands on it.
    const own = !swing && !fall && !(met && (this.role!.as === 'taken' || this.role!.as === 'pushed')) ? stoneShift(this.square, scene.flipped) : undefined, stone = own?.join();
    if (stone !== this.onStone) { this.onStone = stone; scene.markShadowsDirty(); } // a stone comes up at once: nothing moves that would draw the shades again
    const held = !swing && !fall && !met && goldNow() === this.square;
    if (own) { foot.x += own[0] * zoom * stage.unit(foot); foot.z += own[1] * zoom / this.steep(foot); }
    // The selected tile rises. Keep its rider in the same screen row, including
    // at the peak of the spring, so a crown cannot cover the hem behind it.
    if (this.lift.x && !swing && !fall) {
      const m = stage.transform.elements;
      const y = scratch.copy(foot).setY(foot.y - this.lift.x).applyMatrix4(stage.transform).y;
      const dz = m[9] - y*m[11];
      if (Math.abs(dz) > .005) foot.z -= this.lift.x*(m[5] - y*m[7])/dz;
    }
    if (live?.turning && side > 0) live.cell = this.art!.art.sheet.rest; // he goes the way he looks at rest: no turn
    const world = stage.unit(foot) * zoom;
    const still = placeOf(this.frame, stage.standIn), reached = drawn?.arm && this.arm(shows!.art, drawn);
    // Until the sheet arrives the atlas can breathe too. Keep the resting mask and hit rectangle.
    const breath = this.lowUntil && !player && !live && this.free && !this.reducedMotion
      ? placeOf(`${bank.character}-${bank.army}-1`, stage.standIn) : undefined;
    const [cx,cy,w,h,pivot,below = 0] = reached ? reached.cell : live ? from!.art.sheet.cells[live.cell] : breath ?? still;
    const down = Number(this.down);
    const flash = fall ? Math.min(1, fall.ms / FLASH_MS) : 0, broken = fall ? THREE.MathUtils.clamp((fall.ms - FLASH_MS) / BREAK_MS, 0, 1) : 0;
    u.white.value = Number(live ? live.white : !!fall && flash < 1 || !!pose?.white);
    u.gone.value = drawn ? Math.floor(drawn.gone * 16) / 2 : Math.floor((live ? live.gone : broken) * 8);
    const stand = THREE.MathUtils.clamp(this.hingeP,0,1);
    // A paper card starts a game face down on its tile. A drawn figure has no back,
    // so it comes up through the stone, upright. Its foot line hides what is still below.
    const rising = this.lyingFaceDown, sunk = rising ? Math.round(h*(1-stand)*zoom) : 0;
    const anchor = scratch.copy(foot).applyMatrix4(scene.boardGroup.matrixWorld);
    u.origin.value.set(anchor.x,anchor.y,anchor.z,world);
    u.opacity.value = THREE.MathUtils.clamp(live && fall ? Number(live.gone < 1) : fall ? Number(broken < 1) : this.cardMats[0].opacity * (rising ? 1 : stand),0,1);
    const p = scratch.copy(foot).applyMatrix4(stage.transform);
    // Whole art pixels share the lattice of the drawn ground, which counts from the lower left corner.
    const cell = stepOf(zoom), rows = (n: number) => onePixel && cell === zoom ? Math.round(n) * zoom : Math.round(n * zoom);
    let x = Math.round((p.x+1)*width/2/cell)*cell, y = Math.round((p.y+1)*height/2/cell)*cell;
    if (drawn) { x = base!.x + (drawn.arm ? drawn.arm.x : drawn.x) * zoom; y = base!.y + (drawn.arm ? drawn.arm.y : drawn.y) * zoom; }
    if (!swing && !fall && !drawn) y += ((own ? 0 : held ? LIFT : this.aloft) + (this.jump === undefined || this.jump < 0 ? 0 : this.jump < POSE ? 5 : 2)) * zoom;
    if (live) y += rows(live.y + Math.max(0, hop));
    else if (fall) { x += rows((5*flash + 4*broken)*fall.x); y += rows(3*flash*fall.y + 3*broken); }
    this.shake(live?.stone ?? 0, foot);
    const { broken: lost } = this;
    if (lost) { u.white.value = 1; u.gone.value = 0; u.opacity.value = Number(!lost.broken); }
    u.dim.value = lost ? 0 : stage.dark(x, y);
    const waist = onePixel ? Math.floor(h/2) : h/2, px = down ? waist : (live ? look : side) < 0 ? w-pivot : pivot, thin = turns ? NARROW : part?.thin ?? 1;
    const left = x-rows(px*thin), bottom = y-Math.round((down ? 0 : below)*zoom);
    const right = x+rows(((down ? h : w)-px)*thin);
    const top = Math.max(bottom, y+Math.round((down ? w : h-below)*zoom)-sunk);
    u.rect.value.set(2*left/width-1,2*bottom/height-1,2*(right-left)/width,2*(top-bottom)/height);
    this.outline.copy(u.rect.value);
    u.halo.value = Number(held); if (held) { const rim = 3 * zoom; u.rect.value.x -= 2*rim/width; u.rect.value.y -= 2*rim/height; u.rect.value.z += 4*rim/width; u.rect.value.w += 4*rim/height; }
    if (live || breath) {
      // The finger keeps the approved outline.
      const [,,sw,sh,sp,sb = 0] = still, own = side < 0 ? sw-sp : sp;
      this.outline.x += 2*(Math.round(px*zoom)-Math.round(own*zoom))/width; this.outline.z = 2*Math.round(sw*zoom)/width;
      this.outline.y += 2*(Math.round(below*zoom)-Math.round(sb*zoom))/height; this.outline.w = 2*Math.round(sh*zoom)/height;
    }
    u.cell.value.set(cx,cy,w,h);
    this.filmed = !!drawn || this.filmed && !live;
    if (u.row) { u.row.value = live ? Number(bank.army !== 'white') : -1; u.thin!.value = thin; if (live) { u.numbers!.value = reached ? reached.texture : from!.numbers; u.colours!.value = from!.colours; } }
    // A living figure falls behind the one who takes his square.
    this.cardMesh.renderOrder = drawn?.rank ?? (drawn ? this.role!.as === 'winner' ? 3.5 : part!.order > 0 ? 3.6 : 2.95 : met && this.role!.as === 'taken' ? met.order === 1 ? 3.6 : met.order > 0 ? 3.2 : 2.95 : swing || met && this.role!.as === 'winner' ? 3.5 : live && fall && !fall.own ? 2.95 : 3);
    u.depth.value = p.z - (swing ? .0015 : .00055);
    this.turned = side;
    u.pin.value.set(x,y-sunk,zoom,live ? look : side);
    u.pivot.value.set(down ? (down > 0 ? w : 0) : pivot,h-below,down,down ? waist : 0);
    stamp.stride = world * bank.bodyHeightPx * side / 100; stamp.wide = drawn?.wide ?? live?.wide;
    // A film has a separate floor track. A raised stone carries its rider's
    // shadow, whereas a leap changes the distance between the boots and floor.
    // A second standing drawing can show while the hit mask stays at rest.
    const other = !live && (u.cell.value.x !== still[0] || u.cell.value.y !== still[1]) ? `${bank.character}-${bank.army}-1` : undefined;
    const alternate = other && stage.masks.get(other);
    const drawing = live ? reached || from!.art : alternate || this.prepareMask();
    this.shadowOpacity = drawing ? Math.min(stand, this.footOpacity, u.opacity.value, 1 - u.gone.value / 8) : 0;
    if (drawing && this.shadowOpacity > 0) {
      if (drawn) this.floor.set(base!.x + drawn.floorX * zoom, base!.y + drawn.floorY * zoom, 0);
      else {
        const ground = this.floor.copy(foot).setY(BOARD_Y + scene.getTileLift(this.square)).applyMatrix4(stage.transform);
        this.floor.set(Math.round((ground.x + 1) * width / 2 / cell) * cell, Math.round((ground.y + 1) * height / 2 / cell) * cell, 0);
      }
      const frame = reached ? reached.cell : live ? from!.art.sheet.cells[live.cell] : alternate ? placeOf(other!, stage.standIn) : still;
      this.shadow.project(drawing, frame, u.pin.value.w, thin, Math.round((y - sunk - this.floor.y) / zoom),
        Math.round((x - this.floor.x) / zoom), shadowDepth, !!down);
    }
    // Some sheets draw the crown that falls.
    if (ending?.under) foot.x += ending.under * look * world; // he sits beside the place where he stood
    this.placeCrown(x, y, p.z, reign && !(!ends && act!.kind === 'fall' && player!.sheet.marks.lose?.crownOff !== undefined) ? undefined : pose?.crown);
    return stamp;
  }

  /** His shade goes with him when he breaks up, or up (PixelScenes.ts, `ascent`: from 200 to 560 ms). */
  override get footOpacity(): number { const { role, player } = this; return role?.film && role.act.film?.light?.alone ? 0 : this.broken ? Number(!this.broken.broken) : role?.as === 'taken' ? 1 - role.act.gone : player?.falling ? this.fall?.own ? THREE.MathUtils.clamp((500 - this.fall.ms) / 300, 0, 1) : 1 - player.pose()!.gone : super.footOpacity; }
  /** How many device pixels lower a foot is for one step towards the camera. */
  private steep(p: THREE.Vector3): number {
    const m = this.stage.transform.elements, w = m[3]*p.x + m[7]*p.y + m[11]*p.z + m[15], y = (m[1]*p.x + m[5]*p.y + m[9]*p.z + m[13]) / w;
    return Math.max(.01, Math.abs((m[9] - y*m[11]) / w * this.stage.scene.canvas.height / 2));
  }

  /** How far his stone has carried him, for his shade. */
  private onStone?: string;
  /** The stone under him jumps with him, so many dots up. It lies still again when he is gone. */
  private shaken?: { square: number; up: number };
  private shake(up: number, at: THREE.Vector3) {
    if (up === (this.shaken?.up ?? 0)) return; const { stage } = this, { scene } = stage, m = stage.transform.elements;
    const square = this.shaken?.square ?? worldToSquare((this.fall?.at ?? this.root.position).x, (this.fall?.at ?? this.root.position).z, scene.flipped) ?? -1, w = m[3]*at.x + m[7]*at.y + m[11]*at.z + m[15], y = (m[1]*at.x + m[5]*at.y + m[9]*at.z + m[13]) / w;
    scene.shiftTile(square, up * stage.zoom / Math.max(.01, Math.abs((m[5] - y*m[7]) / w * scene.canvas.height / 2))); this.shaken = up ? { square, up } : undefined;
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
    this.crown?.dispose(); this.reach?.texture.dispose(); if (this.shaken) this.stage.scene.shiftTile(this.shaken.square, 0);
    this.stage.figures.delete(this);
    this.face.dispose();
    super.dispose();
  }
}
