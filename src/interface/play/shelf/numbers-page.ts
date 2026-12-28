import { dailyNumber } from '../../../puzzles/daily-calendar';
import { dailyHistory } from '../../../puzzles/daily-history';
import { phoneHall } from '../hall/asked';
import type { Key, Line, Page, View } from '../page/frame';
import { widthOf, write } from '../page/letters';
import { kingLabel, pieces } from '../texts';
import { FLAGS, COINS, CROWNS, DONE, FIGURES, PHONE_COINS, PHONE_CROWNS, PHONE_DONE, PHONE_FIGURES, type Part } from './court-parts';
import { keptMatches } from './matches';
import { cross, GOLD, NIGHT, rules } from './parts';
import { courtScores } from './scores';


/** The places in the picture of 718 x 937 dots, and in the one of the phone, 585 x 1266.
 * flags: the middle of each flag, the line of its name and the line of its number. moves: the words below the figures, in the middle, on the left, on the right; `knight`: his spear moves them aside. */
const WINDOW = {
  folder: '/ui/lands/shelf/', wide: 718, head: 46, flags: [[94, 199, 229], [200, 191, 218], [306, 182, 207], [412, 182, 207], [518, 191, 218], [624, 199, 229]], moves: [[361, 660], [150, 641], [564, 641]], knight: 18, daily: 811, play: 889, close: [650, 6, 60, 60], cross: [680, 36], done: [150, 856, 418, 66],
  crowns: CROWNS, coins: COINS, figures: FIGURES, sign: DONE,
} as const;
const PHONE = {
  folder: '/ui/lands/shelf/phone/', wide: 585, head: 112, flags: [[67, 312, 345], [157, 298, 331], [247, 284, 317], [337, 284, 317], [423, 298, 331], [513, 312, 345]], moves: [[318, 881], [105, 841], [485, 841]], knight: 0, daily: 1070, play: 1162, close: [507, 77, 72, 70], cross: [543, 112], done: [83, 1126, 418, 72],
  crowns: PHONE_CROWNS, coins: PHONE_COINS, figures: PHONE_FIGURES, sign: PHONE_DONE,
} as const;
const SNOW = ['#f4f7ff', '#ccdaf0'] as const, BONE = ['#fff6dc', '#f1d6ae'] as const, QUIET = ['#d2dff3', '#afc3df'] as const, MUTED = ['#b5c1df', '#8d9fc2'] as const, SUN = ['#ffeda4', '#ffd052'] as const, EDGE = '#090a19' as const;
type Piece = keyof typeof FIGURES;
export interface Numbers { matches: number; wins: number; /** Wins against each King, in the order of the flags. */ kings: readonly number[]; /** Only eligible wins grow the crown over a flag. */ crowns?: readonly number[]; moved: readonly { piece: Piece; moves: number }[]; daily: number }

export function ownNumbers(): Numbers {
  const scores = courtScores(), crowns = scores.map(score => score.crowns), history = dailyHistory(); let daily = 0;
  for (let n = dailyNumber(new Date()); n > 0; n--) { const state = history.read(n); daily += history.solved(n, state) ? 3 : state?.results.filter(Boolean).length ?? 0; }
  const moved = Object.entries(keptMatches().moves).map(([type, moves = 0]) => ({ piece: pieces[Number(type)]?.name.toLowerCase() as Piece, moves })).filter(({ piece, moves }) => moves && Object.hasOwn(FIGURES, piece)).sort((a, b) => b.moves - a.moves).slice(0, 3);
  return { matches: scores.reduce((sum, { you, king, draws }) => sum + you + king + draws, 0), wins: scores.reduce((sum, { you }) => sum + you, 0), kings: scores.map(({ you }) => you), crowns, moved, daily };
}
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

export function numbersPage(own: { numbers(): Numbers; play(): void }): { first(): View; open(page: Page): void } {
  let page: Page | undefined; const phone = phoneHall(), set = phone ? PHONE : WINDOW, middle = Math.floor(set.wide / 2), high = phone ? 68 : 60, CROWN = `${set.folder}crowns.webp`, COIN = `${set.folder}coins.webp`, figure = (piece: Piece) => `${set.folder}court-${piece}.webp`;
  const view = (): View => {
    const { matches, wins, kings, crowns, moved, daily } = own.numbers(), none = !matches, cast = moved.length && !none ? moved : [{ piece: 'pawn' as Piece, moves: 0 }];
    const lay = (pen: CanvasRenderingContext2D, sheet: HTMLImageElement, [x, y, w, h, left, top]: Part, down = 0) => pen.drawImage(sheet, x, y, w, h, left, top + down, w, h);
    const won = wins ? many(wins, 'win', 'wins') : '', all = many(matches, 'match', 'matches'), said = none ? 'No matches yet' : won ? `${won} in ${all}` : all;
    const words: Line[] = [
      { text: said, as: 'h1', word: { size: 16, x: -300, y: -300 } },
      { text: 'Bot matches on this device', word: { size: phone ? 24 : 18, x: middle, y: phone ? 74 : 16, tone: SNOW, edge: EDGE } },
      ...FLAGS.map((king, i): Line => ({ text: `${kingLabel(king, 0)}: ${many(kings[i], 'win', 'wins')}${crowns?.[i] ? ', crown won' : ''}`, word: { size: 16, x: -300, y: -300 } })),
      ...none ? [] : cast.filter(({ moves }) => moves).map(({ piece, moves }): Line => ({ text: `${piece[0].toUpperCase()}${piece.slice(1)}: ${many(moves, 'move', 'moves')}`, word: { size: 16, x: -300, y: -300 } })),
      ...daily ? [{ text: `${daily} Daily ${daily === 1 ? 'puzzle' : 'puzzles'} solved`, word: { size: 24, x: middle, y: set.daily, tone: SNOW, edge: EDGE } }] : [],
    ];
    return {
      phone, scene: `${set.folder}court.webp`, pictures: [CROWN, COIN, ...cast.map(({ piece }) => figure(piece))], words,
      keys: [
        ...none ? [{ id: 'play', at: [middle - 159, set.play - (high >> 1), 318, high], text: 'Play', word: { size: 36, x: middle, y: set.play, tone: GOLD, edge: NIGHT }, press: own.play }, { id: 'close', at: set.close, text: 'Close', press: () => page?.back() }] satisfies Key[]
          : [{ id: 'done', at: set.done, text: 'Done', press: () => page?.back() } satisfies Key],
      ],
      paint(pen, pressed, picture) {
        if (won) { const first = widthOf(won, 32), rest = `in ${all}`, from = Math.floor((set.wide - first - 10 - widthOf(rest, 32)) / 2); write(pen, won, { size: 32, x: from, y: set.head, anchor: 0, tone: SUN, edge: EDGE }); write(pen, rest, { size: 32, x: from + first + 10, y: set.head, anchor: 0, tone: SNOW, edge: EDGE }); }
        else write(pen, said, { size: 32, x: middle, y: set.head, tone: SNOW, edge: EDGE });
        FLAGS.forEach((king, i) => {
          const [x, name, number] = set.flags[i], n = kings[i], earned = crowns?.[i] ?? 0; if (earned) lay(pen, picture(CROWN), set.crowns[5 * i + Math.min(5, earned) - 1]);
          write(pen, kingLabel(king, 0).split(' ')[0], { size: 20, x, y: name, tone: n ? SNOW : QUIET, edge: EDGE }); write(pen, String(n), { size: 28, x, y: number, tone: n ? SUN : MUTED, edge: EDGE });
        });
        // The one in the middle stands nearest to us.
        for (const i of [1, 2, 0]) if (cast[i]) lay(pen, picture(figure(cast[i].piece)), set.figures[cast[i].piece][i]);
        cast.forEach(({ piece, moves }, i) => { if (moves && !none) write(pen, many(moves, 'move', 'moves'), { size: 24, x: set.moves[i][0] + (piece === 'knight' && !i ? set.knight : 0), y: set.moves[i][1], tone: BONE, edge: EDGE }); });
        if (daily) lay(pen, picture(COIN), set.coins[Math.min(9, daily) - 1]);
        if (none) { rules(pen, 'Play', middle, set.play, 36); cross(pen, set.cross[0], set.cross[1] + (pressed === 'close' ? 2 : 0)); } else lay(pen, picture(COIN), set.sign, pressed === 'done' ? 2 : 0);
      },
    };
  };
  return { first: view, open(opened) { page = opened; } };
}
