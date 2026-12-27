/** Game state (no rendering) and the AI worker wrapper. */
import type { Color, Move, Position, Status } from './rules/engine';
import { DEFAULT_RULES, type Rules } from './rules/rules';
import type { SearchOptions, SearchResult } from './ai/search';
import { GameRules } from './game-rules';

export type Side = 'human' | 'ai';

/**
 * The side that Resign gives up on this device: its own side in a game link, the person's side
 * against the computer, else (two people on one device) the side to move. Null when no person plays.
 */
export function resigningSide(sides: readonly [Side, Side], turn: Color, linkSide: Color | null): Color | null {
  if (linkSide != null) return linkSide;
  if (sides[0] === sides[1]) return sides[0] === 'human' ? turn : null;
  return sides[0] === 'human' ? 0 : 1;
}

export class Game {
  private owned: GameRules;
  private lifetime = {};
  get context(): GameRules { return this.owned; }
  get rules(): Rules { return this.owned.rules; }
  get identity(): object { return this.lifetime; }
  pos!: Position;
  backRank = '';
  history: { pos: Position; move: Move; lan: string }[] = [];
  status: Status = 'playing';
  private cache: Move[] | null = null;
  /** Occurrences per position (board + side to move) for threefold repetition. */
  private seen = new Map<string, number>();

  constructor(backRank?: string, rules: Partial<Rules> = DEFAULT_RULES) {
    this.owned = new GameRules(rules);
    this.newGame(backRank);
  }

  newGame(backRank?: string, rules?: Partial<Rules>): void {
    const context = rules ? new GameRules(rules) : this.owned;
    const army = backRank ?? context.randomBackRank();
    const pos = context.startPosition(army);
    this.owned = context;
    this.lifetime = {};
    this.backRank = army;
    this.pos = pos;
    this.history = [];
    this.seen.clear();
    this.cache = null;
    this.update();
  }

  /** Start from an arbitrary position (FEN via ?fen=… for testing and sharing). */
  load(pos: Position, rules?: Partial<Rules>): void {
    if (rules) this.owned = new GameRules(rules);
    this.lifetime = {};
    this.backRank = '';
    this.pos = pos;
    this.history = [];
    this.seen.clear();
    this.cache = null;
    this.update();
  }

  /** The repetition key: the exact board, the side to move and the rule-dependent resource access (`repetitionIdentity`). */
  private key(): string { return this.context.repetitionIdentity(this.pos); }

  /** Count the current position, then set `status`; a position met 3 times is a repetition draw. */
  private update(): void {
    const key = this.key();
    this.seen.set(key, (this.seen.get(key) ?? 0) + 1);
    this.setStatus(key);
  }

  /** One legal list for each position: `status` reads the list that `legal` keeps. */
  private setStatus(key = this.key()): void {
    const s = this.context.status(this.pos, () => this.legal);
    this.status = s === 'playing' && this.rules.threefold && (this.seen.get(key) ?? 1) >= 3 ? 'drawRepetition' : s;
  }

  /** The board after a recorded ply, including the last position. */
  positionAfter(ply: number): Position { return ply === this.history.length ? this.pos : this.history[ply].pos; }

  get legal(): Move[] { return (this.cache ??= this.context.legalMoves(this.pos)); }
  get inCheck(): boolean { return this.context.inCheck(this.pos); }

  play(m: Move): void {
    this.history.push({ pos: this.pos, move: m, lan: this.context.toLan(this.pos, m) });
    this.pos = this.context.makeMove(this.pos, m);
    this.cache = null;
    this.update();
  }

  /** Take back one ply. `history` keeps the position before each move, so no replay is needed. */
  undo(): boolean {
    const last = this.history.pop();
    if (!last) return false;
    const key = this.key(), n = (this.seen.get(key) ?? 1) - 1;
    if (n > 0) this.seen.set(key, n); else this.seen.delete(key);
    this.pos = last.pos;
    this.cache = null;
    this.setStatus();
    return true;
  }

  /** Old recordings may cross a newly recognised material draw, but no other end. */
  canReplayMove(): boolean {
    return this.status === 'playing' || (this.status === 'drawMaterial' && !this.context.wasMaterialDraw(this.pos)
      && !(this.rules.threefold && (this.seen.get(this.key()) ?? 0) >= 3));
  }

  /** Replay long-algebraic moves (autosave restore). Stops when the game ends or a move is not legal. */
  playLan(lans: readonly string[], source?: 'recorded'): number {
    let n = 0;
    for (const lan of lans) {
      if (source === 'recorded' ? !this.canReplayMove() : this.status !== 'playing') break;
      const m = this.legal.find(x => this.context.toLan(this.pos, x) === lan)
        ?? this.context.legacyStrikeForLan(this.pos, lan, this.legal);
      if (!m) break;
      this.play(m);
      n++;
    }
    return n;
  }
}

/** Options of the new page (decision 44). Each is off by default, so the old page keeps its engine. */
export interface EngineOptions {
  /**
   * The fallback timer starts at the request and waits the move time plus 8,000 ms.
   * A worker that sends no ready message has the same finite deadline. A worker that fails gives its search to
   * the page thread at once. A worker that fails while the page unloads is not reported.
   */
  waitReady?: boolean;
  /** Each search also reads the clock after long move lists (`SearchOptions.workClock`). */
  workClock?: boolean;
  /**
   * Default true. False: a search that has no worker (none starts, it fails, or it misses its deadline) rejects
   * and never runs on the page thread. The background coach of the new page uses it (src/interface/play/what-if.ts).
   */
  inline?: boolean;
}

const PAGE_EVENTS = ['beforeunload', 'pagehide', 'pageshow'] as const;

export class Engine {
  private worker: Worker | null = null;
  private owner: object | null = null;
  private id = 0;
  private clean: (() => void) | undefined;
  private readonly options: EngineOptions;
  /** Option `waitReady`: the page unloads. WebKit fails a worker that still loads then; that is no fault to report. */
  private leaving = false;
  /** Option `waitReady`: the one page listener of this Engine, which `dispose()` removes. */
  private onPage: ((event: Event) => void) | undefined;

  constructor(options: EngineOptions = {}) {
    this.options = options;
    if (options.waitReady) {
      this.onPage = event => { this.leaving = event.type !== 'pageshow'; };
      for (const type of PAGE_EVENTS) globalThis.addEventListener?.(type, this.onPage);
    }
  }

  /** Cancel and remove the page listeners: for an Engine made for one game (the coach), not for a module one. */
  dispose(): void {
    this.cancel();
    if (this.onPage) for (const type of PAGE_EVENTS) globalThis.removeEventListener?.(type, this.onPage);
    this.onPage = undefined;
  }

  /** Start the worker of `game` now, so its code loads before the first search (decision 44: when the game opens). */
  prepare(game: Game): void {
    if (this.owner === game.identity) return;
    this.cancel();
    this.worker = this.spawn();
    this.owner = game.identity;
  }

  /** Returns null where workers cannot start (e.g. a sandbox); the search then runs on the main thread. */
  private spawn(): Worker | null {
    try {
      const w = new Worker(new URL('./ai/worker.ts', import.meta.url), { type: 'module' });
      w.onerror = event => {
        if (!this.leaving) try { window.dispatchEvent(new CustomEvent('kingdown-worker-error', { detail: event })); } catch { /* The worker cleanup must run. */ }
        if (this.worker === w) this.worker = null; w.terminate();
      };
      return w;
    } catch { return null; }
  }

  /** Resolves only while this search is still the current one; a cancelled search never answers. */
  think(game: Game, opts: Omit<SearchOptions, 'rng'>, position = game.pos): Promise<SearchResult> {
    if ('rng' in opts && opts.rng !== undefined) throw new Error('Game search does not accept callbacks');
    this.clean?.();
    if (this.owner !== game.identity) {
      this.worker?.terminate();
      this.worker = this.spawn();
      this.owner = game.identity;
    }
    // A later load or preview cannot change an already requested search.
    const owner = game.identity, context = game.context;
    // Exact identities for the history, when it is a verified prefix of this game that ends at `position`.
    // A partial handle (a coach runner's) has no history: its search keeps the numeric keys only.
    const full = Array.isArray(game.history) && typeof game.positionAfter === 'function' && typeof context.repetitionIdentity === 'function';
    const prefix = opts.history && full ? game.history.slice(0, opts.history.length) : [];
    const ids = opts.historyIds ?? (opts.history && full && prefix.length === opts.history.length &&
      prefix.every((h, i) => context.positionKey(h.pos) === Number(opts.history![i])) && game.positionAfter(prefix.length) === position
      ? prefix.map(h => context.repetitionIdentity(h.pos)) : undefined);
    const pos = structuredClone(position), options = {
      ...opts,
      ...(opts.history && { history: opts.history.slice() }),
      ...(ids && { historyIds: ids.slice() }),
      ...(opts.rootMoves && { rootMoves: structuredClone(opts.rootMoves) }),
      ...(this.options.workClock && { workClock: true }),
    };
    const id = ++this.id;
    const worker = this.worker;
    const live = (): boolean => id === this.id && game.identity === owner;
    const inline = (resolve: (result: SearchResult) => void, reject: (error: unknown) => void): void => {
      if (this.options.inline === false) { if (live()) reject(new Error('Engine: no worker, and option inline is off')); return; }
      // The browser residual net (net v3, net v1 as the fallback; src/ai/browser-net.ts), as in the
      // worker (src/ai/worker.ts). It loads with the search, not the page.
      import('./ai/search').then(({ searchOwned }) => import('./ai/browser-net').then(({ useBrowserNet }) => {
        if (!live()) return;
        useBrowserNet();
        resolve(searchOwned(owner, context.rules, pos, options));
      })).catch(error => { if (live()) reject(error); });
    };
    if (!worker) return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.clean = undefined; if (live()) inline(resolve, reject); }, 30);
      this.clean = () => clearTimeout(timer);
    });
    return new Promise((resolve, reject) => {
      const onMessage = (e: MessageEvent<SearchResult & { id: number }>) => {
        if (e.data.id !== id) return;
        this.clean?.(); this.clean = undefined;
        if (live()) {
          const { id: _id, ...result } = e.data;
          resolve(result);
        }
      };
      // No reply well past the time budget: assume the worker is dead and search inline from now on.
      // `live()` first: after a cancel() this timer belongs to a terminated worker, and nulling
      // `this.worker` would kill the replacement and push every later search onto the main thread.
      const giveUp = (): void => {
        worker.removeEventListener('message', onMessage);
        if (!live()) return;
        worker.terminate();
        this.worker = null;
        this.clean = undefined;
        inline(resolve, reject);
      };
      const fallback = this.options.waitReady ? undefined : setTimeout(giveUp, (options.timeMs ?? 1000) + 2500);
      const stopTimer = this.options.waitReady ? this.requestDeadline(worker, giveUp, (options.timeMs ?? 1000) + 8000) : () => clearTimeout(fallback);
      this.clean = () => { stopTimer(); worker.removeEventListener('message', onMessage); };
      worker.addEventListener('message', onMessage);
      worker.postMessage({ id, pos, opts: options, rules: context.rules });
    });
  }

  /** Option `waitReady`: bound the whole request, including code load; a worker error falls back at once. */
  private requestDeadline(worker: Worker, giveUp: () => void, ms: number): () => void {
    const onError = (): void => { stop(); giveUp(); };
    const stop = (): void => { clearTimeout(timer); worker.removeEventListener('error', onError); };
    const timer = setTimeout(() => { stop(); giveUp(); }, ms);
    worker.addEventListener('error', onError);
    return stop;
  }

  /** Abort a running search (its promise never resolves; the id bump is what silences it). */
  cancel(): void {
    this.clean?.(); this.clean = undefined;
    this.worker?.terminate(); this.worker = null; this.owner = null; this.id++;
  }
}
