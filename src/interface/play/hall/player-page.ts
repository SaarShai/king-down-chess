import { playerArt, type Icon } from '../../../account/profile';
import { figureText } from '../../people/screens/copy';
import type { Badge } from '../../../match/badges';
import { BADGES } from '../../../match/badges';
import type { PlayerRecord } from '../../../match/protocol';
import { CROWN_SHEET, collection, paintCrown } from '../crowns/display';
import { crownsWon, ROAD } from '../crowns/road';
import { diamond } from '../field-guide/draw';
import type { Key, Line, Page, View } from '../page/frame';
import { friendsOn } from '../../people/friends';
import { phoneHall } from './asked';

/** THE PLAYER'S OWN PAGE IN THE HALL, as Saar approved it on 26 December: the figure below a shelf of stone (antigravity/profile), the shelf with the small statues, and one statue near (badge-statues).
 * The device holds the six crowns. They stay in place when the account record arrives. All places are dots of the 718 x 937 picture.
 * Three words in one row open what the player has: the past matches, the badges, the numbers.
 * On a phone (`onPhone`) the same figure stands in its own picture of 585 x 1266, and the shelf and the statue have theirs. "Your account" opens the sheet of today: invites, a match to keep, blocked players and the end of the account. */
export interface Player {
  name: string; record(): Promise<Pick<PlayerRecord, 'totals' | 'badges'>>; /** The badges of this device: they stand on the shelf until the record comes, and when it does not. */ kept?: PlayerRecord['badges']; past(): void; numbers(): void; /** All of the account, in the sheet of today. */ sheet(): void;
  /** Missing without an account: then `signIn` stands there. */
  account?: { signOut(): Promise<void>; blocked(): void; remove(): void; /** The figure that stands for the player. */ icon: Icon; picture(): void; /** The account goes away soon: only the sheet of today can keep it. */ leaving?: boolean }; signIn?(): void;
}
const FOLDER = '/ui/lands/player/', EDGE = '#060911' as const, SNOW = ['#f4f8ff', '#d0def0'] as const, DIM = ['#a6b6d0', '#889ab6'] as const, GOLD = ['#fff8d6', '#ffd572'] as const;
/** Where each statue stands: the middle of its foot, the board below it, and its size. */
const SHELF: readonly (readonly [Badge, x: number, base: number, size: number])[] = [
  ['friend_match', 173, 296, 166], ['first_win', 359, 296, 166], ['stranger_match', 545, 296, 166],
  ['purist', 144, 457, 120], ['fairy_tale', 288, 457, 120], ['architect', 430, 457, 120], ['card_sharp', 574, 457, 120],
  ['royal_collection', 173, 611, 120], ['crowned', 359, 611, 120], ['giant_slayer', 545, 611, 120],
];
const ON_PHONE: typeof SHELF = [
  ['friend_match', 142, 303, 140], ['first_win', 292, 303, 140], ['stranger_match', 442, 303, 140],
  ['purist', 121, 491, 108], ['fairy_tale', 235, 491, 108], ['architect', 349, 491, 108], ['card_sharp', 463, 491, 108],
  ['royal_collection', 142, 679, 136], ['crowned', 292, 679, 136], ['giant_slayer', 442, 679, 136],
];
const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export function playerPage(own: Player): { first(): View; open(page: Page): void } {
  let page: Page | undefined, standing: View | undefined, record: Pick<PlayerRecord, 'totals' | 'badges'> | undefined, failed = false, leaving = false; const phone = phoneHall();
  const away = (account: NonNullable<Player['account']>) => { if (leaving) return; leaving = true; void account.signOut().finally(() => { leaving = false; }); };
  /** The picture has no key for the way out, so every place beside a statue is one. */
  const out: Key = { id: 'beside', at: phone ? [0, 0, 585, 1266] : [0, 0, 718, 937], text: 'Back', press: () => page?.back() };
  const near = (badge: Badge, at: string): View => {
    const [x, name, date, left, top] = phone ? [292, 866, 918, 73, 271] as const : [359, 795, 843, 140, 200] as const;
    return {
      phone, scene: phone ? '/ui/lands/shelf/phone/near.webp' : `${FOLDER}near.webp`, pictures: [`${FOLDER}${badge}.webp`], keys: [out],
      words: [{ text: BADGES[badge], as: 'h1', word: { size: 32, x, y: name, tone: GOLD, edge: false } }, { text: day(at), word: { size: phone ? 24 : 20, x, y: date, tone: ['#fff7e0', '#d5c2b8'], edge: false } }],
      paint(pen, _pressed, picture) { pen.drawImage(picture(`${FOLDER}${badge}.webp`), left, top); },
    };
  };
  const shelf = (): View => {
    const statues = `${FOLDER}${phone ? 'phone-' : ''}statues.webp`, won = (phone ? ON_PHONE : SHELF).flatMap(([badge, x, base, size]) => { const at = (record?.badges ?? own.kept)?.find(one => one.badge === badge)?.earned_at; return at ? [{ badge, x, base, size, at }] : []; });
    return {
      phone, scene: `${FOLDER}${phone ? 'phone-' : ''}shelf.webp`, pictures: [statues],
      // The picture has no word. The heading stands beside the canvas, for the focus and for a screen reader.
      words: [{ text: 'Badges', as: 'h1', word: { size: 16, x: -200, y: -200 } }],
      keys: [out, ...won.map(({ badge, x, base, size, at }): Key => ({ id: badge, at: [x - (size >> 1), base - size, size, size + 8], text: BADGES[badge], press: () => page?.go(near(badge, at)) }))],
      paint(pen, pressed, picture) { for (const { badge, x, base, size } of won) { const left = x - (size >> 1), top = base - size, tall = size + 5; pen.drawImage(picture(statues), left, top, size, tall, left, top + (pressed === badge ? 2 : 0), size, tall); } },
    };
  };
  /** The three words that open the past matches, the badges and the numbers. */
  const doors = (y: number, tall: number, word: Omit<NonNullable<Key['word']>, 'x' | 'y'>, ...places: readonly (readonly [x: number, wide: number])[]): Key[] => ([['past', 'Past matches', own.past], ['shelf', 'Badges', () => page?.go(standing = shelf())], ['numbers', 'Your numbers', own.numbers]] as const)
    .map(([id, text, press], i) => ({ id, at: [places[i][0] - (places[i][1] >> 1), y - (tall >> 1), places[i][1], tall], text, word: { ...word, x: places[i][0], y }, press }));
  const won = crownsWon(), pictures = won.length ? [CROWN_SHEET] : [];
  const crowns: Line[] = won.length ? [{ text: collection(won), word: { size: 16, x: -1000, y: -1000 } }] : [];
  const portrait = own.account && playerArt(own.account.icon), arch = `${FOLDER}near.webp`;
  if (portrait) pictures.push(arch, portrait);
  const paint: NonNullable<View['paint']> = (pen, _, picture) => {
    // The guest Knight is part of the painting. Set the account portrait in the badge arch between shelf and steps.
    if (portrait) {
      const x = phone ? 292 : 359, y = phone ? 193 : 154;
      pen.drawImage(picture(arch), 0, 0, 718, 600, x - 180, y, 360, 384);
      pen.drawImage(picture(portrait), x - 128, y + (phone ? 64 : 52), 256, 256);
    }
    if (!phone) { diamond(pen, '#ffd572', 259, 891, 4); diamond(pen, '#ffd572', 459, 891, 4); }
    const stands = phone ? [69, 157, 247, 340, 429, 518] : [135, 224, 313, 405, 494, 583];
    for (const { king } of won) paintCrown(pen, picture(CROWN_SHEET), king, stands[ROAD.findIndex(w => w.king === king)], phone ? 160 : 121, true);
  };
  const scope: Line = { text: own.account ? 'Online matches' : 'Bot matches on this device', word: phone
    ? { x: 292, y: 722, size: 24, tone: 'mist' }
    : { x: 359, y: 654, size: 18, tone: DIM, edge: EDGE } };
  const onPhone = (): View => {
    // 84 dots still give each action 45 CSS pixels at the smallest phone scale.
    const step = 84;
    const { account } = own, totals = record?.totals, row = (id: string, text: string, x: number, y: number, wide: number, press: () => void, quiet = false): Key => ({ id, at: [x - (wide >> 1), y - step / 2, wide, step], text, word: { size: quiet ? 24 : 28, x, y, tone: quiet ? 'mist' : 'cream' }, press });
    const results: Line[] = totals ? [[count(totals.won, 'win', 'wins'), 109], [count(totals.drawn, 'draw', 'draws'), 292], [count(totals.lost, 'loss', 'losses'), 475]].map(([text, x]) => ({ text, word: { size: 26, room: 180, x, y: 770, tone: 'mist' } } as Line)) : failed ? [{ text: 'Your record cannot load.', word: { size: 24, x: 292, y: 770, tone: 'mist' } }] : [];
    return {
      phone: true, scene: '/ui/lands/rooms/phone/player.webp', pictures, paint, words: [{ text: own.name, as: 'h1', word: { size: 32, room: 420, x: 292, y: 658, tone: 'cream' } }, ...crowns, ...totals ? [scope] : [], ...results],
      keys: [
        ...doors(834, step, { size: 26, tone: 'cream' }, [116, 196], [292, 140], [471, 206]),
        ...account ? [row('picture', figureText.change, 292, 918, 408, account.picture, true), row('account', 'Your account', 292, 1002, 408, own.sheet, true), row('sign-out', 'Sign out', 292, 1086, 408, () => away(account), true)] : own.signIn ? [row('sign-in', 'Sign in', 292, 960, 408, own.signIn)] : [],
        { id: 'done', at: [137, 1128, 310, 88], text: 'Done', word: { size: 36, x: 292, y: 1162, tone: 'sun' }, press: () => page?.back() },
      ],
    };
  };
  const view = (): View => {
    if (phone) return onPhone(); const { account } = own, totals = record?.totals, results: Line[] = totals ? [[count(totals.won, 'win', 'wins'), 190, SNOW], [count(totals.drawn, 'draw', 'draws'), 359, DIM], [count(totals.lost, 'loss', 'losses'), 528, DIM]].map(([text, x, tone]) => ({ text, word: { size: 22, x, y: 698, tone, edge: EDGE } } as Line))
      : failed ? [{ text: 'Your record cannot load.', word: { size: 18, x: 359, y: 698, tone: DIM, edge: EDGE } }] : [];
    return {
      scene: `${FOLDER}profile.webp`, pictures, words: [{ text: own.name, as: 'h1', word: { size: 28, room: 440, x: 359, y: 601, tone: SNOW, edge: EDGE } }, ...crowns, ...totals ? [scope] : [], ...results],
      keys: [
        ...account ? [{ id: 'picture', at: [231, 206, 256, 328], text: figureText.change, word: { size: 20, x: 359, y: 499, tone: GOLD, edge: EDGE }, press: account.picture } satisfies Key] : [],
        ...doors(769, 48, { size: 24, tone: SNOW, edge: EDGE }, [180, 180], [358, 120], [540, 184]),
        ...account ? [
          { id: 'blocked', at: [92, 800, 176, 48], text: 'Blocked players', word: { size: 18, x: 180, y: 824, tone: DIM, edge: EDGE }, press: account.blocked },
          friendsOn() ? { id: 'account', at: [450, 800, 176, 48], text: 'Your account', word: { size: 18, x: 538, y: 824, tone: DIM, edge: EDGE }, press: own.sheet }
            : { id: 'delete', at: [450, 800, 176, 48], text: 'Delete account', word: { size: 18, x: 538, y: 824, tone: DIM, edge: EDGE }, press: account.remove },
          { id: 'sign-out', at: [289, 800, 140, 48], text: 'Sign out', word: { size: 18, x: 359, y: 824, tone: DIM, edge: EDGE }, press: () => away(account) },
        ] satisfies Key[] : own.signIn ? [{ id: 'sign-in', at: [289, 800, 140, 48], text: 'Sign in', word: { size: 18, x: 359, y: 824, tone: DIM, edge: EDGE }, press: own.signIn } satisfies Key] : [],
        { id: 'done', at: [150, 856, 418, 76], text: 'DONE', name: 'Done', word: { size: 36, x: 359, y: 891, tone: GOLD, edge: EDGE }, press: () => page?.back() },
      ],
      paint,
    };
  };
  const first = view();
  return {
    first: () => first,
    // The answer may come before the page stands: then the first view already has it.
    open(opened) { page = opened; void own.record().then(answer => { record = answer; }, () => { failed = true; }).then(() => {
      Object.assign(first, view()); if (standing) Object.assign(standing, shelf()); const title = page?.element.querySelector('h1')?.textContent;
      // The page that stands shows the record at once, the ones behind it when the player comes back to them.
      if (page?.element.querySelector('[data-key=past]')) void page.swap(first); else if (standing && title === 'Badges') void page?.swap(standing);
    }); },
  };
}
