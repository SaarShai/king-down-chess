/**
 * The two scrolls of a match, and the foot under yours. The rival's scroll shows his last move, yours shows your last move; the
 * reader stands on your paper when it has something to say (say.ts). A press on a scroll opens the list over your scroll and your
 * cards: one move on each line, the last one gold. A press on a line shows the board as it was then. Another press on the paper
 * closes it. The buttons of the foot are the way back in time: Look back, then Earlier, Later and Now. Nothing here changes the match.
 */
import './oak/scroll.css';
import { mark } from './insignia';

/** One turn: the actions of one player, up to the board that they left behind. */
export interface ScrollTurn { step: number; own: boolean; who: string; code: number; words: string; check?: string; /** The always-on power that allows this move, the first time in a match (say.ts). */ why?: string }
export interface ScrollHost {
  /** The newest turn first. */
  turns(): ScrollTurn[];
  figure(code: number): HTMLElement;
  /** The board stands still, so it can show another moment. */
  ready(): boolean;
  /** A choice uses the same space as the list of moves. */
  choosing?(): boolean;
  /** A move plays on the board now: it draws its own end. */
  busy?(): boolean;
  /** Put the board of this step on the table. */
  show(step: number): void;
  /** Put the match back. */
  home(): void;
  /** Play the last turns again, or nothing when there is nothing to play. */
  replay(): (() => void) | undefined;
  over(): boolean;
  changed(): void;
  /** What he says before his first move. */
  opening?(): string | undefined;
  /** Another page shows the moves (after/look.ts): then this list stays closed. `shut` closes it, because the match goes on. */
  page?(): boolean;
  shut?(): void;
  /** The place of Look back is free: no Undo, no Cancel, no Home and no notice stands there. */
  free?(): boolean;
}
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => {
  const made = document.createElement(tag); made.className = css; if (words) made.textContent = words; return made;
};
const press = (css: string, label: string, act: () => void) => {
  const made = node('button', css); made.type = 'button'; if (label) made.setAttribute('aria-label', label); made.addEventListener('click', act); return made;
};
export const said = (turn: ScrollTurn) => `${turn.who}: ${turn.words}${turn.check ? `, ${turn.check}` : ''}${turn.why ? `. ${turn.why.replace(/\.$/, '')}` : ''}`;

type Mode = 'past' | 'list' | 'rest' | 'none';
/** The buttons of the foot. They keep their places and their names while a state lasts, so the keyboard keeps its place too. */
function footOf(act: { first(): void; later(): void; now(): void }) {
  const element = node('div', 'scroll-foot play-turn-buttons');
  const plate = (css: string, run: () => void) => press(`kd-button ${css}`, '', run);
  const first = plate('foot-first', act.first), later = plate('foot-later', act.later), now = plate('foot-now', act.now);
  const label = (text: string) => { const made = node('span', '', text); made.dataset.buttonLabel = ''; return made; };
  now.dataset.kind = 'main'; now.append(label('Now')); later.append(label('Later'), mark('next'));
  element.append(first, later, now);
  let shown = '';
  return { element, first, later, now, draw(mode: Mode, oldest: boolean) {
    element.dataset.mode = mode;
    // A clock, not a bent arrow: Undo stands at the same place a moment later.
    const [name, icon] = mode === 'past' ? ['Earlier', 'back'] as const : mode === 'list' ? ['Close', 'close'] as const : ['Look back', 'clock'] as const;
    if (shown !== name) { shown = name; first.replaceChildren(mark(icon), label(name)); }
    first.hidden = mode === 'none'; first.disabled = mode === 'past' && oldest;
    later.hidden = now.hidden = mode !== 'past';
  } };
}

export function matchScroll(screen: HTMLElement, host: ScrollHost) {
  const root = node('section', 'match-scroll'), foe = press('foe-scroll', '', () => set(!open)), head = node('div', 'scroll-head'), log = node('div', 'scroll-log');
  root.setAttribute('aria-label', 'Moves');
  log.id = 'match-moves'; log.setAttribute('role', 'group'); log.setAttribute('aria-label', 'All moves');
  const mine = node('span', 'scroll-mine'), toggle = press('scroll-toggle', '', () => set(!open));
  mine.setAttribute('aria-hidden', 'true'); foe.setAttribute('aria-controls', log.id); toggle.setAttribute('aria-controls', log.id);
  head.append(mine); root.append(node('i', 'scroll-rod'), head, toggle, log, node('i', 'scroll-rod'));
  const foot = footOf({ first: () => { if (open && at === null) back(); else if (at !== null || !host.page?.()) step(1); }, later: () => step(-1), now: () => back() });
  // The play sign at the end of his last line shows it again.
  const again = press('scroll-replay', 'Watch the last reply again', () => { const play = host.replay(); if (open) set(false); play?.(); }); again.append(mark('play')); // the film sign belongs to the Guide, a bent arrow to Undo
  let open = false, at: number | null = null, turns: ScrollTurn[] = [], rows: HTMLButtonElement[] = [], drawn: string | undefined;

  const now = () => turns[0]?.step, place = () => turns.findIndex(turn => turn.step === (at ?? now()));
  function set(next: boolean, focus = true, tell = true) {
    if (next === open || next && (!turns.length || host.choosing?.() || host.page?.())) return;
    if (!next) leave();
    open = next;
    root.toggleAttribute('data-open', open); screen.toggleAttribute('data-scroll-open', open);
    label();
    if (open) log.scrollTop = log.scrollHeight;
    if (focus) (open ? foot.first : root.contains(document.activeElement) || foot.element.contains(document.activeElement) ? toggle : foe).focus({ preventScroll: true });
    if (tell) host.changed();
  }
  /** Only the log moves: scrollIntoView would also move the page round it. */
  function follow() {
    const row = log.querySelector<HTMLElement>('[aria-current]'); if (!row) return;
    const top = row.offsetTop, bottom = top + row.offsetHeight;
    if (top < log.scrollTop) log.scrollTop = top; else if (bottom > log.scrollTop + log.clientHeight) log.scrollTop = bottom - log.clientHeight;
  }
  // The window can get lower: then the newest row must not slide out of sight.
  let atEnd = true;
  log.addEventListener('scroll', () => { atEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 8; });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (atEnd && at === null) log.scrollTop = log.scrollHeight; }).observe(log);
  /** `small`: the class of a figure that stands whole on a low scroll (pixel/dress.ts draws it with half its rows). */
  function line(turn: ScrollTurn, small = '') {
    const words = node('span', 'scroll-words'), figure = host.figure(turn.code); if (small) figure.className = small;
    // What you lost stands in red, as a check does.
    turn.words.split(/(?<=(?:captures|shoots) )(\w+)/).forEach((part, i) => words.append(i % 2 && !turn.own ? node('b', '', part) : part));
    if (turn.check) words.append(', ', node('b', '', turn.check));
    if (small && turn.why) words.append(' ', node('span', 'scroll-why', turn.why));
    return [figure, fit(words)];
  }
  function fit(words: HTMLElement) { const count = words.textContent!.length; if (count > 28) words.dataset.long = count > 44 ? 'very' : ''; return words; }
  /** Both lines, the marked row and the foot, for the moment that the board shows. */
  function label() {
    const index = place(), seen = index < 0 ? [] : turns.slice(index), last = seen.find(turn => turn.own), theirs = seen.find(turn => !turn.own), opening = theirs ? undefined : host.opening?.();
    foe.replaceChildren(node('i', 'scroll-rod'), ...theirs ? line(theirs, 'play-figure') : opening ? [fit(node('span', 'scroll-words scroll-said', `“${opening}”`))] : [], node('i', 'scroll-rod')); foe.toggleAttribute('data-empty', !theirs && !opening);
    foe.toggleAttribute('data-new', theirs ? theirs === seen[0] : !!opening && !last); root.toggleAttribute('data-new', !!last && last === seen[0]);
    mine.replaceChildren(...last ? line(last) : [node('span', 'scroll-none', 'No move yet')]); root.toggleAttribute('data-empty', !turns.length);
    toggle.disabled = !turns.length || !!host.choosing?.(); foe.disabled = toggle.disabled || host.over();
    foe.setAttribute('aria-expanded', String(open)); toggle.setAttribute('aria-expanded', String(open));
    foe.setAttribute('aria-label', theirs ? `${said(theirs)}. All moves` : opening ? `Your enemy says: “${opening}”` : 'All moves');
    toggle.setAttribute('aria-label', open ? 'Close the moves' : last ? `${said(last)}. All moves` : 'All moves');
    log.inert = !open; root.toggleAttribute('data-looking', at !== null);
    for (const button of rows) {
      const step = Number(button.dataset.step), current = step === turns[index]?.step;
      if (current) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
      button.toggleAttribute('data-later', index >= 0 && step > turns[index].step);
    }
    again.hidden = at !== null || !host.replay();
    const mode: Mode = at !== null ? 'past' : open ? 'list' : turns.length > 1 && host.ready() && host.free?.() ? 'rest' : 'none', held = foot.element.contains(document.activeElement);
    foot.draw(mode, index >= turns.length - 1); if (mode === 'none') delete screen.dataset.back; else screen.dataset.back = mode;
    // The end of the list, or the match again: the keyboard keeps a button under it.
    if (held && at !== null && foot.first.disabled) foot.later.focus({ preventScroll: true });
    else if (held && mode === 'rest' && !foot.first.hidden) foot.first.focus({ preventScroll: true });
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
  /** Turns are listed from the newest: one more is one move back. */
  function step(by: 1 | -1) { const next = host.ready() && turns[place() + by]; if (next) look(next.step); }
  function draw(next: ScrollTurn[]) {
    turns = next;
    const old = turns.slice().reverse(), theirs = turns.findIndex(turn => !turn.own);
    rows = old.map((turn, i) => {
      const button = press('scroll-move', said(turn), () => { if (button.hasAttribute('aria-current')) back(); else look(turn.step); });
      button.dataset.step = String(turn.step); button.dataset.side = turn.own ? 'mine' : 'theirs';
      button.append(...line(turn)); button.style.gridRow = String(i + 1);
      return button;
    });
    again.style.gridRow = String(turns.length - theirs);
    log.replaceChildren(...rows, ...theirs < 0 ? [] : [again]);
    log.scrollTop = log.scrollHeight; // a new move always shows
  }
  /** The marked move again, the paper itself, or Now: the match comes back. */
  function back(focus = true) { if (open) set(false, focus); else if (at !== null) { leave(); label(); follow(); host.changed(); } }
  function update() {
    if (open && host.choosing?.()) set(false, false, false);
    // The match is over: the result needs the place of the list.
    if (host.over()) host.shut?.(); if (host.over()) { if (open) set(false, false, false); else leave(!host.busy?.()); }
    // The match goes on without this look back: your time ended, or your turn goes out. Its board comes back at once, never an old one that stays.
    if (at !== null && !host.ready()) leave(!host.busy?.());
    const next = host.turns(), sign = JSON.stringify(next);
    if (sign !== drawn) { const was = drawn; drawn = sign; host.shut?.(); leave(); draw(next); if (was !== undefined && open) set(false, false, false); }
    label();
  }
  root.addEventListener('click', event => {
    if ((event.target as Element).closest('button')) return;
    if (open || at !== null) back(); else set(true);
  });
  const keys = (event: KeyboardEvent) => {
    if (!open && at === null) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); back(); return; }
    const by = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[event.key];
    if (!by) return;
    // In the list the keyboard goes along with the marked row. Ask first: the play sign, where it may stand, is gone in the past.
    const inside = log.contains(document.activeElement);
    event.preventDefault(); event.stopPropagation(); step(by as 1 | -1);
    if (inside) log.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
  };
  for (const part of [root, foe, foot.element]) part.addEventListener('keydown', keys);
  return {
    element: root, foe, foot: foot.element, update,
    /** Rolled out, or the board shows the past. */
    get open() { return open || at !== null; },
    get looking() { return at !== null; },
    contains: (target: Node) => root.contains(target) || foe.contains(target) || foot.element.contains(target),
    /** No layout has the list open beside the board any more. Goes with `stands` in layout.ts. */
    stand(_next: boolean) {},
    close: (focus = false) => back(focus),
    /** The list closes and the match comes back, without a word to the host: it draws right after this. */
    fold: () => { if (open) set(false, false, false); else if (at !== null) { leave(); label(); } },
    /** The board of the match again, without a word to the host: a new move is about to play on it. */
    present: () => { host.shut?.(); leave(); },
  };
}
