import type { View } from '../match/protocol';
/** Refresh the cached command window so privacy redactions and activity times stay current.
 * The service caps this window at 50 commands; no client history grows between polls. */
export function pollSince(view: View): number { return Math.max(0, (view.last_commands?.[0]?.seq ?? view.revision + 1) - 1); }
export type PollView = View | 'waiting for a join' | undefined;
export function pollDelay(view: PollView, waitingMs: number, hidden: boolean, { fastStart = false, activeBoard = false } = {}): number | undefined {
  if (hidden || !view) return;
  if (view === 'waiting for a join') return waitingMs < 120000 ? 5000 : 15000;
  if (view.status === 'finished' || view.status === 'aborted') return;
  if (view.status === 'waiting' || view.status === 'setup') {
    // The open powers match needs to see the join, then each automatic king confirmation.
    // Each phase gets a short fast start before returning to the usual idle schedule.
    if (activeBoard && view.kind === 'friend' && view.options?.kingPowers && !view.options.arrangement && waitingMs < 30_000)
      return view.status === 'waiting' ? 2000 : 1000;
    return waitingMs < 120000 ? 5000 : 15000;
  }
  // A solo game reads every 5 seconds for 2 minutes after its newest command (or its start), then every 15 seconds.
  // With no known time it stays at 5 seconds.
  if (view.kind === 'solo') {
    const times = [view.created_at, ...(view.last_commands ?? []).map(command => command.at)].map(Date.parse).filter(Number.isFinite);
    return times.length && Date.parse(view.server_now) - Math.max(...times) >= 120000 ? 15000 : 5000;
  }
  if (view.draw_offer != null) return 3000;
  const age = (mine: boolean, types?: string[]) => Date.parse(view.server_now) - Math.max(...view.last_commands
    .filter(command => command.seat !== null && (command.seat === view.seat) === mine && (!types || types.includes(command.action.type)))
    .map(command => Date.parse(command.at)).filter(Number.isFinite));
  // For 2 minutes after your own move, draw or rematch command, the other side's answer shows within 3 seconds.
  if (age(true, ['turn', 'draw', 'rematch']) < 120000) return 3000;
  // The new page also watches the first move after a join or setup, without using private presence.
  if (fastStart && Math.min(age(true, ['join', 'ready']), age(false, ['join', 'ready'])) < 120000) return 3000;
  const seen = view.opponent?.last_seen_ms ?? Math.max(0, age(false));
  // Only a visible game needs prompt draw offers and resignations while you think.
  // A recent move is public even if the opponent keeps presence private.
  if (activeBoard && Math.min(seen, age(false, ['turn', 'draw', 'rematch'])) < 120000) return 3000;
  if (view.turn !== view.seat && seen < 120000) return 3000;
  return view.speed === 'daily' ? 30000 : 15000;
}

/** One poll target: the view that sets the delay, and the read that a tick runs (design §4). */
/** `maxMs` caps the wait (Home: an invite shows within 15 s whatever the pace of its games). */
export type PollTarget = { view: PollView; read: () => Promise<unknown>; fastStart?: boolean; activeBoard?: boolean; maxMs?: number };
/**
 * The page's one poll. A tick runs only while the page shows, a target exists and `gate()` is true; a closed gate skips
 * the tick and waits one more delay. `visibilitychange` and `pageshow` start one fresh read; missed ticks do not run.
 */
export function runPoll(target: () => PollTarget | undefined, gate: () => boolean = () => true, page: EventTarget & { readonly hidden: boolean } = document) {
  let timer: ReturnType<typeof setTimeout> | undefined, stopped = false, reading = false, woke = -Infinity;
  // Each wait keeps its own clock, so a target switch (the computer handoff) does not restart it.
  const began = new Map<string | undefined, number>();
  function update() {
    clearTimeout(timer);
    if (stopped || reading) return;
    const next = target(), view = next?.view;
    const key = view === 'waiting for a join' ? view : view && (view.status === 'waiting' || view.status === 'setup') ? `${view.game_id}:${view.status}` : undefined;
    if (key !== undefined && !began.has(key)) {
      // A new human wait takes over the clock of its unnamed start and drops every older clock.
      const join = began.get('waiting for a join'), named = key !== 'waiting for a join' && view !== 'waiting for a join' && view!.kind !== 'solo';
      if (named) began.clear();
      began.set(key, named && join !== undefined ? join : Date.now());
    }
    const delay = pollDelay(view, key === undefined ? 0 : Date.now() - began.get(key)!, page.hidden, { fastStart: next?.fastStart, activeBoard: next?.activeBoard });
    if (delay !== undefined) timer = setTimeout(tick, Math.min(delay, next?.maxMs ?? Infinity));
  }
  async function tick() {
    clearTimeout(timer);
    if (stopped || reading || page.hidden) return;
    const next = target();
    if (!next || !gate()) { update(); return; }
    reading = true;
    try { await next.read(); } catch {} finally { reading = false; update(); }
  }
  // The two wake events of one return come together: they start one read. A skipped wake still sets the timer again.
  function wake() { if (page.hidden) clearTimeout(timer); else if (Date.now() - woke >= 1000) { woke = Date.now(); void tick(); } else update(); }
  page.addEventListener('visibilitychange', wake); page.addEventListener('pageshow', wake);
  void tick();
  return { update, stop() { stopped = true; clearTimeout(timer); page.removeEventListener('visibilitychange', wake); page.removeEventListener('pageshow', wake); } };
}
