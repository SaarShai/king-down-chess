/** New game against the Bot: the kings stand in a row, and the one in the middle is the one you play. */
import { type KingName, type PowerName } from '../../rules/engine';
import type { KingChoice } from '../../rules/rules';
import { POWER_NAME } from '../../powers-ui';
import { button } from '../ui/kit.js';
import { standUp } from '../motion/screens';
import { pulse, reducedMotion, sound } from './fx';
import { kingPortrait } from './king-portrait';
import { powerMark } from './power-mark';
import { rivalRecord } from './rivals';
import { kingLabel } from './texts';
import './oak/rivals.css';

export interface RivalState {
  king: KingName;
  /** Null in a game without powers. */
  power: PowerName | null;
  own: KingName;
  /** The powers this king can bring to the match as it is set up now. */
  choices(king: KingName): KingChoice[];
  effect(power: PowerName): string;
  /** Why this king cannot be chosen now (Cards on), or '' when it can. */
  off(king: KingName): string;
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css = '', words = '') => Object.assign(document.createElement(tag), { className: css, textContent: words });
/** The plain king of the Bot stands in the middle: a first game needs no choice, and there is a king to see on each side. */
const ROW: KingName[] = ['Flame', 'Frost', 'Shadow', 'Mud', 'Stratus', 'Spirit'];

export function rivalGallery(o: { pick(king: KingName, power?: PowerName): void; own(): void }) {
  const element = el('div', 'rivals-stage'), row = el('div', 'rivals'), copy = el('div', 'rival-copy');
  row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Rival king');
  const name = el('strong', 'rival-name'), powers = el('div', 'rival-powers'), effect = el('p', 'rival-effect'), score = el('p', 'rival-record');
  name.id = 'setup-opponent-king';
  // One announcement for each settled choice, not one for every king that a swipe passes (critics, 24 December).
  const said = el('p', 'kd-sr'); said.setAttribute('aria-live', 'polite');
  copy.append(name, powers, effect, score, said);
  const you = button('Change your king', { onPress: o.own });
  you.classList.add('rival-you'); you.dataset.focus = 'king'; you.setAttribute('aria-haspopup', 'dialog');
  you.querySelector('[data-button-label]')!.classList.add('kd-sr');
  element.append(row, copy, you);

  let state: RivalState | undefined, near: KingName | undefined, frame = 0, rest = 0, back = 0, wide = 0, moving = false, lastSaid = '';
  const items = () => [...row.children] as HTMLElement[];
  function build(own: KingName) {
    // Your own king leaves the row, unless the Bot has the same king: the rival always stands in the row.
    row.replaceChildren(...ROW.filter(king => king !== own || king === state?.king).map(king => {
      const item = button(kingLabel(king, 1), { onPress: () => { if (king === near) return; go(king); } });
      item.classList.add('rival'); item.dataset.king = king;
      const stage = el('span', 'rival-figure'); stage.append(kingPortrait(king, 1));
      item.prepend(stage); item.querySelector('[data-button-label]')!.classList.add('kd-sr');
      return item;
    }));
    // Your king stays a small tile (no second full figure), with its name and "Change" under it, as plain as the rival's name.
    const frame = el('span', 'rival-you-frame'), mine = el('span', 'rival-you-figure'), caption = el('span', 'rival-you-caption');
    mine.append(kingPortrait(own, 0)); frame.append(mine, el('span', 'rival-you-name', 'You'));
    caption.append(el('strong', 'rival-you-king', kingLabel(own, 0)), el('small', '', 'Change'));
    caption.setAttribute('aria-hidden', 'true');
    you.querySelector('.rival-you-frame')?.remove(); you.querySelector('.rival-you-caption')?.remove();
    you.prepend(frame, caption);
    you.querySelector('[data-button-label]')!.textContent = `Your king: ${kingLabel(own, 0)}. Change king`;
  }
  /** The words follow the finger; the match follows when the row stands still. */
  function tell(king: KingName, power: PowerName | null) {
    element.dataset.king = king.toLowerCase();
    name.textContent = kingLabel(king, 1);
    const off = state!.off(king);
    element.toggleAttribute('data-off', !!off);
    const legal = state!.choices(king);
    // A power chosen by keyboard keeps the focus when its row is drawn again.
    const held = powers.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.power : undefined;
    powers.replaceChildren(...!power || off ? [] : legal.map(choice => {
      const coin = button(POWER_NAME[choice.power], { onPress: () => { if (choice.power !== power) o.pick(king, choice.power); } });
      const mark = el('img'); mark.src = powerMark(choice.power, true); mark.alt = '';
      coin.prepend(mark); coin.classList.add('rival-power'); coin.setAttribute('aria-pressed', String(choice.power === power)); coin.dataset.power = choice.power;
      return coin;
    }));
    if (held) powers.querySelector<HTMLElement>(`[data-power="${held}"]`)?.focus({ preventScroll: true });
    powers.toggleAttribute('data-none', !power);
    effect.textContent = off || (power ? state!.effect(power) : 'The same pieces as you. No powers.');
    const met = rivalRecord(kingLabel(king, 0));
    score.textContent = !met || !(met.you + met.king + met.draws) ? 'First meeting' : `You ${met.you}, ${kingLabel(king, 1)} ${met.king}`;
    // One Tab stop in the row, on the king in the middle; the arrow keys move along it. Tab never scrolls to another king.
    items().forEach(item => {
      item.setAttribute('aria-pressed', String(item.dataset.king === king)); item.tabIndex = item.dataset.king === king ? 0 : -1;
      const no = state!.off(item.dataset.king as KingName);
      if (no) item.setAttribute('aria-disabled', 'true'); else item.removeAttribute('aria-disabled');
    });
  }
  function paint() {
    frame = 0;
    if (!wide) return;
    const middle = row.scrollLeft + row.clientWidth / 2;
    let best: HTMLElement | undefined, least = Infinity;
    for (const item of items()) {
      const d = (item.offsetLeft + item.offsetWidth / 2 - middle) / (item.offsetWidth || 1);
      item.style.setProperty('--d', Math.max(-1.4, Math.min(1.4, d)).toFixed(3));
      item.style.setProperty('--away', Math.min(1, Math.abs(d)).toFixed(3));
      if (Math.abs(d) < least) { least = Math.abs(d); best = item; }
    }
    const king = best?.dataset.king as KingName | undefined;
    if (!king || !state || king === near) return;
    near = king;
    if (moving) return;
    pulse('tick'); sound('tick');
    standUp(best?.querySelector('.rival-figure'));
    tell(king, king === state.king ? state.power : state.choices(king)[0]?.power ?? null);
  }
  function go(king: KingName, smooth = true) {
    const item = items().find(i => i.dataset.king === king);
    if (item) row.scrollTo({ left: item.offsetLeft + item.offsetWidth / 2 - row.clientWidth / 2, behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' });
  }
  row.addEventListener('scroll', () => {
    frame ||= requestAnimationFrame(paint);
    clearTimeout(rest); clearTimeout(back);
    rest = window.setTimeout(() => {
      moving = false;
      if (!near || !state || near === state.king) return;
      // A greyed king says why, then the row returns to the rival that is chosen.
      if (state.off(near)) { said.textContent = `${kingLabel(near, 1)}. ${state.off(near)}`; back = window.setTimeout(() => { if (state) go(state.king); }, 1600); return; }
      pulse('light'); sound('clink'); o.pick(near);
    }, 130);
  }, { passive: true });
  row.addEventListener('keydown', event => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0, list = items(), next = list[list.findIndex(i => i.dataset.king === near) + step];
    if (!step || !next) return;
    event.preventDefault(); go(next.dataset.king as KingName); next.focus({ preventScroll: true });
  });
  // A mouse can pull the row, as a finger can.
  let pull: { id: number; x: number; left: number } | undefined;
  row.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !e.button) pull = { id: e.pointerId, x: e.clientX, left: row.scrollLeft }; });
  row.addEventListener('pointermove', e => { if (pull?.id !== e.pointerId || Math.abs(e.clientX - pull.x) < 5 && !row.dataset.pull) return; row.dataset.pull = ''; row.scrollLeft = pull.left - (e.clientX - pull.x); });
  const drop = () => { if (!pull) return; pull = undefined; if (row.dataset.pull !== undefined) { delete row.dataset.pull; if (near) go(near); } };
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) row.addEventListener(type, drop);
  // The row has no width until the panel opens. The first width puts the rival in the middle; a turn of the phone keeps him there.
  new ResizeObserver(() => {
    if (!state || row.clientWidth === wide) return;
    const king = wide ? near ?? state.king : state.king;
    wide = row.clientWidth; near = king; go(king, false); if (wide) paint();
  }).observe(row);
  return {
    element,
    show(next: RivalState) {
      const first = !state, own = state?.own;
      state = next;
      if (own !== next.own || !items().some(item => item.dataset.king === next.king)) build(next.own);
      tell(next.king, next.power);
      const choice = `${next.king} ${next.power}`;
      if (!first && choice !== lastSaid) said.textContent = `${kingLabel(next.king, 1)}. ${effect.textContent}`;
      lastSaid = choice;
      if (near !== next.king || own !== next.own) { moving = !first; go(next.king, !first && own === next.own); near = next.king; frame ||= requestAnimationFrame(paint); }
    },
  };
}
