import { button, setButtonState } from './kit.js';
import { ease, onFrame, reducedMotion, shake, sound, tween, type Effect } from '../play/fx';

/** Keep one position for each action as its state changes. */
export function turnControls(labels: { undo: string; finish: string }, actions: { undo(): void; finish(): void; refusedFinish?(): void }) {
  const element = document.createElement('footer'); element.className = 'play-turn';
  const slip = document.createElement('div'); slip.className = 'play-turn-slip'; slip.hidden = true;
  slip.setAttribute('role', 'group'); slip.setAttribute('aria-label', 'Current turn');
  const copy = document.createElement('div'); copy.className = 'play-slip-copy';
  const entry = document.createElement('strong'), consequence = document.createElement('span');
  copy.append(entry, consequence); slip.append(copy);
  const buttons = document.createElement('div'); buttons.className = 'play-turn-buttons';
  const line = document.createElement('div'); line.className = 'play-state-line';
  const state = document.createElement('h2'); state.className = 'play-state';
  const help = document.createElement('p'); help.className = 'play-short';
  line.append(state, help);
  const undo = button(labels.undo, { onPress: actions.undo });
  const finish = button(labels.finish, { kind: 'main', onPress: actions.finish });
  const dots = document.createElement('span'); dots.className = 'play-wait-dots'; dots.setAttribute('aria-hidden', 'true');
  dots.append(...Array.from({ length: 3 }, () => document.createElement('i')));
  finish.append(dots); buttons.append(undo, finish); element.append(slip, buttons);
  let sheen: Effect | undefined, waiting: Effect | undefined;
  element.addEventListener('click', event => {
    const control = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!control) return;
    if (control.getAttribute('aria-disabled') === 'true') {
      sound('no'); shake(control, { amplitude: 3, ms: 200 });
      if (control === finish) actions.refusedFinish?.();
    }
  }, true);
  return { element, buttons, line, state, help, undo, finish, setSlip(title: string, detail: string, cancel?: HTMLButtonElement) {
    if (entry.textContent !== title) entry.textContent = title;
    if (consequence.textContent !== detail) consequence.textContent = detail;
    slip.hidden = !title;
    const previous = slip.querySelector('button');
    if (previous !== cancel) { previous?.remove(); if (cancel) slip.append(cancel); }
  }, update(data: { state: string; help: string; undoReason: string; finishReason: string; sent?: boolean; staged?: boolean; silent?: boolean; underStrike?: boolean }) {
    state.textContent = data.state; help.textContent = data.help;
    for (const [control, reason] of [[undo, data.undoReason], [finish, data.finishReason]] as const) {
      setButtonState(control, { reason }); control.title = reason;
    }
    const mode = data.sent ? 'wait' : data.finishReason ? 'dormant' : 'ready';
    if (finish.dataset.turnState !== mode || data.staged) {
      sheen?.finish();
      if (mode === 'ready' && data.staged && !data.silent) {
        sound('clink', { volume: data.underStrike ? .38 : .66 });
        if (!data.underStrike) sheen = tween(520, t => {
          finish.style.setProperty('--sheen-x', `${t * 160 - 30}%`);
          finish.style.setProperty('--sheen-opacity', String(Math.sin(Math.PI * t) * .52));
        }, { curve: ease.io3 });
      }
    }
    // The bolt is thrown: the bar stays down and turns to iron (oak/match.css) until the turn comes back.
    if (mode === 'wait' && finish.dataset.turnState === 'ready' && !data.silent) sound('clink', { volume: .4, pitch: .7 });
    finish.dataset.turnState = mode;
    if (mode !== 'wait') waiting?.finish();
    else if (!waiting && !reducedMotion()) waiting = onFrame((_, now) => {
      if (!finish.isConnected) return false;
      dots.dataset.step = String(Math.floor(now / 280) % 3);
    }, () => { waiting = undefined; delete dots.dataset.step; });
  } };
}
