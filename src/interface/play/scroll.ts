/**
 * The scrolls of a match. The rival's scroll shows his last move, yours shows your last move. A press on one of them opens
 * the whole log under your line; on a wide screen the log stands open all the time. A press on a move shows the board as it
 * was then, and a press on the scroll closes it and brings the match back. The scrolls read the record and never change it.
 */
import './oak/scroll.css';

/** One turn: the actions of one player, up to the board that they left behind. */
export interface ScrollTurn { step: number; own: boolean; who: string; code: number; words: string; check?: string }
export interface ScrollHost {
  /** The newest turn first. */
  turns(): ScrollTurn[];
  figure(code: number): HTMLElement;
  /** The board stands still, so it can show another moment. */
  ready(): boolean;
  /** Put the board of this step on the table. */
  show(step: number): void;
  /** Put the match back. */
  home(): void;
  /** Play the last turns again, or nothing when there is nothing to play. */
  replay(): (() => void) | undefined;
  over(): boolean;
  changed(): void;
}
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => {
  const made = document.createElement(tag); made.className = css; if (words) made.textContent = words; return made;
};
const press = (css: string, label: string, act: () => void) => {
  const made = node('button', css); made.type = 'button'; if (label) made.setAttribute('aria-label', label); made.addEventListener('click', act); return made;
};
export const said = (turn: ScrollTurn) => `${turn.who}: ${turn.words}${turn.check ? `, ${turn.check}` : ''}`;

export function matchScroll(screen: HTMLElement, host: ScrollHost) {
  const root = node('section', 'match-scroll'), foe = press('foe-scroll', '', () => set(!open)), head = node('div', 'scroll-head'), log = node('div', 'scroll-log');
  root.setAttribute('aria-label', 'Moves');
  log.id = 'match-moves'; log.setAttribute('role', 'group'); log.setAttribute('aria-label', 'All moves');
  const older = press('scroll-step', 'Earlier move', () => step(1)), newer = press('scroll-step scroll-newer', 'Later move', () => step(-1));
  const mine = node('span', 'scroll-mine'), number = node('b', 'scroll-number'), toggle = press('scroll-toggle', '', () => set(!open));
  const replay = press('scroll-replay', 'Watch the last reply again', () => { const play = host.replay(); if (open) set(false); play?.(); });
  replay.textContent = 'Replay';
  mine.setAttribute('aria-hidden', 'true'); foe.setAttribute('aria-controls', log.id); toggle.setAttribute('aria-controls', log.id);
  head.append(older, mine, number, newer, replay, toggle); root.append(node('i', 'scroll-rod'), head, log, node('i', 'scroll-rod'));
  let open = false, stands = false, at: number | null = null, turns: ScrollTurn[] = [], pairs = new Map<number, number>(), drawn: string | undefined;

  const now = () => turns[0]?.step, place = () => turns.findIndex(turn => turn.step === (at ?? now()));
  function set(next: boolean, focus = true, tell = true) {
    if (next === open || next && (!turns.length || stands)) return;
    if (!next) leave();
    open = next;
    root.toggleAttribute('data-open', open); screen.toggleAttribute('data-scroll-open', open);
    label();
    if (open) log.scrollTop = log.scrollHeight;
    if (focus) (open || root.contains(document.activeElement) ? toggle : foe).focus({ preventScroll: true });
    if (tell) host.changed();
  }
  /** Only the log moves: scrollIntoView would also move the page round it. */
  function follow() {
    const row = log.querySelector<HTMLElement>('[aria-current]'); if (!row) return;
    const top = row.offsetTop, bottom = top + row.offsetHeight;
    if (top < log.scrollTop) log.scrollTop = top; else if (bottom > log.scrollTop + log.clientHeight) log.scrollTop = bottom - log.clientHeight;
  }
  // The log gets lower when the buttons under it come back: then the newest row must not slide out of sight.
  let atEnd = true;
  log.addEventListener('scroll', () => { atEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 8; });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (atEnd && at === null) log.scrollTop = log.scrollHeight; }).observe(log);
  function line(turn: ScrollTurn) {
    const words = node('span', 'scroll-words');
    // What you lost stands in red, as a check does.
    turn.words.split(/(?<=(?:captures|shoots) )(\w+)/).forEach((part, i) => words.append(i % 2 && !turn.own ? node('b', '', part) : part));
    if (turn.check) words.append(', ', node('b', '', turn.check));
    const count = words.textContent!.length; if (count > 16) words.dataset.long = count > 24 ? 'very' : '';
    return [host.figure(turn.code), words];
  }
  /** Both lines, the number and the marked row, for the moment that the board shows. */
  function label() {
    const index = place(), seen = index < 0 ? [] : turns.slice(index), last = seen.find(turn => turn.own), theirs = seen.find(turn => !turn.own);
    foe.replaceChildren(node('i', 'scroll-rod'), ...theirs ? line(theirs) : [], node('i', 'scroll-rod')); foe.toggleAttribute('data-empty', !theirs);
    foe.toggleAttribute('data-new', !!theirs && theirs === seen[0]); root.toggleAttribute('data-new', !!last && last === seen[0]);
    mine.replaceChildren(...last ? line(last) : [node('span', 'scroll-none', 'Each move is written here')]); root.toggleAttribute('data-empty', !turns.length);
    number.textContent = index < 0 ? '' : `Move ${pairs.get(turns[index].step)}`;
    const held = [older, newer].find(arrow => arrow === document.activeElement);
    older.disabled = index < 0 || index >= turns.length - 1; newer.disabled = index <= 0;
    if (held?.disabled) (held === older ? newer : older).focus({ preventScroll: true }); // the end of the list: the keyboard keeps its place
    toggle.disabled = !turns.length; foe.disabled = stands || !turns.length || host.over(); replay.hidden = at !== null || !host.replay();
    foe.setAttribute('aria-expanded', String(open)); toggle.setAttribute('aria-expanded', String(open));
    foe.setAttribute('aria-label', theirs ? `${said(theirs)}. All moves` : 'All moves');
    toggle.setAttribute('aria-label', open ? 'Close the moves' : last ? `${said(last)}. All moves` : 'All moves');
    log.inert = !open && !stands; root.toggleAttribute('data-looking', at !== null);
    for (const button of log.querySelectorAll<HTMLButtonElement>('button')) {
      const step = Number(button.dataset.step), current = step === turns[index]?.step;
      if (current) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
      button.toggleAttribute('data-later', index >= 0 && step > turns[index].step);
    }
  }
  /** The board of one move. The newest one is the match itself. */
  function look(step: number) {
    if (!host.ready()) return;
    if (step === now()) leave();
    else { at = step; screen.dataset.looking = 'true'; host.show(step); }
    label(); follow(); host.changed();
  }
  function leave(draw = true) {
    if (at === null) return;
    at = null; delete screen.dataset.looking;
    if (draw) host.home();
  }
  /** Turns are listed from the newest: one more is one move back. The arrow on the closed scroll opens it. */
  function step(by: 1 | -1) {
    if (!host.ready()) return;
    const next = turns[place() + by];
    if (!open) set(true, false, !next);
    if (next) look(next.step);
  }
  function draw(next: ScrollTurn[]) {
    turns = next; pairs = new Map();
    // One row reads as it was played: who moved first stands at the left, the answer at the right. Who plays twice takes a new row.
    let pair = 0, before: boolean | undefined; const first = turns.at(-1)?.own;
    log.replaceChildren(...turns.slice().reverse().map(turn => {
      if (turn.own === before || turn.own === first) pair++;
      before = turn.own; pairs.set(turn.step, pair);
      const button = press('scroll-move', said(turn), () => { if (button.hasAttribute('aria-current')) back(); else look(turn.step); });
      button.dataset.step = String(turn.step); button.style.gridArea = `${pair} / ${turn.own === first ? 1 : 2}`;
      button.append(...line(turn));
      return button;
    }));
    root.style.setProperty('--rows', String(Math.max(1, pair)));
    log.scrollTop = log.scrollHeight; // a new move always shows
  }
  /** The marked move again, or the paper itself: the match comes back. */
  function back(focus = true) { if (open) set(false, focus); else if (at !== null) { leave(); label(); follow(); host.changed(); } }
  function update() {
    if (at !== null && !host.ready()) leave(false); // the turn ended by time: the match goes on
    const next = host.turns(), sign = JSON.stringify(next);
    if (sign !== drawn) { const was = drawn; drawn = sign; leave(); draw(next); if (was !== undefined && open) set(false, false, false); }
    label();
  }
  root.addEventListener('click', event => {
    if ((event.target as Element).closest('button')) return; // an arrow at the end of the log is off by now, but the press was its own
    if (open || at !== null) back(); else set(true);
  });
  const keys = (event: KeyboardEvent) => {
    if (!open && !stands) return;
    if (event.key === 'Escape' && (open || at !== null)) { event.preventDefault(); event.stopPropagation(); back(); return; }
    const by = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[event.key];
    if (by) { event.preventDefault(); event.stopPropagation(); step(by as 1 | -1); }
  };
  root.addEventListener('keydown', keys); foe.addEventListener('keydown', keys);
  return {
    element: root, foe, update,
    /** Rolled out, or the board shows the past. */
    get open() { return open || at !== null; },
    get looking() { return at !== null; },
    contains: (target: Node) => root.contains(target) || foe.contains(target),
    /** On a wide screen the log stands open beside the board. */
    stand(next: boolean) { if (stands === next) return; if (open) set(false, false, false); stands = next; label(); log.scrollTop = log.scrollHeight; },
    close: (focus = false) => back(focus),
    /** The board of the match again, without a word to the host: a new move is about to play on it. */
    present: () => leave(),
  };
}
