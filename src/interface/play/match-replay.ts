import { findKing } from '../../rules/engine';
import type { Game } from '../../game';
import type { Board, Move, Position } from '../board-api';
import type { ReviewTable } from '../crown/replay';
import { button, closeX } from '../ui/kit.js';
import { mark } from './insignia';
import { mergeMarks, resultMarks, stateMarks } from './marks';
import { moveOf, movesPlayed } from './move-count';

/** The timeline reads the recorded positions. It never calls game.play, undo or a save. */
export function recording(game: Game) {
  const length = game.history.length;
  // Begin with the final two turns, including any card, chain or pass that belongs to them.
  let ending = length;
  for (let i = 0; i < 2 && ending > 0; i++) {
    const side = game.history[ending - 1].pos.turn;
    while (ending && game.history[ending - 1].pos.turn === side) ending--;
  }
  const frame = (index: number) => {
    const step = Math.max(0, Math.min(length, Math.trunc(index) || 0));
    const previous = step ? game.history[step - 1] : null;
    return {
      step, position: game.positionAfter(step),
      action: previous && { before: previous.pos, move: previous.move },
    };
  };
  return { length, ending, frame };
}

/** Where a stop is, in moves: the number that the result card names. The stops of one move share it. */
export function stopMove(game: Game, step: number) {
  const all = movesPlayed(game.history), move = step ? moveOf(game.history, step - 1) : 0;
  return { move, short: step ? `Move ${move} / ${all}` : 'Start', spoken: step ? `Move ${move} of ${all}` : 'Before the first move' };
}

/** A step is a recorded action. A free power and the move that follows have distinct stops. */
export function stopText(frame: ReturnType<ReturnType<typeof recording>['frame']>, describe: ReplayOptions['describe']) {
  if (!frame.action) return 'Starting position';
  return describe(frame.action.before, frame.action.move) || 'End of turn';
}

type ReplayOptions = {
  game: Game; board: Board; anchor: HTMLElement; verdict: string;
  fall?: ReviewTable;
  reduced(): boolean; current(): boolean; restore(): void;
  describe(pos: Position, move: Move): string;
  show(dialog: HTMLDialogElement): void; close(): void; /** The name of the way out, when it does not lead to the result. */ leave?: string;
  /** The turn that cost the match: Look back opens on it, says what it cost, and its gold button starts again before it. */
  turn?: { stop: number; line: string; play(): void };
  /** The stop that the board shows; the last one when the review closes. */
  step?(index: number): void;
  copyMoves(): HTMLButtonElement;
  /** Below it, for a match from the shelf of an account that keeps matches. */
  hide?: HTMLButtonElement;
};
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => {
  const result = document.createElement(tag);
  result.className = css; result.textContent = words;
  return result;
};

/** A modal over the result area keeps the board visible. The same player can scrub or step. */
export function openRecording(o: ReplayOptions) {
  const { game, board, anchor } = o;
  const { length, ending, frame } = recording(game);
  if (!length) return;
  const dialog = node('dialog', 'match-replay');
  const head = node('header', 'match-replay-head');
  const title = node('h3', '', 'Look back'); title.id = 'replay-title'; title.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', title.id);
  const caption = node('p', 'match-caption');
  caption.setAttribute('aria-live', 'polite'); caption.setAttribute('aria-atomic', 'true');
  const slider = node('input', 'match-slider');
  slider.type = 'range'; slider.min = '0'; slider.max = String(length); slider.step = '1';
  slider.setAttribute('aria-label', 'Move through the match');
  const count = node('output', 'match-count');
  const track = node('div', 'match-track'); track.append(slider, count);
  const row = node('div', 'match-buttons');
  const strip = node('div', 'match-controls');
  const list = node('div', 'match-list'); list.hidden = true;
  let index = length, revision = 0, running = false, closed = false, timer = 0;
  const active = () => !closed && dialog.open && o.current();
  const { turn } = o;
  // The turn has its number: the button starts there, whatever step the board shows now.
  const toggle = button(turn ? `Retry move ${stopMove(game, turn.stop).move}` : 'Play', { onPress: () => turn ? turn.play() : running ? pause() : play() });
  toggle.classList.add('table-primary');
  const previous = button('Previous step', { iconOnly: true, icon: 'back', onPress: () => seek(index - 1) });
  const next = button('Next step', { iconOnly: true, icon: 'next', onPress: () => seek(index + 1) });
  previous.querySelector('svg')?.replaceWith(mark('back'));
  next.querySelector('svg')?.replaceWith(mark('next'));
  const jump = (stop: number) => {
    const words = stopText(frame(stop), o.describe);
    const go = node('button', 'match-jump');
    go.type = 'button';
    go.append(node('span', 'match-index', stop ? String(stopMove(game, stop).move) : ''), node('span', '', words), mark('next'));
    go.setAttribute('aria-label', stop ? `Go to move ${stopMove(game, stop).move}. ${words}` : 'Go to the starting position');
    go.dataset.stop = String(stop);
    if (stop === index) go.setAttribute('aria-current', 'step');
    go.addEventListener('click', () => { showList(false); seek(stop); slider.focus({ preventScroll: true }); });
    return go;
  };
  const moves = button('Moves', { onPress: () => showList(Boolean(list.hidden)) });
  function showList(open: boolean) {
    if (open) pause();
    list.hidden = !open;
    strip.hidden = open;
    moves.setAttribute('aria-expanded', String(open));
    moves.querySelector('[data-button-label]')!.textContent = open ? 'Back to review' : 'Moves';
    title.textContent = open ? 'Move history' : 'Look back';
    if (!open) return;
    list.replaceChildren(node('p', 'match-verdict', o.verdict), ...Array.from({ length: length + 1 }, (_, i) => jump(length - i)), o.copyMoves(), ...o.hide ? [o.hide] : []);
    const current = list.querySelector<HTMLElement>('[aria-current=step]');
    list.scrollTop = current && current.offsetTop + current.offsetHeight > list.clientHeight
      ? current.offsetTop - (list.clientHeight - current.offsetHeight) / 2 : 0;
  }
  moves.setAttribute('aria-expanded', 'false');
  head.append(title, moves, closeX(o.leave ?? 'Back to result', o.close));
  row.append(previous, toggle, next); strip.append(caption, track, row); dialog.append(head, strip, list);
  function showStep(i: number) {
    const current = frame(i);
    index = current.step; o.step?.(index);
    const cost = turn?.stop === index ? turn.line : '';
    const words = stopText(current, o.describe), verdict = node('span', 'match-verdict', cost || o.verdict), over = !!cost || index === length && !running;
    // The result keeps its row at every step, so the slider and the buttons stay under the finger.
    if (!over) verdict.dataset.later = '';
    caption.replaceChildren(words, verdict);
    const at = stopMove(game, index);
    count.textContent = at.short;
    slider.value = String(index);
    slider.setAttribute('aria-valuetext', `${at.spoken}. ${words}${over ? ` ${cost || o.verdict}` : ''}`);
    slider.style.setProperty('--progress', `${100 * index / length}%`);
    previous.disabled = index === 0; next.disabled = index === length;
    const label = running ? 'Pause' : index === length ? 'Play from start' : 'Play';
    if (!turn && toggle.dataset.action !== label) {
      toggle.dataset.action = label;
      toggle.querySelector('[data-button-label]')!.textContent = label;
      toggle.querySelector('svg')?.remove();
      toggle.prepend(mark(running ? 'pause' : 'play'));
    }
    return current;
  }
  /** The pixel king of a checkmate stays on his knee. */
  function kneel() { if (game.status === 'checkmate') board.crown?.(findKing(game.pos.board, game.pos.turn), 'fall', true); }
  function draw(i: number) {
    if (!active()) return;
    const { position, action } = showStep(i);
    board.setPosition(position, game.context);
    if (index === length) kneel();
    board.select(null);
    board.mark(mergeMarks(stateMarks(game.context, position), resultMarks(position, action ? [action] : [])));
  }
  function stopPlayback() {
    revision++; running = false;
    window.clearTimeout(timer);
    if (active()) board.skip();
  }
  function pause() {
    if (running) { stopPlayback(); draw(index); }
  }
  function seek(i: number) {
    if (running) stopPlayback();
    draw(i);
  }
  async function advance(id: number) {
    if (!running || id !== revision || !active()) return;
    const from = index;
    const step = frame(from + 1);
    const { action, position } = step;
    if (!action) return pause();
    if (!action.move.pass && !o.reduced()) {
      board.mark(stateMarks(game.context, action.before));
      try { await board.play(action.move, position); }
      catch { /* Use the recorded position if the renderer cannot animate this action. */ }
    }
    if (!active() || id !== revision) return;
    if (step.step === length) running = false;
    draw(step.step);
    if (running) timer = window.setTimeout(() => void advance(id), action.move.pass ? 260 : 810);
  }
  function play() {
    if (running || !active()) return;
    running = true; const id = ++revision;
    draw(index === length ? 0 : index);
    timer = window.setTimeout(() => void advance(id), 320);
  }
  slider.addEventListener('input', () => seek(slider.valueAsNumber));
  slider.addEventListener('pointerdown', pause);
  const visibility = () => { if (document.hidden) pause(); };
  const place = () => {
    if (!anchor.isConnected || !o.current()) { if (dialog.open) o.close(); return; }
    const { top, left, width, height } = anchor.getBoundingClientRect();
    Object.assign(dialog.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
  };
  const resize = new ResizeObserver(place);
  dialog.addEventListener('close', () => {
    closed = true; revision++; o.step?.(length);
    window.clearTimeout(timer); resize.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('resize', place);
    anchor.removeAttribute('data-replaying');
    if (o.current()) { board.skip(); board.setPosition(game.pos, game.context); kneel(); o.restore(); }
  }, { once: true });
  o.show(dialog);
  anchor.setAttribute('data-replaying', '');
  place(); resize.observe(anchor);
  window.addEventListener('resize', place);
  document.addEventListener('visibilitychange', visibility);
  if (turn) draw(turn.stop);
  else if (o.reduced()) draw(length);
  else { index = ending; play(); }
  const { fall } = o;
  if (fall) void import('../crown/replay').then(({ offerFall }) => {
    if (active()) offerFall(dialog, strip, fall, { game, view: board, active, pause, restore: () => draw(index) });
  }).catch(() => {}); // The recorded moves work offline, even before the first film.
}
