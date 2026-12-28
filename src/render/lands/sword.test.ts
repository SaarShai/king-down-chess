import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { pieces } from '../../interface/play/texts';
import { barAsked, swordAsked } from './bar-asked';
import { LOOMING } from './giant';
import { PHONE, PHONE_HAND, SHORT, TALL, WIDE } from './sword-phone';
import { endOf, evenRows, halves, HAND_PLACES, moveOf, waitingMove, PAINTED, PARTS, PLACES, sayOn, THREE, type Box } from './sword';
import { open, widthOf } from '../../interface/play/page/letters';
import * as dots from '../../interface/play/page/dots';

const file = (name: string) => fileURLToPath(new URL(`../../../public/ui/lands/${name}.webp`, import.meta.url));
const meet = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
/** What can be pressed or read at the same time. */
const TOGETHER: Record<string, readonly (keyof typeof PLACES)[]> = {
  'your turn': ['back', 'moves', 'power', 'foe', 'menu'], 'a piece is chosen': ['words', 'power', 'foe', 'menu'], 'a move waits': ['words', 'undo', 'end', 'power', 'foe'],
  'the list': ['list', 'undo', 'power', 'foe', 'menu'], 'the past': ['moves', 'earlier', 'later', 'now', 'power', 'foe'], 'the end': ['to-home', 'to-past', 'to-share', 'to-next'],
};

it('stands only when it is asked for, on top of the bar', () => {
  expect(swordAsked('?bar=c')).toBe(false); expect(swordAsked('?land=on')).toBe(false); expect(swordAsked('?bar=sword')).toBe(true);
  expect(barAsked('?bar=sword')).toBe(true); expect(barAsked('?bar=x')).toBe(false);
});

it('gives a finger 44 pixels on every button, inside the window and clear of the others', () => {
  for (const [places, more] of [[PLACES, []], [HAND_PLACES, ['hand', 'cards']]] as const) {
    const all = places as typeof HAND_PLACES;
    for (const name of ['back', 'moves', 'undo', 'end', 'earlier', 'later', 'now', 'power', 'foe', 'menu', 'to-home', 'to-past', 'to-share', 'to-next', ...more] as const) expect(Math.min(all[name][2], all[name][3]), name).toBeGreaterThanOrEqual(44);
    for (const [state, some] of Object.entries(TOGETHER)) { const names = [...some, ...state === 'the end' ? [] : more.filter(name => !(state === 'the list' && name === 'hand'))]; names.forEach((one, i) => {
      const [x, y, w, h] = all[one]; expect(x, one).toBeGreaterThanOrEqual(0); expect(y, one).toBeGreaterThanOrEqual(0); expect(x + w, one).toBeLessThanOrEqual(718); expect(y + h, one).toBeLessThanOrEqual(937);
      for (const two of names.slice(i + 1)) expect(meet(all[one], all[two]), `${more.length} ${state}: ${one} and ${two}`).toBe(false);
    }); }
  }
});

it('gives a finger 44 pixels on a phone too: 66 dots, inside the drawing and clear of the others', () => {
  for (const [all, more] of [[PHONE, []], [PHONE_HAND, ['hand', 'cards']]] as const) for (const [state, some] of Object.entries(TOGETHER)) {
    if (state === 'the end') continue; // the card of today stands there
    const list = state === 'the list', names = [...some.filter(name => !(list && name === 'power')), ...more.filter(name => !(list && name === 'hand'))]; // the open list lies over your King and your cards
    names.forEach((one, i) => {
      const [x, y, w, h] = all[one]; if (one !== 'words') expect(Math.min(w, h), one).toBeGreaterThanOrEqual(66); expect(x, one).toBeGreaterThanOrEqual(0); expect(x + w, one).toBeLessThanOrEqual(WIDE); expect(y + h, one).toBeLessThanOrEqual(TALL);
      if (!['foe', 'cards'].includes(one)) expect(y, one).toBeGreaterThanOrEqual(820); // the lower edge of the letters
      for (const two of names.slice(i + 1)) expect(meet(all[one], all[two]), `${more.length} ${state}: ${one} and ${two}`).toBe(false);
    });
  }
  const [x, y, w, h] = PHONE_HAND.words; expect(x).toBeGreaterThan(SHORT.x); expect(x + w).toBeLessThan(SHORT.x + SHORT.wide); expect(y + h).toBeLessThan(SHORT.y + SHORT.tall);
});

it('leaves the board and its letters free, also with the open list', () => {
  for (const [name, [, y, , h]] of Object.entries(PLACES)) if (!['foe', 'menu'].includes(name)) expect(y, name).toBeGreaterThanOrEqual(name === 'name' ? 697 : 717); // the lower edge of the letters
    else expect(y + h).toBeLessThanOrEqual(165); // the far edge of the frame
  for (const name of ['back', 'moves', 'words', 'aside', 'foe', 'cards'] as const) expect(HAND_PLACES[name][1] + HAND_PLACES[name][3], name).toBeLessThanOrEqual(165);
  expect(HAND_PLACES.hand[1]).toBeGreaterThanOrEqual(697);
});

it('has every picture, and each lies in the window', async () => {
  for (const [name, [x, y]] of Object.entries(PARTS)) { expect(existsSync(file(`sword/${name}`)), name).toBe(true); const { width, height } = await sharp(file(`sword/${name}`)).metadata(); expect(x + width!, name).toBeLessThanOrEqual(718); expect(y + height!, name).toBeLessThanOrEqual(937); }
  for (const king of ['spirit', 'flame', 'frost', 'stratus', 'mud', 'shadow']) for (const army of ['w', 'b']) for (const pose of ['rest', 'awake', 'check']) { const { width, height } = await sharp(file(`sword/kings/${king}-${army}-${pose}`)).metadata(); expect([width, height]).toEqual([156, 134]); }
  for (const piece of ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king', 'archer', 'paladin', 'guard', 'maester', 'beast', 'ogre']) for (const army of ['w', 'b']) for (const size of ['symbol', 'small']) expect(existsSync(file(`sword/pieces/${size}-${piece}-${army}`)), `${size} ${piece}`).toBe(true);
  for (const king of ['spirit', 'frost', 'stratus', 'mud', 'shadow']) for (const pose of ['rest', 'awake', 'check']) expect(existsSync(file(`sword/rivals/${king}-b-${pose}`)), `rival ${king} ${pose}`).toBe(true);
  for (const king of ['spirit', 'flame', 'frost', 'stratus', 'mud', 'shadow']) for (const kind of ['prize', 'ghost']) expect(existsSync(file(`sword/ends/${kind}-${king}`)), `${kind} ${king}`).toBe(true);
  expect(existsSync(file('sword/ends/lose-spirit'))).toBe(true);
  for (const card of PAINTED) for (const [folder, size] of [['hand', [168, 84]], ['cards', [480, 240]]] as const) { const { width, height } = await sharp(file(`${folder}/${card}`)).metadata(); expect([width, height], `${folder}/${card}`).toEqual(size); }
  for (const king of [...LOOMING]) for (const pose of ['rest', 'awake']) { const { width, height } = await sharp(file(`kings/${king}/loom-${pose}`)).metadata(); expect([width, height], king).toEqual([200, 210]); }
  expect([...LOOMING].sort()).toEqual(['flame', 'frost', 'mud', 'shadow', 'spirit', 'stratus']); // every King looms: the small still bust is for other sizes
});

it('counts the places of the last buttons from the corner of the match, in the built copy too', () => {
  // The build writes "transform: none; translate: none" as translate(0,0), and a moved parent takes the buttons with it.
  const css = readFileSync(fileURLToPath(new URL('./sword.css', import.meta.url)), 'utf8'), end = css.slice(css.indexOf('/* THE END.')); expect(end.length).toBeLessThan(css.length); expect(end).not.toMatch(/\b(transform|translate|scale): none/);
});

it('takes "Send turn" online, not the hidden "Next match" that stands before it', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8'), page = read('../../interface/play/main.ts'), sword = read('./sword.ts');
  expect(page).toContain("onward.classList.add('play-next-game'); onward.hidden = true;"); expect(page).toContain('controls.buttons.insertBefore(onward, controls.finish);');
  expect(sword.match(/\.play-turn-buttons > \.kd-button\[data-kind=main\][^']*/g)).toEqual(['.play-turn-buttons > .kd-button[data-kind=main]:not(.play-next-game)']);
  // While you wait online, Menu has no Home: the sword must show it.
  expect(page).toContain("showHome: !result && !screen.hasAttribute('data-watching')"); expect(sword).toContain("else if (away) { put('undo', one('.play-turn .play-wait-home'), P.undo); put('end', one('.play-turn .play-next-game')");
});

it('says a sentence in even rows: no word alone below a full row, and a number stays with its word', () => {
  const wide = (text: string, high: number) => text.length * high * .52, rows = evenRows('Morph: the pawn on c5 became a Knight.', 16, 276, wide); expect(rows).toHaveLength(2); expect(rows[1].split(' ').length).toBeGreaterThan(1);
  for (const { short } of Object.values(pieces)) for (const row of evenRows(short, 16, 250, wide)) expect(row, short).not.toMatch(/(^| )\d$/);
});
it('sets a move with the symbol of its piece, and a captured piece as a symbol too', () => {
  expect(moveOf('Knight h4 to f3', 'knight', 'w')).toEqual({ army: 'w', piece: 'knight', text: 'h4 to f3' });
  expect(moveOf('Knight captures Pawn', 'knight', 'w')).toEqual({ army: 'w', piece: 'knight', text: 'captures', taken: 'pawn', after: '' });
  expect(moveOf('Rook a1 to a8, checkmate', 'rook', 'w')).toEqual({ army: 'w', piece: 'rook', text: 'a1 to a8', after: 'checkmate' });
  expect(moveOf('Castles', 'king', 'b')).toEqual({ army: 'b', piece: 'king', text: 'Castles' });
  expect(halves('swaps with d5')).toEqual(['swaps', 'with d5']); expect(halves('Castles')).toEqual(['Castles']);
});

it('sets what the match says in the middle of the scroll, and a long rule on a taller paper', () => {
  open(dots); const say = (title: string, body: string, more = {}, clock = false) => sayOn({ title, body, film: false, red: false, ...more }, clock);
  const start = say('Checkmate wins.', 'Tap a piece to see its moves.'); expect(start.rows.map(({ text, tone }) => [text, tone])).toEqual([['Checkmate wins.', 'ink'], ['Tap a piece to see its moves.', 'umber']]); expect(start.shift).toBe(0);
  const long = say('Choose one of your pieces.', 'Hop a Rook, Bishop or Queen over exactly one piece. Uses your move.', { film: true }); expect(long.rows).toHaveLength(3); expect(long.shift).toBe(8);
  for (const clock of [false, true]) for (const said of [say('Choose one of your pieces.', 'Hop a Rook, Bishop or Queen over exactly one piece. Uses your move.', { film: true }, clock), say('', 'Moves 1 square. Only its shots capture, over any piece: 2 straight, 2 diagonally ahead.', { figure: 'archer-w', film: true }, clock)]) {
    for (const { text, size, at } of said.rows) { const half = widthOf(text, size, 'strong') / 2; expect(said.middle - half).toBeGreaterThanOrEqual(240); expect(said.middle + half).toBeLessThanOrEqual(656); expect(size).toBeGreaterThanOrEqual(14); expect(Math.abs(at)).toBeLessThanOrEqual(clock ? 15 : 20); }
    said.rows.slice(1).forEach(({ at }, i) => expect(at - said.rows[i].at).toBeGreaterThanOrEqual(15));
    // The torn edge of the paper takes its last 21 dots: the lowest letters end above it.
    if (clock && said.rows.length > 2) { const { at, size } = said.rows.at(-1)!; expect(719 + THREE - 21).toBeGreaterThanOrEqual(785 + 18 + 8 + at + size * .35); }
  }
});

it('keeps Try again and gives the share space to Full match after a short battle loss', () => {
  const button = (ariaLabel: string) => ({ ariaLabel, querySelector: () => null });
  const controls = new Map([
    ['.result-next .kd-button[data-kind=main]', button('Try again')], ['.play-result-home', button('Home')],
    ['.play-result-review', button('Look back')], ['.crown-print', button('Share')], ['.play-result-full', button('Full match')],
  ]);
  const card = { dataset: { outcome: 'loss' }, querySelector: (name: string) => controls.get(name) };
  const game = { dataset: { reading: 'result' }, querySelector: () => card } as unknown as HTMLElement;
  const end = () => endOf(game, '', '')!;
  expect(end().next).toBe('Try again');
  expect(end().links.map(link => link.text)).toEqual(['Home', 'Look back', 'Full match']);
  controls.delete('.play-result-full');
  expect(end().links.map(link => link.text)).toEqual(['Home', 'Look back', 'Share']);
});

it('a late Land close only releases its own sword and king including pending warmup', () => {
  const close = readFileSync(new URL('./Land.ts', import.meta.url), 'utf8').split('  close(): void {').at(-1)!;
  expect(close).toContain('owner === this');
  expect(close).toContain('setSword(game)');
  expect(close).toContain('seatGiant(game, undefined');
  const source = readFileSync(new URL('./sword.ts', import.meta.url), 'utf8');
  expect(source).toContain('!sword.belongsTo(game)) return');
  expect(source).toContain('clearTimeout(this.warm)');
});

it('shows the step waiting for End turn after a pair of completed moves', () => {
  expect(waitingMove('Pawn b2 to b4.', 'w', true)).toEqual({ army: 'w', piece: 'pawn', text: 'b2 to b4' });
  expect(waitingMove('Rook captures Pawn', 'b', true)).toMatchObject({ army: 'b', piece: 'rook', text: 'captures', taken: 'pawn' });
  expect(waitingMove('Rook a2 to a8, check', 'w', true)).toEqual({ army: 'w', piece: 'rook', text: 'a2 to a8', after: 'check' });
  expect(waitingMove('Knight captures Pawn, checkmate.', 'b', true)).toMatchObject({ piece: 'knight', taken: 'pawn', after: 'checkmate' });
  expect(waitingMove('Pawn b2 to b4, in danger', 'w', true)).toBeUndefined();
  expect(waitingMove('Your move is ready.', 'b', true)).toBeUndefined();
  expect(waitingMove('Power, Pawn b2 to b4', 'w', true)).toBeUndefined();
  expect(waitingMove('', 'w', false)).toBeUndefined();
  expect(waitingMove('Pawn b2 to b4', 'w', false)).toEqual(waitingMove('Pawn b2 to b4', 'w', true));
});
