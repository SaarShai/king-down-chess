import { BADGES, type Badge } from '../../../match/badges';
import { still } from '../../motion/play';
import { phoneHall } from '../hall/asked';
import type { Line, Page, View } from '../page/frame';
import { AT, DEEP, FEET, FOOT, held, Landing, lengthOf, ROWS, STONE, WIDE } from './landing';

/** THE PAGE OF A NEW BADGE: the near shelf of the player's page (hall/player-page.ts), and the statue lands on it. Its name comes when it stands. Every press goes on: to the next new badge, and after the last one home. */
const FOLDER = '/ui/lands/player/', CLEAN = '/ui/lands/shelf/feet.webp', GOLD = ['#fff8d6', '#ffd572'] as const, NONE = '#0000' as const;
/** left and top: where the film of the window lies on the picture. The one of the phone is narrower, and its shelf stands 71 dots lower. */
const WINDOW = { scene: `${FOLDER}near.webp`, left: 0, top: 0, key: [0, 0, WIDE, 937], x: 359, name: 795, date: 843, small: 20 } as const, PHONE = { scene: '/ui/lands/shelf/phone/near.webp', left: -67, top: 71, key: [0, 0, 585, 1266], x: 292, name: 866, date: 918, small: 24 } as const;
const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const dots = (wide: number, tall: number, paint: (pen: CanvasRenderingContext2D) => void) => { const canvas = document.createElement('canvas'); canvas.width = wide; canvas.height = tall; const pen = canvas.getContext('2d', { willReadFrequently: true })!; paint(pen); return pen.getImageData(0, 0, wide, tall); };

export function arrivalPage(badges: readonly { badge: Badge; at: number }[], met: (badge: Badge) => void): { first(): View; open(page: Page): void } {
  let page: Page | undefined, at = 0, tick = still() ? Infinity : 0, landing: Landing | undefined; const phone = phoneHall(), set = phone ? PHONE : WINDOW, tall = DEEP + set.top, sheet = document.createElement('canvas'); sheet.width = WIDE; sheet.height = tall; const plate = sheet.getContext('2d')!;
  const next = () => { if (at + 1 >= badges.length) { page?.back(); return; } at++; tick = still() ? Infinity : 0; landing = undefined; void page?.swap(view()).then(land); };
  const view = (): View => {
    const { badge, at: when } = badges[at], picture = `${FOLDER}${badge}.webp`, stands = tick >= lengthOf(badge), action = at + 1 < badges.length ? 'Next' : 'Back';
    return {
      phone, scene: set.scene, pictures: [picture, CLEAN], keys: [{ id: 'on', at: set.key, text: action, name: `${BADGES[badge]}, ${day(when)}. ${action}`, press: next }],
      words: [{ text: BADGES[badge], as: 'h1', word: { size: 32, x: set.x, y: set.name, tone: stands ? GOLD : NONE, edge: false } }, { text: day(when), word: { size: set.small, x: set.x, y: set.date, tone: stands ? ['#fff7e0', '#d5c2b8'] : NONE, edge: false } }] satisfies Line[],
      paint(pen, _pressed, image) {
        if (stands || tick >= lengthOf(badge)) { pen.drawImage(image(picture), AT[0] + set.left, AT[1] + set.top); return; }
        landing ??= new Landing(badge, dots(WIDE, tall, pen => pen.drawImage(image(set.scene), -set.left, 0)), dots(...STONE, pen => { pen.drawImage(image(picture), 0, 0, STONE[0], FEET, 0, 0, STONE[0], FEET); pen.drawImage(image(CLEAN), 0, FOOT * ROWS.indexOf(badge), STONE[0], FOOT, 0, FEET, STONE[0], FOOT); }), set.top);
        const k = held(badge, tick), [x, y] = landing.shake(k); plate.putImageData(landing.draw(k), 0, 0); pen.drawImage(sheet, set.left + x, y);
      },
    };
  };
  /** The film runs when the light of the page is there. The badge counts as seen from its first moment. */
  function land(): void {
    const { badge } = badges[at], own = at, end = lengthOf(badge), start = performance.now(); met(badge); if (tick >= end) return; let shown = 0;
    const step = () => { if (!page?.element.isConnected || own !== at || 'leaving' in page.element.dataset) return; tick = Math.floor((performance.now() - start) * 60 / 1000); if (tick >= end) { landing = undefined; void page.swap(view(), 'cut'); return; } const k = held(badge, tick); if (k !== shown) { shown = k; page.draw(); } requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const first = view();
  return { first: () => first, open(opened) { page = opened; opened.element.querySelector<HTMLElement>('[data-key=on]')?.focus({ preventScroll: true }); void Promise.all(opened.element.getAnimations().map(({ finished }) => finished)).catch(() => {}).then(land); } };
}
