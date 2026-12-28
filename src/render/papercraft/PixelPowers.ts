// The king powers and the cards on the stone board, in the approved pixel drawings (`fx-*` in the atlas).
// The board owns each move and its contact. A power here only draws: it reads two clocks, `t` from the start of the move
// and `h` from the contact, so a skip, a still picture and a test all show a chosen moment without a history.
import type * as THREE from 'three';
import { stepOf } from './PixelGrid';
import type { GameRules } from '../../game-rules';
import { K, L, colorOf, typeOf, type Move, type Position } from '../../rules/engine';
import { cardLender } from '../effects/card-action';
import type { BoardState, StateKind } from '../effects/states';
import type { CardFilm } from '../pixel/cast/card-films';
import type { Blocks } from '../pixel/cast/load';
import { powerName } from '../pixel/power-name';
import { FOOT_OFFSET_Z } from './AnimatedPaperPiece';
import type { PaperBoardScene } from './PaperBoardScene';
import type { Broken } from './PixelCourt';
import { filmed, shaken } from './PixelFilms';
import { PixelInk, type Look } from './PixelInk';
import type { BoardCast, Glide, PixelMagic } from './PixelStage';
import { BOARD_Y, squareToWorld, TILE_SIZE, type PaperPieceHandle } from './types';
import { SCENES, coverOn, type CoverKind, type Scene } from './PixelScenes';
import { FIRE_LEAD, FIRE_MS, FLAME_MS, falling, fireAsked, lightBodies, lightStones, stampOn } from './PixelFire';
import { asksNow, drawAsks, signArt, signCells, signOn, stoneOf, wantSigns } from './PixelSigns';
import { figuresHere, onCues } from '../lands/stone';

/** A drawn figure, as far as a power needs it. `foot` holds x, y, the zoom and the side, in device pixels. */
export interface Body extends PaperPieceHandle {
  readonly foot: THREE.Vector4;
  readonly frame: string;
  settle: number;
  stepping?: number;
  /** It is captured, and falls. */
  readonly taken?: boolean;
  /** Milliseconds to the King's stamp or power gesture, before the fire spreads. */
  readonly firewallContact?: number;
  /** Stamping heel relative to the standing pivot, in dots along his look. */
  readonly stampFoot?: number;
  /** Where it looks on the screen: 1 right, -1 left. */
  readonly way?: number;
  /** A Paladin turns his face from the heat before his hammer. */
  shies?(): void;
  /** The light of a fire on it. `sides`: 1 left, 2 right, 4 above, on the screen. `rows`: how far it reaches. `power`: its strongest step, 0 to 4. */
  warm?(sides: number, rows: number, power: number): void;
}
/** What the powers need from the drawn figures. */
export interface Ground {
  readonly scene: PaperBoardScene;
  readonly texture: THREE.Texture;
  readonly transform: THREE.Matrix4;
  readonly scratch: THREE.Vector3;
  readonly zoom: number;
  readonly beat: number;
  project(): void;
  shift(z: number): number;
  swing(p: PaperPieceHandle, target: PaperPieceHandle, lead: number, follow: number, stationary: boolean, push: boolean): void;
  /** The approved film of this card or power begins now. Undefined: none for these figures or this way, or it is not here. */
  films?(cast: Cast, pace: number): Filmed | undefined;
  /** The approved film of the Earthquake begins now, when it is here. */
  quake?(before: Position, move: Move, pace: number): Quake | undefined;
  /** The stone in this picture: broken as at this moment, or whole. */
  breaks?(broken?: Broken, ms?: number): void;
}
/** A film of a card or a power that plays (pixel/cast/card-films.ts). `foot`: where a figure of it, or a square, is on the screen now. */
export interface Filmed { film: CardFilm; blocks(cell: number): Blocks; foot(on: string, t: number): Spot | undefined }
/** An Earthquake that plays. `feet`: where its dust and stones lie. `way`: how the piece from this square goes, on the clock of the film. */
export interface Quake { film: CardFilm; broken: Broken; blocks(cell: number): Blocks; feet(on: string): readonly Spot[]; way(square: number): { delay: number; hop: number; ms: number } }
/** A place on the screen in device pixels, with its place on the board for the order of drawing. */
export interface Spot { x: number; y: number; at: { x: number; y: number; z: number } }
/** Where the moving figure was, for what it leaves behind. */
export interface Mark { at: { x: number; y: number; z: number }; t: number; frame: string; left: boolean }

/** One power while it plays. */
export interface Cast {
  id: string; move: Move; index: number;
  /** Milliseconds at the normal pace: from the start, and from the contact (negative before it). */
  t: number; h: number;
  from: number; to: number; target: number;
  me?: Body; victim?: Body; other?: Body; king?: Body; lender?: Body;
  /** Where the caster's hand is: only a king has one. A card comes from no square. */
  hand?: Body;
  trail: Mark[]; gap: number;
  scene: Scene;
  /** 0 to 1 along a flight that the power itself drives. */
  u: number;
  few: boolean;
  /** A still picture of a move that is over. */
  over?: boolean;
}

/** `pawn`: this shelter does not hold a pawn off. */
interface Cover { kind: CoverKind; owner: number; sq: number; body: Body; born: number; footX?: number; free?: number; sure: boolean; pawn?: boolean; /** Who stands with his hammer at this new fire (approved/films/bc-firewall.mp4). */ foe?: Body }

const drawn = (piece: PaperPieceHandle | undefined): Body | undefined => piece && 'foot' in piece && 'frame' in piece ? piece as Body : undefined;
const COVERS: Partial<Record<StateKind, CoverKind>> = { freeze: 'freeze', ward: 'ward', firewall: 'firewall', 'holy-light': 'holy', mercy: 'light' };
/** Its drawing still changes with the clock. */
const young = (c: Cover) => c.born < (c.kind === 'firewall' && fireAsked() ? FIRE_MS : 700);
const STRAIGHT = { x: 0, z: 0 };
/** How long a cover needs to go. */
export const MELT_MS = 300;

/** Two layers for the whole board, and one for each depth between the figures. */
export class PixelLayers {
  private readonly ground: PixelInk;
  private readonly sky: PixelInk;
  private readonly depths: PixelInk[] = [];
  private used: { ink: PixelInk; key: number }[] = [];
  /** The squares of this frame on which a captured figure falls, and how high its card is in the order of drawing. */
  readonly rises: { x: number; z: number; high: number }[] = [];

  /** `signs`: the layers of the lasting signs, with their own sheet and just above the figures' own layers. */
  constructor(private readonly stage: Ground, private readonly signs = false) {
    this.ground = this.add(2.95);
    this.sky = this.add(20.5);
  }
  private add(order: number): PixelInk {
    const ink = this.signs ? new PixelInk(signArt.texture, this.stage.scene.canvas, order === 3 ? 3 : order + .01, signCells) : new PixelInk(this.stage.texture, this.stage.scene.canvas, order);
    this.stage.scene.boardGroup.add(ink.mesh);
    return ink;
  }
  /** A layer at one place in the order of drawing, before or behind all figures of that place. */
  order(at: Spot, order: number): PixelInk {
    let ink = this.orders.get(order); if (!ink) this.orders.set(order, ink = this.add(order));
    if (!this.ordered.has(order)) { this.ordered.add(order); ink.start(this.stage.zoom); }
    return ink.at(at.x, at.y);
  }
  private readonly orders = new Map<number, PixelInk>(); private readonly ordered = new Set<number>();
  start(): void {
    this.used = []; this.ordered.clear();
    this.rises.length = 0;
    this.ground.start(this.stage.zoom);
    this.sky.start(this.stage.zoom);
  }
  /** Under every figure. */
  floor(at: Spot): PixelInk { return this.ground.at(at.x, at.y); }
  /** Over every figure. */
  air(at: Spot): PixelInk { return this.sky.at(at.x, at.y); }
  /** Just before (or, with a negative step, just behind) whoever stands there. A nearer figure still covers it.
   * A figure sorts by its foot, and one rank is worth 1.2 of height, so a small step to each side stays in its own rank.
   * Only the card of a captured figure goes up in its fall: what stands before it goes up as well. */
  near(at: Spot, step = 1): PixelInk {
    const rise = step > 0 ? this.rises.find(r => Math.abs(r.x - at.at.x) < .1 && Math.abs(r.z - at.at.z) < .1)?.high ?? 0 : -.55;
    const high = at.at.y + .4 + rise + step * .02, key = Math.round(at.at.z * 1e3) * 1e4 + Math.round(high * 1e3);
    let row = this.used.find(r => r.key === key);
    if (!row) {
      const ink = this.depths[this.used.length] ??= this.add(3);
      ink.start(this.stage.zoom);
      ink.mesh.position.set(0, high, at.at.z);
      this.used.push(row = { ink, key });
    }
    return row.ink.at(at.x, at.y);
  }
  finish(): void {
    this.ground.finish();
    this.sky.finish();
    this.depths.forEach((ink, i) => { if (i >= this.used.length) ink.start(1); ink.finish(); });
    for (const [order, ink] of this.orders) { if (!this.ordered.has(order)) ink.start(1); ink.finish(); }
  }
  /** Take everything off the picture, as when symbols replace the figures. */
  hide(): void { for (const ink of [this.ground, this.sky, ...this.depths, ...this.orders.values()]) ink.mesh.visible = false; }
  get visible(): boolean { return this.ground.mesh.visible || this.sky.mesh.visible || this.depths.some(d => d.mesh.visible) || [...this.orders.values()].some(d => d.mesh.visible); }
  dispose(): void { for (const ink of [this.ground, this.sky, ...this.depths, ...this.orders.values()]) ink.dispose(); }
}

/** The powers of one board. It has a clock only while a power plays or a cover grows. */
export class PixelPowers implements PixelMagic {
  readonly layers: PixelLayers;
  private context?: GameRules;
  private readonly casts = new Set<Cast>();
  private covers: Cover[] = [];
  private stopClock?: () => void;
  /** A quicker walk for this move only. */
  walkPace?: number;

  private signs?: PixelLayers;
  private readonly unhear: () => void;

  constructor(readonly stage: Ground) {
    this.layers = new PixelLayers(stage);
    this.unhear = onCues(() => { if (asksNow()) this.want(); stage.scene.requestRender(); });
  }
  /** The sheet of the lasting signs comes with the first need. */
  private want(): void { wantSigns(() => this.stage.scene.requestRender()); }

  /** The rules in force, for the names of the powers. */
  position(context: GameRules): void {
    this.context = context;
    const { kings, hands } = context.rules;
    if (kings.some(k => k?.power) || hands.some(h => h.length)) (globalThis.requestIdleCallback ?? setTimeout)(() => this.want());
  }
  /** The powers of both kings and the cards in both hands. */
  names(): Set<string> { const { kings = [], hands = [] } = this.context?.rules ?? {}; return new Set<string>([...kings.map(k => k?.power ?? ''), ...hands.flat()]); }
  /** Take everything off the picture, as when symbols replace the figures. */
  hide(): void { figuresHere(false); this.layers.hide(); this.signs?.hide(); }

  /** The power of this move, if it has one that is drawn here. The board then leaves its painted effect away. */
  begin(before: Position, move: Move, pace: number): BoardCast | undefined {
    this.walkPace = undefined;
    // The light of a king lies on the stone: who walks leaves it there. The next position lights the new square.
    if (move.to !== move.from) for (const c of this.covers) if (c.sq === move.from && c.free === undefined && (c.kind === 'light' || c.kind === 'holy')) { c.free = 0; this.run(pace); }
    const cast = this.read(before, move);
    if (!cast) return this.shakes(before, move, pace);
    const film = this.stage.films?.(cast, pace); if (film) cast.scene = filmed(film);
    const { scene } = cast, struck = new Set<number>();
    this.casts.add(cast);
    this.promise(before, cast);
    if (scene.dash) this.walkPace = pace * scene.dash;
    if (scene.throws && cast.me && cast.victim) this.stage.swing(cast.me, cast.victim, scene.throws * pace, 320 * pace, true, false);
    this.run(pace);
    const drive = (curve: (u: number) => number) => (u: number) => { cast.u = u; return curve(u); };
    return {
      lead: 0, pace, filmed: !!film, fixed: !!scene.throws, contact: scene.throws && scene.throws * pace,
      hit: square => {
        // Each capture of a chain has its own contact, on its own square.
        const next = move.captures.length > 1 && move.captures.includes(square) && !struck.has(square);
        if (cast.h >= 0 && !next) return;
        struck.add(square);
        if (next) { cast.target = square; cast.victim = drawn(this.stage.scene.getPiece(square)); this.casts.add(cast); this.run(pace); }
        cast.h = 0;
        scene.land?.(cast, this.stage.scene);
      },
      lift: scene.fly && {
        carry: <P extends PaperPieceHandle>(glide: Glide<P>, piece: P, other?: P) =>
          scene.fly!({ cast, glide: glide as Glide<never> as Glide, piece, other, pace, drive, scene: this.stage.scene, live: () => this.casts.has(cast) }),
        approach: <P extends PaperPieceHandle>(glide: Glide<P>, piece: P, ms: number, short: number) =>
          glide(piece, move.from, move.to, ms, (scene.high ?? .4) * TILE_SIZE, short * TILE_SIZE, STRAIGHT, drive(u => u * u * (3 - 2 * u))),
      },
    };
  }

  /** The ground breaks, and throws the pieces round it. Without the film the board shows its own effect. */
  private shakes(before: Position, move: Move, pace: number): BoardCast | undefined {
    const name = this.context && move.pushes?.length ? powerName(this.context, before, move) : null, quake = name?.id === 'EarthQuake' ? this.stage.quake?.(before, move, pace) : undefined; if (!quake) return;
    const cast: Cast = { id: 'EarthQuake', move, index: 0, scene: shaken(quake), t: 0, h: 0, u: 0, from: move.from, to: move.to, target: move.to, trail: [], gap: 9, few: this.few };
    this.casts.add(cast); this.run(pace); return { lead: 0, pace, filmed: true, fixed: false, hit() {}, quake: { launch: quake.way } };
  }

  /** The one clear picture of a power for a player who wants no movement. It stays for a moment and goes in one step. */
  still(before: Position, move: Move): void {
    const cast = this.read(before, move);
    if (!cast?.scene.still) return;
    this.casts.clear();
    cast.over = true;
    const [t, h] = cast.scene.still;
    cast.t = t; cast.h = h;
    this.casts.add(cast);
    this.stage.scene.requestRender();
    clearTimeout(this.hush);
    this.hush = setTimeout(() => { this.casts.delete(cast); this.stage.scene.requestRender(); }, 900);
  }
  private hush?: ReturnType<typeof setTimeout>;
  moment(kind: 'Promotion' | 'Paladin', square: number, pace: number): (() => void) | undefined {
    const me = this.at(square), scene = SCENES[kind]!;
    if (!me) return;
    const { x, y, z } = me.root.position;
    const cast: Cast = {
      id: kind, move: { from: square, to: square, captures: [] }, index: 0, scene, t: 0, h: -1, u: 0, from: square, to: square, target: square, me,
      trail: [{ at: { x, y, z }, t: 0, frame: me.frame, left: me.foot.w < 0 }], gap: 9, few: this.few,
    };
    this.casts.add(cast);
    this.run(pace);
    return () => { if (cast.h < 0) { cast.h = 0; scene.land?.(cast, this.stage.scene); } };
  }

  /** A Queen falls here. `side`: where the blow sends her crown. `frame`: her standing drawing. `alive`: she has a drawn fall of her own. */
  queenLost(me: Body, side: number, frame: string, alive: boolean): void {
    const { x, y, z } = me.root.position, { square } = me;
    this.casts.add({
      id: 'QueenLost', move: { from: square, to: square, captures: [] }, index: Number(alive), scene: SCENES.QueenLost!, t: 0, h: 0, u: side, from: square, to: square, target: square,
      trail: [{ at: { x, y, z }, t: 0, frame, left: me.foot.w < 0 }], gap: 9, few: this.few,
    });
    this.run();
  }

  private read(before: Position, move: Move): Cast | undefined {
    const rules = this.context, { scene } = this.stage;
    if (!rules || move.pass && !move.power) return;
    const king = before.board.findIndex(v => typeOf(v) === K && colorOf(v) === before.turn), power = rules.rules.kings[before.turn]?.power;
    const touch = power === 'DeathTouch' && move.from === king && move.to === king && move.captures.length === 1 && !move.power;
    const name = touch ? { id: 'DeathTouch', index: 0 } : powerName(rules, before, move);
    const plan = name && SCENES[name.id];
    if (!name || !plan || plan.first && name.index) return;
    const body = (sq: number | undefined) => sq === undefined || sq < 0 ? undefined : drawn(scene.getPiece(sq));
    const me = body(move.from), lent = cardLender(rules, before, move);
    if (move.drop === undefined && !me) return; // a symbol
    return {
      id: name.id, move, index: name.index, scene: plan, t: 0, h: -1, u: 0,
      from: move.from, to: move.to,
      // A figure that shoots stays where it is: the hit is on the square of its prey.
      target: move.to === move.from && move.captures.length === 1 ? move.captures[0] : move.to,
      me, victim: body(move.captures[0]), other: move.swap || name.id === 'Freeze' ? body(move.to) : undefined, king: body(king), lender: body(lent),
      hand: rules.rules.hands[before.turn].length ? undefined : body(king),
      trail: [], gap: plan.gap ?? 9, few: this.few,
    };
  }

  // ---- covers: ice, a wall, fire or light that stays round a figure -----------------------------------------------
  /** A cast grows its covers at once. The next position confirms them, or they go. */
  private promise(before: Position, cast: Cast): void {
    const { id, move, king } = cast, kind = id === 'Freeze' ? 'freeze' : id === 'IceWall' ? 'ward' : id === 'Firewall' ? 'firewall' : undefined;
    if (!kind) return;
    const { scene } = this.stage, owner = before.turn, centre = king?.root.position ?? cast.me?.root.position;
    const squares = kind === 'firewall' ? [...before.board.keys()].filter(sq => before.board[sq] && colorOf(before.board[sq]) === owner) : [kind === 'freeze' ? move.to : move.from];
    const plant = kind === 'firewall' && king && fireAsked() ? drawn(king)?.firewallContact : undefined;
    for (const sq of squares) {
      const body = drawn(scene.getPiece(sq));
      if (!body) continue;
      const p = body.root.position, far = centre ? Math.max(Math.abs(p.x - centre.x), Math.abs(p.z - centre.z)) / TILE_SIZE : 0;
      const wait = kind === 'firewall' ? FIRE_LEAD + 45 * far + (plant ?? 0) : kind === 'ward' ? 200 : 250;
      this.covers = this.covers.filter(c => c.body !== body || c.kind !== kind);
      const foe = kind === 'firewall' && fireAsked() ? [sq - 1, sq + 1].filter(at => at >> 3 === sq >> 3 && before.board[at] && colorOf(before.board[at]) !== owner && typeOf(before.board[at]) === L).map(at => drawn(scene.getPiece(at))).find(b => b && b.way === Math.sign(p.x - b.root.position.x)) : undefined;
      this.covers.push({ kind, owner, sq, body, born: kind === 'firewall' && scene.reducedMotion ? 1e6 : -wait, sure: false, foe, footX: plant !== undefined && body === king ? body.stampFoot : undefined });
    }
  }
  /** A slow device draws fewer grains. */
  private get few(): boolean { return this.stage.scene.profile.tier === 'low'; }
  /** What the marks of the position put round the figures. It returns the marks that it does not draw. */
  states(list: BoardState[], animate = true): BoardState[] {
    const rest: BoardState[] = [], next: Cover[] = [], was = this.covers.filter(c => c.free === undefined);
    for (const s of list) {
      const kind = COVERS[s.kind], body = drawn(this.stage.scene.getPiece(s.sq));
      if (!kind || !body) { rest.push(s); continue; }
      const old = was.find(c => c.kind === kind && c.body === body && !next.includes(c));
      const pawn = s.exception === 'pawn';
      if (old) { old.sq = s.sq; old.sure = true; old.pawn = pawn; next.push(old); continue; }
      // A guard that already stands goes on without a second start.
      const fresh = animate && !(kind === 'firewall' && this.stage.scene.reducedMotion) && !was.some(c => c.kind === kind && c.owner === s.owner);
      next.push({ kind, owner: s.owner, sq: s.sq, body, born: fresh ? 0 : 1e6, sure: true, pawn });
    }
    const gone = animate ? this.covers.filter(c => !(c.kind === 'firewall' && this.stage.scene.reducedMotion) && !next.includes(c) && c.body.root.parent) : [];
    for (const c of gone) { c.free ??= 0; c.body.stepping = undefined; }
    this.covers = [...next, ...gone];
    if (this.covers.some(c => c.free !== undefined || young(c))) this.run();
    this.stage.scene.requestRender();
    if (this.covers.length) this.want();
    return rest;
  }

  // ---- the clock --------------------------------------------------------------------------------------------------
  private pace = 1;
  private run(pace = this.pace): void {
    this.pace = pace;
    this.stopClock ??= this.stage.scene.registerTick(dt => this.tick(dt * 1000 / this.pace));
  }
  private tick(ms: number): boolean {
    for (const cast of this.casts) {
      cast.t += ms;
      if (cast.h >= 0) cast.h += ms;
      const { me, trail, gap } = cast, at = me?.root.position, last = trail.at(-1)?.at;
      if (me && at && gap < 9 && cast.h < 0 && (!last || Math.hypot(at.x - last.x, at.z - last.z) >= gap * TILE_SIZE))
        trail.push({ at: { x: at.x, y: at.y, z: at.z }, t: cast.t, frame: me.frame, left: me.foot.w < 0 });
      // A power that never strikes (its board went on without it) ends as well.
      if (cast.h >= cast.scene.life || cast.t > 6000) { this.casts.delete(cast); }
    }
    for (const c of this.covers) { c.born += ms; if (c.free !== undefined) c.free += ms; if (c.foe && c.born >= 0) { c.foe.shies?.(); c.foe = undefined; } }
    this.covers = this.covers.filter(c => c.free === undefined || c.free < MELT_MS && c.body.root.parent);
    this.stage.scene.requestRender();
    if (this.casts.size || this.covers.some(c => c.free !== undefined || young(c))) return true;
    this.stopClock?.();
    this.stopClock = undefined;
    return false;
  }
  /** A tap, a new position or an undo: every moving part goes at once. What a mark holds stays. */
  skip(): void {
    this.walkPace = undefined;
    this.casts.clear();
    clearTimeout(this.hush);
    this.covers = this.covers.filter(c => c.free === undefined);
    for (const c of this.covers) if (c.sure) c.born = c.kind === 'firewall' && fireAsked() && young(c) ? falling(c.born) : 1e6;
    this.covers = this.covers.filter(c => c.sure);
    this.stage.scene.requestRender();
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------
  /** A point of the board as the figures see it: on the same whole blocks as a foot there. */
  spot(x: number, z: number, y = BOARD_Y): Spot {
    const { stage } = this, { width, height } = stage.scene.canvas, p = stage.scratch.set(x, y, z);
    p.z += stage.shift(p.z);
    p.applyMatrix4(stage.transform);
    const cell = stepOf(stage.zoom);
    return { x: Math.round((p.x + 1) * width / 2 / cell) * cell, y: Math.round((p.y + 1) * height / 2 / cell) * cell, at: { x, y, z } };
  }
  square(sq: number, dx = 0, dz = 0): Spot {
    const { x, z } = squareToWorld(sq, this.stage.scene.flipped);
    return this.spot(x + dx * TILE_SIZE, z + FOOT_OFFSET_Z + dz * TILE_SIZE);
  }
  /** Where a figure's foot is now, also in the middle of a blow. */
  foot(body: Body): Spot {
    const { x, y, z } = body.root.position;
    return { x: body.foot.x, y: body.foot.y, at: { x, y, z } };
  }
  /** The floor under a figure, also while it flies. */
  under(body: Body): Spot { const { x, z } = body.root.position; return this.spot(x, z); }
  /** Colour a figure for a moment: the same drawing on the same pixels. `rows` counts from its foot. */
  dress(body: Body, look: Look, gone = 0, rows?: number, depth?: Spot): void {
    const at = this.foot(body);
    if (body.foot.z) this.layers.near(depth ? { ...at, at: depth.at } : at, .5).stamp(body.frame, 0, 0, body.foot.w < 0, gone, look, 0, rows);
  }

  /** Who stands on a square now: a new piece can have come. */
  at(sq: number): Body | undefined { return drawn(this.stage.scene.getPiece(sq)); }
  /** Every drawn figure on the board. */
  *bodies(): Iterable<Body> { for (let sq = 0; sq < 64; sq++) { const body = this.at(sq); if (body) yield body; } }
  private flameTimer?: ReturnType<typeof setTimeout>;
  /** The fire has its own beat only while a wall stands. */
  turn = 0;
  /** One beat of the board. True when a part of a Firewall takes its next drawing, never with reduced motion. */
  burn(): boolean {
    if (this.stage.scene.paused || this.stage.scene.reducedMotion || !this.covers.some(c => c.kind === 'firewall' && c.free === undefined)) return false;
    this.turn++;
    return true;
  }
  /** Leave the figure itself out of this frame: the power draws it. `whole`: its shade too. */
  mask(body: Body, whole = false): void { body.cardMesh.visible = false; body.root.visible = !whole; this.masked.add(body); }
  private readonly masked = new Set<Body>();

  paint(): void {
    for (const body of this.masked) body.cardMesh.visible = body.root.visible = true;
    this.masked.clear(); this.stage.breaks?.();
    figuresHere(signArt.ready);
    const asks = signArt.ready && asksNow();
    if (!this.casts.size && !this.covers.length && !this.layers.visible && !asks && !this.signs?.visible) return;
    this.stage.project();
    this.layers.start();
    const signs = signArt.ready && (asks || this.covers.length || this.signs?.visible) ? this.signs ??= new PixelLayers(this.stage, true) : undefined;
    signs?.start();
    const fires = signs && fireAsked() ? this.covers.filter(c => c.kind === 'firewall' && c.born >= 0 && c.body.square >= 0 && c.body.root.parent).map(c => ({ body: c.body, ms: c.born, free: c.free ?? -1 })) : [];
    if (signs && fireAsked() && !this.stage.scene.reducedMotion) {
      for (const c of this.covers) if (c.footX !== undefined && c.born >= -FIRE_LEAD && c.born < 0 && c.free === undefined && c.body.root.parent && c.body.square === c.sq) {
        stampOn(signs, stoneOf(this, c.body), c.body.foot.w < 0, c.footX, c.born + FIRE_LEAD);
      }
    }
    if (this.flameTimer === undefined && !this.stage.scene.reducedMotion && this.covers.some(c => c.kind === 'firewall' && c.free === undefined)) {
      this.flameTimer = setTimeout(() => {
        this.flameTimer = undefined;
        if (this.burn()) this.stage.scene.requestRender();
      }, FLAME_MS);
    }
    if (signs && fires.length) lightStones(this, signs, fires, body => stoneOf(this, body));
    for (const c of this.covers) if (c.born >= 0 && c.body.square >= 0 && c.body.root.parent && (c.kind === 'firewall' || !c.body.root.userData.walks)) {
      const shut = this.covers.some(o => o.body === c.body && o.free === undefined && (o.kind === 'ward' || o.kind === 'firewall'));
      if (!signs || !signOn(this, signs, c.kind, c.body, c.born, c.free ?? -1, !!c.pawn, shut)) coverOn(this, c.kind, c.body, c.born, c.free ?? -1, c.pawn);
    }
    if (fireAsked()) lightBodies(this, fires);
    if (signs && asks) drawAsks(this, signs);
    for (const cast of this.casts) {
      if (cast.over) this.after(cast);
      if (cast.victim && cast.h >= 0) this.rise(cast.victim, this.square(cast.target).at);
      cast.scene.draw(cast, this);
    }
    this.layers.finish();
    signs?.finish();
  }
  private rise(body: Body, { x, y, z }: Spot['at']): void {
    const { transform, scratch } = this.stage, deep = (high: number) => scratch.set(x, y + high, z).applyMatrix4(transform).z, foot = deep(0), step = deep(1) - foot;
    body.cardMesh.updateWorldMatrix(true, false);
    const card = scratch.setFromMatrixPosition(body.cardMesh.matrixWorld).applyMatrix4(transform).z;
    this.layers.rises.push({ x, z, high: step ? Math.max(0, (card - foot) / step) : 0 });
  }
  /** A still picture: the board has set new figures for the end of the move, and the captured one is gone. */
  private after(cast: Cast): void {
    const { move } = cast, stays = this.at(move.from);
    cast.victim = undefined;
    cast.me = move.swap || !stays ? this.at(move.to) : stays;
    if (cast.other) cast.other = this.at(move.swap ? move.from : move.to);
    if (cast.king && !cast.king.root.parent) cast.king = cast.me;
  }
  dispose(): void {
    clearTimeout(this.flameTimer);
    clearTimeout(this.hush);
    this.stopClock?.();
    this.casts.clear();
    this.covers = [];
    this.unhear();
    this.signs?.dispose();
    this.layers.dispose();
  }
}
