/**
 * The iron beam between the board and the tray is the match so far: one rivet for each action, a gold one for a capture.
 * Pull the stud to the left and the board goes back. Let go and it comes home. It reads the record and never changes it.
 */
import type { Game } from '../../game';
import type { Move, Position } from '../board-api';
import { still } from '../motion/play';
import { driveRivet, hammer } from '../motion/rivet';
import { recording, stopMove } from './match-replay';
import './oak/beam.css';

export type BeamFrame = ReturnType<ReturnType<typeof recording>['frame']>;
export interface BeamHost {
  game(): Game;
  /** The board stands still and belongs to the player. */
  ready(): boolean;
  describe(before: Position, move: Move): string;
  show(frame: BeamFrame): void;
  /** Put the present position back. */
  home(): void;
  /** A press without a pull. True: the match goes on, so the beam also names the last move. */
  tap(): boolean;
  tick(): void;
  reduced(): boolean;
  /** The figures captured in a turn that can still be undone. Each lies loose on the beam until End turn drives it in. */
  taken?(): number;
  /** The board still shows an action, so its capture has not fallen yet. */
  playing?(): boolean;
}

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string) => Object.assign(document.createElement(tag), { className: css });

export function matchBeam(screen: HTMLElement, host: BeamHost) {
  const element = node('div', 'play-beam'), track = node('div', 'beam-track'), stud = node('span', 'beam-stud'), words = node('p', 'beam-words');
  const when = node('strong', ''), what = node('span', ''), how = node('em', '');
  how.textContent = 'Pull the gold ball left to look back.'; how.hidden = true;
  words.append(when, what, how);
  track.append(stud); element.append(track, words);
  Object.assign(element, { tabIndex: 0 });
  element.setAttribute('role', 'slider');
  element.setAttribute('aria-label', 'Look back through the match');
  words.setAttribute('aria-hidden', 'true');
  let length = -1, counted: Game | undefined, index = 0, looking = false, down: { id: number; x: number } | null = null, telling: ReturnType<typeof setTimeout> | undefined;

  const seen = () => { try { return localStorage.getItem('kingdown.beam-seen') === '1'; } catch { return true; } };
  /** Rivets: every action while they have room; in a long match the captures only. */
  function update() {
    const { history } = host.game();
    const taken = host.taken?.() ?? 0;
    element.hidden = !history.length && !taken;
    element.toggleAttribute('data-still', !host.ready());
    if (looking && !host.ready()) leave(); // time ended the turn under the finger: the Bot answers on the present board
    if (host.ready() && history.length > 3 && element.dataset.new === undefined && !seen()) element.dataset.new = '';
    const game = host.game(), next = game === counted && length >= 0 && history.length > length, first = length, ready = track.querySelectorAll('[data-loose]').length;
    loosen(taken);
    if (length === history.length && game === counted) return;
    length = history.length; counted = game;
    const dense = length > (screen.hasAttribute('data-clock') ? 32 : 48);
    track.querySelectorAll('i').forEach(rivet => rivet.remove());
    history.forEach(({ move }, i) => {
      const hit = move.captures.length > 0;
      const last = i === length - 1;
      if (last && !hit || dense && !hit) return;
      const rivet = document.createElement('i');
      rivet.style.setProperty('--at', String((i + 1) / length));
      if (hit) rivet.dataset.hit = '';
      if (last) rivet.dataset.fresh = ''; // beside the knob, which stands on "now"
      track.append(rivet);
      if (hit && next && i >= first) { if (ready) hammer(rivet); else await_(rivet); }
    });
    element.setAttribute('aria-valuemin', '0'); element.setAttribute('aria-valuemax', String(length));
    if (!looking) place(length);
  }
  /** A rivet waits for its figure to fall. It never waits long: a skipped blow leaves it in its place. */
  function await_(rivet: HTMLElement) {
    if (still() || !host.playing?.()) return;
    rivet.dataset.coming = '';
    setTimeout(() => { delete rivet.dataset.coming; }, 2600);
  }
  function loosen(count: number) {
    const loose = [...track.querySelectorAll<HTMLElement>('[data-loose]')];
    loose.slice(count).forEach(rivet => rivet.remove());
    for (let i = loose.length; i < count; i++) {
      const rivet = document.createElement('i');
      rivet.dataset.hit = rivet.dataset.fresh = rivet.dataset.loose = '';
      rivet.style.setProperty('--at', '1'); rivet.style.setProperty('--nth', String(i));
      track.append(rivet); await_(rivet);
    }
  }
  /** The blow has landed: the captured figure falls from its square to the rivet that waits for it. */
  function strike(square: DOMRect, victim: 'white' | 'black') {
    const rivet = track.querySelector<HTMLElement>('i[data-coming]:not([data-falling])');
    if (rivet) { rivet.dataset.falling = ''; driveRivet(square, rivet, victim); }
  }
  function place(step: number) {
    index = step;
    stud.style.setProperty('--at', String(length > 0 ? step / length : 1));
    element.setAttribute('aria-valuenow', String(step));
    element.setAttribute('aria-valuetext', step === length ? 'Now' : `${stopMove(host.game(), step).spoken}. ${what.textContent}`);
  }
  /** What a tap says, in the place of the tray's words: the last move and, until the first pull, what the ball is for. */
  function tell() {
    const { history } = host.game();
    let step = history.length; while (step > 1 && history[step - 1].move.pass) step--;
    const { action } = recording(host.game()).frame(step);
    if (!action) return;
    when.textContent = `Move ${stopMove(host.game(), step).move}`; what.textContent = host.describe(action.before, action.move); how.hidden = seen();
    screen.dataset.told = ''; clearTimeout(telling); telling = setTimeout(hush, 3200);
  }
  function hush() { clearTimeout(telling); delete screen.dataset.told; how.hidden = true; }
  function look(step: number) {
    const next = Math.max(0, Math.min(length, step));
    if (looking && next === index) return;
    hush();
    if (!looking) {
      looking = true; screen.dataset.looking = 'true'; delete element.dataset.new;
      try { localStorage.setItem('kingdown.beam-seen', '1'); } catch { /* The hint shows again. */ }
    }
    const frame = recording(host.game()).frame(next);
    when.textContent = next === length ? 'Now' : next ? `Move ${stopMove(host.game(), next).move}` : 'The start';
    what.textContent = frame.action ? host.describe(frame.action.before, frame.action.move) || 'End of turn' : 'Every piece in its place';
    place(next); host.show(frame); host.tick();
  }
  function leave(draw = true) {
    if (!looking) return;
    looking = false; delete screen.dataset.looking;
    element.toggleAttribute('data-spring', !host.reduced());
    place(length);
    if (draw) host.home();
  }
  const stepAt = (x: number) => {
    const { left, width } = track.getBoundingClientRect();
    return Math.round((x - left) / width * length);
  };
  element.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button || !host.ready() || length < 1) return;
    down = { id: event.pointerId, x: event.clientX };
    element.removeAttribute('data-spring'); element.dataset.held = '';
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  element.addEventListener('pointermove', event => {
    if (event.pointerId !== down?.id) return;
    if (looking || Math.abs(event.clientX - down.x) > 6) { if (host.ready()) look(stepAt(event.clientX)); else leave(false); }
  });
  const release = (event: PointerEvent, tap: boolean) => {
    if (event.pointerId !== down?.id) return;
    down = null; delete element.dataset.held;
    if (looking) leave(); else if (tap && host.ready() && host.tap()) tell();
  };
  // The next press is about something else: the tray answers it.
  screen.addEventListener('pointerdown', hush);
  element.addEventListener('pointerup', event => release(event, true));
  element.addEventListener('pointercancel', event => release(event, false));
  // The keys look and stay; Escape, End or a move away comes home.
  element.addEventListener('keydown', event => {
    const step = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: length }[event.key];
    if (event.key === 'Escape' && looking) { event.preventDefault(); event.stopPropagation(); leave(); return; }
    if ((event.key === 'Enter' || event.key === ' ') && !looking) { event.preventDefault(); if (host.ready() && host.tap()) tell(); return; }
    if (step === undefined || !host.ready()) return;
    event.preventDefault(); event.stopPropagation();
    if (step >= length) leave(); else look(step);
  });
  element.addEventListener('blur', () => { if (!down) leave(); });
  update();
  return { element, update, leave, strike };
}
