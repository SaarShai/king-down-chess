import { browserHint, socialBrowser, webWays } from '../../../account/web-ways';
import type { Page, View } from '../../play/page/frame';
import { phoneHall } from '../../play/hall/asked';
import { fit, write } from '../../play/page/letters';
import { chevron, diamond, fill } from '../../play/field-guide/draw';
import { apiOrigin } from '../../../platform';
import { text } from '../../play/texts';
import { recoveryText, WAYS, signInText, type Way } from './copy';
import type { SignInHost } from './sign-in';

/** SIGN IN IN THE HALL: the door with its key, as Saar approved it on 26 December (sign-in-short). Each way shows its sign and its name and no other word. A screen reader hears the words that the service asks for ("Sign in with Apple").
 * The page opens when the ways are known. When the service does not answer, one line says so before the same door, with one key to ask again. */
const FOLDER = '/ui/lands/rooms/', CONTROLS = `${FOLDER}controls.webp`, EDGE = '#0a0e1a' as const, SNOW = ['#fffdf2', '#d3def4'] as const, BLUE = ['#d9dcec', '#a3b4e0'] as const;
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
  const show = () => { if (page?.element.querySelector('[data-key=not-now]')) void page.swap(view()); }, shown = () => webWays(WAYS.filter(way => asked?.ways.includes(way)));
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
  const phone = phoneHall(), scene = `${FOLDER}sign-in.webp`, centre = phone ? 292 : 359;
  const row = phone ? 86 : 56, hit = phone ? 80 : 50, middle = phone ? 726 : 598;
  const retry = middle + 26, leave = phone ? 987 : 780, line = phone ? 1042 : 817;
  const note = phone ? 1100 : 848, legal = phone ? 1186 : 897;
  const view = (): View => {
    const ways = shown(), place = (i: number) => middle + (i - (ways.length - 1) / 2) * row;
    return {
      phone, scene, pictures: [CONTROLS],
      words: [
        { text: text.signIn, as: 'h1', word: { size: 36, x: 43, y: phone ? 111 : 51, anchor: 0, tone: SNOW, edge: EDGE } },
        ...ways.length ? [] : [{ text: recoveryText.downTitle, as: 'h2' as const, word: { size: 26, x: centre, y: middle - 60, tone: SNOW, edge: EDGE } }],
        ...news ? [] : [{ text: socialBrowser() && ways.includes('email') ? browserHint : signInText.private, word: { size: 24, face: 'regular' as const, x: centre, y: note, tone: BLUE, edge: EDGE } }],
      ],
      parts: [status],
      keys: [
        { id: 'close', at: phone ? [494, 70, 82, 82] : [637, 19, 64, 64], text: 'Close', press: () => page?.back() },
        ...ways.length ? [] : [{ id: 'again', at: [centre - 105, retry - hit / 2, 210, hit] as const, text: recoveryText.tryAgain, marks: opening ? { 'aria-disabled': 'true', 'aria-busy': 'true' } : undefined, word: { size: 26, x: centre, y: retry - 1, tone: ['#fff0c0', '#ffc45a'] as const, edge: EDGE }, press: () => void again() }],
        ...ways.map((way, i) => ({
          id: way, at: [centre - 215, place(i) - hit / 2, 430, hit] as const, text: signInText.wayName(way),
          name: opening === way ? signInText.opening(way) : signInText.way(way),
          marks: { ...opening && { 'aria-disabled': 'true' }, ...opening === way && { 'aria-busy': 'true' } },
          word: { size: phone ? 30 : 26, x: centre, y: place(i) - 1, tone: i ? SNOW : ['#fff0c0', '#ffc45a'] as const, edge: EDGE },
          press: () => start(way),
        })),
        { id: 'not-now', at: [centre - 105, leave - hit / 2, 210, hit], text: signInText.notNow, word: { size: 26, x: centre, y: leave, tone: SNOW, edge: EDGE }, press: () => page?.back() },
        ...([['privacy', signInText.privacy, centre - 99], ['terms', signInText.terms, centre + 100]] as const).map(([path, word, x]) => ({
          id: path, at: [x - 90, legal - hit / 2, 180, hit] as const, text: word, marks: { role: 'link' }, word: { size: 24, face: 'regular' as const, x, y: legal, tone: BLUE, edge: EDGE }, press: () => go(path),
        })),
      ],
      paint(pen, pressed, picture) {
        if (phone) {
          // Keep the door and key at one dot. Only the blank wall below and the columns beside it extend.
          const door = picture(scene);
          pen.drawImage(door, 67, 0, 585, 450, 0, 0, 585, 450);
          pen.drawImage(door, 67, 450, 585, 487, 0, 450, 585, 816);
          for (const x of [0, 515]) {
            const from = x ? 648 : 0;
            pen.drawImage(door, from, 78, 70, 60, x, 0, 70, 60);
            pen.drawImage(door, from, 0, 70, 390, x, 60, 70, 390);
            pen.drawImage(door, from, 390, 70, 547, x, 450, 70, 816);
          }
        }
        const stone = (l: number, y: number, wide: number, first: boolean, busy: boolean) => {
          const height = hit - 3, t = y - Math.floor(height / 2), n = first ? 2 : 1;
          fill(pen, '#060915', l - 1, t - 1, wide + 2, hit);
          fill(pen, first ? '#d9a24c' : '#475b7b', l, t, wide, height);
          fill(pen, busy ? '#263556' : first ? '#18223a' : '#10182a', l + n, t + n, wide - 2 * n, height - 2 * n);
          fill(pen, first ? '#ffe395' : '#7184a1', l + n, t + n, wide - 2 * n, 1);
          fill(pen, first ? '#744726' : '#19233b', l + n, t + height - 1 - n, wide - 2 * n, 1);
        };
        if (!ways.length) stone(centre - 104, retry, 208, true, !!opening);
        ways.forEach((way, i) => {
          const y = place(i), dip = pressed === way ? 2 : 0; stone(centre - 214, y, 429, !i, opening === way);
          pen.drawImage(picture(CONTROLS), WAYS.indexOf(way) * 40, 50, 40, 40, centre - 189, y - 20 + dip, 40, 40);
          chevron(pen, centre + 182, y + dip, 1, 7, '#e0ecff', EDGE, 4);
        });
        fill(pen, '#7a5a3a', centre - 195, line, 391, 1); diamond(pen, EDGE, centre, line, 5); diamond(pen, '#ffc45a', centre, line, 4);
        if (news) {
          const { size, lines } = fit(news, phone ? 24 : 20, 440, phone ? 3 : 2, 'regular', 16), step = size + 4;
          write(pen, lines, { size, face: 'regular', x: centre, y: note - Math.round((lines.length - 1) * step / 2), step, tone: '#ffc9b8', edge: EDGE });
        }
      },
    };
  };
  return { first: view, open(opened) { page = opened; } };
}
