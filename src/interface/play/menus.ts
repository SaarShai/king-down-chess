/** Shared controls for the account settings and the game menu. */
import { button, closeX, choiceGroup, switchRow } from '../ui/kit.js';
import { apiOrigin, inApp } from '../../platform';
import { text } from './texts';
import { nextMatchOnly } from './board-style';
import { strayHit } from './double-hit';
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
export const SETTING_ORDER = ['board', 'pieces', 'coords', 'danger', 'sound', 'music', 'crowd', 'voices', 'vibration', 'motion', 'pause'] as const;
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
export const aboutLinks = () => ['Privacy', 'Terms', 'Support', 'Credits'].map(name => ({ name, href: `${apiOrigin}/${name.toLowerCase()}.html` }));
const changed = (node: HTMLElement, handle: (value: string) => void) => { node.addEventListener('kd-change', event => handle((event as CustomEvent).detail.value)); return node; };

export interface Settings {
  /** The choice for the next match and the style of the mounted board can differ for Painted. */
  boardStyle: string;
  music: boolean; setMusic(on: boolean): void;
  crowd: boolean | undefined; setCrowd(on: boolean): void;
  currentBoardStyle?(): string;
  voices: boolean; setVoices(on: boolean): void;
  /** Before End turn: red corners and a red line when you would lose a piece (warn.ts). Never against a person: undefined, and its menu has no such switch. */
  danger: boolean | undefined; setDanger(on: boolean): void;
  pieceView: string; coords: boolean; sound: boolean; vibration: boolean; motion: string;
  /** The think pause of Friendly and Focused (ai/pace.ts). Off by default. */
  thinkPause: boolean; setThinkPause(on: boolean): void;
  setBoardStyle(value: string): void | Promise<boolean>; setPieceView(value: string): void; setCoords(on: boolean): void; setSound(on: boolean): void; setVibration(on: boolean): void; setMotion(value: string): void;
}
function styleSetting(s: Settings, inGame: boolean) {
  const choices = [{ value: 'paper', label: text.papercraft }, { value: 'pixel', label: text.pixel }, { value: 'classic', label: text.painted }];
  const row = segmented(text.boardStyle, choices, s.boardStyle, true);
  const note = el('div', 'board-style-note');
  note.setAttribute('role', 'status');
  row.append(note);
  let chosen = s.boardStyle, change = 0;
  const sayWhen = () => {
    note.textContent = inGame && nextMatchOnly(s.currentBoardStyle?.() ?? s.boardStyle, chosen)
      ? choices.find(c => c.value === chosen)!.label + ' starts next match.' : '';
  };
  sayWhen();
  return changed(row, async value => {
    const request = ++change;
    const ok = await s.setBoardStyle(value);
    if (request !== change) return;
    if (ok !== false) { chosen = value; sayWhen(); return; }
    row.querySelectorAll<HTMLButtonElement>('[role=radio]').forEach((radio, i) => {
      const active = choices[i].value === chosen;
      radio.setAttribute('aria-checked', String(active)); radio.tabIndex = active ? 0 : -1;
    });
    note.textContent = 'That style could not load.';
  });
}
const speeds = () => ['normal', 'fast', 'off'].map(value => ({ value, label: text[value as 'normal' | 'fast' | 'off'] }));
/** The five switches that stand open in the menu of a match. The others wait under "More settings". */
const QUICK: readonly Setting[] = ['sound', 'music', 'voices', 'danger', 'motion'];
function controls(s: Settings, inGame = false, quick?: boolean): HTMLElement[] {
  const all: Record<Setting, HTMLElement> = {
    board: styleSetting(s, inGame),
    pieces: changed(segmented(text.pieceView, [{ value: 'figures', label: text.figures }, { value: 'symbols', label: text.symbols }], s.pieceView, true), s.setPieceView),
    coords: switchSetting(text.coordinates, s.coords, s.setCoords),
    danger: switchSetting('Danger marks', !!s.danger, s.setDanger),
    sound: switchSetting(text.sound, s.sound, s.setSound),
    music: switchSetting('Music', s.music, s.setMusic),
    crowd: switchSetting('Crowd', !!s.crowd, s.setCrowd),
    voices: switchSetting('Voices', s.voices, s.setVoices),
    vibration: switchSetting('Vibration', s.vibration, s.setVibration),
    motion: changed(segmented(text.motion, speeds(), s.motion, true), s.setMotion),
    pause: switchSetting(text.thinkPause, s.thinkPause, s.setThinkPause),
  };
  const show = (name: Setting) => !(name === 'crowd' && s.crowd === undefined || name === 'danger' && s.danger === undefined);
  for (const name of SETTING_ORDER) all[name].dataset.setting = name;
  if (quick) return QUICK.filter(show).map(name => all[name]);
  const appearance = el('section'), feel = el('section');
  const heading = inGame ? 'h4' : 'h3';
  appearance.append(el(heading, 'settings-heading', 'Appearance'));
  feel.append(el(heading, 'settings-heading', 'Sound & Motion'));
  for (const name of SETTING_ORDER) {
    if (!show(name) || quick === false && QUICK.includes(name)) continue;
    const row = all[name];
    if (name === 'vibration' && !supportsVibration()) row.hidden = true;
    (name === 'board' || name === 'pieces' || name === 'coords' || name === 'danger' ? appearance : feel).append(row);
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
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!strayHit()) onClose(); });
}

export function settingsSheet(s: Settings, o: { account: HTMLElement; onClose(): void }): HTMLDialogElement {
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
  body.append(o.account, group, about); dialog.append(head, body);
  dismissSheet(dialog, o.onClose);
  swipeSheet(dialog, head, o.onClose);
  return dialog;
}

export function gameMenu(s: Settings, o: {
  saveLine: string; onClose(): void; onHome(): void; showHome?: boolean; homeLabel?: string; onGuide?(): void; onNames?(): void; onHistory?(): void; onReplay?(): void;
  onResign(source: HTMLButtonElement): void; showResign?: boolean; onlineActions?: HTMLElement;
  /** A match with its two scrolls: four plates, five switches, and the rest closed. */
  table?: boolean; onNew?(): void;
}): HTMLElement {
  const menu = el('div', 'game-menu'), head = el('header', 'menu-head');
  const title = el('h3', '', text.menu); title.id = 'game-menu-title'; title.tabIndex = -1;
  head.append(title, closeX('Close menu', o.onClose));
  const body = el('div', 'sheet-body'), exits = el('div', 'menu-exit');
  if (o.showHome !== false) exits.append(button(o.homeLabel ?? text.homeLabel, { onPress: o.onHome }));
  if (o.onNew) exits.append(button('New match', { onPress: o.onNew }));
  if (o.onHistory) exits.append(button(text.history, { onPress: o.onHistory }));
  if (o.onGuide) exits.append(button(text.guide, { icon: 'learn', onPress: o.onGuide }));
  const names = o.onNames && button('Piece names', { onPress: o.onNames });
  if (names && !o.table) exits.append(names);
  if (o.onReplay) exits.append(button(text.replay, { onPress: o.onReplay }));
  const resign: HTMLButtonElement = button(text.resign, { kind: 'danger', onPress: () => o.onResign(resign) });
  resign.classList.add('menu-resign'); menu.toggleAttribute('data-table', !!o.table);
  if (o.table && o.showResign !== false) exits.append(resign);
  if (exits.childElementCount) body.append(exits);
  if (o.saveLine) body.append(el('p', 'menu-note', o.saveLine));
  if (o.onlineActions?.childElementCount) body.append(o.onlineActions);
  const settings = el('details', 'menu-preferences');
  if (o.table) { const quick = el('div', 'menu-settings menu-quick'); quick.append(...controls(s, true, true)); body.append(quick); }
  const open = el('summary', '', o.table ? 'More settings' : text.settings);
  const rows = el('div', 'menu-settings');
  rows.append(...controls(s, true, o.table ? false : undefined));
  if (names && o.table) { names.classList.add('menu-names'); rows.append(names); }
  settings.append(open, rows);
  settings.open = !body.childElementCount && o.showResign === false;
  body.append(settings);
  if (!o.table && o.showResign !== false) body.append(resign);
  menu.append(head, body);
  return menu;
}
