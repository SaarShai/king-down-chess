import type { Page, View } from '../../play/page/frame';
import { fit, write } from '../../play/page/letters';
import { chevron, diamond, fill } from '../../play/field-guide/draw';
import { apiOrigin } from '../../../platform';
import { text } from '../../play/texts';
import { recoveryText, WAYS, signInText, type Way } from './copy';
import type { SignInHost } from './sign-in';

/** SIGN IN IN THE HALL: the door with its key, as Saar approved it on 26 December (sign-in-short). Each way shows its sign and its name and no other word. A screen reader hears the words that the service asks for ("Sign in with Apple").
 * The page opens when the ways are known. When the service does not answer, one line says so before the same door, with one key to ask again. The email code keeps the sheet of today. */
const FOLDER = '/ui/lands/rooms/', CONTROLS = `${FOLDER}controls.webp`, EDGE = '#0a0e1a' as const, SNOW = ['#fffdf2', '#d3def4'] as const, BLUE = ['#d9dcec', '#a3b4e0'] as const, NAMES: Readonly<Record<Way, string>> = { apple: 'Apple', google: 'Google', facebook: 'Facebook', github: 'GitHub', email: 'Email' };
type Host = Pick<SignInHost, 'start' | 'ways'>;
/** What the door knows: the service and its ways, or undefined when it does not answer. */
export interface Asked { host: Host; ways: readonly Way[] }
/** Asks the service. No host: the player is signed in already. */
export async function askDoor(find: () => Promise<Host | undefined>): Promise<Asked | 'in' | undefined> {
  try { const host = await find(); if (!host) return 'in'; const ways = await host.ways().catch(() => host.ways()); return ways.length ? { host, ways } : undefined; } catch { return undefined; }
}
export function doorPage(asked: Asked | undefined, does: { ask(): Promise<Asked | 'in' | undefined>; email(): void; done(): void }): { first(): View; open(page: Page): void } {
  let page: Page | undefined, opening: Way | 'again' | undefined, news = '';
  // What a way did is told in the place of the line below, so nothing moves.
  const status = document.createElement('p'); status.setAttribute('role', 'status');
  const tell = (line: string) => { news = line; status.textContent = line; };
  const show = () => { if (page?.element.querySelector('[data-key=not-now]')) void page.swap(view()); }, shown = () => WAYS.filter(way => asked?.ways.includes(way));
  const again = async () => { if (opening) return; opening = 'again'; show(); const next = await does.ask(); opening = undefined; if (!page?.element.isConnected) return; if (next === 'in') { does.done(); return; } asked = next; show(); };
  const start = (way: Way) => {
    if (opening || !asked) return; if (way === 'email') { does.email(); return; }
    opening = way; tell(''); show();
    asked.host.start(way).then(result => {
      if (!page?.element.isConnected) return;
      // Back can bring this page again from the store of the browser, after a sign-in that the player left.
      if (result === 'redirecting') { window.addEventListener('pageshow', () => { opening = undefined; show(); }, { once: true }); return; }
      does.done();
    }, (error: unknown) => { opening = undefined; const code = (error as { code?: unknown } | undefined)?.code; tell(code === 'CANCELED' ? '' : code === 'user_banned' ? signInText.suspended : signInText.noReach); show(); });
  };
  const go = (path: string) => { window.open(`${apiOrigin}/${path}.html`, '_blank', 'noopener'); };
  const view = (): View => {
    // Five ways are the approved page. With fewer, the rows stand around the same middle.
    const ways = shown(), top = 598 - (ways.length - 1) * 28, place = (i: number) => top + i * 56;
    return {
      scene: `${FOLDER}sign-in.webp`, pictures: [CONTROLS],
      words: [{ text: text.signIn, as: 'h1', word: { size: 36, x: 43, y: 51, anchor: 0, tone: SNOW, edge: EDGE } }, ...ways.length ? [] : [{ text: recoveryText.downTitle, as: 'h2' as const, word: { size: 26 as const, x: 359, y: 556, tone: SNOW, edge: EDGE } }], ...news ? [] : [{ text: signInText.private, word: { size: 24, face: 'regular' as const, x: 359, y: 848, tone: BLUE, edge: EDGE } }]],
      parts: [status],
      keys: [
        { id: 'close', at: [637, 19, 64, 64], text: 'Close', press: () => page?.back() },
        ...ways.length ? [] : [{ id: 'again', at: [254, 599, 210, 50] as const, text: recoveryText.tryAgain, marks: opening ? { 'aria-disabled': 'true', 'aria-busy': 'true' } : undefined, word: { size: 26 as const, x: 359, y: 623, tone: ['#fff0c0', '#ffc45a'] as const, edge: EDGE }, press: () => void again() }],
        ...ways.map((way, i) => ({ id: way as string, at: [144, place(i) - 25, 430, 50] as const, text: NAMES[way], name: opening === way ? signInText.opening(way) : signInText.way(way), marks: { ...opening && { 'aria-disabled': 'true' }, ...opening === way && { 'aria-busy': 'true' } }, word: { size: 26, x: 359, y: place(i) - 1, tone: i ? SNOW : ['#fff0c0', '#ffc45a'] as const, edge: EDGE }, press: () => start(way) })),
        { id: 'not-now', at: [254, 754, 210, 52], text: signInText.notNow, word: { size: 26, x: 359, y: 780, tone: SNOW, edge: EDGE }, press: () => page?.back() },
        ...([['privacy', signInText.privacy, 260], ['terms', signInText.terms, 459]] as const).map(([path, word, x]) => ({ id: path, at: [x - 90, 874, 180, 46] as const, text: word, marks: { role: 'link' }, word: { size: 24, face: 'regular' as const, x, y: 897, tone: BLUE, edge: EDGE }, press: () => go(path) })),
      ],
      paint(pen, pressed, picture) {
        const stone = (l: number, y: number, wide: number, first: boolean, busy: boolean) => {
          const t = y - 23, n = first ? 2 : 1; fill(pen, '#060915', l - 1, t - 1, wide + 2, 50); fill(pen, first ? '#d9a24c' : '#475b7b', l, t, wide, 47); fill(pen, busy ? '#263556' : first ? '#18223a' : '#10182a', l + n, t + n, wide - 2 * n, 47 - 2 * n);
          fill(pen, first ? '#ffe395' : '#7184a1', l + n, t + n, wide - 2 * n, 1); fill(pen, first ? '#744726' : '#19233b', l + n, t + 46 - n, wide - 2 * n, 1);
        };
        if (!ways.length) stone(255, 624, 208, true, !!opening);
        ways.forEach((way, i) => {
          const y = place(i), dip = pressed === way ? 2 : 0; stone(145, y, 429, !i, opening === way);
          pen.drawImage(picture(CONTROLS), WAYS.indexOf(way) * 40, 50, 40, 40, 170, y - 20 + dip, 40, 40); chevron(pen, 541, y + dip, 1, 7, '#e0ecff', EDGE, 4);
        });
        fill(pen, '#7a5a3a', 164, 817, 391, 1); diamond(pen, EDGE, 359, 817, 5); diamond(pen, '#ffc45a', 359, 817, 4);
        if (news) { const { size, lines } = fit(news, 20, 460, 2, 'regular', 16), step = size + 4; write(pen, lines, { size, face: 'regular', x: 359, y: 849 - Math.round((lines.length - 1) * step / 2), step, tone: '#ffc9b8', edge: EDGE }); }
      },
    };
  };
  return { first: view, open(opened) { page = opened; } };
}
