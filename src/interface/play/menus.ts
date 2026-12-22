/** Shared controls for the account settings and the game menu. */
import { button, closeX, choiceGroup, switchRow } from '../ui/kit.js';
import { apiOrigin, inApp } from '../../platform';
import { text } from './texts';
import { onFrame, reducedMotion, Spring, type Effect } from './fx';

type HapticsWindow = Window & { Capacitor?: { Plugins?: { Haptics?: { vibrate?: unknown } } } };
/** Show Vibration in the iOS app or on touch devices with Web Vibration; hide on desktop browsers. */
export const supportsVibration = (): boolean =>
  inApp ||
  Boolean((globalThis.window as HapticsWindow | undefined)?.Capacitor?.Plugins?.Haptics?.vibrate) ||
  (typeof globalThis.navigator?.vibrate === 'function' && (globalThis.matchMedia?.('(pointer: coarse)')?.matches ?? false));

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
  const node = document.createElement(tag); node.className = className; node.textContent = content; return node;
};
export const SETTING_ORDER = ['board', 'pieces', 'coords', 'sound', 'vibration', 'motion', 'pause'] as const;
export type Setting = typeof SETTING_ORDER[number];

/**
 * A segmented control: one track, one selected segment, one radio tab stop. `row`: a setting row, the name at the left
 * and the track at the right, in an inner box (WebKit does not lay out a fieldset as a flex box); the legend stays the
 * group's name for assistive technology.
 */
export function segmented(label: string, choices: { value: string; label: string; art?: Node }[], value: string, row = false): HTMLElement {
  const group = choiceGroup(label, choices, value); group.classList.add('segmented');
  group.querySelectorAll<HTMLElement>('.kd-segment').forEach((control, i) => { const art = choices[i].art; if (art) { const box = el('span', 'segment-art'); box.setAttribute('aria-hidden', 'true'); box.append(art); control.prepend(box); } });
  if (row) {
    const line = el('div', 'segment-row'), name = el('span', 'segment-name', label); name.setAttribute('aria-hidden', 'true');
    group.querySelector('legend')!.classList.add('kd-sr'); line.append(name, group.querySelector('.kd-segments')!); group.append(line);
  }
  return group;
}
/** A switch row: the whole row changes the value. */
export function switchSetting(label: string, checked: boolean, onChange: (on: boolean) => void): HTMLButtonElement {
  const row = switchRow(label, '', checked) as HTMLButtonElement; row.classList.add('switch-setting');
  row.addEventListener('kd-change', event => onChange((event as CustomEvent).detail.checked));
  return row;
}
/** The About links (iOS need P1): in the app they open on the public site, not inside the app files. */
export const aboutLinks = () => ['Privacy', 'Terms', 'Support'].map(name => ({ name, href: `${apiOrigin}/${name.toLowerCase()}.html` }));
const changed = (node: HTMLElement, handle: (value: string) => void) => { node.addEventListener('kd-change', event => handle((event as CustomEvent).detail.value)); return node; };

export interface Settings {
  /** 'paper' (Papercraft, the default), 'classic' (the painted board) or 'pixel' (the pixel board). Home settings only: a running game keeps its board. */
  boardStyle: string;
  pieceView: string; coords: boolean; sound: boolean; vibration: boolean; motion: string;
  /** The think pause of Friendly and Focused (ai/pace.ts). Off by default. */
  thinkPause: boolean; setThinkPause(on: boolean): void;
  setBoardStyle(value: string): void; setPieceView(value: string): void; setCoords(on: boolean): void; setSound(on: boolean): void; setVibration(on: boolean): void; setMotion(value: string): void;
}
const speeds = () => ['normal', 'fast', 'off'].map(value => ({ value, label: text[value as 'normal' | 'fast' | 'off'] }));
function controls(s: Settings, inGame = false): HTMLElement[] {
  const all: Record<Setting, HTMLElement> = {
    board: changed(segmented(text.boardStyle, [{ value: 'paper', label: text.papercraft }, { value: 'classic', label: text.painted }, { value: 'pixel', label: text.pixel }], s.boardStyle, true), s.setBoardStyle),
    pieces: changed(segmented(text.pieceView, [{ value: 'figures', label: text.figures }, { value: 'symbols', label: text.symbols }], s.pieceView, true), s.setPieceView),
    coords: switchSetting(text.coordinates, s.coords, s.setCoords),
    sound: switchSetting(text.sound, s.sound, s.setSound),
    vibration: switchSetting('Vibration', s.vibration, s.setVibration),
    motion: changed(segmented(text.motion, speeds(), s.motion, true), s.setMotion),
    pause: switchSetting(text.thinkPause, s.thinkPause, s.setThinkPause),
  };
  const appearance = el('section'), feel = el('section');
  const heading = inGame ? 'h4' : 'h3';
  appearance.append(el(heading, 'settings-heading', 'Appearance'));
  feel.append(el(heading, 'settings-heading', 'Sound & Motion'));
  for (const name of SETTING_ORDER) {
    const row = all[name]; row.dataset.setting = name;
    if ((name === 'vibration' && !supportsVibration()) || (name === 'board' && inGame)) row.hidden = true;
    (name === 'board' || name === 'pieces' || name === 'coords' ? appearance : feel).append(row);
  }
  return [appearance, feel];
}

/** Track a bottom sheet by its header. Use Setup's recent velocity window and projected landing. */
export function swipeSheet(dialog: HTMLDialogElement, head: HTMLElement, close: () => void) {
  let pull: { id: number; start: number; grabbed: number; height: number; samples: { t: number; y: number }[] } | undefined;
  let offset = 0, motion: Effect | undefined;
  const draw = (fraction: number) => {
    offset = Math.max(0, Math.min(1, fraction));
    dialog.style.translate = offset ? `0 ${offset * 100}%` : '';
  };
  head.addEventListener('pointerdown', event => {
    if (pull || !matchMedia('(max-width: 599px)').matches || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('button')) return;
    motion?.cancel();
    pull = { id: event.pointerId, start: event.clientY, grabbed: offset, height: dialog.offsetHeight || 1, samples: [{ t: event.timeStamp, y: event.clientY }] };
    head.setPointerCapture(event.pointerId);
  });
  head.addEventListener('pointermove', event => {
    if (pull?.id !== event.pointerId) return;
    const { samples } = pull;
    samples.push({ t: event.timeStamp, y: event.clientY });
    while (samples.length > 2 && event.timeStamp - samples[0].t > 100) samples.shift();
    if (!reducedMotion()) draw(pull.grabbed + (event.clientY - pull.start) / pull.height);
  });
  const release = (event: PointerEvent) => {
    if (pull?.id !== event.pointerId) return;
    const { start, grabbed, height, samples } = pull; pull = undefined;
    const first = samples[0], last = samples[samples.length - 1], span = last.t - first.t;
    const speed = event.type === 'pointerup' && span > 0 && event.timeStamp - last.t < 80 ? (last.y - first.y) * 1000 / span : 0;
    const moved = event.clientY - start, projected = grabbed * height + moved + speed * .2;
    const dismiss = event.type === 'pointerup' && moved > 8 && speed > -150 && (projected > height * .45 || speed > 650 && moved > 12);
    const done = () => { draw(0); if (dismiss && dialog.open) close(); };
    if (reducedMotion() || !offset && !dismiss) { done(); return; }
    const spring = new Spring(offset, 520, dismiss ? 34 : 46);
    spring.to = dismiss ? 1.12 : 0; spring.v = Math.max(-2, Math.min(3, speed / height));
    motion = onFrame(dt => { draw(spring.step(dt)); if (offset === 1 && dismiss || spring.still) return false; }, done);
  };
  head.addEventListener('pointerup', release);
  head.addEventListener('pointercancel', release);
  head.addEventListener('lostpointercapture', release);
  dialog.addEventListener('close', () => { motion?.cancel(); pull = undefined; draw(0); }, { once: true });
}

/**
 * Escape and a press on the backdrop close the sheet through `onClose`. Where the browser supports `closedby="any"`,
 * its light dismiss fires `cancel` for a backdrop press. Elsewhere a click on the dialog box itself counts only when
 * the point is outside the box: padding and a drag that ends on the dialog do not close it.
 */
export function dismissSheet(dialog: HTMLDialogElement, onClose: () => void) {
  const lightDismiss = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
  if (lightDismiss) dialog.setAttribute('closedby', 'any');
  else {
    let downOutside = false;
    const outsideBox = (e: MouseEvent) => {
      const box = dialog.getBoundingClientRect();
      return (!box.width && !box.height)
        || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    };
    dialog.addEventListener('pointerdown', event => { downOutside = event.target === dialog && outsideBox(event); });
    dialog.addEventListener('pointercancel', () => { downOutside = false; });
    dialog.addEventListener('click', event => {
      const outside = event.detail ? downOutside && outsideBox(event) : true;
      downOutside = false;
      if (event.target !== dialog || !outside) return;
      event.preventDefault(); onClose();
    });
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); onClose(); });
}

export function settingsSheet(s: Settings, o: { account: HTMLElement; onClose(): void; onLearn?(): void; onGuide?(): void }): HTMLDialogElement {
  const dialog = el('dialog', 'kd-dialog sheet-dialog settings-sheet'), head = el('header', 'sheet-head');
  const title = el('h2', '', text.settings); title.id = 'account-settings-title'; title.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', title.id);
  head.append(title, closeX('Close settings', o.onClose));
  const body = el('div', 'sheet-body'), group = el('div', 'settings-group'), about = el('footer', 'about-inline');
  group.append(...controls(s));
  for (const { name, href } of aboutLinks()) {
    const link = el('a', '', name); link.href = href;
    if (about.childElementCount) {
      const dot = el('span', '', '·'); dot.setAttribute('aria-hidden', 'true'); about.append(dot);
    }
    about.append(link);
  }
  o.account.classList.add('settings-account');
  // Learn: Home keeps Daily and Gauntlet at the top left, so Learn the pieces and the Field Guide open from here.
  const learn = el('section', 'settings-learn');
  if (o.onLearn || o.onGuide) {
    learn.append(el('h3', '', 'Learn'));
    const row = el('div', 'settings-learn-row');
    if (o.onLearn) row.append(button('Learn the pieces', { icon: 'play', onPress: o.onLearn }));
    if (o.onGuide) row.append(button('Field Guide', { icon: 'learn', onPress: o.onGuide }));
    learn.append(row);
  }
  body.append(o.account, ...learn.childElementCount ? [learn] : [], group, about); dialog.append(head, body);
  dismissSheet(dialog, o.onClose);
  swipeSheet(dialog, head, o.onClose);
  return dialog;
}

export function gameMenu(s: Settings, o: {
  saveLine: string; onClose(): void; onHome(): void; onGuide(): void; onHistory?(): void;
  onResign(source: HTMLButtonElement): void; showResign?: boolean; onlineActions?: HTMLElement;
  /** Learn the pieces: the row opens the Learn map (?learn=1). main.ts gives it in a local game, not in an online game. */
  onLearn?(): void;
}): HTMLElement {
  const menu = el('div', 'game-menu'), head = el('header', 'menu-head');
  const title = el('h3', '', text.menu); title.id = 'game-menu-title'; title.tabIndex = -1;
  head.append(title, closeX('Close menu', o.onClose));
  const body = el('div', 'sheet-body'), exits = el('div', 'menu-exit');
  exits.append(button(text.homeLabel, { onPress: o.onHome }), button(text.guide, { icon: 'learn', onPress: o.onGuide }));
  if (o.onHistory) exits.append(button(text.history, { onPress: o.onHistory }));
  if (o.onLearn) {
    const learn = button('Learn the pieces', { icon: 'play', onPress: o.onLearn });
    const name = learn.querySelector<HTMLElement>('[data-button-label]')!;
    const hint = el('small', 'menu-learn-hint', 'Saves and leaves this match');
    name.id = 'menu-learn-label'; hint.id = 'menu-learn-hint';
    learn.setAttribute('aria-labelledby', name.id); learn.setAttribute('aria-describedby', hint.id);
    learn.classList.add('menu-learn'); learn.append(hint); exits.append(learn);
  }
  body.append(exits);
  if (o.saveLine) body.append(el('p', 'menu-note', o.saveLine));
  if (o.onlineActions?.childElementCount) body.append(o.onlineActions);
  const rows = el('div', 'menu-settings'); rows.append(...controls(s, true)); body.append(rows);
  if (o.showResign !== false) {
    const resign: HTMLButtonElement = button(text.resign, { kind: 'danger', onPress: () => o.onResign(resign) });
    resign.classList.add('menu-resign');
    body.append(resign);
  }
  menu.append(head, body);
  return menu;
}
