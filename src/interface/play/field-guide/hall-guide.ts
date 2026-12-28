import { CARD_PICTURES } from '../../../render/lands/card-pictures';
import guide from 'virtual:field-guide';
import { FAIR_BAND_CARDS } from '../../../content/cards';
import { kingDisplayName } from '../../../king-label';
import type { PowerName, Rules } from '../../../rules/engine';
import { usesAllowed } from '../../../powers-ui';
import { briefRule } from '../../lesson-words';
import { matchLines } from '../../clips/lesson';
import { phoneHall } from '../hall/asked';
import type { Painted } from '../hall/painted';
import { wordsView } from '../hall/text-page';
import type { Key, Line, Page, View } from '../page/frame';
import { fit, sizeOf, textScale, widthOf, wrap } from '../page/letters';
import { text } from '../texts';
import { diagramOf, type Diagram, type Position } from './diagram';
import { chevron, diamond, drawBoard, fill, oval, shape, type Moment, type Place } from './draw';
import { guidePromotion } from '../../../promotion-text';
import { guideRow, type Choice, type LastPlace } from './guide-row';
import type { RowKind } from './row-motion';
import { guideTabs, tabX } from './guide-tabs';
import { stillDemo } from './playback';
import { ALL_RULES, LAST_ROW } from './spot';

/** THE GUIDE IN THE HALL: the scroll between two bars of iron, as Saar approved it on 26 December (guide-all): the first page, and one page for a piece, a king's power, a card and a rule.
 * Every page is made from the data of the Guide. Its first example is the board, and "Watch demo" plays the same board. All places are dots of the 718 x 937 picture, and on a phone (`onPhone`) of its own scroll of 585 x 1266. */
type Entry = typeof guide.entries[number];
export interface Spot { section?: string; entry?: string }
export interface Doors {
  /** The player's own place at the end of each row, and the form that it opens. The Guide over a match has none. */
  ideas?: { place(kind: RowKind, phone: boolean, selected: boolean, open: () => void): LastPlace; form(kind: RowKind, phone: boolean): HTMLElement };
  rules?: Rules; go(section?: string, entry?: string): void; /** The word of the way back, when it does not lead Home. */ back?: string; /** All cards of a custom game, not only those of the normal deal. */ custom?(): boolean }
const FOLDER = '/ui/lands/guide/', SHEET = `${FOLDER}pieces.webp`, DOME = `${FOLDER}wall.webp`, FANNED = `${FOLDER}last-row.webp`, PHONE = `${FOLDER}phone/`;
const INK = '#2b1825', WINE = '#803624', BRASS = '#996222', SNOW = '#f5f8ff', MIST = '#c3d1e8', SUN = '#ffea9b', NIGHT = '#0b0b19';
const TABS = [['Pieces', 'New pieces'], ['Kings', 'The six Kings'], ['Cards', 'Live cards'], ['Rules', 'The match']] as const;
const DOORS = [['Pieces', 225, 439, [92, 188, 262, 280]], ['Kings', 493, 439, [366, 188, 262, 280]], ['Cards', 225, 755, [92, 516, 262, 280]], ['Rules', 493, 755, [366, 516, 262, 280]]] as const;
const by = (section: string) => guide.entries.filter(entry => entry.section === section), keyOf = (entry: Entry) => entry.id.split('/')[1];
const KIND: Readonly<Record<string, string>> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king', A: 'archer', S: 'beast', G: 'guard', M: 'maester', O: 'ogre', L: 'paladin' };
const OLD = ['K', 'Q', 'R', 'B', 'N', 'P'];
// A king appears once, even when the selected page is his second power.
export function railOf(section: string, at: Entry, custom = false): Entry[] {
  if (section === 'New pieces') {
    const all = by('piece'), fresh = all.filter(entry => !OLD.includes(keyOf(entry))).sort((a, b) => a.name.localeCompare(b.name));
    return [...fresh, ...OLD.flatMap(key => all.filter(entry => keyOf(entry) === key))];
  }
  if (section === 'The six Kings') {
    const all = by('power');
    return [...new Set(all.map(entry => entry.king))].map(king => all.find(entry => entry.king === king)!);
  }
  return by('card').filter(entry => custom || entry === at || FAIR_BAND_CARDS.some(card => card === keyOf(entry)));
}
// Short exceptions stay with their rules even on the narrow scroll.
export const lineOf = (entry: Entry & { deathTouchReach?: boolean }): string => briefRule(entry.deathTouchReach ? `${entry.id}/earlier` : entry.id) ?? entry.headline;
export function lay(line: string, size = 20, room = 480): { size: number; lines: string[] } {
  const made = fit(line, size, room, 2, 'bold', 16); if (made.lines.length < 2) return made;
  let lines = made.lines; for (let less = room - 8; less > room / 2; less -= 8) { const next = wrap(line, made.size, less); if (next.length > lines.length) break; lines = next; } return { size: made.size, lines };
}
/** "Choose one." and how often the power works. */
export function often(entry: Entry, rules?: Rules): string {
  const uses = rules ? usesAllowed(keyOf(entry) as PowerName, rules) : entry.cost?.uses;
  return `Choose one. ${!uses ? 'Always on.' : uses === 1 ? 'Once per match.' : `${uses} uses.`}`;
}
const kingOf = (entry: Entry) => `${kingDisplayName(entry.king!)} King`, artOf = (entry: Entry) => entry.section === 'piece' ? KIND[keyOf(entry)] : entry.section === 'power' ? `king-${entry.king!.toLowerCase()}` : `card-${keyOf(entry).toLowerCase()}`;
/** The large picture of a phone: a figure with its shadow, 236 x 304 dots and its feet at (118, 293), or the middle of the card's picture. The cards that lie large in the player's hand have theirs already. */
const guideArt = (entry: Entry, folder: string) => {
  const card = keyOf(entry).toLowerCase();
  return entry.section === 'card' && CARD_PICTURES.some(id => id === card) ? `/ui/lands/cards/${card}.webp` : `${folder}${artOf(entry)}.webp`;
};
export const phoneArt = (entry: Entry) => guideArt(entry, PHONE);
export const thumbnail = (entry: Entry) => keyOf(entry) === 'GiftRing' ? '/ui/lands/hand/his/giftring.webp' : `${FOLDER}row/${keyOf(entry).toLowerCase()}.webp`;
/** The words of a phone stand in a narrow column. Of all ways to break them this takes the calmest: full lines, and an end where a sentence ends. */
export function column(line: string, room: number, sizes: readonly (readonly [size: number, most: number])[]): { size: number; lines: string[] } {
  const words = line.split(' '); for (let i = words.length - 2; i >= 0; i--) if (/^\d+$/.test(words[i])) words.splice(i, 2, `${words[i]} ${words[i + 1]}`);
  for (const [size, most] of sizes) {
    const best = (from: number, left: number): { cost: number; lines: string[] } | undefined => {
      if (from === words.length) return { cost: 0, lines: [] }; let found: { cost: number; lines: string[] } | undefined;
      for (let to = from + 1; left && to <= words.length; to++) {
        const own = words.slice(from, to).join(' '), free = 1 - widthOf(own, size) / room; if (free < 0) break;
        const rest = best(to, left - 1), cost = rest && rest.cost + free * free + .05 - (/[.:]$/.test(own) ? .12 : /,$/.test(own) ? .04 : 0); if (rest && (!found || cost! < found.cost)) found = { cost: cost!, lines: [own, ...rest.lines] };
      } return found;
    };
    const made = best(0, most); if (made) return { size, lines: made.lines };
  } return fit(line, 18, room, 7, 'bold', 14);
}
const boardOf = (what: Entry | 'check' | 'last', phone = false): { board: Diagram; place: Place } => {
  const kind = typeof what === 'string' ? 'rule' : what.section, [wide, tall] = kind === 'piece' ? [4, 4] : kind === 'power' ? [5, 3] : [5, 4], board = diagramOf(what, wide, tall), cols = board.last.charCodeAt(0) - board.first.charCodeAt(0) + 1, rows = Number(board.last[1]) - Number(board.first[1]) + 1;
  if (phone) { const [y, broad, high] = kind === 'rule' ? [696, 420, 344] : kind === 'piece' ? [867, 416, 392] : kind === 'power' ? [790, 420, 228] : [906, 420, 304]; return { board, place: { x: 292, y, w: Math.min(104, Math.floor(broad / cols)), h: Math.min(98, Math.floor(high / rows)), phone } }; }
  if (kind === 'rule') return { board, place: what === 'last' ? { x: 359, y: 472, w: 96, h: 76 } : { x: 359, y: 486, w: 98, h: 94 } };
  if (kind === 'piece') return { board, place: { x: 482, y: 486, w: Math.floor(280 / cols), h: Math.floor(304 / rows) } };
  return { board, place: kind === 'power' ? { x: 481, y: 552, w: Math.floor(300 / cols), h: Math.min(70, Math.floor(232 / rows)) } : { x: 359, y: 617, w: Math.floor(400 / cols), h: Math.floor(256 / rows) } };
};

/** Only the still position and the Pawn at the far edge show the possible promotions. */
function drawLast(pen: CanvasRenderingContext2D, sheet: HTMLImageElement, fanned: HTMLImageElement, board: Diagram, place: Place, moment?: Moment) {
  const reveal = !moment || !moment.step && moment.people.get('e8') === 'pawn', from = reveal ? 0 : 346;
  pen.drawImage(fanned, 0, from, 550, 440 - from, 84, 250 + from, 550, 440 - from);
  if (!reveal) drawBoard(pen, sheet, board, place, moment);
}

export function hallGuide(first: Spot, doors: Doors): Painted<Spot> {
  /** The window opens on four doors. On a phone the four tabs are the doors, and the pieces come first. */
  const phone = phoneHall(), from = (next: Spot): Spot => phone && !next.section ? { section: 'New pieces' } : next;
  const promotion = guidePromotion(doors.rules?.promotionSet).line;
  let spot = from(first), page: Page | undefined, playing = '', moment: Moment | undefined, clock = 0, along = false;
  const entryOf = ({ section, entry }: Spot): Entry | undefined => { const kind = section === 'New pieces' ? 'piece' : section === 'The six Kings' ? 'power' : section === 'Live cards' ? 'card' : ''; return kind ? guide.entries.find(one => one.id === entry && one.section === kind) ?? railOf(section!, by(kind)[0], doors.custom?.())[0] : undefined; };
  /** Plays the example of the page: each piece goes its way, and at the end the board stands again as it was. */
  const stop = () => { cancelAnimationFrame(clock); clearTimeout(clock); playing = ''; moment = undefined; };
  const watch = (board: Diagram, id: string) => {
    if (playing) { stop(); void page?.swap(view()); return; }
    playing = id; void page?.swap(view()); let people: Position = board.people, at = 0;
    const next = () => {
      if (playing !== id || !page?.element.isConnected) return; const step = board.steps[at];
      if (!step) { moment = { people, part: 1 }; page.draw(); clock = window.setTimeout(() => { if (playing !== id) return; stop(); void page?.swap(view()); }, 1400); return; }
      const began = performance.now(), long = stillDemo() || !step.ways.length ? 0 : 520 * Math.max(...step.ways.map(way => way.length - 1)); let shown = -1;
      const tick = () => {
        if (playing !== id || !page?.element.isConnected) return; const now = performance.now() - began;
        // Sixteen pictures a second, as the figures of the board.
        if (now < long) { const n = Math.floor(now / 60); if (n !== shown) { shown = n; moment = { people, step, part: Math.min(1, n * 60 / long) }; page.draw(); } clock = requestAnimationFrame(tick); return; }
        people = step.after; at++; moment = { people, part: 1 }; page.draw(); clock = window.setTimeout(next, 700);
      }; tick();
    };
    moment = { people, part: 0 }; page?.draw(); clock = window.setTimeout(next, 600);
  };
  let writing = false;
  const choose = (section: string, entry?: string) => {
    stop();
    // The form stands over a page of the book: that page comes back without a new address.
    if (writing && section === spot.section && entry === spot.entry) { writing = false; void page?.swap(view()); return; }
    doors.go(section, entry);
  };
  let row: ReturnType<typeof guideRow> | undefined;
  const view = (): View => {
    const { section } = spot;
    const label = phone ? Math.min(32, sizeOf(26 * textScale())) : 20;
    if (spot.entry === ALL_RULES) {
      row = undefined;
      return wordsView({ title: 'All rules', blocks: matchLines(promotion).map(text => ({ kind: 'li' as const, runs: [{ text }] })) }, () => choose(spot.section!));
    }
    if (!section) { row = undefined; return desktop(); }
    const index = TABS.findIndex(tab => tab[1] === section), name = TABS[index][0];
    const entry = entryOf(spot), power = entry?.section === 'power';
    const kind: RowKind = !entry ? 'rule' : power ? 'king' : entry.section === 'card' ? 'card' : 'piece';
    const last = doors.ideas?.place(kind, phone, writing, () => { if (writing) return; stop(); writing = true; void page?.swap(view()); });
    const rules = [['Check', undefined], ['Last row', LAST_ROW], ['All rules', ALL_RULES]] as const;
    const choices: Choice[] = entry ? railOf(section, entry, doors.custom?.()).map(one => {
      const current = !writing && (one === entry || power && one.king === entry.king);
      const art = artOf(one);
      return {
        id: power ? `king/${one.king}` : one.id, text: power ? kingOf(one) : one.name, current,
        figure: kind === 'card' ? undefined : art === 'king' ? 'king-spirit' : art,
        art: kind === 'card' ? thumbnail(one) : phone ? phoneArt(one) : `${FOLDER}${art}.webp`,
        press: () => { if (!current) choose(section, one.id); },
      };
    }) : rules.map(([text, to]) => ({
      id: text, text, current: !writing && spot.entry === to,
      press: () => { if (writing || spot.entry !== to) choose(section, to); },
    }));
    const rail = row = guideRow(phone, name, kind, choices, row, last);
    const tabs = TABS.map(([id, to], i): Key => {
      const x = tabX(phone, i);
      return {
        id, text: id, at: phone ? [x - 68, 135, 136, 81] : [x - 70, 48, 140, 65],
        word: { size: label, x, y: phone ? 183 : 87, tone: i === index ? '#162540' : '#b6c6df', edge: i === index ? false : NIGHT },
        marks: i === index ? { 'aria-current': 'page' } : {}, press: () => { if (writing || to !== section) choose(to); },
      };
    });
    const arrows = (writing ? [] : [-1, 1] as const).flatMap(direction => {
      const item = rail.adjacent(direction);
      if (!item) return [];
      const back = direction < 0, id = back ? 'past' : 'next';
      const x = phone ? back ? 99 : 485 : back ? 168 : 550, y = phone ? 1124 : 791;
      const key: Key = { id, at: [x - 41, y - 41, 82, 82], text: item.text, name: `${back ? 'Previous' : 'Next'}: ${item.text}`, press: item.press };
      return [{ key, x, y, direction }];
    });
    const paper = phone ? onPhone(label) : desktop();
    const body: View = writing ? { phone, scene: paper.scene, pictures: [SHEET], words: [paper.words![0]], keys: [paper.keys[0]], parts: [doors.ideas!.form(kind, phone)] } : paper;
    const [home, ...controls] = body.keys;
    return {
      ...body, lay: rail.lay, keys: [home, ...tabs, ...rail.keys, ...controls, ...arrows.map(a => a.key)],
      paint(pen, pressed, picture) {
        if (!phone) chevron(pen, 45, 42, -1, 6, MIST);
        guideTabs(pen, phone, index);
        rail.paint(pen, pressed, picture, picture(SHEET));
        body.paint?.(pen, pressed, picture);
        for (const { key, x, y, direction } of arrows) chevron(pen, x, y + (pressed === key.id ? 2 : 0), direction, 10, BRASS, '#e0c39b', 4);
      },
    };
  };
  const desktop = (): View => {
    const { section } = spot, home: Key = { id: 'home', at: [22, 5, 124, 65], text: doors.back ?? text.homeLabel, word: { size: 20, x: 89, y: 42, tone: SNOW, edge: NIGHT }, press: () => page?.back() }, title: Line = { text: text.guide, as: 'h1', word: { size: 32, x: 359, y: 42, tone: SNOW, edge: NIGHT } };
    if (!section) return {
      scene: `${FOLDER}first.webp`, words: [title], keys: [home, ...DOORS.map(([name, x, y, at], i): Key => ({ id: name, at, text: name, word: { size: 28, x, y, tone: INK, edge: false }, press: () => choose(TABS[i][1]) }))],
      paint(pen) { chevron(pen, 45, 42, -1, 6, MIST); for (const [name, x, y] of DOORS) chevron(pen, x + Math.floor(widthOf(name, 28) / 2) + 17, y, 1, 6, BRASS, '#e0c39b'); },
    };
    const demo = (board: Diagram, id: string): Key[] => board.steps.length ? [{ id: 'watch', at: [230, 758, 258, 64], text: playing ? 'Stop demo' : 'Watch demo', word: { size: 20, x: 372, y: 791, tone: ['#ffefbe', '#ffc348'], edge: NIGHT }, press: () => watch(board, id) }] : [];
    const plate = (pen: CanvasRenderingContext2D, pressed: string) => {
      const y = 791 + (pressed === 'watch' ? 2 : 0); for (const [n, by, tone] of [[26, 2, '#97836b'], [25, 0, '#231727'], [23, 0, '#bf8b38'], [21, 0, '#19233b']] as const) fill(pen, tone, 249 - (n >> 1), y - n + by, 221 + 2 * (n >> 1), 2 * n + 1);
      fill(pen, SUN, 239, y - 21, 241, 1); fill(pen, '#83551c', 239, y + 21, 241, 1); if (playing) { fill(pen, '#0c0c1b', 263, y - 6, 12, 12); fill(pen, '#f9c259', 264, y - 5, 10, 10); } else shape(pen, '#f9c259', '#0c0c1b', [[263, y - 7], [263, y + 7], [275, y]]);
    };
    const chosen = (pen: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, low: number, tone: string) => { const half = Math.floor(widthOf(name, size) / 2); fill(pen, tone, x - half, low, 2 * half + 1, 2); diamond(pen, tone, x - half - (size > 24 ? 15 : 11), y); };
    if (section === 'The match') {
      const last = spot.entry === LAST_ROW, { board, place } = boardOf(last ? 'last' : 'check'), own = last ? column(promotion, 500, [[20, 2], [18, 3], [16, 3]]) : { size: 20, lines: ['Your king is attacked.', 'Your first action must stop the check.'] };
      return {
        scene: `${FOLDER}page.webp`, pictures: last ? [SHEET, FANNED] : [SHEET],
        words: [title, ...own.lines.map((line, i): Line => ({ text: line, word: { size: own.size, x: 359, y: own.lines.length > 2 ? 701 + 21 * i : 706 + 27 * i, tone: INK, edge: false } }))],
        keys: [home, ...demo(board, last ? LAST_ROW : 'check')],
        paint(pen, pressed, picture) {
          if (last) drawLast(pen, picture(SHEET), picture(FANNED), board, place, moment);
          else drawBoard(pen, picture(SHEET), board, place, moment);
          plate(pen, pressed);
        },
      };
    }
    const entry = entryOf(spot)!, card = entry.section === 'card', power = entry.section === 'power', art = guideArt(entry, FOLDER), { board, place } = boardOf(entry);
    const line = lineOf(entry), { size, lines } = card ? column(line, 484, [[20, 1], [20, 2], [18, 2]]) : lay(line);
    const powers = power ? by('power').filter(one => one.king === entry.king) : [], half = (i: number) => Math.floor(widthOf(powers[i].name, 24) / 2), powerX = (i: number) => i ? 552 : Math.min(402, 552 - half(1) - half(0) - 32);
    return {
      scene: `${FOLDER}page.webp`, pictures: [SHEET, art, ...board.wall.length ? [DOME] : []],
      words: [
        title, { text: power ? kingOf(entry) : entry.name, as: 'h2', word: { size: 32, x: 359, y: card ? 271 : 289, tone: INK, edge: false } }, ...power ? [{ text: often(entry, doors.rules), word: { size: 18, x: 481, y: 405, tone: INK, edge: false } } satisfies Line] : [],
        { text: lines.join('\n'), word: { size, x: 359, y: card ? lines.length > 1 ? 446 : 466 : lines.length > 1 ? power ? 704 : 697 : 711, step: card ? 22 : power ? 28 : 29, tone: INK, edge: false } },
      ],
      keys: [
        home,
        ...powers.map((one, i): Key => ({ id: one.id, at: [i ? 480 : 318, 328, i ? 142 : 158, 52], text: one.name, word: { size: 24, x: powerX(i), y: 354, tone: one === entry ? WINE : '#625356', edge: false }, marks: { 'aria-pressed': String(one === entry) }, press: () => { if (one !== entry) choose(section, one.id); } })),
        ...demo(board, entry.id),
      ],
      paint(pen, pressed, picture) {
        const sheet = picture(SHEET), large = picture(art);
        if (card) { const high = lines.length > 1 ? 125 : 149; pen.drawImage(large, 0, 0, 480, high, 119, 297, 480, high); }
        else { const x = power ? 206 : 210, foot = power ? 660 : 652, r = power ? 78 : 82; (['#d4c7af', '#b4a289', '#86725f'] as const).forEach((tone, i) => { const own = r - i * Math.floor(r / 5); oval(pen, tone, x, foot, own, 7 - 2 * i); }); pen.drawImage(large, x - Math.floor(large.naturalWidth / 2), foot - large.naturalHeight); }
        if (power) chosen(pen, entry.name, powerX(powers.indexOf(entry)), 354, 24, 373, BRASS);
        drawBoard(pen, sheet, board, place, moment, entry.id === 'piece/L', board.wall.length ? picture(DOME) : undefined); if (board.steps.length) plate(pen, pressed);
      },
    };
  };
  /** The phone uses the same tabs and its own narrow parchment. */
  const onPhone = (label: number): View => {
    const section = spot.section!;
    const head: Line = { text: text.guide, as: 'h1', word: { size: 36, x: 292, y: 111, tone: 'cream' } }, home: Key = { id: 'home', at: [9, 58, 138, 81], text: doors.back ?? text.homeLabel, word: { size: label, x: 43, y: 112, anchor: 0, room: label > 26 ? 104 : undefined, tone: 'cream' }, press: () => page?.back() };
    const demo = (board: Diagram, id: string): Key[] => board.steps.length ? [{ id: 'watch', at: [142, 1083, 300, 82], text: playing ? 'Stop demo' : 'Watch demo', word: { size: Math.min(label, 30), x: label > 26 ? 312 : 307, y: 1124, tone: 'sun' }, press: () => watch(board, id) }] : [];
    const under = (pen: CanvasRenderingContext2D, name: string, size: number, x: number, y: number, tone = '#ffc452', thick = 3) => { const half = widthOf(name, size) >> 1; fill(pen, tone, x - half, y - 1, 2 * half, thick); return x - half; };
    const plate = (pen: CanvasRenderingContext2D, pressed: string) => {
      const y = 1124 + (pressed === 'watch' ? 2 : 0); for (const [wide, high, by, tone] of [[141, 33, 3, '#96826b'], [140, 32, 0, '#231727'], [138, 30, 0, '#bf8b38'], [136, 28, 0, '#19233b']] as const) fill(pen, tone, 292 - wide, y - high + by, 2 * wide + 1, 2 * high + 1);
      fill(pen, '#ffeb9d', 156, y - 28, 273, 1); fill(pen, '#83551c', 156, y + 28, 273, 1); if (playing) { fill(pen, '#0c0c1b', 190, y - 9, 18, 18); fill(pen, '#f9c259', 191, y - 8, 16, 16); } else shape(pen, '#f9c259', '#0c0c1b', [[191, y - 10], [191, y + 10], [208, y]]);
    };
    const written = (body: string, x: number, y: number, step: number, size = 24): Line => ({ text: body, word: { size, x, y, step, tone: INK, edge: false } }), shut = { phone: true, scene: `${PHONE}page.webp` };
    if (section === 'The match') {
      const last = spot.entry === LAST_ROW, { board, place } = boardOf(last ? 'last' : 'check', !last);
      const text = column(promotion, 424, [[24, 3], [22, 4], [20, 4]]);
      const words = last ? [written(text.lines.join('\n'), 292, 918, 33, text.size)] :
        [written('Your king is attacked.', 292, 451, 34, 32), written('Stop the check on your first action.\nThe Bishop can capture the Rook.', 292, 940, 37)];
      return {
        ...shut, pictures: last ? [SHEET, FANNED] : [SHEET], words: [head, ...words],
        keys: [home, ...demo(board, last ? LAST_ROW : 'check')],
        paint(pen, pressed, picture) {
          if (last) {
            pen.save(); pen.translate(292, 696); pen.scale(420 / 550, 420 / 550); pen.translate(-359, -472);
            drawLast(pen, picture(SHEET), picture(FANNED), board, place, moment);
            pen.restore();
          } else drawBoard(pen, picture(SHEET), board, place, moment);
          if (board.steps.length) plate(pen, pressed);
        },
      };
    }
    const entry = entryOf(spot)!, card = entry.section === 'card', power = entry.section === 'power', art = phoneArt(entry), { board, place } = boardOf(entry, true);
    const powers = power ? by('power').filter(one => one.king === entry.king) : [];
    // The portrait ends at 298 and the board begins at 671. Use the full column beside the portrait.
    const large = !card && !power && label > 26;
    const { size, lines } = large
      ? column(lineOf(entry), 212, [30, 28, 26, 24].filter(n => n < label).map(n => [n, 7]))
      : column(lineOf(entry), power || card ? 424 : 206, card ? [[24, 2], [22, 2], [20, 3]] : power ? [[24, 3], [22, 3], [20, 4]] : [[24, 5], [22, 6], [20, 6], [18, 7]]);
    const many = lines.length, x = card ? 292 : power ? 370 : large ? 406 : 397;
    // Two long names of powers do not fit the places of Freeze and Ice Wall: they get smaller letters or stand closer.
    const letters = [24, 22, 20].find(n => powers.reduce((sum, one) => sum + widthOf(one.name, n), 38) <= 266) ?? 18, wide = powers.map(one => widthOf(one.name, letters)), long = wide.some(n => n > 104), start = 389 - (wide.reduce((sum, n) => sum + n, 38) >> 1), powerX = (i: number) => long ? i ? start + wide[0] + 38 + (wide[1] >> 1) : start + (wide[0] >> 1) : 304 + 134 * i, gap = long ? start + wide[0] + 14 : 371;
    return {
      ...shut, pictures: [SHEET, art, ...board.wall.length ? [DOME] : []],
      words: [
        head, { text: power ? kingOf(entry) : entry.name, as: 'h2', word: { size: large ? 36 : 34, x, y: card ? 414 : large ? 397 : 420, tone: INK, edge: false } }, ...power ? [written(often(entry, doors.rules).replace('. ', '.\n'), x, 563, 31)] : [],
        card ? written(lines.join('\n'), 292, many > 2 ? 678 : many > 1 ? 687 : 702, many > 2 ? 26 : 31, size) : power ? written(lines.join('\n'), 292, many > 1 ? 959 : 975, 32, size) :
          large ? written(lines.join('\n'), x, 438, 34, size) : written(lines.join('\n'), x, 487, many > 5 ? 27 : many > 4 ? 30 : 34, size),
      ],
      keys: [
        home,
        ...powers.map((one, i): Key => ({ id: one.id, at: i ? [gap, 455, 511 - gap, 78] : [239, 455, gap - 239, 78], text: one.name, word: { size: letters, x: powerX(i), y: 494, tone: one === entry ? '#79331d' : '#645256', edge: false }, marks: { 'aria-pressed': String(one === entry) }, press: () => { if (one !== entry) choose(section, one.id); } })),
        ...demo(board, entry.id),
      ],
      paint(pen, pressed, picture) {
        const sheet = picture(SHEET), large = picture(art);
        if (card) { const cut = large.naturalWidth > 428; pen.drawImage(large, cut ? 26 : 0, cut ? 18 : 0, 428, 200, 78, 448, 428, 200); } else pen.drawImage(large, (power ? 150 : 180) - 118, (power ? 646 : 642) - 293);
        if (power) { const i = powers.indexOf(entry); diamond(pen, '#9a5b1d', under(pen, entry.name, letters, powerX(i), 516, '#9a5b1d', 2) - 12, 494); }
        drawBoard(pen, sheet, board, place, moment, entry.id === 'piece/L', board.wall.length ? picture(DOME) : undefined); if (board.steps.length) plate(pen, pressed);
      },
    };
  };
  return {
    name: text.guide, stone: 'learn', first: view,
    update(to) {
      writing = false;
      const next = from(to);
      const held = (document.activeElement as HTMLElement | null)?.dataset.key, turned = next.section !== spot.section; stop(); spot = next;
      const nextView = view(), focusItem = along;
      along = false;
      void page?.swap(nextView, turned ? 'light' : 'cut').then(() => {
        if (spot !== next) return;
        if (focusItem || held && !page?.element.querySelector(`[data-key="${held}"]`)) {
          page?.element.querySelector<HTMLElement>('[aria-current=true]')?.focus({ preventScroll: true });
        }
      });
    },
    open(opened) {
      page = opened;
      // The arrow keys go along the rail.
      opened.element.addEventListener('keydown', event => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
        if ((event.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
        const next = row?.adjacent(step);
        if (!next) return;
        event.preventDefault(); along = true; next.press();
      });
    },
  };
}
