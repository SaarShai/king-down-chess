import { around } from '../page/around';
import { bring } from '../page/frame';
import { widthOf, wrap, write, type Look } from '../page/letters';
import { fill } from '../field-guide/draw';
import { friendText } from '../../people/screens/copy';
import type { SignInHost } from '../../people/screens/sign-in';
import type { Seats } from '../setup-rules';
import { text } from '../texts';
import { inHall, onHall, phoneHall } from './asked';
import './friend-page.css';

/** Shared artwork for Play a friend. On servers without friends, show the original setup and name search. */
const FOLDER = '/ui/lands/rooms/';
const CONTROLS = `${FOLDER}controls.webp`;
type Spot = readonly [x: number, y: number, w: number, h: number];
interface Places { scene: string; wide: number; high: number; left: number; right: number; size: 20 | 24; title: readonly [number, number]; close: Spot; rows: readonly [y: number, step: number]; name: readonly [y: number, h: number]; main: Spot; word: readonly [number, number]; news: readonly [size: 16 | 24, y: number] }
export const WINDOW: Places = { scene: `${FOLDER}friend.webp`, wide: 718, high: 937, left: 170, right: 548, size: 20, title: [42, 42], close: [642, 14, 60, 60], rows: [532, 46], name: [688, 52], main: [111, 816, 496, 100], word: [405, 866], news: [16, 778] };
export const PHONE: Places = { scene: `${FOLDER}phone/friend.webp`, wide: 585, high: 1266, left: 73, right: 512, size: 24, title: [26, 111], close: [507, 77, 72, 70], rows: [640, 72], name: [888, 72], main: [44, 1112, 496, 112], word: [338, 1166], news: [24, 1024] };
const PAPER = '#fff8e6', SOFT = '#ccd7f4', GOLD = '#ffdb81', NIGHT = '#0c0b22', RULE = '#5b638d', THIN = '#262a48';
type Key = { id: string; at: Spot; to: HTMLElement; name: string; on?: boolean };

// The connected page occupies this same table. Keep the invitation controls of the original build
// available if the pictures fail or the server has no friends migration.
export const connectedPage = () => import('./friend-choice');

/** The door of Sign in over the painted page. False: it does not stand here, and the sheet of today comes. `away`: the player left it. */
export async function friendDoor(table: HTMLElement, host: Pick<SignInHost, 'start' | 'ways'>, does: { done(): void; email(): void; away(): void }): Promise<boolean> {
  const over = table.closest('dialog'), under = table.querySelector<HTMLElement>('.friend-page, .friend-terrace'); if (!over || !under || !(inHall() || phoneHall())) return false;
  try {
    const [{ askDoor, doorPage }, { openPage }] = await Promise.all([import('../../people/screens/hall-door'), import('../page/frame')]), ask = () => askDoor(async () => host), asked = await ask(); let next = does.away; if (asked === 'in') return false;
    const leave = (go: () => void) => { next = go; page?.close(); }, door = doorPage(asked, { ask, done: () => leave(does.done), email: () => leave(does.email) }), page = await openPage(door.first(), { name: text.signIn, from: under.querySelector<HTMLElement>('[data-key=main]'), over, under, closed: () => next() });
    if (page) door.open(page); return !!page;
  } catch { return false; }
}

/** Lays the painted page over the plain one. Nothing happens where the hall does not stand, and a picture that does not come leaves the plain page. `own`: your king is chosen on his painted page. */
export function paintFriend(table: HTMLElement, own: { seats(): Seats; change(next: Seats): void }): void {
  const phone = phoneHall(), at = phone ? PHONE : WINDOW, { left: LEFT, right: RIGHT, size } = at; if (!phone && !inHall()) return;
  const page = document.createElement('div'), canvas = document.createElement('canvas'), ground = document.createElement('div'); let pressed = '', keys: Key[] = [];
  page.className = 'friend-page'; page.toggleAttribute('data-phone', phone); canvas.width = at.wide; canvas.height = at.high; canvas.ariaHidden = 'true'; page.append(canvas, ground); table.dataset.painted = ''; table.prepend(page);
  const pen = canvas.getContext('2d')!, one = (part: string) => [...table.querySelectorAll<HTMLElement>(part)].find(found => !found.closest('.friend-page, .setup-overlay')), said = (part: string) => one(part)?.textContent?.trim() ?? '';
  const picture = (src: string) => { const image = new Image(); image.src = src; return image; }, scene = picture(at.scene), controls = picture(CONTROLS);
  const read = (): Key[] => {
    const king = one('.setup-figures > button:first-child'), rows = [king && { id: 'king', to: king, name: king.ariaLabel ?? '' }, ...(['powers', 'cards'] as const).map(id => { const to = one(`[data-focus=${id}-switch]`); return to && { id, to, name: id === 'powers' ? 'Powers' : 'Cards', on: to.getAttribute('aria-checked') === 'true' }; })].filter(row => !!row);
    const back = one('.setup-head button'), name = one('[data-focus=invite-name]'), main = one('[data-focus=invite-link], [data-focus=choose-friend]');
    return [
      ...back ? [{ id: 'close', at: at.close, to: back, name: back.ariaLabel ?? 'Close' }] : [],
      // Reserve the first row for Your king, even before Powers is on.
      ...rows.map((row, i) => ({ ...row, at: [LEFT - 10, at.rows[0] + (3 - rows.length + i) * at.rows[1], RIGHT - LEFT + 20, at.rows[1]] as const })),
      ...name ? [{ id: 'name', at: [LEFT - 10, at.name[0], RIGHT - LEFT + 20, at.name[1]] as const, to: name, name: said('[data-focus=invite-name]') }] : [],
      ...main ? [{ id: 'main', at: at.main, to: main, name: said('[data-focus=invite-link], [data-focus=choose-friend]') }] : [],
    ];
  };
  const draw = () => {
    const say = (text: string, look: Look & { x: number; y: number; anchor?: 0 | .5 | 1 }) => write(pen, text, { edge: NIGHT, ...look }), dip = (id: string) => pressed === id ? 2 : 0;
    pen.imageSmoothingEnabled = false; pen.drawImage(scene, 0, 0); say(said('.setup-head h1, .setup-head h2'), { size: 34, x: at.title[0], y: at.title[1], anchor: 0, tone: PAPER });
    for (const { id, at: [, y, , h], name, on } of keys) {
      const mid = y + h / 2 + dip(id);
      if (id === 'king') { say('Your king', { size, x: LEFT, y: mid, anchor: 0, tone: SOFT }); say(said('#setup-own-king'), { size, x: RIGHT - 18, y: mid, anchor: 1, tone: GOLD }); for (let i = -5; i <= 5; i++) fill(pen, GOLD, RIGHT - 3 - Math.abs(i), mid + i, 3, 1); }
      if (on !== undefined) { say(name, { size, x: LEFT, y: mid, anchor: 0, tone: SOFT }); pen.drawImage(controls, on ? 180 : 250, 0, 67, 31, RIGHT - 67, mid - 15, 67, 31); }
      if (id === 'king' || id === 'powers') fill(pen, THIN, LEFT, y + h, RIGHT - LEFT, 1);
      if (id === 'name') { const wide = widthOf(friendText.search, size); say('Player name', { size, x: LEFT, y: mid, anchor: 0, tone: SOFT }); say(friendText.search, { size, x: RIGHT, y: mid, anchor: 1, tone: GOLD }); fill(pen, RULE, LEFT, y + h / 2 + (phone ? 17 : 12), RIGHT - LEFT - wide - 38, 1); }
      if (id === 'main') say(name, { size: 26, x: at.word[0], y: at.word[1] + dip(id), tone: ['#ffe9a6', '#f0b040'], edge: '#4a1410' });
    }
    const news = said('.setup-friend-foot .panel-status'); if (news) write(pen, phone ? wrap(news, 24, RIGHT - LEFT, 'regular') : news, { size: at.news[0], face: 'regular', x: at.wide / 2 | 0, y: at.news[1], tone: PAPER, edge: NIGHT });
  };
  /** The list of the kings below opens and closes as before, so Back takes the same steps. The painted page of your king lies over it. */
  let kings: AbortController | undefined;
  const choose = () => {
    const list = table.querySelector<HTMLElement>('.setup-overlay'), open = !!list && !list.hidden && list.querySelector<HTMLElement>('.setup-sheet')?.dataset.choice === 'king', over = table.closest('dialog');
    if (!open) { delete table.dataset.king; kings?.abort(); kings = undefined; return; } if (kings || !over) return;
    const mine = kings = new AbortController(), plain = () => { delete table.dataset.king; }; table.dataset.king = '';
    void import('../before/before').then(({ openBefore }) => openBefore({ ...own, king: { over, under: page, signal: mine.signal }, leaves() {}, start() {}, closed: () => { if (!mine.signal.aborted) list?.querySelector<HTMLElement>('.panel-head > button:last-child')?.click(); } })).then(stands => { if (!stands) plain(); }, plain);
  };
  /** The page below has changed: the same keys, in the same places. */
  let last = '';
  const update = () => {
    choose(); keys = read(); page.inert = !table.querySelector<HTMLElement>('.setup-overlay')?.hidden;
    const now = JSON.stringify([keys.map(({ to, ...key }) => key), said('#setup-own-king'), said('.setup-friend-foot .panel-status')]); if (now === last) return; last = now;
    const had = (document.activeElement as HTMLElement | null)?.dataset.key, buttons = keys.map(key => {
      const button = document.createElement('button'), [x, y, w, h] = key.at; button.type = 'button'; button.dataset.key = key.id; if (key.to.dataset.focus) button.dataset.focus = key.to.dataset.focus; button.textContent = key.name;
      if (key.on !== undefined) { button.setAttribute('role', 'switch'); button.setAttribute('aria-checked', String(key.on)); }
      Object.assign(button.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      const down = (id: string) => { if (pressed !== id) { pressed = id; draw(); } };
      button.addEventListener('click', () => keys.find(one => one.id === key.id)?.to.click()); button.addEventListener('pointerdown', () => down(key.id)); for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, () => down(''));
      return button;
    });
    pressed = ''; ground.replaceChildren(...buttons); if (had) buttons.find(button => button.dataset.key === had)?.focus({ preventScroll: true }); draw();
  };
  const watch = new MutationObserver(records => { if (records.some(({ target }) => !page.contains(target))) update(); });
  const leave = () => { watch.disconnect(); fits(); page.remove(); delete table.dataset.painted; };
  const fits = onHall(leave); table.closest('dialog')?.addEventListener('close', leave, { once: true });
  void Promise.all([bring({ scene: at.scene, pictures: [CONTROLS] }), scene.decode(), controls.decode()]).then(() => { if (!page.isConnected) return; page.style.setProperty('--around', around(scene)); update(); watch.observe(table, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-checked', 'hidden', 'aria-label'] }); }).catch(leave);
}
