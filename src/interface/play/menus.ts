/** Shared controls for the account settings and the game menu. */
import { button, closeX, choiceGroup, switchRow } from '../ui/kit.js';
import { apiOrigin, inApp } from '../../platform';
import { text } from './texts';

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
  /** 'paper' (Papercraft, the default) or 'classic' (the painted board). Home settings only: a running game keeps its board. */
  boardStyle: string;
  pieceView: string; coords: boolean; sound: boolean; vibration: boolean; motion: string;
  /** The think pause of Friendly and Focused (ai/pace.ts). Off by default. */
  thinkPause: boolean; setThinkPause(on: boolean): void;
  setBoardStyle(value: string): void; setPieceView(value: string): void; setCoords(on: boolean): void; setSound(on: boolean): void; setVibration(on: boolean): void; setMotion(value: string): void;
}
const speeds = () => ['normal', 'fast', 'off'].map(value => ({ value, label: text[value as 'normal' | 'fast' | 'off'] }));
function controls(s: Settings, inGame = false): HTMLElement[] {
  const all: Record<Setting, HTMLElement> = {
    board: changed(segmented(text.boardStyle, [{ value: 'paper', label: text.papercraft }, { value: 'classic', label: text.painted }], s.boardStyle, true), s.setBoardStyle),
    pieces: changed(segmented(text.pieceView, [{ value: 'figures', label: text.figures }, { value: 'symbols', label: text.symbols }], s.pieceView, true), s.setPieceView),
    coords: switchSetting(text.coordinates, s.coords, s.setCoords),
    sound: switchSetting(text.sound, s.sound, s.setSound),
    vibration: switchSetting('Vibration', s.vibration, s.setVibration),
    motion: changed(segmented(text.motion, speeds(), s.motion, true), s.setMotion),
    pause: switchSetting(text.thinkPause, s.thinkPause, s.setThinkPause),
  };
  return SETTING_ORDER.map(name => {
    const row = all[name]; row.dataset.setting = name;
    if ((name === 'vibration' && !supportsVibration()) || (name === 'board' && inGame)) row.hidden = true;
    return row;
  });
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
  if (o.onLearn) exits.append(button('Learn the pieces', { icon: 'play', onPress: o.onLearn }));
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
