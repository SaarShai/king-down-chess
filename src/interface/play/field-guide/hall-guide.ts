import guide from 'virtual:field-guide';
import { FAIR_BAND_CARDS } from '../../../content/cards';
import { kingDisplayName } from '../../../king-label';
import { LETTERS } from '../../../rules/engine';
import type { CardName } from '../../../rules/rules';
import { matchLines } from '../../clips/lesson';
import { phoneHall } from '../hall/asked';
import type { Painted } from '../hall/painted';
import { wordsView } from '../hall/text-page';
import { bring, type Key, type Line, type Page, type View } from '../page/frame';
import { fit, widthOf, wrap } from '../page/letters';
import { cardLine, pieces as pieceText, text } from '../texts';
import { diagramOf, type Diagram, type Position } from './diagram';
import { chevron, diamond, drawBoard, figure, fill, lit, oval, shape, type Moment, type Place } from './draw';
import { shortRule } from './page';
import { newPromotionText } from '../../../promotion-text';
import { stillDemo } from './playback';
import { ALL_RULES, LAST_ROW } from './spot';

/** THE GUIDE IN THE HALL: the scroll between two bars of iron, as Saar approved it on 26 December (guide-all): the first page, and one page for a piece, a king's power, a card and a rule.
 * Every page is made from the data of the Guide. Its first example is the board, and "Watch demo" plays the same board. All places are dots of the 718 x 937 picture, and on a phone (`onPhone`) of its own scroll of 585 x 1266. */
type Entry = typeof guide.entries[number];
export interface Spot { section?: string; entry?: string }
export interface Doors { go(section?: string, entry?: string): void; /** The word of the way back, when it does not lead Home. */ back?: string; /** All cards of a custom game, not only those of the normal deal. */ custom?(): boolean }
const FOLDER = '/ui/lands/guide/', SHEET = `${FOLDER}pieces.webp`, RAIL = `${FOLDER}cards.webp`, DOME = `${FOLDER}wall.webp`, FANNED = `${FOLDER}last-row.webp`, PHONE = `${FOLDER}phone/`;
const INK = '#2b1825', WINE = '#803624', BRASS = '#996222', SNOW = '#f5f8ff', MIST = '#c3d1e8', SUN = '#ffea9b', NIGHT = '#0b0b19';
const TABS = [['Pieces', 'New pieces', 149], ['Kings', 'The six Kings', 289], ['Cards', 'Live cards', 429], ['Rules', 'The match', 569]] as const;
/** The order of the small cards in cards.webp, seven in a row. */
const CARDS = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift', 'March', 'Leap', 'MirrorB', 'EarthQuake', 'FireStarter', 'Rally', 'MorphP', 'Curse'];
const DOORS = [['Pieces', 225, 439, [92, 188, 262, 280]], ['Kings', 493, 439, [366, 188, 262, 280]], ['Cards', 225, 755, [92, 516, 262, 280]], ['Rules', 493, 755, [366, 516, 262, 280]]] as const;
const by = (section: string) => guide.entries.filter(entry => entry.section === section), keyOf = (entry: Entry) => entry.id.split('/')[1];
const KIND: Readonly<Record<string, string>> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king', A: 'archer', S: 'beast', G: 'guard', M: 'maester', O: 'ogre', L: 'paladin' };
const OLD = ['K', 'Q', 'R', 'B', 'N', 'P'];
/** The rail above the scroll: six pieces, six kings, or four cards at a time. */
export function railOf(section: string, at: Entry, custom = false): Entry[][] {
  if (section === 'New pieces') { const all = by('piece'); return [all.filter(entry => !OLD.includes(keyOf(entry))).sort((a, b) => a.name.localeCompare(b.name)), OLD.flatMap(key => all.filter(entry => keyOf(entry) === key))]; }
  if (section === 'The six Kings') { const all = by('power'); return [[...new Set(all.map(entry => entry.king))].map(king => all.find(entry => entry.king === king)!)]; }
  const cards = by('card').filter(entry => custom || entry === at || FAIR_BAND_CARDS.some(card => card === keyOf(entry))); return cards.flatMap((_, i) => i % 4 ? [] : [cards.slice(i, i + 4)]);
}
/** The words of an entry: those of the game's own text files. The breaks of the approved pages stay; every other text gets two lines of nearly one length. */
const BREAKS = new Map(['Step one square. Or stay and shoot over pieces:|2 straight, or 2 diagonally ahead.', 'Step one square, or capture next to it|up to 3 times.', 'Moves like a Queen and jumps your pieces.|No check. Dies if it captures a non-pawn.'].map(line => [line.replace('|', ' '), line.split('|')]));
export const lineOf = (entry: Entry): string => entry.section === 'piece' ? pieceText[LETTERS.indexOf(keyOf(entry))].short : entry.section === 'card' && cardLine(keyOf(entry) as CardName) || shortRule(entry);
export function lay(line: string, size = 20, room = 480): { size: number; lines: string[] } {
  const own = BREAKS.get(line); if (own) return { size, lines: own };
  const made = fit(line, size, room, 2, 'bold', 16); if (made.lines.length < 2) return made;
  let lines = made.lines; for (let less = room - 8; less > room / 2; less -= 8) { const next = wrap(line, made.size, less); if (next.length > lines.length) break; lines = next; } return { size: made.size, lines };
}
/** "Choose one." and how often the power works. */
const often = ({ cost }: Entry): string => `Choose one. ${cost?.resource === 'passive' ? 'Always on.' : cost?.uses === 1 ? 'Once per game.' : `${cost?.uses} uses.`}`;
const kingOf = (entry: Entry) => `${kingDisplayName(entry.king!)} King`, artOf = (entry: Entry) => entry.section === 'piece' ? KIND[keyOf(entry)] : entry.section === 'power' ? `king-${entry.king!.toLowerCase()}` : `card-${keyOf(entry).toLowerCase()}`;
/** The large picture of a phone: a figure with its shadow, 236 x 304 dots and its feet at (118, 293), or the middle of the card's picture. The cards that lie large in the player's hand have theirs already. */
const LARGE = ['Control', 'EarthQuake', 'Firewall', 'Flight', 'Freeze', 'Haste', 'IceWall', 'Mimic', 'Rally', 'Salvation', 'Strike', 'Vault'];
export const phoneArt = (entry: Entry) => LARGE.includes(keyOf(entry)) && entry.section === 'card' ? `/ui/lands/cards/${keyOf(entry).toLowerCase()}.webp` : `${PHONE}${artOf(entry)}.webp`;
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

export function hallGuide(first: Spot, doors: Doors): Painted<Spot> {
  /** The window opens on four doors. On a phone the four tabs are the doors, and the pieces come first. */
  const phone = phoneHall(), from = (next: Spot): Spot => phone && !next.section ? { section: 'New pieces' } : next;
  let spot = from(first), page: Page | undefined, playing = '', moment: Moment | undefined, clock = 0, along = false;
  const entryOf = ({ section, entry }: Spot): Entry | undefined => { const kind = section === 'New pieces' ? 'piece' : section === 'The six Kings' ? 'power' : section === 'Live cards' ? 'card' : ''; return kind ? guide.entries.find(one => one.id === entry && one.section === kind) ?? railOf(section!, by(kind)[0], doors.custom?.())[0][0] : undefined; };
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
  const choose = (section: string, entry?: string) => { stop(); doors.go(section, entry); };
  const view = (): View => {
    if (spot.entry === ALL_RULES) return wordsView({ title: 'All rules', blocks: matchLines().map(text => ({ kind: 'li' as const, runs: [{ text }] })) }, () => choose(spot.section!));
    if (phone) return onPhone(); const { section } = spot, home: Key = { id: 'home', at: [28, 14, 116, 56], text: doors.back ?? text.homeLabel, word: { size: 20, x: 89, y: 42, tone: SNOW, edge: NIGHT }, press: () => page?.back() }, title: Line = { text: text.guide, as: 'h1', word: { size: 32, x: 359, y: 42, tone: SNOW, edge: NIGHT } };
    if (!section) return {
      scene: `${FOLDER}first.webp`, words: [title], keys: [home, ...DOORS.map(([name, x, y, at], i): Key => ({ id: name, at, text: name, word: { size: 28, x, y, tone: INK, edge: false }, press: () => choose(TABS[i][1]) }))],
      paint(pen) { chevron(pen, 45, 42, -1, 6, MIST); for (const [name, x, y] of DOORS) chevron(pen, x + Math.floor(widthOf(name, 28) / 2) + 17, y, 1, 6, BRASS, '#e0c39b'); },
    };
    const tabs = TABS.map(([name, to, x]): Key => ({ id: name, at: [x - 62, 66, 124, 46], text: name, word: { size: 20, x, y: 87, tone: to === section ? SUN : MIST, edge: NIGHT }, marks: to === section ? { 'aria-current': 'page' } : {}, press: () => { if (to !== spot.section) choose(to); } }));
    const demo = (board: Diagram, id: string): Key[] => board.steps.length ? [{ id: 'watch', at: [230, 758, 258, 64], text: playing ? 'Stop demo' : 'Watch demo', word: { size: 20, x: 372, y: 791, tone: ['#ffefbe', '#ffc348'], edge: NIGHT }, press: () => watch(board, id) }] : [];
    const top = (pen: CanvasRenderingContext2D) => { chevron(pen, 45, 42, -1, 6, MIST); const [name, , x] = TABS.find(tab => tab[1] === section)!, half = Math.floor(widthOf(name, 20) / 2); fill(pen, '#f4be51', x - half, 105, 2 * half + 1, 2); diamond(pen, '#f4be51', x - half - 12, 87); };
    const plate = (pen: CanvasRenderingContext2D, pressed: string) => {
      const y = 791 + (pressed === 'watch' ? 2 : 0); for (const [n, by, tone] of [[26, 2, '#97836b'], [25, 0, '#231727'], [23, 0, '#bf8b38'], [21, 0, '#19233b']] as const) fill(pen, tone, 249 - (n >> 1), y - n + by, 221 + 2 * (n >> 1), 2 * n + 1);
      fill(pen, SUN, 239, y - 21, 241, 1); fill(pen, '#83551c', 239, y + 21, 241, 1); if (playing) { fill(pen, '#0c0c1b', 263, y - 6, 12, 12); fill(pen, '#f9c259', 264, y - 5, 10, 10); } else shape(pen, '#f9c259', '#0c0c1b', [[263, y - 7], [263, y + 7], [275, y]]);
    };
    const chosen = (pen: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, low: number, tone: string) => { const half = Math.floor(widthOf(name, size) / 2); fill(pen, tone, x - half, low, 2 * half + 1, 2); diamond(pen, tone, x - half - (size > 24 ? 15 : 11), y); };
    if (section === 'The match') {
      const last = spot.entry === LAST_ROW, { board, place } = boardOf(last ? 'last' : 'check'), rules = [['Check', 174, undefined], ['Last row', 352, LAST_ROW], ['All rules', 548, ALL_RULES]] as const, own = last ? lay(newPromotionText, 20, 484).lines : ['Your king is attacked.', 'Your first action must stop the check.'];
      return {
        scene: `${FOLDER}rules.webp`, pictures: last ? [SHEET, FANNED] : [SHEET],
        words: [title, ...own.map((line, i): Line => ({ text: line, word: { size: 20, x: 359, y: 706 + 27 * i, tone: INK, edge: false } }))],
        keys: [home, ...tabs, ...rules.map(([name, x, to]): Key => { const here = to === (last ? LAST_ROW : undefined); return { id: name, at: [x - 90, 192, 180, 60], text: name, word: { size: 28, x, y: 221, tone: here ? INK : '#796960', edge: false }, marks: here ? { 'aria-current': 'true' } : {}, press: () => { if (!here) choose(section, to); } }; }), ...demo(board, last ? LAST_ROW : 'check')],
        paint(pen, pressed, picture) {
          top(pen); chosen(pen, last ? 'Last row' : 'Check', last ? 352 : 174, 221, 28, 245, BRASS);
          // The pieces of the lineup shine over a Pawn that has come to the last row. Before and after that there is only the board, with the lineup below it.
          if (last) { const lit = !moment || !moment.step && moment.people.get('e8') === 'pawn', from = lit ? 0 : 346; pen.drawImage(picture(FANNED), 0, from, 550, 440 - from, 84, 250 + from, 550, 440 - from); if (!lit) drawBoard(pen, picture(SHEET), board, place, moment); }
          else drawBoard(pen, picture(SHEET), board, place, moment);
          plate(pen, pressed);
        },
      };
    }
    const entry = entryOf(spot)!, card = entry.section === 'card', power = entry.section === 'power', groups = railOf(section, entry, doors.custom?.()), n = Math.max(0, groups.findIndex(group => group.some(one => one === entry || power && one.king === entry.king))), rail = groups[n], art = `${FOLDER}${artOf(entry)}.webp`, { board, place } = boardOf(entry);
    // A king and his first power are one entry, but two keys.
    const railKey = (one: Entry) => power ? `king/${one.king}` : one.id, isHere = (one: Entry) => one === entry || power && one.king === entry.king, nameOf = (one: Entry) => power ? kingOf(one) : one.name, xOf = (i: number) => card ? 137 + 148 * i : 124 + 94 * i, line = lineOf(entry), { size, lines } = card ? column(line, 484, [[20, 1], [20, 2], [18, 2]]) : lay(line);
    const powers = power ? by('power').filter(one => one.king === entry.king) : [], half = (i: number) => Math.floor(widthOf(powers[i].name, 24) / 2), powerX = (i: number) => i ? 552 : Math.min(402, 552 - half(1) - half(0) - 32);
    return {
      scene: `${FOLDER}page.webp`, pictures: [SHEET, art, ...card ? [RAIL] : [], ...board.wall.length ? [DOME] : []],
      words: [
        title, { text: nameOf(entry), as: 'h2', word: { size: 32, x: 359, y: card ? 271 : 289, tone: INK, edge: false } }, ...power ? [{ text: often(entry), word: { size: 18, x: 481, y: 405, tone: INK, edge: false } } satisfies Line] : [],
        { text: lines.join('\n'), word: { size, x: 359, y: card ? lines.length > 1 ? 446 : 466 : lines.length > 1 ? power ? 704 : 697 : 711, step: card ? 22 : power ? 28 : 29, tone: INK, edge: false } },
      ],
      keys: [
        home, ...tabs, ...rail.map((one, i): Key => ({ id: railKey(one), at: card ? [xOf(i) - 62, 119, 124, 90] : [xOf(i) - 46, 118, 92, 84], text: nameOf(one), marks: isHere(one) ? { 'aria-current': 'true' } : {}, press: () => { if (!isHere(one)) choose(section, one.id); } })),
        ...groups[n - 1] ? [{ id: 'rail-back', at: [20, 130, 52, 64], text: groups[n - 1].map(nameOf).join(', '), press: () => choose(section, groups[n - 1].at(card ? -1 : 0)!.id) } satisfies Key] : [], ...groups[n + 1] ? [{ id: 'rail-on', at: [646, 130, 52, 64], text: groups[n + 1].map(nameOf).join(', '), press: () => choose(section, groups[n + 1][0].id) } satisfies Key] : [],
        ...powers.map((one, i): Key => ({ id: one.id, at: [i ? 480 : 318, 328, i ? 142 : 158, 52], text: one.name, word: { size: 24, x: powerX(i), y: 354, tone: one === entry ? WINE : '#625356', edge: false }, marks: { 'aria-pressed': String(one === entry) }, press: () => { if (one !== entry) choose(section, one.id); } })),
        ...demo(board, entry.id),
      ],
      paint(pen, pressed, picture) {
        const sheet = picture(SHEET), large = picture(art); top(pen);
        if (groups[n - 1]) chevron(pen, 48, 160 + (pressed === 'rail-back' ? 2 : 0), -1, 8, MIST); if (groups[n + 1]) chevron(pen, 670, 160 + (pressed === 'rail-on' ? 2 : 0), 1, 8, MIST);
        rail.forEach((one, i) => {
          const x = xOf(i), dip = pressed === railKey(one) ? 2 : 0;
          if (card) { if (isHere(one)) fill(pen, '#fac34c', x - 60, 205, 120, 3); const at = CARDS.indexOf(keyOf(one)); pen.drawImage(picture(RAIL), at % 7 * 120, Math.floor(at / 7) * 84, 120, 84, x - 60, 121 + dip, 120, 84); return; }
          const kind = power ? artOf(one) : KIND[keyOf(one)] === 'king' ? 'king-spirit' : KIND[keyOf(one)]; if (!isHere(one)) { oval(pen, '#080d18', x, 192, 30, 3); figure(pen, sheet, kind, x, 192 + dip); return; }
          oval(pen, '#aa6825', x, 192, 38, 5); oval(pen, SUN, x, 191, 36, 4); oval(pen, '#604328', x, 190, 32, 3); lit(pen, sheet, kind, x, 192);
        });
        if (card) { const high = lines.length > 1 ? 125 : 149; pen.drawImage(large, 0, 0, 480, high, 119, 297, 480, high); }
        else { const x = power ? 206 : 210, foot = power ? 660 : 652, r = power ? 78 : 82; (['#d4c7af', '#b4a289', '#86725f'] as const).forEach((tone, i) => { const own = r - i * Math.floor(r / 5); oval(pen, tone, x, foot, own, 7 - 2 * i); }); pen.drawImage(large, x - Math.floor(large.naturalWidth / 2), foot - large.naturalHeight); }
        if (power) chosen(pen, entry.name, powerX(powers.indexOf(entry)), 354, 24, 373, BRASS);
        drawBoard(pen, sheet, board, place, moment, entry.id === 'piece/L', board.wall.length ? picture(DOME) : undefined); if (board.steps.length) plate(pen, pressed);
      },
    };
  };
  /** The page of a phone: the same data on its own scroll, in larger words. The six pieces, six kings or four cards of the rail fill the whole width, so the way to the others is at the foot of the scroll, as in a book. */
  const onPhone = (): View => {
    const section = spot.section!, tabs = TABS.map(([name, to], i): Key => ({ id: name, at: [11 + 142 * i, 149, 136, 68], text: name, word: { size: 26, x: 79 + 142 * i, y: 183, tone: to === section ? 'sun' : 'mist' }, marks: to === section ? { 'aria-current': 'page' } : {}, press: () => { if (to !== section) choose(to); } }));
    const head: Line = { text: text.guide, as: 'h1', word: { size: 36, x: 292, y: 111, tone: 'cream' } }, home: Key = { id: 'home', at: [9, 77, 138, 70], text: doors.back ?? text.homeLabel, word: { size: 26, x: 43, y: 112, anchor: 0, tone: 'cream' }, press: () => page?.back() };
    const demo = (board: Diagram, id: string): Key[] => board.steps.length ? [{ id: 'watch', at: [142, 1083, 300, 82], text: playing ? 'Stop demo' : 'Watch demo', word: { size: 26, x: 307, y: 1124, tone: 'sun' }, press: () => watch(board, id) }] : [];
    const under = (pen: CanvasRenderingContext2D, name: string, size: number, x: number, y: number, tone = '#ffc452', thick = 3) => { const half = widthOf(name, size) >> 1; fill(pen, tone, x - half, y - 1, 2 * half, thick); return x - half; };
    const top = (pen: CanvasRenderingContext2D) => { const i = TABS.findIndex(tab => tab[1] === section); under(pen, TABS[i][0], 26, 79 + 142 * i, 205); };
    const plate = (pen: CanvasRenderingContext2D, pressed: string) => {
      const y = 1124 + (pressed === 'watch' ? 2 : 0); for (const [wide, high, by, tone] of [[141, 33, 3, '#96826b'], [140, 32, 0, '#231727'], [138, 30, 0, '#bf8b38'], [136, 28, 0, '#19233b']] as const) fill(pen, tone, 292 - wide, y - high + by, 2 * wide + 1, 2 * high + 1);
      fill(pen, '#ffeb9d', 156, y - 28, 273, 1); fill(pen, '#83551c', 156, y + 28, 273, 1); if (playing) { fill(pen, '#0c0c1b', 190, y - 9, 18, 18); fill(pen, '#f9c259', 191, y - 8, 16, 16); } else shape(pen, '#f9c259', '#0c0c1b', [[191, y - 10], [191, y + 10], [208, y]]);
    };
    const written = (body: string, x: number, y: number, step: number, size = 24): Line => ({ text: body, word: { size, x, y, step, tone: INK, edge: false } }), shut = { phone: true, scene: `${PHONE}page.webp` };
    if (section === 'The match') {
      const { board, place } = boardOf('check', true), rules = [['Check', 98, undefined], ['Last row', 277, LAST_ROW], ['All rules', 473, ALL_RULES]] as const;
      return {
        ...shut, pictures: [SHEET], words: [head, written('Your king is attacked.', 292, 451, 34, 32), written('Stop the check on your first action.\nThe Bishop can capture the Rook.', 292, 940, 37)],
        keys: [home, ...tabs, ...rules.map(([name, x, to]): Key => ({ id: name, at: [x - 88, 221, 176, 90], text: name, word: { size: 28, x, y: 268, tone: to ? 'cream' : 'sun' }, marks: to ? {} : { 'aria-current': 'true' }, press: () => { if (to) choose(section, to); } })), ...demo(board, 'check')],
        paint(pen, pressed, picture) { top(pen); under(pen, 'Check', 28, 98, 291); drawBoard(pen, picture(SHEET), board, place, moment); if (board.steps.length) plate(pen, pressed); },
      };
    }
    const entry = entryOf(spot)!, card = entry.section === 'card', power = entry.section === 'power', groups = railOf(section, entry, doors.custom?.()), isHere = (one: Entry) => one === entry || power && one.king === entry.king, n = Math.max(0, groups.findIndex(group => group.some(isHere))), rail = groups[n], all = groups.flat(), at = all.findIndex(isHere), { board, place } = boardOf(entry, true);
    const railKey = (one: Entry) => power ? `king/${one.king}` : one.id, nameOf = (one: Entry) => power ? kingOf(one) : one.name, xOf = (i: number) => card ? 86 + 137 * i : 58 + 94 * i, art = phoneArt(entry), beside = groups.length > 1 ? [['past', all[at - 1], 60, 99], ['next', all[at + 1], 445, 485]] as const : [];
    const powers = power ? by('power').filter(one => one.king === entry.king) : [], { size, lines } = column(lineOf(entry), power || card ? 424 : 206, card ? [[24, 2], [22, 2], [20, 3]] : power ? [[24, 3], [22, 3], [20, 4]] : [[24, 5], [22, 6], [20, 6], [18, 7]]), many = lines.length, x = card ? 292 : power ? 370 : 397;
    // Two long names of powers do not fit the places of Freeze and Ice Wall: they get smaller letters or stand closer.
    const letters = [24, 22, 20].find(n => powers.reduce((sum, one) => sum + widthOf(one.name, n), 38) <= 266) ?? 18, wide = powers.map(one => widthOf(one.name, letters)), long = wide.some(n => n > 104), start = 389 - (wide.reduce((sum, n) => sum + n, 38) >> 1), powerX = (i: number) => long ? i ? start + wide[0] + 38 + (wide[1] >> 1) : start + (wide[0] >> 1) : 304 + 134 * i, gap = long ? start + wide[0] + 14 : 371;
    return {
      ...shut, pictures: [SHEET, art, ...card ? [RAIL] : [], ...board.wall.length ? [DOME] : []],
      words: [
        head, { text: nameOf(entry), as: 'h2', word: { size: 34, x, y: card ? 414 : 420, tone: INK, edge: false } }, ...power ? [written(often(entry).replace('. ', '.\n'), x, 563, 31)] : [],
        card ? written(lines.join('\n'), 292, many > 2 ? 678 : many > 1 ? 687 : 702, many > 2 ? 26 : 31, size) : power ? written(lines.join('\n'), 292, many > 1 ? 959 : 975, 32, size) : written(lines.join('\n'), x, 487, many > 5 ? 27 : many > 4 ? 30 : 34, size),
      ],
      keys: [
        home, ...tabs, ...rail.map((one, i): Key => ({ id: railKey(one), at: card ? [xOf(i) - 67, 218, 135, 98] : [xOf(i) - 45, 220, 90, 92], text: nameOf(one), marks: isHere(one) ? { 'aria-current': 'true' } : {}, press: () => { if (!isHere(one)) choose(section, one.id); } })),
        ...powers.map((one, i): Key => ({ id: one.id, at: i ? [gap, 455, 511 - gap, 78] : [239, 455, gap - 239, 78], text: one.name, word: { size: letters, x: powerX(i), y: 494, tone: one === entry ? '#79331d' : '#645256', edge: false }, marks: { 'aria-pressed': String(one === entry) }, press: () => { if (one !== entry) choose(section, one.id); } })),
        ...beside.flatMap(([id, one, left]): Key[] => one ? [{ id, at: [left, 1083, 78, 82], text: nameOf(one), name: `${id === 'past' ? 'Previous' : 'Next'}: ${nameOf(one)}`, press: () => choose(section, one.id) }] : []), ...demo(board, entry.id),
      ],
      paint(pen, pressed, picture) {
        const sheet = picture(SHEET), large = picture(art); top(pen);
        rail.forEach((one, i) => {
          const x = xOf(i), dip = pressed === railKey(one) ? 2 : 0;
          if (card) { if (isHere(one)) fill(pen, '#ffc452', x - 60, 311, 120, 3); const at = CARDS.indexOf(keyOf(one)); pen.drawImage(picture(RAIL), at % 7 * 120, Math.floor(at / 7) * 84, 120, 84, x - 60, 224 + dip, 120, 84); return; }
          const kind = power ? artOf(one) : KIND[keyOf(one)] === 'king' ? 'king-spirit' : KIND[keyOf(one)]; if (!isHere(one)) { oval(pen, '#080d18', x, 298, 30, 3); figure(pen, sheet, kind, x, 298 + dip); return; }
          oval(pen, '#aa6825', x, 299, 38, 5); oval(pen, '#ffeb9d', x, 297, 36, 4); oval(pen, '#604328', x, 296, 32, 3); lit(pen, sheet, kind, x, 298);
        });
        if (card) { const cut = large.naturalWidth > 428; pen.drawImage(large, cut ? 26 : 0, cut ? 18 : 0, 428, 200, 78, 448, 428, 200); } else pen.drawImage(large, (power ? 150 : 180) - 118, (power ? 646 : 642) - 293);
        if (power) { const i = powers.indexOf(entry); diamond(pen, '#9a5b1d', under(pen, entry.name, letters, powerX(i), 516, '#9a5b1d', 2) - 12, 494); }
        drawBoard(pen, sheet, board, place, moment, entry.id === 'piece/L', board.wall.length ? picture(DOME) : undefined); if (board.steps.length) plate(pen, pressed);
        for (const [id, one, , x] of beside) if (one) chevron(pen, x, 1124 + (pressed === id ? 2 : 0), id === 'past' ? -1 : 1, 10, BRASS, '#e0c39b', 4);
      },
    };
  };
  /** The pages beside this one: a press shows them at once. A phone fetches only its own rail. */
  const ahead = () => { const entry = entryOf(spot); if (!entry) return; const groups = railOf(spot.section!, entry, doors.custom?.()); for (const one of phone ? groups.find(group => group.some(one => one === entry || entry.section === 'power' && one.king === entry.king)) ?? [] : groups.flat()) void bring({ scene: `${phone ? PHONE : FOLDER}page.webp`, pictures: [phone ? phoneArt(one) : `${FOLDER}${artOf(one)}.webp`] }).catch(() => {}); };
  return {
    name: text.guide, stone: 'learn', first: view,
    update(to) {
      const next = from(to);
      const held = (document.activeElement as HTMLElement | null)?.dataset.key, turned = next.section !== spot.section; stop(); spot = next;
      void page?.swap(view(), turned ? 'light' : 'cut').then(() => { if (along || held && !page?.element.querySelector(`[data-key="${held}"]`)) page?.element.querySelector<HTMLElement>('[aria-current=true]')?.focus({ preventScroll: true }); along = false; }); ahead();
    },
    open(opened) {
      page = opened; ahead();
      // The arrow keys go along the rail.
      opened.element.addEventListener('keydown', event => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0, entry = entryOf(spot); if (!step || !entry || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        const all = railOf(spot.section!, entry, doors.custom?.()).flat(), at = all.findIndex(one => one === entry || entry.section === 'power' && one.king === entry.king), next = all[at + step]; if (!next) return;
        event.preventDefault(); along = true; choose(spot.section!, next.id);
      });
    },
  };
}
