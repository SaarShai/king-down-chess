import type { Pace, Position } from '../../board-api';
import type { Color, KingName } from '../../../rules/engine';
import { stages } from '../../../render/papercraft/Muster';
import { plan } from './plan';
import { figure, type Actor } from './figures';
import { greeting, sound } from './sound';
import { light } from './light';

interface Common {
  board: HTMLElement;
  player?: Color;
  symbols?: boolean;
  motion: Pace;
  sound: boolean;
  voices?: boolean;
  /** `press`: the click or tap that ended the entrance (press.ts). A key and the end of the time give none. */
  onDone(press?: MouseEvent): void;
}
type Entrance = Common & { position: Position; king: KingName; line?: string; short?: boolean };
type Whole = Common & { from: Position; to: Position; fromPlayer?: Color };

export const playEntrance = (options: Entrance) => play(options);
export const playWholeArmy = (options: Whole) => play(options);

function play(options: Entrance | Whole) {
  const { board, player = 0, motion } = options;
  const stage = stages.get(board);
  const control = new AbortController(), { signal } = control;
  let frame = 0, timer = 0, lights: ReturnType<typeof light> | undefined, quiet: (() => void) | undefined;
  const actors: Actor[] = [];
  function close(notify: boolean, press?: MouseEvent) {
    if (signal.aborted) return;
    control.abort();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    lights?.remove();
    quiet?.();
    if (stage && stage.finish === finish) {
      stage.finish = undefined;
      board.removeAttribute('data-mustering');
      for (const actor of actors) actor.restore();
      stage.clear();
    }
    if (notify) options.onDone(press);
  }
  const finish = () => close(true);
  const handle = { finish, dispose: () => close(false) };
  const whole = 'to' in options;
  const target = whole ? options.to : options.position;
  stage?.finish?.();
  if (!stage || options.symbols || document.hidden || !stage.begin()
      || target.board.some((code, i) => code !== (stage.cards.get(i)?.piece.pieceCode ?? 0))) {
    queueMicrotask(finish);
    return handle;
  }
  stage.finish = finish;
  board.setAttribute('data-mustering', '');
  stage.scene.markShadowsDirty();
  const short = !whole && options.short;
  const still = motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const speed = short ? .36 : still ? .42 : motion === 'fast' ? .62 : 1;
  const start = performance.now(), duration = (whole ? 4900 : 2950) * speed;
  const listen = { signal, capture: true };
  function skip(e: Event) {
    // A keyboard or screen reader click already targets its control. Let it through exactly once.
    const activateSkip = 'key' in e && (e.key === 'Enter' || e.key === ' ') && (e.target as Element)?.matches?.('.battle-skip');
    const own = e.type === 'click' ? !(e as MouseEvent).detail : activateSkip || 'key' in e && /^(?:Arrow|Tab)/.test(String(e.key));
    if (own) { close(true); return; }
    e.stopImmediatePropagation();
    e.preventDefault();
    close(true, e.type === 'click' && (e as MouseEvent).detail > 0 ? e as MouseEvent : undefined);
  }
  // The veil owns pointerdown and pointerup. Its click cannot land on a square.
  window.addEventListener('click', skip, listen);
  window.addEventListener('keydown', skip, listen);
  window.addEventListener('pagehide', finish, listen);
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); }, listen);
  const marches = plan(target, player, whole ? options.from : undefined, whole ? options.fromPlayer : player);
  try {
    for (const m of marches) actors.push(figure(stage, m, still, speed));
    lights = light(stage, actors, whole ? undefined : options.king,
      whole ? '' : options.line ?? greeting(options.king), !player, still);
    if (options.sound) {
      const speak = !whole && speed === 1 && options.voices !== false && options.line === undefined;
      quiet = sound(whole, speed, speak ? options.king : undefined);
    }
    function tick() {
      if (signal.aborted) return;
      const ms = performance.now() - start;
      if (!board.isConnected || ms >= duration) { finish(); return; }
      const t = ms/speed;
      for (const actor of actors) actor.frame(t);
      lights?.draw(t);
      if (!still || !frame) stage?.scene.requestRender();
      frame = requestAnimationFrame(tick);
    }
    timer = window.setTimeout(finish, Math.max(0, duration - (performance.now() - start)));
    tick();
  } catch {
    // An unavailable visual must never hold the first turn.
    queueMicrotask(finish);
  }
  return handle;
}
