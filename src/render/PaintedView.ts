import { StateEffects } from './effects/states';
import { drawBoardEffects } from './effects/board-effects';
import { drawDaylightFreeze } from './effects/daylight-freeze';
import { GameRules } from '../game-rules';
import { cardPlayback, keepsLiveStates, type CardPlayback } from './effects/card';
import { PromotionPlayback, loadAscension } from './effects/promotion';
import { drawWithdrawal } from './effects/check';
import { moveOverlay, type MoveOverlay } from './effects/move-overlay';
import { loadDarkGate } from './effects/dark-gate';
import { afterBoard } from './painted/after-board.mjs';
import type { TailedOverlay } from './effects/power-overlays';
import { createScene, type DaylightSceneHooks, type KingDesign, type PaintedScene } from './painted/scene.mjs';
import { A, B, G, K, L, LETTERS, M, N, O, P, PLAIN_KINGS, Q, R, S, T, colorOf, sqName, typeOf, type Color, type Move, type Position } from '../rules/engine';
import { figureUrl, selectedFigure } from '../workshop/figures';
import { drawMarks, type Highlights } from './marks';
import { boardInk, coordInk } from './board-ink';
import { listenBoardPointer, pastTap, type PreparePieceDrag } from './tap';
import { drawPlainMarks, emptyMarks, type PlainMarks, type PlainRing } from './plain-marks';

declare const __KINGDOWN_CHARACTER_RUNTIME__: boolean;

/** Animation setting: Fast plays moves at double speed, Off shows only the result. */
export type Pace = 'normal' | 'fast' | 'off';

/** What the game screen needs from a board (main.ts makes it, screen/play.ts drives it). */
export interface BoardView {
  onSquareClick: (sq: number, shift: boolean) => void;
  onDragSelect: (sq: number) => void;
  onSquareHover: (sq: number | null) => void;
  onLoadError?: (error: unknown) => void;
  /** Finish the active reply or ceremony before a skip gesture ends the scene. */
  onSkipAnimation?: () => void;
  setRules?(context: GameRules): void;
  resetEffects?(): void;
  sync(pos: Position): void;
  /** `onContact` can fire more than once, or not at all. Optional playback speed: 0.5 is half speed. */
  animateMove(pos: Position, m: Move, onContact?: (soundHandled?: boolean) => void, speed?: number, onStart?: () => void): Promise<void>;
  /** Rewind one ply; other looks may sync at once. */
  animateBack?(pre: Position, m: Move, post: Position): Promise<void>;
  prepareUndo?(pre: Position, m: Move): void;
  setLifted?(sq: number | null): void;
  setPace(pace: Pace): void;
  /** End the running move animation now; its animateMove() resolves. No-op when nothing plays. */
  skip(): void;
  /** The beaten king on `sq` topples; it stays down while the board shows this position. */
  setFallen(sq: number | null, animate?: boolean): void;
  highlight(h: Highlights): void;
  flip(black: boolean): void;
  setLabels(on: boolean): void;
  setCoords(on: boolean): void;
  ready(): Promise<void>;
  screenOf(sq: number): { x: number; y: number };
  /** The keyboard cursor's square (null: none), previewed like the square under the pointer. */
  setPreview?(sq: number | null): void;
}

/** The king sheet a side's King is drawn with: the king it plays, Spirit (White) and Shadow (Black) without powers. */
const kingDesign = (context: GameRules, c: Color): KingDesign => (context.rules.kings[c]?.king ?? PLAIN_KINGS[c]).toLowerCase() as KingDesign;

/** Canvas pixels above the board, so tall back-rank figures are not clipped. */
const HEADROOM = 64;

type RingMotion = { ring: PlainRing; start: number; duration: number; fade?: { start: number; sweep: number } };
const plainRingKey = (ring: PlainRing) => `${ring.square}:${ring.color}:${ring.role === 'actor'}:${ring.dash}:${ring.frost}`;
function ringSweep({ ring, start, duration }: RingMotion, now: number): number {
  const t = Math.max(0, Math.min(1, (now - start) / duration));
  if (!ring.frost || t === 0 || t === 1) return 1 - (1 - t) ** 3;
  // Freeze uses cubic-bezier(.2, .8, .2, 1). Solve the curve's time coordinate first.
  let u = t;
  for (let i = 0; i < 5; i++) u -= (u * (.6 + u * (u - .6)) - t) / (.6 + u * (3 * u - 1.2));
  return u * (2.4 + u * (.4 * u - 1.8));
}
const PLAIN_FADE_MS = 100;

/** The painted 2D look: the board trial's figures and capture animations driving the real game. */
export class PaintedView implements BoardView {
  context = new GameRules();
  setRules(context: GameRules): void {
    this.context = context;
    // lazySheets: the Darkness art waits for the first frame, as the other effect art does (after-board.mjs).
    if (context.rules.kings.some(king => king?.power === 'Darkness')) { if (this.options.lazySheets) afterBoard(loadDarkGate); else loadDarkGate(); }
  }
  onSquareClick: (sq: number, shift: boolean) => void = () => {};
  onDragSelect: (sq: number) => void = () => {};
  onSquareHover: (sq: number | null) => void = () => {};
  onLoadError?: (error: unknown) => void;
  onSkipAnimation?: () => void;
  canDrag = () => true;

  private canvas = document.createElement('canvas');
  private scene: PaintedScene;
  private loaded: Promise<void>;
  private disposed = false;
  private card: CardPlayback | null = null;
  /** The drawing over a move that keeps its real walk or attack (king powers, special moves). */
  private overlay: MoveOverlay | null = null;
  private overlayMs = -1;
  /** A landing that outlives its move: it keeps its own clock across the sync, so it fades instead of cutting off. */
  private tail: { overlay: MoveOverlay; ms: number; at: number; rate: number; until: number } | null = null;
  /** The running promotion reveal (ticket 86): reduced motion or a hidden page ends it like a card. */
  private reveal: PromotionPlayback | null = null;
  private cardStates = new StateEffects();
  private skippedMark?: { after: Position; owner: Color };
  private moveSquares?: ReadonlySet<number>;
  private undoPending = false;
  private events = new AbortController();
  private gridPointer?: ReturnType<typeof listenBoardPointer>;
  private resize: ResizeObserver;
  private pos: Position | null = null;
  private symbols?: (piece: number) => HTMLImageElement;
  private marks: Highlights = {};
  private plainMarks: PlainMarks = emptyMarks();
  private plainRings = new Map<string, RingMotion>();
  private plainRouteFade?: { at: number; paths: PlainMarks['paths']; steps: PlainMarks['steps'] };
  private stateEffects = new StateEffects();
  private frozen?: ReadonlySet<number>;
  private hovered: number | null = null;
  private tap: PointerEvent | null = null;
  private tapSq: number | null = null; // the square under the press: a tap acts on it
  private dragFrom: number | null = null;
  private dragArmed = false;
  private pace: Pace = 'normal';
  /** Marker size factor: >1 on boards under 700 px, so a phone's markers stay visible. */
  private mark = 1;
  private coords = true;
  private width = 960;
  private fallen: { pos: Position; sq: number; painted: boolean } | null = null;
  private motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  /** The host's motion setting; null follows the system setting. */
  private reducedMotion: boolean | null = null;
  /** Keyboard cursor square, previewed like the hovered square. */
  private cursor: number | null = null;

  /**
   * options.floor: the colour round the board (default: the scene's own floor, as the plugin page draws it);
   * null leaves the canvas clear there, so the page's floor shows (the game).
   * options.liveInput: a board tap during playback ends the move and acts at once; other controls keep their own press.
   * options.quiet: no coordinates, no atmosphere frame, no passive king effects and no resting-pawn motion.
   * options.daylight: web idle, capture and Freeze effects. sceneHooks connect the interface to contact and fall.
   * options.holdStills, options.lazySheets, options.onArtError: the scene options of the same names (scene.d.mts); with lazySheets the Darkness art also waits for the first frame.
   * All default to false; only the new interface turns them on.
   */
  constructor(private container: HTMLElement, private options: { floor?: string | null; webInk?: boolean; allowModalAndNavigation?: boolean; liveInput?: boolean; quiet?: boolean; daylight?: boolean; sceneHooks?: DaylightSceneHooks; holdStills?: boolean; lazySheets?: boolean; plainMarks?: boolean; initialBoardArt?: string; progressiveArt?: boolean; onArtError?: (url: string) => void } = {}) {
    container.classList.add('painted');
    this.canvas.width = 960; this.canvas.height = 960 + HEADROOM; // resolution 1 until the first resize
    container.appendChild(this.canvas);
    this.scene = createScene({ canvas: this.canvas, pieces: { P, N, B, R, Q, K, S, L, M, G, A, O, typeOf, colorOf, sqName, LETTERS }, headroom: HEADROOM, kings: [kingDesign(this.context, 0), kingDesign(this.context, 1)], floor: options.floor, characterRuntime: typeof __KINGDOWN_CHARACTER_RUNTIME__ !== 'undefined' && __KINGDOWN_CHARACTER_RUNTIME__, holdStills: options.holdStills, lazySheets: options.lazySheets, initialBoardArt: options.initialBoardArt, progressiveArt: options.progressiveArt, onArtError: options.onArtError, daylight: options.daylight ? options.sceneHooks ?? {} : undefined });
    this.scene.setDecorate((ctx, scene, layer, row) => {
      this.drawMarks(ctx, scene, layer, row);
      if (this.frozen?.size && (layer === 'under' || row === 7)) drawDaylightFreeze(ctx, scene, this.frozen, layer === 'over', this.width);
    });
    // The game opts in to quiet-move gaits, the selected figure's idle and the framed, warm board
    // (the trial and the trailer keep the plain scene).
    const signal = this.events.signal;
    this.motionQuery.addEventListener('change', () => this.applyLively(), { signal });
    // The kings' effects redraw the board about 30 times a second: not while the tab is hidden.
    document.addEventListener('visibilitychange', () => this.applyLively(), { signal });
    this.applyLively();
    if (options.quiet) this.setCoords(false);
    // Show the canvas after its first frame. A hidden tab becomes ready when it can draw.
    this.canvas.style.visibility = 'hidden';
    this.loaded = this.scene.load().catch(error => { if (!this.disposed) this.onLoadError?.(error); }).then(() => new Promise<void>(resolve => {
      if (this.disposed) { resolve(); return; }
      requestAnimationFrame(() => { if (!this.disposed) this.canvas.style.visibility = ''; resolve(); });
    }));
    // Keep the square board as large as the container allows.
    this.resize = new ResizeObserver(([entry]) => {
      if (this.disposed) return;
      const box = entry.contentRect; // excludes the padding that keeps the title card clear
      const width = Math.floor(Math.min(box.width, box.height * 960 / (960 + HEADROOM)));
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${width * (960 + HEADROOM) / 960}px`;
      this.width = width;
      this.mark = Math.max(1, 700 / width);
      this.setCoords(this.coords);
      // Enough backing pixels for this size on this screen, in quarter steps, at most 2×.
      this.scene.setResolution(Math.min(2, Math.max(1, Math.ceil(width * devicePixelRatio / 960 * 4) / 4)));
    });
    this.resize.observe(container);
    let skippedPointer: number | null = null;
    const consume = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (!options.liveInput) {
      document.addEventListener('pointerdown', e => {
        skippedPointer = null;
        if (e.button !== 0 || !this.canvas.getClientRects().length || !(this.scene.animating || this.scene.falling)
          || (e.target instanceof Element && e.target.closest('#undo'))) return;
        if (this.options.allowModalAndNavigation) {
          const target = e.target as Element;
          const link = target.closest?.('a[href]') as HTMLAnchorElement | null;
          if (target.closest?.('dialog:modal') || (link && ['http:', 'https:'].includes(link.protocol) && (link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search))) return;
        }
        skippedPointer = e.pointerId;
        this.clearPointer(); this.onSkipAnimation?.(); this.skip(); consume(e);
      }, { capture: true, signal });
      document.addEventListener('pointerup', e => { if (e.pointerId === skippedPointer) consume(e); }, { capture: true, signal });
      document.addEventListener('click', e => {
        if (skippedPointer == null || e.detail === 0) return;
        skippedPointer = null; consume(e);
      }, { capture: true, signal });
      document.addEventListener('pointercancel', () => { skippedPointer = null; }, { capture: true, signal });
    }
    this.canvas.addEventListener('pointerdown', e => {
      if (options.liveInput && this.animating) { this.onSkipAnimation?.(); this.skip(); }
      this.onDown(e);
    }, { signal });
    // Keep piece drags; a touch that starts elsewhere can scroll the screen.
    this.canvas.addEventListener('touchstart', e => { if (this.dragFrom != null && this.canDrag()) e.preventDefault(); }, { passive: false, signal });
    this.canvas.addEventListener('pointermove', e => this.onMove(e), { signal });
    this.canvas.addEventListener('pointerup', e => this.onUp(e), { signal });
    this.canvas.addEventListener('pointercancel', () => this.clearPointer(), { signal });
    this.canvas.addEventListener('pointerleave', () => this.hover(null), { signal });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.card = null;
    this.gridPointer?.dispose(); this.events.abort(); this.resize.disconnect(); this.clearPointer(); this.scene.dispose();
    this.pos = null; this.marks = {}; this.symbols = undefined; this.stateEffects.dispose(); this.cardStates.dispose(); this.moveSquares = undefined; this.skippedMark = undefined;
  }

  sync(pos: Position): void {
    if (this.disposed) return;
    this.gridPointer?.cancel();
    this.card = null;
    this.moveSquares = undefined;
    this.stateEffects.sync(this.context, pos, this.time, this.motion() && !document.hidden);
    const skipped = this.skippedMark; this.skippedMark = undefined;
    if (skipped && skipped.after.ply === pos.ply && skipped.after.turn === pos.turn
      && skipped.after.board.every((value, sq) => value === pos.board[sq])
      && JSON.stringify(skipped.after.marks) === JSON.stringify(pos.marks)) this.stateEffects.settleMark(skipped.owner);
    this.pos = pos;
    this.scene.setKings([kingDesign(this.context, 0), kingDesign(this.context, 1)]);
    // The design that plays as `T` (ticket 17) stands as its Workshop figure.
    const d = this.context.playedDesign(), id = d && selectedFigure(d).id;
    this.scene.setFigure(T, id ? [figureUrl(id, 0), figureUrl(id, 1)] : null);
    const shown = this.symbols ? { ...pos, board: new Uint8Array(64) } : pos;
    if (this.options.daylight) {
      this.frozen = new Set(this.stateEffects.frames.filter(state => state.kind === 'freeze' && state.clear == null).map(state => state.sq));
      this.scene.setPosition(shown, this.frozen);
    } else this.scene.setPosition(shown);
    const sq = this.fallen?.pos === pos ? this.fallen.sq : null;
    this.scene.setFallen(sq, false, this.fallRotation(sq), 1, undefined, this.fallen?.painted);
    this.wakeStateEffects();
  }

  setSymbols(symbols?: (piece: number) => HTMLImageElement): void {
    // A resync ends the running move; the plugin sets the same symbols after every view.
    if (symbols === this.symbols) {
      if (symbols && this.options.progressiveArt) this.scene.redraw();
      return;
    }
    if (symbols && this.fallen?.painted) this.fallen.painted = false;
    this.symbols = symbols;
    if (this.pos) this.sync(this.pos);
  }

  setFallen(sq: number | null, animate = true, painted = false): void {
    painted = !!this.options.daylight && painted;
    this.fallen = sq == null || !this.pos ? null : { pos: this.pos, sq, painted };
    const impact = this.options.daylight && animate && sq != null ? this.options.sceneHooks?.onKingImpact : undefined;
    const moving = animate && this.motion() && (!this.options.daylight || !document.hidden);
    this.scene.setFallen(sq, moving, this.fallRotation(sq), this.pace === 'fast' ? 0.5 : 1, impact && (square => impact(square, true)), painted);
    if (impact && sq != null && !moving) impact(sq, false);
  }

  private fallRotation(sq: number | null): number {
    const col = sq == null ? -1 : this.scene.cell(sq).col, value = sq == null ? 0 : this.pos?.board[sq] ?? 0;
    // White faces right and black left, so the same rotation falls opposite ways. On an edge column he falls inward.
    return col === 0 || col === 7 ? (col === 0 ? 1.5 : -1.5) * (value && colorOf(value) ? -1 : 1) : -1.5;
  }

  async animateMove(pos: Position, m: Move, onContact?: (soundHandled?: boolean) => void, speed?: number, onStart?: () => void): Promise<void> {
    if (this.disposed) return;
    if (this.card) this.skip();
    if (this.pos !== pos) this.sync(pos);
    this.skippedMark = undefined;
    if (this.options.daylight) {
      if (m.power === 'freeze') return;
      if (!this.motion() || document.hidden) {
        let soundHandled = false;
        m.captures.forEach((square, i) => { soundHandled = this.options.sceneHooks?.onCaptureContact?.(square, false, i > 0) === true || soundHandled; });
        if (m.captures.length) onContact?.(soundHandled);
        return;
      }
    }
    this.stateEffects.release(this.time, this.motion() && !document.hidden);
    const card = cardPlayback(this.context, pos, m);
    if (card) {
      // A card that ends check keeps the withdrawal that release() started; skip() would settle it.
      const withdrawn = this.stateEffects.withdrawn;
      this.skip();
      this.stateEffects.withdrawn = withdrawn;
      if (!this.motion() || document.hidden) return;
      this.card = card;
      // The Mercy hop keeps the live shelters, so they fade as they do under his walk.
      const moving = keepsLiveStates(card.action.id) ? new Set([m.from, m.to]) : undefined;
      this.moveSquares = moving;
      try {
        const completed = await this.scene.play(m, { effect: card, onContact, onStart, targetMs: this.options.plainMarks ? 900 : undefined, finishSwapOnArrival: this.options.plainMarks, speed: speed == null ? (this.pace === 'fast' ? 0.5 : 1) : 1 / speed });
        if (completed && this.card === card) {
          this.stateEffects.sync(this.context, card.after, this.time, this.motion() && !document.hidden);
          // The card already reveals its new material; its persistent hold must not start again.
          if (m.power === 'freeze' || m.power === 'giftring' || m.power === 'ward' || m.power === 'firewall') this.stateEffects.settleMark(pos.turn);
        }
      } finally {
        if (this.card === card) this.card = null;
        if (moving && this.moveSquares === moving) this.moveSquares = undefined;
      }
      return;
    }
    if (this.pace === 'off') return;
    // Marks, passes, replacements and area pushes have no single-piece motion.
    // The caller syncs the resulting board after this resolves.
    if (m.pass || m.drop !== undefined || m.power === 'freeze' || m.power === 'giftring' || m.power === 'ward' || m.power === 'sacrifice' || m.pushes) return;
    // The scene scales duration; the caller gives playback speed.
    const moving = new Set([m.from, m.to, ...m.captures, ...(m.shove ? [m.shove.from, m.shove.to] : []), ...(m.castle ? [m.castle.from, m.castle.to] : [])]);
    this.moveSquares = moving;
    const rate = speed == null ? (this.pace === 'fast' ? 0.5 : 1) : 1 / speed;
    if (m.promo) void loadAscension();
    const overlay = this.motion() && !document.hidden ? moveOverlay(this.context, pos, m) : null;
    this.overlay = overlay;
    this.overlayMs = -1;
    try {
      const arrived = await this.scene.play(m, { onContact, onStart, speed: rate, targetMs: this.options.plainMarks ? 900 : undefined, finishSwapOnArrival: this.options.plainMarks });
      if (arrived && overlay && this.overlay === overlay) this.startTail(overlay, rate);
      // A promotion reveals the chosen piece after the pawn arrives (ticket 86). Motion off shows it at once.
      if (arrived && m.promo && this.moveSquares === moving && this.motion() && !document.hidden && !this.symbols) {
        const reveal = this.reveal = new PromotionPlayback(pos, m, this.context.makeMove(pos, m));
        try { await this.scene.play(reveal.scene, { effect: reveal, speed: rate }); }
        finally { if (this.reveal === reveal) this.reveal = null; }
      }
    }
    finally { if (this.moveSquares === moving) this.moveSquares = undefined; if (this.overlay === overlay) this.overlay = null; }
  }

  private startTail(overlay: MoveOverlay, rate: number): void {
    const ms = (overlay as Partial<TailedOverlay>).tailMs;
    if (!ms || !this.motion() || document.hidden) return;
    this.tail = { overlay, ms: this.overlayMs, at: this.time, rate, until: this.overlayMs + ms };
    this.scene.keepAwake(ms * rate + 40);
  }

  async animateBack(pre: Position, m: Move, post: Position): Promise<void> {
    this.tail = null;
    if (this.undoPending) {
      this.undoPending = false;
      await this.scene.rewindUndo();
      if (this.pos === pre) this.sync(pre);
      return;
    }
    this.sync(post);
    // A shot has no travel. A removed or changed figure has no reverse scene move.
    if (this.motion() && !m.pass && !m.promo && !m.selfRemove && m.from !== m.to
      && post.board[m.to] === pre.board[m.from]) {
      const moving = new Set([m.from, m.to]); this.moveSquares = moving;
      try { await this.scene.play({ from: m.to, to: m.from, captures: [], swap: m.swap }, { speed: this.pace === 'fast' ? 0.5 : 1 }); }
      finally { if (this.moveSquares === moving) this.moveSquares = undefined; }
    }
    // A new position cancels the old rewind; never draw it over that position.
    if (this.pos === post) this.sync(pre);
  }

  setLifted(sq: number | null): void { this.scene.setLifted(this.pace !== 'off' ? sq : null, !(this.reducedMotion ?? this.motionQuery.matches)); }
  /** Swap the board art; square geometry does not change. */
  setSkin(url: string): Promise<void> { return this.scene.setBoardArt(url); }
  /** The host can override the system motion setting. Null follows the system. */
  setReducedMotion(on: boolean | null): void { this.reducedMotion = on; this.applyLively(); }
  /** True while a move or a king fall still plays. */
  get animating(): boolean { return this.scene.animating || this.scene.falling; }
  pause(): void { if (this.options.daylight) this.scene.pause(); }
  resume(): void { if (this.options.daylight) this.scene.resume(); }
  get time(): number { return this.options.daylight ? this.scene.time : performance.now(); }
  get momentScale(): number { return this.width / 960; }
  momentFigure(square: number, snapshot: boolean) { return this.scene.momentFigure(square, snapshot); }
  /** The selected piece and its targets, with no mark: its idle plays and the frames of its moves load. */
  setSelected(sq: number | null, moves: number[] = [], captures: number[] = []): void { this.scene.setSelected(sq, moves, captures); }
  /** Opt-in marks on the scene's under-layer. The old page keeps its own marks. */
  setPlainMarks(marks: PlainMarks): void {
    if (!this.options.plainMarks || this.disposed) return;
    const previous = this.plainMarks;
    this.plainMarks = marks;
    const now = performance.now(), motion = this.motion() && !document.hidden;
    if (!motion) {
      this.plainRings.clear();
      this.plainRouteFade = undefined;
      this.scene.redraw();
      return;
    }

    const rings = marks.rings.filter(ring => ring.role !== 'state');
    const actor = rings.find(ring => ring.role === 'actor');
    const oldKeys = new Set(previous.rings.map(plainRingKey));
    const active = new Set(rings.map(plainRingKey));
    let until = now, targets = actor ? 1 : 0;
    for (const ring of rings) {
      const key = plainRingKey(ring), prior = this.plainRings.get(key);
      const duration = ring.frost ? 160 : 140;
      const delay = ring.role === 'actor' ? 0 : targets++ * (ring.frost ? 26 : 22);
      const start = prior?.start ?? (oldKeys.has(key) ? -Infinity : now + delay);
      this.plainRings.set(key, { ring, start, duration });
      until = Math.max(until, start + duration);
    }
    for (const ring of previous.rings) {
      const key = plainRingKey(ring);
      if (ring.role === 'state' || active.has(key)) continue;
      const prior = this.plainRings.get(key) ?? { ring, start: -Infinity, duration: 140 };
      this.plainRings.set(key, { ...prior, fade: { start: now, sweep: ringSweep(prior, now) } });
      until = Math.max(until, now + PLAIN_FADE_MS);
    }
    if (rings.length) this.plainRouteFade = undefined;
    else if (previous.paths.length || previous.steps.length) {
      this.plainRouteFade = { at: now, paths: previous.paths, steps: previous.steps };
      until = Math.max(until, now + PLAIN_FADE_MS);
    }
    if (until > now) this.scene.keepAwake(until - now + 32);
    else this.scene.redraw();
  }
  /** The figures on `delays` (square: ms) rise into place; an empty map ends it. */
  arrive(delays: Map<number, number>, ms?: number, rise?: number): void { this.scene.arrive(delays, ms, rise); }

  setPace(pace: Pace): void { this.pace = pace; this.stateEffects.rate = pace === 'fast' ? 2 : 1; if (pace === 'off') this.skip(); this.applyLively(); }
  prepareUndo(pre: Position, m: Move): void {
    this.tail = null;
    this.undoPending = this.motion() && !document.hidden && this.scene.prepareUndo(m, pre);
    if (this.undoPending) this.pos = pre;
  }
  /** After skipping playback, discard history before another game's first position. */
  resetEffects(): void { this.tail = null; this.stateEffects.dispose(); this.cardStates.dispose(); this.skippedMark = undefined; this.scene.resetKingEffects(); }
  skip(options: { keepStates?: boolean } = {}): void {
    if (this.card && ['freeze', 'giftring', 'ward', 'firewall'].includes(this.card.move.power ?? '')) this.skippedMark = { after: this.card.after, owner: this.card.before.turn };
    this.card = null;
    this.reveal = null;
    this.tail = null;
    this.moveSquares = undefined;
    if (!options.keepStates) this.stopStateEffects();
    if (this.scene.animating && !this.undoPending) this.scene.cancel();
    if (this.scene.falling) this.scene.setFallen(this.fallen?.sq ?? null, false, this.fallRotation(this.fallen?.sq ?? null), 1, undefined, this.fallen?.painted);
  }

  /**
   * The selected figure breathes. Kings and resting pawns move while motion is on and the tab is visible.
   * Reduced motion keeps the slide and victim fade.
   */
  private applyLively(): void {
    // Reduced motion or a hidden page ends a card or a promotion reveal at once; the caller then shows the result.
    if ((this.card || this.reveal || this.options.daylight && this.animating) && (!this.motion() || document.hidden)) this.skip();
    const motion = this.motion(), shown = motion && !document.hidden, quiet = !!this.options.quiet;
    if (this.pace === 'off') this.scene.setLifted(null);
    if (!shown) { this.stateEffects.settle(); this.overlay = null; this.tail = null; }
    if (!shown && this.options.plainMarks) { this.plainRings.clear(); this.plainRouteFade = undefined; }
    this.scene.setReducedMotion(!shown);
    this.scene.setLively({ ambient: quiet && !this.options.daylight, moves: motion, atmosphere: !quiet, captures: motion, idle: motion, kings: shown && !quiet, pawns: shown && !quiet });
  }

  highlight(h: Highlights): void {
    if (this.disposed) return;
    const ended = this.marks.check != null && h.check == null ? this.marks.check : null;
    this.marks = h;
    this.container.classList.toggle('king-in-check', h.check != null);
    this.scene.setSelected(h.selected ?? null, h.moves ?? [], h.captures ?? []);
    const now = this.time, motion = this.motion() && !document.hidden;
    if (ended != null) this.stateEffects.endCheck(ended, now, motion);
    this.stateEffects.signal('archer', h.shots?.length ? `${h.selected}:${h.shots}` : '', now, motion);
    this.stateEffects.signal('swap', h.swaps?.length ? `${h.selected}:${h.swaps}` : '', now, motion);
    this.stateEffects.signal('shove', h.shoveTo?.length ? JSON.stringify(h.shoveTo) : '', now, motion);
    this.stateEffects.signal('hint', h.hint?.length ? String(h.hint) : '', now, motion);
    this.stateEffects.signal('check', h.check != null ? `${h.check}:${JSON.stringify(h.checkers)}` : '', now, motion, this.stateEffects.forward);
    this.updateGhostEffect();
    this.wakeStateEffects();
    this.aim();
    this.scene.redraw();
  }

  setPreview(sq: number | null): void {
    if (this.disposed || sq === this.cursor) return;
    this.cursor = sq;
    this.updateGhostEffect();
    this.scene.redraw();
  }

  /** Markers animate only while animations are on and the system allows motion. */
  motion(): boolean { return this.pace !== 'off' && !(this.reducedMotion ?? this.motionQuery.matches); }

  flip(black: boolean): void { this.scene.setFlipped(black); }
  setLabels(on: boolean): void { this.scene.setLabels(on); }
  setCoords(on: boolean): void {
    this.coords = on;
    if (this.options.webInk) { const ink = coordInk(this.width); this.scene.setCoords(on && ink.shown, ink.size, ink.inset); }
    else this.scene.setCoords(on, 13 * this.mark, 14);
  }
  ready(): Promise<void> { return this.loaded; }
  /** [white, black] king designs on the board, and the ones last drawn (for the browser checks). */
  get kings(): { set: KingDesign[]; drawn: (KingDesign | null)[] } { return { set: this.scene.kings, drawn: this.scene.drawnKings }; }

  screenOf(sq: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect(), { col, row } = this.scene.cell(sq), k = r.width / 960, t = this.scene.TILE;
    return { x: r.left + (this.scene.PAD + (col + 0.5) * t) * k, y: r.top + (HEADROOM + this.scene.PAD + (row + 0.5) * t) * k };
  }

  /** Point the selected Archer or Pawn at a hovered target. */
  private aim(): void {
    const h = this.hovered, m = this.marks;
    this.scene.setAim(h != null && [...(m.captures ?? []), ...(m.moves ?? [])].includes(h) ? h : null);
  }

  private stopStateEffects(): void { this.stateEffects.settle(); }

  private wakeStateEffects(): void {
    if (this.disposed || !this.motion() || document.hidden) return;
    const remaining = this.stateEffects.remaining(this.time);
    if (remaining > 0) this.scene.keepAwake(remaining + 40);
  }

  private updateGhostEffect(): void {
    const sq = this.hovered ?? this.cursor;
    const key = sq != null && this.marks.moves?.includes(sq) ? `${this.marks.selected}:${sq}` : '';
    this.stateEffects.signal('ghost', key, this.time, this.motion() && !document.hidden);
    this.wakeStateEffects();
  }

  private drawMarks(ctx: CanvasRenderingContext2D, scene: PaintedScene, layer: 'under' | 'over', row?: number): void {
    const { PAD, TILE } = scene, m = this.marks;
    // Move dots go over the last row of figures: a large figure on the square in front would hide them.
    if (this.options.plainMarks && (layer === 'under' || row === 7)) {
      const now = performance.now(), pixel = 960 / Math.max(1, this.width);
      const route = this.plainRouteFade;
      const routeOpacity = route ? 1 - (now - route.at) / PLAIN_FADE_MS : 1;
      if (routeOpacity <= 0) this.plainRouteFade = undefined;
      const fading: (PlainRing & { sweep: number; opacity: number })[] = [];
      for (const [key, { ring, fade }] of this.plainRings) {
        if (!fade) continue;
        const opacity = 1 - (now - fade.start) / PLAIN_FADE_MS;
        if (opacity <= 0) this.plainRings.delete(key);
        else fading.push({ ...ring, sweep: fade.sweep, opacity });
      }
      const rings = this.plainMarks.rings.map(ring => {
        const animation = ring.role === 'state' ? undefined : this.plainRings.get(plainRingKey(ring));
        return animation ? { ...ring, sweep: ringSweep(animation, now) } : ring;
      });
      const paths = route && routeOpacity > 0 ? route.paths : this.plainMarks.paths;
      const steps = route && routeOpacity > 0 ? route.steps : this.plainMarks.steps;
      const all = [...fading, ...rings], dot = (ring: PlainRing) => ring.shape === 'dot';
      if (layer === 'over') drawPlainMarks(ctx, scene, { ...emptyMarks(), rings: all.filter(dot) }, pixel);
      else drawPlainMarks(ctx, scene, { ...this.plainMarks, rings: all.filter(ring => !dot(ring)), paths, steps }, pixel, routeOpacity > 0 ? routeOpacity : 1);
    }
    if (!this.options.plainMarks && layer === 'under') {
      const box = (sq: number) => { const c = scene.cell(sq); return { x: PAD + c.col * TILE, y: PAD + c.row * TILE }; };
      ctx.save();
      // The last move: a warm wash, strong enough for both stone colours (Hint keeps the outline).
      for (const sq of m.last ?? []) { const b = box(sq); ctx.fillStyle = '#e6b84a6e'; ctx.fillRect(b.x, b.y, TILE, TILE); }
      ctx.restore();
    }
    const piece = m.selected != null ? this.pos?.board[m.selected] ?? 0 : 0;
    if (!this.options.plainMarks && !scene.animating) drawMarks(ctx, scene, layer, {
      marks: m, piece, preview: this.hovered ?? this.cursor, k: this.mark, px: 960 / Math.max(1, this.width), board: this.pos?.board,
      ghost: !this.symbols ? undefined : (ctx, piece, sq, opacity = 0.4) => {
        const cell = scene.cell(sq);
        ctx.save(); ctx.globalAlpha = opacity;
        ctx.drawImage(this.symbols!(piece), PAD + cell.col * TILE + 14, PAD + cell.row * TILE + 14, TILE - 28, TILE - 28);
        ctx.restore();
      },
      ink: this.options.webInk ? boardInk(this.width) : undefined,
    }, row);
    const now = this.time;
    const cardStates = !!this.card && !keepsLiveStates(this.card.action.id);
    if (cardStates && layer === 'under') this.cardStates.sync(this.context, this.card!.shown, now, false);
    // A card that ends check: its withdrawal belongs to the live board's state, not to the card's shown frames.
    const cardWithdrawal = this.card && layer === 'under' ? this.stateEffects.withdrawal(now, this.motion() && !document.hidden) : undefined;
    if (cardWithdrawal && !this.options.plainMarks) drawWithdrawal(ctx, scene, cardWithdrawal.king, cardWithdrawal.progress);
    // Keep unaffected states visible during playback. The scene owns moving figures and their material.
    if (!this.options.plainMarks) drawBoardEffects(ctx, scene, layer, row, cardStates ? this.cardStates : this.stateEffects, scene.animating ? {} : m,
      this.width, now, this.motion() && !document.hidden, !!this.symbols, scene.animating ? null : this.hovered ?? this.cursor, piece,
      cardStates ? undefined : this.moveSquares, this.pos?.board);
    // The frame that ends the move has no action clock yet no tail either: it holds the last time, so the material never blinks.
    if (this.overlay) {
      this.overlayMs = scene.actionElapsed ?? this.overlayMs;
      if (this.overlayMs >= 0) this.overlay.draw(ctx, scene, layer, row, this.overlayMs);
    }
    if (this.tail) {
      const ms = this.tail.ms + (now - this.tail.at) / this.tail.rate;
      if (ms >= this.tail.until) this.tail = null;
      else this.tail.overlay.draw(ctx, scene, layer, row, ms);
    }
    if (scene.animating) return;
    if (layer === 'under' && this.symbols && this.pos) {
      this.pos.board.forEach((piece, sq) => {
        if (!piece) return;
        const cell = scene.cell(sq);
        const image = this.symbols!(piece);
        const x = PAD + cell.col * TILE, y = PAD + cell.row * TILE;
        if (this.options.progressiveArt && !(image.complete && image.naturalWidth)) scene.drawToken(ctx, piece, x + TILE / 2, y + TILE / 2);
        else ctx.drawImage(image, x + 14, y + 14, TILE - 28, TILE - 28);
      });
    }
  }

  private pick(e: PointerEvent): number | null {
    const r = this.canvas.getBoundingClientRect();
    return this.scene.squareAt((e.clientX - r.left) * 960 / r.width, (e.clientY - r.top) * 960 / r.width);
  }

  /** The web game's accessible grid sits above the canvas and still handles ordinary clicks. */
  bindGridDrag(grid: HTMLElement, prepare: PreparePieceDrag): void {
    this.gridPointer?.dispose();
    this.gridPointer = listenBoardPointer(grid, { prepare, pick: event => this.pick(event) });
  }

  private ownPieceAt(sq: number): boolean {
    const v = this.pos?.board[sq] ?? 0;
    return v !== 0 && colorOf(v) === this.pos!.turn;
  }

  private clearPointer(): void {
    if (this.tap && this.canvas.hasPointerCapture(this.tap.pointerId)) this.canvas.releasePointerCapture(this.tap.pointerId);
    this.tap = null; this.tapSq = null; this.dragFrom = null; this.dragArmed = false;
  }

  // A tap (see pastTap) is onSquareClick on the pressed square;
  // dragging an own piece selects it and releases onto the target square.
  private onDown(e: PointerEvent): void {
    if (this.tap) { this.clearPointer(); return; }
    this.tap = e;
    if (e.button !== 0) return;
    const sq = this.tapSq = this.pick(e);
    if (sq == null || !this.ownPieceAt(sq) || !this.canDrag()) return;
    this.dragFrom = sq;
    this.canvas.setPointerCapture(e.pointerId);
  }

  private onMove(e: PointerEvent): void {
    const d = this.tap;
    if (d && this.dragFrom != null && !this.dragArmed && pastTap(d, e)) {
      this.dragArmed = true;
      this.onDragSelect(this.dragFrom);
    }
    this.hover(this.pick(e));
  }

  private onUp(e: PointerEvent): void {
    const d = this.tap, sq = this.tapSq, from = this.dragFrom, armed = this.dragArmed;
    this.clearPointer();
    if (e.button !== 0 || d?.pointerId !== e.pointerId) return;
    if (!pastTap(d, e)) {
      if (sq != null) this.onSquareClick(sq, e.shiftKey);
      return;
    }
    if (from == null) return;
    if (!armed) this.onDragSelect(from);
    this.onSquareClick(this.pick(e) ?? from, e.shiftKey);
  }

  private hover(sq: number | null): void {
    if (sq === this.hovered) return;
    this.hovered = sq;
    this.updateGhostEffect();
    this.aim();
    this.scene.redraw();
    this.onSquareHover(sq);
  }
}
