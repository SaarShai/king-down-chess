// A Board whose renderer loads later (the papercraft board, a lazy chunk). mountBoard() stays synchronous: until the
// real board is there, this keeps the last state of each call and replays it, in a fixed order, on the board that
// loads, or on the fallback board when the load or its first frame fails. A loaded board that loses its renderer for
// good (`lost`, a WebGL context that does not come back) gives way to the fallback board in the same way.
import { colorOf, type Color, type Position } from '../rules/engine';
import type { GameRules } from '../game-rules';
import type { Highlights } from '../render/marks';
import type { PlainMarks } from '../render/plain-marks';
import type { Pace } from '../render/PaintedView';
import type { Board, BoardAction, Playback } from './board-api';

export interface DeferredBoard extends Board {
  /** 'pending' until a board is mounted; then the engine that draws. */
  readonly engine: 'pending' | 'papercraft' | 'painted';
}

export function deferBoard(load: (lost: (error: unknown) => void) => Promise<Board>, fallback: (error: unknown) => Board): DeferredBoard {
  let inner: Board | undefined, engine: DeferredBoard['engine'] = 'pending', disposed = false;
  let motion: [Pace, boolean | null | undefined] | undefined, flipped: boolean | undefined, skin: string | undefined;
  let position: [Position, GameRules | undefined] | undefined, rules: GameRules | undefined;
  let symbols: [((piece: number) => HTMLImageElement) | undefined] | undefined, highlights: Highlights | undefined, marks: PlainMarks | undefined;
  let selection: [number | null, number[] | undefined, number[] | undefined] | undefined, arrival: [Map<number, number>, number | undefined, number | undefined] | undefined;
  let paused = false, coordinates: boolean | undefined;
  const effects = new Map<number, [kind: 'frozen' | 'protected', turns: number]>();

  function replay(b: Board) {
    if (motion) b.setMotion(...motion);
    if (flipped !== undefined) b.flip(flipped);
    if (coordinates !== undefined) b.setCoordinates(coordinates);
    if (skin) void b.setSkin(skin).catch(() => {});
    if (position) b.setPosition(position[0], position[1] ?? rules);
    for (const [square, [kind, turns]] of effects) { try { b.showEffect(kind, square, turns); } catch { /* the piece left */ } }
    if (symbols) b.setSymbols(...symbols);
    if (highlights) b.highlight(highlights);
    if (marks) b.mark(marks);
    if (selection) b.select(...selection);
    if (arrival) b.arrive(...arrival);
    if (paused) b.pause();
  }
  async function fallBack(error: unknown): Promise<Board> {
    const fb = fallback(error);
    if (disposed) { fb.dispose(); throw error; }
    replay(fb);
    await fb.ready();
    if (disposed) { fb.dispose(); throw error; }
    inner = fb; engine = 'painted';
    return fb;
  }
  function lost(error: unknown) {
    if (disposed || engine !== 'papercraft' || !inner) return;   // before the first frame the load path falls back itself
    inner.dispose();
    const fb = fallback(error);
    replay(fb);
    inner = fb; engine = 'painted';                              // a painted board takes calls before its first frame
    current = fb.ready().then(() => fb);
    current.catch(() => {});
  }
  const loaded: Promise<Board> = (async () => {
    let b: Board | undefined;
    try {
      const made = await load(lost);
      b = made;
      if (disposed) { made.dispose(); throw new Error('The board is disposed.'); }
      replay(made);
      await made.ready();
      if (disposed) { made.dispose(); throw new Error('The board is disposed.'); }
      inner = made; engine = 'papercraft';
      return made;
    } catch (error) {
      b?.dispose(); inner = undefined; engine = 'pending';
      if (disposed) throw error;
      // No WebGL2, a lost context, a chunk that does not load: the painted board takes over with the same state.
      return fallBack(error);
    }
  })();
  let current = loaded;
  const readyOnce = loaded.then(() => {});
  readyOnce.catch(() => {});

  return {
    get engine() { return engine; },
    ready: () => readyOnce,
    setSkin(url) { skin = url; return inner ? inner.setSkin(url) : Promise.resolve(); },
    setPosition(next, context) {
      if (context) rules = context;
      position = [structuredClone(next), context ?? rules];
      effects.clear(); highlights = undefined; selection = undefined;
      inner?.setPosition(next, context);
    },
    async play(action: BoardAction, after?: Position, onStand?: () => void): Promise<Playback> {
      const b = inner ?? await current;
      // Keep the position after the move: a board that is lost from now on gives way to a fallback that shows it.
      if (after && !('kind' in action)) position = [structuredClone(after), rules];
      return b.play(action, after, onStand);
    },
    showEffect(kind, square, turns = 1) {
      if (inner) return inner.showEffect(kind, square, turns);
      const board = position?.[0].board;
      if (!board?.[square] || !Number.isInteger(turns) || turns < 1) throw new Error('A mark needs a piece and a positive turn count.');
      effects.set(square, [kind, turns]);
      const by = kind === 'frozen' ? colorOf(board[square]) ^ 1 : colorOf(board[square]);
      return !!rules && rules.markKind((by ^ 1) as Color, by as Color, kind === 'protected') !== '';
    },
    clearEffect(square) { if (square == null) effects.clear(); else effects.delete(square); inner?.clearEffect(square); },
    setMotion(speed, reducedMotion) { motion = [speed, reducedMotion]; inner?.setMotion(speed, reducedMotion); },
    skip() { inner?.skip(); },
    pause() { paused = true; inner?.pause(); },
    resume() { paused = false; inner?.resume(); },
    setSymbols(next) { symbols = [next]; inner?.setSymbols(next); },
    highlight(h) { highlights = h; inner?.highlight(h); },
    mark(m) { marks = m; inner?.mark(m); },
    select(square, targets, captures) { selection = [square, targets, captures]; inner?.select(square, targets, captures); },
    arrive(delays, ms, rise) { arrival = inner ? undefined : [delays, ms, rise]; inner?.arrive(delays, ms, rise); },
    dispose() { disposed = true; inner?.dispose(); inner = undefined; },
    flip(black) { flipped = black; inner?.flip(black); },
    setCoordinates(shown) { coordinates = shown; inner?.setCoordinates(shown); },
  };
}
