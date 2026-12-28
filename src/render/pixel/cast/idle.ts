import type { CastPlayer } from './clips';
import { onSpeech } from '../../sfx';

/** A board can stay mounted behind a puzzle, a review or a sheet. Only the live position invites an act. */
export function idleMatch(element: HTMLElement): boolean {
  const board = element.closest<HTMLElement>('.play-board-host');
  if (!board || board.style.visibility === 'hidden') return false;
  const game = board.closest<HTMLElement>('.play-game');
  return !!game?.isConnected && game.style.visibility !== 'hidden' &&
    game.dataset.state === 'ready' && !game.dataset.armed &&
    !game.matches('[data-puzzle],[data-looking],[data-look-shelf],[data-replaying="true"],[data-waits],[inert],[hidden]');
}

export interface IdleFigure {
  readonly castName: string;
  readonly free: boolean;
  readonly role?: unknown;
  player?: CastPlayer;
  /** The second standing drawing in the offline atlas, until the character sheet comes. */
  lowUntil?: number;
}
export interface IdleHost {
  readonly figures: Iterable<IdleFigure>;
  /** The board shows movement and no move plays. */
  active(): boolean;
  /** Movement is off, including reduced motion. */
  still(): boolean;
  phone(): boolean;
  /** Less than ten seconds are left on a running clock. */
  hurried?(): boolean;
  idleAllowed?(): boolean;
  /** Draw the figures again. The ground stays as it is. */
  breathe(): void;
}

const BEAT_MS = 160, AWAY_MS = 60_000, QUIET_MS = 8000;
const NEXT_QUIET_MS = [15_000, 12_000, 18_000, 13_500, 20_000, 16_500];

type Character = Pick<IdleFigure, 'castName'>;
/** Prefer the kind that has waited the longest. Only the previous turn needs a reference to a figure. */
export function nextQuiet<T extends Character>(free: readonly T[], done: readonly Character[], previous = done.at(-1)): T | undefined {
  const others = free.filter(f => f !== previous), names = done.map(d => d.castName);
  const last = (f: T) => names.lastIndexOf(f.castName), least = Math.min(...others.map(last)), own = others.filter(f => last(f) === least);
  return own[done.length * 5 % own.length];
}

/** Device memory is known only in Chromium. Safari says 4 processors on every iPhone, so the processors alone say nothing. */
export function slowDevice(of: { deviceMemory?: number; hardwareConcurrency?: number } = navigator as never): boolean {
  return of.deviceMemory !== undefined && (of.deviceMemory <= 3 || (of.hardwareConcurrency ?? 8) <= 4);
}
/** Who moves next: another part of the board each time, everyone in his turn, the same for the same turn. */
export function nextIdlers<T>(free: readonly T[], turn: number, most: number): T[] {
  const n = free.length, common = (a: number, b: number): number => b ? common(b, a % b) : a;
  // Steps that share no divisor with the number of figures reach every one of them.
  let step = Math.max(1, Math.round(n * .38)); while (common(step, n) > 1) step++;
  return Array.from({ length: Math.min(n, most) }, (_, i) => free[(turn * most + i) * step % n]);
}

/** One clock for both Pixel boards. Standing loops share a slow beat. A painted act has its own frame lengths.
 * Neither needs a running animation frame or a change to the pieces' positions. */
export class IdleCast {
  private timer = 0;
  private turn = 0;
  private away = performance.now() + AWAY_MS;
  private quiet = performance.now() + QUIET_MS;
  private stand = performance.now() + 800;
  private next = 0;
  private last = performance.now();
  private speaks = 0;
  private readonly hands = new Set<number>();
  private readonly mused: Character[] = [];
  private previous?: IdleFigure;
  private readonly heard = onSpeech(seconds => { this.speaks = performance.now() + seconds * 1000; if (seconds > 0) this.hush(); });
  private readonly moved = () => { this.quiet = performance.now() + QUIET_MS; };
  private readonly touch = (e: Event) => {
    if (e.type === 'blur' && e.target !== window) return;
    if (e.type === 'pointerdown') this.hands.add((e as PointerEvent).pointerId);
    if (e.type === 'pointerup' || e.type === 'pointercancel') this.hands.delete((e as PointerEvent).pointerId);
    if (e.type === 'visibilitychange' || e.type === 'blur') this.hands.clear();
    this.hush();
    this.wake();
  };
  private readonly events = ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'blur'];

  constructor(private readonly host: IdleHost, private readonly half: () => boolean, private readonly prepare: () => void) {
    for (const name of this.events) window.addEventListener(name, this.touch, { capture: true, passive: true });
    window.addEventListener('pointermove', this.moved, { passive: true });
    document.addEventListener('visibilitychange', this.touch);
    this.plan(500);
  }

  private plan(ms: number): void {
    window.clearTimeout(this.timer);
    this.timer = document.hidden ? 0 : window.setTimeout(this.beat, ms);
  }

  wake(): void {
    this.away = performance.now() + AWAY_MS;
    this.plan(BEAT_MS);
  }

  /** Release only ambient poses. A chosen figure, a move and its landing have their own clocks. */
  hush(): void {
    this.moved();
    this.stand = performance.now() + 800;
    const still = this.host.still();
    let changed = false;
    for (const f of this.host.figures) {
      if (f.lowUntil) { f.lowUntil = undefined; changed = true; }
      if ((still || !f.player?.picked) && f.player?.rest()) changed = true;
    }
    if (changed) this.host.breathe();
  }

  private readonly beat = () => {
    this.timer = 0;
    const { host } = this, now = performance.now(), elapsed = now - this.last;
    this.last = now;
    if (document.hidden || host.still() || now >= this.away) { this.hush(); return; }
    if (!host.active() || document.querySelector('dialog[open],[aria-modal="true"]')) {
      this.hush(); this.plan(500); return;
    }
    this.prepare();
    const all = [...host.figures], picked = all.filter(f => f.player?.picked);
    if (this.hands.size || host.hurried?.() || now < this.speaks || host.idleAllowed?.() === false ||
        picked.length || all.some(f => f.role || f.player?.busy && !f.player.musing)) {
      this.hush();
      for (const f of picked) if (f.player!.beat(BEAT_MS)) host.breathe();
      this.plan(picked.length ? BEAT_MS : 500);
      return;
    }

    const actor = all.find(f => f.player?.musing);
    if (actor) {
      if (!actor.free) { this.hush(); this.plan(500); return; }
      const p = actor.player!, before = p.pose()!.cell;
      p.update(elapsed);
      if (p.pose()!.cell !== before) host.breathe();
      // Check the board even during a long held drawing. Only a new cell needs another render.
      if (p.musing) { this.plan(Math.min(BEAT_MS, p.museWait)); return; }
      this.next = now + NEXT_QUIET_MS[this.mused.length % NEXT_QUIET_MS.length];
    }

    const slow = this.half(), beat = slow ? BEAT_MS * 2 : BEAT_MS;
    const free = all.filter(f => f.free);
    let changed = false;
    for (const f of all) {
      if (f.lowUntil && (now >= f.lowUntil || !f.free || f.player)) { f.lowUntil = undefined; changed = true; }
      if (f.player?.standing && (f.free ? f.player.beat(beat) : f.player.rest())) changed = true;
    }
    // Keep the other poses still through the act. Wait for a standing figure to settle before giving it a part.
    if (!slow && now >= this.quiet && now >= this.next) {
      const next = nextQuiet(free.filter(f => f.player?.has('idle') && !f.player.standing), this.mused, this.previous);
      if (next?.player?.muse(this.mused.filter(f => f.castName === next.castName).length)) {
        this.previous = next;
        this.mused.push({ castName: next.castName });
        this.next = now + NEXT_QUIET_MS[this.mused.length % NEXT_QUIET_MS.length];
        if (changed) host.breathe();
        this.plan(Math.min(BEAT_MS, next.player.museWait));
        return;
      }
    }
    if (free.length && now >= this.stand) {
      const [f] = nextIdlers(free, this.turn++, 1);
      if (!f.player) { f.lowUntil = now + 960; changed = true; }
      else if (!f.player.standing) { f.player.stand(); if (f.player.pose()?.cell !== f.player.sheet.rest) changed = true; }
      this.stand = now + (slow ? 3200 : host.phone() ? 1600 : 1120) + (this.turn % 3) * BEAT_MS;
    }
    if (changed) host.breathe();
    this.plan(beat);
  };

  dispose(): void {
    window.clearTimeout(this.timer);
    this.heard();
    for (const name of this.events) window.removeEventListener(name, this.touch, true);
    window.removeEventListener('pointermove', this.moved);
    document.removeEventListener('visibilitychange', this.touch);
  }
}
